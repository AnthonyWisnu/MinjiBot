import sharp from "sharp";

import { AppUserError } from "../../errors/appUserError";
import { mediaQueueService } from "../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../utils/imageSafety";
import { LruCache } from "../../utils/lruCache";
import { safeFetchExternal } from "../../utils/urlValidator";
import type { GeocodedLocation } from "./baileysNativeParsers.helper";

export {
  type CommandUxProfile,
  type EphemeralDurationSeconds,
  type GeocodedLocation,
  type ParsedEventInput,
  type PinDurationSeconds,
  type VCardPayload,
  buildOwnerVCard,
  buildVCard,
  classifyCommandUx,
  normalizeContactPhone,
  parseEphemeralDurationSeconds,
  parseEventCommandInput,
  parseEventDateTimeWib,
  parsePinDurationSeconds,
  sendLiveEditedText,
} from "./baileysNativeParsers.helper";

const NOMINATIM_USER_AGENT =
  "MinjiBot/2.0 (https://github.com/AnthonyWisnu/MinjiBot; non-commercial WhatsApp bot)";

export class BaileysNativeService {
  private readonly geoCache = new LruCache<string, GeocodedLocation>(100, 60 * 60 * 1000);

  constructor(private readonly fetchFn: typeof safeFetchExternal = safeFetchExternal) {}

  async geocodeLocation(rawQuery: string): Promise<GeocodedLocation> {
    const query = rawQuery.trim();
    if (!query || query.length < 2) {
      throw new AppUserError("Masukkan nama tempat atau kota. Contoh: *.lokasi Monas Jakarta*");
    }

    const cacheKey = query.toLowerCase();
    const cached = this.geoCache.get(cacheKey);
    if (cached) return cached;

    const resp = await this.fetchFn(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1&accept-language=id`,
      {
        allowedDomains: ["nominatim.openstreetmap.org"],
        headers: { Accept: "application/json", "User-Agent": NOMINATIM_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!resp.ok) {
      throw new AppUserError("Layanan pencarian lokasi sedang sibuk. Coba lagi sebentar ya.");
    }

    const rows = (await resp.json()) as {
      name?: string;
      display_name?: string;
      lat?: string;
      lon?: string;
    }[];
    const hit = rows[0];
    const lat = hit?.lat ? Number.parseFloat(hit.lat) : Number.NaN;
    const lon = hit?.lon ? Number.parseFloat(hit.lon) : Number.NaN;

    if (!hit || Number.isNaN(lat) || Number.isNaN(lon)) {
      throw new AppUserError(`Lokasi *${query}* tidak ditemukan di peta.`);
    }

    const rawName = hit.name?.trim() ?? "";
    const firstPart = hit.display_name?.split(",")[0]?.trim() ?? "";
    const displayName = rawName.length > 0 ? rawName : firstPart.length > 0 ? firstPart : query;
    const rawAddr = hit.display_name?.trim() ?? "";
    const result: GeocodedLocation = {
      name: displayName.slice(0, 80),
      address: (rawAddr.length > 0 ? rawAddr : displayName).slice(0, 220),
      latitude: lat,
      longitude: lon,
    };
    this.geoCache.set(cacheKey, result);
    return result;
  }

  async normalizeGroupPhotoBuffer(rawBuffer: Buffer): Promise<Buffer> {
    return mediaQueueService.imageComputeQueue.run(async () =>
      sharp(rawBuffer, { animated: false, limitInputPixels: MAX_SAFE_IMAGE_PIXELS })
        .rotate()
        .resize(640, 640, { fit: "cover" })
        .jpeg({ quality: 86, mozjpeg: true })
        .toBuffer(),
    );
  }
}

export const baileysNativeService = new BaileysNativeService();
