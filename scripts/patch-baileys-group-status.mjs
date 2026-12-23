import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const targetPath = path.join(
  process.cwd(),
  "node_modules",
  "@whiskeysockets",
  "baileys",
  "lib",
  "Socket",
  "messages-send.js",
);

const ORIGINAL_LINE = "const mediaType = getMediaType(message);";
const PATCHED_LINE =
  "const mediaType = getMediaType(message?.groupStatusMessageV2?.message || message?.groupStatusMessage?.message || message);";

if (!existsSync(targetPath)) {
  process.exit(0);
}

const source = readFileSync(targetPath, "utf8");
if (source.includes(PATCHED_LINE)) {
  process.exit(0);
}

if (!source.includes(ORIGINAL_LINE)) {
  console.warn(
    "[patch-baileys-group-status] Pattern tidak ditemukan (kemungkinan versi Baileys sudah berubah), dilewati.",
  );
  process.exit(0);
}

const updated = source.replace(ORIGINAL_LINE, PATCHED_LINE);
writeFileSync(targetPath, updated, "utf8");
console.log("[patch-baileys-group-status] Patch mediatype groupStatusMessageV2 diterapkan.");
