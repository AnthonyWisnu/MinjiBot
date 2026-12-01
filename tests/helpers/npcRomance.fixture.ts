import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { createDefaultRpgState, serializeRpgState } from "../../src/services/rpg/rpgState";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GROUP_JID = "120363777111222333@g.us";

export const USER_A = "628333300001@s.whatsapp.net";

export const USER_B = "628333300002@s.whatsapp.net";

export function createTestHarness() {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GROUP_JID,
    groupEventState: null,
  });

  const seedProfile = (
    userJid: string,
    overrides: Partial<GroupMemberProfile> = {},
  ): GroupMemberProfile => {
    const p = buildMemberProfile({
      id: `prof-${userJid}`,
      groupJid: GROUP_JID,
      userJid,
      level: 50,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      experience: 50_000,
      moneyBalance: 10_000_000_000n,
      bankBalance: 0n,
      totalMoneyEarned: 10_000_000_000n,
      rpgState: serializeRpgState(createDefaultRpgState()),
      ...overrides,
    });
    profiles.set(userJid, p);
    return p;
  };

  const applyData = (target: GroupMemberProfile, data: Record<string, unknown>): GroupMemberProfile => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    if (typeof data.experience === "number") next.experience = data.experience;
    else if (data.experience && typeof data.experience === "object") {
      const op = data.experience as { increment?: number };
      if (op.increment !== undefined) next.experience += op.increment;
    }
    if ("partnerJid" in data) next.partnerJid = data.partnerJid as string | null;
    if ("partnerSince" in data) next.partnerSince = data.partnerSince as Date | null;
    if ("rpgState" in data) next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    profiles.set(next.userJid, next);
    return next;
  };

  const tenantGroupMock = {
    findUnique: (args: { where: { groupJid: string } }) =>
      Promise.resolve(args.where.groupJid === GROUP_JID ? { ...tenant } : null),
    update: (args: { where: { groupJid: string }; data: Record<string, unknown> }) => {
      if ("groupEventState" in args.data) {
        tenant = {
          ...tenant,
          groupEventState: args.data.groupEventState as TenantGroup["groupEventState"],
        };
      }
      return Promise.resolve({ ...tenant });
    },
  };

  const tx = {
    groupMemberProfile: {
      update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) return Promise.reject(new Error("Profile not found"));
        return Promise.resolve(applyData(found, args.data));
      },
      updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) return Promise.resolve({ count: 0 });
        const moneyCond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (moneyCond?.gte !== undefined && found.moneyBalance < moneyCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = Array.from(profiles.values()).find((p) => p.id === args.where.id);
        if (!found) return Promise.reject(new Error("Profile not found"));
        return Promise.resolve(found);
      },
    },
  };

  const db = {
    $transaction: <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    tenantGroup: tenantGroupMock,
  };

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return Promise.resolve({ ...existing });
      return Promise.resolve({ ...seedProfile(userJid, { groupJid }) });
    },
    findByGroupAndUser: (_g: string, userJid: string) => {
      const existing = profiles.get(userJid);
      return Promise.resolve(existing ? { ...existing } : null);
    },
  };

  const txRepo = {
    create: () => Promise.resolve({}),
  };

  return { profiles, seedProfile, db, profileRepo, txRepo, getTenant: () => tenant };
}
