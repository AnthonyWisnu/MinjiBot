import { TenantStatus, type TenantGroup } from "@prisma/client";

import { roleGuard } from "../../guards/roleGuard";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { avatarService } from "../../services/media/avatar.service";
import { eventBannerService } from "../../services/media/eventBanner.service";
import {
  cryptoMarketService,
  MAX_CRYPTO_PORTFOLIO_VALUE,
  MAX_CRYPTO_UNITS_PER_TX,
} from "../../services/rpg/cryptoMarket.service";
import { formatSellTaxTierLabel } from "../../services/rpg/dynamicMarket.engine";
import { duelService } from "../../services/rpg/duel.service";
import {
  BANSOS_POVERTY_BONUS,
  rpgEconomyService,
  TOP_WEALTH_TAX_MAX_PERCENT,
  TOP_WEALTH_TAX_MIN_PERCENT,
  type CooldownSummary,
  type RpgJobType,
} from "../../services/rpg/rpgEconomy.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import {
  absBigInt,
  formatCompactRupiah,
  formatRemainingDuration,
  formatRupiah,
  parseBigIntAmountOrAll,
  parsePositiveBigIntMoneyInput,
} from "../../utils/currency";
import { sendEventBannerOrReply } from "../../utils/eventBannerSender";
import { getIdentityCandidateJids, isBotUserJid, normalizeUserJid } from "../../utils/jid";
import { formatUserSafeError } from "../../utils/userSafeError";

async function ensureActiveGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

async function resolveCanonicalSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

async function resolveTargetMemberJid(context: CommandContext): Promise<string | null> {
  let rawTarget: string | null = null;
  if (context.mentionedJids.length > 0 && context.mentionedJids[0]) {
    rawTarget = normalizeUserJid(context.mentionedJids[0]);
  } else if (context.quoted?.participantJid) {
    rawTarget = normalizeUserJid(context.quoted.participantJid);
  } else if (context.args[0]) {
    const raw = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(raw)) {
      rawTarget = normalizeUserJid(`${raw}@s.whatsapp.net`);
    }
  }

  if (!rawTarget) {
    return null;
  }

  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawTarget,
  );
}

