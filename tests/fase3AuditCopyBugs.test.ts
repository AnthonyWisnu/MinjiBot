import assert from "node:assert/strict";
import test from "node:test";

import { formatProposalReply } from "../src/commands/fun/fun/couple.formatter";
import { formatClanInfo } from "../src/commands/fun/socialEconomy/clan.formatter";
import { formatBudgetDistributionText } from "../src/commands/rpg/politics/presidencyBudget.formatter";
import { formatCommodityMarketMessage } from "../src/commands/rpg/raid/farm.formatter";
import { COUPLE_BONUS_MONEY } from "../src/services/fun/couple.service";
import { formatBoard } from "../src/services/game/core/gameFormatters.helper";
import { GameService } from "../src/services/game/game.service";
import { QuickQuizService } from "../src/services/game/quickQuiz.service";
import { WerewolfService } from "../src/services/game/werewolf.service";
import { DataPrivacyService } from "../src/services/privacy/dataPrivacy.service";
import { INSURANCE_MAP } from "../src/services/rpg/careerPrestigeCatalog";
import { ALCHEMY_RECIPE_MAP } from "../src/services/rpg/catalogs/alchemyRecipes.catalog";
import { FARM_CROP_CATALOG } from "../src/services/rpg/raid/raid.catalog";
import { formatRupiah } from "../src/utils/currency";
import { buildCommandContext } from "./helpers/factories";

void test("Fase 3 Bug 1: presidency budget header never produces double-bold *[ *...* ]*", () => {
  const { text } = formatBudgetDistributionText("*PENCAIRAN ANGGARAN PRESIDEN*", "warga aktif", {
    presidentJid: "628111@s.whatsapp.net",
    requestedAmount: 1_000_000n,
    distributedTotal: 1_000_000n,
    perMember: 500_000n,
    recipients: ["628222@s.whatsapp.net", "628333@s.whatsapp.net"],
    remainingTreasury: 9_000_000n,
    totalPresidentDistributed: 1_000_000n,
  });
  assert.doesNotMatch(text, /\*\[\s*\*/);
  assert.match(text, /\*\[ PENCAIRAN ANGGARAN PRESIDEN \]\*/);
});

void test("Fase 3 Bug 2: couple proposal bonus matches COUPLE_BONUS_MONEY (Rp 150.000)", () => {
  const reply = formatProposalReply("628111@s.whatsapp.net", "628222@s.whatsapp.net");
  assert.ok(reply.includes(formatRupiah(COUPLE_BONUS_MONEY)));
  assert.equal(reply.includes("Rp 15.000"), false);
});

void test("Fase 3 Bug 3 & 4: Pengacara Elit 35% & Batu Tempa probabilities match actual mechanics", () => {
  const lawyer = INSURANCE_MAP.get("pengacara");
  assert.ok(lawyer);
  assert.match(lawyer.benefit, /35%/);
  assert.doesNotMatch(lawyer.benefit, /30%/);

  const stone = ALCHEMY_RECIPE_MAP.get("batutempa");
  assert.ok(stone);
  assert.match(stone.effectDesc, /Rare 15%, Epic 40%, Mythic 31%, Divine 14%/);
});

void test("Fase 3 Bug 5: QuickQuiz active session hint shows actual command name instead of literal <game>", () => {
  const quiz = new QuickQuizService();
  quiz.startQuiz("120363@g.us", "susunkata");
  const second = quiz.startQuiz("120363@g.us", "tebakbendera");
  assert.equal(second.alreadyActive, true);
  assert.doesNotMatch(second.text, /\.<game>/);
  assert.match(second.text, /\.susunkata skip/);
});

void test("Fase 3 Bug 7: Werewolf DM payload preserves blank separator lines", () => {
  const lobby = new WerewolfService();
  const groupJid = "120363ww@g.us";
  lobby.createLobby(groupJid, "6281@s.whatsapp.net");
  lobby.joinLobby(groupJid, "6282@s.whatsapp.net");
  lobby.joinLobby(groupJid, "6283@s.whatsapp.net");
  lobby.joinLobby(groupJid, "6284@s.whatsapp.net");
  const started = lobby.startGame(groupJid, "6281@s.whatsapp.net");
  assert.ok(started.dmPayloads.length === 4);
  for (const dm of started.dmPayloads) {
    assert.ok(dm.text.includes("\n\n"), "DM payload must preserve empty paragraph spacing");
  }
});

void test("Fase 3 Bug 9: commodity market avoids duplicate [NAIK] (NAIK +X%) label", () => {
  const crop = FARM_CROP_CATALOG[0];
  assert.ok(crop);
  const text = formatCommodityMarketMessage(
    [{ crop, price: 9_000n, changePercent: 12, trend: "NAIK" }],
    600_000,
  );
  assert.match(text, /\[NAIK\] \(\+12%\)/);
  assert.doesNotMatch(text, /\[NAIK\] \(NAIK/);
});

void test("Fase 3 Bug 10: .tebakangka out-of-range argument shows clear 10..1000 guidance", async () => {
  const game = new GameService();
  const ctx = buildCommandContext({
    isGroup: true,
    chatJid: "120363angka@g.us",
    commandName: "tebakangka",
    args: ["5000"],
    argsText: "5000",
  });
  const text = await game.startOrAnswerQuiz(ctx, "tebakangka");
  assert.match(text, /10.*1000/);
  assert.match(text, /\.tebakangka 100/);
});

void test("Fase 3 Bug 11: dataPrivacy lists RPG/wallet assets, clan info drops ASCII dash artifact, TicTacToe uses monospace", async () => {
  const privacy = new DataPrivacyService();
  const confirmMsg = await privacy.deleteMyData(buildCommandContext(), false);
  assert.match(confirmMsg, /Dompet/);
  assert.match(confirmMsg, /Bank/);
  assert.match(confirmMsg, /aset RPG/i);

  const clan = formatClanInfo({
    name: "Nusantara",
    leaderJid: "628111@s.whatsapp.net",
    level: 3,
    warWins: 4,
    treasuryBalance: 5_000_000n,
    memberJids: ["628111@s.whatsapp.net", "628222@s.whatsapp.net"],
  });
  assert.doesNotMatch(clan.text, /^\s+-\s+1\./m);
  assert.match(clan.text, /^1\. @628111/m);

  const board = formatBoard(["X", null, "O", null, "X", null, null, null, null]);
  assert.ok(board.startsWith("```\n"));
  assert.ok(board.endsWith("\n```"));
});
