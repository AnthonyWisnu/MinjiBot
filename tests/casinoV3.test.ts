import assert from "node:assert/strict";
import test from "node:test";
import { applyEvenOddsTableFee, getCasinoBetCap } from "../src/services/game/casino/casinoBet.policy";
import { reserveCasinoXp } from "../src/services/game/casino/casinoXp.policy";
import { rollSlot } from "../src/services/game/casino/slot.rules";
import { createDefaultRpgState, parseRpgState, serializeRpgState } from "../src/services/rpg/rpgState";
import { CasinoPackService } from "../src/services/game/casinoPack.service";
import { SlotGameService } from "../src/services/game/slotGame.service";
import { buildCommandContext, buildMemberProfile } from "./helpers/factories";
import type { GroupMemberProfile } from "@prisma/client";

void test("slot memiliki nilai pengembalian 95% dan tarif mengikuti level", () => {
  const probabilities = [1, 4, 50, 45];
  const rolls = [0.005, 0.02, 0.10, 0.90].map((value) => rollSlot(() => value));
  assert.deepEqual(rolls.map((roll) => roll.payoutPercent), [1000, 500, 130, 0]);
  const expectedPayout = rolls.reduce((sum, roll, index) => sum + roll.payoutPercent * (probabilities[index] ?? 0), 0);
  assert.equal(expectedPayout, 9_500);
  assert.ok(getCasinoBetCap(1) < getCasinoBetCap(100));
  assert.equal(getCasinoBetCap(1_000), 15_000_000n);
});

void test("biaya meja memberikan house edge 5% untuk peluang seimbang", () => {
  const bet = 100_000n;
  const win = applyEvenOddsTableFee(bet, bet);
  const loss = applyEvenOddsTableFee(bet, -bet);
  assert.equal(win.fee, 5_000n);
  assert.equal((win.delta + loss.delta) / 2n, -5_000n);
});

void test("batas XP kasino berlaku lintas transaksi dan reset WIB", () => {
  const now = Date.parse("2026-12-01T09:00:00+07:00");
  const initial = createDefaultRpgState();
  const first = reserveCasinoXp(initial, 440, now);
  const second = reserveCasinoXp(first.nextState, 40, now + 15_000);
  assert.equal(second.xp, 10);
  const restored = parseRpgState(serializeRpgState(second.nextState));
  assert.equal(reserveCasinoXp(restored, 10, now + 30_000).xp, 0);
  assert.equal(reserveCasinoXp(restored, 10, now + 86_400_000).xp, 10);
});

void test("slot memutasi rupiah, ledger, cooldown, dan batas XP dalam satu transaksi", async () => {
  const now = Date.parse("2026-12-01T09:00:00+07:00");
  const state = createDefaultRpgState();
  state.dailyCasinoXp = { dateKey: "2026-12-01", amount: 440 };
  let profile = buildMemberProfile({ moneyBalance: 25_000n, rpgState: serializeRpgState(state) });
  const entries: Array<{ amount: bigint | number; asset: string }> = [];
  const tx = {
    groupMemberProfile: {
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        const next: GroupMemberProfile = { ...profile };
        for (const key of ["moneyBalance", "totalMoneyEarned"] as const) {
          const op = data[key] as { increment?: bigint; decrement?: bigint } | undefined;
          next[key] += (op?.increment ?? 0n) - (op?.decrement ?? 0n);
        }
        for (const key of ["experience", "totalGamesPlayed", "totalGamesWon"] as const) {
          next[key] += (data[key] as { increment?: number } | undefined)?.increment ?? 0;
        }
        next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
        profile = next;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...profile }),
    },
    groupMemberTransaction: { create: async ({ data }: { data: { amount: bigint | number; asset: string } }) => { entries.push(data); } },
  };
  const service = new SlotGameService(
    { findOrCreate: async () => ({ ...profile }) } as never,
    { $transaction: async (fn: (value: typeof tx) => Promise<string>) => fn(tx) } as never,
    () => 0.02,
    () => now,
  );
  const context = buildCommandContext();
  const result = await service.play(context);
  assert.match(result, /JACKPOT/);
  assert.equal(profile.moneyBalance, 45_000n);
  assert.equal(profile.experience, 10);
  assert.equal(parseRpgState(profile.rpgState).dailyCasinoXp.amount, 450);
  assert.ok(entries.some((entry) => entry.asset === "MONEY" && entry.amount === 20_000n));
  assert.match(await service.play(context), /Tunggu/);
});

void test("blackjack mengunci taruhan escrow dan memberi net profit 95% (House Edge 5%)", async () => {
  const now = Date.parse("2026-12-01T10:00:00+07:00");
  let profile = buildMemberProfile({
    groupJid: "120@g.us",
    userJid: "6281@s.whatsapp.net",
    level: 20,
    moneyBalance: 500_000n,
  });
  // Card draws: Player [10, 9] = 19; Dealer [10, 8] = 18
  const picks = [8, 0, 7, 0, 8, 1, 6, 1];
  let idx = 0;
  const tx = {
    groupMemberProfile: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        const next: GroupMemberProfile = { ...profile };
        const mOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
        if (mOp?.increment) next.moneyBalance += mOp.increment;
        if (mOp?.decrement) next.moneyBalance -= mOp.decrement;
        if ("rpgState" in data) next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
        profile = next;
        return { ...profile };
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const gte = (where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (gte !== undefined && profile.moneyBalance < gte) return { count: 0 };
        const next: GroupMemberProfile = { ...profile };
        const mOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
        if (mOp?.increment) next.moneyBalance += mOp.increment;
        if (mOp?.decrement) next.moneyBalance -= mOp.decrement;
        if ("rpgState" in data) next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
        profile = next;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...profile }),
    },
  };
  const service = new CasinoPackService(
    { findOrCreate: async () => Promise.resolve({ ...profile }) },
    { create: async () => Promise.resolve() },
    {
      intBetween: (min, max) => {
        const val = picks[idx % picks.length] ?? min;
        idx += 1;
        return Math.max(min, Math.min(max, val));
      },
      chance: () => false,
    },
    { $transaction: async <T>(fn: (arg: typeof tx) => Promise<T>) => fn(tx) },
  );

  const started = await service.startBlackjack("120@g.us", "6281@s.whatsapp.net", 100_000n, now);
  assert.equal(started.finished, false);
  assert.equal(profile.moneyBalance, 400_000n); // escrow dipotong saat deal

  const stood = await service.actionBlackjack("120@g.us", "6281@s.whatsapp.net", "stand", now + 1_000);
  assert.equal(stood.finished, true);
  assert.match(stood.text, /BLACKJACK: MENANG/);
  assert.equal(profile.moneyBalance, 595_000n); // +100rb principal + 95rb profit (5% house edge)
});
