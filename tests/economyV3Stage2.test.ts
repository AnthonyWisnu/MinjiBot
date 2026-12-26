import assert from "node:assert/strict";
import test from "node:test";

import { WEALTH_TAX_DESCRIPTION } from "../src/commands/formatters/wealthTax.formatter";
import { applyIncomePolicyDetailedInTx } from "../src/services/rpg/economy/incomePolicy.service";
import { RpgEconomyService } from "../src/services/rpg/rpgEconomy.service";
import { GroupStateCache } from "../src/services/group/groupStateCache";
import { applyGroupXpEvent, getWeekendXpEvent } from "../src/services/group/groupXpEvent.cache";
import { lockMemberProfilesInTx } from "../src/services/rpg/economy/concurrencyLock.helper";
import { recordDailyGift, parseDailyGiftOut } from "../src/services/rpg/economy/p2pDailyUsage";
import { assertEligibleForP2pEconomy } from "../src/services/rpg/economy/p2pSecurity.guard";
import {
  applyDebtCollectorSeizure,
  getLoanCollateralLimit,
} from "../src/services/rpg/economy/pinjol.service";
import {
  assertPvpTargetAllowed,
  protectPvpTarget,
} from "../src/services/rpg/economy/pvpProtection";
import { resolveAutoWealthTaxBps } from "../src/services/rpg/autoWealthTax";
import { creditTreasuryInTx } from "../src/services/rpg/economy/wealthTax.settlement";
import { validateDungeonParticipant } from "../src/services/rpg/interaction/dungeonTier";
import { computeWorldBossPayouts } from "../src/services/rpg/raid/worldBossPayouts";
import { createDefaultRpgState, parseRpgState, serializeRpgState } from "../src/services/rpg/rpgState";
import { MAX_SAFE_MONEY_BIGINT } from "../src/utils/currency";
import { buildMemberProfile } from "./helpers/factories";

const NOW = new Date("2026-12-01T00:00:00Z");
const OLD = new Date("2026-11-30T00:00:00Z");

test("guard P2P memeriksa usia grup, level, dan pinjol sebelum aset keluar", () => {
  const profile = buildMemberProfile({ level: 15, createdAt: OLD });
  assert.doesNotThrow(() => assertEligibleForP2pEconomy(profile, +NOW));
  assert.throws(() => assertEligibleForP2pEconomy({ ...profile, level: 14 }, +NOW), /level 15/);
  assert.throws(() => assertEligibleForP2pEconomy(profile, +NOW - 1), /24 jam/);
  const loan = { principal: "1000000", interest: "10000", dueAt: +NOW, borrowedAt: +OLD };
  assert.throws(
    () => assertEligibleForP2pEconomy({ ...profile, rpgState: { loan } }, +NOW),
    /Tagihan pinjol aktif/,
  );
  assert.throws(
    () => assertEligibleForP2pEconomy({ ...profile, rpgState: { loan } }, +NOW + 1),
    /Tagihan pinjol aktif/,
  );
});

test("kuota poin dan limit dicatat terpisah dan reset pada tengah malam WIB", () => {
  const beforeMidnight = new Date("2026-12-01T16:59:59Z");
  const midnight = new Date("2026-12-01T17:00:00Z");
  let usage = recordDailyGift(parseDailyGiftOut(), "POINT", 100, beforeMidnight);
  usage = recordDailyGift(usage, "LIMIT", 10, beforeMidnight);
  assert.throws(() => recordDailyGift(usage, "POINT", 1, beforeMidnight), /tersisa 0/);
  assert.throws(() => recordDailyGift(usage, "LIMIT", 1, beforeMidnight), /tersisa 0/);
  assert.deepEqual(recordDailyGift(usage, "POINT", 1, midnight), {
    dateKey: "2026-12-02",
    points: 1,
    limits: 0,
  });
});

