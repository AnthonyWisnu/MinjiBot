import { TenantStatus, type TenantAdmin, type TenantGroup } from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";
import type { CommandContext } from "../../src/types/command";
import type { Role } from "../../src/types/role";
import { buildTenantGroup } from "./factories";

export async function createTenantAdminService(
  options: {
    admins?: TenantAdmin[];
    currentTenant?: TenantGroup | null;
  } = {},
): Promise<{
  service: {
    addTenantAdmin(
      context: CommandContext,
    ): Promise<{ tenantGroup: TenantGroup; adminJid: string }>;
    removeTenantAdmin(
      context: CommandContext,
    ): Promise<{ tenantGroup: TenantGroup; adminJid: string } | null>;
    listTenantAdmins(
      context: CommandContext,
    ): Promise<{ tenantGroup: TenantGroup; admins: TenantAdmin[] }>;
  };
  socket: TestSocket;
  tenantGroup: TenantGroup;
  repository: TestTenantAdminRepository;
}> {
  const { TenantAdminService } = await import("../../src/services/tenant/tenantAdmin.service");
  const tenantGroup = createTenantGroup();
  const repository = new TestTenantAdminRepository(options.admins ?? []);
  const currentTenant = "currentTenant" in options ? options.currentTenant : tenantGroup;
  const service = new TenantAdminService(repository as never, {
    getCurrentTenant: () =>
      Promise.resolve({
        tenantGroup: currentTenant ?? null,
        expired: false,
      }),
  });

  return {
    service,
    socket: createSocket(),
    tenantGroup,
    repository,
  };
}

class TestTenantAdminRepository {
  constructor(public admins: TenantAdmin[]) {}

  listByGroupJid(groupJid: string): Promise<TenantAdmin[]> {
    return Promise.resolve(this.admins.filter((admin) => admin.groupJid === groupJid));
  }

  find(groupJid: string, userJid: string): Promise<TenantAdmin | null> {
    return Promise.resolve(
      this.admins.find((admin) => admin.groupJid === groupJid && admin.userJid === userJid) ?? null,
    );
  }

  add(groupJid: string, userJid: string, createdBy?: string): Promise<TenantAdmin> {
    const existingAdmin = this.admins.find(
      (admin) => admin.groupJid === groupJid && admin.userJid === userJid,
    );
    if (existingAdmin) {
      return Promise.resolve(existingAdmin);
    }

    const admin = createTenantAdmin(groupJid, userJid, createdBy);
    this.admins.push(admin);

    return Promise.resolve(admin);
  }

  remove(groupJid: string, userJid: string): Promise<TenantAdmin> {
    const admin = this.admins.find(
      (item) => item.groupJid === groupJid && item.userJid === userJid,
    );
    if (!admin) {
      throw new Error("Tenant admin tidak ditemukan.");
    }

    this.admins = this.admins.filter(
      (item) => !(item.groupJid === groupJid && item.userJid === userJid),
    );

    return Promise.resolve(admin);
  }
}

interface TestSocket extends WASocket {
  sentMessages: { jid: string; content: { text?: string } }[];
}

function createSocket(): TestSocket {
  return {
    user: {
      id: "999@s.whatsapp.net",
    },
    sentMessages: [],
    groupMetadata: () =>
      Promise.resolve({
        id: "120@g.us",
        subject: "Grup Test",
        participants: [
          {
            id: "999@s.whatsapp.net",
            admin: "admin",
          },
          {
            id: "6282000000000@s.whatsapp.net",
            admin: "admin",
          },
          {
            id: "111111@lid",
            jid: "6284000000000@s.whatsapp.net",
            lid: "111111@lid",
            admin: null,
          },
        ],
      }),
  } as unknown as TestSocket;
}

export function createContext(
  socket: WASocket,
  tenantGroup: TenantGroup,
  options: {
    isGroup?: boolean;
    role: Role;
    senderJid: string;
    args?: string[];
    mentionedJids?: string[];
    quotedParticipantJid?: string;
  },
): CommandContext {
  const isGroup = options.isGroup ?? true;

  return {
    socket,
    message: {
      key: {
        remoteJid: isGroup ? "120@g.us" : options.senderJid,
        participant: isGroup ? options.senderJid : undefined,
        fromMe: false,
      },
      message: {
        conversation: ".addtenantadmin",
      },
    },
    chatJid: isGroup ? "120@g.us" : options.senderJid,
    senderJid: options.senderJid,
    senderUserJid: options.senderJid,
    senderAltJids: [options.senderJid],
    isGroup,
    commandName: "addtenantadmin",
    args: options.args ?? [],
    argsText: options.args?.join(" ") ?? "",
    text: ".addtenantadmin",
    mentionedJids: options.mentionedJids ?? [],
    role: options.role,
    tenantGroup: isGroup ? tenantGroup : undefined,
    quoted: options.quotedParticipantJid
      ? {
          id: "quoted-1",
          participantJid: options.quotedParticipantJid,
        }
      : undefined,
    reply: () => Promise.resolve(undefined),
  };
}

function createTenantGroup(): TenantGroup {
  const now = new Date();

  return buildTenantGroup({
    id: "tenant-1",
    groupJid: "120@g.us",
    tenantCode: "MNJ001",
    name: "Grup Test",
    status: TenantStatus.ACTIVE,
    ownerJid: "6282000000000@s.whatsapp.net",
    expiresAt: new Date(Date.now() + 86_400_000),
    isBlocked: false,
    approvedAt: now,
    activatedAt: now,
    createdAt: now,
    updatedAt: now,
  });
}

export function createTenantAdmin(groupJid: string, userJid: string, createdBy?: string): TenantAdmin {
  const now = new Date();

  return {
    id: `${groupJid}:${userJid}`,
    groupJid,
    userJid,
    createdBy: createdBy ?? null,
    createdAt: now,
    updatedAt: now,
  };
}
