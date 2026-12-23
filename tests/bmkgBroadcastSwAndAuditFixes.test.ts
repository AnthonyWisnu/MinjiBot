import assert from "node:assert/strict";
import test from "node:test";
import { type Prisma, TenantStatus } from "@prisma/client";

import { buildParsedContext } from "../src/bot/parser/messageContent.helper";
import { commandRouter } from "../src/commands";
import { handleWaifuku } from "../src/commands/fun/npcRomance/harem.command";
import { RateLimitGuard } from "../src/guards/rateLimitGuard";
import { TenantGuard } from "../src/guards/tenantGuard";
import { classifyCommandUx } from "../src/services/group/baileysNativeParsers.helper";
import {
  ALL_BMKG_PROVINCES,
  BMKG_MAX_SEEN_WEATHER_GUIDS,
  matchesAnyBmkgProvince,
  parseProvinceCommandInput,
} from "../src/services/info/bmkg/bmkg.constants";
import { BmkgBroadcastService } from "../src/services/info/bmkg/bmkgBroadcast.service";
import { parseBmkgCapXml } from "../src/services/info/bmkg/bmkgCap.helper";
import {
  evaluateGempaUpdate,
  mergeSeenBmkgEntries,
} from "../src/services/info/bmkg/bmkgGempaDedup.helper";
import {
  buildGoogleMapsUrl,
  formatBmkgGempaBroadcast,
  formatBmkgWeatherBroadcast,
  parseBmkgOidTimestampAndSuffix,
} from "../src/services/info/bmkg/bmkgFeed.helper";
import { lookupIpInfoApi } from "../src/services/info/geek/pokemonAndExtras.helper";
import { translateTextExternal } from "../src/services/info/public/langAndDev.helper";
import { fetchBmkgGempaList } from "../src/services/info/public/weatherAndGeo.helper";
import { resolveSurahNumber } from "../src/services/islami/islami.service";
import { GroupStatusService } from "../src/services/media/groupStatus.service";
import { featureSearchService } from "../src/services/menu/featureSearch.service";
import { socialDramaService } from "../src/services/fun/socialDrama.service";
import {
  parseBroadcastCommandInput,
  SuperOwnerBroadcastService,
} from "../src/services/tenant/superOwnerBroadcast.service";
import { convertUnitLogic } from "../src/services/tools/daily/dailyUtilityLocal.helper";
import { fetchNewsFeed } from "../src/services/tools/daily/dailyUtilityNetwork.helper";
import { BoundedTtlCache } from "../src/utils/ttlCache";
import {
  buildCommandContext,
  buildTenantFeatureSetting,
  buildTenantGroup,
  buildTenantGroupSetting,
} from "./helpers/factories";

