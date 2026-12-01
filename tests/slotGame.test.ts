import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_SLOT_BET, MIN_SLOT_BET, SlotGameService } from "../src/services/game/slotGame.service";
import type { CommandContext } from "../src/types/command";

function makeMockContext(isGroup = true): CommandContext {
  return {
    socket: {} as never,
    message: {} as never,
    chatJid: "120@g.us",
    senderJid: "628@s.whatsapp.net",
    senderUserJid: "628@s.whatsapp.net",
    senderAltJids: ["628@s.whatsapp.net"],
    isGroup,
    commandName: "slot",
    args: [],
    argsText: "",
    text: ".slot",
    mentionedJids: [],
    role: "MEMBER",
    reply: () => Promise.resolve(undefined),
  };
}

function createSlotHarness(moneyBalance: bigint, level = 1) {
  let balance = moneyBalance;
  const profile = {
    id: "profile-1",
    groupJid: "120@g.us",
    userJid: "628@s.whatsapp.net",
    moneyBalance: balance,
    bankBalance: 0n,
    pointsBalance: 0,
    experience: 0,
    level,
    totalMoneyEarned: 0n,
    totalPointsEarned: 0,
    totalLimitsEarned: 0,
    rpgState: null as unknown,
  };
  const mockRepo = {
    findOrCreate: () => Promise.resolve({ ...profile, moneyBalance: balance }),
  };
  const mockPrisma: Record<string, unknown> = {
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(mockPrisma),
    groupMemberProfile: {
      updateMany: (args: { data?: { moneyBalance?: { increment?: bigint; decrement?: bigint } } }) => {
        const inc = args.data?.moneyBalance?.increment ?? 0n;
        const dec = args.data?.moneyBalance?.decrement ?? 0n;
        balance = balance + inc - dec;
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: () => Promise.resolve({ ...profile, moneyBalance: balance }),
    },
    groupMemberTransaction: {
      create: () => Promise.resolve({}),
    },
    tenantGroup: {
      findUnique: () => Promise.resolve({ treasuryBalance: 500_000_000n }),
    },
  };
  return { mockRepo, mockPrisma };
}

void test("SlotGame: config constants use Rupiah scale", () => {
  assert.equal(MIN_SLOT_BET, 5_000n);
  assert.equal(MAX_SLOT_BET, 15_000_000n);
});

void test("SlotGame: rejects private chat", async () => {
  const service = new SlotGameService();
  const result = await service.play(makeMockContext(false));
  assert.match(result, /hanya bisa dimainkan di grup/);
});

void test("SlotGame: rejects if wallet balance is less than bet", async () => {
  const { mockRepo, mockPrisma } = createSlotHarness(2_000n);
  const service = new SlotGameService(mockRepo as never, mockPrisma as never, () => 0.99, () => 1_700_000_000_000);
  const result = await service.play(makeMockContext());
  assert.match(result, /Saldo dompet tidak cukup/);
});

void test("SlotGame: applies normal wallet bet limits for Super Owner too", async () => {
  const { mockRepo, mockPrisma } = createSlotHarness(0n);
  const service = new SlotGameService(mockRepo as never, mockPrisma as never, () => 0.99, () => 1_700_000_000_000);
  const ctx = makeMockContext();
  ctx.role = "SUPER_OWNER";
  const result = await service.play(ctx);
  assert.match(result, /Saldo dompet tidak cukup/);
});

void test("SlotGame: accepts custom Rupiah bet amount", async () => {
  const { mockRepo, mockPrisma } = createSlotHarness(100_000n, 5);
  const service = new SlotGameService(mockRepo as never, mockPrisma as never, () => 0.6, () => 1_700_000_000_000);
  const ctx = makeMockContext();
  ctx.args = ["20rb"];
  ctx.argsText = "20rb";
  const result = await service.play(ctx);
  assert.match(result, /MINJI SLOT/);
  assert.match(result, /Taruhan\s*:\s*Rp 20\.000/);
});

void test("SlotGame: rejects custom bet exceeding balance or cap", async () => {
  const { mockRepo, mockPrisma } = createSlotHarness(30_000n, 1);
  const service = new SlotGameService(mockRepo as never, mockPrisma as never, () => 0.6, () => 1_700_000_000_000);
  const ctx = makeMockContext();
  ctx.args = ["50rb"];
  ctx.argsText = "50rb";
  const result = await service.play(ctx);
  assert.match(result, /Saldo dompet tidak cukup/);
});

void test("SlotGame: accepts allin bet capped by level and shows warning when rungkad", async () => {
  const { mockRepo, mockPrisma } = createSlotHarness(500_000n, 1);
  const service = new SlotGameService(mockRepo as never, mockPrisma as never, () => 0.99, () => 1_700_000_000_000);
  const ctx = makeMockContext();
  ctx.args = ["allin"];
  ctx.argsText = "allin";
  const result = await service.play(ctx);
  assert.match(result, /MINJI SLOT/);
  assert.match(result, /Taruhan\s*:\s*Rp 150\.000/);
  assert.match(result, /menghabiskan uangmu/);
});
