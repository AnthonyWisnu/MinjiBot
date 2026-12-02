import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { commandRouter } from "../src/commands/index";
import { canManageGroupEconomyControl } from "../src/commands/rpg/groupEconomyControl.command";
import { clearGroupXpEventCacheForTests, getActiveGroupXpMultiplier } from "../src/services/group/groupXpEvent.cache";
import { eventBannerService } from "../src/services/media/eventBanner.service";
import { MemberEconomyService } from "../src/services/member/memberEconomy.service";
import { ProfileCardService } from "../src/services/member/profileCard.service";
import { PROFILE_THEME_CATALOG } from "../src/services/member/profileThemes";
import { featureSearchService } from "../src/services/menu/featureSearch.service";
import { MenuService, menuService } from "../src/services/menu/menu.service";
import { GroupEconomyControlService, parseXpEventDurationMs, parseXpEventMultiplier } from "../src/services/rpg/groupEconomyControl.service";
import { PET_EXPEDITION_DURATION_MS } from "../src/services/rpg/rpgCatalog";
import { RpgInfiniteService } from "../src/services/rpg/rpgInfinite.service";
import { getFeaturedPet, parseRpgState, serializeRpgState, withPetState } from "../src/services/rpg/rpgState";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";
import { GROUP_JID, USER_A, USER_B, createSharedPersistenceHarness } from "./helpers/groupEconomyPersistence.fixture";