void test("BMKG upgrades: regional presets, 38 provinces, boundary match, CAP map/expiry, Maps URL & gempa lists", async () => {
  assert.equal(ALL_BMKG_PROVINCES.length, 38);

  const combined = parseProvinceCommandInput("jawa, bali, sumatra, ntb, ntt");
  assert.equal(combined.ok, true);
  if (combined.ok) {
    assert.ok(Array.isArray(combined.value));
    assert.equal(combined.value.length, 19);
    assert.equal(combined.value.includes("Jawa Timur"), true);
    assert.equal(combined.value.includes("Bali"), true);
    assert.equal(combined.value.includes("Kepulauan Riau"), true);
    assert.equal(combined.value.includes("Nusa Tenggara Barat"), true);
    assert.equal(combined.value.includes("Nusa Tenggara Timur"), true);
  }

  const allParsed = parseProvinceCommandInput("semua");
  assert.equal(allParsed.ok, true);
  if (allParsed.ok && Array.isArray(allParsed.value)) {
    assert.equal(allParsed.value.length, 38);
  }

  // Word-boundary and sibling safety
  assert.equal(matchesAnyBmkgProvince("Kepulauan Riau", ["Riau"]), false);
  assert.equal(matchesAnyBmkgProvince("Kep. Riau", ["Kepulauan Riau"]), true);
  assert.equal(matchesAnyBmkgProvince("Maluku Utara", ["Maluku"]), false);
  assert.equal(matchesAnyBmkgProvince("Papua Barat", ["Papua"]), false);
  assert.equal(matchesAnyBmkgProvince("Sumatra Utara", ["Sumatera Utara"]), true);

  // CAP XML parser
  const capXml = `<alert><info>
    <severity>Severe</severity>
    <expires>2026-12-22T15:00:00+07:00</expires>
    <web>https://nowcasting.bmkg.go.id/infografis/CBT/2026/12/22/infografis.jpg</web>
  </info></alert>`;
  const activeCap = parseBmkgCapXml(capXml, Date.parse("2026-12-22T06:00:00Z"));
  assert.equal(activeCap.severity, "Tinggi (Waspada)");
  assert.equal(activeCap.isExpired, false);
  assert.ok(activeCap.expiresTextWib?.includes("WIB"));
  assert.equal(
    activeCap.infographicUrl,
    "https://nowcasting.bmkg.go.id/infografis/CBT/2026/12/22/infografis.jpg",
  );

  const expiredCap = parseBmkgCapXml(capXml, Date.parse("2026-12-22T10:00:00Z"));
  assert.equal(expiredCap.isExpired, true);

  // Google Maps & urgent earthquake highlight
  assert.equal(buildGoogleMapsUrl("-2.75,122.17"), "https://maps.google.com/?q=-2.75,122.17");
  assert.equal(buildGoogleMapsUrl("7.50 LS, 112.50 BT"), "https://maps.google.com/?q=-7.5,112.5");

  const urgentText = formatBmkgGempaBroadcast({
    tanggal: "22 Des 2026",
    jam: "10:00:00 WIB",
    magnitude: "6.4",
    kedalaman: "10 km",
    koordinat: "-8.20,115.10",
    wilayah: "Selatan Bali",
    potensi: "Berpotensi tsunami untuk diteruskan pada masyarakat",
    dirasakan: "V Denpasar",
    shakemapBuffer: null,
  });
  assert.match(urgentText, /DARURAT GEMPA KUAT & POTENSI TSUNAMI/);
  assert.match(urgentText, /https:\/\/maps\.google\.com\/\?q=-8\.2,115\.1/);

  const weatherText = formatBmkgWeatherBroadcast(
    {
      guid: "link:cbt_alert.xml",
      rawGuid: "",
      contentHash: "hash:123",
      title: "Hujan Lebat di Banten",
      province: "Banten",
      description: "Waspada hujan petir di Serang.",
      link: "https://www.bmkg.go.id/alerts/nowcast/id/CBT_alert.xml",
      pubDateMs: Date.now(),
    },
    activeCap,
  );
  assert.match(weatherText, /Tingkat:\s*\*Tinggi \(Waspada\)\*/);
  assert.match(weatherText, /Berlaku:\s*s\/d /);
  assert.match(weatherText, /https:\/\/nowcasting\.bmkg\.go\.id\//);

  // Gempa list endpoint (m5 & dirasakan)
  const listFetch = async () =>
    Response.json({
      Infogempa: {
        gempa: [
          {
            Tanggal: "22 Des 2026",
            Jam: "09:00:00 WIB",
            Magnitude: "5.2",
            Kedalaman: "10 km",
            Coordinates: "-7.1,110.2",
            Wilayah: "Jawa Tengah",
            Potensi: "Tidak berpotensi tsunami",
            Dirasakan: "III Semarang",
          },
        ],
      },
    });
  const m5List = await fetchBmkgGempaList(listFetch as never, new BoundedTtlCache(4, 1000), "m5");
  assert.equal(m5List.length, 1);
  assert.equal(m5List[0]?.magnitude, "5.2");
});

void test("BmkgBroadcastService attaches CAP infographic map and skips expired CAP alerts", async () => {
  const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]);
  let state = {
    id: "global",
    lastGempaKey: "2026-12-22T01:00:00+00:00",
    seenWeatherGuids: [] as string[],
    initializedAt: new Date(),
    updatedAt: new Date(),
  };
  const sent: Array<{ jid: string; content: Record<string, unknown> }> = [];
  const mockGroups = [
    {
      ...buildTenantGroup({ groupJid: "java@g.us", tenantCode: "JAVA1" }),
      featureSetting: buildTenantFeatureSetting({ groupJid: "java@g.us", bmkgEnabled: true }),
      groupSetting: buildTenantGroupSetting({ groupJid: "java@g.us", bmkgWeatherProvinces: null }),
    },
  ];
  const mockRepo = {
    getState: async () => state,
    saveState: async (input: { lastGempaKey: string | null; seenWeatherGuids: string[] }) => {
      state = {
        ...state,
        lastGempaKey: input.lastGempaKey ?? "",
        seenWeatherGuids: input.seenWeatherGuids,
      };
      return state;
    },
    listEligibleActiveGroups: async () => mockGroups,
  };

  const mockFetch = async (url: string) => {
    if (url.includes("autogempa.json")) {
      return Response.json({
        Infogempa: {
          gempa: { DateTime: "2026-12-22T01:00:00+00:00", Magnitude: "3.1", Coordinates: "-7,110" },
        },
      });
    }
    if (url.includes("CBT_ACTIVE_alert.xml")) {
      return new Response(
        `<alert><info><severity>Moderate</severity><expires>2026-12-22T12:00:00+00:00</expires><web>https://nowcasting.bmkg.go.id/infografis/CBT/infografis.jpg</web></info></alert>`,
        { status: 200 },
      );
    }
    if (url.includes("CBT_EXPIRED_alert.xml")) {
      return new Response(
        `<alert><info><severity>Moderate</severity><expires>2026-12-22T01:00:00+00:00</expires></info></alert>`,
        { status: 200 },
      );
    }
    if (url.includes("infografis.jpg")) {
      return new Response(fakeJpg, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    return new Response(
      `<rss version="2.0"><channel>
        <item>
          <title>Hujan Lebat di Banten</title>
          <link>https://www.bmkg.go.id/alerts/nowcast/id/CBT_ACTIVE_alert.xml</link>
          <description>Hujan lebat di Serang.</description>
          <pubDate>Tue, 22 Dec 2026 05:00:00 +0000</pubDate>
        </item>
        <item>
          <title>Hujan Lebat di Jawa Tengah</title>
          <link>https://www.bmkg.go.id/alerts/nowcast/id/CBT_EXPIRED_alert.xml</link>
          <description>Hujan lama sudah selesai.</description>
          <pubDate>Tue, 22 Dec 2026 04:00:00 +0000</pubDate>
        </item>
      </channel></rss>`,
      { status: 200 },
    );
  };

  const svc = new BmkgBroadcastService(mockRepo as never, undefined, mockFetch as never);
  const res = await svc.pollAndBroadcast(
    {
      sendMessage: async (jid: string, content: Record<string, unknown>) => {
        sent.push({ jid, content });
        return {};
      },
    } as never,
    new Date("2026-12-22T06:00:00Z"),
  );

  assert.equal(res.weatherSent, 1);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]?.content.image, fakeJpg);
  assert.match(String(sent[0]?.content.caption ?? ""), /Tingkat:\s*\*Sedang\*/);
});

