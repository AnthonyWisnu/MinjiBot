import {
  formatNpcRelationLabel,
  NPC_MARRY_COST,
  NPC_MARRY_MIN_AFFECTION_LEVEL,
} from "../../../services/fun/npcRomance.service";
import type { NpcPartnerRelation } from "../../../services/rpg/rpgState";
import { formatCompactRupiah } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader } from "../../../utils/mobileUi";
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
    uiHeader("RESMI JADIAN (NPC)"),
    uiField("Pemain", tagOf(sender)),
    uiBoldField("Pasangan", res.characterName),
    uiField("Asal", res.sourceTitle),
    uiField("Status", "Pacar Resmi (Cinta Lv.1)"),
    uiField("Slot", `${String(res.partnerCount)} / ${String(res.maxSlots)}`),
    "",
    uiBullet(uiField("Biaya Kencan", `-${formatCompactRupiah(res.costPaid)}`)),
    uiBullet(uiField("Bonus XP", `+${String(res.xpGained)} XP`)),
    uiBullet(uiBoldField("Sisa Dompet", formatCompactRupiah(res.currentMoney))),
    "",
    `*${res.characterName}* kini eksklusif milikmu di grup ini.`,
    `_Ajak *.kencan* hingga Cinta Lv.${String(NPC_MARRY_MIN_AFFECTION_LEVEL)} lalu lamar nikah lewat *.nikahnpc*._`,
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
    uiHeader("DITOLAK TSUNDERE"),
    uiField("Pemain", tagOf(sender)),
    uiBoldField("Karakter", `${res.characterName} (${String(res.score)}%)`),
    "",
    `_"B-bukan berarti aku tidak suka, tapi aku belum siap..."_`,
    uiBullet(uiField("Biaya Bunga", `-${formatCompactRupiah(res.costPaid)}`)),
    uiBullet(uiField("Hiburan XP", `+${String(res.xpGained)} XP`)),
    uiBullet(uiBoldField("Sisa Dompet", formatCompactRupiah(res.currentMoney))),
    "",
    "_Tips: Skor 95% ke atas langsung diterima. Coba lagi nanti._",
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
      ? `Lv.${String(res.oldAffectionLevel)} -> *Lv.${String(res.newAffectionLevel)}* (Naik)`
      : `Lv.${String(res.newAffectionLevel)}`;
  const lines = [
    uiHeader("KENCAN ROMANTIS NPC"),
    uiField("Pemain", tagOf(sender)),
    uiBoldField("Pasangan", res.partner.name),
    uiField("Status", formatNpcRelationLabel(res.partner.relation)),
    uiField("Cinta", lvText),
    "",
    `Kalian ${res.story}.`,
    "",
    uiBullet(uiField("Biaya", `-${formatCompactRupiah(res.costPaid)}`)),
    uiBullet(uiField("Bonus XP", `+${String(res.xpGained)} XP`)),
    uiBullet(uiBoldField("Dompet", formatCompactRupiah(res.currentMoney))),
  ];

  if (res.readyToMarry) {
    lines.push(
      "",
      `Siap menikah! Ketik *.nikahnpc ${res.partner.name}* (${formatCompactRupiah(NPC_MARRY_COST)}) untuk meresmikan jadi pasangan sah.`,
    );
  }

  return lines.join("\n");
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
    uiHeader("SAH MENIKAH (NPC)"),
    uiField("Mempelai", tagOf(sender)),
    uiBoldField("Pasangan", res.partner.name),
    uiField("Asal", res.partner.sourceTitle),
    uiBoldField("Status", relLabel),
    "",
    uiBullet(uiField("Mahar Cincin", `-${formatCompactRupiah(res.costPaid)}`)),
    uiBullet(uiField("Bonus XP", `+${String(res.xpGained)} XP`)),
    uiBullet(uiBoldField("Sisa Dompet", formatCompactRupiah(res.currentMoney))),
    "",
    `Selamat menempuh hidup baru! Status *${relLabel}* kini tampil di *.profile* dan *.waifuku*.`,
  ].join("\n");
}
