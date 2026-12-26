import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

import { commandRouter } from "../src/commands";
import {
  ALL_BMKG_PROVINCES,
  BMKG_NIGHTLY_FORECAST_HOUR_WIB,
} from "../src/services/info/bmkg/bmkg.constants";
import {
  BMKG_PROVINCE_CAPITALS,
  findBmkgCityEntry,
  getCapitalCityByProvince,
} from "../src/services/info/bmkg/bmkgCities.catalog";
import {
  fetchInatewsTsunamiAlerts,
  formatPm25AlertBroadcast,
  formatPm25Report,
  formatRealtimeGempaList,
  formatTsunamiAlertBroadcast,
  isUnhealthyPm25Category,
  parseInatewsTsunamiXml,
} from "../src/services/info/bmkg/bmkgExtras.helper";
import {
  dispatchExtraBmkgBroadcasts,
  planNightlyForecast,
  planPm25Poll,
  planTsunamiPoll,
} from "../src/services/info/bmkg/bmkgExtrasBroadcast.helper";
import {
  fetchDailyForecastByCity,
  formatDailyForecastDetail,
  formatNightlyForecastDigest,
  getJakartaDateKey,
  getJakartaHour,
} from "../src/services/info/bmkg/bmkgForecast.helper";
import {
  buildWeatherAdvice,
  extractFourDayPeriods,
  extractRainWindow,
} from "../src/services/info/bmkg/bmkgForecastFormatter.helper";
import { bmkgWeatherCardService } from "../src/services/info/bmkg/bmkgWeatherCard.service";
import { fetchInfoCuaca } from "../src/services/info/public/weatherAndGeo.helper";
import { formatBmkgGempaBroadcast } from "../src/services/info/bmkg/bmkgFeed.helper";
import { mergeSeenBmkgEntries } from "../src/services/info/bmkg/bmkgGempaDedup.helper";
import { parseBmkgOidTimestampAndSuffix } from "../src/services/info/bmkg/bmkgFeed.helper";
import { BoundedTtlCache } from "../src/utils/ttlCache";
import {
  buildTenantFeatureSetting,
  buildTenantGroup,
  buildTenantGroupSetting,
} from "./helpers/factories";

void test("BMKG expansion registers commands and covers all 38 provincial capitals", () => {
  for (const cmd of [
    "cuacabesok",
    "besokcuaca",
    "prakiraancuaca",
    "pm25",
    "polusi",
    "kualitasudara",
    "satelit",
    "hotspot",
    "karhutla",
  ]) {
    assert.equal(commandRouter.has(cmd), true, `Missing command .${cmd}`);
  }

  assert.equal(BMKG_PROVINCE_CAPITALS.length, 38);
  for (const prov of ALL_BMKG_PROVINCES) {
    assert.ok(getCapitalCityByProvince(prov), `Missing capital mapping for ${prov}`);
  }
  assert.equal(findBmkgCityEntry("sby")?.city, "Surabaya");
  assert.equal(findBmkgCityEntry("jogja")?.city, "Yogyakarta");
  assert.equal(findBmkgCityEntry("jkt")?.adm4, "31.71.03.1001");
  assert.equal(BMKG_NIGHTLY_FORECAST_HOUR_WIB, 20);
});