void test("SuperOwnerBroadcastService: parses flags, targets active groups/single code, blocks MNJ typo", async () => {
  assert.equal(commandRouter.has("bc"), true);
  assert.equal(commandRouter.has("broadcast"), true);

  const parsed = parseBroadcastCommandInput("-tag -raw MNJ-646D Halo baris 1\nHalo baris 2");
  assert.equal(parsed.hideTag, true);
  assert.equal(parsed.rawMode, true);
  assert.equal(parsed.tenantCodeCandidate, "MNJ-646D");
  assert.equal(parsed.messageBody, "Halo baris 1\nHalo baris 2");

  const activeGroups = [
    buildTenantGroup({
      groupJid: "g1@g.us",
      tenantCode: "MNJ-646D",
      name: "Grup A",
      status: TenantStatus.ACTIVE,
    }),
    buildTenantGroup({
      groupJid: "g2@g.us",
      tenantCode: "MNJ-F650",
      name: "Grup B",
      status: TenantStatus.ACTIVE,
    }),
  ];
  const mockRepo = {
    listActive: async () => activeGroups,
    findByTenantCode: async (code: string) =>
      activeGroups.find((g) => g.tenantCode === code) ?? null,
  };
  const sent: Array<{ jid: string; payload: Record<string, unknown> }> = [];
  const socket = {
    sendMessage: async (jid: string, payload: Record<string, unknown>) => {
      sent.push({ jid, payload });
      return {};
    },
    groupMetadata: async () => ({
      participants: [{ id: "628111@s.whatsapp.net" }, { id: "628222@s.whatsapp.net" }],
    }),
  };

  const svc = new SuperOwnerBroadcastService(mockRepo, 0);

  // All groups with official header
  const rAll = await svc.executeBroadcast({
    socket: socket as never,
    actorJid: "6282246781991@s.whatsapp.net",
    rawArgsText: "Update baru telah aktif!",
  });
  assert.equal(rAll.sentCount, 2);
  assert.equal(sent.length, 2);
  assert.match(String(sent[0]?.payload.text ?? ""), /PENGUMUMAN RESMI MINJIBOT/);

  // Single tenant with -raw and image
  sent.length = 0;
  const imgBuf = Buffer.from("fake-img");
  const rOne = await svc.executeBroadcast({
    socket: socket as never,
    actorJid: "6282246781991@s.whatsapp.net",
    rawArgsText: "-raw MNJ-646D Maaf tadi error",
    media: { type: "image", buffer: imgBuf, mimetype: "image/jpeg" },
  });
  assert.equal(rOne.sentCount, 1);
  assert.equal(sent[0]?.jid, "g1@g.us");
  assert.equal(sent[0]?.payload.caption, "Maaf tadi error");
  assert.deepEqual(sent[0]?.payload.image, imgBuf);

  // Typo MNJ-9999 must throw instead of broadcasting to everyone
  await assert.rejects(
    () =>
      svc.executeBroadcast({
        socket: socket as never,
        actorJid: "6282246781991@s.whatsapp.net",
        rawArgsText: "MNJ-9999 Pesan rahasia",
      }),
    /tidak ditemukan/i,
  );
});

