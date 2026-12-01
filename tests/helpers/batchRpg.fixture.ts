import type { GroupMemberProfile, TenantGroup } from "@prisma/client";
import { buildMemberProfile } from "./factories";

export function createRpgTestDb(initialProfiles: Partial<GroupMemberProfile>[] = []) {
  const profiles = new Map<string, GroupMemberProfile>();
  const txNotes: string[] = [];
  let seq = 1;
  let treasuryBalance = 20_000_000_000_000n;

  for (const item of initialProfiles) {
    const built = buildMemberProfile({
      id: item.id ?? `prof_${String(seq++)}`,
      groupJid: item.groupJid ?? "120@g.us",
      userJid: item.userJid ?? "6281@s.whatsapp.net",
      moneyBalance: item.moneyBalance ?? 500_000_000n,
      bankBalance: item.bankBalance ?? 0n,
      totalMoneyEarned: item.totalMoneyEarned ?? 500_000_000n,
      level: item.level ?? 25,
      experience: item.experience ?? 20_000,
      ...item,
    });
    profiles.set(built.id, built);
  }

  const findOrCreate = (groupJid: string, userJid: string): Promise<GroupMemberProfile> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return Promise.resolve(p);
    }
    const built = buildMemberProfile({
      id: `prof_${String(seq++)}`,
      groupJid,
      userJid,
      moneyBalance: 500_000_000n,
      totalMoneyEarned: 500_000_000n,
    });
    profiles.set(built.id, built);
    return Promise.resolve(built);
  };

  const findByGroupAndUser = (
    groupJid: string,
    userJid: string,
  ): Promise<GroupMemberProfile | null> => {
    for (const p of profiles.values()) {
      if (p.groupJid === groupJid && p.userJid === userJid) return Promise.resolve(p);
    }
    return Promise.resolve(null);
  };

  const applyData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] = next[k] + val.increment;
        if (val.decrement !== undefined) next[k] = next[k] - val.decrement;
      }
    }
    for (const k of ["experience", "pointsBalance", "limitBalance", "level"] as const) {
      const val = data[k] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof val === "number") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] = next[k] + val.increment;
        if (val.decrement !== undefined) next[k] = next[k] - val.decrement;
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.id, next);
    return next;
  };

  const tx = {
    groupMemberProfile: {
      updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) return Promise.resolve({ count: 0 });
        const cond = args.where.moneyBalance as { gte?: bigint } | undefined;
        if (cond?.gte !== undefined && found.moneyBalance < cond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyData(found, args.data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: (args: { where: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Not found");
        return Promise.resolve(found);
      },
      update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const found = profiles.get(args.where.id as string);
        if (!found) throw new Error("Not found");
        return Promise.resolve(applyData(found, args.data));
      },
    },
    tenantGroup: {
      findUnique: () =>
        Promise.resolve({
          groupJid: "120@g.us",
          treasuryBalance,
        } as unknown as TenantGroup),
      update: (args: { data: Record<string, unknown> }) => {
        if (typeof args.data.treasuryBalance === "bigint") {
          treasuryBalance = args.data.treasuryBalance;
        }
        return Promise.resolve({
          groupJid: "120@g.us",
          treasuryBalance,
        } as unknown as TenantGroup);
      },
    },
  };

  const txRepo = {
    create: (data: { note?: string }) => {
      if (data.note) txNotes.push(data.note);
      return Promise.resolve({});
    },
  };

  const db = {
    groupMemberProfile: { findMany: async () => [...profiles.values()] },
    $transaction: async <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  };

  return { profiles, txNotes, findOrCreate, findByGroupAndUser, txRepo, db };
}
