import {
  formatNpcRelationLabel,
  NPC_MARRY_COST,
  NPC_MARRY_MIN_AFFECTION_LEVEL,
} from "../../../services/fun/npcRomance.service";
import type { NpcPartnerRelation } from "../../../services/rpg/rpgState";
import { formatCompactRupiah } from "../../../utils/currency";
import { tagOf } from "./npcRomanceContext";

export function formatProposeAccepted(
  sender: string,
  res: {
    characterName: string;
    sourceTitle: string;
    partnerCount: number;
    maxSlots: number;
    costPaid: bigint;
    xpGained: number;
    currentMoney: bigint;
  },
): string {
  return [
    "╭─〔 RESMI JADIAN (NPC)! 〕─╮",
    `│ Pemain   : ${tagOf(sender)}`,
    `│ Pasangan : *${res.characterName}*`,
    `│ Asal     : ${res.sourceTitle}`,
    `│ Status   : *Pacar Resmi* (Cinta Lv.1)`,
    `│ Slot     : ${String(res.partnerCount)} / ${String(res.maxSlots)}`,
    "╰───────────────────────────╯",
    "",
    `• Biaya Kencan : -${formatCompactRupiah(res.costPaid)}`,
    `• Bonus XP     : +${String(res.xpGained)} XP`,
    `• Sisa Dompet  : ${formatCompactRupiah(res.currentMoney)}`,
    "",
    `*${res.characterName}* kini eksklusif milikmu di grup ini!`,
    `_Ajak .kencan hingga Cinta Lv.${String(NPC_MARRY_MIN_AFFECTION_LEVEL)} lalu lamar nikah lewat .nikahnpc!_`,
  ].join("\n");
}

export function formatProposeRejected(
  sender: string,
  res: {
    characterName: string;
    score: number;
    costPaid: bigint;
    xpGained: number;
    currentMoney: bigint;
  },
): string {
  return [
    "╭─〔 DITOLAK TSUNDERE! 〕─╮",
    `│ Pemain   : ${tagOf(sender)}`,
    `│ Target   : *${res.characterName}* (${String(res.score)}%)`,
    "╰─────────────────────────╯",
    "",
    `*"B-bukan berarti aku tidak suka, tapi aku belum siap..."*`,
    `• Biaya Bunga : -${formatCompactRupiah(res.costPaid)}`,
    `• Hiburan XP  : +${String(res.xpGained)} XP`,
    `• Sisa Dompet : ${formatCompactRupiah(res.currentMoney)}`,
    "",
    "_Tips: Skor 95%+ dijamin 100% langsung diterima! Coba roll lagi nanti._",
  ].join("\n");
}

export function formatDateMessage(
  sender: string,
  res: {
    partner: { name: string; relation: NpcPartnerRelation };
    oldAffectionLevel: number;
    newAffectionLevel: number;
    readyToMarry: boolean;
    story: string;
    costPaid: bigint;
    xpGained: number;
    currentMoney: bigint;
  },
): string {
  const lvText =
    res.newAffectionLevel > res.oldAffectionLevel
      ? `Lv.${String(res.oldAffectionLevel)} -> *Lv.${String(res.newAffectionLevel)}* (NAIK!)`
      : `Lv.${String(res.newAffectionLevel)}`;
  const marryHint = res.readyToMarry
    ? `\n*SIAP NIKAH!* Ketik \`.nikahnpc ${res.partner.name}\` (${formatCompactRupiah(NPC_MARRY_COST)}) untuk meresmikan jadi Istri/Suami Sah!`
    : "";

  return [
    "╭─〔 KENCAN ROMANTIS NPC 〕─╮",
    `│ Pemain   : ${tagOf(sender)}`,
    `│ Pasangan : *${res.partner.name}*`,
    `│ Status   : ${formatNpcRelationLabel(res.partner.relation)}`,
    `│ Cinta    : ${lvText}`,
    "╰──────────────────────────╯",
    "",
    `Kalian ${res.story}.`,
    "",
    `• Biaya  : -${formatCompactRupiah(res.costPaid)}`,
    `• Bonus  : +${String(res.xpGained)} XP`,
    `• Dompet : ${formatCompactRupiah(res.currentMoney)}${marryHint}`,
  ].join("\n");
}

export function formatMarryNpcMessage(
  sender: string,
  res: {
    partner: { name: string; sourceTitle: string; relation: NpcPartnerRelation };
    costPaid: bigint;
    xpGained: number;
    currentMoney: bigint;
  },
): string {
  const relLabel = formatNpcRelationLabel(res.partner.relation);
  return [
    "╭─〔 SAH MENIKAH (NPC)! 〕─╮",
    `│ Mempelai : ${tagOf(sender)}`,
    `│ Pasangan : *${res.partner.name}*`,
    `│ Asal     : ${res.partner.sourceTitle}`,
    `│ Status   : *${relLabel}*`,
    "╰─────────────────────────╯",
    "",
    `• Mahar Cincin : -${formatCompactRupiah(res.costPaid)}`,
    `• Bonus XP     : +${String(res.xpGained)} XP`,
    `• Sisa Dompet  : ${formatCompactRupiah(res.currentMoney)}`,
    "",
    `Selamat menempuh hidup baru! Status *${relLabel}* kini tampil di *.profile* & *.waifuku*!`,
  ].join("\n");
}
