import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/minjibot_test";
process.env.COMMAND_PREFIX = ".";
process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
process.env.SESSION_DIR = "./sessions-test";
process.env.TEMP_DIR = "./tmp-test";
process.env.LOG_LEVEL = "silent";

import {
  SAFE_FALLBACK_WA_VERSION,
  compareWaVersion,
  parseDefaultsVersion,
  resetCachedWaVersionForTest,
  resolveWhatsAppWebVersion,
} from "../src/bot/waVersionResolver";

beforeEach(() => {
  resetCachedWaVersionForTest();
});

void test("resolveWhatsAppWebVersion prioritizes live WA Web version and populates cache", async () => {
  let baileysCalled = false;

  const first = await resolveWhatsAppWebVersion({
    fetchWaWeb: async () => ({ version: [2, 3000, 1057607588], isLatest: true }),
    fetchBaileys: async () => {
      baileysCalled = true;
      return { version: [2, 3000, 1056491763], isLatest: true };
    },
  });

  assert.deepEqual(first, {
    version: [2, 3000, 1057607588],
    isLatest: true,
    source: "wa-web",
  });
  assert.equal(baileysCalled, false);

  const cached = await resolveWhatsAppWebVersion({
    fetchWaWeb: async () => ({
      version: [2, 3000, 1043857760],
      isLatest: false,
      error: new Error("wa web temporary outage"),
    }),
    fetchBaileys: async () => ({
      version: [2, 3000, 1043857760],
      isLatest: false,
      error: new Error("404"),
    }),
    fetchMonorepoDefaults: async () => {
      throw new Error("network down");
    },
  });

  assert.deepEqual(cached, {
    version: [2, 3000, 1057607588],
    isLatest: false,
    source: "cache",
  });
});

void test("resolveWhatsAppWebVersion ignores stale isLatest=false response and uses monorepo fallback", async () => {
  const result = await resolveWhatsAppWebVersion({
    fetchWaWeb: async () => {
      throw new Error("sw.js blocked");
    },
    fetchBaileys: async () => ({
      version: [2, 3000, 1043857760],
      isLatest: false,
      error: new Error("Failed to fetch latest Baileys version: Not Found"),
    }),
    fetchMonorepoDefaults: async () =>
      [
        "import type { WAVersion } from '../Types'",
        "const version = [2, 3000, 1056491763]",
        "export const DEFAULT_ORIGIN = 'https://web.whatsapp.com'",
      ].join("\n"),
  });

  assert.deepEqual(result, {
    version: [2, 3000, 1056491763],
    isLatest: true,
    source: "baileys-monorepo",
  });
});

void test("resolveWhatsAppWebVersion uses SAFE_FALLBACK_WA_VERSION when defaultVersion is older", async () => {
  const result = await resolveWhatsAppWebVersion({
    timeoutMs: 25,
    defaultVersion: [2, 3000, 1043857760],
    fetchWaWeb: () => new Promise(() => undefined),
    fetchBaileys: async () => ({ version: [2, 3000, 1043857760], isLatest: false }),
    fetchMonorepoDefaults: async () => "invalid source without version",
  });

  assert.deepEqual(result, {
    version: SAFE_FALLBACK_WA_VERSION,
    isLatest: false,
    source: "fallback",
  });
});

void test("resolveWhatsAppWebVersion picks higher defaultVersion over static fallback when newer", async () => {
  const newerDefault: [number, number, number] = [2, 3000, 1099999999];
  const result = await resolveWhatsAppWebVersion({
    defaultVersion: newerDefault,
    fetchWaWeb: async () => ({ version: [2, 3000, 1043857760], isLatest: false }),
    fetchBaileys: async () => ({ version: [2, 3000, 1043857760], isLatest: false }),
    fetchMonorepoDefaults: async () => {
      throw new Error("offline");
    },
  });

  assert.deepEqual(result, {
    version: newerDefault,
    isLatest: false,
    source: "fallback",
  });
});

void test("parseDefaultsVersion & compareWaVersion parse and order tuples correctly", () => {
  assert.deepEqual(
    parseDefaultsVersion("\n\nconst version = [2, 3000, 1057607588]\n"),
    [2, 3000, 1057607588],
  );
  assert.equal(parseDefaultsVersion("no version here"), null);
  assert.ok(compareWaVersion([2, 3000, 1057607588], [2, 3000, 1043857760]) > 0);
  assert.equal(compareWaVersion([2, 3000, 1057607588], [2, 3000, 1057607588]), 0);
});
