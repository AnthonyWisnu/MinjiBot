import type { GroupMemberProfile, GroupRedeemCode, TenantGroup } from "@prisma/client";
import type { CommandContext } from "../../src/types/command";
import { buildMemberProfile, buildTenantGroup } from "./factories";

export const GID = "1203630777@g.us";

export const U1 = "6283330001@s.whatsapp.net";

export const U2 = "6283330002@s.whatsapp.net";

export const U3 = "6283330003@s.whatsapp.net";

function applyNumeric(cur: bigint | number, op: unknown): bigint | number {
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

export function createPhaseCHarness(
  seeds: Partial<GroupMemberProfile>[],
  opts: { fixedInt?: (min: number, max: number) => number; fixedChance?: boolean } = {},
) {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant: TenantGroup = buildTenantGroup({ groupJid: GID, treasuryBalance: 500_000_000n });
  let seq = 1;

  for (const s of seeds) {
    const userJid = s.userJid ?? U1;
    const built = buildMemberProfile({
      id: s.id ?? `pc_${String(seq++)}`,
      groupJid: GID,
      userJid,
      moneyBalance: s.moneyBalance ?? 100_000_000n,
      bankBalance: s.bankBalance ?? 0n,
      pointsBalance: s.pointsBalance ?? 500,
      limitBalance: s.limitBalance ?? 100,
      level: s.level ?? 30,
      createdAt: new Date("1969-12-01T00:00:00Z"),
      experience: s.experience ?? 0,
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
        (next as Record<string, unknown>)[k] = applyNumeric(target[k], data[k]);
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
    },
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: Record<string, unknown> }) => {
        if ("treasuryBalance" in args.data) {
          tenant = {
            ...tenant,
            treasuryBalance: applyNumeric(tenant.treasuryBalance, args.data.treasuryBalance) as bigint,
          };
        }
        return Promise.resolve({ ...tenant });
      },
    },
  };

  return {
    profiles,
    profileRepo: {
      findOrCreate: (groupJid: string, userJid: string) => {
        const existing = profiles.get(userJid);
        if (existing) return Promise.resolve({ ...existing });
        const created = buildMemberProfile({
          id: `pc_${String(seq++)}`,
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
    },
    txRepo: {
      create: () => Promise.resolve({}),
    },
    redeemRepo: {
      findByGroupAndCode: () => Promise.resolve(null as GroupRedeemCode | null),
      listByGroup: async () => [],
      create: async () => { throw Error("Kode redeem di luar skenario uji"); },
      updateClaimedBy: async () => { throw Error("Kode redeem di luar skenario uji"); },
    },
    random: {
      intBetween: (min: number, max: number) => (opts.fixedInt ? opts.fixedInt(min, max) : min),
      chance: () => opts.fixedChance ?? false,
    },
    db: {
      $transaction: <T>(fn: (argTx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
      tenantGroup: tx.tenantGroup,
    },
  };
}

export function makeFakeContext(commandName: string, args: string[], replies: string[]): CommandContext {
  return {
    socket: {} as never,
    message: {} as never,
    chatJid: GID,
    senderJid: U1,
    senderUserJid: U1,
    senderAltJids: [],
    isGroup: true,
    commandName,
    args,
    argsText: args.join(" "),
    text: `.${commandName}`,
    mentionedJids: [],
    role: "MEMBER",
    tenantGroup: buildTenantGroup({ groupJid: GID }),
    reply: (text: string) => {
      replies.push(text);
      return Promise.resolve();
    },
  };
}
