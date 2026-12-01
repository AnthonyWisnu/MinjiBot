import {
  type BatchBuffRequest,
  BLACK_MARKET_CATALOG,
} from "../../../services/rpg/raidFarmBuffBounty.service";

export function parseBuffCountToken(raw: string | undefined): number | "all" | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "all" || normalized === "semua" || normalized === "max" || normalized === "maks") {
    return "all";
  }
  if (!/^\d+$/.test(normalized)) return null;
  const parsed = Number.parseInt(normalized, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseBuyBuffRequests(
  rawText: string,
): { requests: BatchBuffRequest[] } | { error: string } {
  const tokens = rawText
    .trim()
    .split(/[\s,]+/)
    .flatMap((part) => (part.includes(":") ? part.split(":") : [part]))
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);

  if (tokens.length === 0) {
    return { error: "empty" };
  }

  if (tokens[0] === "all" || tokens[0] === "semua") {
    const qtyToken = tokens[1];
    let qty = 1;
    if (qtyToken !== undefined) {
      if (!/^\d+$/.test(qtyToken)) {
        return { error: "Jumlah pembelian untuk `.belibuff all [jumlah]` harus berupa angka bulat positif." };
      }
      qty = Number.parseInt(qtyToken, 10);
      if (!Number.isInteger(qty) || qty <= 0) {
        return { error: "Jumlah pembelian harus berupa angka positif." };
      }
    }
    return {
      requests: BLACK_MARKET_CATALOG.map((b) => ({ buffId: b.id, quantity: qty })),
    };
  }

  const requests: BatchBuffRequest[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (/^-?\d+$/.test(token)) {
      return {
        error: `Urutan argumen salah di "${token}". Format multi-item: *.belibuff jamukuat 2 perisaibaja 2*`,
      };
    }

    let quantity = 1;
    const nextToken = tokens[i + 1];
    if (nextToken !== undefined && /^-?\d+$/.test(nextToken)) {
      const parsed = Number.parseInt(nextToken, 10);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return { error: "Jumlah pembelian harus berupa angka positif." };
      }
      quantity = parsed;
      i += 1;
    }
    requests.push({ buffId: token, quantity });
  }

  return { requests };
}

export function parseUseBuffArgs(
  args: readonly string[],
): { target: string; count: number | "all" } | { error: string } {
  const arg0 = (args[0] ?? "").trim().toLowerCase();
  const arg1 = (args[1] ?? "").trim().toLowerCase();
  if (!arg0) {
    return { error: "empty" };
  }

  let target = arg0;
  let count: number | "all" = 1;

  if (arg0 === "all" || arg0 === "semua") {
    target = "all";
    if (arg1) {
      const parsedCount = parseBuffCountToken(arg1);
      if (parsedCount === null) {
        return { error: "Jumlah pemakaian untuk *.gunakan all [jml|all]* harus angka positif atau 'all'." };
      }
      count = parsedCount;
    }
  } else {
    const countAsFirst = parseBuffCountToken(arg0);
    if (countAsFirst !== null && arg1) {
      target = arg1;
      count = countAsFirst;
    } else if (arg1) {
      const countAsSecond = parseBuffCountToken(arg1);
      if (countAsSecond === null) {
        return { error: "Jumlah pemakaian buff harus angka positif atau 'all'. Contoh: *.gunakan jamukuat 3*" };
      }
      count = countAsSecond;
    }
  }

  return { target, count };
}