function phoneTag(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

async function handleJob(context: CommandContext, jobType: RpgJobType): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const result = await rpgEconomyService.runJob(context.chatJid, senderJid, jobType);
    const header = result.isRare
      ? `*─── [ ${result.title} • RARE! ] ───*`
      : `*─── [ ${result.title} ] ───*`;

    await context.reply(
      [
        header,
        "",
        `${phoneTag(senderJid)} ${result.story}.`,
        "",
        `• Pendapatan  : +${formatRupiah(result.moneyGained)}`,
        `• XP Didapat  : +${String(result.xpGained)} XP`,
        `• Uang Dompet : ${formatRupiah(result.currentMoney)}`,
      ].join("\n"),
      { mentions: [senderJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menjalankan aktivitas RPG."));
  }
}

async function handleCorruption(context: CommandContext, mega: boolean): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await rpgEconomyService.runCorruption(context.chatJid, senderJid, mega);
    const title = mega ? "MEGAKORUPSI GRUP" : "KORUPSI KAS GRUP";

    if (res.success) {
      const darkLootParts: string[] = [];
      if (res.crateGained) {
        darkLootParts.push(`+1 *${res.crateGained}* crate`);
      }
      if (res.itemsGained && res.itemsGained.length > 0) {
        for (const item of res.itemsGained) {
          darkLootParts.push(`+${String(item.qty)} ${item.label}`);
        }
      }
      await context.reply(
        [
          `*─── [ ${title} BERHASIL ] ───*`,
          "",
          `${phoneTag(senderJid)} ${res.story}`,
          "",
          `• Hasil Korupsi : +${formatRupiah(res.amountDelta)}`,
          `• XP Didapat    : +${String(res.xpGained)} XP`,
          ...(darkLootParts.length > 0 ? [`• Barang Gelap  : ${darkLootParts.join(" · ")}`] : []),
          ...(res.perkNote ? [`• Bonus Sindikat: ${res.perkNote}`] : []),
          `• Dompetmu      : ${formatRupiah(res.currentMoney)}`,
          `• Sisa Kas Grup : ${formatRupiah(res.treasuryBalance)}`,
        ].join("\n"),
        { mentions: [senderJid] },
      );
      return;
    }

    const ottCaption = [
      `*─── [ OTT KPK GRUP ] ───*`,
      "",
      `${phoneTag(senderJid)} ${res.story}`,
      "",
      `• Denda Disita  : -${formatRupiah(absBigInt(res.amountDelta))}${res.lawyerDiscounted ? " _(Diskon -35% Pengacara)_" : ""}`,
      `• Masa Tahanan  : ${String(res.jailMinutes)} menit`,
      `• XP Pelajaran  : +${String(res.xpGained)} XP`,
      ...(res.perkNote ? [`• Bantuan Pet   : ${res.perkNote}`] : []),
      `• Sisa Dompet   : ${formatRupiah(res.currentMoney)}`,
      `• Kas Negara    : ${formatRupiah(res.treasuryBalance)}`,
      "",
      "_Pakai .bebaspenjara atau asuransi Pengacara untuk langsung bebas!_",
    ].join("\n");

    const pushOffender = context.message.pushName?.trim();
    const offenderName =
      pushOffender && pushOffender.length > 0 ? pushOffender : (senderJid.split("@")[0] ?? "Tersangka");
    await sendEventBannerOrReply(context, {
      scene: "kpk_ott",
      headline: mega ? "OTT MEGAKORUPSI!" : "DITANGKAP KPK!",
      subjectName: offenderName,
      details: [
        `Denda Disita: -${formatCompactRupiah(absBigInt(res.amountDelta))}`,
        `Tahanan Penjara: ${String(res.jailMinutes)} Menit`,
        `Sisa Dompet: ${formatCompactRupiah(res.currentMoney)}`,
      ],
      targetUserJid: senderJid,
      avatarAltJids: context.senderAltJids,
      caption: ottCaption,
      mentions: [senderJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses aksi korupsi."));
  }
}

function parseTaxPercent(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/%$/, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isInteger(parsed)) return null;
  return parsed;
}

async function sendTopTaxBroadcastToGroup(
  context: CommandContext,
  targetGroupJid: string,
  options: {
    percent: number;
    totalCollected: bigint;
    taxedCount: number;
    topUserJid: string;
    caption: string;
    mentions: string[];
  },
): Promise<void> {
  const sendOpts = targetGroupJid === context.chatJid ? { quoted: context.message } : undefined;
  try {
    const avatarBuffer = await avatarService
      .getAvatarWithFallback(context.socket, options.topUserJid, [])
      .catch(() => null);
    const imageBuffer = await eventBannerService.renderEventBanner({
      scene: "istana_presiden",
      headline: "PAJAK SULTAN TOP 10!",
      subjectName: `TARIF ${String(options.percent)}% KEKAYAAN`,
      details: [
        `Total Terkumpul: ${formatCompactRupiah(options.totalCollected)}`,
        `Terkena: ${String(options.taxedCount)} Sultan (Dompet + ATM)`,
      ],
      avatarBuffer,
    });
    await context.socket.sendMessage(
      targetGroupJid,
      {
        image: imageBuffer,
        caption: options.caption,
        mentions: options.mentions,
      },
      sendOpts,
    );
    return;
  } catch {
    // Fallback halus ke teks jika pengiriman gambar gagal
  }

  await context.socket.sendMessage(
    targetGroupJid,
    { text: options.caption, mentions: options.mentions },
    sendOpts,
  );
}

export async function handleTopWealthTax(context: CommandContext): Promise<void> {
  const senderCandidates = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  const canonicalSender = context.isGroup
    ? await resolveCanonicalSender(context)
    : normalizeUserJid(context.senderUserJid);
  if (canonicalSender && !senderCandidates.includes(canonicalSender)) {
    senderCandidates.push(canonicalSender);
  }

  const isSuperOwner =
    context.role === "SUPER_OWNER" || senderCandidates.some((jid) => roleGuard.isSuperOwner(jid));

  let tenantCode: string | null = null;
  let percent: number | null = null;

  if (!context.isGroup) {
    if (context.args.length < 2) {
      await context.reply(
        `Format: *.pajak <kode grup> <persen>* atau *.pajaktop <kode grup> <persen>*\nRentang pajak: ${String(TOP_WEALTH_TAX_MIN_PERCENT)}% - ${String(TOP_WEALTH_TAX_MAX_PERCENT)}%\nContoh: *.pajak GRP01 15*`,
      );
      return;
    }
    tenantCode = (context.args[0] ?? "").trim().toUpperCase();
    percent = parseTaxPercent(context.args[1]);
  } else if (context.args.length === 1) {
    percent = parseTaxPercent(context.args[0]);
  } else if (context.args.length >= 2) {
    const secondAsPct = parseTaxPercent(context.args[1]);
    if (secondAsPct !== null) {
      tenantCode = (context.args[0] ?? "").trim().toUpperCase();
      percent = secondAsPct;
    } else {
      percent = parseTaxPercent(context.args[0]);
    }
  } else {
    await context.reply(
      `Format: *.pajaktop <persen>* (di grup) atau *.pajaktop <kode grup> <persen>*\nRentang pajak: ${String(TOP_WEALTH_TAX_MIN_PERCENT)}% - ${String(TOP_WEALTH_TAX_MAX_PERCENT)}%\nContoh: *.pajaktop 15*`,
    );
    return;
  }

  if (
    percent === null ||
    percent < TOP_WEALTH_TAX_MIN_PERCENT ||
    percent > TOP_WEALTH_TAX_MAX_PERCENT
  ) {
    await context.reply(
      `Persentase pajak harus bilangan bulat antara *${String(TOP_WEALTH_TAX_MIN_PERCENT)}%* sampai *${String(TOP_WEALTH_TAX_MAX_PERCENT)}%*.\nContoh: *.pajaktop 15*`,
    );
    return;
  }

  let targetTenant: TenantGroup | null = null;
  if (tenantCode) {
    targetTenant = await rpgEconomyService.resolveTenantGroup(tenantCode);
    if (!targetTenant) {
      await context.reply(`Grup dengan kode "${tenantCode}" tidak ditemukan.`);
      return;
    }
  } else {
    targetTenant =
      context.tenantGroup ?? (await rpgEconomyService.resolveTenantGroup(context.chatJid));
    if (!targetTenant) {
      await context.reply("Grup ini belum terdaftar sebagai tenant aktif.");
      return;
    }
  }

  const normalizedOwner = targetTenant.ownerJid ? normalizeUserJid(targetTenant.ownerJid) : "";
  const isTargetTenantOwner =
    (targetTenant.groupJid === context.chatJid && context.role === "TENANT_OWNER") ||
    (normalizedOwner.length > 0 &&
      senderCandidates.some((jid) => normalizeUserJid(jid) === normalizedOwner));

  if (!isSuperOwner && !isTargetTenantOwner) {
    await context.reply(
      "Perintah pajak kekayaan Top 10 hanya dapat digunakan oleh Super Owner atau Owner Grup.",
    );
    return;
  }

  if (
    targetTenant.status === TenantStatus.REMOVED ||
    targetTenant.status === TenantStatus.BLOCKED ||
    targetTenant.isBlocked
  ) {
    await context.reply("Grup target tidak aktif / sedang diblokir.");
    return;
  }

  try {
    const res = await rpgEconomyService.collectTopWealthTax(
      targetTenant.groupJid,
      percent,
      canonicalSender || context.senderUserJid,
    );

    const mentions = res.taxedMembers.map((m) => m.userJid);
    const memberLines = res.taxedMembers.map((m) => {
      const breakdownParts: string[] = [];
      if (m.walletTax > 0n) breakdownParts.push(`Dompet ${formatCompactRupiah(m.walletTax)}`);
      if (m.bankTax > 0n) breakdownParts.push(`ATM ${formatCompactRupiah(m.bankTax)}`);
      if (m.depositoTax > 0n) breakdownParts.push(`Deposito ${formatCompactRupiah(m.depositoTax)}`);
      const detail = breakdownParts.length > 0 ? ` (${breakdownParts.join(" + ")})` : "";
      return `${String(m.rank)}. ${phoneTag(m.userJid)} : *-${formatCompactRupiah(m.totalTax)}*${detail}`;
    });

    const groupName = targetTenant.name ?? targetTenant.tenantCode;
    const broadcastCaption = [
      "*── [ PAJAK SULTAN TOP 10 NET WORTH ] ──*",
      `Grup  : ${groupName}`,
      `Tarif : *${String(res.percent)}%* (Dompet + Bank + Deposito, tembus asuransi)`,
      "",
      "*Daftar Sultan Terkena Pajak:*",
      ...memberLines,
      "",
      `Total Terkumpul : *${formatRupiah(res.totalCollected)}*`,
      `Kas Negara Baru : ${formatRupiah(res.treasuryBalance)}`,
    ].join("\n");

    const topUserJid = res.taxedMembers[0]?.userJid ?? canonicalSender;
    await sendTopTaxBroadcastToGroup(context, targetTenant.groupJid, {
      percent: res.percent,
      totalCollected: res.totalCollected,
      taxedCount: res.taxedMembers.length,
      topUserJid,
      caption: broadcastCaption,
      mentions,
    });

    if (!context.isGroup || targetTenant.groupJid !== context.chatJid) {
      await context.reply(
        [
          "*── [ PAJAK TOP 10 TERKIRIM ] ──*",
          `Grup Target     : ${groupName} (${targetTenant.tenantCode})`,
          `Tarif Pajak     : ${String(res.percent)}%`,
          `Jumlah Sultan   : ${String(res.taxedMembers.length)} member ditag di grup`,
          `Total Terkumpul : *${formatRupiah(res.totalCollected)}*`,
          `Kas Negara Baru : ${formatRupiah(res.treasuryBalance)}`,
        ].join("\n"),
      );
    }
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses pajak Top 10."));
  }
}

async function handleTax(context: CommandContext): Promise<void> {
  // Private chat (.pajak <kode> <persen>) selalu diarahkan ke Pajak Top 10 Owner/Super Owner
  if (!context.isGroup) {
    await handleTopWealthTax(context);
    return;
  }

  // Di dalam grup: jika tanpa @mention/reply & argumen berbentuk persentase / <kode> <persen> -> Pajak Top 10
  const hasExplicitTarget =
    context.mentionedJids.length > 0 || Boolean(context.quoted?.participantJid);
  if (!hasExplicitTarget && context.args.length > 0) {
    const firstPct = parseTaxPercent(context.args[0]);
    const secondPct = parseTaxPercent(context.args[1]);
    const looksLikeSinglePct = context.args.length === 1 && firstPct !== null && firstPct <= 100;
    const looksLikeCodeAndPct =
      context.args.length >= 2 && secondPct !== null && !/^\d{8,15}$/.test(context.args[0] ?? "");
    if (looksLikeSinglePct || looksLikeCodeAndPct) {
      await handleTopWealthTax(context);
      return;
    }
  }

  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const targetJid = await resolveTargetMemberJid(context);
    if (!targetJid) {
      const treasury = await rpgEconomyService.getGroupTreasury(context.chatJid);
      await context.reply(
        [
          "╭─〔 KAS NEGARA GRUP 〕─╮",
          `│ Saldo : *${formatCompactRupiah(treasury)}*`,
          `│ Exact : ${formatRupiah(treasury)}`,
          "╰──────────────────────╯",
          "",
          "*Perintah Cepat:*",
          "• `.pajak @user` — Tarik pajak sultan",
          "• `.bansos` — Klaim bantuan sosial",
          "• `.korupsi` — Tilap kas (awas KPK!)",
          "• `.sedekah <uang>` — Donasi ke kas",
        ].join("\n"),
      );
      return;
    }

    const senderJid = await resolveCanonicalSender(context);
    if (
      isBotUserJid(
        context.socket,
        context.mentionedJids[0],
        context.quoted?.participantJid,
        targetJid,
      )
    ) {
      await context.reply("Bot bebas pajak ya, cari member sultan lain!");
      return;
    }

    const res = await rpgEconomyService.collectTax(context.chatJid, senderJid, targetJid);
    if (!res.success) {
      await context.reply(
        [
          "*─── [ PENAGIHAN PAJAK GAGAL ] ───*",
          "",
          `${phoneTag(targetJid)} ${res.story}`,
        ].join("\n"),
        { mentions: [senderJid, targetJid] },
      );
      return;
    }

    await context.reply(
      [
        "*─── [ TARIK PAJAK SULTAN ] ───*",
        "",
        `Petugas ${phoneTag(senderJid)} memajaki ${phoneTag(targetJid)}!`,
        res.story,
        "",
        `• Total Pajak     : ${formatRupiah(res.taxCollected)}`,
        `• Insentif Kamu   : +${formatRupiah(res.collectorShare)}`,
        `• Masuk Kas Grup  : +${formatRupiah(res.treasuryShare)}`,
        `• Saldo Kas Grup  : ${formatRupiah(res.treasuryBalance)}`,
      ].join("\n"),
      { mentions: [senderJid, targetJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses pajak."));
  }
}

async function handleRob(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const targetJid = await resolveTargetMemberJid(context);
    if (!targetJid) {
      await context.reply("Tag atau reply target yang mau dimailing.\nContoh: .maling @user");
      return;
    }

    const senderJid = await resolveCanonicalSender(context);
    if (
      isBotUserJid(
        context.socket,
        context.mentionedJids[0],
        context.quoted?.participantJid,
        targetJid,
      )
    ) {
      await context.reply("Dompet bot dijaga CCTV 24 jam, tidak bisa dimailing!");
      return;
    }

    const res = await rpgEconomyService.robMember(context.chatJid, senderJid, targetJid);
    if (res.success) {
      await context.reply(
        [
          "*─── [ AKSI MALING SUKSES ] ───*",
          "",
          `${phoneTag(senderJid)} menyikat dompet ${phoneTag(targetJid)}!`,
          res.story,
          "",
          `• Uang Dicuri     : +${formatRupiah(res.amountMoved)}`,
          `• Dompet Maling   : ${formatRupiah(res.thiefMoney)}`,
          `• Dompet Korban   : ${formatRupiah(res.victimMoney)}`,
          "",
          "_Tips: Simpan uangmu di .atm agar aman dari maling!_",
        ].join("\n"),
        { mentions: [senderJid, targetJid] },
      );
      return;
    }

    const arrestCaption = [
      "*─── [ MALING KETANGKAP RONDA ] ───*",
      "",
      `${phoneTag(senderJid)} gagal merampok ${phoneTag(targetJid)}!`,
      res.story,
      "",
      `• Denda Dibayar : -${formatRupiah(res.amountMoved)}`,
      `• Masa Tahanan  : ${String(res.jailMinutes)} menit`,
      `• Sisa Dompet   : ${formatRupiah(res.thiefMoney)}`,
    ].join("\n");

    const pushThief = context.message.pushName?.trim();
    const thiefName =
      pushThief && pushThief.length > 0 ? pushThief : (senderJid.split("@")[0] ?? "Pelaku");
    await sendEventBannerOrReply(context, {
      scene: "penjara_ronda",
      headline: "MALING DITANGKAP!",
      subjectName: thiefName,
      details: [
        `Denda Ronda: -${formatCompactRupiah(res.amountMoved)}`,
        `Masuk Sel: ${String(res.jailMinutes)} Menit`,
        "Bebas cepat: .bebaspenjara",
      ],
      targetUserJid: senderJid,
      avatarAltJids: context.senderAltJids,
      caption: arrestCaption,
      mentions: [senderJid, targetJid],
    });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses aksi maling."));
  }
}

async function handleBansos(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await rpgEconomyService.claimBansos(context.chatJid, senderJid);
    const notes: string[] = [];
    if (res.povertyBonus) {
      notes.push(`Dapat tambahan subsidi warga dompet tipis (+${formatRupiah(BANSOS_POVERTY_BONUS)})!`);
    }
    if (res.wasSkimmed) {
      notes.push("Aduh! Dananya sempat disunat oknum jadi cair setengah saja.");
    }

    await context.reply(
      [
        "*─── [ BANTUAN SOSIAL GRUP ] ───*",
        "",
        `${phoneTag(senderJid)} mencairkan dana bansos!`,
        ...notes,
        "",
        `• Bansos Diterima : +${formatRupiah(res.moneyGained)}`,
        `• Dompet saat ini : ${formatRupiah(res.currentMoney)}`,
        `• Sisa Kas Grup   : ${formatRupiah(res.treasuryBalance)}`,
      ].join("\n"),
      { mentions: [senderJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencairkan bansos."));
  }
}

async function handleCasino(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const parsedBet = parseBigIntAmountOrAll(context.args[0]);
  if (parsedBet === null) {
    await context.reply(
      "Format salah.\nGunakan: .casino <jumlah|all>\nContoh: .casino 500k atau .judi 2jt",
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await rpgEconomyService.playCasino(context.chatJid, senderJid, parsedBet);
    const pSum = res.playerDice[0] + res.playerDice[1];
    const dSum = res.dealerDice[0] + res.dealerDice[1];

    const verdict =
      res.outcome === "jackpot"
        ? `JACKPOT DOUBLE 6! Profit +${formatRupiah(res.netDelta)}`
        : res.outcome === "win"
          ? `MENANG! Profit +${formatRupiah(res.netDelta)}`
          : res.outcome === "draw"
            ? "SERI! Uang taruhan kembali utuh."
            : `KALAH! Taruhan hangus -${formatRupiah(absBigInt(res.netDelta))}`;

    const casinoCaption = [
      "*─── [ MINJI CASINO ] ───*",
      "",
      `• Dadu Kamu   : [${String(res.playerDice[0])}] + [${String(res.playerDice[1])}] = *${String(pSum)}*`,
      `• Dadu Bandar : [${String(res.dealerDice[0])}] + [${String(res.dealerDice[1])}] = *${String(dSum)}*`,
      "",
      `*${verdict}*`,
      `• XP Didapat  : +${String(res.xpGained)} XP`,
      `• Dompetmu    : ${formatRupiah(res.currentMoney)}`,
    ].join("\n");

    if (res.outcome === "jackpot") {
      const pushWinner = context.message.pushName?.trim();
      const winnerName =
        pushWinner && pushWinner.length > 0 ? pushWinner : (senderJid.split("@")[0] ?? "Sultan");
      await sendEventBannerOrReply(context, {
        scene: "jackpot_sultan",
        headline: "JACKPOT DOUBLE 6!",
        subjectName: winnerName,
        details: [
          `Profit: +${formatCompactRupiah(res.netDelta)}`,
          `Dompet: ${formatCompactRupiah(res.currentMoney)}`,
          `Bonus XP: +${String(res.xpGained)} XP`,
        ],
        targetUserJid: senderJid,
        avatarAltJids: context.senderAltJids,
        caption: casinoCaption,
        mentions: [senderJid],
      });
      return;
    }

    await context.reply(casinoCaption);
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal bermain casino."));
  }
}

async function handleDuel(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const firstArg = (context.args[0] ?? "").toLowerCase();
  if (firstArg === "terima" || firstArg === "acc" || firstArg === "accept") {
    await handleAcceptDuel(context);
    return;
  }
  if (firstArg === "tolak" || firstArg === "batal" || firstArg === "cancel") {
    await handleRejectDuel(context);
    return;
  }

  const targetJid = await resolveTargetMemberJid(context);
  const rawBetArg =
    context.mentionedJids.length > 0
      ? context.args.find((a) => !a.startsWith("@"))
      : context.quoted?.participantJid
        ? context.args[0]
        : context.args[1];
  const betAmount = parsePositiveBigIntMoneyInput(rawBetArg);

  if (!targetJid || betAmount === null) {
    await context.reply(
      "Format salah.\nGunakan: .duel @user <taruhan>\nContoh: .duel @user 1jt\nTerima duel: .terimaduel | Tolak: .tolakduel",
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    if (
      isBotUserJid(
        context.socket,
        context.mentionedJids[0],
        context.quoted?.participantJid,
        targetJid,
      )
    ) {
      await context.reply("Tidak bisa duel melawan bot. Gunakan .casino untuk melawan bandar!");
      return;
    }

    const pending = await duelService.createChallenge(
      context.chatJid,
      senderJid,
      targetJid,
      betAmount,
    );

    await context.reply(
      [
        "*─── [ TANTANGAN DUEL PVP ] ───*",
        "",
        `${phoneTag(pending.challengerJid)} menantang ${phoneTag(pending.opponentJid)} duel taruhan!`,
        `• Taruhan : ${formatRupiah(pending.betAmount)} (Total pot: ${formatRupiah(pending.betAmount * 2n)})`,
        `• Waktu   : 3 menit`,
        "",
        `${phoneTag(pending.opponentJid)} ketik *.terimaduel* untuk menerima atau *.tolakduel* untuk menolak!`,
      ].join("\n"),
      { mentions: [pending.challengerJid, pending.opponentJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat tantangan duel."));
  }
}

async function handleAcceptDuel(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const res = await duelService.acceptChallenge(context.chatJid, senderJid);

    await context.reply(
      [
        "*─── [ HASIL DUEL PVP ] ───*",
        "",
        `• ${phoneTag(res.challengerJid)} : kekuatan *${String(res.challengerRoll)}*`,
        `• ${phoneTag(res.opponentJid)} : kekuatan *${String(res.opponentRoll)}*`,
        "",
        `PEMENANG: ${phoneTag(res.winnerJid)} (+${formatRupiah(res.betAmount)} & +${String(res.winnerXpGained ?? 60)} XP)!`,
        `KALAH: ${phoneTag(res.loserJid)} (-${formatRupiah(res.betAmount)} & +${String(res.loserXpGained ?? 20)} XP)`,
        "",
        `• Dompet Pemenang : ${formatRupiah(res.winnerMoney)}`,
      ].join("\n"),
      { mentions: [res.challengerJid, res.opponentJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menerima tantangan duel."));
  }
}

async function handleRejectDuel(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const cancelled = duelService.rejectChallenge(context.chatJid, senderJid);
    await context.reply(
      `Tantangan duel antara ${phoneTag(cancelled.challengerJid)} dan ${phoneTag(cancelled.opponentJid)} dibatalkan.`,
      { mentions: [cancelled.challengerJid, cancelled.opponentJid] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membatalkan duel."));
  }
}

async function handleCrypto(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const sub = (context.args[0] ?? "market").toLowerCase();

  try {
    const senderJid = await resolveCanonicalSender(context);

    if (sub === "market" || sub === "harga" || sub === "list") {
      const overview = cryptoMarketService.getMarketOverview();
      const coinLines = overview.quotes.map((q, idx) => {
        const trend = q.changePercent > 0 ? "▲" : q.changePercent < 0 ? "▼" : "•";
        const sign = q.changePercent > 0 ? "+" : "";
        const shockTag = q.shocked === "pump" ? " 🔥 PUMP" : q.shocked === "crash" ? " 📉 CRASH" : "";
        return [
          `*${String(idx + 1)}. ${q.symbol}* — ${q.name}${shockTag}`,
          `  └ ${trend} *${formatCompactRupiah(q.price)}* (${sign}${String(q.changePercent)}%)`,
        ].join("\n");
      });
      await context.reply(
        [
          "╭─〔 PASAR KRIPTO GRUP 〕─╮",
          "│ Status      : 🟢 BUKA 24 JAM",
          `│ Update Acak : ${formatRemainingDuration(overview.nextRefreshMs)} lagi`,
          `│ Biaya Beli  : ${String(overview.buyFeePercent)}% · Maks ${String(MAX_CRYPTO_UNITS_PER_TX)}/beli (Posisi ${formatCompactRupiah(MAX_CRYPTO_PORTFOLIO_VALUE)})`,
          `│ Pajak Jual  : <3j: 12% · 3-8j: 5% · >=8j: ${String(overview.sellTaxPercent)}% (+10% Profit)`,
          "╰────────────────────────╯",
          "",
          ...coinLines,
          "",
          "*Perintah Cepat:*",
          "• `.crypto buy <koin> <unit>`",
          "• `.crypto sell <koin> <unit|all>`",
          "• `.crypto portofolio`",
        ].join("\n"),
      );
      return;
    }

    if (sub === "portofolio" || sub === "porto" || sub === "aset" || sub === "wallet") {
      const portfolio = await cryptoMarketService.getPortfolio(context.chatJid, senderJid);
      const holdingLines =
        portfolio.items.length > 0
          ? portfolio.items.map((item, idx) => {
              const trend = item.changePercent > 0 ? "▲" : item.changePercent < 0 ? "▼" : "•";
              const sign = item.changePercent > 0 ? "+" : "";
              return [
                `*${String(idx + 1)}. ${item.symbol}* (${String(item.units)} unit)`,
                `  ├ Harga : ${formatCompactRupiah(item.unitPrice)} (${trend} ${sign}${String(item.changePercent)}%)`,
                `  └ Nilai : *${formatCompactRupiah(item.marketValue)}*`,
              ].join("\n");
            })
          : ["  _Belum punya koin. Cek `.crypto market`!_"];

      await context.reply(
        [
          "╭─〔 PORTOFOLIO KRIPTO 〕─╮",
          `│ Nilai Kripto : *${formatCompactRupiah(portfolio.totalValue)}*`,
          `│ Dompet       : *${formatCompactRupiah(portfolio.moneyBalance)}*`,
          "╰────────────────────────╯",
          "",
          "*Kepemilikan Koin:*",
          ...holdingLines,
          "",
          "*Perintah Cepat:*",
          "• `.crypto market` | `.crypto sell <koin> all`",
        ].join("\n"),
      );
      return;
    }

    if (sub === "buy" || sub === "beli") {
      const symbol = context.args[1];
      const rawUnits = context.args[2];
      const units = rawUnits ? Number.parseInt(rawUnits, 10) : NaN;
      if (!symbol || !Number.isInteger(units) || units <= 0) {
        await context.reply("Format salah.\nGunakan: .crypto buy <koin> <unit>\nContoh: .crypto buy DOGE 5");
        return;
      }

      const trade = await cryptoMarketService.buyCrypto(context.chatJid, senderJid, symbol, units);
      await context.reply(
        [
          "*─── [ BELI KRIPTO BERHASIL ] ───*",
          "",
          `• Koin        : ${trade.symbol} (${trade.coinName})`,
          `• Dibeli      : ${String(trade.units)} unit @ ${formatRupiah(trade.unitPrice)}`,
          `• Nilai Koin  : ${formatRupiah(trade.grossMoney)}`,
          `• Biaya Bursa : +${formatRupiah(trade.feeAmount)} (1% ke Kas Grup)`,
          `• Total Bayar : ${formatRupiah(trade.totalMoney)}`,
          `• Kepemilikan : ${String(trade.newHolding)} ${trade.symbol}`,
          `• Sisa Dompet : ${formatRupiah(trade.currentMoney)}`,
        ].join("\n"),
      );
      return;
    }

    if (sub === "sell" || sub === "jual") {
      const symbol = context.args[1];
      const rawUnits = (context.args[2] ?? "").toLowerCase();
      if (!symbol || !rawUnits) {
        await context.reply(
          "Format salah.\nGunakan: .crypto sell <koin> <unit|all>\nContoh: .crypto sell MINJI all",
        );
        return;
      }

      const unitsOrAll =
        rawUnits === "all" || rawUnits === "semua" ? "all" : Number.parseInt(rawUnits, 10);
      if (unitsOrAll !== "all" && (!Number.isInteger(unitsOrAll) || unitsOrAll <= 0)) {
        await context.reply("Jumlah unit jual harus bilangan bulat positif atau 'all'.");
        return;
      }

      const trade = await cryptoMarketService.sellCrypto(
        context.chatJid,
        senderJid,
        symbol,
        unitsOrAll,
      );
      const exchangeFee = trade.exchangeFee ?? trade.feeAmount;
      const capitalGainTax = trade.capitalGainTax ?? 0n;
      const taxTierLabel = formatSellTaxTierLabel(trade.sellTaxBps, trade.sellTaxTier);
      const pnlLine =
        trade.realizedPnl !== undefined && trade.realizedPnl !== null
          ? [
              `• Laba/Rugi     : ${trade.realizedPnl >= 0n ? `+${formatRupiah(trade.realizedPnl)}` : formatRupiah(trade.realizedPnl)}`,
            ]
          : [];
      await context.reply(
        [
          "*─── [ JUAL KRIPTO BERHASIL ] ───*",
          "",
          `• Koin          : ${trade.symbol} (${trade.coinName})`,
          `• Dijual        : ${String(trade.units)} unit @ ${formatRupiah(trade.unitPrice)}`,
          `• Nilai Kotor   : ${formatRupiah(trade.grossMoney)}`,
          `• Pajak Bursa   : -${formatRupiah(exchangeFee)} (${taxTierLabel} ke Kas Grup)`,
          ...(capitalGainTax > 0n
            ? [`• Pajak Laba    : -${formatRupiah(capitalGainTax)} (10% profit ke Kas Grup)`]
            : []),
          `• Hasil Cair    : +${formatRupiah(trade.totalMoney)}`,
          ...pnlLine,
          `• Sisa Koin     : ${String(trade.newHolding)} ${trade.symbol}`,
          `• Dompetmu      : ${formatRupiah(trade.currentMoney)}`,
        ].join("\n"),
      );
      return;
    }

    await context.reply(
      "Perintah kripto:\n• .crypto market\n• .crypto buy <koin> <unit>\n• .crypto sell <koin> <unit|all>\n• .crypto portofolio",
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses transaksi kripto."));
  }
}

function formatCooldownBadge(durationMs: number, durationLabel?: string): string {
  if (durationLabel) {
    return durationLabel;
  }
  return durationMs > 0 ? formatRemainingDuration(durationMs) : "Dinamis";
}

async function resolveOptionalTargetUser(
  context: CommandContext,
  fallbackUserJid: string,
): Promise<string> {
  const rawTarget = context.mentionedJids[0] ?? context.quoted?.participantJid;
  if (!rawTarget) {
    return fallbackUserJid;
  }
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawTarget,
  );
}

async function handleCooldown(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const targetJid = await resolveOptionalTargetUser(context, senderJid);
    const summary = await rpgEconomyService.getCooldownSummary(context.chatJid, targetJid);
    const activeCds = summary.entries.filter((e) => e.remainingMs > 0);
    const readyCds = summary.entries.filter((e) => e.remainingMs <= 0);
    const targetTag = `@${targetJid.split("@")[0] ?? targetJid}`;

    const headerLines = [
      "╭─〔 STATUS COOLDOWN LENGKAP 〕─╮",
      `│ Member   : ${targetTag}`,
      `│ Total    : *${String(summary.entries.length)}* fitur`,
      `│ Siap     : *${String(readyCds.length)}* fitur`,
      `│ Cooldown : *${String(activeCds.length)}* fitur`,
    ];

    if (summary.jailedRemainingMs > 0) {
      headerLines.push(
        `│ Penjara  : *${formatRemainingDuration(summary.jailedRemainingMs)}* (\`.bebaspenjara\`)`,
      );
    }
    if (summary.ugdRemainingMs > 0) {
      headerLines.push(`│ UGD      : *${formatRemainingDuration(summary.ugdRemainingMs)}* (\`.bebasugd\`)`);
    }
    if (summary.expedition) {
      const expText = summary.expedition.ready
        ? `*${summary.expedition.petLabel}* siap \`.ekspedisipet klaim\`!`
        : `${summary.expedition.petLabel} (${formatRemainingDuration(summary.expedition.remainingMs)})`;
      headerLines.push(`│ Ekspedisi: ${expText}`);
    }
    if (summary.farmSummary) {
      const farmText =
        summary.farmSummary.readyCount > 0
          ? `*${String(summary.farmSummary.readyCount)}/${String(summary.farmSummary.plantedCount)}* petak siap panen!`
          : `Panen dalam *${formatRemainingDuration(summary.farmSummary.nextReadyRemainingMs)}*`;
      headerLines.push(`│ Ladang   : ${farmText}`);
    }
    headerLines.push("╰──────────────────────────────╯");

    const lines: string[] = [...headerLines];

    if (activeCds.length > 0) {
      lines.push("", `⏳ *Sedang Cooldown (${String(activeCds.length)}):*`);
      activeCds.forEach((entry, idx) => {
        const branch = idx === activeCds.length - 1 ? "└" : "├";
        const cdBadge = formatCooldownBadge(entry.durationMs, entry.durationLabel);
        lines.push(
          `  ${branch} \`${entry.label}\` : *${formatRemainingDuration(entry.remainingMs)}* _(CD ${cdBadge})_`,
        );
      });
    }

    if (readyCds.length > 0) {
      const categoryDefs: [CooldownSummary["entries"][number]["category"], string][] = [
        ["kerja", "Kerja & Bisnis"],
        ["klaim", "Klaim Berkala"],
        ["petualangan", "Petualangan & RPG"],
        ["kriminal", "Kriminal & PvP"],
        ["arena", "Arena, Sosial & AI"],
      ];

      lines.push("", `✅ *Siap Dipakai (${String(readyCds.length)}):*`);
      for (const [catKey, catTitle] of categoryDefs) {
        const items = readyCds.filter((e) => e.category === catKey);
        if (items.length === 0) continue;
        const formatted = items
          .map((e) => `\`${e.label}\` (${formatCooldownBadge(e.durationMs, e.durationLabel)})`)
          .join(", ");
        lines.push(`• *${catTitle}:* ${formatted}`);
      }
    }

    lines.push("", "_Tips: Ketik `.cooldown @member` untuk cek CD member lain._");
    await context.reply(lines.join("\n"), { mentions: [targetJid] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil status cooldown."));
  }
}

export const rpgCommands: CommandDefinition[] = [
  { name: "mulung", execute: (context) => handleJob(context, "mulung") },
  { name: "kerja", aliases: ["work"], execute: (context) => handleJob(context, "kerja") },
  { name: "ojek", execute: (context) => handleJob(context, "ojek") },
  { name: "nambang", execute: (context) => handleJob(context, "nambang") },
  { name: "berburu", aliases: ["hunt"], execute: (context) => handleJob(context, "berburu") },
  { name: "mancing", aliases: ["kolam"], execute: (context) => handleJob(context, "mancing") },
  { name: "korupsi", execute: (context) => handleCorruption(context, false) },
  { name: "megakorupsi", execute: (context) => handleCorruption(context, true) },
  { name: "pajak", aliases: ["kas"], execute: handleTax },
  { name: "pajaktop", aliases: ["pajaksultan", "taxtop"], execute: handleTopWealthTax },
  { name: "maling", aliases: ["rob", "merampok"], execute: handleRob },
  { name: "bansos", aliases: ["bansosharian"], execute: handleBansos },
  { name: "casino", aliases: ["judi"], execute: handleCasino },
  { name: "duel", execute: handleDuel },
  { name: "terimaduel", execute: handleAcceptDuel },
  { name: "tolakduel", execute: handleRejectDuel },
  { name: "crypto", aliases: ["kripto"], execute: handleCrypto },
  { name: "cooldown", aliases: ["cd"], execute: handleCooldown },
];
