import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { BufferJSON, type SignalKeyStore, type SignalRepositoryWithLIDStore } from "@whiskeysockets/baileys";

import {
  createGuardedSignalRepository,
  MAX_OPEN_SIGNAL_SESSIONS,
  MAX_STORED_SIGNAL_SESSIONS,
  pruneOversizedSessionFiles,
  pruneSerializedSessionRecord,
  wrapAuthKeysWithSessionPruner,
} from "../src/bot/authStateGuard";
import { createGuardedMsgRetryCounterCache } from "../src/bot/retryStormGuard";

function buildFakeSessionRecord(totalClosed: number, totalOpen = 1) {
  const _sessions: Record<string, unknown> = {};
  for (let i = 0; i < totalClosed; i++) {
    _sessions[`closed_${String(i)}`] = {
      registrationId: 2083039129,
      indexInfo: {
        closed: 1_700_000_000_000 + i * 1_000,
        used: 1_700_000_000_000 + i * 1_000,
        created: 1_700_000_000_000 + i * 1_000,
        baseKey: Buffer.from(`closed-${String(i).padStart(8, "0")}`),
      },
    };
  }
  for (let i = 0; i < totalOpen; i++) {
    _sessions[`open_${String(i)}`] = {
      registrationId: 2083039129,
      indexInfo: {
        closed: -1,
        used: 1_800_000_000_000 + i * 1_000,
        created: 1_800_000_000_000 + i * 1_000,
        baseKey: Buffer.from(`open-${String(i).padStart(8, "0")}`),
      },
    };
  }
  return { _sessions, version: "v1" };
}

void test("pruneSerializedSessionRecord caps bloated _sessions and keeps newest open & closed entries", () => {
  const bloated = buildFakeSessionRecord(150, 6);
  const { value, removedCount } = pruneSerializedSessionRecord(bloated);

  assert.equal(Object.keys(value._sessions).length, MAX_STORED_SIGNAL_SESSIONS);
  assert.equal(removedCount, 156 - MAX_STORED_SIGNAL_SESSIONS);

  const openKeys = Object.keys(value._sessions).filter((k) => k.startsWith("open_"));
  assert.equal(openKeys.length, MAX_OPEN_SIGNAL_SESSIONS);
  assert.ok("open_5" in value._sessions);
  assert.ok("closed_149" in value._sessions);
  assert.ok(!("closed_0" in value._sessions));
});

