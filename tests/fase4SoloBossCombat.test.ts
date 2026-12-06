import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import { menuService } from "../src/services/menu/menu.service";
import { INFINITE_RPG_COOLDOWNS_MS } from "../src/services/rpg/cooldownCatalog";
import {
  RaidFarmBuffBountyService,
  WORLD_BOSS_CATALOG,
  WORLD_BOSS_MAX_DAMAGE_PER_HIT,
} from "../src/services/rpg/raidFarmBuffBounty.service";
import {
  BOSS_FIGHT_SPECS,
  computeDungeonPowerBonusPct,
  resolveDungeonPetSynergy,
  SOLO_ENDGAME_BOSS_SPECS,
} from "../src/services/rpg/rpgCatalog";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import { RpgInfiniteService, rpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withPetState,
  withToolState,
  withUpdatedCooldown,
} from "../src/services/rpg/rpgState";
import { buildCommandContext } from "./helpers/factories";
import { GROUP_JID, USER_A, USER_B, createFase4Harness } from "./helpers/balanceBoss.fixture";

void test("Fase 4 Part M: Fixed Boss Evolved, Dungeon [BERSERK] beatable with Enchant, World Boss pool & 3 Solo Endgame Bosses", async () => {
  const nowMs = 1_786_200_000_000;

  // 1. Fixed Evolved Phase ranges + World Boss pool Rp 45 Jt - Rp 180 Jt
  const nagaEvo = BOSS_FIGHT_SPECS.naga.evolvePhase;
  const phonixEvo = BOSS_FIGHT_SPECS.phonix.evolvePhase;
  assert.ok(nagaEvo);
  assert.ok(phonixEvo);
  assert.equal(nagaEvo.evolvedPowerMin, 1_350);
  assert.equal(nagaEvo.evolvedPowerMax, 1_750);
  assert.equal(phonixEvo.evolvedPowerMin, 1_950);
  assert.equal(phonixEvo.evolvedPowerMax, 2_550);
  for (const wb of WORLD_BOSS_CATALOG) {
    assert.ok(wb.rewardPool >= 4_000_000n && wb.rewardPool <= 15_000_000n);
  }
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_titan, 9 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_monarch, 12 * 60 * 60 * 1000);
  assert.equal(INFINITE_RPG_COOLDOWNS_MS.fight_overlord, 12 * 60 * 60 * 1000);

  // 2. Dungeon [BERSERK] beatable when team equips Boss Slayer / Stage 5 Pets -> +40% loot + Guaranteed Crate!
  let endgameState = createDefaultRpgState();
  endgameState = withToolState(endgameState, "sword", {
    level: 30,
    durability: 100,
    enchant: { id: "boss_slayer", tier: "mythic" },
  });
  endgameState = withToolState(endgameState, "armor", {
    level: 30,
    durability: 100,
    enchant: { id: "thorns", tier: "mythic" },
  });
  endgameState = withPetState(endgameState, "phonix", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameState.skills.str = 50;
  endgameState.skills.agi = 50;

  const hDng = createFase4Harness(
    [
      { userJid: USER_A, level: 70, rpgState: serializeRpgState(endgameState) },
      { userJid: USER_B, level: 70, rpgState: serializeRpgState(endgameState) },
    ],
    { intValue: (_min, max) => max, chanceValue: true },
  );
  const groupSvc = new RpgGroupInteractionService(
    hDng.profileRepo,
    hDng.txRepo,
    hDng.random,
    hDng.db,
  );
  await groupSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  await groupSvc.joinDungeonLobby(GROUP_JID, USER_B, nowMs + 1_000);
  const berserkWin = await groupSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 2_000));
  assert.equal(berserkWin.berserk, true);
  assert.equal(berserkWin.won, true);
  assert.ok(berserkWin.teamPower > berserkWin.bossPower);
  assert.equal(berserkWin.members[0]?.crateGained, "mythic");

  // 3. World Boss impossible to 1-hit even with Mythic Set + Boss Slayer Mythic, while giving direct hitMoneyGained!
  const raidSvc = new RaidFarmBuffBountyService(
    hDng.profileRepo,
    hDng.txRepo,
    { intBetween: (_m, max) => max, chance: () => false },
    hDng.db,
  );
  const wbHit = await raidSvc.attackWorldBoss(GROUP_JID, USER_A, nowMs);
  assert.ok(wbHit.damageDealt > WORLD_BOSS_MAX_DAMAGE_PER_HIT);
  assert.ok(wbHit.damageDealt < 15_000, "Must never 1-hit 75k-250k HP World Boss");
  assert.ok(wbHit.hitMoneyGained > 0n);

  // 4. 3 Solo Endgame Bosses (titan / monarch / overlord) gear gating + rewards + Hourglass reset
  let lowGear = createDefaultRpgState();
  lowGear = withToolState(lowGear, "sword", { level: 10, durability: 100 });
  lowGear = withToolState(lowGear, "armor", { level: 10, durability: 100 });
  let fullEndgame: ReturnType<typeof createDefaultRpgState> = {
    ...endgameState,
    items: { ...endgameState.items, jampasir: 1 },
  };
  fullEndgame = withUpdatedCooldown(fullEndgame, "adventure", nowMs);

  // chanceValue: false verifies -2 Durability Mastery wear on Lv.30 without 0-wear lucky trigger
  const hSolo = createFase4Harness(
    [
      { userJid: USER_A, level: 80, rpgState: serializeRpgState(fullEndgame) },
      { userJid: USER_B, level: 40, rpgState: serializeRpgState(lowGear) },
    ],
    { intValue: (_min, max) => max, chanceValue: false },
  );
  const soloRpg = new RpgInfiniteService(hSolo.profileRepo, hSolo.txRepo, hSolo.random, hSolo.db);

  // Low gear blocked from Titan (requires min Lv.15)
  await assert.rejects(
    () => soloRpg.fightBoss(GROUP_JID, USER_B, "titan", new Date(nowMs)),
    /Lv\.15/,
  );

  // Endgame clears Tier 7 Titan, Tier 8 Monarch, and Tier 9 Overlord cleanly!
  const titanRes = await soloRpg.fightBoss(GROUP_JID, USER_A, "titan", new Date(nowMs));
  assert.equal(titanRes.won, true);
  assert.equal(titanRes.crateGained, null); // chanceValue=false -> tidak drop random crate, tapi material tetap dapat
  assert.ok((titanRes.materialsGained?.berlian ?? 0) >= 1);
  assert.equal(titanRes.swordDurabilityAfter, 98); // Durability Mastery Lv.21-30: -2 wear (bukan -6!)

  // Restore HP between consecutive boss challenges
  const pA = hSolo.profiles.get(USER_A);
  assert.ok(pA);
  pA.rpgState = serializeRpgState({ ...parseRpgState(pA.rpgState), hp: 100 });

  const monarchRes = await soloRpg.fightBoss(
    GROUP_JID,
    USER_A,
    "monarch",
    new Date(nowMs + 181 * 60 * 1000),
  );
  assert.equal(monarchRes.won, true);
  assert.equal(monarchRes.bossPower, SOLO_ENDGAME_BOSS_SPECS.monarch.powerMax);
  assert.ok((monarchRes.materialsGained?.emas ?? 0) >= 3);

  pA.rpgState = serializeRpgState({ ...parseRpgState(pA.rpgState), hp: 100 });

  const overlordRes = await soloRpg.fightBoss(
    GROUP_JID,
    USER_A,
    "chronos",
    new Date(nowMs + 362 * 60 * 1000),
  );
  assert.equal(overlordRes.won, true);
  assert.equal(overlordRes.crateGained, "mythic");
  assert.ok((overlordRes.materialsGained?.batutempa ?? 0) >= 1);
  assert.ok(overlordRes.moneyGained >= 1_900_000n);

  // Cooldown 12 jam blocks repeat Overlord setelah recovery, Jam Pasir resets it, lalu chanceValue=true memberi Guaranteed Legendary Crate!
  await assert.rejects(
    () => soloRpg.fightBoss(GROUP_JID, USER_A, "overlord", new Date(nowMs + 543 * 60 * 1000)),
    /menantang lagi dalam/i,
  );
  const resetOverlord = await soloRpg.useAlchemyItem(
    GROUP_JID,
    USER_A,
    "jampasir",
    "fightoverlord",
    1,
    new Date(nowMs + 543 * 60 * 1000),
  );
  assert.equal(resetOverlord.resetActionLabel, ".fightoverlord");

  pA.rpgState = serializeRpgState({
    ...parseRpgState(pA.rpgState),
    hp: 100,
  });
  const luckyRpg = new RpgInfiniteService(
    hSolo.profileRepo,
    hSolo.txRepo,
    { intBetween: (_m, max) => max, chance: () => true },
    hSolo.db,
  );
  const luckyOverlord = await luckyRpg.fightBoss(
    GROUP_JID,
    USER_A,
    "overlord",
    new Date(nowMs + 544 * 60 * 1000),
  );
  assert.equal(luckyOverlord.won, true);
  assert.equal(luckyOverlord.crateGained, "legendary");

  // Command routing, .fight overview, & .carifitur search
  assert.equal(commandRouter.has("fight"), true);
  assert.equal(commandRouter.has("fighttitan"), true);
  assert.equal(commandRouter.has("fightmonarch"), true);
  assert.equal(commandRouter.has("fightoverlord"), true);
  assert.equal(commandRouter.has("fightchronos"), true);
  assert.equal(
    menuService.getSearchableCatalog().some((e) => e.primaryCommand === "fighttitan"),
    true,
  );

  const origOverview = rpgInfiniteService.getSoloBossOverview.bind(rpgInfiniteService);
  rpgInfiniteService.getSoloBossOverview = () =>
    soloRpg.getSoloBossOverview(GROUP_JID, USER_A, new Date(nowMs));
  try {
    const listCtx = buildCommandContext({ commandName: "fight", args: [] });
    await commandRouter.handle(listCtx);
    assert.match(listCtx.replies[0] ?? "", /Abyssal Titan/);
    assert.match(listCtx.replies[0] ?? "", /Chronos Overlord/);
  } finally {
    rpgInfiniteService.getSoloBossOverview = origOverview;
  }

  // 5. Korupsi & Megakorupsi rebalance: reward jauh lebih layak + Pengacara -35% OTT denda
  let korState = createDefaultRpgState();
  korState = withPetState(korState, "kyubi", { level: 40, exp: 0, hunger: 100, stage: 5 });
  korState = {
    ...korState,
    insurances: { ...korState.insurances, pengacara: nowMs + 86_400_000 },
  };
  const hKorWin = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 75,
        moneyBalance: 50_000_000n,
        rpgState: serializeRpgState(korState),
      },
    ],
    { intValue: (min) => min, chanceValue: true },
  );
  const econKorWin = new RpgEconomyService(
    hKorWin.profileRepo,
    hKorWin.txRepo,
    hKorWin.random,
    hKorWin.db,
  );
  const megaWin = await econKorWin.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.equal(megaWin.success, true);
  assert.ok(
    megaWin.amountDelta >= 25_000_000n,
    `Expected mega reward >= 25M, got ${String(megaWin.amountDelta)}`,
  );
  assert.equal(megaWin.crateGained, "mythic");

  const seenRates: number[] = [];
  const hKorRate = createFase4Harness([{ userJid: USER_A, level: 50, moneyBalance: 50_000_000n }]);
  const econKorRate = new RpgEconomyService(
    hKorRate.profileRepo,
    hKorRate.txRepo,
    {
      intBetween: (min: number) => min,
      chance: (p: number) => {
        seenRates.push(p);
        return true;
      },
    },
    hKorRate.db,
  );
  const stdWin = await econKorRate.runCorruption(GROUP_JID, USER_A, false, new Date(nowMs));
  assert.equal(stdWin.success, true);
  assert.ok(
    stdWin.amountDelta >= 8_000_000n,
    `Expected base korupsi >= 8M, got ${String(stdWin.amountDelta)}`,
  );
  assert.equal(
    seenRates[0],
    0.4,
    `Expected Opsi B korupsi base rate = 0.4, got ${String(seenRates[0])}`,
  );

  // Verify Opsi B .megakorupsi base rate (0.25), max caps (0.58 / 0.45) & 5% treasury drain cap
  let maxPerkState = createDefaultRpgState();
  maxPerkState = {
    ...maxPerkState,
    skills: { ...maxPerkState.skills, cha: 1000, luk: 1000 },
  };
  for (const petKey of ["kucing", "kyubi", "centaur", "griffin", "naga", "phonix"] as const) {
    maxPerkState = withPetState(maxPerkState, petKey, { level: 50, exp: 0, hunger: 100, stage: 5 });
  }
  const hMaxKor = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 75,
        moneyBalance: 50_000_000n,
        rpgState: serializeRpgState(maxPerkState),
      },
    ],
    { treasury: 200_000_000n },
  );
  const maxSeenRates: number[] = [];
  const econMaxKor = new RpgEconomyService(
    hMaxKor.profileRepo,
    hMaxKor.txRepo,
    {
      intBetween: (min: number) => min,
      chance: (p: number) => {
        maxSeenRates.push(p);
        return true;
      },
    },
    hMaxKor.db,
  );
  const megaCapWin = await econMaxKor.runCorruption(GROUP_JID, USER_A, true, new Date(nowMs));
  assert.ok(
    (maxSeenRates[0] ?? 0) <= 0.45 && (maxSeenRates[0] ?? 0) > 0.25,
    `Expected Opsi B megakorupsi capped <= 0.45, got ${String(maxSeenRates[0])}`,
  );
  // Saldo kas awal 200M -> max potongan 5% = 10M -> sisa kas minimal 190M walaupun loot > 50M
  assert.equal(megaCapWin.treasuryBalance, 190_000_000n);

  const hKorLose = createFase4Harness(
    [
      {
        userJid: USER_A,
        level: 50,
        moneyBalance: 100_000_000n,
        rpgState: serializeRpgState(korState),
      },
    ],
    { intValue: (min) => min, chanceValue: false },
  );
  const econKorLose = new RpgEconomyService(
    hKorLose.profileRepo,
    hKorLose.txRepo,
    hKorLose.random,
    hKorLose.db,
  );
  const korOttLawyer = await econKorLose.runCorruption(GROUP_JID, USER_A, false, new Date(nowMs));
  assert.equal(korOttLawyer.success, false);
  // Max fine Rp 4 Jt dikurangi diskon -35% Asuransi Pengacara Elit -> -Rp 2.600.000
  assert.equal(korOttLawyer.amountDelta, -2_600_000n);
  assert.equal(korOttLawyer.lawyerDiscounted, true);
  assert.equal(korOttLawyer.jailMinutes, 8);
});

