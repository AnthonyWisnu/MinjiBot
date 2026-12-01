import {
  formatNpcRelationLabel,
  NPC_COMPAT_THRESHOLD,
  NPC_DATE_COST,
  NPC_MARRY_COST,
  NPC_PROPOSE_COST,
  NPC_SLOT_UPGRADE_COSTS,
  type npcRomanceService,
} from "../../../services/fun/npcRomance.service";
import { MAX_NPC_PARTNER_SLOTS } from "../../../services/rpg/rpgState";
import { formatCompactRupiah, formatRemainingDuration } from "../../../utils/currency";
import { tagOf } from "./npcRomanceContext";

type OverviewResult = Awaited<ReturnType<typeof npcRomanceService.getOverview>>;
type ExtraSlotResult = Awaited<ReturnType<typeof npcRomanceService.buyExtraSlot>>;
type BreakupResult = Awaited<ReturnType<typeof npcRomanceService.breakupNpcPartner>>;

export function formatWaifukuEmpty(sender: string, ov: OverviewResult): string {
  const lockNote = ov.lockedByMemberJid
    ? `\n_Catatan: Kamu sedang berpasangan dengan ${tagOf(ov.lockedByMemberJid)} (sistem saling mengunci aktif)._`
    : "";

  return [
    "╭─〔 DAFTAR PASANGAN NPC 〕─╮",
    `│ Pemilik : ${tagOf(sender)}`,
    `│ Slot    : 0 / ${String(ov.maxSlots)}`,
    "╰──────────────────────────╯",
    "",
    "Kamu belum punya pacar/istri/suami karakter anime atau game.",
    "",
    "*Cara Mulai:*",
    "1. `.cocoknpc <nama>` (roll kecocokan)",
    `2. Tembus *>=${String(NPC_COMPAT_THRESHOLD)}%* -> ketik \`.tembaknpc\` (${formatCompactRupiah(NPC_PROPOSE_COST)})`,
    `3. Ajak \`.kencan\` (${formatCompactRupiah(NPC_DATE_COST)}) -> \`.nikahnpc\` (${formatCompactRupiah(NPC_MARRY_COST)})`,
    lockNote,
  ]
    .filter(Boolean)
    .join("\n");
}

export function formatWaifukuList(sender: string, ov: OverviewResult): string {
  const nowMs = Date.now();
  const listLines = ov.partners.map((p, idx) => {
    const isPrimary = ov.primary?.characterKey === p.characterKey ? " [UTAMA]" : "";
    const rel = formatNpcRelationLabel(p.relation);
    const sinceText =
      p.startedAt > 0 ? formatRemainingDuration(Math.max(1000, nowMs - p.startedAt)) : "baru saja";
    return [
      `*${String(idx + 1)}. ${p.name}*${isPrimary}`,
      `  ├ Asal   : ${p.sourceTitle}`,
      `  ├ Status : *${rel}* | Cinta Lv.${String(p.affectionLevel)}`,
      `  └ Bersama: ${sinceText}`,
    ].join("\n");
  });

  const slotLine = ov.nextSlotCost
    ? `• \`.waifuslot\` — Tambah slot ke-${String(ov.maxSlots + 1)} (${formatCompactRupiah(ov.nextSlotCost)})`
    : `• Slot Harem sudah maksimal (${String(MAX_NPC_PARTNER_SLOTS)}/${String(MAX_NPC_PARTNER_SLOTS)})`;

  return [
    "╭─〔 DAFTAR PASANGAN NPC 〕─╮",
    `│ Pemilik : ${tagOf(sender)}`,
    `│ Slot    : ${String(ov.partners.length)} / ${String(ov.maxSlots)}`,
    "╰──────────────────────────╯",
    "",
    ...listLines,
    "",
    "*Perintah Cepat:*",
    "• `.kencan [no/nama]` — Kencan & naikkan Lv Cinta",
    "• `.nikahnpc [no/nama]` — Lamar jadi Istri/Suami Sah",
    "• `.waifuku utama <no/nama>` — Tampilkan di .profile",
    "• `.putusnpc <no/nama>` — Putus/Cerai",
    slotLine,
  ].join("\n");
}

export function formatWaifuSlotPrices(): string {
  const lines = Object.entries(NPC_SLOT_UPGRADE_COSTS).map(
    ([slot, cost]) => `• Slot ke-${slot} : *${formatCompactRupiah(cost)}*`,
  );
  return [
    "╭─〔 HARGA SLOT HAREM NPC 〕─╮",
    ...lines,
    "╰───────────────────────────╯",
    "Ketik *.waifuslot* untuk membeli slot berikutnya.",
  ].join("\n");
}

export function formatWaifuSlotBought(sender: string, res: ExtraSlotResult): string {
  return [
    "╭─〔 SLOT HAREM BERTAMBAH! 〕─╮",
    `│ Pemilik : ${tagOf(sender)}`,
    `│ Slot    : ${String(res.oldSlots)} -> *${String(res.newSlots)}* / ${String(MAX_NPC_PARTNER_SLOTS)}`,
    `│ Biaya   : -${formatCompactRupiah(res.costPaid)}`,
    `│ Dompet  : ${formatCompactRupiah(res.currentMoney)}`,
    "╰────────────────────────────╯",
  ].join("\n");
}

export function formatPutusNpc(sender: string, res: BreakupResult): string {
  return [
    "╭─〔 HUBUNGAN NPC BERAKHIR 〕─╮",
    `│ Pemain   : ${tagOf(sender)}`,
    `│ Mantan   : *${res.removed.name}* (${res.removed.sourceTitle})`,
    `│ Sisa Slot: ${String(res.remainingCount)} pasangan aktif`,
    "╰────────────────────────────╯",
    "",
    `_*${res.removed.name}* kini kembali bebas dan bisa dikejar member lain di grup ini._`,
  ].join("\n");
}
