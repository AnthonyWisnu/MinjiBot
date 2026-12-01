import { mkdir, readdir, rename } from "node:fs/promises";
import path from "node:path";

import { env } from "../config/env";
import { logger } from "../config/logger";
import { QrWebServer } from "./qrWebServer";

export async function startConfiguredQrWebServer(
  onResetSession: () => Promise<void>,
): Promise<QrWebServer | null> {
  if (!env.QR_WEB_ENABLED) {
    return null;
  }

  const server = new QrWebServer({
    host: env.QR_WEB_HOST,
    port: env.QR_WEB_PORT,
    token: env.QR_WEB_TOKEN,
    onResetSession,
  });

  try {
    const info = await server.start();
    logger.info(
      { host: info.host, port: info.port, pairingUrl: info.pairingUrl },
      "Portal Web QR Pairing aktif",
    );
    return server;
  } catch (error: unknown) {
    logger.error({ err: error }, "Gagal menjalankan Portal Web QR Pairing");
    return null;
  }
}

export async function archiveSessionDirectory(): Promise<void> {
  const sessionDir = path.resolve(env.SESSION_DIR);
  await mkdir(sessionDir, { recursive: true });
  const entries = await readdir(sessionDir);
  if (entries.length === 0) {
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const archiveDir = path.resolve(path.dirname(sessionDir), "backups", `sessions-reset-${timestamp}`);
  await mkdir(archiveDir, { recursive: true });

  for (const entry of entries) {
    await rename(path.join(sessionDir, entry), path.join(archiveDir, entry));
  }

  logger.info({ archiveDir, movedFiles: entries.length }, "Sesi WhatsApp lama diarsipkan");
}

export function getDisconnectStatusCode(error: Error | undefined): number | undefined {
  const maybeBoomError = error as Error & {
    output?: {
      statusCode?: unknown;
    };
  };
  const statusCode = maybeBoomError.output?.statusCode;
  return typeof statusCode === "number" ? statusCode : undefined;
}