void test("BMKG tsunami XML parser, bootstrap, PD update dedup, and PM2.5 escalation logic", async () => {
  const sampleXml = `<xml>
    <alert>
      <identifier>Indonesia-InaTEWS-history-20260815073130</identifier>
      <sent>2026-08-15T07:31:30WIB</sent>
      <msgType>Update</msgType>
      <info>
        <eventid>20260815073130</eventid>
        <subject>Warning Tsunami PD-4</subject>
        <headline>Peringatan Dini TSUNAMI dinyatakan berakhir</headline>
        <magnitude>7.7</magnitude>
        <depth>15 Km</depth>
        <area>30 km TimurLaut MBAY-NAGEKEO-NTT</area>
        <latitude>8.41 LS</latitude>
        <longitude>121.39 BT</longitude>
        <instruction>Tetap waspada.</instruction>
      </info>
    </alert>
  </xml>`;

  const parsed = parseInatewsTsunamiXml(sampleXml);
  assert.equal(parsed.length, 1);
  const first = parsed[0];
  assert.ok(first);
  const formatted = formatTsunamiAlertBroadcast(first);
  assert.match(formatted, /WARNING TSUNAMI PD-4/);
  assert.match(formatted, /Arahan\*?:\s*Tetap waspada\./);
  assert.match(formatted, /maps\.google\.com\/\?q=-8\.41,121\.39/);

  const tsFetch = async () => new Response(sampleXml, { status: 200 });
  const fetched = await fetchInatewsTsunamiAlerts(tsFetch as never);
  assert.equal(fetched.length, 1);

  // First run bootstraps historical tsunami alert with ZERO broadcast
  const bootPlan = planTsunamiPoll([], parsed);
  assert.equal(bootPlan.freshTsunamiAlerts.length, 0);
  assert.equal(bootPlan.nextTsunamiEntries.length, 1);

  // Repeating same alert sends 0
  const repeatPlan = planTsunamiPoll(bootPlan.nextTsunamiEntries, parsed);
  assert.equal(repeatPlan.freshTsunamiAlerts.length, 0);

  // New tsunami event or PD stage DOES send
  const newAlert = {
    ...first,
    dedupKey: "tsunami:new-1:warning_tsunami_pd-1:2026-12-23",
    identifier: "new-1",
    subject: "Warning Tsunami PD-1",
  };
  const newPlan = planTsunamiPoll(bootPlan.nextTsunamiEntries, [newAlert, first]);
  assert.equal(newPlan.freshTsunamiAlerts.length, 1);

  // PM2.5 escalation only alerts on newly unhealthy stations
  assert.equal(isUnhealthyPm25Category("Tidak Sehat"), true);
  assert.equal(isUnhealthyPm25Category("Sedang"), false);
  const stations1 = [
    { location: "Sorong", lat: 0, lon: 0, time: "", pm25: 68, category: "Tidak Sehat" },
    { location: "Semarang", lat: 0, lon: 0, time: "", pm25: 36, category: "Sedang" },
  ];
  const pmBoot = planPm25Poll([], stations1);
  assert.equal(pmBoot.escalatedPm25Stations.length, 0);

  // Same unhealthy Sorong next hour -> 0 alert
  const pmSame = planPm25Poll(pmBoot.nextPm25Entries, stations1);
  assert.equal(pmSame.escalatedPm25Stations.length, 0);

  // Semarang escalates to Tidak Sehat -> alerts Semarang only
  const stations2 = [
    stations1[0]!,
    { location: "Semarang", lat: 0, lon: 0, time: "", pm25: 72, category: "Tidak Sehat" },
  ];
  const pmEsc = planPm25Poll(pmSame.nextPm25Entries, stations2);
  assert.equal(pmEsc.escalatedPm25Stations.length, 1);
  assert.equal(pmEsc.escalatedPm25Stations[0]?.location, "Semarang");
  assert.match(formatPm25AlertBroadcast(pmEsc.escalatedPm25Stations), /Semarang/);
  assert.match(formatPm25Report(stations2, "sorong"), /Sorong/);

  // Realtime gempa list & instruction line in gempa broadcast
  const rt = formatRealtimeGempaList([
    {
      eventId: "e1",
      status: "confirmed",
      waktu: "2026/12/22 12:48",
      lintang: "-7.86",
      bujur: "120.33",
      dalam: "26",
      mag: "3.9",
      area: "Flores Sea",
    },
  ]);
  assert.match(rt, /Flores Sea/);
  const gempaMsg = formatBmkgGempaBroadcast({
    tanggal: "22 Des 2026",
    jam: "16:30:16 WIB",
    magnitude: "5.1",
    kedalaman: "18 km",
    koordinat: "-6.18,104.31",
    wilayah: "Tanggamus",
    potensi: "Gempa dirasakan",
    dirasakan: "III Bengkunat",
    instruction: "Hati-hati terhadap gempabumi susulan",
    shakemapBuffer: null,
  });
  assert.match(gempaMsg, /Arahan\*?:\s*Hati-hati terhadap gempabumi susulan/);

  // Preserved prefixes survive 2200 weather entries
  const merged = mergeSeenBmkgEntries(
    ["gempa:ev:1:-6.18:104.31"],
    Array.from({ length: 2200 }, (_, i) => `link:w${String(i)}_alert.xml`),
    [...newPlan.nextTsunamiEntries, ...pmEsc.nextPm25Entries, "cuacabesok:2026-12-22"],
    Date.parse("2026-12-22T14:00:00Z"),
    parseBmkgOidTimestampAndSuffix,
  );
  assert.equal(
    merged.some((k) => k.startsWith("tsunami:")),
    true,
  );
  assert.equal(
    merged.some((k) => k.startsWith("pm25:")),
    true,
  );
  assert.equal(merged.includes("cuacabesok:2026-12-22"), true);
  assert.equal(merged.filter((k) => k.startsWith("link:")).length, 2000);
});

