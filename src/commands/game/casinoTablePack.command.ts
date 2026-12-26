import { casinoPackService } from "../../services/game/casinoPack.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { sendEventBannerOrReply } from "../../utils/eventBannerSender";
import { uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import {
  ensureCasinoGroup,
  resolveCasinoBetArg,
  resolveCasinoSender,
} from "./casinoPack.helpers";

async function handleDice(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const sender = await resolveCasinoSender(context);
    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[0]);
    if (bet === null) {
      await context.reply(uiUsage("ADU DADU", ".dadu <taruhan|all>", [".dadu 25rb", ".dadu all"]));
      return;
    }
    await context.reply(await casinoPackService.playDice(context.chatJid, sender, bet));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses dadu."));
  }
}

async function handleCoinflip(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const pickRaw = (context.args[0] ?? "").trim().toLowerCase();
    const pick =
      pickRaw === "gambar" || pickRaw === "head" || pickRaw === "kepala"
        ? "gambar"
        : pickRaw === "angka" || pickRaw === "tail" || pickRaw === "ekor"
          ? "angka"
          : null;
    if (!pick) {
      await context.reply(
        uiUsage("LEMPAR KOIN", ".koin <gambar|angka> [taruhan]", [".koin gambar 25rb", ".koin angka 50rb"]),
      );
      return;
    }
    const sender = await resolveCasinoSender(context);
    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[1]);
    if (bet === null) {
      await context.reply("Nominal taruhan tidak valid.");
      return;
    }
    await context.reply(await casinoPackService.playCoinflip(context.chatJid, sender, pick, bet));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses koin."));
  }
}

async function handleTebakDadu(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const guess = Number.parseInt(context.args[0] ?? "", 10);
    if (!Number.isInteger(guess)) {
      await context.reply(uiUsage("TEBAK DADU", ".tebakdadu <1-6> [taruhan]", [".tebakdadu 6 25rb"]));
      return;
    }
    const sender = await resolveCasinoSender(context);
    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[1]);
    if (bet === null) {
      await context.reply("Nominal taruhan tidak valid.");
      return;
    }
    await context.reply(await casinoPackService.playGuessDie(context.chatJid, sender, guess, bet));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses tebak dadu."));
  }
}

async function handleRoulette(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const choice = context.args[0]?.trim() ?? "";
    if (!choice) {
      await context.reply(
        uiUsage("ROULETTE", ".roulette <merah|hitam|hijau|genap|ganjil|0-36> [taruhan]", [
          ".roulette merah 50rb",
          ".roulette 7 25rb",
        ]),
      );
      return;
    }
    const sender = await resolveCasinoSender(context);
    const bet = await resolveCasinoBetArg(context.chatJid, sender, context.args[1]);
    if (bet === null) {
      await context.reply("Nominal taruhan tidak valid.");
      return;
    }
    await context.reply(await casinoPackService.playRoulette(context.chatJid, sender, choice, bet));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses roulette."));
  }
}

async function handleRussian(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const sender = await resolveCasinoSender(context);
    const out = await casinoPackService.playRussianRoulette(context.chatJid, sender);
    if (out.includes("UGD") || out.includes("DOR")) {
      const push = context.message.pushName?.trim();
      const playerName = push && push.length > 0 ? push : (sender.split("@")[0] ?? "Pemain");
      await sendEventBannerOrReply(context, {
        scene: "masuk_ugd",
        headline: "DOR! MASUK UGD!",
        subjectName: playerName,
        details: [
          "Peluru Russian Roulette Meledak!",
          "Dirawat di UGD 5 Menit",
          "Bebas cepat: .bebasugd",
        ],
        targetUserJid: sender,
        avatarAltJids: context.senderAltJids,
        caption: out,
        mentions: [sender],
      });
      return;
    }
    await context.reply(out);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses Russian Roulette."));
  }
}

async function handleSpin(context: CommandContext): Promise<void> {
  if (!(await ensureCasinoGroup(context))) return;
  try {
    const sender = await resolveCasinoSender(context);
    await context.reply(await casinoPackService.playDailySpin(context.chatJid, sender));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memutar roda keberuntungan."));
  }
}

export const casinoTablePackCommands: CommandDefinition[] = [
  { name: "dadu", execute: handleDice },
  { name: "koin", aliases: ["coinflip"], execute: handleCoinflip },
  { name: "roulette", execute: handleRoulette },
  { name: "tebakdadu", execute: handleTebakDadu },
  { name: "russian", execute: handleRussian },
  { name: "spin", aliases: ["wheel"], execute: handleSpin },
];
