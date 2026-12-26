import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { GroupMemberProfile } from "@prisma/client";

import { commandRouter } from "../src/commands/index";
import { handleSabungPet } from "../src/commands/rpg/arenaGiveawayShop.command";
import { MemberAdminService } from "../src/services/member/memberAdmin.service";
import { arenaGiveawayShopService } from "../src/services/rpg/arenaGiveawayShop.service";
import {
  computeMemberNetWorthBreakdown,
  resolveDepositoBreakdown,
} from "../src/services/rpg/netWorth";
import {
  CryptoMarketService,
  MAX_CRYPTO_PORTFOLIO_VALUE,
} from "../src/services/rpg/cryptoMarket.service";
import { CRYPTO_PRICE_MICRO_SCALE } from "../src/services/rpg/crypto/crypto.constants";
import {
  calculateMarketSellSettlement,
  computeWeightedBuyTimestamp,
  EXCHANGE_CAPITAL_GAIN_TAX_BPS,
  EXCHANGE_SCALP_MEDIUM_TAX_BPS,
  EXCHANGE_SCALP_SHORT_TAX_BPS,
  EXCHANGE_SELL_TAX_BPS,
  resetDynamicMarketsForTests,
} from "../src/services/rpg/dynamicMarket.engine";
import {
  DEPOSITO_DAILY_INTEREST_PERCENT,
  DEPOSITO_MAX_PRINCIPAL,
  MAX_STOCK_BUY_LOTS_PER_TX,
  MAX_STOCK_LOTS_PER_TICKER,
  MAX_STOCK_PORTFOLIO_VALUE,
  PROPERTY_CATALOG,
  STOCK_DIVIDEND_RATE_BPS,
} from "../src/services/rpg/rpgExpansionCatalog";
import { CAREER_CATALOG } from "../src/services/rpg/careerPrestigeCatalog";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import {
  createDefaultRpgState,
  MAX_NPC_PARTNER_SLOTS,
  parseRpgState,
  serializeRpgState,
  withDeposito,
  withStockHolding,
  withUpdatedCryptoHolding,
} from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GROUP_JID = "120363999000111222@g.us";
const USER_A = "6282246781991@s.whatsapp.net";
const SUPER_OWNER = "62895366009208@s.whatsapp.net";

