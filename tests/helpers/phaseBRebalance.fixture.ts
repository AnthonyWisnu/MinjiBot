import type { GroupMemberProfile, GroupRedeemCode, TenantGroup } from "@prisma/client";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GID = "1203630888@g.us";

export const U1 = "6282220001@s.whatsapp.net";

export const U2 = "6282220002@s.whatsapp.net";

function applyNumericOp(cur: bigint | number, op: unknown): bigint | number {
  if (typeof op === "bigint" || typeof op === "number") return op;
  if (op && typeof op === "object") {
    const rec = op as Record<string, unknown>;
    if ("increment" in rec && rec.increment !== undefined) {
      return typeof cur === "bigint"
        ? cur + BigInt(rec.increment as bigint)
        : cur + Number(rec.increment);
    }
    if ("decrement" in rec && rec.decrement !== undefined) {
      return typeof cur === "bigint"
        ? cur - BigInt(rec.decrement as bigint)
        : cur - Number(rec.decrement);
    }
  }
  return cur;
}

export function createPhaseBHarness(
  seeds: Partial<GroupMemberProfile>[],
  opts: { fixedInt?: (min: number, max: number) => number; fixedChance?: boolean } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  const txLogs: {
    userJid: string;
    type: string;
    amount: bigint | number;
    note?: string;
  }[] = [];
  let tenant: TenantGroup = buildTenantGroup({
    groupJid: GID,
    treasuryBalance: 100_000_000n,
  });
  let seq = 1;

  for (const s of seeds) {
    const userJid = s.userJid ?? U1;
    const built = buildMemberProfile({
      id: s.id ?? `pb_${String(seq++)}`,
      groupJid: GID,
      userJid,
      moneyBalance: s.moneyBalance ?? 100_000_000n,
      bankBalance: s.bankBalance ?? 0n,
      pointsBalance: s.pointsBalance ?? 100,
      limitBalance: s.limitBalance ?? 100,
      level: s.level ?? 40,
      messageCount: s.messageCount ?? 50,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      experience: s.experience ?? (s.level !== undefined ? 0 : 50_000),
      ...s,
    });
    profiles.set(userJid, built);
  }

  const updateProfile = ({
    where,
    data,
  }: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const target = [...profiles.values()].find((p) => p.id === where.id);
    if (!target) throw new Error("Profile missing");
    const next: GroupMemberProfile = { ...target };
    for (const k of [
      "moneyBalance",
      "bankBalance",
      "totalMoneyEarned",
      "experience",
      "pointsBalance",
      "totalPointsEarned",
      "limitBalance",
      "totalLimitsEarned",
    ] as const) {
      if (k in data) {
        (next as Record<string, unknown>)[k] = applyNumericOp(target[k], data[k]);
      }
    }
    for (const d of ["lastWeeklyClaimAt", "lastMonthlyClaimAt"] as const) {
      if (d in data) {
        (next as Record<string, unknown>)[d] = data[d] as Date | null;
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return Promise.resolve({ ...next });
  };

  const tx = {
    groupMemberProfile: {
      update: updateProfile,
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const target = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!target) return { count: 0 };
        const minMoney = (args.where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (minMoney !== undefined && target.moneyBalance < minMoney) return { count: 0 };
        const minBank = (args.where.bankBalance as { gte?: bigint } | undefined)?.gte;
        if (minBank !== undefined && target.bankBalance < minBank) return { count: 0 };
        const minPts = (args.where.pointsBalance as { gte?: number } | undefined)?.gte;
        if (minPts !== undefined && target.pointsBalance < minPts) return { count: 0 };
        await updateProfile({ where: { id: target.id }, data: args.data });
        return { count: 1 };
      },
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === args.where.id);
        if (!found) throw new Error("Missing profile");
        return Promise.resolve({ ...found });
      },
      findMany: (args: { where: { groupJid?: string } }) =>
        Promise.resolve(
          [...profiles.values()]
            .filter((p) => !args.where.groupJid || p.groupJid === args.where.groupJid)
            .map((p) => ({ ...p })),
        ),
    },
    groupMemberTransaction: {
      createMany: (args: {
        data: {
          userJid: string;
          type: string;
          amount: bigint | number;
          note?: string;
        }[];
      }) => {
        for (const row of args.data) {
          txLogs.push({
            userJid: row.userJid,
            type: row.type,
            amount: row.amount,
            note: row.note,
          });
        }
        return Promise.resolve({ count: args.data.length });
      },
    },
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if ("treasuryBalance" in args.data) {
          tenant = {
            ...tenant,
            treasuryBalance: applyNumericOp(tenant.treasuryBalance, args.data.treasuryBalance) as bigint,
          };
        }
        if ("worldBossState" in args.data) {
          tenant = {
            ...tenant,
            worldBossState: args.data.worldBossState as TenantGroup["worldBossState"],
          };
        }
        if ("groupEventState" in args.data) {
          tenant = {
            ...tenant,
            groupEventState: args.data.groupEventState as TenantGroup["groupEventState"],
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return Promise.resolve({ ...existing });
      const created = buildMemberProfile({
        id: `pb_${String(seq++)}`,
        groupJid,
        userJid,
      });
      profiles.set(userJid, created);
      return Promise.resolve({ ...created });
    },
    findByGroupAndUser: (_groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      return Promise.resolve(existing ? { ...existing } : null);
    },
    getPositionByWealth: async () => 1,
    listRecentActiveProfiles: (_groupJid: string, excludeJid: string) =>
      Promise.resolve([...profiles.values()].filter((p) => p.userJid !== excludeJid)),
  };

  const txRepo = {
    create: (data: {
      userJid: string;
      type: string;
      amount: bigint | number;
      note?: string;
    }) => {
      txLogs.push({
        userJid: data.userJid,
        type: data.type,
        amount: data.amount,
        note: data.note,
      });
      return Promise.resolve({});
    },
  };

  const redeemRepo = {
    findByGroupAndCode: () => Promise.resolve(null as GroupRedeemCode | null),
    listByGroup: async () => [],
    create: async () => { throw Error("Kode redeem di luar skenario uji"); },
    updateClaimedBy: async () => { throw Error("Kode redeem di luar skenario uji"); },
  };

  const random = {
    intBetween: (min: number, max: number) => (opts.fixedInt ? opts.fixedInt(min, max) : min),
    chance: () => opts.fixedChance ?? false,
  };

  const db = {
    $transaction: <T>(fn: (argTx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    tenantGroup: tx.tenantGroup,
    groupMemberProfile: tx.groupMemberProfile,
  };

  return {
    profiles,
    txLogs,
    getTenant: () => tenant,
    profileRepo,
    txRepo,
    redeemRepo,
    random,
    db,
  };
}
