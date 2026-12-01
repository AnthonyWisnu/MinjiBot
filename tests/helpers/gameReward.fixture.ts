import { GameRewardService } from "../../src/services/game/gameReward.service";
import { DuplicateOperationError } from "../../src/types/memberEconomy";
import type { CommandContext } from "../../src/types/command";

interface RewardCall {
  method: string;
  groupJid: string;
  userJid: string;
  amount: number;
  idempotencyKey?: string;
}

export function makeEconomy(opts: { throwDuplicate?: boolean } = {}) {
  const calls: RewardCall[] = [];

  return {
    economy: {
      creditPoints: (input: {
        groupJid: string;
        userJid: string;
        amount: number;
        idempotencyKey?: string;
      }): Promise<unknown> => {
        if (opts.throwDuplicate) return Promise.reject(new DuplicateOperationError());
        calls.push({
          method: "creditPoints",
          groupJid: input.groupJid,
          userJid: input.userJid,
          amount: input.amount,
          idempotencyKey: input.idempotencyKey,
        });
        return Promise.resolve(null);
      },
      creditXp: (input: {
        groupJid: string;
        userJid: string;
        amount: number;
        idempotencyKey?: string;
      }): Promise<unknown> => {
        if (opts.throwDuplicate) return Promise.reject(new DuplicateOperationError());
        calls.push({
          method: "creditXp",
          groupJid: input.groupJid,
          userJid: input.userJid,
          amount: input.amount,
          idempotencyKey: input.idempotencyKey,
        });
        return Promise.resolve(null);
      },
      recordGameResult: (input: {
        groupJid: string;
        userJid: string;
        won: boolean;
        idempotencyKey?: string;
      }): Promise<unknown> => {
        if (opts.throwDuplicate) return Promise.reject(new DuplicateOperationError());
        calls.push({
          method: "recordGameResult",
          groupJid: input.groupJid,
          userJid: input.userJid,
          amount: input.won ? 1 : 0,
        });
        return Promise.resolve(null);
      },
    },
    calls,
  };
}

interface FakeRewardService {
  calls: string[];
  creditedPoints: { userJid: string; points: number }[];
  creditedXp: { userJid: string; xp: number }[];
}

const FIXED_KUIS_BANK = [{ prompt: "Apa ibu kota Indonesia?", answers: ["jakarta"] }];

const FIXED_FAMILY100_BANK = [
  {
    prompt: "Sebutkan benda di dapur.",
    answers: ["kompor", "panci", "wajan", "pisau", "sendok", "piring"],
  },
];

const FIXED_TEBAKKATA_BANK = [{ prompt: "Tebak kata.", answers: ["keyboard"] }];

const FIXED_TEBAKEMOJI_BANK = [{ prompt: "Tebak emoji.", answers: ["rumah sakit"] }];

export const DETERMINISTIC_BANK = {
  kuis: FIXED_KUIS_BANK,
  family100: FIXED_FAMILY100_BANK,
  tebakkata: FIXED_TEBAKKATA_BANK,
  tebakemoji: FIXED_TEBAKEMOJI_BANK,
};

export function makeFakeRewardService(): { service: GameRewardService; spy: FakeRewardService } {
  const spy: FakeRewardService = { calls: [], creditedPoints: [], creditedXp: [] };

  const fakeMethods = {
    creditPoints: (input: {
      groupJid: string;
      userJid: string;
      amount: number;
    }): Promise<unknown> => {
      spy.creditedPoints.push({ userJid: input.userJid, points: input.amount });
      return Promise.resolve(null);
    },
    creditXp: (input: { groupJid: string; userJid: string; amount: number }): Promise<unknown> => {
      spy.creditedXp.push({ userJid: input.userJid, xp: input.amount });
      return Promise.resolve(null);
    },
    recordGameResult: (): Promise<unknown> => {
      spy.calls.push("recordGameResult");
      return Promise.resolve(null);
    },
  };

  const rewardService = new GameRewardService(fakeMethods);
  return { service: rewardService, spy };
}

export function makeGameContext(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    socket: {} as never,
    message: {} as never,
    chatJid: "120@g.us",
    senderJid: "628@s.whatsapp.net",
    senderUserJid: "628@s.whatsapp.net",
    senderAltJids: ["628@s.whatsapp.net"],
    isGroup: true,
    commandName: "kuis",
    args: [],
    argsText: "",
    text: ".kuis",
    mentionedJids: [],
    role: "MEMBER",
    reply: () => Promise.resolve(undefined),
    ...overrides,
  };
}
