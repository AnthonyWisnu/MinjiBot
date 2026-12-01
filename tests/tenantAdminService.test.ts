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
import { createTenantAdminService, createContext, createTenantAdmin } from "./helpers/tenantAdmin.fixture";

void test("TenantAdminService addTenantAdmin normalizes private phone argument", async () => {
  const { service, socket, tenantGroup, repository } = await createTenantAdminService();

  const result = await service.addTenantAdmin(
    createContext(socket, tenantGroup, {
      isGroup: false,
      role: "TENANT_OWNER",
      senderJid: "6282000000000@s.whatsapp.net",
      args: ["081234567890"],
    }),
  );

  assert.equal(result.adminJid, "6281234567890@s.whatsapp.net");
  assert.deepEqual(
    repository.admins.map((admin) => admin.userJid),
    ["6281234567890@s.whatsapp.net"],
  );
});

void test("TenantAdminService addTenantAdmin rejects private chat without selected tenant", async () => {
  const { service, socket, tenantGroup } = await createTenantAdminService({
    currentTenant: null,
  });

  await assert.rejects(
    () =>
      service.addTenantAdmin(
        createContext(socket, tenantGroup, {
          isGroup: false,
          role: "TENANT_OWNER",
          senderJid: "6282000000000@s.whatsapp.net",
          args: ["081234567890"],
        }),
      ),
    /Belum ada tenant aktif dipilih/,
  );
});

void test("TenantAdminService addTenantAdmin allows tenant owner", async () => {
  const { service, socket, tenantGroup, repository } = await createTenantAdminService();

  const result = await service.addTenantAdmin(
    createContext(socket, tenantGroup, {
      role: "TENANT_OWNER",
      senderJid: "6282000000000@s.whatsapp.net",
      args: ["6281234567890"],
    }),
  );

  assert.equal(result.adminJid, "6281234567890@s.whatsapp.net");
  assert.equal(repository.admins.length, 1);
});

void test("TenantAdminService addTenantAdmin allows super owner", async () => {
  const { service, socket, tenantGroup, repository } = await createTenantAdminService();

  const result = await service.addTenantAdmin(
    createContext(socket, tenantGroup, {
      role: "SUPER_OWNER",
      senderJid: "628000000101@s.whatsapp.net",
      args: ["6281234567890"],
    }),
  );

  assert.equal(result.adminJid, "6281234567890@s.whatsapp.net");
  assert.equal(repository.admins.length, 1);
});

void test("TenantAdminService addTenantAdmin rejects tenant admin actor", async () => {
  const { service, socket, tenantGroup } = await createTenantAdminService();

  await assert.rejects(
    () =>
      service.addTenantAdmin(
        createContext(socket, tenantGroup, {
          role: "TENANT_ADMIN",
          senderJid: "6284000000000@s.whatsapp.net",
          args: ["6281234567890"],
        }),
      ),
    /tidak punya izin/,
  );
});

void test("TenantAdminService addTenantAdmin rejects tenant owner target", async () => {
  const { service, socket, tenantGroup } = await createTenantAdminService();

  await assert.rejects(
    () =>
      service.addTenantAdmin(
        createContext(socket, tenantGroup, {
          role: "SUPER_OWNER",
          senderJid: "628000000101@s.whatsapp.net",
          args: ["6282000000000"],
        }),
      ),
    /Tenant owner tidak dapat dijadikan tenant admin/,
  );
});

void test("TenantAdminService addTenantAdmin rejects super owner target", async () => {
  const { service, socket, tenantGroup } = await createTenantAdminService();

  await assert.rejects(
    () =>
      service.addTenantAdmin(
        createContext(socket, tenantGroup, {
          role: "TENANT_OWNER",
          senderJid: "6282000000000@s.whatsapp.net",
          args: ["628000000101"],
        }),
      ),
    /Super owner tidak dapat dijadikan tenant admin/,
  );
});

void test("TenantAdminService removeTenantAdmin removes existing tenant admin", async () => {
  const existingAdmin = createTenantAdmin("120@g.us", "6284000000000@s.whatsapp.net");
  const { service, socket, tenantGroup, repository } = await createTenantAdminService({
    admins: [existingAdmin],
  });

  const result = await service.removeTenantAdmin(
    createContext(socket, tenantGroup, {
      role: "TENANT_OWNER",
      senderJid: "6282000000000@s.whatsapp.net",
      args: ["6284000000000"],
    }),
  );

  assert.equal(result?.adminJid, "6284000000000@s.whatsapp.net");
  assert.equal(repository.admins.length, 0);
});

void test("TenantAdminService removeTenantAdmin returns null for non tenant admin", async () => {
  const { service, socket, tenantGroup } = await createTenantAdminService();

  const result = await service.removeTenantAdmin(
    createContext(socket, tenantGroup, {
      role: "TENANT_OWNER",
      senderJid: "6282000000000@s.whatsapp.net",
      args: ["6284000000000"],
    }),
  );

  assert.equal(result, null);
});

void test("TenantAdminService listTenantAdmins returns tenant admin list", async () => {
  const existingAdmin = createTenantAdmin("120@g.us", "6284000000000@s.whatsapp.net");
  const { service, socket, tenantGroup } = await createTenantAdminService({
    admins: [existingAdmin],
  });

  const result = await service.listTenantAdmins(
    createContext(socket, tenantGroup, {
      role: "TENANT_ADMIN",
      senderJid: "6284000000000@s.whatsapp.net",
    }),
  );

  assert.deepEqual(
    result.admins.map((admin) => admin.userJid),
    ["6284000000000@s.whatsapp.net"],
  );
});

void test("TenantAdminService addTenantAdmin stores phone JID from LID participant", async () => {
  const { service, socket, tenantGroup, repository } = await createTenantAdminService();

  const result = await service.addTenantAdmin(
    createContext(socket, tenantGroup, {
      role: "TENANT_OWNER",
      senderJid: "6282000000000@s.whatsapp.net",
      mentionedJids: ["111111@lid"],
    }),
  );

  assert.equal(result.adminJid, "6284000000000@s.whatsapp.net");
  assert.deepEqual(
    repository.admins.map((admin) => admin.userJid),
    ["6284000000000@s.whatsapp.net"],
  );
});
