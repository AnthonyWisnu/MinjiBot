import { test } from "node:test";
import assert from "node:assert/strict";
import { GameService } from "../src/services/game/game.service";
import { KUIS_REWARD, TEBAKKATA_REWARD } from "../src/services/game/gameReward.constants";
import { makeFakeRewardService, makeGameContext, DETERMINISTIC_BANK } from "./helpers/gameReward.fixture";

void test("GameService: kuis correct answer awards points and XP", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 10, DETERMINISTIC_BANK);
  const ctx = makeGameContext();

  // Start game.
  await gameService.startOrAnswerQuiz(ctx, "kuis");

  // Answer correctly.
  const answerCtx = makeGameContext({ argsText: "jakarta" });
  const result = await gameService.startOrAnswerQuiz(answerCtx, "kuis");

  assert.match(result, /Benar/);
  assert.match(result, /\+5/);
  assert.ok(spy.creditedPoints.some((c) => c.points === 5));
  assert.ok(spy.creditedXp.some((c) => c.xp === 25));
});

void test("GameService: kuis wrong answer awards wrong XP once per user", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 10, DETERMINISTIC_BANK);
  const ctx = makeGameContext();

  await gameService.startOrAnswerQuiz(ctx, "kuis");

  // First wrong answer.
  const wrong1 = makeGameContext({ argsText: "bandung" });
  await gameService.startOrAnswerQuiz(wrong1, "kuis");

  // Second wrong answer from same user.
  const wrong2 = makeGameContext({ argsText: "surabaya" });
  await gameService.startOrAnswerQuiz(wrong2, "kuis");

  // Only 1 wrong XP credited.
  const wrongXpCalls = spy.creditedXp.filter((c) => c.xp === KUIS_REWARD.WRONG_XP);
  assert.equal(wrongXpCalls.length, 1);
});

void test("GameService: tebakangka tracks attempts and rewards correct tier", async () => {
  const { service, spy } = makeFakeRewardService();
  // Fix random to target = 5.
  const gameService = new GameService(service, () => 5, DETERMINISTIC_BANK);
  const ctx = makeGameContext({ commandName: "tebakangka" });

  await gameService.startOrAnswerQuiz(ctx, "tebakangka");

  // Wrong attempt 1.
  await gameService.startOrAnswerQuiz(
    makeGameContext({ argsText: "3", commandName: "tebakangka" }),
    "tebakangka",
  );
  // Wrong attempt 2.
  await gameService.startOrAnswerQuiz(
    makeGameContext({ argsText: "4", commandName: "tebakangka" }),
    "tebakangka",
  );
  // Percobaan ketiga menggunakan hadiah tingkat pertama.
  const result = await gameService.startOrAnswerQuiz(
    makeGameContext({ argsText: "5", commandName: "tebakangka" }),
    "tebakangka",
  );

  assert.match(result, /Benar/);
  assert.match(result, /\+8/);
  assert.ok(spy.creditedPoints.some((c) => c.points === 8));
});

void test("GameService: tebakangka attempt 4 yields band 4-7 reward", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 10, DETERMINISTIC_BANK);
  const ctx = makeGameContext({ commandName: "tebakangka" });

  await gameService.startOrAnswerQuiz(ctx, "tebakangka");
  // 3 wrong attempts.
  for (const n of [1, 2, 3]) {
    await gameService.startOrAnswerQuiz(
      makeGameContext({ argsText: String(n), commandName: "tebakangka" }),
      "tebakangka",
    );
  }
  // Correct on attempt 4.
  const result = await gameService.startOrAnswerQuiz(
    makeGameContext({ argsText: "10", commandName: "tebakangka" }),
    "tebakangka",
  );
  assert.match(result, /\+6/);
  assert.ok(spy.creditedPoints.some((c) => c.points === 6));
});

void test("GameService: family100 multiple users get independent rewards", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);

  await gameService.startOrAnswerQuiz(makeGameContext({ commandName: "family100" }), "family100");

  // User A answers "kompor".
  const ctxA = makeGameContext({
    senderUserJid: "userA@s.whatsapp.net",
    argsText: "kompor",
    commandName: "family100",
  });
  await gameService.startOrAnswerQuiz(ctxA, "family100");

  // User B answers "panci".
  const ctxB = makeGameContext({
    senderUserJid: "userB@s.whatsapp.net",
    argsText: "panci",
    commandName: "family100",
  });
  await gameService.startOrAnswerQuiz(ctxB, "family100");

  // Both should have received points.
  assert.ok(spy.creditedPoints.some((c) => c.userJid === "userA@s.whatsapp.net"));
  assert.ok(spy.creditedPoints.some((c) => c.userJid === "userB@s.whatsapp.net"));
});

