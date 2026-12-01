import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export function createInMemoryRpgHarness(
  initialProfiles: GroupMemberProfile[],
  initialTreasury = 50_000_000n,
) {
  const profiles = new Map<string, GroupMemberProfile>();
  for (const p of initialProfiles) {
    profiles.set(`${p.groupJid}:${p.userJid}`, { ...p });
  }
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: "120@g.us",
    treasuryBalance: initialTreasury,
  });
  const txLogs: unknown[] = [];

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string) => {
      const key = `${groupJid}:${userJid}`;
      let found = profiles.get(key);
      if (!found) {
        found = buildMemberProfile({
          id: `prof_${userJid}`,
          groupJid,
          userJid,
          moneyBalance: 500_000n,
        });
        profiles.set(key, found);
      }
      return Promise.resolve({ ...found });
    },
    findByGroupAndUser: (groupJid: string, userJid: string) => {
      const found = profiles.get(`${groupJid}:${userJid}`);
      return Promise.resolve(found ? { ...found } : null);
    },
  };

  const txRepo = {
    create: (data: unknown) => {
      txLogs.push(data);
      return Promise.resolve(data);
    },
  };

  const findById = (id: string): [string, GroupMemberProfile] => {
    for (const [key, prof] of profiles.entries()) {
      if (prof.id === id) return [key, prof];
    }
    throw new Error(`Profile ${id} not found`);
  };

  const applyData = (
    prof: GroupMemberProfile,
    data: Record<string, unknown>,
  ): GroupMemberProfile => {
    const next = { ...prof };
    const moneyOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
    if (moneyOp?.increment) next.moneyBalance += moneyOp.increment;
    if (moneyOp?.decrement) next.moneyBalance -= moneyOp.decrement;
    const totalMoneyOp = data.totalMoneyEarned as { increment?: bigint } | undefined;
    if (totalMoneyOp?.increment) next.totalMoneyEarned += totalMoneyOp.increment;
    const xpOp = data.experience as { increment?: number } | undefined;
    if (xpOp?.increment) next.experience += xpOp.increment;
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    return next;
  };

  const db = {
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
    },
    $transaction: <T>(fn: (tx: never) => Promise<T>) =>
      fn({
        tenantGroup: {
          findUnique: () => Promise.resolve({ ...tenant }),
          update: (args: { data: { treasuryBalance?: bigint } }) => {
            if (typeof args.data.treasuryBalance === "bigint") {
              tenant = { ...tenant, treasuryBalance: args.data.treasuryBalance };
            }
            return Promise.resolve({ ...tenant });
          },
        },
        groupMemberProfile: {
          update: (args: { where: { id: string }; data: Record<string, unknown> }) => {
            const [key, prof] = findById(args.where.id);
            const updated = applyData(prof, args.data);
            profiles.set(key, updated);
            return Promise.resolve({ ...updated });
          },
          updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
            const [key, prof] = findById(String(args.where.id));
            const moneyGuard = args.where.moneyBalance as { gte?: bigint } | undefined;
            if (moneyGuard?.gte !== undefined && prof.moneyBalance < moneyGuard.gte) {
              return Promise.resolve({ count: 0 });
            }
            const updated = applyData(prof, args.data);
            profiles.set(key, updated);
            return Promise.resolve({ count: 1 });
          },
          findUniqueOrThrow: (args: { where: { id: string } }) => {
            const [, prof] = findById(args.where.id);
            return Promise.resolve({ ...prof });
          },
        },
      } as never),
  };

  return { profiles, getTenant: () => tenant, profileRepo, txRepo, db, txLogs };
}
