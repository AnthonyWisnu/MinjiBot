import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ShuffleDeckManager } from "../src/services/game/bank/mathAndDeck.helper";
import {
  drawQuickQuizQuestion,
  type QuickQuizKind,
} from "../src/services/game/quickQuizBank";
import {
  ASAH_OTAK,
  BENAR_SALAH,
  SIAPAKAH_AKU,
  TEBAK_KALIMAT,
  TEBAK_LAGU,
  TEBAK_LIRIK,
  TEKA_TEKI,
} from "../src/services/game/quickQuiz/quickQuizDataB";
import {
  FLAG_QUESTIONS,
  KIMIA_ELEMENTS,
  PROVINSI_RI,
  SUSUNKATA_WORDS,
  WORLD_CAPITALS,
} from "../src/services/game/quickQuiz/quickQuizDataA";
import { UndercoverService, WORD_PAIRS } from "../src/services/game/undercover.service";
import {
  CURATED_GAME_CHARACTERS,
  findCuratedGameCharacter,
} from "../src/services/fun/npcCharacterCatalog";
import { matchesNpcQuery, selectPartnerFromList } from "../src/services/fun/npc/npc.utils";
import { GeekNetworkService } from "../src/services/info/geekNetwork.service";
import { formatCard, formatHand, SUITS } from "../src/services/game/casino/casinoRules";

