import assert from "node:assert/strict";
import test from "node:test";

import { commandRouter } from "../src/commands";
import {
  DEFAULT_BMKG_JAVA_PROVINCES,
  matchesAnyBmkgProvince,
  parseProvinceCommandInput,
  resolveEffectiveBmkgProvinces,
} from "../src/services/info/bmkg/bmkg.constants";
import { BmkgBroadcastService } from "../src/services/info/bmkg/bmkgBroadcast.service";
import { parseBmkgNowcastRss } from "../src/services/info/bmkg/bmkgFeed.helper";
import { fetchInfoGempa } from "../src/services/info/public/weatherAndGeo.helper";
import { tenantFeatureService } from "../src/services/tenant/tenantFeature.service";
import { BoundedTtlCache } from "../src/utils/ttlCache";
import {
  buildTenantFeatureSetting,
  buildTenantGroup,
  buildTenantGroupSetting,
} from "./helpers/factories";

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Peringatan Dini Cuaca BMKG</title>
<item>
  <title>Hujan Lebat disertai Petir di Jawa Timur</title>
  <link>https://www.bmkg.go.id/alerts/nowcast/id/CJT_alert.xml</link>
  <description>Hujan lebat terjadi di Surabaya, Sidoarjo.</description>
  <guid>guid-jatim-1</guid>
  <pubDate>Mon, 21 Dec 2026 12:00:00 +0000</pubDate>
</item>
<item>
  <title>Hujan Lebat disertai Petir di Papua</title>
  <link>https://www.bmkg.go.id/alerts/nowcast/id/CPU_alert.xml</link>
  <description>Hujan lebat terjadi di Mamberamo.</description>
  <guid>guid-papua-1</guid>
  <pubDate>Mon, 21 Dec 2026 12:00:00 +0000</pubDate>
