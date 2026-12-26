import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { normalizeBossFightId } from "../../../services/rpg/rpgCatalog";
import { rpgGroupInteractionService } from "../../../services/rpg/rpgGroupInteraction.service";
import { rpgInfiniteService } from "../../../services/rpg/rpgInfinite.service";
import type { BossFightId } from "../../../services/rpg/rpgState";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { sendEventBannerOrReply } from "../../../utils/eventBannerSender";
import { getBotCanonicalJids, normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader, uiQuickNav } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import {
  formatBossFightResultMessage,
  formatDungeonRaidMessage,
  formatSoloBossOverviewMessage,
} from "./bossAndPvp.formatter";
import { ensureActiveRpgGroup, resolveRpgSender, tagOf } from "./rpgInfiniteContext";

async function handleBossFight(context: CommandContext, bossId: BossFightId): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  try {
    const sender = await resolveRpgSender(context);
    const res = await rpgInfiniteService.fightBoss(context.chatJid, sender, bossId);
    await context.reply(formatBossFightResultMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melawan boss."));
  }
}

async function handleBossListOrFight(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const rawArg = (context.args[0] ?? "").trim().toLowerCase();
  if (rawArg && rawArg !== "list" && rawArg !== "info") {
    const mapped = normalizeBossFightId(rawArg);
    if (!mapped) {
      await context.reply(`Boss *${rawArg}* tidak dikenal! Ketik .fight untuk melihat daftar semua solo boss.`);
      return;
    }
    await handleBossFight(context, mapped);
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const overview = await rpgInfiniteService.getSoloBossOverview(context.chatJid, sender);
    await context.reply(formatSoloBossOverviewMessage(sender, overview), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memuat daftar solo boss."));
  }
}

async function handleDungeon(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  const sub = (context.args[0] ?? "").trim().toLowerCase();
  try {
    const sender = await resolveRpgSender(context);
    if (sub === "join" || sub === "gabung") {
      const lobby = await rpgGroupInteractionService.joinDungeonLobby(context.chatJid, sender);
      const list = lobby.players.map((p, idx) => `${String(idx + 1)}. ${tagOf(p)}`).join("\n");
      await context.reply(
        [
          uiHeader("LOBI DUNGEON CO-OP"),
          `${tagOf(sender)} bergabung ke tim raid.`,
          uiField("Anggota", `${String(lobby.players.length)}/4`),
          list,
          "Host ketik *.dungeon mulai* jika siap.",
        ].join("\n"),
        { mentions: lobby.players },
      );
      return;
    }
    if (sub === "batal" || sub === "keluar" || sub === "cancel") {
      rpgGroupInteractionService.cancelDungeonLobby(context.chatJid, sender);
      await context.reply("Lobby dungeon telah diperbarui/dibatalkan.");
      return;
    }
    if (sub === "mulai" || sub === "start") {
      const res = await rpgGroupInteractionService.startDungeonRaid(context.chatJid, sender);
      await context.reply(formatDungeonRaidMessage(res), { mentions: res.members.map((m) => m.userJid) });
      return;
    }
    const { created, lobby } = await rpgGroupInteractionService.createOrInspectDungeonLobby(context.chatJid, sender);
    const list = lobby.players.map((p, idx) => `${String(idx + 1)}. ${tagOf(p)}`).join("\n");
    await context.reply(
      [
        uiHeader(created ? "LOBI DUNGEON DIBUAT" : "LOBI DUNGEON AKTIF"),
        uiField("Host", tagOf(lobby.hostJid)),
        uiField("Anggota", `${String(lobby.players.length)}/4`),
        list,
        uiQuickNav([".dungeon join", ".dungeon mulai", ".dungeon batal"]),
      ].join("\n"),
      { mentions: lobby.players },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses dungeon."));
  }
}

async function handleAttack(context: CommandContext): Promise<void> {
  if (!(await ensureActiveRpgGroup(context))) return;
  let rawTarget: string | null = null;
  if (context.mentionedJids[0]) rawTarget = normalizeUserJid(context.mentionedJids[0]);
  else if (context.quoted?.participantJid) rawTarget = normalizeUserJid(context.quoted.participantJid);
  else if (context.args[0]) {
    const num = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(num)) rawTarget = normalizeUserJid(`${num}@s.whatsapp.net`);
  }
  if (!rawTarget) {
    await context.reply("Tag atau reply target yang mau diserang! Contoh: .serang @anggota");
    return;
  }

  try {
    const sender = await resolveRpgSender(context);
    const target = await identityResolverService.resolveCanonicalUserJid(context.socket, context.chatJid, rawTarget);
    if (getBotCanonicalJids(context.socket).has(target)) {
      await context.reply("Bot memakai armor kebal abadi, cari target member lain ya!");
      return;
    }
    const res = await rpgGroupInteractionService.attackPlayer(context.chatJid, sender, target);
    if (!res.success) {
      const failLines = [
        uiHeader("SERANGAN DITANGKIS"),
        `${tagOf(sender)} menyerang ${tagOf(target)}, tapi pertahanan lawan terlalu tebal.`,
        uiField("Power vs Defense", `${String(res.attackerPower)} vs ${String(res.defenderPower)}`),
        uiField("HP Kamu", `${String(res.attackerHpAfter)}/100 (serangan balik)`),
      ];
      if (res.attackerSentToUgd) {
        failLines.push(`Kamu tumbang terkena serangan balik dan masuk UGD ${String(res.ugdMinutes)} menit (*.bebasugd*).`);
      }
      if (res.failFinePaid && res.failFinePaid > 0n) {
        failLines.push(uiField("Denda Gagal (5%, Kas Negara)", `-${formatRupiah(res.failFinePaid)}`));
        failLines.push(uiBoldField("Dompet", formatRupiah(res.attackerMoney)));
      }
      await context.reply(failLines.join("\n"), { mentions: [sender, target] });
      return;
    }
    const statusTarget = res.sentToUgd
      ? `Korban tumbang dan masuk UGD ${String(res.ugdMinutes)} menit.`
      : res.victimProtectedByBpjs
        ? `Korban selamat dari UGD berkat *BPJS Sultan VIP* (HP distabilkan ${String(res.targetHpAfter)}/100).`
        : `Sisa HP Korban: ${String(res.targetHpAfter)}/100`;
    const caption = [
      uiHeader("SERANGAN BERHASIL"),
      `${tagOf(sender)} menyerang ${tagOf(target)} dan merampas dompetnya.`,
      uiField("Power vs Defense", `${String(res.attackerPower)} vs ${String(res.defenderPower)}`),
      uiField("Damage", `-${String(res.damageDealt)} HP`),
      uiBoldField("Rampasan", `+${formatRupiah(res.moneyLooted)}`),
      uiBoldField("Dompet", formatRupiah(res.attackerMoney)),
      statusTarget,
    ].join("\n");
    if (res.sentToUgd) {
      await sendEventBannerOrReply(context, {
        scene: "masuk_ugd", headline: "KORBAN MASUK UGD!", subjectName: target.split("@")[0] ?? "Korban",
        details: [`Damage Masuk: -${String(res.damageDealt)} HP`, `Dirawat UGD: ${String(res.ugdMinutes)} Menit`, `Dompet Dirampas: ${formatCompactRupiah(res.moneyLooted)}`],
        targetUserJid: target, caption, mentions: [sender, target],
      });
      return;
    }
    await context.reply(caption, { mentions: [sender, target] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menyerang target."));
  }
}

export const bossAndPvpCommands: CommandDefinition[] = [
  { name: "fight", aliases: ["bosslist", "soloboss"], execute: handleBossListOrFight },
  { name: "fightkucing", execute: (ctx) => handleBossFight(ctx, "kucing") },
  { name: "fightkyubi", execute: (ctx) => handleBossFight(ctx, "kyubi") },
  { name: "fightcentaur", execute: (ctx) => handleBossFight(ctx, "centaur") },
  { name: "fightgriffin", execute: (ctx) => handleBossFight(ctx, "griffin") },
  { name: "fightnaga", execute: (ctx) => handleBossFight(ctx, "naga") },
  { name: "fightphonix", aliases: ["fightphoenix", "fightponix"], execute: (ctx) => handleBossFight(ctx, "phonix") },
  { name: "fighttitan", execute: (ctx) => handleBossFight(ctx, "titan") },
  { name: "fightmonarch", execute: (ctx) => handleBossFight(ctx, "monarch") },
  { name: "fightoverlord", aliases: ["fightchronos"], execute: (ctx) => handleBossFight(ctx, "overlord") },
  { name: "fightwarden", aliases: ["fightchronowarden"], execute: (ctx) => handleBossFight(ctx, "chrono_warden") },
  { name: "fightsovereign", aliases: ["fightcelestialsovereign"], execute: (ctx) => handleBossFight(ctx, "celestial_sovereign") },
  { name: "dungeon", execute: handleDungeon },
  { name: "serang", aliases: ["membunuh"], execute: handleAttack },
];
