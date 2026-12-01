import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { logger } from "../config/logger";
import { PAIRING_HTML } from "./qr/qrHtmlTemplate";
import { extractRequestToken, isQrTokenValid, renderQrSvg } from "./qr/qrSvgAndAuth";

export { isQrTokenValid, renderQrSvg } from "./qr/qrSvgAndAuth";

export type QrPairingState = "connecting" | "waiting_qr" | "open" | "logged_out" | "closed";

export interface QrWebServerStatusSnapshot {
  state: QrPairingState;
  qrSvg: string | null;
  qrUpdatedAtMs: number | null;
  connectedJid: string | null;
  statusMessage: string;
}

export interface QrWebServerOptions {
  host: string;
  port: number;
  token?: string;
  onResetSession?: () => Promise<void>;
}

export class QrWebServer {
  readonly token: string;
  private server: Server | null = null;
  private state: QrPairingState = "connecting";
  private qrSvg: string | null = null;
  private qrUpdatedAtMs: number | null = null;
  private connectedJid: string | null = null;
  private statusMessage = "Menyiapkan koneksi WhatsApp...";
  private isResetting = false;

  constructor(private readonly options: QrWebServerOptions) {
    this.token =
      options.token && options.token.trim().length > 0
        ? options.token.trim()
        : randomBytes(24).toString("hex");
  }

  getSnapshot(): QrWebServerStatusSnapshot {
    return {
      state: this.state,
      qrSvg: this.state === "open" ? null : this.qrSvg,
      qrUpdatedAtMs: this.qrUpdatedAtMs,
      connectedJid: this.connectedJid,
      statusMessage: this.statusMessage,
    };
  }

  setConnecting(message = "Menghubungkan ke server WhatsApp..."): void {
    this.state = "connecting";
    this.connectedJid = null;
    this.qrSvg = null;
    this.qrUpdatedAtMs = null;
    this.statusMessage = message;
  }

  setQr(qrData: string): void {
    this.state = "waiting_qr";
    this.connectedJid = null;
    this.qrSvg = renderQrSvg(qrData);
    this.qrUpdatedAtMs = Date.now();
    this.statusMessage = "QR aktif siap di-scan dari WhatsApp HP";
  }

  setOpen(userJid?: string | null): void {
    this.state = "open";
    this.qrSvg = null;
    this.qrUpdatedAtMs = null;
    this.connectedJid = userJid ?? null;
    this.statusMessage = "Bot terhubung ke WhatsApp dan siap menerima perintah.";
  }

  setLoggedOut(message = "Sesi WhatsApp ter-logout (401). Silakan reset sesi untuk QR baru."): void {
    this.state = "logged_out";
    this.qrSvg = null;
    this.qrUpdatedAtMs = null;
    this.connectedJid = null;
    this.statusMessage = message;
  }

  setClosed(message = "Koneksi WhatsApp terputus, menjadwalkan reconnect..."): void {
    if (this.state === "logged_out") return;
    this.state = "closed";
    this.qrSvg = null;
    this.qrUpdatedAtMs = null;
    this.statusMessage = message;
  }

  async start(): Promise<{ host: string; port: number; pairingUrl: string }> {
    if (this.server) {
      return {
        host: this.options.host,
        port: this.options.port,
        pairingUrl: `http://${this.options.host}:${String(this.options.port)}/?token=${this.token}`,
      };
    }

    const server = createServer((req, res) => {
      void this.handleRequest(req, res).catch((error: unknown) => {
        logger.error({ err: error }, "Unhandled error pada QR Web Server");
        if (!res.headersSent) this.sendJson(res, 500, { error: "Internal Server Error" });
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.options.port, this.options.host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });

    this.server = server;
    const address = server.address();
    const resolvedPort = address && typeof address === "object" ? address.port : this.options.port;

    return {
      host: this.options.host,
      port: resolvedPort,
      pairingUrl: `http://${this.options.host}:${String(resolvedPort)}/?token=${this.token}`,
    };
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reqUrl = new URL(req.url ?? "/", `http://${this.options.host}:${String(this.options.port)}`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "GET" && reqUrl.pathname === "/health") {
      this.sendJson(res, 200, { ok: true, state: this.state });
      return;
    }

    if (!isQrTokenValid(extractRequestToken(req, reqUrl), this.token)) {
      this.sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:",
      });
      res.end(PAIRING_HTML);
      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/qr") {
      this.sendJson(res, 200, this.getSnapshot());
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/reset-session") {
      await this.handleResetSession(res);
      return;
    }

    this.sendJson(res, 404, { error: "Not Found" });
  }

  private async handleResetSession(res: ServerResponse): Promise<void> {
    if (!this.options.onResetSession) {
      this.sendJson(res, 501, { error: "Reset session tidak tersedia" });
      return;
    }
    if (this.isResetting) {
      this.sendJson(res, 409, { error: "Proses reset sesi sedang berjalan" });
      return;
    }
    this.isResetting = true;
    try {
      await this.options.onResetSession();
      this.sendJson(res, 202, { ok: true });
    } finally {
      this.isResetting = false;
    }
  }

  private sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
    res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  }
}