</item>
</channel></rss>`;

void test("BMKG Shakemap: uses bmkg-content-inatews CDN and rejects HTML response", async () => {
  const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const okFetch = async (url: string) => {
    if (url.includes("autogempa.json")) {
      return Response.json({
        Infogempa: {
          gempa: {
            Tanggal: "21 Des 2026",
            Jam: "19:00:00 WIB",
            DateTime: "2026-12-21T12:00:00+00:00",
            Magnitude: "3.8",
            Kedalaman: "5 km",
            Coordinates: "-2.75,122.17",
            Wilayah: "Morowali",
            Potensi: "Gempa dirasakan",
            Dirasakan: "III Morowali",
            Shakemap: "20261221190000.mmi.jpg",
          },
        },
      });
    }
    if (url.includes("bmkg-content-inatews.storage.googleapis.com/20261221190000.mmi.jpg")) {
      return new Response(fakeJpg, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    return new Response("not found", { status: 404 });
  };

  const info = await fetchInfoGempa(okFetch as never, new BoundedTtlCache(4, 1000));
  assert.equal(info.magnitude, "3.8");
  assert.ok(info.shakemapBuffer);
  assert.deepEqual(info.shakemapBuffer, fakeJpg);

  const htmlOnlyFetch = async (url: string) => {
    if (url.includes("autogempa.json")) {
      return Response.json({
        Infogempa: {
          gempa: {
            Tanggal: "21 Des 2026",
            Jam: "19:00:00 WIB",
            Magnitude: "4.1",
            Shakemap: "test.mmi.jpg",
          },
        },
      });
    }
    return new Response("<html>redirect</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  };
  const infoNoImg = await fetchInfoGempa(htmlOnlyFetch as never, new BoundedTtlCache(4, 1000));
  assert.equal(infoNoImg.shakemapBuffer, null);
});

void test("BMKG constants and RSS parser: Java 6 provinces, aliases, and custom input", () => {
  assert.equal(DEFAULT_BMKG_JAVA_PROVINCES.length, 6);
  const alerts = parseBmkgNowcastRss(SAMPLE_RSS);
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0]?.province, "Jawa Timur");
  assert.equal(alerts[1]?.province, "Papua");

  const defaultProvs = resolveEffectiveBmkgProvinces(null);
  assert.equal(matchesAnyBmkgProvince("Jawa Timur", defaultProvs), true);
  assert.equal(matchesAnyBmkgProvince("D.I. Yogyakarta", defaultProvs), true);
  assert.equal(matchesAnyBmkgProvince("Jakarta", defaultProvs), true);
  assert.equal(matchesAnyBmkgProvince("Papua", defaultProvs), false);
  assert.equal(matchesAnyBmkgProvince("Sumatera Utara", defaultProvs), false);

  const parsedCustom = parseProvinceCommandInput("jatim, bali");
  assert.equal(parsedCustom.ok, true);
  if (parsedCustom.ok) {
    assert.deepEqual(parsedCustom.value, ["Jawa Timur", "Bali"]);
  }

  const parsedReset = parseProvinceCommandInput("jawa");
  assert.equal(parsedReset.ok, true);
  if (parsedReset.ok) assert.equal(parsedReset.value, null);

  const parsedOff = parseProvinceCommandInput("off");
  assert.equal(parsedOff.ok, true);
  if (parsedOff.ok) assert.deepEqual(parsedOff.value, []);
});

void test("BmkgBroadcastService: bootstrap skips old alerts, broadcasts new gempa & Java weather once, skips disabled groups", async () => {
  let state: {
    id: string;
    lastGempaKey: string | null;
    seenWeatherGuids: unknown;
    initializedAt: Date;
    updatedAt: Date;
  } | null = null;
  let currentGempaDate = "2026-12-21T10:00:00+00:00";
  let currentRss = SAMPLE_RSS;
  const sent: Array<{ jid: string; content: Record<string, unknown> }> = [];

  const mockGroups = [
    {
      ...buildTenantGroup({ groupJid: "java@g.us", tenantCode: "JAVA1" }),
      featureSetting: buildTenantFeatureSetting({ groupJid: "java@g.us", bmkgEnabled: true }),
      groupSetting: buildTenantGroupSetting({ groupJid: "java@g.us", bmkgWeatherProvinces: null }),
    },
    {
      ...buildTenantGroup({ groupJid: "bali@g.us", tenantCode: "BALI1" }),
      featureSetting: buildTenantFeatureSetting({ groupJid: "bali@g.us", bmkgEnabled: true }),
      groupSetting: buildTenantGroupSetting({
        groupJid: "bali@g.us",
        bmkgWeatherProvinces: ["Bali"],
      }),
    },
  ];

  const mockRepo = {
    getState: async () => state,
    saveState: async (input: { lastGempaKey: string | null; seenWeatherGuids: string[] }) => {
      state = {
        id: "global",
        lastGempaKey: input.lastGempaKey,
        seenWeatherGuids: input.seenWeatherGuids,
        initializedAt: new Date(),
        updatedAt: new Date(),
      };
      return state;
    },
    listEligibleActiveGroups: async () => mockGroups,
  };

  const mockFetch = async (url: string) => {
    if (url.includes("autogempa.json")) {
      return Response.json({
        Infogempa: {
          gempa: {
            Tanggal: "21 Des 2026",
            Jam: "19:10:00 WIB",
            DateTime: currentGempaDate,
            Magnitude: "3.8",
            Kedalaman: "10 km",
            Coordinates: "-7.5,112.5",
            Wilayah: "Mojokerto",
            Potensi: "Tidak berpotensi tsunami",
            Dirasakan: "II Mojokerto",
          },
        },
      });
    }
    return new Response(currentRss, {
      status: 200,
      headers: { "content-type": "application/xml" },
    });
  };

  const socket = {
    sendMessage: async (jid: string, content: Record<string, unknown>) => {
      sent.push({ jid, content });
      return {};
    },
  };

  const svc = new BmkgBroadcastService(mockRepo as never, undefined, mockFetch as never);
  const now = new Date("2026-12-21T12:15:00Z");

  // Tick 1: bootstrap
  const r1 = await svc.pollAndBroadcast(socket as never, now);
  assert.equal(r1.bootstrapped, true);
  assert.equal(sent.length, 0);

  // Tick 2: new earthquake + new Jawa Timur weather alert + new Papua alert
  currentGempaDate = "2026-12-21T12:12:00+00:00";
  currentRss = SAMPLE_RSS.replace(
    "</channel>",
    `
    <item>
      <title>Hujan Lebat disertai Petir di Jawa Barat</title>
      <description>Hujan lebat di Bandung.</description>
      <guid>guid-jabar-2</guid>
      <pubDate>Mon, 21 Dec 2026 12:10:00 +0000</pubDate>
    </item>
    <item>
      <title>Hujan Lebat disertai Petir di Sumatera Utara</title>
      <description>Hujan lebat di Medan.</description>
      <guid>guid-sumut-2</guid>
      <pubDate>Mon, 21 Dec 2026 12:10:00 +0000</pubDate>
    </item>
  </channel>`,
  );

  const r2 = await svc.pollAndBroadcast(socket as never, now);
  assert.equal(r2.gempaSent, 2); // dikirim ke kedua grup eligible
  assert.equal(r2.weatherSent, 1); // hanya Jawa Barat ke grup java@g.us
  assert.equal(sent.length, 3);

  // Tick 3: data sama -> 0 duplikat
  sent.length = 0;
  const r3 = await svc.pollAndBroadcast(socket as never, now);
  assert.equal(r3.gempaSent, 0);
  assert.equal(r3.weatherSent, 0);
  assert.equal(sent.length, 0);

  // Command & feature key registration
  assert.equal(commandRouter.has("bmkg"), true);
  assert.equal(commandRouter.has("autobmkg"), true);
  assert.equal(tenantFeatureService.parseFeatureKey("bmkg"), "bmkg");
});

void test("BmkgBroadcastService: deduplicates hourly GUID rollovers, content hash, and migrates legacy OIDs", async () => {
  let state: {
    id: string;
    lastGempaKey: string | null;
    seenWeatherGuids: unknown;
    initializedAt: Date;
    updatedAt: Date;
  } | null = {
    id: "global",
    lastGempaKey: "2026-12-20T06:45:43+00:00",
    seenWeatherGuids: ["2.49.0.1.360.0.2026.12.22.00.36.004"],
    initializedAt: new Date("2026-12-21T12:00:00Z"),
    updatedAt: new Date("2026-12-22T00:00:00Z"),
  };
  let currentRss = "";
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
        id: "global",
        lastGempaKey: input.lastGempaKey,
        seenWeatherGuids: input.seenWeatherGuids,
        initializedAt: state?.initializedAt ?? new Date(),
        updatedAt: new Date(),
      };
      return state;
    },
    listEligibleActiveGroups: async () => mockGroups,
  };

  const mockFetch = async (url: string) => {
    if (url.includes("autogempa.json")) {
      return Response.json({
        Infogempa: {
          gempa: {
            Tanggal: "20 Des 2026",
            Jam: "13:45:43 WIB",
            DateTime: "2026-12-20T06:45:43+00:00",
            Magnitude: "3.8",
            Kedalaman: "5 km",
            Coordinates: "-2.75,122.17",
            Wilayah: "Morowali",
            Potensi: "Tidak berpotensi tsunami",
            Dirasakan: "III Morowali",
          },
        },
      });
    }
    return new Response(currentRss, {
      status: 200,
      headers: { "content-type": "application/xml" },
    });
  };

  const socket = {
    sendMessage: async (jid: string, content: Record<string, unknown>) => {
      sent.push({ jid, content });
      return {};
    },
  };

  const svc = new BmkgBroadcastService(mockRepo as never, undefined, mockFetch as never);

  // 1. Legacy VPS DB OID migration: 00.36.004 -> 01.36.004 with same link CBT20261221004_alert.xml
  currentRss = `<rss version="2.0"><channel>
    <item>
      <title>Hujan Lebat disertai Petir di Banten</title>
      <link>https://www.bmkg.go.id/alerts/nowcast/id/CBT20261221004_alert.xml</link>
      <description>Hujan lebat di Serang dan Tangerang.</description>
      <guid isPermaLink="false">2.49.0.1.360.0.2026.12.22.01.36.004</guid>
      <pubDate>Mon, 21 Dec 2026 23:50:00 +0000</pubDate>
    </item>
  </channel></rss>`;

  const m1 = await svc.pollAndBroadcast(socket as never, new Date("2026-12-22T01:05:00Z"));
  assert.equal(m1.weatherSent, 0);
  assert.equal(sent.length, 0);
  const migratedKeys = state.seenWeatherGuids as string[];
  assert.equal(migratedKeys.includes("link:cbt20261221004_alert.xml"), true);
  assert.equal(
    migratedKeys.some((key) => key.startsWith("hash:")),
    true,
  );

  // 2. Hourly GUID rollover including UTC midnight crossing (18 -> 19 -> 23 -> 00) sends ONLY once
  const rolloverGuids = [
    "2.49.0.1.360.0.2026.12.21.18.36.003",
    "2.49.0.1.360.0.2026.12.21.19.36.003",
    "2.49.0.1.360.0.2026.12.21.23.36.003",
    "2.49.0.1.360.0.2026.12.22.00.36.003",
  ];
  for (let i = 0; i < rolloverGuids.length; i += 1) {
    currentRss = `<rss version="2.0"><channel>
      <item>
        <title>Hujan Lebat disertai Petir di Banten</title>
        <link>https://www.bmkg.go.id/alerts/nowcast/id/CBT20261221003_alert.xml</link>
        <description>Hujan lebat di Pandeglang dan Lebak.</description>
        <guid isPermaLink="false">${rolloverGuids[i] ?? ""}</guid>
        <pubDate>Tue, 22 Dec 2026 00:10:00 +0000</pubDate>
      </item>
    </channel></rss>`;
    await svc.pollAndBroadcast(socket as never, new Date("2026-12-22T01:05:00Z"));
  }
  assert.equal(sent.length, 1);

  // 3. Same content with a different link is blocked by contentHash
  currentRss = `<rss version="2.0"><channel>
    <item>
      <title>Hujan Lebat disertai Petir di Banten</title>
      <link>https://www.bmkg.go.id/alerts/nowcast/id/CBT20261221099_alert.xml</link>
      <description>Hujan lebat di Pandeglang dan Lebak.</description>
      <guid isPermaLink="false">2.49.0.1.360.0.2026.12.22.02.36.099</guid>
      <pubDate>Tue, 22 Dec 2026 01:00:00 +0000</pubDate>
    </item>
  </channel></rss>`;
  const dupContent = await svc.pollAndBroadcast(socket as never, new Date("2026-12-22T01:10:00Z"));
  assert.equal(dupContent.weatherSent, 0);
  assert.equal(sent.length, 1);

  // 4. Genuinely new alert next day with new description IS broadcast
  currentRss = `<rss version="2.0"><channel>
    <item>
      <title>Hujan Lebat disertai Petir di Banten</title>
      <link>https://www.bmkg.go.id/alerts/nowcast/id/CBT20261222001_alert.xml</link>
      <description>Hujan lebat disertai angin kencang di Cilegon.</description>
      <guid isPermaLink="false">2.49.0.1.360.0.2026.12.22.08.36.001</guid>
      <pubDate>Tue, 22 Dec 2026 08:00:00 +0000</pubDate>
    </item>
  </channel></rss>`;
  const freshDay = await svc.pollAndBroadcast(socket as never, new Date("2026-12-22T08:05:00Z"));
  assert.equal(freshDay.weatherSent, 1);
  assert.equal(sent.length, 2);
});
