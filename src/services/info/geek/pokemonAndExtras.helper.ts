import { isIP } from "node:net";

import { AppUserError } from "../../../errors/appUserError";
import type { BoundedTtlCache } from "../../../utils/ttlCache";
import { isPrivateOrReservedIp } from "../../../utils/urlValidator";
import {
  type DogImageResult,
  type FreeGameEntry,
  type GeekNetTransport,
  HTTP_STATUS_MEANINGS,
  type HttpCatResult,
  type IpLookupResult,
  type PokemonResult,
} from "./geekNetwork.types";

type DnsLookupFn = (host: string) => Promise<{ address: string }>;

export async function lookupPokemonApi(
  transport: GeekNetTransport,
  rawQuery: string,
): Promise<PokemonResult> {
  const q = rawQuery
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
  if (!q)
    throw new AppUserError(
      "Masukkan nama atau nomor Pokedex. Contoh: .pokemon pikachu atau .pokemon 25",
    );

  try {
    const res = await transport.fetchWithTimeout(
      `https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(q)}`,
    );
    if (res.status === 404)
      throw new AppUserError(`Pokemon "${rawQuery}" tidak ditemukan. Periksa ejaan atau nomor Pokedex.`);
    if (!res.ok) throw new AppUserError("Layanan data Pokemon sedang sibuk saat ini.");

    const data = (await res.json()) as {
      id?: number;
      name?: string;
      height?: number;
      weight?: number;
      types?: { type?: { name?: string } }[];
      abilities?: { ability?: { name?: string } }[];
      stats?: { base_stat?: number; stat?: { name?: string } }[];
      sprites?: {
        front_default?: string | null;
        other?: { "official-artwork"?: { front_default?: string | null } };
      };
    };
    const spriteUrl =
      data.sprites?.other?.["official-artwork"]?.front_default ?? data.sprites?.front_default;

    return {
      id: data.id ?? 0,
      name: data.name ?? q,
      types: (data.types ?? []).map((t) => t.type?.name ?? "").filter((s) => s.length > 0),
      heightM: (data.height ?? 0) / 10,
      weightKg: (data.weight ?? 0) / 10,
      abilities: (data.abilities ?? [])
        .map((a) => a.ability?.name ?? "")
        .filter((s) => s.length > 0),
      stats: (data.stats ?? []).map((s) => ({
        name: s.stat?.name ?? "stat",
        value: s.base_stat ?? 0,
      })),
      imageBuffer: await transport.downloadImageSafe(spriteUrl),
    };
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan data Pokemon sedang sibuk. Coba lagi sebentar ya.");
  }
}

export async function listFreeGamesApi(
  transport: GeekNetTransport,
  gamesCache: BoundedTtlCache<FreeGameEntry[]>,
  rawPlatform?: string,
): Promise<{ platform: string; games: FreeGameEntry[] }> {
  const plat = (rawPlatform ?? "all").trim().toLowerCase();
  const normalized = plat === "pc" || plat === "browser" ? plat : "all";
  const cached = gamesCache.get(normalized);
  if (cached) return { platform: normalized, games: cached };

  try {
    const url =
      normalized === "all"
        ? "https://www.freetogame.com/api/games?sort-by=popularity"
        : `https://www.freetogame.com/api/games?platform=${normalized}&sort-by=popularity`;
    const res = await transport.fetchWithTimeout(url);
    if (!res.ok) throw new AppUserError("Gagal mengambil daftar game gratis saat ini.");

    const data = (await res.json()) as {
      title?: string;
      genre?: string;
      platform?: string;
      publisher?: string;
      game_url?: string;
    }[];
    const games: FreeGameEntry[] = data.slice(0, 8).map((g) => ({
      title: g.title ?? "Unknown",
      genre: g.genre ?? "-",
      platform: g.platform ?? normalized,
      publisher: g.publisher ?? "-",
      url: g.game_url ?? "",
    }));
    gamesCache.set(normalized, games);
    return { platform: normalized, games };
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan daftar game gratis sedang sibuk. Coba lagi sebentar ya.");
  }
}

