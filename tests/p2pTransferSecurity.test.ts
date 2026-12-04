import assert from "node:assert/strict";
import test from "node:test";
import type { GroupMemberProfile } from "@prisma/client";
import { SocialEconomyService } from "../src/services/fun/socialEconomy.service";
import { GiftService } from "../src/services/member/gift.service";
import { getDailyTransferInCap, WalletBankService } from "../src/services/member/walletBank.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
  withCardDelta,
  withCrateDelta,
  withItemDelta,
  withPendingWealthTax,
} from "../src/services/rpg/rpgState";
import { RpgExpansionService } from "../src/services/rpg/rpgExpansion.service";
import { InvalidAmountError } from "../src/types/memberEconomy";
import { AppUserError } from "../src/errors/appUserError";
import { buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const GID = "120363999123@g.us";
const TUYUL_1 = "628100000001@s.whatsapp.net";
const TUYUL_2 = "628100000002@s.whatsapp.net";
const MAIN_LOW = "628200000001@s.whatsapp.net";
const MAIN_HIGH = "628200000002@s.whatsapp.net";
const OLD_DATE = new Date("2025-01-01T00:00:00Z");

function createSecurityHarness(seeds: Partial<GroupMemberProfile>[]) {
  const profiles = new Map<string, GroupMemberProfile>();
  let treasuryBalance = 1_000_000_000n;
  let tenant = buildTenantGroup({ groupJid: GID, treasuryBalance });

  for (let i = 0; i < seeds.length; i += 1) {
    const s = seeds[i]!;
    const p = buildMemberProfile({
      id: s.id ?? `sec-${String(i + 1)}`,
      groupJid: GID,
      createdAt: OLD_DATE,
      level: 150,
      messageCount: 80,
      moneyBalance: 100_000_000n,
      pointsBalance: 500,
      limitBalance: 50,
      rpgState: serializeRpgState(createDefaultRpgState()),
      ...s,
    });
    profiles.set(p.userJid, p);
  }

  const applyData = (target: GroupMemberProfile, data: Record<string, unknown>) => {
    const next: GroupMemberProfile = { ...target };
    for (const k of ["moneyBalance", "bankBalance", "totalMoneyEarned"] as const) {
      const val = data[k] as { increment?: bigint; decrement?: bigint } | bigint | undefined;
      if (typeof val === "bigint") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    for (const k of [
      "pointsBalance",
      "totalPointsEarned",
      "limitBalance",
      "totalLimitsEarned",
    ] as const) {
      const val = data[k] as { increment?: number; decrement?: number } | number | undefined;
      if (typeof val === "number") next[k] = val;
      else if (val && typeof val === "object") {
        if (val.increment !== undefined) next[k] += val.increment;
        if (val.decrement !== undefined) next[k] -= val.decrement;
      }
    }
    if ("rpgState" in data) {
      next.rpgState = data.rpgState as GroupMemberProfile["rpgState"];
    }
    profiles.set(next.userJid, next);
    return { ...next };
  };

  const tx = {
    $queryRaw: async () => Promise.resolve([]),
    tenantGroup: {
      findUnique: async () => Promise.resolve({ ...tenant, treasuryBalance }),
      update: async ({ data }: { data: { treasuryBalance?: bigint; groupEventState?: unknown } }) => {
        if (data.treasuryBalance !== undefined) treasuryBalance = data.treasuryBalance;
        if ("groupEventState" in data) {
          tenant = { ...tenant, groupEventState: data.groupEventState as never };
        }
        return Promise.resolve({ ...tenant, treasuryBalance });
      },
    },
    groupMemberProfile: {
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const found = [...profiles.values()].find((p) => p.id === where.id);
        assert.ok(found);
        return Promise.resolve(applyData(found, data));
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const found = [...profiles.values()].find((p) => p.id === where.id);
        if (!found) return Promise.resolve({ count: 0 });
        const moneyCond = where.moneyBalance as { gte?: bigint } | undefined;
        if (moneyCond?.gte !== undefined && found.moneyBalance < moneyCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        const ptCond = where.pointsBalance as { gte?: number } | undefined;
        if (ptCond?.gte !== undefined && found.pointsBalance < ptCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        const limCond = where.limitBalance as { gte?: number } | undefined;
        if (limCond?.gte !== undefined && found.limitBalance < limCond.gte) {
          return Promise.resolve({ count: 0 });
        }
        applyData(found, data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = [...profiles.values()].find((p) => p.id === where.id);
        assert.ok(found);
        return Promise.resolve({ ...found });
      },
    },
  };

  const db = {
    $transaction: async <T>(fn: (arg: typeof tx) => Promise<T>): Promise<T> => fn(tx),
    tenantGroup: tx.tenantGroup,
  };
  const profileRepo = {
    findOrCreate: async (_g: string, userJid: string) => {
      const found = profiles.get(userJid);
      assert.ok(found, `Profile ${userJid} missing`);
      return Promise.resolve({ ...found });
    },
  };
  const txRepo = {
    findByIdempotencyKey: async () => Promise.resolve(null),
    create: async () => Promise.resolve({}),
  };

  return {
    profiles,
    getTreasury: () => treasuryBalance,
    db,
    profileRepo,
    txRepo,
  };
}

void test("Anti-tuyul .transfer: tier batas terima harian, multi-tuyul fan-in cap, dan penahanan lintas tengah malam", async () => {
  assert.equal(getDailyTransferInCap(14), 0n);
  assert.equal(getDailyTransferInCap(15), 500_000n);
  assert.equal(getDailyTransferInCap(29), 500_000n);
  assert.equal(getDailyTransferInCap(30), 1_000_000n);
  assert.equal(getDailyTransferInCap(75), 2_000_000n);
  assert.equal(getDailyTransferInCap(150), 5_000_000n);
  assert.equal(getDailyTransferInCap(250), 15_000_000n);

  const h = createSecurityHarness([
    { userJid: TUYUL_1, level: 150, moneyBalance: 50_000_000n },
    { userJid: TUYUL_2, level: 150, moneyBalance: 50_000_000n },
    { userJid: MAIN_LOW, level: 20, moneyBalance: 0n },
  ]);
  const wallet = new WalletBankService(h.profileRepo as never, h.txRepo as never, h.db as never);
  const tBeforeMidnight = new Date("2026-12-01T16:55:00Z"); // 23:55 WIB

  // Tuyul 1 kirim 300rb ke Main (Lv.20 max terima 500rb/hari)
  await wallet.transferMoney(GID, TUYUL_1, MAIN_LOW, 300_000n, tBeforeMidnight, {
    recipientIsMember: true,
  });

  // Tuyul 2 coba kirim 300rb di hari WIB sama -> total masuk bakal 600rb > 500rb -> DITOLAK
  await assert.rejects(
    () =>
      wallet.transferMoney(GID, TUYUL_2, MAIN_LOW, 300_000n, tBeforeMidnight, {
        recipientIsMember: true,
      }),
    /Batas terima transfer harian penerima/i,
  );

  // Tuyul 2 kirim sisa kuota 200rb -> pas 500rb -> OK
  await wallet.transferMoney(GID, TUYUL_2, MAIN_LOW, 200_000n, tBeforeMidnight, {
    recipientIsMember: true,
  });

  // 1 jam 10 menit kemudian (01:05 WIB hari berikutnya) Tuyul 1 coba kirim lagi 500rb -> jendela 24 jam pasangan masih 300rb + 500rb > 500rb!
  const tAfterMidnight = new Date("2026-12-01T18:05:00Z"); // 01:05 WIB tgl 2
  await assert.rejects(
    () =>
      wallet.transferMoney(GID, TUYUL_1, MAIN_LOW, 500_000n, tAfterMidnight, {
        recipientIsMember: true,
      }),
    /Batas transfer 24 jam ke penerima yang sama/i,
  );
});

void test("Anti-tuyul .transfer: cooldown keluar 10m, cooldown pair 1j, dan pajak progresif 5% -> 15% -> 25%", async () => {
  const h = createSecurityHarness([
    { userJid: TUYUL_1, level: 150, moneyBalance: 50_000_000n },
    { userJid: MAIN_HIGH, level: 150, moneyBalance: 0n },
  ]);
  const wallet = new WalletBankService(h.profileRepo as never, h.txRepo as never, h.db as never);
  const t0 = new Date("2026-12-01T03:00:00Z"); // 10:00 WIB

  // Transfer ke-1: pajak 5%
  const r1 = await wallet.transferMoney(GID, TUYUL_1, MAIN_HIGH, 1_000_000n, t0, {
    recipientIsMember: true,
  });
  assert.equal(r1.feePct, 5n);
  assert.equal(r1.tax, 50_000n);
  assert.equal(r1.receivedAmount, 950_000n);

  // Jeda 2 menit -> terblokir cooldown keluar 10 menit
  await assert.rejects(
    () =>
      wallet.transferMoney(GID, TUYUL_1, MAIN_HIGH, 1_000_000n, new Date(t0.getTime() + 2 * 60_000), {
        recipientIsMember: true,
      }),
    /Jeda transfer keluar belum selesai/i,
  );

  // Jeda 20 menit -> terblokir cooldown pasangan 1 jam
  await assert.rejects(
    () =>
      wallet.transferMoney(GID, TUYUL_1, MAIN_HIGH, 1_000_000n, new Date(t0.getTime() + 20 * 60_000), {
        recipientIsMember: true,
      }),
    /Jeda transfer ke penerima yang sama belum selesai/i,
  );

  // Transfer ke-2 setelah 65 menit: pajak naik jadi 15%
  const t2 = new Date(t0.getTime() + 65 * 60_000);
  const r2 = await wallet.transferMoney(GID, TUYUL_1, MAIN_HIGH, 1_000_000n, t2, {
    recipientIsMember: true,
  });
  assert.equal(r2.feePct, 15n);
  assert.equal(r2.tax, 150_000n);
  assert.equal(r2.receivedAmount, 850_000n);

  // Transfer ke-3 setelah 65 menit lagi: pajak naik jadi 25%
  const t3 = new Date(t2.getTime() + 65 * 60_000);
  const r3 = await wallet.transferMoney(GID, TUYUL_1, MAIN_HIGH, 1_000_000n, t3, {
    recipientIsMember: true,
  });
  assert.equal(r3.feePct, 25n);
  assert.equal(r3.tax, 250_000n);
  assert.equal(r3.receivedAmount, 750_000n);
  assert.equal(h.getTreasury(), 1_000_450_000n);
});

void test("Pengetatan aktivitas chat (< 50 pesan), tunggakan pajak kekayaan, .giftpoint/.giftlimit, .trade, dan .lelang", async () => {
  const sTax = serializeRpgState(withPendingWealthTax(createDefaultRpgState(), 500_000n));
  const crateState = serializeRpgState(withItemDelta(withCardDelta(withCrateDelta(createDefaultRpgState(), "mythic", 5), "ur_01", 6), "berlian", 25));

  const h = createSecurityHarness([
    { userJid: TUYUL_1, level: 50, messageCount: 60, pointsBalance: 500, limitBalance: 50, rpgState: crateState },
    { userJid: TUYUL_2, level: 50, messageCount: 60, pointsBalance: 500, limitBalance: 50, rpgState: crateState },
    { userJid: MAIN_LOW, level: 15, messageCount: 60, moneyBalance: 5_000_000n, pointsBalance: 0, limitBalance: 0 },
    { userJid: "628300000001@s.whatsapp.net", level: 50, messageCount: 10 },
    { userJid: "628300000002@s.whatsapp.net", level: 50, messageCount: 80, rpgState: sTax },
  ]);

  const wallet = new WalletBankService(h.profileRepo as never, h.txRepo as never, h.db as never);
  const gift = new GiftService(h.profileRepo as never, h.txRepo as never, h.db as never);
  const expansion = new RpgExpansionService(h.profileRepo as never, h.txRepo as never, {} as never, undefined, h.db as never);
  const social = new SocialEconomyService(h.profileRepo as never, h.txRepo as never, {} as never, h.db as never);
  const now = new Date("2026-12-01T05:00:00Z");

  // 1. Penerima pasif (< 50 pesan) dan penunggak pajak ditolak
  await assert.rejects(
    () =>
      wallet.transferMoney(GID, TUYUL_1, "628300000001@s.whatsapp.net", 100_000n, now, {
        recipientIsMember: true,
      }),
    /wajib aktif berinteraksi di grup minimal 50 pesan/i,
  );
  await assert.rejects(
    () =>
      wallet.transferMoney(GID, TUYUL_1, "628300000002@s.whatsapp.net", 100_000n, now, {
        recipientIsMember: true,
      }),
    /tunggakan pajak kekayaan/i,
  );

  // 2. .giftpoint & .giftlimit cap penerima lintas tuyul
  await gift.giftPoints({
    groupJid: GID,
    senderJid: TUYUL_1,
    recipientJid: MAIN_LOW,
    amount: 60,
    participantJids: [TUYUL_1, MAIN_LOW],
    botJid: "bot@s.whatsapp.net",
    now,
  });
  await assert.rejects(
    () =>
      gift.giftPoints({
        groupJid: GID,
        senderJid: TUYUL_2,
        recipientJid: MAIN_LOW,
        amount: 50,
        participantJids: [TUYUL_2, MAIN_LOW],
        botJid: "bot@s.whatsapp.net",
        now,
      }),
    /Kuota terima poin penerima hari ini tersisa 40/i,
  );

  await gift.giftLimit({
    groupJid: GID,
    senderJid: TUYUL_1,
    recipientJid: MAIN_LOW,
    amount: 6,
    participantJids: [TUYUL_1, MAIN_LOW],
    botJid: "bot@s.whatsapp.net",
    now,
  });
  await assert.rejects(
    () =>
      gift.giftLimit({
        groupJid: GID,
        senderJid: TUYUL_2,
        recipientJid: MAIN_LOW,
        amount: 5,
        participantJids: [TUYUL_2, MAIN_LOW],
        botJid: "bot@s.whatsapp.net",
        now,
      }),
    /Kuota terima limit penerima hari ini tersisa 4/i,
  );

  // 3. .trade cap crate (5/hari) & item (20/hari) di penerima
  await expansion.tradeItem(GID, TUYUL_1, MAIN_LOW, "mythic", 3, now.getTime());
  await assert.rejects(
    () => expansion.tradeItem(GID, TUYUL_2, MAIN_LOW, "mythic", 3, now.getTime()),
    /Kuota terima barter crate penerima hari ini tersisa 2/i,
  );
  await expansion.tradeItem(GID, TUYUL_1, MAIN_LOW, "berlian", 15, now.getTime());
  await assert.rejects(
    () => expansion.tradeItem(GID, TUYUL_2, MAIN_LOW, "berlian", 6, now.getTime()),
    /Kuota terima barter item penerima hari ini tersisa 5/i,
  );

  // 4. .lelang cap hasil penjual (Lv.15 = 500rb) & blokir pasangan berulang 24 jam
  await social.openAuctionPersisted(GID, MAIN_LOW, "Pedang Kayu", 200_000n, now.getTime());
  await assert.rejects(
    () => social.placeBid(GID, TUYUL_1, 600_000n, now.getTime() + 1_000),
    (err: unknown) => err instanceof InvalidAmountError && /Batas hasil lelang harian penjual/.test(err.message),
  );
  await social.placeBid(GID, TUYUL_1, 300_000n, now.getTime() + 1_000);
  await social.closeAuction(GID, MAIN_LOW, false, now.getTime() + 2_000);

  // Pasangan yang sama coba lelang lagi 1 jam kemudian (di hari atau di atas Lv.150) -> ditolak cooldown 24 jam
  const pLow = h.profiles.get(MAIN_LOW)!;
  pLow.level = 150;
  pLow.rpgState = serializeRpgState({
    ...parseRpgState(pLow.rpgState),
    dailyAuction: { dateKey: "2026-12-01", receivedAmount: "0" },
  });
  await social.openAuctionPersisted(GID, MAIN_LOW, "Pedang Baja", 200_000n, now.getTime() + 3_600_000);
  await assert.rejects(
    () => social.placeBid(GID, TUYUL_1, 300_000n, now.getTime() + 3_601_000),
    /sudah bertransaksi lelang dengan penjual ini dalam 24 jam terakhir/i,
  );
  await social.cancelAuctionPersisted(GID, MAIN_LOW, false, now.getTime() + 3_602_000);

  // Setelah 24 jam lewat, pasangan yang sama boleh bertransaksi lelang lagi
  await social.openAuctionPersisted(GID, MAIN_LOW, "Pedang Baja", 200_000n, now.getTime() + 25 * 3_600_000);
  await social.placeBid(GID, TUYUL_1, 300_000n, now.getTime() + 25 * 3_600_000 + 1_000);
  const resAfter24h = await social.closeAuction(GID, MAIN_LOW, false, now.getTime() + 25 * 3_600_000 + 2_000);
  assert.equal(resAfter24h.settled, true);
});

void AppUserError;