void test("pruneOversizedSessionFiles shrinks oversized session-*.json files cleanly at startup", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "minjibot-session-guard-"));
  try {
    const bloatedPath = path.join(dir, "session-233014894313725_1.73.json");
    const smallPath = path.join(dir, "session-111_1.0.json");
    const nonSessionPath = path.join(dir, "creds.json");

    const bloatedObj = buildFakeSessionRecord(800, 1);
    const bloatedText = JSON.stringify(bloatedObj, BufferJSON.replacer);
    await writeFile(bloatedPath, bloatedText, "utf8");
    await writeFile(smallPath, JSON.stringify(buildFakeSessionRecord(2, 1), BufferJSON.replacer), "utf8");
    await writeFile(nonSessionPath, "{\"registrationId\":155}", "utf8");

    const prunedCount = await pruneOversizedSessionFiles(dir);
    assert.equal(prunedCount, 1);

    const parsed = JSON.parse(await readFile(bloatedPath, "utf8"), BufferJSON.reviver) as {
      _sessions: Record<string, unknown>;
    };
    assert.equal(Object.keys(parsed._sessions).length, MAX_STORED_SIGNAL_SESSIONS);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

void test("wrapAuthKeysWithSessionPruner prunes session records on both get and set", async () => {
  let storedOnDisk: Record<string, unknown> = {
    "233014894313725_1.73": buildFakeSessionRecord(120, 1),
  };

  const mockStore: SignalKeyStore = {
    get: async (type, ids) => {
      if (type !== "session") return {} as never;
      const out: Record<string, unknown> = {};
      for (const id of ids) {
        if (storedOnDisk[id]) out[id] = storedOnDisk[id];
      }
      return out as never;
    },
    set: async (data) => {
      if (data.session) {
        for (const [k, v] of Object.entries(data.session)) {
          if (v === null) {
            delete storedOnDisk[k];
          } else {
            storedOnDisk[k] = v;
          }
        }
      }
    },
  };

  const wrapped = wrapAuthKeysWithSessionPruner(mockStore);
  const fetched = await wrapped.get("session", ["233014894313725_1.73"]);
  const gotRecord = fetched["233014894313725_1.73"] as unknown as { _sessions: Record<string, unknown> };
  assert.equal(Object.keys(gotRecord._sessions).length, MAX_STORED_SIGNAL_SESSIONS);

  await wrapped.set({
    session: {
      "555_1.2": buildFakeSessionRecord(95, 1) as never,
      "empty_del": null,
    },
  });
  const saved = storedOnDisk["555_1.2"] as { _sessions: Record<string, unknown> };
  assert.equal(Object.keys(saved._sessions).length, MAX_STORED_SIGNAL_SESSIONS);
  assert.equal(storedOnDisk["empty_del"], undefined);
});

void test("createGuardedSignalRepository throttles redundant same-regId injectE2ESession storms while allowing regId changes", async () => {
  let injectCount = 0;
  let activeRegId = 2083039129;
  let nowMs = 1_796_260_000_000;

  const baseFactory = () =>
    ({
      injectE2ESession: async ({ session }: { session: { registrationId: number } }) => {
        injectCount += 1;
        activeRegId = session.registrationId;
      },
      getSessionInfo: async () => ({
        baseKey: new Uint8Array([1, 2, 3]),
        registrationId: activeRegId,
      }),
    }) as unknown as SignalRepositoryWithLIDStore;

  const guardedFactory = createGuardedSignalRepository(baseFactory as never, () => nowMs);
  const repo = guardedFactory({} as never, {} as never);
  const dummySession = {
    registrationId: 2083039129,
    identityKey: Buffer.alloc(33, 1),
    signedPreKey: { keyId: 1, publicKey: Buffer.alloc(33, 2), signature: Buffer.alloc(64, 3) },
    preKey: { keyId: 2, publicKey: Buffer.alloc(33, 4) },
  };

  for (let i = 0; i < 10; i++) {
    await repo.injectE2ESession({ jid: "233014894313725:73@lid", session: dummySession });
  }
  assert.equal(injectCount, 4);

  // Legitimate registrationId change bypasses throttle immediately
  await repo.injectE2ESession({
    jid: "233014894313725:73@lid",
    session: { ...dummySession, registrationId: 999999 },
  });
  assert.equal(injectCount, 5);

  // Window reset after 61 seconds allows normal injection again
  nowMs += 61_000;
  await repo.injectE2ESession({
    jid: "233014894313725:73@lid",
    session: { ...dummySession, registrationId: 999999 },
  });
  assert.equal(injectCount, 6);
});

void test("createGuardedMsgRetryCounterCache suppresses per-device retry storms while preserving normal keys", () => {
  let nowMs = 1_796_265_000_000;
  const cache = createGuardedMsgRetryCounterCache(() => nowMs, 4);

  cache.set("MSG_EXIST:111@s.whatsapp.net", 2);
  assert.equal(cache.get<number>("MSG_EXIST:111@s.whatsapp.net"), 2);

  for (let i = 1; i <= 4; i++) {
    assert.equal(cache.get(`BURST_${String(i)}:233014894313725:73@lid`), undefined);
  }
  assert.equal(cache.get("BURST_5:233014894313725:73@lid"), 999);
  assert.equal(cache.get("BURST_6:233014894313725:73@lid"), 999);

  // Other devices remain completely unaffected
  assert.equal(cache.get("OTHER_1:628111@s.whatsapp.net"), undefined);

  // Rolling window resets cleanly after 61 seconds
  nowMs += 61_000;
  assert.equal(cache.get("BURST_AFTER:233014894313725:73@lid"), undefined);
});