void test("GroupStatus (.sw) protocol attaches isGroupStatus, messageSecret, and meta additionalNodes", async () => {
  let relayedMessage: Record<string, unknown> | null = null;
  let relayedOpts: Record<string, unknown> | null = null;

  const svc = new GroupStatusService({
    buildContent: (async () => ({
      extendedTextMessage: { text: "Halo warga!" },
    })) as never,
    buildFromContent: ((_jid: string, content: Record<string, unknown>) => ({
      key: { id: "msg-sw-1" },
      message: content,
    })) as never,
  });

  const mockSocket = {
    user: { id: "6281228142960@s.whatsapp.net" },
    waUploadToServer: async () => ({ mediaUrl: "", directPath: "" }),
    relayMessage: async (
      _jid: string,
      msg: Record<string, unknown>,
      opts: Record<string, unknown>,
    ) => {
      relayedMessage = msg;
      relayedOpts = opts;
      return "msg-sw-1";
    },
  };

  await svc.postGroupStatus({
    socket: mockSocket as never,
    groupJid: "123@g.us",
    senderUserJid: "6282246781991@s.whatsapp.net",
    content: { text: "Halo warga!" },
    bypassCooldown: true,
  });

  assert.ok(relayedMessage);
  const inner = (relayedMessage as { groupStatusMessageV2?: { message?: Record<string, unknown> } })
    .groupStatusMessageV2?.message as {
    extendedTextMessage?: {
      textArgb?: number;
      contextInfo?: {
        isGroupStatus?: boolean;
        statusAttributions?: { type?: number; groupStatus?: { authorJid?: string } }[];
      };
    };
    messageContextInfo?: { messageSecret?: Buffer };
  };
  assert.equal(inner.extendedTextMessage?.textArgb, 0xffffffff);
  assert.equal(inner.extendedTextMessage?.contextInfo?.isGroupStatus, true);
  assert.equal(inner.extendedTextMessage?.contextInfo?.statusAttributions?.[0]?.type, 5);
  assert.equal(
    inner.extendedTextMessage?.contextInfo?.statusAttributions?.[0]?.groupStatus?.authorJid,
    "6281228142960@s.whatsapp.net",
  );
  assert.ok(Buffer.isBuffer(inner.messageContextInfo?.messageSecret));

  assert.deepEqual((relayedOpts as { additionalNodes?: unknown } | null)?.additionalNodes, [
    { tag: "meta", attrs: { is_group_status: "true", origin: "group_status" } },
  ]);
});

