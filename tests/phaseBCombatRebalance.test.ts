import assert from "node:assert/strict";
import test from "node:test";
import { commandRouter } from "../src/commands";
import { BOUNTY_EXPIRE_REFUND_PERCENT, RaidFarmBuffBountyService, WORLD_BOSS_CATALOG } from "../src/services/rpg/raidFarmBuffBounty.service";
import { SOLO_ENDGAME_BOSS_SPECS } from "../src/services/rpg/rpgCatalog";
import { RpgGroupInteractionService } from "../src/services/rpg/rpgGroupInteraction.service";
import { ArenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import { createDefaultRpgState, serializeRpgState, withInsuranceUntil, withPetState, withPropertyDelta } from "../src/services/rpg/rpgState";
import { GID, U1, U2, createPhaseBHarness } from "./helpers/phaseBRebalance.fixture";

void test("Phase B4: World Boss anti-leech denies free crate & scales XP when damage share < 3%, Solo Boss XP buffed, Brankas blocks .serang", async () => {
  // 1. Check Solo Endgame Boss XP specs
  assert.equal(SOLO_ENDGAME_BOSS_SPECS.titan.xp, 2_000);
  assert.equal(SOLO_ENDGAME_BOSS_SPECS.monarch.xp, 3_200);
  assert.equal(SOLO_ENDGAME_BOSS_SPECS.overlord.xp, 4_800);

  // 2. World Boss anti-leech (< 3% damage in multi-attacker kill)
  const weakState = createDefaultRpgState(); // Lv 1 no gear -> min 250 dmg
  const carryState = withPropertyDelta(createDefaultRpgState(), "warung", 0);
  const h = createPhaseBHarness(
    [
      {
        userJid: U1, // Finisher carry (high level / pre-seeded damage)
        level: 40,
        rpgState: serializeRpgState(carryState) as never,
      },
      {
        userJid: U2, // Leecher (deals 1 minimal hit < 3% total)
        level: 1,
        rpgState: serializeRpgState(weakState) as never,
      },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  const raidService = new RaidFarmBuffBountyService(
    h.profileRepo,
    h.txRepo,
    h.random,
    h.db as never,
  );

  const t0 = 1_760_000_000_000;
  const spawned = await raidService.inspectOrSpawnWorldBoss(GID, t0);
  // Preload U1 having dealt almost all HP except remaining 300 HP
  const firstBoss = WORLD_BOSS_CATALOG[0];
  assert.ok(firstBoss);
  spawned.boss.damageByUser.set(U1, firstBoss.maxHp - 500);
  spawned.boss.currentHp = 500;

  // U2 hits once for 250 dmg (~0.25% of total damage!)
  await raidService.attackWorldBoss(GID, U2, t0 + 1_000);
  // U1 lands killing blow
  const finish = await raidService.attackWorldBoss(GID, U1, t0 + 2_000);
  assert.equal(finish.defeated, true);

  const u1Dist = finish.distributions.find((d) => d.userJid === U1);
  const u2Dist = finish.distributions.find((d) => d.userJid === U2);
  assert.ok(u1Dist && u2Dist);
  assert.ok(u1Dist.crateGained !== null, "Carry finisher must receive crate");
  assert.equal(u2Dist.crateGained, null, "1-hit leecher < 3% damage must NOT get crate");
  assert.ok(u2Dist.xpGained < u1Dist.xpGained / 3, "Leecher XP must be scaled down significantly");

  // 3. Brankas shield blocks .serang
  const defenderState = withInsuranceUntil(createDefaultRpgState(), "brankas", t0 + 3_600_000);
  const attackerState = createDefaultRpgState();
  const hPvp = createPhaseBHarness([
    { userJid: U1, moneyBalance: 50_000_000n, rpgState: serializeRpgState(attackerState) as never },
    { userJid: U2, moneyBalance: 50_000_000n, rpgState: serializeRpgState(defenderState) as never },
  ]);
  const grpService = new RpgGroupInteractionService(
    hPvp.profileRepo,
    hPvp.txRepo,
    hPvp.random,
    hPvp.db as never,
  );
  await assert.rejects(
    () => grpService.attackPlayer(GID, U1, U2, new Date(t0)),
    /Asuransi Brankas/,
  );
});

void test("Phase B4 Bugfix: .sabungpet Lv.25 always beats Lv.21 of same tier/stage, prints breakdown, and enforces 2-way confirmation", async () => {
  assert.equal(commandRouter.has("sabungpet"), true);

  let stateA = createDefaultRpgState();
  // Pet A: Naga Lv.25 newly leveled up (exp = 0), Stage 0
  stateA = withPetState(stateA, "naga", { level: 25, exp: 0, hunger: 100, stage: 0 });
  let stateB = createDefaultRpgState();
  // Pet B: Naga Lv.21 almost leveling up (exp = 9_999!), Stage 0 -> previously +499 hidden EXP power beat Lv.25!
  stateB = withPetState(stateB, "naga", { level: 21, exp: 9_999, hunger: 100, stage: 0 });

  const h = createPhaseBHarness(
    [
      { userJid: U1, moneyBalance: 20_000_000n, rpgState: serializeRpgState(stateA) as never },
      { userJid: U2, moneyBalance: 20_000_000n, rpgState: serializeRpgState(stateB) as never },
    ],
    {
      // Give opponent MAX roll (45) and challenger MIN roll (10) -> Lv.25 still wins (+60 base diff > 35 roll gap)!
      fixedInt: (min, max) => (min === 10 && max === 45 ? min : max),
    },
  );

  // Override roll so U1 gets 10 and U2 gets 45 (worst-case roll for Lv.25)
  let rollCall = 0;
  const arena = new ArenaGiveawayShopService(
    h.profileRepo,
    h.txRepo,
    {
      intBetween: () => {
        rollCall += 1;
        return rollCall === 1 ? 10 : 45;
      },
      chance: () => false,
    },
    h.db as never,
  );

  const t0 = 1_760_000_000_000;
  // Create 2-way challenge -> balances untouched until accepted
  const challenge = await arena.createPetArenaChallenge(GID, U1, U2, 2_000_000n, t0);
  assert.equal(challenge.challengerPet.basePower, 575);
  assert.equal(challenge.opponentPet.basePower, 515);
  assert.equal(h.profiles.get(U1)?.moneyBalance, 20_000_000n);
  assert.equal(h.profiles.get(U2)?.moneyBalance, 20_000_000n);

  // Wrong user cannot accept
  await assert.rejects(
    () => arena.acceptPetArenaChallenge(GID, U1, t0 + 1_000),
    /member yang ditantang/,
  );

  // Opponent accepts -> Lv.25 beats Lv.21 despite roll disadvantage and gives transparent power components!
  const res = await arena.acceptPetArenaChallenge(GID, U2, t0 + 2_000);
  assert.equal(res.winnerJid, U1);
  assert.equal(res.challengerPet.basePower, 575);
  assert.equal(res.challengerPet.tierBonus, 125);
  assert.equal(res.challengerPet.roll, 10);
  assert.equal(res.challengerPet.power, 710);
  assert.equal(res.opponentPet.basePower, 515);
  assert.equal(res.opponentPet.tierBonus, 125);
  assert.equal(res.opponentPet.roll, 45);
  assert.equal(res.opponentPet.power, 685);

  // Reject path cancels cleanly
  const challenge2 = await arena.createPetArenaChallenge(GID, U1, U2, 1_000_000n, t0 + 40 * 60 * 1000);
  const cancelled = arena.rejectPetArenaChallenge(GID, challenge2.opponentJid, t0 + 40 * 60 * 1000 + 100);
  assert.equal(cancelled.challengerJid, U1);
});

void test("Phase B4: expired .bounty refunds 85% and failed .burubounty charges proportional 8% penalty with ATM fallback", async () => {
  const h = createPhaseBHarness(
    [
      { userJid: U1, moneyBalance: 60_000_000n, bankBalance: 0n, level: 15 },
      { userJid: U2, moneyBalance: 100_000n, bankBalance: 10_000_000n, level: 1 }, // low wallet, rich bank
      {
        id: "pb_target",
        userJid: "6282220003@s.whatsapp.net",
        level: 80, // Strong target so hunter U2 loses
      },
    ],
    { fixedInt: (min) => min },
  );

  const raidService = new RaidFarmBuffBountyService(
    h.profileRepo,
    h.txRepo,
    h.random,
    h.db as never,
  );

  const t0 = 1_760_000_000_000;
  await raidService.postBounty(GID, U1, "6282220003@s.whatsapp.net", 20_000_000n, t0);
  assert.equal(h.profiles.get(U1)?.moneyBalance, 40_000_000n);

  // Failed hunt on 20M bounty -> 8% capped at BOUNTY_FAIL_MAX_PENALTY (1_500_000n) -> takes 100k wallet + 1.4M bank!
  const failHunt = await raidService.huntBounty(GID, U2, "6282220003@s.whatsapp.net", t0 + 1_000);
  assert.equal(failHunt.won, false);
  assert.equal(failHunt.failPenaltyPaid, 1_500_000n);
  assert.equal(h.profiles.get(U2)?.moneyBalance, 0n);
  assert.equal(h.profiles.get(U2)?.bankBalance, 8_600_000n);

  // Fast-forward past 24h TTL -> loadBounties sweeps & refunds 85% of 20M = 17M back to U1
  const afterExpiry = await raidService.loadBounties(GID, t0 + 25 * 3_600_000);
  assert.equal(afterExpiry.length, 0);
  const expectedRefund = (20_000_000n * BigInt(BOUNTY_EXPIRE_REFUND_PERCENT)) / 100n;
  assert.equal(h.profiles.get(U1)?.moneyBalance, 40_000_000n + expectedRefund);
});