void test("GameService: family100 duplicate answer not rewarded again", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);

  await gameService.startOrAnswerQuiz(makeGameContext({ commandName: "family100" }), "family100");

  const ctxA = makeGameContext({
    senderUserJid: "userA@s.whatsapp.net",
    argsText: "kompor",
    commandName: "family100",
  });
  await gameService.startOrAnswerQuiz(ctxA, "family100");

  const pointsBefore = spy.creditedPoints.length;

  // Same answer again.
  const ctxA2 = makeGameContext({
    senderUserJid: "userA@s.whatsapp.net",
    argsText: "kompor",
    commandName: "family100",
  });
  const dupResult = await gameService.startOrAnswerQuiz(ctxA2, "family100");
  assert.match(dupResult, /sudah ditemukan/);
  assert.equal(spy.creditedPoints.length, pointsBefore); // No new credits.
});

void test("GameService: family100 surrender preserves prior rewards (no refund)", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);

  await gameService.startOrAnswerQuiz(makeGameContext({ commandName: "family100" }), "family100");

  const ctxA = makeGameContext({
    senderUserJid: "userA@s.whatsapp.net",
    argsText: "kompor",
    commandName: "family100",
  });
  await gameService.startOrAnswerQuiz(ctxA, "family100");

  const pointsAfterAnswer = spy.creditedPoints.length;
  assert.ok(pointsAfterAnswer > 0);

  // Surrender , rewards already committed, no deduction.
  await gameService.surrender(makeGameContext());
  // Points remain the same.
  assert.equal(spy.creditedPoints.length, pointsAfterAnswer);
});

void test("GameService: tebakkata surrender awards XP only to wrong participants", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);

  await gameService.startOrAnswerQuiz(makeGameContext({ commandName: "tebakkata" }), "tebakkata");

  // User A answers wrong.
  const ctxA = makeGameContext({
    senderUserJid: "userA@s.whatsapp.net",
    argsText: "salah",
    commandName: "tebakkata",
  });
  await gameService.startOrAnswerQuiz(ctxA, "tebakkata");

  spy.creditedXp.length = 0; // Reset to track only surrender credits.

  // Surrender.
  await gameService.surrender(makeGameContext({ senderUserJid: "userA@s.whatsapp.net" }));

  // UserA should get surrender XP.
  assert.ok(
    spy.creditedXp.some(
      (c) => c.userJid === "userA@s.whatsapp.net" && c.xp === TEBAKKATA_REWARD.SURRENDER_XP,
    ),
  );
});

void test("GameService: .nyerah with no wrong participants gives no XP", async () => {
  const { service, spy } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);

  await gameService.startOrAnswerQuiz(makeGameContext({ commandName: "tebakkata" }), "tebakkata");
  spy.creditedXp.length = 0;

  // Surrender without anyone having answered.
  await gameService.surrender(makeGameContext());
  assert.equal(spy.creditedXp.length, 0);
});

void test("GameService: game not stored in memory after correct answer", async () => {
  const { service } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);
  const ctx = makeGameContext();

  await gameService.startOrAnswerQuiz(ctx, "kuis");
  await gameService.startOrAnswerQuiz(makeGameContext({ argsText: "jakarta" }), "kuis");

  // After correct answer, no active game session.
  const afterResult = await gameService.startOrAnswerQuiz(
    makeGameContext({ argsText: "x" }),
    "kuis",
  );
  assert.match(afterResult, /Belum ada/);
});

void test("GameService: different groups have isolated sessions", async () => {
  const { service } = makeFakeRewardService();
  const gameService = new GameService(service, () => 1, DETERMINISTIC_BANK);

  const ctxGroup1 = makeGameContext({ chatJid: "group1@g.us" });
  const ctxGroup2 = makeGameContext({ chatJid: "group2@g.us" });

  await gameService.startOrAnswerQuiz(ctxGroup1, "kuis");

  // Group 2 has no session.
  const result = await gameService.startOrAnswerQuiz(
    makeGameContext({ chatJid: "group2@g.us", argsText: "jakarta" }),
    "kuis",
  );
  assert.match(result, /Belum ada/);

  // Group 2 starts its own.
  await gameService.startOrAnswerQuiz(ctxGroup2, "kuis");

  // Both groups independently active.
  const r1 = await gameService.startOrAnswerQuiz(
    makeGameContext({ chatJid: "group1@g.us", argsText: "bandung" }),
    "kuis",
  );
  const r2 = await gameService.startOrAnswerQuiz(
    makeGameContext({ chatJid: "group2@g.us", argsText: "bandung" }),
    "kuis",
  );
  assert.equal(r1, r2); // Both return wrong answer.
});