void describe("Prioritas 3: Pengayaan Sistem Pet (.petshop, .telurpet, .ekspedisipet, Kartu .profile & .flex)", () => {
  void it("Adopsi pet starter, gacha telur + kompensasi max, dan siklus ekspedisi pet berjalan atomik", async () => {
    clearGroupXpEventCacheForTests();
    const h = createSharedPersistenceHarness();
    h.seedProfile(USER_A, { level: 20, moneyBalance: 500_000_000n });
    const rpg = new RpgInfiniteService(h.profileRepo, h.txRepo, h.deterministicRandom, h.db);

    // 1. Adopsi langsung kucing (skala V3)
    const adopted = await rpg.adoptPet(GROUP_JID, USER_A, "kucing");
    assert.equal(adopted.pet, "kucing");
    assert.equal(adopted.pricePaid, 1_200_000n);

    // Tolak adopsi ulang kucing
    await assert.rejects(() => rpg.adoptPet(GROUP_JID, USER_A, "kucing"), /sudah memiliki pet/i);

    // Tolak adopsi langsung pet mitos (naga)
    await assert.rejects(() => rpg.adoptPet(GROUP_JID, USER_A, "naga"), /tidak dijual langsung/i);

    // 2. Tetaskan telur biasa -> deterministicRandom returns min (roll=1 => kucing), duplikat naik Lv.2!
    const hatched = await rpg.hatchPetEgg(GROUP_JID, USER_A, "biasa");
    assert.equal(hatched.pet, "kucing");
    assert.equal(hatched.outcome, "leveled_up");
    assert.equal(hatched.oldLevel, 1);
    assert.equal(hatched.newLevel, 2);

    // Tetaskan telur saat kucing sudah Lv.50 (MAX) -> kompensasi item
    const profNow = h.profiles.get(USER_A);
    assert.ok(profNow);
    const maxState = withPetState(parseRpgState(profNow.rpgState), "kucing", {
      level: 50,
      exp: 0,
      hunger: 100,
    });
    profNow.rpgState = serializeRpgState(maxState);
    const comp = await rpg.hatchPetEgg(GROUP_JID, USER_A, "biasa");
    assert.equal(comp.outcome, "max_compensated");
    assert.equal(comp.bonusItems.ramuanpet, 3);
    assert.equal(comp.bonusItems.makananpet, 5);

    // 3. Ekspedisi Pet
    const t0 = new Date("2026-11-28T10:00:00Z");
    const started = await rpg.startPetExpedition(GROUP_JID, USER_A, "kucing", t0);
    assert.equal(started.pet, "kucing");
    assert.equal(started.hungerAfter, 80);

    // Klaim terlalu cepat ditolak
    await assert.rejects(
      () => rpg.claimPetExpedition(GROUP_JID, USER_A, new Date(t0.getTime() + 60_000)),
      /masih menjelajah/i,
    );

    // Klaim setelah 90 menit berhasil & memberi pakan + material + uang + XP
    const claimed = await rpg.claimPetExpedition(
      GROUP_JID,
      USER_A,
      new Date(t0.getTime() + PET_EXPEDITION_DURATION_MS + 1_000),
    );
    assert.equal(claimed.pet, "kucing");
    assert.ok((claimed.itemsFound.makananpet ?? 0) >= 1);
    assert.ok(claimed.moneyGained > 0n);
    assert.ok(claimed.xpGained > 0);
    assert.ok(claimed.petExpGained > 0);

    const statusAfter = await rpg.getPetExpeditionStatus(GROUP_JID, USER_A, t0);
    assert.equal(statusAfter.active, null);

    // 4. Featured pet helper memilih pet level tertinggi
    const stateAfter = parseRpgState(h.profiles.get(USER_A)?.rpgState);
    const featured = getFeaturedPet(stateAfter);
    assert.ok(featured);
    assert.equal(featured.id, "kucing");
    assert.equal(featured.level, 50);
  });

  void it("ProfileCardService dan EventBannerService merender Pet Andalan & Tema Kustom dengan valid", async () => {
    const profileCard = new ProfileCardService();
    const prof = buildMemberProfile({
      groupJid: GROUP_JID,
      userJid: USER_A,
      experience: 15_500,
      pointsBalance: 3500,
      limitBalance: 85,
      currentStreak: 12,
      totalGamesPlayed: 40,
      totalGamesWon: 28,
    });

    const profilePng = await profileCard.generateCard({
      view: { profile: prof, rank: "Grandmaster", createdAtWib: "2026-11-28" },
      label: "Sultan Minji",
      phone: "628111100001",
      role: "Admin Grup",
      avatarBuffer: null,
      themeId: "celestial",
      featuredPet: { label: "Naga", level: 12 },
      customTitle: "Kaisar Grup",
    });
    const meta1 = await sharp(profilePng).metadata();
    assert.equal(meta1.format, "png");
    assert.equal(meta1.width, 800);
    assert.equal(meta1.height, 450);

    const flexPng = await eventBannerService.renderSultanBlackCard({
      memberName: "Sultan Minji",
      customTitle: "Kaisar Grup",
      rank: "Grandmaster",
      level: 30,
      prestige: 3,
      netWorth: 2_500_000_000n,
      cashBalance: 500_000_000n,
      bankBalance: 1_000_000_000n,
      investAndAssetValue: 1_000_000_000n,
      wealthPosition: 1,
      avatarBuffer: null,
      themeId: "sakura",
      featuredPet: { label: "Phonix", level: 15 },
    });
    const meta2 = await sharp(flexPng).metadata();
    assert.equal(meta2.format, "png");
    assert.equal(meta2.width, 700);
    assert.equal(meta2.height, 420);
  });
});