void test("Nightly tomorrow weather digest fires once at 20:00 WIB window using BMKG adm4 + Open-Meteo fallback", async () => {
  const before = new Date("2026-12-22T12:30:00Z"); // 19:30 WIB
  const inside = new Date("2026-12-22T13:15:00Z"); // 20:15 WIB
  assert.equal(getJakartaHour(inside), 20);
  assert.equal(getJakartaDateKey(inside, 1), "2026-12-23");

  assert.equal(planNightlyForecast([], before).shouldSendNightly, false);
  const firstRun = planNightlyForecast([], inside);
  assert.equal(firstRun.shouldSendNightly, true);
  assert.equal(firstRun.tomorrowDateKey, "2026-12-23");

  // Already sent tonight -> skip
  const secondRun = planNightlyForecast(firstRun.nextNightlyEntries, inside);
  assert.equal(secondRun.shouldSendNightly, false);

  const mockFetch = async (url: string) => {
    if (url.includes("www.bmkg.go.id/publik/cuaca/")) {
      return Response.json({
        lokasi: { provinsi: "Jawa Timur" },
        data: [
          {
            cuaca: [
              [
                {
                  local_datetime: "2026-12-23 06:00:00",
                  t: 26,
                  hu: 85,
                  ws: 8,
                  weather_desc: "Cerah Berawan",
                },
                {
                  local_datetime: "2026-12-23 12:00:00",
                  t: 32,
                  hu: 65,
                  ws: 12,
                  weather_desc: "Hujan Ringan",
                },
              ],
            ],
          },
        ],
      });
    }
    return Response.json({
      hourly: {
        time: ["2026-12-23T06:00", "2026-12-23T12:00"],
        temperature_2m: [25, 31],
        relative_humidity_2m: [80, 68],
        weather_code: [2, 61],
        wind_speed_10m: [7, 14],
      },
    });
  };

  const sby = await fetchDailyForecastByCity(
    mockFetch as never,
    new BoundedTtlCache(10, 1000),
    "Surabaya",
    "2026-12-23",
  );
  assert.equal(sby.source, "BMKG");
  assert.equal(sby.minTempC, 26);
  assert.equal(sby.maxTempC, 32);
  assert.match(formatDailyForecastDetail(sby), /PRAKIRAAN CUACA BESOK/);

  // Palu has adm4: null -> seamlessly uses Open-Meteo fallback
  const palu = await fetchDailyForecastByCity(
    mockFetch as never,
    new BoundedTtlCache(10, 1000),
    "Palu",
    "2026-12-23",
  );
  assert.equal(palu.source, "Open-Meteo");
  assert.match(formatNightlyForecastDigest("Rabu, 23 Desember 2026", [sby, palu]), /Surabaya/);

  // dispatchExtraBmkgBroadcasts respects empty bmkgWeatherProvinces (gempa-only group) and sends PNG card
  const sentPayloads: Array<{ jid: string; content: Record<string, unknown> }> = [];
  const groups = [
    {
      ...buildTenantGroup({ groupJid: "g-java@g.us", tenantCode: "JAVA1" }),
      featureSetting: buildTenantFeatureSetting({ groupJid: "g-java@g.us", bmkgEnabled: true }),
      groupSetting: buildTenantGroupSetting({
        groupJid: "g-java@g.us",
        bmkgWeatherProvinces: ["Jawa Timur"],
      }),
    },
    {
      ...buildTenantGroup({ groupJid: "g-off@g.us", tenantCode: "OFF1" }),
      featureSetting: buildTenantFeatureSetting({ groupJid: "g-off@g.us", bmkgEnabled: true }),
      groupSetting: buildTenantGroupSetting({ groupJid: "g-off@g.us", bmkgWeatherProvinces: [] }),
    },
  ];
  const dispatched = await dispatchExtraBmkgBroadcasts(
    {
      sendMessage: async (jid: string, content: Record<string, unknown>) => {
        sentPayloads.push({ jid, content });
        return {};
      },
    } as never,
    mockFetch as never,
    groups,
    {
      nextTsunamiEntries: [],
      freshTsunamiAlerts: [],
      nextPm25Entries: [],
      escalatedPm25Stations: [],
      nextNightlyEntries: firstRun.nextNightlyEntries,
      shouldSendNightly: true,
      tomorrowDateKey: "2026-12-23",
      currentPm25Stations: [
        { location: "Sorong", lat: 0, lon: 0, time: "", pm25: 68, category: "Tidak Sehat" },
      ],
      changed: true,
    },
    [
      {
        guid: "link:cjt_1.xml",
        rawGuid: "",
        contentHash: "hash:cjt1",
        title: "Hujan Lebat di Jawa Timur",
        province: "Jawa Timur",
        description: "Waspada hujan petir.",
        link: "https://www.bmkg.go.id/alerts/nowcast/id/cjt_1.xml",
        pubDateMs: Date.now(),
      },
    ],
  );
  assert.equal(dispatched.nightlySent, 1);
  assert.deepEqual(
    sentPayloads.map((p) => p.jid),
    ["g-java@g.us"],
  );
  const nightlyContent = sentPayloads[0]?.content;
  assert.ok(Buffer.isBuffer(nightlyContent?.image));
  assert.equal(nightlyContent?.mimetype, "image/png");
  const nightlyCaption = String(nightlyContent?.caption ?? "");
  assert.match(nightlyCaption, /Peringatan cuaca aktif: 1 \(Jawa Timur\)/);
  assert.match(nightlyCaption, /Udara tidak sehat \(PM2\.5\): Sorong 68 µg\/m³/);
  assert.match(nightlyCaption, /https:\/\/www\.bmkg\.go\.id\/cuaca\/prakiraan-cuaca/);
  assert.match(nightlyCaption, /https:\/\/nowcasting\.bmkg\.go\.id\//);
  assert.match(nightlyCaption, /https:\/\/www\.bmkg\.go\.id\/cuaca\/satelit/);
  assert.match(nightlyCaption, /https:\/\/www\.bmkg\.go\.id\/kualitas-udara\/pm25/);
});

void test("BMKG-first current weather, rich forecast formatter helpers, and Sharp PNG weather cards", async () => {
  const bmkgFirstFetch = async (url: string) => {
    if (url.includes("www.bmkg.go.id/publik/cuaca/35.78.01.1001")) {
      return Response.json({
        lokasi: { provinsi: "Jawa Timur", timezone: "Asia/Jakarta" },
        data: [
          {
            cuaca: [
              [
                {
                  utc_datetime: "2026-12-22 12:00:00",
                  local_datetime: "2026-12-22 19:00:00",
                  t: 27,
                  hu: 86,
                  ws: 11,
                  weather_desc: "Hujan Ringan",
                },
              ],
            ],
          },
        ],
      });
    }
    return Response.json({
      timezone: "Asia/Jakarta",
      results: [{ name: "Palu", country: "Indonesia", latitude: -0.89, longitude: 119.87 }],
      current: {
        temperature_2m: 29.5,
        apparent_temperature: 32,
        relative_humidity_2m: 72,
        wind_speed_10m: 9,
        weather_code: 2,
      },
    });
  };

  const sbyCurrent = await fetchInfoCuaca(
    bmkgFirstFetch as never,
    new BoundedTtlCache(10, 1000),
    "Surabaya",
  );
  assert.equal(sbyCurrent.source, "BMKG");
  assert.equal(sbyCurrent.condition, "Hujan Ringan");
  assert.equal(sbyCurrent.observationTime, "19:00");

  const paluCurrent = await fetchInfoCuaca(
    bmkgFirstFetch as never,
    new BoundedTtlCache(10, 1000),
    "Palu",
  );
  assert.equal(paluCurrent.source, "Open-Meteo");

  const slots = [
    { timeLabel: "06:00", condition: "Cerah Berawan", tempC: 25, humidityPct: 84, windKmh: 8 },
    { timeLabel: "12:00", condition: "Hujan Sedang", tempC: 31, humidityPct: 74, windKmh: 18 },
    { timeLabel: "15:00", condition: "Hujan Petir", tempC: 28, humidityPct: 86, windKmh: 27 },
    { timeLabel: "19:00", condition: "Berawan", tempC: 26, humidityPct: 88, windKmh: 10 },
  ];
  assert.equal(extractRainWindow(slots), "12:00-15:00");
  assert.equal(extractFourDayPeriods(slots).length, 4);

  const sampleSummary = {
    locationName: "Surabaya <Test>",
    province: "Jawa Timur & Sekitar",
    targetDateKey: "2026-12-23",
    targetDateLabel: "Rabu, 23 Desember 2026",
    source: "BMKG" as const,
    minTempC: 25,
    maxTempC: 33,
    avgHumidityPct: 83,
    maxWindKmh: 27,
    dominantCondition: "Hujan Petir",
    slots,
  };
  assert.match(buildWeatherAdvice([sampleSummary]), /payung/i);
  assert.match(buildWeatherAdvice([sampleSummary]), /angin kencang/i);
  assert.match(buildWeatherAdvice([sampleSummary]), /minum air/i);

  const digest = formatNightlyForecastDigest("Rabu, 23 Desember 2026", [
    sampleSummary,
    {
      ...sampleSummary,
      locationName: "Denpasar",
      province: "Bali",
      dominantCondition: "Cerah",
      minTempC: 26,
      maxTempC: 31,
      maxWindKmh: 10,
      slots: [{ timeLabel: "06:00", condition: "Cerah", tempC: 26, humidityPct: 70, windKmh: 10 }],
    },
  ]);
  assert.match(digest, /\*Waspada Hujan \(1\):\*/);
  assert.match(digest, /\*Cerah \/ Berawan \(1\):\*/);
  assert.match(digest, /Rawan hujan: 12:00-15:00/);
  assert.doesNotMatch(digest, /[—–]/);

  const multiPng = await bmkgWeatherCardService.renderNightlyWeatherCard(
    "Rabu, 23 Desember 2026",
    [sampleSummary],
    { activeNowcastCount: 2 },
  );
  assert.deepEqual([...multiPng.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const multiMeta = await sharp(multiPng).metadata();
  assert.equal(multiMeta.width, 960);
  assert.ok((multiMeta.height ?? 0) > 350);

  const singlePng = await bmkgWeatherCardService.renderSingleCityWeatherCard(sampleSummary);
  assert.deepEqual([...singlePng.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const singleMeta = await sharp(singlePng).metadata();
  assert.equal(singleMeta.width, 880);
  assert.equal(singleMeta.height, 470);
});