void test("Aliases & audited bug fixes: .owner, .vote, JID crash, prototype lookups, waifuku slot, IPv6, alquran, MyMemory", async () => {
  // Aliases & UX classifier
  assert.equal(commandRouter.has("owner"), true);
  assert.equal(commandRouter.has("vote"), true);
  assert.deepEqual(classifyCommandUx("ytmp4"), { autoReact: true, presence: "composing" });
  assert.deepEqual(classifyCommandUx("ytmp3"), { autoReact: true, presence: "recording" });

  // TenantGuard allows .status & .owner on expired tenants
  const tg = new TenantGuard();
  assert.equal(tg.isInfoCommand("status"), true);
  assert.equal(tg.isInfoCommand("owner"), true);

  // buildParsedContext skips @newsletter / missing group participant without throwing
  const nlCtx = buildParsedContext({
    socket: {} as never,
    message: {
      key: { remoteJid: "12036300000@newsletter", fromMe: false },
      message: { conversation: ".s" },
    } as never,
    commandName: "s",
    args: [],
    argsText: "",
    text: ".s",
  });
  assert.equal(nlCtx, null);

  const missingParticipantCtx = buildParsedContext({
    socket: {} as never,
    message: {
      key: { remoteJid: "12036300000@g.us", fromMe: false },
      message: { conversation: ".s" },
    } as never,
    commandName: "s",
    args: [],
    argsText: "",
    text: ".s",
  });
  assert.equal(missingParticipantCtx, null);

  // RateLimitGuard never throws on empty user JID candidates
  const rl = new RateLimitGuard();
  const rlRes = rl.check(
    buildCommandContext({
      senderJid: "123@g.us",
      senderUserJid: "",
      senderAltJids: [],
    }),
  );
  assert.equal(rlRes.allowed, true);

  // Prototype lookup safety
  assert.doesNotThrow(() => featureSearchService.search("constructor", []));
  assert.throws(() => socialDramaService.getZodiak("toString"), /tidak dikenali/i);
  assert.throws(() => convertUnitLogic(10, "constructor", "toString"), /tidak cocok/i);
  await assert.rejects(
    () => fetchNewsFeed(fetch, new BoundedTtlCache(4, 1000), "constructor"),
    /tidak tersedia/i,
  );

  // .waifuku belislot info must NOT buy a slot
  let boughtCalled = false;
  let replyText = "";
  await handleWaifuku(
    buildCommandContext({
      isGroup: true,
      tenantGroup: buildTenantGroup(),
      commandName: "waifuku",
      args: ["belislot", "info"],
      argsText: "belislot info",
      reply: async (text) => {
        replyText = text;
      },
    }),
    {
      romanceService: {
        getOverview: async () => {
          throw new Error("should not call getOverview");
        },
        setPrimaryPartner: async () => {
          throw new Error("should not call setPrimaryPartner");
        },
        buyExtraSlot: async () => {
          boughtCalled = true;
          throw new Error("should not buy slot on info");
        },
      },
    },
  );
  assert.equal(boughtCalled, false);
  assert.match(replyText, /SLOT/i);

  // .alquran punctuation-only returns null
  assert.equal(resolveSurahNumber("???"), null);
  assert.equal(resolveSurahNumber("al-fatihah"), 1);

  // .cekip preserves IPv6 instead of stripping :8888
  let requestedIpUrl = "";
  const ipRes = await lookupIpInfoApi(
    {
      fetchWithTimeout: async (url: string) => {
        requestedIpUrl = url;
        return Response.json({ success: true, ip: "2001:4860:4860::8888", country: "US" });
      },
      downloadImageSafe: async () => null,
    },
    async () => ({ address: "8.8.8.8" }),
    new BoundedTtlCache(4, 1000),
    "2001:4860:4860::8888",
  );
  assert.equal(ipRes.ip, "2001:4860:4860::8888");
  assert.ok(requestedIpUrl.includes(encodeURIComponent("2001:4860:4860::8888")));

  // translateTextExternal rejects MyMemory 429 warning instead of caching
  const mmErrorFetch = async (url: string) => {
    if (url.includes("translate.googleapis.com")) {
      return new Response("rate limited", { status: 429 });
    }
    return Response.json({
      responseStatus: 429,
      responseData: {
        translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS",
      },
    });
  };
  const trCache = new BoundedTtlCache<string>(10, 1000);
  await assert.rejects(
    () => translateTextExternal(mmErrorFetch as never, trCache, "en", "Halo"),
    /sibuk/i,
  );
  assert.equal(trCache.get("en:Halo"), undefined);
});

