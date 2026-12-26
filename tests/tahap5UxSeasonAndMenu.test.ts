import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { commandRouter } from "../src/commands";
import { formatProfileView, formatWalletView } from "../src/commands/member/profile.formatter";
import {
  formatSeasonHistoryList,
  formatSeasonOverview,
  formatSeasonResetConfirmPrompt,
  formatTopGlobal,
  parseTopGlobalArgs,
} from "../src/commands/member/season.formatter";
import { ProfileCardService } from "../src/services/member/profileCard.service";
import { featureSearchService } from "../src/services/menu/featureSearch.service";
import { MenuService } from "../src/services/menu/menu.service";
import { assertAccountMinAge, assertEligibleForP2pEconomy } from "../src/services/rpg/economy/p2pSecurity.guard";
import { serializeRpgState, createDefaultRpgState } from "../src/services/rpg/rpgState";
import { AppUserError, formatUserSafeError } from "../src/utils/userSafeError";
import { buildCommandContext, buildMemberProfile, buildTenantGroup } from "./helpers/factories";

const NOW = new Date("2026-12-01T12:00:00Z");

void test("Tahap 5.1: Command Season terdaftar dan formatter .season/.topglobal/.seasonhistory berfungsi bersih", () => {
  for (const cmd of ["season", "musim", "topglobal", "seasonhistory", "setglobalgroup"]) {
    assert.equal(commandRouter.has(cmd), true, `Command .${cmd} wajib terdaftar`);
  }
  assert.equal(commandRouter.has("belixp"), false, "Dead command .belixp wajib dihapus");

  const parsed = parseTopGlobalArgs(["s2", "level"]);
  assert.deepEqual(parsed, { category: "LEVEL", seasonNumber: 2 });
  assert.equal(parseTopGlobalArgs(["ngawur"]), null);

  const overviewText = formatSeasonOverview(
    {
      id: "global",
      currentSeasonNumber: 1,
      seasonName: "Season 1",
      startedAt: NOW,
      endsAt: new Date(NOW.getTime() + 10 * 86_400_000),
      durationDays: 30,
      autoResetEnabled: true,
      lastResetAt: null,
      lastResetBy: null,
      globalEventState: null,
      updatedAt: NOW,
      remainingMs: 10 * 86_400_000,
    },
    { name: "Grup Uji", excludedFromGlobal: false },
  );
  assert.match(overviewText, /INFO SEASON/);
  assert.match(overviewText, /Aktif di Top Global/);

  const topOut = formatTopGlobal(
    [
      {
        seasonNumber: 1,
        scope: "GLOBAL",
        scopeKey: "GLOBAL",
        groupJid: "100@g.us",
        groupName: "Grup Uji",
        category: "NET_WORTH",
        rank: 1,
        subjectId: "628111222333@s.whatsapp.net",
        displayLabel: "*Budi* (...2333)",
        score: 25_000_000n,
      },
    ],
    "NET_WORTH",
    1,
    "100@g.us",
  );
  assert.deepEqual(topOut.mentions, ["628111222333@s.whatsapp.net"]);
  assert.match(topOut.text, /Rp 25 Jt/);

  const crossGroupTopOut = formatTopGlobal(
    [
      {
        seasonNumber: 1,
        scope: "GLOBAL",
        scopeKey: "GLOBAL",
        groupJid: "100@g.us",
        groupName: "Grup Uji",
        category: "NET_WORTH",
        rank: 1,
        subjectId: "628111222333@s.whatsapp.net",
        displayLabel: "*Budi* (...2333)",
        score: 25_000_000n,
      },
    ],
    "NET_WORTH",
    1,
    "200@g.us",
  );
  assert.deepEqual(crossGroupTopOut.mentions, []);
  assert.match(crossGroupTopOut.text, /\*Budi\* \(\.\.\.2333\) \[Grup Uji\]/);
  assert.equal(crossGroupTopOut.text.includes("628111222333"), false);

  assert.match(formatSeasonHistoryList([]), /Belum ada arsip/);
  assert.match(formatSeasonResetConfirmPrompt(1), /\.season reset confirm/);
});

