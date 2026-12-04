import type { GroupMemberProfile } from "@prisma/client";
import { buildMemberProfile } from "./factories";
import { GiftService } from "../../src/services/member/gift.service";
import { MemberAdminService } from "../../src/services/member/memberAdmin.service";

export function makeProfile(overrides: Partial<GroupMemberProfile> = {}): GroupMemberProfile {
  return buildMemberProfile({
    id: "profile-1",
    groupJid: "g@g.us",
    userJid: "u@s.net",
    pointsBalance: 0,
    limitBalance: 3,
    reservedLimit: 0,
    experience: 0,
    totalPointsEarned: 0,
    totalLimitsEarned: 3,
    totalGamesPlayed: 0,
    totalGamesWon: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastDailyClaimAt: null,
    level: 15,
    messageCount: 50,
    createdAt: new Date("1969-12-01T00:00:00Z"),
    updatedAt: new Date("2026-09-01T00:00:00Z"),
    ...overrides,
  });
}

export function makeGiftInput(overrides: {
  senderJid: string;
  recipientJid: string;
  amount: number;
  idempotencyKey?: string;
  participantJids?: string[];
  botJid?: string;
}) {
  return {
    groupJid: "g@g.us",
    senderJid: overrides.senderJid,
    recipientJid: overrides.recipientJid,
    amount: overrides.amount,
    idempotencyKey: overrides.idempotencyKey,
    participantJids: overrides.participantJids ?? [overrides.senderJid, overrides.recipientJid],
    botJid: overrides.botJid ?? "bot@s.net",
  };
}

export function makeGiftService(opts: {
  senderPoints: number;
  recipientPoints: number;
  updateManyCount: number;
  senderLimit?: number;
  recipientLimit?: number;
  existingIdempotencyKey?: string;
  onTxCreate?: (entry: unknown) => void;
}) {
  const senderProfile = makeProfile({
    id: "sender-1",
    userJid: "sender@s.whatsapp.net",
    pointsBalance: opts.senderPoints,
    limitBalance: opts.senderLimit ?? 5,
  });
  const recipientProfile = makeProfile({
    id: "recipient-1",
    userJid: "recipient@s.whatsapp.net",
    pointsBalance: opts.recipientPoints,
    limitBalance: opts.recipientLimit ?? 3,
  });

  const updatedSender = { ...senderProfile };
  const updatedRecipient = { ...recipientProfile };

  const profileRepo = {
    findOrCreate: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const userJid = args[1] as string;
      if (userJid.startsWith("sender")) return Promise.resolve(senderProfile);
      return Promise.resolve(recipientProfile);
    },
  };

  const txRepo = {
    findByIdempotencyKey: (key: string): Promise<object | null> => {
      if (opts.existingIdempotencyKey && key === opts.existingIdempotencyKey) {
        return Promise.resolve({ id: "existing" });
      }
      return Promise.resolve(null);
    },
    create: (entry: unknown, ...args: unknown[]): Promise<unknown> => {
      void args;
      opts.onTxCreate?.(entry);
      return Promise.resolve({});
    },
  };

  const mockTx = {
    groupMemberProfile: {
      updateMany: (...args: unknown[]): Promise<{ count: number }> => {
        void args;
        return Promise.resolve({ count: opts.updateManyCount });
      },
      findUniqueOrThrow: (...args: unknown[]): Promise<GroupMemberProfile> => {
        void args;
        return Promise.resolve(updatedSender);
      },
      update: (...args: unknown[]): Promise<GroupMemberProfile> => {
        void args;
        return Promise.resolve(updatedRecipient);
      },
    },
  };

  const db = {
    $transaction: <T>(fn: (tx: typeof mockTx) => Promise<T>) => fn(mockTx),
  };

  const service = new GiftService(profileRepo, txRepo, db);

  return { service, senderProfile, recipientProfile };
}

export function makeAdminService(opts: {
  pointsBalance?: number;
  limitBalance?: number;
  experience?: number;
  noProfile?: boolean;
}) {
  const pts = opts.pointsBalance ?? 0;
  const lim = opts.limitBalance ?? 3;
  const xp = opts.experience ?? 0;

  const profile = makeProfile({ pointsBalance: pts, limitBalance: lim, experience: xp });

  const economyService = {
    creditPoints: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const a = (args[0] as { amount: number }).amount;
      void args;
      return Promise.resolve(makeProfile({ pointsBalance: pts + a }));
    },
    setPoints: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const a = (args[0] as { amount: number }).amount;
      void args;
      return Promise.resolve(makeProfile({ pointsBalance: a }));
    },
    creditLimit: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const a = (args[0] as { amount: number }).amount;
      void args;
      return Promise.resolve(makeProfile({ limitBalance: lim + a }));
    },
    setLimit: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const a = (args[0] as { amount: number }).amount;
      void args;
      return Promise.resolve(makeProfile({ limitBalance: a }));
    },
    creditXp: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const a = (args[0] as { amount: number }).amount;
      void args;
      return Promise.resolve(makeProfile({ experience: xp + a }));
    },
    setXp: (...args: unknown[]): Promise<GroupMemberProfile> => {
      const a = (args[0] as { amount: number }).amount;
      void args;
      return Promise.resolve(makeProfile({ experience: a }));
    },
  };

  const profileRepo = {
    findByGroupAndUser: (...args: unknown[]): Promise<GroupMemberProfile | null> => {
      void args;
      if (opts.noProfile) return Promise.resolve(null);
      return Promise.resolve(profile);
    },
    addLimitToAll: () => Promise.resolve({ count: 0 }),
  };

  const service = new MemberAdminService(economyService, profileRepo);

  return { service };
}