function createMarketTestHarness() {
  const profiles = new Map<string, GroupMemberProfile>();
  let tenant = buildTenantGroup({
    groupJid: GROUP_JID,
    treasuryBalance: 10_000_000n,
  });

  const seed = (userJid: string, overrides: Partial<GroupMemberProfile> = {}) => {
    const p = buildMemberProfile({
      id: `p-${userJid}`,
      groupJid: GROUP_JID,
      userJid,
      level: 100,
      experience: 200_000,
      moneyBalance: 200_000_000_000n,
      bankBalance: 0n,
      totalMoneyEarned: 200_000_000_000n,
      rpgState: serializeRpgState(createDefaultRpgState()),
      ...overrides,
    });
    profiles.set(userJid, p);
    return p;
  };

  const applyData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    for (const k of ["level", "experience", "pointsBalance", "limitBalance"] as const) {
      const val = data[k] as { increment?: number } | number | undefined;
      if (typeof val === "number") next[k] = val;
      else if (val && typeof val === "object" && val.increment !== undefined) {
        next[k] += val.increment;
      }
    }
    if ("rpgState" in data) next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    profiles.set(next.userJid, next);
    return next;
  };

  const findById = (id: string) => {
    for (const p of profiles.values()) {
      if (p.id === id) return p;
    }
    throw new Error("Profile not found");
  };

  const tx = {
    tenantGroup: {
      findUnique: () => Promise.resolve({ ...tenant }),
      update: (args: { data: { treasuryBalance?: bigint } }) => {
        if (args.data.treasuryBalance !== undefined) {
          tenant = { ...tenant, treasuryBalance: args.data.treasuryBalance };
        }
        return Promise.resolve({ ...tenant });
      },
    },
    groupMemberProfile: {
      findMany: () => Promise.resolve(Array.from(profiles.values())),
      findUniqueOrThrow: (args: { where: { id: string } }) =>
        Promise.resolve({ ...findById(args.where.id) }),
      update: (args: { where: { id: string }; data: Record<string, unknown> }) =>
        Promise.resolve({ ...applyData(findById(args.where.id), args.data) }),
      updateMany: (args: {
        where: { id: string; moneyBalance?: { gte: bigint } };
        data: Record<string, unknown>;
      }) => {
        const cur = findById(args.where.id);
        if (
          args.where.moneyBalance?.gte !== undefined &&
          cur.moneyBalance < args.where.moneyBalance.gte
        ) {
          return Promise.resolve({ count: 0 });
        }
        applyData(cur, args.data);
        return Promise.resolve({ count: 1 });
      },
      upsert: (args: { where: { groupJid_userJid: { userJid: string } } }) =>
        Promise.resolve({
          ...(profiles.get(args.where.groupJid_userJid.userJid) ??
            seed(args.where.groupJid_userJid.userJid)),
        }),
    },
  };

  const profileRepo = {
    findOrCreate: (groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      if (existing) return Promise.resolve({ ...existing });
      return Promise.resolve({ ...seed(userJid, { groupJid }) });
    },
    findByGroupAndUser: (_groupJid: string, userJid: string) => {
      const existing = profiles.get(userJid);
      return Promise.resolve(existing ? { ...existing } : null);
    },
    addLimitToAll: () => Promise.resolve({ count: 0 }),
  };

  const txLogs: Record<string, unknown>[] = [];
  const txRepo = {
    create: (data: Record<string, unknown>) => {
      txLogs.push(data);
      return Promise.resolve(data);
    },
  };

  const redeemRepo = {
    findByGroupAndCode: () => Promise.resolve(null),
    listByGroup: () => Promise.resolve([]),
    create: () => Promise.reject(new Error("unused")),
    updateClaimedBy: () => Promise.reject(new Error("unused")),
  };

  const db = {
    $transaction: <T>(fn: (argTx: typeof tx) => Promise<T>): Promise<T> => fn(tx),
  };

  return {
    profiles,
    txLogs,
    seed,
    getTenant: () => tenant,
    profileRepo,
    txRepo,
    redeemRepo,
    db,
  };
}

