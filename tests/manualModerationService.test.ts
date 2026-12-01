import { test } from "node:test";
import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/minjibot_test";
process.env.COMMAND_PREFIX = ".";
process.env.SUPER_OWNER_JIDS = "628000000101@s.whatsapp.net";
process.env.SESSION_DIR = "./sessions-test";
process.env.TEMP_DIR = "./tmp-test";
process.env.LOG_LEVEL = "silent";
process.env.BOT_BROWSER_NAME = "MinjiBot Test";
process.env.RECONNECT_INITIAL_MS = "100";
process.env.RECONNECT_MAX_MS = "1000";
process.env.MAX_DOWNLOAD_FILE_MB = "50";
process.env.DOWNLOADER_BIN = "yt-dlp";
process.env.DOWNLOADER_TIMEOUT_MS = "300000";
process.env.HD_MAX_INPUT_MB = "7";
process.env.HD_AI_MAX_CONCURRENT_JOBS = "1";
process.env.TENANT_SESSION_TTL_DAYS = "7";
process.env.REMINDER_POLL_MS = "30000";
import { createManualModerationService, createMentionContext } from "./helpers/manualModeration.fixture";

void test("ManualModerationService kick rejects super owner target", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "628000000101@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  await assert.rejects(
    () => service.kick(createMentionContext(socket, "kick", "628000000101@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService kick rejects super owner target resolved from LID participant", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "111111@lid",
    targetPhoneJid: "628000000101@s.whatsapp.net",
    targetLid: "111111@lid",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  await assert.rejects(
    () => service.kick(createMentionContext(socket, "kick", "111111@lid")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService kick rejects tenant owner target from regular admin", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6282@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  await assert.rejects(
    () => service.kick(createMentionContext(socket, "kick", "6282@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService kick rejects tenant owner target from super owner", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "628000000101@s.whatsapp.net",
    targetJid: "6282@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  await assert.rejects(
    () => service.kick(createMentionContext(socket, "kick", "6282@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService kick rejects tenant owner target resolved from LID participant", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "222222@lid",
    targetPhoneJid: "6282@s.whatsapp.net",
    targetLid: "222222@lid",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  await assert.rejects(
    () => service.kick(createMentionContext(socket, "kick", "222222@lid")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService kick rejects bot target", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "999@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
  });

  await assert.rejects(
    () => service.kick(createMentionContext(socket, "kick", "999@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService kick removes regular user when allowed", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  const result = await service.kick(createMentionContext(socket, "kick", "6283@s.whatsapp.net"));

  assert.equal(result, "[ADMIN] User berhasil dikeluarkan dari grup.");
  assert.deepEqual(socket.actions, [{ action: "remove", participant: "6283@s.whatsapp.net" }]);
});

void test("ManualModerationService kick removes regular user when sender is super owner", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "628000000101@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.kick(createMentionContext(socket, "kick", "6283@s.whatsapp.net"));

  assert.equal(result, "[ADMIN] User berhasil dikeluarkan dari grup.");
  assert.deepEqual(socket.actions, [{ action: "remove", participant: "6283@s.whatsapp.net" }]);
});

void test("ManualModerationService kick removes regular user when sender is tenant owner", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6282@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.kick(createMentionContext(socket, "kick", "6283@s.whatsapp.net"));

  assert.equal(result, "[ADMIN] User berhasil dikeluarkan dari grup.");
  assert.deepEqual(socket.actions, [{ action: "remove", participant: "6283@s.whatsapp.net" }]);
});

void test("ManualModerationService kick removes regular admin when sender is super owner", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "628000000101@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.kick(createMentionContext(socket, "kick", "6283@s.whatsapp.net"));

  assert.equal(result, "[ADMIN] User berhasil dikeluarkan dari grup.");
  assert.deepEqual(socket.actions, [{ action: "remove", participant: "6283@s.whatsapp.net" }]);
});

void test("ManualModerationService kick removes regular admin when sender is tenant owner", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6282@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.kick(createMentionContext(socket, "kick", "6283@s.whatsapp.net"));

  assert.equal(result, "[ADMIN] User berhasil dikeluarkan dari grup.");
  assert.deepEqual(socket.actions, [{ action: "remove", participant: "6283@s.whatsapp.net" }]);
});
