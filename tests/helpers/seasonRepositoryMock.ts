import {
  Prisma,
  type GroupClan,
  type GroupMemberProfile,
  type SeasonArchive,
  type SeasonLeaderboardSnapshot,
  type SeasonState,
  type TenantGroup,
} from "@prisma/client";

import { SeasonRepository } from "../../src/repositories/season.repository";

export interface SeasonMemory {
  state: SeasonState | null;
  groups: TenantGroup[];
  profiles: GroupMemberProfile[];
  clans: GroupClan[];
  archives: SeasonArchive[];
  snapshots: SeasonLeaderboardSnapshot[];
  ledger: Array<{ id: string; amount: bigint }>;
  codes: string[];
}

export function buildSeasonRepositoryMock(initial: Partial<SeasonMemory> = {}) {
  let store: SeasonMemory = {
    state: null,
    groups: [],
    profiles: [],
    clans: [],
    archives: [],
    snapshots: [],
    ledger: [],
    codes: [],
    ...initial,
  };
  let revision = 0;
  let failCodeDeletion = false;
  const matchesGroup = (group: TenantGroup, where: Prisma.TenantGroupWhereInput) => {
    const expiresAt = where.OR?.find((rule) => rule.expiresAt !== null)?.expiresAt;
    const minExpiry =
      expiresAt && typeof expiresAt === "object" && "gt" in expiresAt ? expiresAt.gt : undefined;
    return (
      (where.status === undefined || group.status === where.status) &&
      (where.isBlocked === undefined || group.isBlocked === where.isBlocked) &&
      (where.excludedFromGlobal === undefined ||
        group.excludedFromGlobal === where.excludedFromGlobal) &&
      (!group.expiresAt || !(minExpiry instanceof Date) || group.expiresAt > minExpiry)
    );
  };

  function delegates(read: () => SeasonMemory) {
    return {
      seasonState: {
        findUnique: async () => structuredClone(read().state),
        upsert: async ({ create }: { create: { id: string; startedAt: Date } }) => {
          const { id, startedAt } = create;
          return (read().state ??= {
            id,
            startedAt,
            updatedAt: startedAt,
            currentSeasonNumber: 0,
            seasonName: "Pre-Season (Masa Percobaan)",
            endsAt: null,
            durationDays: 30,
            autoResetEnabled: true,
            lastResetAt: null,
            lastResetBy: null,
            globalEventState: null,
          });
        },
        update: async ({ data }: { data: Partial<SeasonState> }) => {
          const state = read().state;
          if (!state) throw Error("SeasonState kosong");
          read().state = { ...state, ...data };
          return read().state;
        },
      },
      seasonArchive: {
        create: async ({ data }: { data: Omit<SeasonArchive, "id" | "createdAt"> }) => {
          if (read().archives.some((row) => row.seasonNumber === data.seasonNumber)) {
            throw Error("Arsip Season ganda");
          }
          const archive = { ...data, id: String(data.seasonNumber), createdAt: data.endedAt };
          read().archives.push(archive);
          return archive;
        },
        findUnique: async ({ where }: { where: { seasonNumber: number } }) =>
          read().archives.find((archive) => archive.seasonNumber === where.seasonNumber) ?? null,
        findMany: async () => [...read().archives].sort((a, b) => b.seasonNumber - a.seasonNumber),
        deleteMany: async () => {
          const count = read().archives.length;
          read().archives = [];
          return { count };
        },
      },
      seasonLeaderboardSnapshot: {
        createMany: async ({
          data,
        }: {
          data: Array<Omit<SeasonLeaderboardSnapshot, "id" | "createdAt">>;
        }) => {
          read().snapshots.push(
            ...data.map((row, index) => ({
              ...row,
              id: String(index),
              createdAt: new Date(),
            })),
          );
          return { count: data.length };
        },
        findMany: async ({
          where,
        }: {
          where: { seasonNumber: number; scope?: string; category?: string };
        }) =>
          read().snapshots.filter(
            (row) =>
              row.seasonNumber === where.seasonNumber &&
              (!where.scope || where.scope === row.scope) &&
              (!where.category || where.category === row.category),
          ),
        deleteMany: async () => {
          const count = read().snapshots.length;
          read().snapshots = [];
          return { count };
        },
      },
      tenantGroup: {
        count: async ({ where }: { where: Prisma.TenantGroupWhereInput }) =>
          read().groups.filter((group) => matchesGroup(group, where)).length,
        findMany: async () => read().groups,
        updateMany: async ({
          data,
        }: {
          data: { treasuryBalance: bigint; worldBossState: unknown };
        }) => {
          if (data.worldBossState !== Prisma.DbNull)
            throw Error("World Boss harus menjadi SQL NULL");
          for (const group of read().groups) {
            group.treasuryBalance = data.treasuryBalance;
            group.worldBossState = null;
          }
          return { count: read().groups.length };
        },
        update: async ({
          where,
          data,
        }: {
          where: { groupJid: string };
          data: Partial<TenantGroup>;
        }) =>
          Object.assign(read().groups.find((group) => group.groupJid === where.groupJid)!, data),
      },
      groupMemberProfile: {
        findMany: async ({
          where,
        }: {
          where?: {
            tenantGroup: Prisma.TenantGroupWhereInput;
            OR: Prisma.GroupMemberProfileWhereInput[];
          };
        }) => {
          if (!where) return read().profiles;
          return read().profiles.flatMap((profile) => {
            const group = read().groups.find((group) => group.groupJid === profile.groupJid);
            const eligible = where.OR.some(
              ({ level, experience }) =>
                (typeof level === "object" && profile.level > Number(level.gt)) ||
                (typeof experience === "object" && profile.experience > Number(experience.gt)),
            );
            if (!eligible || !group || !matchesGroup(group, where.tenantGroup)) return [];
            return [
              {
                ...profile,
                tenantGroup: { name: group.name, excludedFromGlobal: group.excludedFromGlobal },
              },
            ];
          });
        },
        updateMany: async ({ data }: { data: Partial<GroupMemberProfile> }) => {
          for (const profile of read().profiles) Object.assign(profile, data);
          return { count: read().profiles.length };
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<GroupMemberProfile>;
        }) => Object.assign(read().profiles.find((profile) => profile.id === where.id)!, data),
      },
      groupClan: {
        findMany: async ({ where }: { where: { tenantGroup: Prisma.TenantGroupWhereInput } }) =>
          read().clans.flatMap((clan) => {
            const group = read().groups.find((group) => group.groupJid === clan.groupJid);
            if (!group || !matchesGroup(group, where.tenantGroup)) return [];
            return [
              {
                ...clan,
                tenantGroup: { name: group.name, excludedFromGlobal: group.excludedFromGlobal },
              },
            ];
          }),
        updateMany: async ({ data }: { data: Partial<GroupClan> }) => {
          for (const clan of read().clans) Object.assign(clan, data);
          return { count: read().clans.length };
        },
      },
      groupRedeemCode: {
        deleteMany: async () => {
          if (failCodeDeletion) throw Error("Simulasi gagal menghapus kode redeem");
          const count = read().codes.length;
          read().codes = [];
          return { count };
        },
      },
    };
  }

  const db = {
    ...delegates(() => store),
    $transaction: async <T>(work: (tx: ReturnType<typeof delegates>) => Promise<T>) => {
      const startedAt = revision;
      const working = structuredClone(store);
      const result = await work(delegates(() => working));
      if (startedAt !== revision) {
        throw new Prisma.PrismaClientKnownRequestError("Seri transaksi berubah", {
          code: "P2034",
          clientVersion: "test",
        });
      }
      store = working;
      revision++;
      return result;
    },
  };
  const repository = new SeasonRepository(
    db as unknown as ConstructorParameters<typeof SeasonRepository>[0],
  );
  return {
    repository,
    get memory() {
      return store;
    },
    failCodeDeletion() {
      failCodeDeletion = true;
    },
  };
}
