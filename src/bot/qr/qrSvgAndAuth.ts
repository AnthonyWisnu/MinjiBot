import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

interface QrCodeMatrixInstance {
  addData(data: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}

type QrCodeConstructor = new (typeNumber: number, errorCorrectLevel: number) => QrCodeMatrixInstance;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const QRCodeLib = require("qrcode-terminal/vendor/QRCode") as QrCodeConstructor;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const QRErrorCorrectLevelLib = require("qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel") as {
  L: number;
};

const QR_QUIET_ZONE_MODULES = 4;

/**
 * Merender string data QR menjadi SVG hitam-putih kontras tinggi tanpa dependensi eksternal.
 */
export function renderQrSvg(data: string): string {
  const qr = new QRCodeLib(-1, QRErrorCorrectLevelLib.L);
  qr.addData(data);
  qr.make();

  const count = qr.getModuleCount();
  const totalSize = count + QR_QUIET_ZONE_MODULES * 2;
  const rects: string[] = [];

  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) {
        const x = col + QR_QUIET_ZONE_MODULES;
        const y = row + QR_QUIET_ZONE_MODULES;
        rects.push(`<rect x="${String(x)}" y="${String(y)}" width="1" height="1"/>`);
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(totalSize)} ${String(totalSize)}" shape-rendering="crispEdges" role="img" aria-label="WhatsApp Login QR Code">`,
    `<rect width="${String(totalSize)}" height="${String(totalSize)}" fill="#ffffff"/>`,
    `<g fill="#111827">${rects.join("")}</g>`,
    "</svg>",
  ].join("");
}

function hashTokenDigest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function isQrTokenValid(
  providedToken: string | null | undefined,
  expectedToken: string,
): boolean {
  if (!providedToken || providedToken.length === 0) {
    return false;
  }

  return timingSafeEqual(hashTokenDigest(providedToken), hashTokenDigest(expectedToken));
}

export function extractRequestToken(req: IncomingMessage, url: URL): string | null {
  const queryToken = url.searchParams.get("token");
  if (queryToken) return queryToken;

  const headerToken = req.headers["x-qr-token"];
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice("Bearer ".length).trim();
    if (bearer.length > 0) return bearer;
  }

  return null;
}
