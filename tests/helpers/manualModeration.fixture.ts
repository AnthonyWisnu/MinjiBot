import { TenantStatus, type TenantGroup } from "@prisma/client";
import type { WASocket } from "@whiskeysockets/baileys";
import type { CommandContext } from "../../src/types/command";
import { buildTenantGroup } from "./factories";

export async function createManualModerationService(options: {
  senderJid: string;
  targetJid: string;
  targetPhoneJid?: string;
  targetLid?: string;
  botIsAdmin?: boolean;
  senderIsAdmin: boolean;
  targetIsAdmin: boolean;
  tenantOwnerJid?: string;
}): Promise<{ service: ManualModerationTestService; socket: TestSocket }> {
  const { ManualModerationService } =
    await import("../../src/services/moderation/manualModeration.service");
  const { ModerationGuard } = await import("../../src/guards/moderationGuard");
  const guard = new ModerationGuard({
    exists: () => Promise.resolve(false),
  } as never);
  const socket = createSocket(options);

  return {
    service: new ManualModerationService(guard),
    socket,
  };
}

interface ManualModerationTestService {
  kick(context: CommandContext): Promise<string>;
  add(context: CommandContext): Promise<string>;
  promote(context: CommandContext): Promise<string>;
  demote(context: CommandContext): Promise<string>;
}

interface TestSocket extends WASocket {
  actions: { action: string; participant: string }[];
  actorJid: string;
  tenantOwnerJid: string;
}

function createSocket(options: {
  senderJid: string;
  targetJid: string;
  targetPhoneJid?: string;
  targetLid?: string;
  botIsAdmin?: boolean;
  senderIsAdmin: boolean;
  targetIsAdmin: boolean;
  tenantOwnerJid?: string;
}): TestSocket {
  const actions: { action: string; participant: string }[] = [];

  return {
    user: {
      id: "999@s.whatsapp.net",
    },
    actions,
    actorJid: options.senderJid,
    tenantOwnerJid: options.tenantOwnerJid ?? "6282@s.whatsapp.net",
    groupMetadata: () =>
      Promise.resolve({
        id: "120@g.us",
        subject: "Grup Test",
        participants: [
          {
            id: "999@s.whatsapp.net",
            admin: options.botIsAdmin === false ? null : "admin",
          },
          {
            id: options.senderJid,
            admin: options.senderIsAdmin ? "admin" : null,
          },
          {
            id: options.targetJid,
            jid: options.targetPhoneJid,
            lid: options.targetLid,
            admin: options.targetIsAdmin ? "admin" : null,
          },
        ],
      }),
    groupParticipantsUpdate: (_jid: string, participants: string[], action: string) => {
      actions.push(...participants.map((participant) => ({ action, participant })));
      return Promise.resolve([]);
    },
  } as unknown as TestSocket;
}

export function createMentionContext(
  socket: WASocket,
  commandName: string,
  targetJid: string,
): CommandContext {
  return createContext(socket, commandName, {
    args: [],
    mentionedJids: [targetJid],
  });
}

export function createArgsContext(socket: WASocket, commandName: string, args: string[]): CommandContext {
  return createContext(socket, commandName, {
    args,
    mentionedJids: [],
  });
}

function createContext(
  socket: WASocket,
  commandName: string,
  overrides: {
    args: string[];
    mentionedJids: string[];
  },
): CommandContext {
  const testSocket = socket as TestSocket;

  return {
    socket,
    message: {
      key: {
        remoteJid: "120@g.us",
        participant: testSocket.actorJid,
        fromMe: false,
      },
      message: {
        conversation: `.${commandName}`,
      },
    },
    chatJid: "120@g.us",
    senderJid: testSocket.actorJid,
    senderUserJid: testSocket.actorJid,
    senderAltJids: [testSocket.actorJid],
    isGroup: true,
    commandName,
    args: overrides.args,
    argsText: overrides.args.join(" "),
    text: `.${commandName}`,
    mentionedJids: overrides.mentionedJids,
    role: "TENANT_ADMIN",
    tenantGroup: createTenantGroup(testSocket.tenantOwnerJid),
    reply: () => Promise.resolve(undefined),
  };
}

function createTenantGroup(ownerJid: string): TenantGroup {
  const now = new Date();

  return buildTenantGroup({
    id: "tenant-1",
    groupJid: "120@g.us",
    tenantCode: "MNJ001",
    name: "Grup Test",
    status: TenantStatus.ACTIVE,
    ownerJid,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    isBlocked: false,
    approvedAt: now,
    activatedAt: now,
    createdAt: now,
    updatedAt: now,
  });
}
