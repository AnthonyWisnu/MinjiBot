import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile } from "@prisma/client";

import { MemberEconomyService } from "../src/services/member/memberEconomy.service";
import { parseRpgState } from "../src/services/rpg/rpgState";
import { startNumberGuessV3 } from "../src/services/game/quizRulesV3.service";
import { capFragmentedGameReward, parseDailyGameRewards, reserveDailyGameReward } from "../src/services/game/rewards/dailyGameRewards";
import { buildCommandContext } from "./helpers/factories";
import { buildMemberProfile } from "./helpers/factories";

void test("kuota kemenangan disimpan, menjaga statistik, dan reset pada hari WIB", async () => {
  let profile = buildMemberProfile({ groupJid: "120@g.us", userJid: "6281@s.whatsapp.net" });
  const ledger = new Map<string, unknown>();
  const tx = {
    groupMemberProfile: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        const next: GroupMemberProfile = { ...profile };
        for (const key of ["pointsBalance", "totalPointsEarned", "experience", "totalGamesPlayed", "totalGamesWon"] as const) {
          const increment = (data[key] as { increment?: number } | undefined)?.increment ?? 0;
          next[key] += increment;
        }
        for (const key of ["moneyBalance", "totalMoneyEarned"] as const) {
          const increment = (data[key] as { increment?: bigint } | undefined)?.increment ?? 0n;
          next[key] += increment;
        }
        if (data.rpgState) next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
        profile = next;
        return { ...profile };
      },
    },
  };
  const service = new MemberEconomyService(
    {
      findOrCreate: async () => ({ ...profile }),
      findByGroupAndUser: async () => ({ ...profile }),
      findActiveByUser: async () => [{ ...profile }],
    },
    {
      findByIdempotencyKey: async (key) => ledger.get(key) ?? null,
      create: async (entry) => {
        if (entry.idempotencyKey) ledger.set(entry.idempotencyKey, entry);
        return entry;
      },
    },
    { $transaction: async (fn) => fn(tx as never) },
    { notifyLevelUp: async () => {} },
  );
  const start = Date.parse("2026-12-01T09:00:00+07:00");
  const input = {
    groupJid: profile.groupJid, userJid: profile.userJid, points: 5, xp: 20,
    money: 5_000n, correlationId: "corr", note: "kuis",
  };
  for (let i = 0; i < 20; i += 1) {
    const result = await service.awardGameWinBundle({ ...input, idempotencyKey: `win-${i}`, now: new Date(start + i * 15_000) });
    assert.equal(result.capped, false);
  }
  const capped = await service.awardGameWinBundle({
    ...input, idempotencyKey: "win-20", now: new Date(start + 20 * 15_000),
  });
  assert.deepEqual({ points: capped.points, xp: capped.xp, money: capped.money }, { points: 0, xp: 2, money: 0n });
  assert.equal(profile.totalGamesWon, 20);
  assert.equal(parseRpgState(profile.rpgState).dailyGameRewards.wins, 20);
  await assert.rejects(() => service.awardGameWinBundle({ ...input, idempotencyKey: "win-20" }), /sudah/i);
  const tomorrow = await service.awardGameWinBundle({
    ...input, idempotencyKey: "tomorrow", now: new Date(start + 86_400_000),
  });
  assert.equal(tomorrow.capped, false);
  assert.equal(parseRpgState(profile.rpgState).dailyGameRewards.wins, 1);
});

void test("tebak angka menolak rentang baru di bawah seratus", async () => {
  const context = buildCommandContext({ chatJid: "range-test@g.us", argsText: "99", args: ["99"] });
  const result = await startNumberGuessV3(context);
  assert.match(result.text, /minimal.*100/i);
});

void test("hadiah bertahap satu ronde dibatasi dan tidak menghabiskan kuota berulang", () => {
  const now = new Date("2026-12-01T09:00:00+07:00");
  let state = parseDailyGameRewards();
  let money = 0n;
  let points = 0;
  let xp = 0;
  for (let index = 0; index < 8; index += 1) {
    const reservation = reserveDailyGameReward(state, now, "family:one");
    assert.equal(reservation.allowed, true);
    const award = capFragmentedGameReward(reservation.next, "family:one", 3, 15, 3_000n);
    money += award.money;
    points += award.points;
    xp += award.xp;
    state = award.next;
  }
  assert.deepEqual({ money, points, xp, wins: state.wins }, { money: 10_000n, points: 8, xp: 40, wins: 1 });
  const restored = parseDailyGameRewards(JSON.parse(JSON.stringify(state)));
  assert.equal(capFragmentedGameReward(restored, "family:one", 3, 15, 3_000n).money, 0n);
});

void test("ronde tanpa kuota memberikan XP hiburan satu kali saja", () => {
  const now = new Date("2026-12-01T09:00:00+07:00");
  const state = { ...parseDailyGameRewards(), dateKey: "2026-12-01", wins: 20 };
  const first = reserveDailyGameReward(state, now, "bom:one");
  const second = reserveDailyGameReward(first.next, now, "bom:one");
  assert.equal(first.consolationXp, 2);
  assert.equal(second.consolationXp, 0);
  assert.equal(second.allowed, false);
});