void describe("Deposito 250Jt (1,5%/hari), Anti-Scalp Saham & Kripto, Dividen Saham & MaxAkun", () => {
  void it("Deposito maksimal Rp 250 Juta dengan bunga 1,5%/hari (kunci 3 hari) dan menjaga rate lama", async () => {
    assert.equal(DEPOSITO_MAX_PRINCIPAL, 250_000_000n);
    assert.equal(DEPOSITO_DAILY_INTEREST_PERCENT, 1.5);

    const h = createMarketTestHarness();
    h.seed(USER_A, { moneyBalance: 500_000_000n });
    const cryptoSvc = new CryptoMarketService(
      h.profileRepo as never,
      h.txRepo as never,
      h.db as never,
    );
    const exp = new RpgExpansionService(
      h.profileRepo as never,
      h.txRepo as never,
      h.redeemRepo as never,
      cryptoSvc,
      h.db as never,
    );

    const t0 = new Date("2026-11-30T05:00:00Z"); // 12:00 WIB
    await assert.rejects(
      () => exp.openDeposito(GROUP_JID, USER_A, DEPOSITO_MAX_PRINCIPAL + 1n, t0),
      /Maksimal pokok deposito/,
    );

    const opened = await exp.openDeposito(GROUP_JID, USER_A, DEPOSITO_MAX_PRINCIPAL, t0);
    assert.equal(opened.principal, 250_000_000n);
    assert.equal(opened.ratePercent, 1.5);

    const t7d = new Date(t0.getTime() + 7 * 24 * 60 * 60 * 1000);
    const wd = await exp.withdrawDeposito(GROUP_JID, USER_A, t7d);
    assert.equal(wd.daysHeld, 7);
    assert.equal(wd.interest, 26_250_000n); // Rp 26,25 Juta (7 * 1,5% dari Rp 250Jt)
    assert.equal(wd.totalReceived, 276_250_000n);

    // Deposito lama yang tersimpan ratePercent 0.5 tetap memakai rate 0.5%
    const legacyState = withDeposito(createDefaultRpgState(), {
      principal: "100000000",
      depositedAt: t0.getTime(),
      ratePercent: 0.5,
    });
    const legacyBreakdown = resolveDepositoBreakdown(legacyState, t0.getTime() + 2 * 86_400_000);
    assert.equal(legacyBreakdown.ratePercent, 0.5);
    assert.equal(legacyBreakdown.accruedInterest, 1_000_000n);
  });

  void it("Pasar Saham & Kripto: pajak flat 1% (0,5% bursa + 0,5% Kas Negara), tanpa CGT, batas posisi & bebas jual", async () => {
    resetDynamicMarketsForTests();

    // Settlement math check: 1% flat di semua durasi, 0% CGT, 50/50 split burn/kas
    const sShort = calculateMarketSellSettlement({
      grossProceeds: 1_000_000n,
      avgUnitCost: 1_000_000n,
      quantity: 1,
      boughtAtMs: 1_000_000,
      nowMs: 1_000_000 + 60 * 1000,
    });
    assert.equal(sShort.sellTaxBps, EXCHANGE_SCALP_SHORT_TAX_BPS);
    assert.equal(sShort.exchangeFee, 10_000n);
    assert.equal(sShort.treasuryTax, 5_000n);
    assert.equal(sShort.brokerFee, 5_000n);
    assert.equal(sShort.capitalGainTax, 0n);

    const sMedium = calculateMarketSellSettlement({
      grossProceeds: 1_000_000n,
      avgUnitCost: 800_000n,
      quantity: 1,
      boughtAtMs: 1_000_000,
      nowMs: 1_000_000 + 4 * 60 * 60 * 1000,
    });
    assert.equal(sMedium.sellTaxBps, EXCHANGE_SCALP_MEDIUM_TAX_BPS);
    assert.equal(sMedium.exchangeFee, 10_000n);
    assert.equal(sMedium.capitalGainTax, 0n);
    assert.equal(EXCHANGE_CAPITAL_GAIN_TAX_BPS, 0);

    const sNormal = calculateMarketSellSettlement({
      grossProceeds: 1_000_000n,
      avgUnitCost: 500_000n,
      quantity: 1,
      boughtAtMs: 1_000_000,
      nowMs: 1_000_000 + 9 * 60 * 60 * 1000,
    });
    assert.equal(sNormal.sellTaxBps, EXCHANGE_SELL_TAX_BPS);
    assert.equal(sNormal.exchangeFee, 10_000n);
    assert.equal(sNormal.capitalGainTax, 0n);

    // Weighted timestamp mencegah 1-lot anchor bypass
    const nowMs = 1_796_000_000_000;
    const weighted = computeWeightedBuyTimestamp(1, nowMs - 48 * 3_600_000, 500, nowMs);
    assert.ok(
      nowMs - weighted < 2 * 3_600_000,
      "Beli 500 lot baru setelah 1 lot lama tetap masuk kategori scalping < 2 jam",
    );

    const h = createMarketTestHarness();
    // Seed USER_A dengan legacy 60.000 BBCA (> MAX_STOCK_LOTS_PER_TICKER = 50.000) untuk cek tidak terjebak
    const legacyState = withStockHolding(createDefaultRpgState(), "BBCA", {
      lots: 60_000,
      avgPrice: "1000000",
    });
    h.seed(USER_A, {
      moneyBalance: 500_000_000_000n,
      createdAt: new Date("2026-11-28T05:00:00Z"),
      rpgState: serializeRpgState(legacyState),
    });

    const cryptoSvc = new CryptoMarketService(
      h.profileRepo as never,
      h.txRepo as never,
      h.db as never,
    );
    const exp = new RpgExpansionService(
      h.profileRepo as never,
      h.txRepo as never,
      h.redeemRepo as never,
      cryptoSvc,
      h.db as never,
    );

    const tradeDate = new Date("2026-11-30T05:00:00Z"); // 12:00 WIB (bursa buka)
    assert.equal(MAX_STOCK_BUY_LOTS_PER_TX, 1_000);
    assert.equal(MAX_STOCK_LOTS_PER_TICKER, 50_000);
    assert.equal(MAX_STOCK_PORTFOLIO_VALUE, 2_000_000_000n);
    assert.equal(MAX_CRYPTO_PORTFOLIO_VALUE, 1_000_000_000n);

    // Tolak beli saham > MAX_STOCK_BUY_LOTS_PER_TX (1.000)
    await assert.rejects(
      () => exp.buyStock(GROUP_JID, USER_A, "TLKM", MAX_STOCK_BUY_LOTS_PER_TX + 1, tradeDate),
      /antara 1 sampai 1\.000/i,
    );
    // Tolak beli BBCA karena sudah punya 60.000 (>50.000), tetapi jual 60.000 tetap diperbolehkan
    await assert.rejects(
      () => exp.buyStock(GROUP_JID, USER_A, "BBCA", 1, tradeDate),
      /maksimal.*50\.000/i,
    );
    const soldLegacy = await exp.sellStock(GROUP_JID, USER_A, "BBCA", 60_000, tradeDate);
    assert.equal(soldLegacy.sellTaxBps, EXCHANGE_SELL_TAX_BPS);
    assert.equal(soldLegacy.remainingLots, 0);

    // Beli 1.000 lot diperbolehkan setelah cooldown order; lalu cek cap total portofolio Rp 2M tidak bisa ditembus
    const afterCooldown = new Date(tradeDate.getTime() + 4 * 60_000);
    const buy1k = await exp.buyStock(GROUP_JID, USER_A, "BBCA", 1_000, afterCooldown);
    assert.equal(buy1k.remainingLots, 1_000);
    const mnjiQuote = exp.getStockMarket(tradeDate).find((q) => q.ticker === "MNJI");
    assert.ok(mnjiQuote);
    const nearCapLots = Number(MAX_STOCK_PORTFOLIO_VALUE / mnjiQuote.lotPrice);
    const bigStockState = withStockHolding(createDefaultRpgState(), "MNJI", {
      lots: nearCapLots,
      avgPrice: mnjiQuote.lotPrice.toString(),
      boughtAt: tradeDate.getTime() - 48 * 3_600_000,
    });
    h.seed("628777111222@s.whatsapp.net", {
      moneyBalance: 500_000_000_000n,
      rpgState: serializeRpgState(bigStockState),
    });
    await assert.rejects(
      () => exp.buyStock(GROUP_JID, "628777111222@s.whatsapp.net", "BBCA", 500, tradeDate),
      /maksimal Rp 2\.000\.000\.000/i,
    );

    // Batas minimal order (Rp 100.000), dukungan pecahan 0.002 BTC, dan maks posisi portofolio Rp 1M
    await assert.rejects(
      () => cryptoSvc.buyCrypto(GROUP_JID, USER_A, "DOGE", 10, tradeDate),
      /Minimal transaksi beli kripto adalah/i,
    );
    const smallBtcBuy = await cryptoSvc.buyCrypto(GROUP_JID, USER_A, "BTC", 0.002, tradeDate);
    assert.equal(smallBtcBuy.units, 0.002);
    assert.equal(smallBtcBuy.feeAmount, smallBtcBuy.grossMoney / 100n);

    const btcQuote = cryptoSvc.getQuote("BTC", tradeDate);
    const bigBtcQty = Number(MAX_CRYPTO_PORTFOLIO_VALUE / btcQuote.price);
    const bigCryptoState = withUpdatedCryptoHolding(createDefaultRpgState(), "BTC", bigBtcQty, {
      boughtAt: tradeDate.getTime() - 48 * 3_600_000,
      avgPrice: (btcQuote.priceMicroIdr / CRYPTO_PRICE_MICRO_SCALE).toString(),
    });
    h.seed("628777333444@s.whatsapp.net", {
      moneyBalance: 500_000_000_000n,
      rpgState: serializeRpgState(bigCryptoState),
    });
    await assert.rejects(
      () => cryptoSvc.buyCrypto(GROUP_JID, "628777333444@s.whatsapp.net", "BTC", 0.5, tradeDate),
      /maksimal \*?Rp 1\.000\.000\.000/i,
    );
  });

  void it(".dividensaham membayar 3%/hari berbasis baseLotPrice, menabung hingga 7 hari per batch & anti-exploit", async () => {
    resetDynamicMarketsForTests();
    const h = createMarketTestHarness();
    const t0 = new Date("2026-11-30T05:00:00Z"); // 12:00 WIB
    const t0Ms = t0.getTime();

    // TLKM baru 10 jam (<24 jam), ANTM sudah 30 jam (1 hari)
    let state = createDefaultRpgState();
    state = withStockHolding(state, "TLKM", {
      lots: 100,
      avgPrice: "420000",
      boughtAt: t0Ms - 10 * 3_600_000,
    });
    state = withStockHolding(state, "ANTM", {
      lots: 200,
      avgPrice: "280000",
      boughtAt: t0Ms - 30 * 3_600_000,
    });
    h.seed(USER_A, {
      moneyBalance: 100_000_000n,
      rpgState: serializeRpgState(state),
    });

    const cryptoSvc = new CryptoMarketService(
      h.profileRepo as never,
      h.txRepo as never,
      h.db as never,
    );
    const exp = new RpgExpansionService(
      h.profileRepo as never,
      h.txRepo as never,
      h.redeemRepo as never,
      cryptoSvc,
      h.db as never,
    );

    const divRes = await exp.claimStockDividend(GROUP_JID, USER_A, t0);
    assert.equal(divRes.eligibleTickers.length, 1);
    assert.equal(divRes.eligibleTickers[0]?.ticker, "ANTM");
    assert.equal(divRes.eligibleTickers[0]?.days, 1);
    assert.deepEqual(divRes.ineligibleTickers, ["TLKM"]);
    assert.equal(STOCK_DIVIDEND_RATE_BPS, 300);
    // ANTM baseLotPrice = 280.000 -> 200 lot * 280k * 3% = 1.680.000 gross, -10% PPh = 1.512.000 net
    const grossDiv = (280_000n * 200n * BigInt(STOCK_DIVIDEND_RATE_BPS)) / 10_000n;
    const expectedDiv = grossDiv - (grossDiv * 1_000n) / 10_000n;
    assert.equal(divRes.grossDividend, grossDiv);
    assert.equal(divRes.dividendMoney, expectedDiv);

    // Klaim ulang 1 jam kemudian ditolak karena belum ada batch mencapai 24 jam lagi
    await assert.rejects(
      () => exp.claimStockDividend(GROUP_JID, USER_A, new Date(t0Ms + 3_600_000)),
      /mencapai 24 jam/i,
    );

    // Klaim setelah 5 hari kemudian -> ANTM & TLKM sama-sama cair multi-hari!
    const divDay5 = await exp.claimStockDividend(GROUP_JID, USER_A, new Date(t0Ms + 5 * 86_400_000));
    assert.equal(divDay5.eligibleTickers.length, 2);
    assert.equal(divDay5.maxDaysClaimed, 5);

    // Kalau hanya punya saham < 24 jam, ditolak dengan pesan 24 jam
    let freshState = createDefaultRpgState();
    freshState = withStockHolding(freshState, "TLKM", {
      lots: 10,
      avgPrice: "420000",
      boughtAt: t0Ms,
    });
    h.seed("628999@s.whatsapp.net", {
      moneyBalance: 100_000_000n,
      rpgState: serializeRpgState(freshState),
    });
    await assert.rejects(
      () => exp.claimStockDividend(GROUP_JID, "628999@s.whatsapp.net", t0),
      /mencapai 24 jam/i,
    );
  });

  void it("Command .dividensaham, .addmoney, .setmoney, .maxakun terdaftar & MemberAdminService.maxOutMemberAccount memaksimalkan seluruh aset > Rp 1T", async () => {
    for (const cmd of ["dividensaham", "addmoney", "setmoney", "maxakun"]) {
      assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar`);
    }

    const h = createMarketTestHarness();
    h.seed(USER_A, {
      level: 1,
      experience: 0,
      moneyBalance: 500_000n,
      bankBalance: 0n,
      pointsBalance: 10,
      limitBalance: 50,
    });

    const econDummy = {} as never;
    const auditMock = { create: () => Promise.resolve({}) };
    const admin = new MemberAdminService(
      econDummy,
      h.profileRepo as never,
      auditMock as never,
      h.txRepo as never,
      h.db as never,
    );

    const added = await admin.addMoney(GROUP_JID, USER_A, 1_000_000_000n, SUPER_OWNER);
    assert.equal(added.after, 1_000_500_000n);

    const setRes = await admin.setMoney(GROUP_JID, USER_A, 2_000_000n, SUPER_OWNER);
    assert.equal(setRes.after, 2_000_000n);

    const now = new Date("2026-11-30T10:00:00Z");
    const maxed = await admin.maxOutMemberAccount(GROUP_JID, USER_A, SUPER_OWNER, now);
    assert.equal(maxed.level, 1000);
    assert.ok(maxed.experience >= 5_094_900);
    assert.equal(maxed.moneyBalance, 150_000_000n);
    assert.equal(maxed.bankBalance, 1_000_000_000n);
    assert.equal(
      maxed.propertiesCount,
      PROPERTY_CATALOG.reduce((s, p) => s + p.maxOwned, 0),
    );
    assert.equal(maxed.depositoPrincipal, DEPOSITO_MAX_PRINCIPAL);

    const savedProfile = h.profiles.get(USER_A);
    assert.ok(savedProfile);
    const savedState = parseRpgState(savedProfile.rpgState);
    assert.equal(savedState.properties.kota, 1);
    assert.equal(savedState.deposito?.ratePercent, 1.5);
    assert.equal(savedState.prestige, 3);
    assert.equal(savedState.npcRomance.maxSlots, MAX_NPC_PARTNER_SLOTS);

    const nw = computeMemberNetWorthBreakdown(savedProfile, now);
    assert.ok(nw.stocksValue >= 2_000_000_000n, "Portofolio saham maxakun V3 harus >= Rp 2 M");
    assert.ok(nw.cryptoValue >= 1_000_000_000n, "Portofolio kripto maxakun V3 harus >= Rp 1 M");
    assert.ok(
      nw.netWorth >= 3_500_000_000n,
      `Net worth akun max V3 (${nw.netWorth.toString()}) harus >= Rp 3,5 Miliar`,
    );
  });

  void it(".sabungpet menyembunyikan statistik pet saat menantang dan baru menampilkannya saat diterima", async () => {
    const replies: string[] = [];
    const origCreate =
      arenaGiveawayShopService.createPetArenaChallenge.bind(arenaGiveawayShopService);
    const origAccept =
      arenaGiveawayShopService.acceptPetArenaChallenge.bind(arenaGiveawayShopService);

    const USER_B = "628111222333@s.whatsapp.net";
    arenaGiveawayShopService.createPetArenaChallenge = async () => ({
      groupJid: GROUP_JID,
      challengerJid: USER_A,
      opponentJid: USER_B,
      challengerPet: {
        id: "naga",
        label: "Naga Legendaris",
        level: 50,
        stage: 5,
        basePower: 1475,
        tierBonus: 125,
        power: 1600,
      },
      opponentPet: {
        id: "kucing",
        label: "Kucing Oren",
        level: 10,
        stage: 0,
        basePower: 250,
        tierBonus: 25,
        power: 275,
      },
      bet: 2_000_000n,
      expiresAt: Date.now() + 180_000,
    });

    arenaGiveawayShopService.acceptPetArenaChallenge = async () => ({
      challengerJid: USER_A,
      opponentJid: USER_B,
      challengerPet: {
        id: "naga",
        label: "Naga Legendaris",
        level: 50,
        stage: 5,
        basePower: 1475,
        tierBonus: 125,
        roll: 30,
        power: 1630,
      },
      opponentPet: {
        id: "kucing",
        label: "Kucing Oren",
        level: 10,
        stage: 0,
        basePower: 250,
        tierBonus: 25,
        roll: 40,
        power: 315,
      },
      winnerJid: USER_A,
      loserJid: USER_B,
      bet: 2_000_000n,
      winnerXpGained: 30,
      winnerPetExpGained: 190,
      winnerPetLeveledUp: false,
      winnerPetNewLevel: 50,
      winnerMoney: 502_000_000n,
      loserMoney: 8_000_000n,
    });

    try {
      const challengeCtx = buildCommandContext({
        chatJid: GROUP_JID,
        isGroup: true,
        tenantGroup: buildTenantGroup({ groupJid: GROUP_JID }),
        senderUserJid: USER_A,
        commandName: "sabungpet",
        args: [`@${USER_B.split("@")[0]}`, "2jt"],
        mentionedJids: [USER_B],
        reply: async (text) => {
          replies.push(text);
        },
      });
      await handleSabungPet(challengeCtx);
      const challengeMsg = replies[0] ?? "";
      assert.ok(challengeMsg.includes("dirahasiakan"));
      assert.equal(challengeMsg.includes("Naga Legendaris"), false);
      assert.equal(challengeMsg.includes("Lv.50"), false);
      assert.equal(challengeMsg.includes("Power"), false);

      const acceptCtx = buildCommandContext({
        chatJid: GROUP_JID,
        isGroup: true,
        tenantGroup: buildTenantGroup({ groupJid: GROUP_JID }),
        senderUserJid: USER_B,
        commandName: "sabungpet",
        args: ["terima"],
        reply: async (text) => {
          replies.push(text);
        },
      });
      await handleSabungPet(acceptCtx);
      const resultMsg = replies[1] ?? "";
      assert.ok(resultMsg.includes("Naga Legendaris"));
      assert.ok(resultMsg.includes("Kucing Oren"));
      assert.ok(resultMsg.includes("Power Total: *1630*"));
      assert.ok(resultMsg.includes("Power Total: *315*"));
    } finally {
      arenaGiveawayShopService.createPetArenaChallenge = origCreate;
      arenaGiveawayShopService.acceptPetArenaChallenge = origAccept;
    }
  });

  void it("Gaji karir (CAREER_CATALOG) mengikuti skala Season 30 hari", () => {
    const expectedByJob: Record<string, bigint> = {
      kurir: 60_000n,
      barista: 110_000n,
      programmer: 200_000n,
      dokter: 350_000n,
      pilot: 600_000n,
      ceo: 950_000n,
      menteri: 1_450_000n,
      konglomerat: 2_200_000n,
    };
    for (const spec of CAREER_CATALOG) {
      assert.equal(
        spec.basePay,
        expectedByJob[spec.id],
        `Gaji karir ${spec.id} harus cocok katalog V3`,
      );
    }
  });
});