void test("Dungeon rebalance: power-scaled rewards, Solo [BERSERK] mythic crate + multi-pet synergy & materials", async () => {
  const nowMs = 1_786_900_000_000;

  // 1. Power scaling & anti-inflation cap
  assert.equal(computeDungeonPowerBonusPct(150), 15);
  assert.equal(computeDungeonPowerBonusPct(1_000), 100);
  assert.equal(computeDungeonPowerBonusPct(3_000), 200);
  assert.equal(computeDungeonPowerBonusPct(10_000), 280);

  // 2. Multi-pet synergy works across all owned evolved pets (Phonix featured does not hide Kyubi/Kucing/Griffin)
  let endgameSolo = createDefaultRpgState();
  endgameSolo = withToolState(endgameSolo, "sword", {
    level: 30,
    durability: 100,
    enchant: { id: "boss_slayer", tier: "mythic" },
  });
  endgameSolo = withToolState(endgameSolo, "armor", {
    level: 30,
    durability: 100,
    enchant: { id: "thorns", tier: "mythic" },
  });
  endgameSolo = withPetState(endgameSolo, "phonix", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "kyubi", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "kucing", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "griffin", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo = withPetState(endgameSolo, "naga", { level: 50, exp: 0, hunger: 100, stage: 5 });
  endgameSolo.skills.str = 50;
  endgameSolo.skills.agi = 50;

  const synergy = resolveDungeonPetSynergy(endgameSolo);
  assert.equal(synergy.phonixXpPct, 70);
  assert.equal(synergy.kyubiMoneyPct, 38);
  assert.equal(synergy.kucingDropBonus, 0.2);
  assert.equal(synergy.griffinMitPct, 28);
  assert.ok(synergy.nagaMaterialBonusChance > 0.2);

  // 3. Endgame Solo [BERSERK] earns sensible 60M+ reward, guaranteed mythic crate, and rare materials
  const capturedTxLogs: { note?: string; amount?: bigint }[] = [];
  const hSoloBerserk = createFase4Harness(
    [{ userJid: USER_A, level: 1000, rpgState: serializeRpgState(endgameSolo) }],
    { intValue: (_min, max) => max, chanceValue: true },
  );
  const soloSvc = new RpgGroupInteractionService(
    hSoloBerserk.profileRepo,
    {
      create: async (entry: { note?: string; amount?: bigint }) => {
        capturedTxLogs.push(entry);
        return {};
      },
    } as never,
    hSoloBerserk.random,
    hSoloBerserk.db,
  );
  await soloSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  const soloBerserk = await soloSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 1_000));
  assert.equal(soloBerserk.berserk, true);
  assert.equal(soloBerserk.won, true);
  assert.equal(soloBerserk.members.length, 1);
  const soloMember = soloBerserk.members[0];
  assert.ok(soloMember);
  assert.ok(soloMember.moneyGained >= 5_000_000n && soloMember.moneyGained <= 35_000_000n);
  assert.equal(soloMember.crateGained, "mythic");
  assert.ok((soloMember.itemsGained.emas ?? 0) >= 4);
  assert.ok((soloMember.itemsGained.berlian ?? 0) >= 2);
  assert.ok((soloMember.itemsGained.ramuanpet ?? 0) >= 1);
  assert.equal(soloMember.itemsGained.batutempa, 1);
  assert.ok(capturedTxLogs.some((entry) => entry.note === "dungeon_berserk_clear"));

  const savedSoloProfile = await hSoloBerserk.profileRepo.findOrCreate(GROUP_JID, USER_A);
  const savedSoloState = parseRpgState(savedSoloProfile.rpgState);
  assert.equal(savedSoloState.crates.mythic, 1);
  assert.ok((savedSoloState.items.emas ?? 0) >= 4);
  assert.ok((savedSoloState.items.berlian ?? 0) >= 2);

  // 4. Mid-Game Trio Normal (~Gear Lv.8, Boss Power ~400/member) remains well-proportioned below Solo Berserk endgame
  let midGame = createDefaultRpgState();
  midGame = withToolState(midGame, "sword", { level: 8, durability: 100 });
  midGame = withToolState(midGame, "armor", { level: 8, durability: 100 });
  const hMidTrio = createFase4Harness(
    [
      { userJid: USER_A, level: 25, rpgState: serializeRpgState(midGame) },
      { userJid: USER_B, level: 25, rpgState: serializeRpgState(midGame) },
      { userJid: "628333@s.whatsapp.net", level: 25, rpgState: serializeRpgState(midGame) },
    ],
    {
      intValue: (min, max) => Math.floor((min + max) / 2),
      chanceValue: false,
    },
  );
  const trioSvc = new RpgGroupInteractionService(
    hMidTrio.profileRepo,
    hMidTrio.txRepo,
    hMidTrio.random,
    hMidTrio.db,
  );
  await trioSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  await trioSvc.joinDungeonLobby(GROUP_JID, USER_B, nowMs + 500);
  await trioSvc.joinDungeonLobby(GROUP_JID, "628333@s.whatsapp.net", nowMs + 800);
  const midTrioRes = await trioSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 1_500));
  assert.equal(midTrioRes.berserk, false);
  assert.equal(midTrioRes.won, true);
  assert.equal(midTrioRes.members.length, 3);
  const trioGain = midTrioRes.members[0]?.moneyGained ?? 0n;
  assert.ok(trioGain >= 1_000_000n && trioGain <= 3_500_000n);
  assert.ok(soloMember.moneyGained > trioGain * 3n);

  // 5. Low-level Trio (Lv.10) mendapat scaling pemula (55%) & hanya drop Common Crate (bukan Mythic)
  const hLowTrio = createFase4Harness(
    [
      { userJid: USER_A, level: 10, rpgState: serializeRpgState(createDefaultRpgState()) },
      { userJid: USER_B, level: 10, rpgState: serializeRpgState(createDefaultRpgState()) },
      {
        userJid: "628333@s.whatsapp.net",
        level: 10,
        rpgState: serializeRpgState(createDefaultRpgState()),
      },
    ],
    {
      intValue: (min) => min,
      chanceValue: true,
    },
  );
  const lowSvc = new RpgGroupInteractionService(
    hLowTrio.profileRepo,
    hLowTrio.txRepo,
    { intBetween: (min) => min, chance: (prob: number) => prob !== 0.2 },
    hLowTrio.db,
  );
  await lowSvc.createOrInspectDungeonLobby(GROUP_JID, USER_A, nowMs);
  await lowSvc.joinDungeonLobby(GROUP_JID, USER_B, nowMs + 500);
  await lowSvc.joinDungeonLobby(GROUP_JID, "628333@s.whatsapp.net", nowMs + 800);
  const lowTrioRes = await lowSvc.startDungeonRaid(GROUP_JID, USER_A, new Date(nowMs + 1_500));
  assert.equal(lowTrioRes.won, true);
  assert.equal(lowTrioRes.members[0]?.crateGained, "common");
  assert.ok((lowTrioRes.members[0]?.moneyGained ?? 0n) < 700_000n);
});
