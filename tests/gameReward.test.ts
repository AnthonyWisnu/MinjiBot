import { test } from "node:test";
import assert from "node:assert/strict";
import { GameRewardService } from "../src/services/game/gameReward.service";
import { KUIS_REWARD, TEBAKKATA_REWARD, TEBAKEMOJI_REWARD, TEBAKANGKA_REWARD, FAMILY100_REWARD, getTebakangkaReward } from "../src/services/game/gameReward.constants";
import { makeEconomy } from "./helpers/gameReward.fixture";

void test("Hadiah kuis adalah 5 poin dan 25 XP", () => {
  assert.equal(KUIS_REWARD.CORRECT_POINTS, 5);
  assert.equal(KUIS_REWARD.CORRECT_XP, 25);
  assert.equal(KUIS_REWARD.WRONG_XP, 5);
});

void test("Hadiah tebak kata adalah 5 poin dan 25 XP", () => {
  assert.equal(TEBAKKATA_REWARD.CORRECT_POINTS, 5);
  assert.equal(TEBAKKATA_REWARD.CORRECT_XP, 25);
  assert.equal(TEBAKKATA_REWARD.SURRENDER_XP, 10);
});

void test("Hadiah tebak emoji adalah 4 poin dan 20 XP", () => {
  assert.equal(TEBAKEMOJI_REWARD.CORRECT_POINTS, 4);
  assert.equal(TEBAKEMOJI_REWARD.CORRECT_XP, 20);
  assert.equal(TEBAKEMOJI_REWARD.SURRENDER_XP, 10);
});

void test("Hadiah tebak angka mengikuti tingkat percobaan", () => {
  const { points, xp } = getTebakangkaReward(1);
  assert.equal(points, TEBAKANGKA_REWARD.BAND_1_3.POINTS);
  assert.equal(xp, TEBAKANGKA_REWARD.BAND_1_3.XP);
});

void test("Reward constants: tebakangka attempt 3 is still band 1-3", () => {
  const { points } = getTebakangkaReward(3);
  assert.equal(points, 8);
});

void test("Tebak angka percobaan 4 memberi 6 poin dan 30 XP", () => {
  const { points, xp } = getTebakangkaReward(4);
  assert.equal(points, 6);
  assert.equal(xp, 30);
});

void test("Reward constants: tebakangka attempt 7 is still band 4-7", () => {
  const { points } = getTebakangkaReward(7);
  assert.equal(points, 6);
});

void test("Tebak angka percobaan 8 memberi 4 poin dan 20 XP", () => {
  const { points, xp } = getTebakangkaReward(8);
  assert.equal(points, 4);
  assert.equal(xp, 20);
});

void test("Batas Family 100 adalah 8 poin dan 40 XP per ronde", () => {
  assert.equal(FAMILY100_REWARD.CAP_POINTS, 8);
  assert.equal(FAMILY100_REWARD.CAP_XP, 40);
});

void test("GameRewardService: awardKuisCorrect credits points, XP, and game stat", async () => {
  const { economy, calls } = makeEconomy();
  const service = new GameRewardService(economy);
  const result = await service.awardKuisCorrect("g@g.us", "u@s.whatsapp.net", "round-1", "corr-1");
  assert.equal(result.points, 5);
  assert.equal(result.xp, 25);
  assert.equal(calls.filter((c) => c.method === "creditPoints").length, 1);
  assert.equal(calls.filter((c) => c.method === "creditXp").length, 1);
  assert.equal(calls.filter((c) => c.method === "recordGameResult").length, 1);
});

void test("GameRewardService: awardKuisWrongParticipation only credits XP", async () => {
  const { economy, calls } = makeEconomy();
  const service = new GameRewardService(economy);
  const awarded = await service.awardKuisWrongParticipation(
    "g@g.us",
    "u@s.whatsapp.net",
    "round-1",
    "corr-1",
  );
  assert.ok(awarded);
  assert.equal(calls.filter((c) => c.method === "creditPoints").length, 0);
  assert.equal(calls.filter((c) => c.method === "creditXp").length, 1);
  assert.equal(calls[0]?.amount, KUIS_REWARD.WRONG_XP);
});

void test("GameRewardService: duplicate key is swallowed and returns false", async () => {
  const { economy } = makeEconomy({ throwDuplicate: true });
  const service = new GameRewardService(economy);
  const awarded = await service.awardKuisWrongParticipation(
    "g@g.us",
    "u@s.whatsapp.net",
    "round-1",
    "corr-1",
  );
  assert.equal(awarded, false);
});

void test("GameRewardService: awardTebakAngkaCorrect uses tiered reward", async () => {
  const { economy, calls } = makeEconomy();
  const service = new GameRewardService(economy);
  const result = await service.awardTebakAngkaCorrect(
    "g@g.us",
    "u@s.whatsapp.net",
    "round-1",
    2,
    "corr-1",
  );
  assert.equal(result.points, 8);
  assert.equal(result.xp, 40);
  assert.equal(calls.find((c) => c.method === "creditPoints")?.amount, 8);
});

void test("GameRewardService: awardFamily100Answer respects cap", async () => {
  const { economy, calls } = makeEconomy();
  const service = new GameRewardService(economy);
  // User already at cap.
  const result = await service.awardFamily100Answer(
    "g@g.us",
    "u@s.whatsapp.net",
    "round-1",
    "kompor",
    "corr-1",
    FAMILY100_REWARD.CAP_POINTS,
    FAMILY100_REWARD.CAP_XP,
  );
  assert.ok(result.capped);
  assert.equal(result.points, 0);
  assert.equal(calls.length, 0);
});

void test("GameRewardService: awardFamily100Answer awards partial when near cap", async () => {
  const { economy, calls } = makeEconomy();
  const service = new GameRewardService(economy);
  // Sisa ruang tiga poin sebelum batas ronde.
  const result = await service.awardFamily100Answer(
    "g@g.us",
    "u@s.whatsapp.net",
    "round-1",
    "panci",
    "corr-1",
    5,
    0,
  );
  assert.ok(!result.capped);
  assert.equal(result.points, 3);
  assert.ok(calls.some((c) => c.method === "creditPoints" && c.amount === 3));
});