void test("BMKG settings allow WhatsApp Group Admin (MEMBER with WA admin) and reject non-admin MEMBER", async () => {
  const tenantGroup = buildTenantGroup({ groupJid: "wa-admin@g.us", tenantCode: "WA01" });
  let savedProvinces: Prisma.JsonValue = null;
  let bmkgEnabled = true;
  const mockSettingRepo = {
    ensureForGroup: async () =>
      buildTenantGroupSetting({
        groupJid: tenantGroup.groupJid,
        bmkgWeatherProvinces: savedProvinces,
      }),
    update: async (_groupJid: string, data: { bmkgWeatherProvinces?: Prisma.JsonValue }) => {
      savedProvinces = data.bmkgWeatherProvinces ?? null;
      return buildTenantGroupSetting({
        groupJid: tenantGroup.groupJid,
        bmkgWeatherProvinces: savedProvinces,
      });
    },
  };
  const mockFeatureSvc = {
    resolveManagedTenant: async () => tenantGroup,
    getFeatureSetting: async () =>
      buildTenantFeatureSetting({ groupJid: tenantGroup.groupJid, bmkgEnabled }),
    updateFeature: async (input: { enabled: boolean }) => {
      bmkgEnabled = input.enabled;
      return buildTenantFeatureSetting({ groupJid: tenantGroup.groupJid, bmkgEnabled });
    },
    invalidateCache: () => undefined,
  };

  // Non-admin MEMBER is rejected
  const svcNonAdmin = new BmkgBroadcastService(
    undefined,
    mockSettingRepo as never,
    undefined,
    async () => false,
    mockFeatureSvc as never,
  );
  await assert.rejects(
    () =>
      svcNonAdmin.setGroupBmkgProvinces(
        buildCommandContext({
          chatJid: tenantGroup.groupJid,
          isGroup: true,
          role: "MEMBER",
          tenantGroup,
        }),
        "bali",
      ),
    /Admin Grup WA/i,
  );

  // WA Group Admin (role === "MEMBER" with WA admin privilege) can toggle & update provinces
  const svcWaAdmin = new BmkgBroadcastService(
    undefined,
    mockSettingRepo as never,
    undefined,
    async () => true,
    mockFeatureSvc as never,
  );
  const waAdminCtx = buildCommandContext({
    chatJid: tenantGroup.groupJid,
    isGroup: true,
    role: "MEMBER",
    tenantGroup,
  });

  const disabledCfg = await svcWaAdmin.setGroupBmkgEnabled(waAdminCtx, false);
  assert.equal(disabledCfg.enabled, false);
  assert.equal(bmkgEnabled, false);

  const provResult = await svcWaAdmin.setGroupBmkgProvinces(waAdminCtx, "jawa, bali");
  assert.deepEqual(provResult.config.provinces, [
    "Banten",
    "DKI Jakarta",
    "Jawa Barat",
    "Jawa Tengah",
    "DI Yogyakarta",
    "Jawa Timur",
    "Bali",
  ]);
});