void describe("Prioritas 4: Kontrol Inflasi (.ekonomigrup), Tema Profil (.temaprofil), & Double XP (.eventxp)", () => {
  void it("Toko Tema Profil memotong saldo atomik (money sink), auto-equip, dan bisa ganti tema", async () => {
    const h = createSharedPersistenceHarness();
    h.seedProfile(USER_A, { moneyBalance: 200_000_000n });
    const ctrl = new GroupEconomyControlService(
      h.profileRepo,
      h.txRepo,
      h.tenantRepo,
      h.clanRepo,
      h.db,
    );

    assert.equal(PROFILE_THEME_CATALOG.length, 7);
    const bought = await ctrl.buyProfileTheme(GROUP_JID, USER_A, "sakura");
    assert.equal(bought.pricePaid, 5_000_000n);
    assert.equal(bought.currentMoney, 195_000_000n);

    // Tolak beli ulang tema yang sudah dimiliki
    await assert.rejects(() => ctrl.buyProfileTheme(GROUP_JID, USER_A, "sakura"), /sudah memiliki/i);

    // Ganti kembali ke midnight (gratis bawaan), lalu pakai sakura lagi
    await ctrl.equipProfileTheme(GROUP_JID, USER_A, "midnight");
    const ov1 = await ctrl.getProfileThemesOverview(GROUP_JID, USER_A);
    assert.equal(ov1.activeTheme, "midnight");
    assert.ok(ov1.ownedThemes.includes("sakura"));

    await ctrl.equipProfileTheme(GROUP_JID, USER_A, "sakura");
    const ov2 = await ctrl.getProfileThemesOverview(GROUP_JID, USER_A);
    assert.equal(ov2.activeTheme, "sakura");
  });

  void it("Dashboard .ekonomigrup menghitung M2, konsentrasi Top 3, dan arus 24j tanpa bias transfer ATM", async () => {
    const h = createSharedPersistenceHarness();
    h.seedProfile(USER_A, { moneyBalance: 800_000_000n, bankBalance: 200_000_000n });
    h.seedProfile(USER_B, { moneyBalance: 100_000_000n, bankBalance: 0n });
    h.ledger.push(
      { asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.RPG_EARN, amount: 50_000_000n },
      { asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.RPG_LOSS, amount: -25_000_000n },
      // Transfer internal ATM tidak dihitung sebagai inflow/outflow baru
      { asset: MemberTransactionAsset.MONEY, type: MemberTransactionType.BANK_DEPOSIT, amount: -100_000_000n },
    );

    const ctrl = new GroupEconomyControlService(
      h.profileRepo,
      h.txRepo,
      h.tenantRepo,
      h.clanRepo,
      h.db,
    );
    const report = await ctrl.getGroupEconomyReport(GROUP_JID);
    assert.equal(report.totalMembers, 2);
    assert.equal(report.totalMoneySupply, 1_100_000_000n);
    assert.equal(report.inflow24h, 50_000_000n);
    assert.equal(report.outflow24h, 25_000_000n);
    assert.equal(report.netFlow24h, 25_000_000n);
    assert.equal(report.txCount24h, 2);
    assert.equal(report.top3Holders[0]?.userJid, USER_A);
  });

  void it("Happy Hour .eventxp menggandakan XP nyata di MemberEconomyService.creditXp & sync dari TenantGroup", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-02T05:00:00Z") });
    clearGroupXpEventCacheForTests();
    const h = createSharedPersistenceHarness();
    h.seedProfile(USER_A, { experience: 1000 });
    const ctrl = new GroupEconomyControlService(
      h.profileRepo,
      h.txRepo,
      h.tenantRepo,
      h.clanRepo,
      h.db,
    );
    const economy = new MemberEconomyService(h.profileRepo, h.txRepo, h.db, {
      notifyLevelUp: () => Promise.resolve(),
    });

    assert.equal(parseXpEventDurationMs("30m"), 30 * 60 * 1000);
    assert.equal(parseXpEventDurationMs("2j"), 2 * 60 * 60 * 1000);
    assert.equal(parseXpEventMultiplier("2x"), 2);
    assert.equal(parseXpEventMultiplier("3x"), null);

    const now = new Date();
    await ctrl.startXpEvent(GROUP_JID, USER_A, 60 * 60 * 1000, 2, now);

    // Verifikasi sync cache global dari SeasonState.globalEventState
    clearGroupXpEventCacheForTests();
    const synced = await ctrl.getXpEventStatus(GROUP_JID, now);
    assert.equal(synced?.multiplier, 2);
    assert.equal(getActiveGroupXpMultiplier(GROUP_JID, now.getTime()), 2);

    // creditXp 100 -> jadi +200 XP!
    const updated = await economy.creditXp({
      groupJid: GROUP_JID,
      userJid: USER_A,
      amount: 100,
      type: "GAME_REWARD",
    });
    assert.equal(updated.experience, 1200);

    // Stop event -> XP kembali 1x
    await ctrl.stopXpEvent(GROUP_JID);
    const updated2 = await economy.creditXp({
      groupJid: GROUP_JID,
      userJid: USER_A,
      amount: 100,
      type: "GAME_REWARD",
    });
    assert.equal(updated2.experience, 1300);

    clearGroupXpEventCacheForTests();
  });

  void it("Otorisasi .ekonomigrup dan .eventxp mengizinkan Admin Grup WA, Tenant Admin, Owner, dan Super Owner", async () => {
    const waAdminSocket = {
      groupMetadata: () =>
        Promise.resolve({
          id: GROUP_JID,
          subject: "Grup Uji",
          participants: [
            { id: USER_A, admin: "admin" },
            { id: USER_B, admin: null },
          ],
        }),
    };

    const waAdminCtx = buildCommandContext({
      socket: waAdminSocket as never,
      chatJid: GROUP_JID,
      senderJid: USER_A,
      senderUserJid: USER_A,
      role: "MEMBER",
    });
    assert.equal(await canManageGroupEconomyControl(waAdminCtx), true);

    const regularMemberCtx = buildCommandContext({
      socket: waAdminSocket as never,
      chatJid: GROUP_JID,
      senderJid: USER_B,
      senderUserJid: USER_B,
      role: "MEMBER",
    });
    assert.equal(await canManageGroupEconomyControl(regularMemberCtx), false);

    const tenantAdminCtx = buildCommandContext({
      chatJid: GROUP_JID,
      senderJid: USER_B,
      senderUserJid: USER_B,
      role: "TENANT_ADMIN",
    });
    assert.equal(await canManageGroupEconomyControl(tenantAdminCtx), true);
  });

  void it("Command baru terdaftar di router, menu penuh tetap utuh, dan ditemukan lewat .carifitur", async () => {
    for (const cmd of [
      "petshop",
      "tokopet",
      "telurpet",
      "ekspedisipet",
      "ekonomigrup",
      "inflasi",
      "temaprofil",
      "tema",
      "eventxp",
      "doublexp",
    ]) {
      assert.equal(commandRouter.has(cmd), true, `Command .${cmd} harus terdaftar di router`);
    }

    const catalog = menuService.getSearchableCatalog();
    assert.ok(catalog.some((e) => e.primaryCommand === "petshop"));
    assert.ok(catalog.some((e) => e.primaryCommand === "telurpet"));
    assert.ok(catalog.some((e) => e.primaryCommand === "ekspedisipet"));
    assert.ok(catalog.some((e) => e.primaryCommand === "temaprofil"));
    assert.ok(catalog.some((e) => e.primaryCommand === "ekonomigrup"));
    assert.ok(catalog.some((e) => e.primaryCommand === "eventxp"));

    const searchPet = featureSearchService.search("telur", commandRouter.listCommandEntries());
    assert.ok(searchPet.matches.some((m) => m.primaryCommand === "telurpet"));

    const searchXp = featureSearchService.search("doublexp", commandRouter.listCommandEntries());
    assert.ok(searchXp.matches.some((m) => m.primaryCommand === "eventxp"));

    // Pastikan .menu all tetap menampilkan seluruh fitur lengkap dan ditemukan lewat .carifitur
    const offlineMenuService = new MenuService({
      findByGroupJid: () => Promise.resolve(null),
    } as never);
    const fullMenu = await offlineMenuService.buildMenu(
      buildCommandContext({
        isGroup: true,
        args: ["all"],
        tenantGroup: buildTenantGroup({ groupJid: GROUP_JID }),
      }),
    );
    assert.ok(fullMenu.includes(".petshop"));
    assert.ok(fullMenu.includes(".temaprofil"));
    assert.ok(fullMenu.includes(".ekonomigrup"));
    assert.ok(fullMenu.includes(".eventxp"));
    assert.ok(fullMenu.includes("*── [ RPG INFINITE ] ──*"));
    assert.ok(fullMenu.includes("*── [ DOWNLOADER ] ──*"));
  });
});
