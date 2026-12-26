import { teamWarService, WAR_DEFAULT_BET } from "../../../services/game/teamWar.service";
import type { CommandContext } from "../../../types/command";
import { formatRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { buildWarGuide, formatWarBoard } from "./teamWar.formatter";
import { isAdminOrOwner, resolveSender, tagOf } from "./teamWar.helpers";

async function handleWarCreate(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  let bet = WAR_DEFAULT_BET;
  const rawBet = context.args[1];
  if (rawBet) {
    const parsed = parsePositiveBigIntMoneyInput(rawBet);
    if (parsed === null) {
      await context.reply("Nominal taruhan tidak valid. Contoh: .war buat 50rb");
      return;
    }
    bet = parsed;
  }

  const session = await teamWarService.createLobby(groupJid, sender, bet);
  await context.reply(
    [
      uiHeader("LOBI PERANG TIM"),
      uiField("Host", `${tagOf(sender)} (Tim A)`),
      uiBoldField("Taruhan", `${formatRupiah(session.betPerPlayer)} / pemain`),
      "",
      formatWarBoard(session),
      "",
      "Ketik *.war join a* atau *.war join b* untuk bergabung.",
      "Host ketik *.war mulai* setelah kedua tim terisi.",
    ].join("\n"),
    { mentions: session.fighters.map((f) => f.userJid) },
  );
}

async function handleWarJoin(
  context: CommandContext,
  groupJid: string,
  sender: string,
  sub: string,
): Promise<void> {
  const teamArg =
    sub === "a" || sub === "b" ? sub : (context.args[1] ?? "").trim().toLowerCase();
  if (teamArg !== "a" && teamArg !== "b") {
    await context.reply("Pilih tim dengan benar: *.war join a* atau *.war join b*");
    return;
  }

  const session = await teamWarService.joinTeam(groupJid, sender, teamArg);
  await context.reply(
    [
      uiHeader(`PESERTA BARU TIM ${teamArg}`),
      `${tagOf(sender)} bergabung ke *Tim ${teamArg.toUpperCase()}*.`,
      "",
      formatWarBoard(session),
    ].join("\n"),
    { mentions: session.fighters.map((f) => f.userJid) },
  );
}

async function handleWarStart(
  context: CommandContext,
  groupJid: string,
  sender: string,
): Promise<void> {
  const session = teamWarService.startWar(groupJid, sender);
  await context.reply(
    [
      uiHeader("PERANG DIMULAI"),
      uiBoldField("Taruhan", `${formatRupiah(session.betPerPlayer)} / pemain`),
      "",
      formatWarBoard(session),
      "",
      "Serang lawan sekarang dengan *.attack @lawan* atau balas pesan lawan.",
    ].join("\n"),
    { mentions: session.fighters.map((f) => f.userJid) },
  );
}

async function handleWarStatus(context: CommandContext, groupJid: string): Promise<void> {
  const session = teamWarService.getSession(groupJid);
  if (!session) {
    await context.reply("Belum ada sesi perang aktif. Ketik *.war buat* untuk memulai!");
    return;
  }

  const phaseLabel = session.phase === "lobby" ? "Lobi" : "Berlangsung";
  await context.reply(
    [
      uiHeader("STATUS PERANG TIM"),
      uiBoldField("Fase", phaseLabel),
      uiField("Taruhan", formatRupiah(session.betPerPlayer)),
      "",
      formatWarBoard(session),
    ].join("\n"),
    { mentions: session.fighters.map((f) => f.userJid) },
  );
}

export async function handleWar(context: CommandContext): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perang Tim (.war) hanya bisa dimainkan di grup aktif.");
    return;
  }

  try {
    const sub = (context.args[0] ?? "").trim().toLowerCase();
    const groupJid = context.chatJid;

    if (!sub || sub === "help" || sub === "bantuan") {
      await context.reply(buildWarGuide());
      return;
    }

    const sender = await resolveSender(context);

    if (sub === "buat" || sub === "create" || sub === "new") {
      await handleWarCreate(context, groupJid, sender);
      return;
    }
    if (sub === "join" || sub === "gabung" || sub === "a" || sub === "b") {
      await handleWarJoin(context, groupJid, sender, sub);
      return;
    }
    if (sub === "mulai" || sub === "start") {
      await handleWarStart(context, groupJid, sender);
      return;
    }
    if (sub === "status") {
      await handleWarStatus(context, groupJid);
      return;
    }
    if (sub === "batal" || sub === "stop" || sub === "cancel") {
      const admin = await isAdminOrOwner(context);
      teamWarService.cancelWar(groupJid, sender, admin);
      await context.reply("Sesi perang tim berhasil dibatalkan.");
      return;
    }

    await context.reply(buildWarGuide());
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses perintah perang tim."));
  }
}
