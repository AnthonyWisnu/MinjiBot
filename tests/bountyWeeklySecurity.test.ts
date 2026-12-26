import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMoneyTransferPolicy } from "../src/services/rpg/economy/p2pTransferPolicy";
import { DEFAULT_GROUP_TREASURY } from "../src/services/rpg/rpgEconomy.service";
import {
  createDefaultRpgState,
  parseRpgState,
  serializeRpgState,
} from "../src/services/rpg/rpgState";
import { toWibDateKey } from "../src/utils/wibDate";
import { createHarness } from "./helpers/raidFarmBounties.fixture";

const GROUP_JID = "120@g.us";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const JID = {
  poster75: "62810001@s.whatsapp.net",
  poster15: "62810002@s.whatsapp.net",
  tuyulLvl: "62820001@s.whatsapp.net",
  tuyulChat: "62820002@s.whatsapp.net",
  tuyulAge: "62820003@s.whatsapp.net",
  targetOk: "62820004@s.whatsapp.net",
  targetA: "62820005@s.whatsapp.net",
  targetB: "62820006@s.whatsapp.net",
  targetBpjs: "62820007@s.whatsapp.net",
  hunterChat: "62830001@s.whatsapp.net",
  hunter30: "62830002@s.whatsapp.net",
  hunter75: "62830003@s.whatsapp.net",
} as const;