test("pinjol memerlukan kolateral dan debt collector mengurangi utang dari pendapatan", () => {
  const profile = buildMemberProfile({
    level: 15,
    moneyBalance: 10_000_000n,
    rpgState: { career: { jobId: "kurir", level: 2, performance: 0 } },
  });
  assert.equal(getLoanCollateralLimit(profile, NOW), 5_000_000n);
  assert.equal(
    getLoanCollateralLimit({ ...profile, rpgState: { career: { jobId: "kurir", level: 1, performance: 0 } } }, NOW),
    0n,
  );
  assert.equal(getLoanCollateralLimit({ ...profile, level: 14 }, NOW), 0n);
  assert.equal(getLoanCollateralLimit({ ...profile, rpgState: null }, NOW), 0n);
  const state = parseRpgState({
    loan: { principal: "10000", interest: "2000", dueAt: +OLD, borrowedAt: +OLD - 1 },
  });
  const outcome = applyDebtCollectorSeizure(state, 10_000n, +NOW);
  assert.equal(outcome.debtSeized, 5_000n);
  assert.equal(outcome.remainingDebt, 7_200n);
  assert.equal(outcome.nextState.loan?.interest, "0");
  assert.equal(outcome.netIncome, 5_000n);
});

test("kunci profil mengikat parameter dan mendeduplikasi target", async () => {
  const recorded: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    async $queryRaw(query: { sql: string; values: unknown[] }) {
      recorded.push(query);
    },
  };
  await lockMemberProfilesInTx(
    tx,
    "100@g.us",
    "628123456@s.whatsapp.net",
    "628123456@s.whatsapp.net",
  );
  assert.equal(recorded.length, 1);
  assert.match(recorded[0]!.sql, /ORDER BY "userJid"[\s\S]*FOR UPDATE/i);
  assert.deepEqual(recorded[0]!.values, ["100@g.us", "628123456@s.whatsapp.net"]);
  await lockMemberProfilesInTx({}, "100@g.us", "628123456@s.whatsapp.net");
});

test("eviction membuat state grup lama dibaca ulang", async () => {
  const memory = new Map<string, number>();
  const cache = new GroupStateCache(2, (groupJid) => memory.delete(groupJid));
  let reads = 0;
  const load = (key: string) =>
    cache.hydrate(
      key,
      async () => ++reads,
      (value) => memory.set(key, value),
    );
  await Promise.all([load("satu"), load("satu")]);
  assert.equal(reads, 1);
  await load("dua");
  await load("tiga");
  assert.equal(memory.has("satu"), false);
  await load("satu");
  assert.equal(memory.get("satu"), 4);
});

test("eviction menunggu transaksi grup yang masih berjalan", async () => {
  const memory = new Map<string, number>();
  const busy = new Set(["satu", "dua"]);
  const cache = new GroupStateCache(
    1,
    (groupJid) => memory.delete(groupJid),
    (id) => busy.has(id),
  );
  await cache.hydrate(
    "satu",
    async () => 1,
    (value) => memory.set("satu", value),
  );
  await cache.hydrate(
    "dua",
    async () => 2,
    (value) => memory.set("dua", value),
  );
  assert.equal(memory.get("satu"), 1);
  assert.equal(memory.get("dua"), 2);
  busy.delete("satu");
  await cache.hydrate(
    "dua",
    async () => 3,
    (value) => memory.set("dua", value),
  );
  assert.equal(memory.has("satu"), false);
  assert.equal(memory.get("dua"), 2);
});

test("festival XP berlaku dari Sabtu sampai Senin 00.00 WIB", () => {
  const start = Date.parse("2026-12-04T17:00:00Z");
  const end = Date.parse("2026-12-06T17:00:00Z");
  assert.equal(getWeekendXpEvent("100@g.us", start - 1), null);
  assert.equal(getWeekendXpEvent("100@g.us", start)?.endsAt, end);
  assert.equal(applyGroupXpEvent("100@g.us", 100, end - 1), 125);
  assert.equal(applyGroupXpEvent("100@g.us", 100, end), 100);
});