void test("ShuffleDeckManager avoids repeats across full cycle and persists across restarts", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "minjibot-deck-test-"));
  const persistFile = path.join(tmpDir, "decks.json");
  try {
    const items = ["A", "B", "C", "D", "E", "F"];
    const deck1 = new ShuffleDeckManager(persistFile);
    const firstHalf = [
      deck1.draw("grp1:test", items),
      deck1.draw("grp1:test", items),
      deck1.draw("grp1:test", items),
    ];
    assert.equal(new Set(firstHalf).size, 3);
    deck1.flush();

    const deck2 = new ShuffleDeckManager(persistFile);
    const secondHalf = [
      deck2.draw("grp1:test", items),
      deck2.draw("grp1:test", items),
      deck2.draw("grp1:test", items),
    ];
    assert.equal(new Set([...firstHalf, ...secondHalf]).size, 6);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

void test("QuickQuiz & Undercover draw full deck without repeats per group", () => {
  const deckManager = new ShuffleDeckManager();
  const groupJid = "120363999001@g.us";
  const drawn = new Set<string>();

  for (let i = 0; i < KIMIA_ELEMENTS.length; i += 1) {
    const q = drawQuickQuizQuestion("tebakkimia", groupJid, deckManager);
    assert.equal(drawn.has(q.prompt), false, `Soal kimia ke-${String(i)} tidak boleh berulang sebelum dek habis`);
    drawn.add(q.prompt);
  }
  assert.equal(drawn.size, KIMIA_ELEMENTS.length);

  // QuickQuiz all 12 kinds draw cleanly without error
  const kinds: QuickQuizKind[] = [
    "susunkata", "tebakbendera", "siapakahaku", "tebakkalimat",
    "tebaklirik", "tekateki", "asahotak", "tebakkimia",
    "tebakibukota", "tebakprovinsi", "tebaklagu", "benarsalah",
  ];
  for (const kind of kinds) {
    const q = drawQuickQuizQuestion(kind, groupJid, deckManager);
    assert.ok(q.prompt.length > 5 && q.answers.length >= 1);
  }

  // Undercover draws unique WORD_PAIRS without repeating before full deck exhausts
  const ucDeck = new ShuffleDeckManager();
  const uc = new UndercoverService(undefined, (arr) => [...arr], ucDeck);
  const seenPairs = new Set<string>();
  const sampleCount = 40;
  for (let i = 0; i < sampleCount; i += 1) {
    const g = "120363999002@g.us";
    const p1 = "6281111111111@s.whatsapp.net";
    const baseNow = 1_000 + i * 1_000_000;
    uc.createLobby(g, p1, baseNow);
    uc.joinLobby(g, "6281111111112@s.whatsapp.net", baseNow);
    uc.joinLobby(g, "6281111111113@s.whatsapp.net", baseNow);
    uc.joinLobby(g, "6281111111114@s.whatsapp.net", baseNow);
    const started = uc.startGame(g, p1, baseNow + 1_000);
    const pairKey = [started.session.citizenWord, started.session.undercoverWord].sort().join("|");
    assert.equal(seenPairs.has(pairKey), false, `Undercover pair ke-${String(i)} berulang: ${pairKey}`);
    seenPairs.add(pairKey);
    uc.stopSession(g, p1, true, baseNow + 2_000);
  }
  assert.equal(seenPairs.size, sampleCount);
});

void test("Expanded QuickQuiz & Undercover banks have ample items and zero duplicates", () => {
  assert.ok(SUSUNKATA_WORDS.length >= 150);
  assert.ok(KIMIA_ELEMENTS.length >= 70);
  assert.equal(PROVINSI_RI.length, 38);
  assert.ok(WORLD_CAPITALS.length >= 75);
  assert.ok(FLAG_QUESTIONS.length >= 65);
  assert.ok(SIAPAKAH_AKU.length >= 60);
  assert.ok(TEBAK_KALIMAT.length >= 70);
  assert.ok(TEBAK_LIRIK.length >= 65);
  assert.ok(TEBAK_LAGU.length >= 65);
  assert.ok(TEKA_TEKI.length >= 60);
  assert.ok(ASAH_OTAK.length >= 75);
  assert.ok(BENAR_SALAH.length >= 70);
  assert.ok(WORD_PAIRS.length >= 100);

  const uniqueSusunKata = new Set(SUSUNKATA_WORDS.map((item) => item.word.trim().toLowerCase()));
  assert.equal(uniqueSusunKata.size, SUSUNKATA_WORDS.length);

  const uniqueWordPairs = new Set(WORD_PAIRS.map((p) => [...p].sort().join("|").toLowerCase()));
  assert.equal(uniqueWordPairs.size, WORD_PAIRS.length);
});

void test("Curated Game NPC catalog is large, unique, and handles casing, punctuation, word order, and anime disambiguation", () => {
  assert.ok(CURATED_GAME_CHARACTERS.length >= 130);
  const keys = new Set(CURATED_GAME_CHARACTERS.map((c) => c.key));
  assert.equal(keys.size, CURATED_GAME_CHARACTERS.length);

  assert.equal(findCuratedGameCharacter("HU-TAO")?.key, "game:hu-tao");
  assert.equal(findCuratedGameCharacter("hutao")?.key, "game:hu-tao");
  assert.equal(findCuratedGameCharacter("SHOGUN RAIDEN")?.key, "game:raiden-shogun");
  assert.equal(findCuratedGameCharacter("raiden ei")?.key, "game:raiden-shogun");
  assert.equal(findCuratedGameCharacter("NEUVILLETTE")?.key, "game:gi-neuvillette");
  assert.equal(findCuratedGameCharacter("Miyabi")?.key, "game:zzz-miyabi");
  assert.equal(findCuratedGameCharacter("chou ml")?.key, "game:mlbb-chou");

  // Anime intent disambiguation bypasses game catalog so Nico Robin & Kagura Gintama resolve via anime API
  assert.equal(findCuratedGameCharacter("nico robin"), null);
  assert.equal(findCuratedGameCharacter("kagura gintama"), null);
  assert.equal(findCuratedGameCharacter("robin")?.key, "game:robin-hsr");
});

void test("GeekNetworkService character lookup supports aliases, case-insensitive cache, Page ranking, and Kitsu fallback", async () => {
  let aniListCalls = 0;
  let kitsuCalls = 0;
  const mockFetch = (async (url: string, init?: { body?: string }) => {
    if (url.includes("anilist.co")) {
      aniListCalls += 1;
      const body = JSON.parse(init?.body ?? "{}") as { variables?: { search?: string } };
      const s = body.variables?.search ?? "";
      if (s === "Jin-U Seong") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              Page: {
                characters: [
                  {
                    id: 129928,
                    name: { full: "Jin-U Seong", native: "성진우", alternative: ["Sung Jinwoo"] },
                    gender: "Male",
                    favourites: 15020,
                    description: "Shadow Monarch.",
                    siteUrl: "https://anilist.co/character/129928",
                    image: { large: null },
                    media: { nodes: [{ title: { romaji: "Solo Leveling" } }] },
                  },
                ],
              },
            },
          }),
        };
      }
      if (s.toLowerCase() === "frieren") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              Page: {
                characters: [
                  {
                    id: 176754,
                    name: { full: "Frieren", native: null, alternative: [] },
                    gender: "Female",
                    favourites: 22802,
                    description: "Elf mage.",
                    siteUrl: "https://anilist.co/character/176754",
                    image: { large: null },
                    media: { nodes: [{ title: { romaji: "Sousou no Frieren" } }] },
                  },
                ],
              },
            },
          }),
        };
      }
      if (s === "TriggerRateLimit") {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ data: { Page: { characters: [] } } }) };
    }

    if (url.includes("kitsu.io")) {
      kitsuCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: "999",
              attributes: {
                canonicalName: "TriggerRateLimit",
                name: "TriggerRateLimit",
                description: "Ditemukan via fallback Kitsu.",
                image: null,
              },
            },
          ],
        }),
      };
    }

    return { ok: false, status: 404, json: async () => ({}) };
  }) as unknown as typeof fetch;

  const geek = new GeekNetworkService(mockFetch);

  const jinwoo = await geek.searchAniListCharacter("sung jinwoo");
  assert.equal(jinwoo.nameFull, "Jin-U Seong");

  // Case variations hit cache cleanly without redundant AniList HTTP requests
  await geek.searchAniListCharacter("Frieren");
  const callsAfterFirst = aniListCalls;
  await geek.searchAniListCharacter("FRIEREN");
  await geek.searchAniListCharacter("  frieren  ");
  assert.equal(aniListCalls, callsAfterFirst);

  // Rate limit 429 falls back cleanly to Kitsu API
  const fallbackRes = await geek.searchAniListCharacter("TriggerRateLimit");
  assert.equal(fallbackRes.nameFull, "TriggerRateLimit");
  assert.equal(kitsuCalls, 1);

  // Token-based NPC matching handles romaji variants, casing, and aliases in .tembaknpc / .kencan
  assert.equal(matchesNpcQuery("Satoru Gojou", "Jujutsu Kaisen", "GOJO SATORU"), true);
  assert.equal(matchesNpcQuery("Artoria Pendragon", "Fate", "saber"), true);
  assert.equal(matchesNpcQuery("Jin-U Seong", "Solo Leveling", "Sung Jinwoo"), true);

  const picked = selectPartnerFromList(
    [
      {
        characterKey: "anilist:127691",
        name: "Satoru Gojou",
        sourceTitle: "Jujutsu Kaisen",
        kind: "anime",
        gender: "male",
        relation: "pacar",
        affectionLevel: 1,
        affectionExp: 0,
        startedAt: 1000,
        marriedAt: 0,
        lastDateAt: 0,
        imageUrl: null,
      },
    ],
    "gojo satoru",
  );
  assert.equal(picked?.name, "Satoru Gojou");
});

void test("Casino card formatting uses playing card suit icons and supports legacy suit names", () => {
  assert.deepEqual([...SUITS], ["♠️", "♥️", "♦️", "♣️"]);
  assert.equal(formatCard({ rank: "A", suit: "♠️" }), "[A♠️]");
  assert.equal(formatCard({ rank: "9", suit: "Keriting" }), "[9♣️]");
  assert.equal(
    formatHand([
      { rank: "K", suit: "Hati", value: 10 },
      { rank: "10", suit: "Wajik", value: 10 },
    ]),
    "[K♥️] [10♦️]",
  );
});