void test("BMKG earthquake dedup prevents CDN flip-flop, timezone format changes, minor revisions, and weather eviction", () => {
  assert.equal(BMKG_MAX_SEEN_WEATHER_GUIDS, 2000);

  const baseEq = {
    tanggal: "22 Des 2026",
    jam: "16:30:16 WIB",
    dateTime: "2026-12-22T09:30:16+00:00",
    magnitude: "5.1",
    kedalaman: "18 km",
    koordinat: "-6.18,104.31",
    wilayah: "Tanggamus",
    potensi: "Gempa dirasakan",
    dirasakan: "III Bengkunat",
    shakemapBuffer: null,
  };

  // Initial seed matching live VPS state (only lastGempaKey, no gempa: entries yet)
  const e0 = evaluateGempaUpdate(baseEq, "2026-12-22T09:30:16+00:00", []);
  assert.equal(e0.isNew, false);
  assert.equal(e0.nextGempaEntries.length, 1);

  // Same earthquake with Z or +07:00 timezone format must be skipped
  const eTzZ = evaluateGempaUpdate(
    { ...baseEq, dateTime: "2026-12-22T09:30:16Z" },
    e0.nextLastGempaKey,
    e0.nextGempaEntries,
  );
  assert.equal(eTzZ.isNew, false);

  const eTzWib = evaluateGempaUpdate(
    { ...baseEq, dateTime: "2026-12-22T16:30:16+07:00" },
    e0.nextLastGempaKey,
    e0.nextGempaEntries,
  );
  assert.equal(eTzWib.isNew, false);

  // Minor BMKG revision (+15s, +0.05 deg) must be skipped
  const eRev = evaluateGempaUpdate(
    { ...baseEq, dateTime: "2026-12-22T09:30:31+00:00", koordinat: "-6.23,104.35" },
    e0.nextLastGempaKey,
    e0.nextGempaEntries,
  );
  assert.equal(eRev.isNew, false);

  // CDN flip-flop returning older earthquake (16:11:55) must be skipped and NOT regress lastGempaKey
  const olderEq = {
    ...baseEq,
    jam: "16:11:55 WIB",
    dateTime: "2026-12-22T09:11:55+00:00",
    koordinat: "-7.95,108.15",
    wilayah: "Pangandaran",
  };
  const eFlip = evaluateGempaUpdate(olderEq, e0.nextLastGempaKey, e0.nextGempaEntries);
  assert.equal(eFlip.isNew, false);
  assert.equal(eFlip.nextLastGempaKey, "2026-12-22T09:30:16+00:00");

  // Re-receiving 16:30:16 after flip-flop must still be skipped
  const eBack = evaluateGempaUpdate(baseEq, eFlip.nextLastGempaKey, eFlip.nextGempaEntries);
  assert.equal(eBack.isNew, false);

  // Genuinely new aftershock at same spot 5 minutes later (zero cooldown) IS sent
  const aftershock = {
    ...baseEq,
    jam: "16:35:16 WIB",
    dateTime: "2026-12-22T09:35:16+00:00",
  };
  const eAfter = evaluateGempaUpdate(aftershock, eBack.nextLastGempaKey, eBack.nextGempaEntries);
  assert.equal(eAfter.isNew, true);
  assert.equal(eAfter.nextLastGempaKey, "2026-12-22T09:35:16+00:00");

  // Legacy OIDs >24h are pruned while recent OIDs (<24h) are preserved
  const oidMerged = mergeSeenBmkgEntries(
    eAfter.nextGempaEntries,
    ["link:fresh_1_alert.xml"],
    ["2.49.0.1.360.0.2026.12.20.12.36.001", "2.49.0.1.360.0.2026.12.22.10.36.002"],
    Date.parse("2026-12-22T12:00:00Z"),
    parseBmkgOidTimestampAndSuffix,
  );
  assert.equal(oidMerged.includes("2.49.0.1.360.0.2026.12.20.12.36.001"), false);
  assert.equal(oidMerged.includes("2.49.0.1.360.0.2026.12.22.10.36.002"), true);

  // Weather key saturation (2200 entries) caps at 2000 without ever evicting gempa: entries
  const manyWeather = Array.from({ length: 2200 }, (_, i) => `link:prov_${String(i)}_alert.xml`);
  const merged = mergeSeenBmkgEntries(
    eAfter.nextGempaEntries,
    manyWeather,
    [],
    Date.parse("2026-12-22T12:00:00Z"),
    parseBmkgOidTimestampAndSuffix,
  );
  assert.equal(
    merged.some((k) => k.startsWith("gempa:ev:")),
    true,
  );
  assert.equal(merged.filter((k) => k.startsWith("link:")).length, 2000);
});