export async function getRandomDogApi(transport: GeekNetTransport): Promise<DogImageResult> {
  try {
    const res = await transport.fetchWithTimeout("https://dog.ceo/api/breeds/image/random");
    if (!res.ok) throw new AppUserError("Gagal mengambil foto anjing lucu saat ini.");
    const data = (await res.json()) as { message?: string };
    const imageUrl = data.message ?? "";
    const imageBuffer = await transport.downloadImageSafe(imageUrl);
    if (!imageBuffer) throw new AppUserError("Gagal mengunduh foto anjing saat ini.");

    const breedMatch = /\/breeds\/([^/]+)\//.exec(imageUrl);
    const breed = (breedMatch?.[1] ?? "Random Dog")
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return { breed, imageBuffer };
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan foto anjing sedang sibuk. Coba lagi sebentar ya.");
  }
}

export async function getHttpCatApi(
  transport: GeekNetTransport,
  rawCode: string,
): Promise<HttpCatResult> {
  const code = Number.parseInt(rawCode.trim(), 10);
  if (!Number.isInteger(code) || code < 100 || code > 599) {
    throw new AppUserError("Masukkan kode status HTTP 3 digit (100-599). Contoh: .httpcat 404");
  }
  const imageBuffer = await transport.downloadImageSafe(`https://http.cat/${String(code)}.jpg`);
  if (!imageBuffer) {
    throw new AppUserError(
      `Kode HTTP ${String(code)} tidak memiliki kartu HTTP Cat. Coba: 200, 301, 400, 403, 404, 418, 429, 500, 503.`,
    );
  }
  return {
    code,
    meaning: HTTP_STATUS_MEANINGS[code] ?? `HTTP Status ${String(code)}`,
    imageBuffer,
  };
}

export async function lookupIpInfoApi(
  transport: GeekNetTransport,
  lookupFn: DnsLookupFn,
  ipCache: BoundedTtlCache<IpLookupResult>,
  rawTarget: string,
): Promise<IpLookupResult> {
  const stripped = rawTarget
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  const bracketIpv6 = /^\[([0-9a-f:.]+)\](?::\d+)?$/i.exec(stripped);
  const cleaned =
    bracketIpv6?.[1] ?? (isIP(stripped) !== 0 ? stripped : stripped.replace(/:\d+$/, ""));
  if (!cleaned)
    throw new AppUserError(
      "Masukkan IP publik atau domain. Contoh: .cekip 8.8.8.8 atau .cekip github.com",
    );

  let resolvedIp = cleaned;
  if (isIP(cleaned) !== 0) {
    if (isPrivateOrReservedIp(cleaned))
      throw new AppUserError("Alamat IP privat/lokal tidak diperbolehkan untuk dicek.");
  } else {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned) || cleaned === "localhost") {
      throw new AppUserError("Format IP atau domain tidak valid.");
    }
    try {
      resolvedIp = (await lookupFn(cleaned)).address;
    } catch {
      throw new AppUserError(`Alamat IP untuk domain "${cleaned}" tidak ditemukan.`);
    }
    if (isPrivateOrReservedIp(resolvedIp)) {
      throw new AppUserError(
        "Domain tersebut mengarah ke jaringan lokal/privat dan ditolak demi keamanan.",
      );
    }
  }

  const cached = ipCache.get(resolvedIp);
  if (cached) return cached;

  try {
    const res = await transport.fetchWithTimeout(
      `https://ipwho.is/${encodeURIComponent(resolvedIp)}`,
    );
    if (!res.ok) throw new AppUserError("Gagal mengambil info IP saat ini. Coba lagi sebentar.");
    const data = (await res.json()) as {
      success?: boolean;
      message?: string;
      ip?: string;
      country?: string;
      region?: string;
      city?: string;
      connection?: { asn?: number; org?: string; isp?: string };
      timezone?: { id?: string; utc?: string };
    };
    if (data.success === false)
      throw new AppUserError("Alamat IP tidak valid atau tidak dapat diperiksa.");

    const result: IpLookupResult = {
      ip: data.ip ?? resolvedIp,
      country: data.country ?? "-",
      region: data.region ?? "-",
      city: data.city ?? "-",
      isp: data.connection?.isp ?? "-",
      org: data.connection?.org ?? "-",
      asn: data.connection?.asn ? `AS${String(data.connection.asn)}` : "-",
      timezone: data.timezone?.id ? `${data.timezone.id} (${data.timezone.utc ?? ""})` : "-",
    };
    ipCache.set(resolvedIp, result);
    return result;
  } catch (error: unknown) {
    if (error instanceof AppUserError) throw error;
    throw new AppUserError("Layanan cek IP sedang sibuk. Coba lagi sebentar ya.");
  }
}