test("tarif pajak kekayaan berubah hanya setelah melampaui ambang", () => {
  const cases = [
    [200_000_000n, 0n],
    [200_000_001n, 35n],
    [400_000_000n, 35n],
    [400_000_001n, 75n],
    [650_000_000n, 75n],
    [650_000_001n, 135n],
  ] as const;
  for (const [amount, rate] of cases) assert.equal(resolveAutoWealthTaxBps(amount), rate);
});

test("keterangan pajak mengikuti ambang dan tarif yang berlaku", () => {
  assert.match(WEALTH_TAX_DESCRIPTION, /Rp 200\.000\.000/);
  assert.match(WEALTH_TAX_DESCRIPTION, /0,35-1,35%/);
  assert.match(WEALTH_TAX_DESCRIPTION, /Rp 30\.000\.000/);
});

test("pajak transfer tidak dipotong ketika kas tidak dapat menerima seluruhnya", async () => {
  let treasuryBalance = MAX_SAFE_MONEY_BIGINT - 10n;
  const tx = {
    tenantGroup: {
      findUnique: async () => ({ treasuryBalance }),
      update: async ({ data }: { data: { treasuryBalance: bigint } }) => {
        treasuryBalance = data.treasuryBalance;
      },
    },
  };
  await assert.rejects(() => creditTreasuryInTx(tx, "100@g.us", 11n, true), /maksimum/);
  assert.equal(treasuryBalance, MAX_SAFE_MONEY_BIGINT - 10n);
  await creditTreasuryInTx(tx, "100@g.us", 10n, true);
  assert.equal(treasuryBalance, MAX_SAFE_MONEY_BIGINT);
});

test("World Boss memakai akar damage, bonus, dan kontribusi minimum 3 persen", () => {
  const awards = computeWorldBossPayouts(
    [
      { userJid: "a", damage: 6400 },
      { userJid: "b", damage: 1600 },
      { userJid: "c", damage: 1600 },
      { userJid: "d", damage: 100 },
    ],
    1_000_000n,
    "c",
  );
  assert.equal(awards.get("a"), 450_000n);
  assert.equal(awards.get("b"), 200_000n);
  assert.equal(awards.get("c"), 250_000n);
  assert.equal(awards.has("d"), false);
  assert.ok([...awards.values()].reduce((sum, n) => sum + n, 0n) <= 1_000_000n);
});

test("proteksi korban dipakai bersama dan dungeon memvalidasi tiap peserta", () => {
  const state = parseRpgState(null);
  assert.throws(() => assertPvpTargetAllowed(50, 19, state, +NOW), /Selisih level/);
  const protectedState = protectPvpTarget(state, +NOW);
  const duration = 90 * 60 * 1000;
  assert.throws(
    () => assertPvpTargetAllowed(40, 20, protectedState, +NOW + duration - 1),
    /dilindungi/,
  );
  assert.doesNotThrow(() => assertPvpTargetAllowed(40, 20, protectedState, +NOW + duration));
  assert.throws(() => validateDungeonParticipant(14, state, 15, +NOW), /minimal \*?Lv\.?15/);
});