void test("Tahap 5.3: userSafeError saring JID/NaN/bigint, .whoami khusus Admin, & p2pSecurity tampil progres aktual", async () => {
  assert.equal(formatUserSafeError(new Error("JID user tidak tersedia"), "Fallback"), "Fallback");
  assert.equal(formatUserSafeError(new Error("Result is NaN"), "Fallback"), "Fallback");
  assert.equal(formatUserSafeError(new Error("Cannot mix BigInt and number"), "Fallback"), "Fallback");
  assert.equal(formatUserSafeError(new AppUserError("Error penanganannya gagal"), "Fallback"), "Error penanganannya gagal");

  const memberReplies: string[] = [];
  await commandRouter.handle(
    buildCommandContext({
      isGroup: true,
      role: "MEMBER",
      commandName: "whoami",
      tenantGroup: buildTenantGroup(),
      reply: async (text) => {
        memberReplies.push(text);
      },
    }),
  );
  assert.match(memberReplies[0] ?? "", /hanya untuk Admin atau Pemilik Grup/i);

  const adminReplies: string[] = [];
  await commandRouter.handle(
    buildCommandContext({
      isGroup: true,
      role: "TENANT_ADMIN",
      commandName: "whoami",
      tenantGroup: buildTenantGroup(),
      reply: async (text) => {
        adminReplies.push(text);
      },
    }),
  );
  assert.match(adminReplies[0] ?? "", /INFO AKUN/);

  const youngProfile = buildMemberProfile({
    level: 11,
    createdAt: new Date(NOW.getTime() - 18 * 3_600_000),
    rpgState: serializeRpgState(createDefaultRpgState()) as never,
  });
  assert.throws(
    () => assertEligibleForP2pEconomy(youngProfile, NOW.getTime()),
    /Lv\.11\/15.*6 jam/,
  );
  assert.throws(
    () => assertAccountMinAge(youngProfile, NOW.getTime()),
    /6 jam/,
  );
});

void test("Tahap 5.4 & 5.5: .menu ringkas < 2000 char V3, .carifitur V3, spouseJid di .dompet, dan ProfileCardService V3", async () => {
  const menu = new MenuService({ findByGroupJid: async () => null } as never);
  const compact = await menu.buildMenu(
    buildCommandContext({
      isGroup: true,
      role: "MEMBER",
      commandName: "menu",
      args: [],
      tenantGroup: buildTenantGroup(),
    }),
  );
  assert.ok(compact.length < 2000);
  assert.match(compact, /MINJIBOT/);

  const searchRes = featureSearchService.search("season", commandRouter.listCommandEntries());
  assert.ok(searchRes.matches.some((m) => m.primaryCommand === "season"));
  const bossSearch = featureSearchService.search("sovereign", commandRouter.listCommandEntries());
  assert.ok(bossSearch.matches.some((m) => m.primaryCommand === "fightsovereign"));

  const state = createDefaultRpgState();
  state.spouseJid = "628777888999@s.whatsapp.net";
  state.legacyStars = 2;
  state.seasonBadges = [
    {
      seasonNumber: 1,
      seasonName: "Season 1",
      scope: "GLOBAL",
      category: "LEVEL",
      rank: 1,
      label: "Juara #1 Level S1",
      awardedAt: NOW.toISOString(),
    },
  ];
  const prof = buildMemberProfile({
    level: 250,
    experience: 350_000,
    moneyBalance: 25_000_000n,
    bankBalance: 50_000_000n,
    rpgState: serializeRpgState(state) as never,
  });

  const view = { profile: prof, rank: "Epic", createdAtWib: "2026-12-01" };
  const walletText = formatWalletView(view, "@628111", false);
  assert.match(walletText, /@628777888999/);
  const profText = formatProfileView(view, "@628111", "Member Grup", false, 3);
  assert.match(profText, /Rank #3/);
  assert.match(profText, /2 Bintang \(\+2% XP\) · 1 Lencana/);

  const png = await new ProfileCardService().generateCard({
    view,
    label: "Tester V3",
    phone: "628123456789",
    role: "Member Grup",
    groupRank: 3,
  });
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 800);
  assert.equal(meta.height, 450);
  assert.equal(meta.format, "png");
});