void test("Anti-Alt Bounty: blokir target/pemburu tuyul (<Lv.15, <50 pesan, <24j) dan tolak stacking > Rp 5 Jt", async () => {
  const t0 = Date.parse("2026-12-01T10:00:00+07:00");
  const { service, profiles } = createHarness(
    [
      {
        groupJid: GROUP_JID,
        userJid: JID.poster75,
        level: 75,
        messageCount: 80,
        moneyBalance: 20_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.tuyulLvl,
        level: 10,
        messageCount: 80,
        moneyBalance: 5_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.tuyulChat,
        level: 20,
        messageCount: 12,
        moneyBalance: 5_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.tuyulAge,
        level: 20,
        messageCount: 80,
        moneyBalance: 5_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.targetOk,
        level: 20,
        messageCount: 60,
        moneyBalance: 5_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.hunterChat,
        level: 40,
        messageCount: 20,
        moneyBalance: 5_000_000n,
      },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  // Buat usia akun tuyulAge baru 2 jam (< 24 jam)
  const ageProfile = Array.from(profiles.values()).find((p) => p.userJid === JID.tuyulAge);
  assert.ok(ageProfile);
  ageProfile.createdAt = new Date(t0 - 2 * 60 * 60 * 1000);

  await assert.rejects(
    () => service.postBounty(GROUP_JID, JID.poster75, JID.tuyulLvl, 1_000_000n, t0),
    /Target belum memenuhi syarat transaksi antarpemain/,
  );
  await assert.rejects(
    () => service.postBounty(GROUP_JID, JID.poster75, JID.tuyulChat, 1_000_000n, t0),
    /Target wajib aktif berinteraksi di grup minimal 50 pesan/,
  );
  await assert.rejects(
    () => service.postBounty(GROUP_JID, JID.poster75, JID.tuyulAge, 1_000_000n, t0),
    /Target belum memenuhi syarat transaksi antarpemain/,
  );

  // Pasang 3jt + 2jt = 5jt sah, tambah 200rb ditolak oleh batas 5jt per target
  await service.postBounty(GROUP_JID, JID.poster75, JID.targetOk, 3_000_000n, t0);
  await service.postBounty(GROUP_JID, JID.poster75, JID.targetOk, 2_000_000n, t0 + 500);
  await assert.rejects(
    () => service.postBounty(GROUP_JID, JID.poster75, JID.targetOk, 200_000n, t0 + 1_000),
    /Total bounty aktif pada 1 target maksimal/,
  );

  // Pemburu dengan chat < 50 ditolak
  await assert.rejects(
    () => service.huntBounty(GROUP_JID, JID.hunterChat, JID.targetOk, t0 + 1_500),
    /Pemburu wajib aktif berinteraksi di grup minimal 50 pesan/,
  );
});

void test("Anti-Alt Bounty: kuota pasang mingguan (rolling 7 hari) dan reset otomatis pasca 7 hari", async () => {
  const t0 = Date.parse("2026-12-01T10:00:00+07:00");
  const { service } = createHarness(
    [
      {
        groupJid: GROUP_JID,
        userJid: JID.poster15,
        level: 15,
        messageCount: 60,
        moneyBalance: 10_000_000n,
      },
      { groupJid: GROUP_JID, userJid: JID.targetA, level: 20, messageCount: 60 },
      { groupJid: GROUP_JID, userJid: JID.targetB, level: 20, messageCount: 60 },
    ],
    { fixedInt: (min) => min },
  );

  // Lv.15 cap pasang mingguan = Rp 1.000.000
  await service.postBounty(GROUP_JID, JID.poster15, JID.targetA, 800_000n, t0);
  await assert.rejects(
    () => service.postBounty(GROUP_JID, JID.poster15, JID.targetB, 300_000n, t0 + 1_000),
    /Batas pasang sayembara mingguanmu/,
  );

  // Setelah rolling 7 hari + 1ms berlalu, kuota pasang reset dan kembali terbuka
  const res = await service.postBounty(
    GROUP_JID,
    JID.poster15,
    JID.targetB,
    1_000_000n,
    t0 + WEEK_MS + 1,
  );
  assert.equal(res.addedAmount, 1_000_000n);
});

void test("Anti-Alt Bounty: kuota terima mingguan menyatu dengan .transfer (pra-tarung) & pajak 20% masuk kas", async () => {
  const t0 = Date.parse("2026-12-01T10:00:00+07:00");
  const todayKey = toWibDateKey(new Date(t0));

  // Simulasikan pemburu Lv.30 (cap terima mingguan Rp 3 Jt) baru saja menerima .transfer Rp 2 Jt
  const transferEval = evaluateMoneyTransferPolicy({
    senderTransferOut: { dateKey: todayKey, amount: "0" },
    targetTransferIn: { dateKey: todayKey, amount: "0" },
    targetKey: JID.hunter30,
    amount: 2_000_000n,
    senderLevel: 30,
    targetLevel: 30,
    todayKey,
    nowMs: t0,
  });

  const hunterState = createDefaultRpgState();
  hunterState.tools.sword = { level: 8, durability: 100 };
  hunterState.skills.agi = 25;
  hunterState.dailyTransferIn = transferEval.nextTransferIn;

  const { service, profiles, getTreasury } = createHarness(
    [
      {
        groupJid: GROUP_JID,
        userJid: JID.poster75,
        level: 75,
        messageCount: 80,
        moneyBalance: 20_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.targetA,
        level: 15,
        messageCount: 60,
        moneyBalance: 5_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.targetB,
        level: 15,
        messageCount: 60,
        moneyBalance: 5_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.hunter30,
        level: 30,
        messageCount: 80,
        moneyBalance: 5_000_000n,
        rpgState: serializeRpgState(hunterState) as never,
      },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  // Target A: 2jt -> net 1.6jt (pajak 20%); 2jt + 1.6jt = 3.6jt > 3jt -> ditolak SEBELUM bertarung
  await service.postBounty(GROUP_JID, JID.poster75, JID.targetA, 2_000_000n, t0 + 1_000);
  await assert.rejects(
    () => service.huntBounty(GROUP_JID, JID.hunter30, JID.targetA, t0 + 2_000),
    /Batas terima dana antarpemain & buronan mingguanmu/,
  );
  // Papan bounty dan kondisi pemburu tetap utuh karena ditolak sebelum bertarung
  assert.equal(service.listBounties(GROUP_JID, t0 + 2_500).length, 1);

  // Target B: 1.2jt -> net 960rb + 240rb pajak (20%); total terima mingguan 2jt + 960rb = 2.96jt <= 3jt -> menang
  await service.postBounty(GROUP_JID, JID.poster75, JID.targetB, 1_200_000n, t0 + 3_000);
  const win = await service.huntBounty(GROUP_JID, JID.hunter30, JID.targetB, t0 + 4_000);
  assert.equal(win.won, true);
  assert.equal(win.taxPaid, 240_000n);
  assert.equal(win.netReward, 960_000n);
  assert.equal(getTreasury(), DEFAULT_GROUP_TREASURY + 240_000n);

  // Kuota .transfer ikut terpotong (2jt gross -> 1.9jt net + 960rb bounty = 2.86jt net; sisa 140rb): transfer Rp 200rb (190rb net) ditolak
  const hunterAfter = Array.from(profiles.values()).find((p) => p.userJid === JID.hunter30);
  assert.ok(hunterAfter);
  const parsedAfter = parseRpgState(hunterAfter.rpgState);
  assert.throws(
    () =>
      evaluateMoneyTransferPolicy({
        senderTransferOut: { dateKey: todayKey, amount: "0" },
        targetTransferIn: parsedAfter.dailyTransferIn,
        targetKey: JID.hunter30,
        amount: 200_000n,
        senderLevel: 30,
        targetLevel: 30,
        todayKey,
        nowMs: t0 + 5_000,
      }),
    /Batas terima transfer mingguan penerima/,
  );

  // Setelah 7 hari + 1ms, kuota gabungan reset dan .transfer terbuka kembali (1.5jt gross -> 1.425jt net tercatat)
  const afterWeekMs = t0 + WEEK_MS + 1;
  const resetEval = evaluateMoneyTransferPolicy({
    senderTransferOut: { dateKey: toWibDateKey(new Date(afterWeekMs)), amount: "0" },
    targetTransferIn: parsedAfter.dailyTransferIn,
    targetKey: JID.hunter30,
    amount: 1_500_000n,
    senderLevel: 30,
    targetLevel: 30,
    todayKey: toWibDateKey(new Date(afterWeekMs)),
    nowMs: afterWeekMs,
  });
  assert.equal(resetEval.nextTransferIn.amount, "1425000");
});

void test("Anti-Alt Bounty: target tertangkap dikunci 7 hari walau pakai BPJS dan terbuka pasca 7 hari", async () => {
  const t0 = Date.parse("2026-12-01T10:00:00+07:00");
  const targetState = createDefaultRpgState();
  targetState.insurances.bpjs = t0 + WEEK_MS;

  const hunterState = createDefaultRpgState();
  hunterState.tools.sword = { level: 8, durability: 100 };
  hunterState.skills.agi = 25;

  const { service, profiles } = createHarness(
    [
      {
        groupJid: GROUP_JID,
        userJid: JID.poster75,
        level: 75,
        messageCount: 80,
        moneyBalance: 20_000_000n,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.targetBpjs,
        level: 15,
        messageCount: 60,
        moneyBalance: 5_000_000n,
        rpgState: serializeRpgState(targetState) as never,
      },
      {
        groupJid: GROUP_JID,
        userJid: JID.hunter75,
        level: 75,
        messageCount: 80,
        moneyBalance: 5_000_000n,
        rpgState: serializeRpgState(hunterState) as never,
      },
    ],
    { fixedInt: (min) => min, fixedChance: false },
  );

  await service.postBounty(GROUP_JID, JID.poster75, JID.targetBpjs, 1_000_000n, t0);
  const hunt = await service.huntBounty(GROUP_JID, JID.hunter75, JID.targetBpjs, t0 + 1_000);
  assert.equal(hunt.won, true);
  assert.equal(hunt.targetSentToUgd, false);

  const savedTarget = Array.from(profiles.values()).find((p) => p.userJid === JID.targetBpjs);
  assert.ok(savedTarget);
  assert.equal(parseRpgState(savedTarget.rpgState).bountyActivity.targetClaimedAt, t0 + 1_000);

  // Hari ke-6 masih terkunci 7 hari per target
  await assert.rejects(
    () =>
      service.postBounty(
        GROUP_JID,
        JID.poster75,
        JID.targetBpjs,
        500_000n,
        t0 + 6 * 24 * 60 * 60 * 1000,
      ),
    /perlindungan mingguan/,
  );

  // Pasca 7 hari penuh dari tertangkap, target bisa dipasangi sayembara lagi
  const unlocked = await service.postBounty(
    GROUP_JID,
    JID.poster75,
    JID.targetBpjs,
    500_000n,
    t0 + 1_000 + WEEK_MS,
  );
  assert.equal(unlocked.addedAmount, 500_000n);
});