test("incomePolicy mencicil tunggakan pajak 35% dan .pajak mengaktifkan perisai target 90 menit", async () => {
  const initialState = createDefaultRpgState();
  initialState.pendingWealthTax = "20000000";
  initialState.autoWealthTaxDay = "2026-12-01";
  let profile = buildMemberProfile({
    id: "inc-1",
    groupJid: "120@g.us",
    userJid: "6281@s.whatsapp.net",
    level: 25,
    createdAt: OLD,
    moneyBalance: 15_000_000n,
    bankBalance: 10_000_000n,
    rpgState: serializeRpgState(initialState),
  });
  let treasuryBalance = 5_000_000n;
  const fakeTx = {
    tenantGroup: {
      findUnique: async () => Promise.resolve({ treasuryBalance }),
      update: async ({ data }: { data: { treasuryBalance: bigint } }) => {
        treasuryBalance = data.treasuryBalance;
        return Promise.resolve({ treasuryBalance });
      },
    },
    groupMemberProfile: {
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const gte = (where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (gte !== undefined && profile.moneyBalance < gte) return { count: 0 };
        const mOp = data.moneyBalance as { decrement?: bigint } | undefined;
        if (mOp?.decrement) profile = { ...profile, moneyBalance: profile.moneyBalance - mOp.decrement };
        if ("rpgState" in data) profile = { ...profile, rpgState: data.rpgState as typeof profile.rpgState };
        return { count: 1 };
      },
    },
    groupMemberTransaction: { createMany: async () => Promise.resolve() },
  };
  const outcome = await applyIncomePolicyDetailedInTx({
    tx: fakeTx,
    profile,
    grossIncome: 10_000_000n,
    correlationId: "corr-tax-35",
    now: new Date("2026-12-01T12:00:00+07:00"),
  });
  assert.equal(outcome.pendingTaxSettled, 3_500_000n);
  assert.equal(parseRpgState(outcome.profile.rpgState).pendingWealthTax, "16500000");

  // .pajak memasang perisai pvp_target 90 menit walau petugas pajak berikutnya berbeda
  const c1 = buildMemberProfile({ id: "col-1", groupJid: "120@g.us", userJid: "6282@s.whatsapp.net", level: 25, createdAt: OLD, moneyBalance: 5_000_000n });
  const c2 = buildMemberProfile({ id: "col-2", groupJid: "120@g.us", userJid: "6283@s.whatsapp.net", level: 25, createdAt: OLD, moneyBalance: 5_000_000n });
  const target = buildMemberProfile({ id: "tgt-1", groupJid: "120@g.us", userJid: "6284@s.whatsapp.net", level: 25, createdAt: OLD, moneyBalance: 5_000_000n });
  const map = new Map([[c1.userJid, c1], [c2.userJid, c2], [target.userJid, target]]);
  const taxTx = {
    tenantGroup: fakeTx.tenantGroup,
    groupMemberProfile: {
      update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const p = [...map.values()].find((item) => item.id === where.id);
        assert.ok(p);
        const mOp = data.moneyBalance as { increment?: bigint; decrement?: bigint } | undefined;
        if (mOp?.increment) p.moneyBalance += mOp.increment;
        if (mOp?.decrement) p.moneyBalance -= mOp.decrement;
        if ("rpgState" in data) p.rpgState = data.rpgState as typeof p.rpgState;
        return p;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const p = [...map.values()].find((item) => item.id === where.id);
        if (!p) return { count: 0 };
        const gte = (where.moneyBalance as { gte?: bigint } | undefined)?.gte;
        if (gte !== undefined && p.moneyBalance < gte) return { count: 0 };
        const mOp = data.moneyBalance as { decrement?: bigint } | undefined;
        if (mOp?.decrement) p.moneyBalance -= mOp.decrement;
        if ("rpgState" in data) p.rpgState = data.rpgState as typeof p.rpgState;
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: Record<string, unknown> }) => {
        const p = [...map.values()].find((item) => item.id === where.id);
        assert.ok(p);
        return { ...p };
      },
    },
  };
  const rpgSvc = new RpgEconomyService(
    { findOrCreate: async (_g: string, u: string) => Promise.resolve({ ...map.get(u)! }), findByGroupAndUser: async (_g: string, u: string) => Promise.resolve(map.get(u) ? { ...map.get(u)! } : null) } as never,
    { create: async () => Promise.resolve() } as never,
    { intBetween: (min) => min, chance: () => true },
    { $transaction: async <T>(fn: (arg: typeof taxTx) => Promise<T>) => fn(taxTx) } as never,
  );
  const tTax = new Date("2026-12-01T06:00:00Z");
  await rpgSvc.collectTax("120@g.us", c1.userJid, target.userJid, tTax);
  await assert.rejects(
    () => rpgSvc.collectTax("120@g.us", c2.userJid, target.userJid, new Date(tTax.getTime() + 89 * 60_000)),
    /dilindungi/,
  );
  await assert.doesNotReject(
    () => rpgSvc.collectTax("120@g.us", c2.userJid, target.userJid, new Date(tTax.getTime() + 90 * 60_000)),
  );
});
