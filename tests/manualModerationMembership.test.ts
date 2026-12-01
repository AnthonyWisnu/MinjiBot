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
import { createManualModerationService, createMentionContext, createArgsContext } from "./helpers/manualModeration.fixture";

void test("ManualModerationService add normalizes local Indonesian phone number", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  const result = await service.add(createArgsContext(socket, "add", ["081234567890"]));

  assert.equal(result, "[ADMIN] Nomor berhasil ditambahkan ke grup.");
  assert.deepEqual(socket.actions, [
    { action: "add", participant: "6281234567890@s.whatsapp.net" },
  ]);
});

void test("ManualModerationService add rejects empty number", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  await assert.rejects(() => service.add(createArgsContext(socket, "add", [])), /Nomor wajib/);
});

void test("ManualModerationService add rejects invalid number", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  await assert.rejects(
    () => service.add(createArgsContext(socket, "add", ["123"])),
    /Nomor tidak valid/,
  );
});

void test("ManualModerationService promote succeeds for regular user when allowed", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  const result = await service.promote(
    createMentionContext(socket, "promote", "6283@s.whatsapp.net"),
  );

  assert.equal(result, "[ADMIN] User berhasil dipromosikan menjadi admin.");
  assert.deepEqual(socket.actions, [{ action: "promote", participant: "6283@s.whatsapp.net" }]);
});

void test("ManualModerationService promote succeeds for tenant owner when target is not admin", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6282@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.promote(
    createMentionContext(socket, "promote", "6282@s.whatsapp.net"),
  );

  assert.equal(result, "[ADMIN] User berhasil dipromosikan menjadi admin.");
  assert.deepEqual(socket.actions, [{ action: "promote", participant: "6282@s.whatsapp.net" }]);
});

void test("ManualModerationService promote succeeds for super owner when target is not admin", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "628000000101@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.promote(
    createMentionContext(socket, "promote", "628000000101@s.whatsapp.net"),
  );

  assert.equal(result, "[ADMIN] User berhasil dipromosikan menjadi admin.");
  assert.deepEqual(socket.actions, [
    { action: "promote", participant: "628000000101@s.whatsapp.net" },
  ]);
});

void test("ManualModerationService promote rejects bot target", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "999@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  await assert.rejects(
    () => service.promote(createMentionContext(socket, "promote", "999@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
  assert.equal(socket.actions.length, 0);
});

void test("ManualModerationService promote rejects when bot is not admin", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    botIsAdmin: false,
    senderIsAdmin: true,
    targetIsAdmin: false,
  });

  await assert.rejects(
    () => service.promote(createMentionContext(socket, "promote", "6283@s.whatsapp.net")),
    /Bot harus menjadi admin/,
  );
});

void test("ManualModerationService demote rejects super owner target", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "628000000101@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
  });

  await assert.rejects(
    () => service.demote(createMentionContext(socket, "demote", "628000000101@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
});

void test("ManualModerationService demote rejects tenant owner from regular admin", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6281@s.whatsapp.net",
    targetJid: "6282@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  await assert.rejects(
    () => service.demote(createMentionContext(socket, "demote", "6282@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
});

void test("ManualModerationService demote rejects tenant owner from super owner", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "628000000101@s.whatsapp.net",
    targetJid: "6282@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  await assert.rejects(
    () => service.demote(createMentionContext(socket, "demote", "6282@s.whatsapp.net")),
    /Target adalah user yang dilindungi/,
  );
});

void test("ManualModerationService demote succeeds for regular admin when allowed", async () => {
  const { service, socket } = await createManualModerationService({
    senderJid: "6282@s.whatsapp.net",
    targetJid: "6283@s.whatsapp.net",
    senderIsAdmin: true,
    targetIsAdmin: true,
    tenantOwnerJid: "6282@s.whatsapp.net",
  });

  const result = await service.demote(
    createMentionContext(socket, "demote", "6283@s.whatsapp.net"),
  );

  assert.equal(result, "[ADMIN] User berhasil diturunkan dari admin.");
  assert.deepEqual(socket.actions, [{ action: "demote", participant: "6283@s.whatsapp.net" }]);
});
