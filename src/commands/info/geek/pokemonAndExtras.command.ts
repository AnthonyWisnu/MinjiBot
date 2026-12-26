import { geekNetworkService } from "../../../services/info/geekNetwork.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiBullet, uiHeader, uiSection, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { sendMediaOrText } from "./geekContext";

async function handlePokemon(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const query = context.argsText.trim();
  if (!query) {
    context.markFailed?.("rejected");
    await context.reply(uiUsage("POKEMON", ".pokemon <nama/id>", [".pokemon pikachu", ".pokemon 6"]));
    return;
  }
  try {
    const res = await geekNetworkService.lookupPokemon(query);
    const statLines = res.stats.map((s) => uiBullet(`${s.name.toUpperCase()}: *${String(s.value)}*`));
    const caption = [
      uiHeader(`POKEDEX #${String(res.id)}`),
      `Nama: *${res.name.toUpperCase()}*`,
      `Tipe: ${res.types.join(", ") || "-"}`,
      `Tinggi: ${res.heightM.toFixed(1)} m`,
      `Berat: ${res.weightKg.toFixed(1)} kg`,
      `Kemampuan: ${res.abilities.join(", ") || "-"}`,
      "",
      uiSection("Statistik Dasar"),
      ...statLines,
    ].join("\n");
    await sendMediaOrText(context, res.imageBuffer, caption);
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil data Pokemon."));
  }
}

async function handleGameGratis(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const res = await geekNetworkService.listFreeGames(context.args[0]);
    const lines = res.games.map(
      (g, idx) =>
        `${String(idx + 1)}. *${g.title}* (${g.genre})\n   Platform: ${g.platform} · ${g.publisher}\n   ${g.url}`,
    );
    await context.reply(
      [
        uiHeader(`GAME GRATIS (${res.platform.toUpperCase()})`),
        "",
        ...lines,
        "",
        "Filter: *.gamegratis pc* · *.gamegratis browser*",
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil daftar game gratis."));
  }
}

async function handleAnjing(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const res = await geekNetworkService.getRandomDog();
    await sendMediaOrText(
      context,
      res.imageBuffer,
      `${uiHeader("FOTO ANJING ACAK")}\nRas: *${res.breed}*`,
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil foto anjing."));
  }
}

async function handleHttpCat(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const code = context.args[0]?.trim();
  if (!code) {
    context.markFailed?.("rejected");
    await context.reply(uiUsage("HTTP CAT", ".httpcat <kode_http>", [".httpcat 404", ".httpcat 418"]));
    return;
  }
  try {
    const res = await geekNetworkService.getHttpCat(code);
    await sendMediaOrText(
      context,
      res.imageBuffer,
      `${uiHeader(`HTTP CAT ${String(res.code)}`)}\n${res.meaning}`,
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil gambar HTTP Cat."));
  }
}

async function handleCekIp(context: CommandContext): Promise<void> {
  if (!(await ensureMediaCommandAllowed(context))) return;
  const target = context.args[0]?.trim();
  if (!target) {
    context.markFailed?.("rejected");
    await context.reply(uiUsage("CEK IP", ".cekip <ip/domain>", [".cekip 8.8.8.8", ".cekip github.com"]));
    return;
  }
  try {
    const res = await geekNetworkService.lookupIpInfo(target);
    await context.reply(
      [
        uiHeader("CEK INFO IP PUBLIK"),
        `IP: *${res.ip}*`,
        `Lokasi: ${res.city}, ${res.region}, ${res.country}`,
        `ISP: ${res.isp}`,
        `Organisasi: ${res.org} (${res.asn})`,
        `Zona Waktu: ${res.timezone}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal memeriksa info IP."));
  }
}

export const pokemonAndExtrasCommands: CommandDefinition[] = [
  { name: "pokemon", execute: handlePokemon },
  { name: "gamegratis", aliases: ["freegame"], execute: handleGameGratis },
  { name: "anjing", aliases: ["dog"], execute: handleAnjing },
  { name: "httpcat", execute: handleHttpCat },
  { name: "cekip", aliases: ["ipinfo"], execute: handleCekIp },
];
