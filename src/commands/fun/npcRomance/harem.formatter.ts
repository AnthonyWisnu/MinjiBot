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
import { uiBoldField, uiBullet, uiField, uiHeader, uiSection } from "../../../utils/mobileUi";
import { tagOf } from "./npcRomanceContext";

type OverviewResult = Awaited<ReturnType<typeof npcRomanceService.getOverview>>;
type ExtraSlotResult = Awaited<ReturnType<typeof npcRomanceService.buyExtraSlot>>;
type BreakupResult = Awaited<ReturnType<typeof npcRomanceService.breakupNpcPartner>>;

export function formatWaifukuEmpty(sender: string, ov: OverviewResult): string {
  const lines = [
    uiHeader("DAFTAR PASANGAN NPC"),
    uiField("Pemilik", tagOf(sender)),
    uiBoldField("Slot", `0 / ${String(ov.maxSlots)}`),
    "",
    "Kamu belum punya pasangan karakter anime atau game.",
    "",
    uiSection("Cara Mulai"),
    "1. *.cocoknpc <nama>* untuk cek kecocokan",
    `2. Skor >= ${String(NPC_COMPAT_THRESHOLD)}% -> ketik *.tembaknpc* (${formatCompactRupiah(NPC_PROPOSE_COST)})`,
    `3. Ajak *.kencan* (${formatCompactRupiah(NPC_DATE_COST)}) lalu *.nikahnpc* (${formatCompactRupiah(NPC_MARRY_COST)})`,
  ];

  if (ov.lockedByMemberJid) {
    lines.push(
      "",
      `_Catatan: Kamu sedang berpasangan dengan ${tagOf(ov.lockedByMemberJid)} sehingga pasangan NPC terkunci._`,
    );
  }

  return lines.join("\n");
}

export function formatWaifukuList(sender: string, ov: OverviewResult): string {
  const nowMs = Date.now();
  const listLines = ov.partners.map((p, idx) => {
    const isPrimary = ov.primary?.characterKey === p.characterKey ? " [UTAMA]" : "";
    const rel = formatNpcRelationLabel(p.relation);
    const sinceText =
      p.startedAt > 0 ? formatRemainingDuration(Math.max(1000, nowMs - p.startedAt)) : "baru saja";
    return [
      `${String(idx + 1)}. *${p.name}*${isPrimary}`,
      `   Asal: ${p.sourceTitle}`,
      `   Status: *${rel}* · Cinta Lv.${String(p.affectionLevel)}`,
      `   Bersama: ${sinceText}`,
    ].join("\n");
  });

  const slotLine = ov.nextSlotCost
    ? uiBullet(`*.waifuslot*: Tambah slot ke-${String(ov.maxSlots + 1)} (${formatCompactRupiah(ov.nextSlotCost)})`)
    : uiBullet(`Slot harem sudah maksimal (${String(MAX_NPC_PARTNER_SLOTS)}/${String(MAX_NPC_PARTNER_SLOTS)})`);

  return [
    uiHeader("DAFTAR PASANGAN NPC"),
    uiField("Pemilik", tagOf(sender)),
    uiBoldField("Slot", `${String(ov.partners.length)} / ${String(ov.maxSlots)}`),
    "",
    ...listLines,
    "",
    uiSection("Perintah Cepat"),
    uiBullet("*.kencan [no/nama]*: Kencan & naikkan Lv Cinta"),
    uiBullet("*.nikahnpc [no/nama]*: Lamar jadi pasangan sah"),
    uiBullet("*.waifuku utama <no/nama>*: Tampilkan di *.profile*"),
    uiBullet("*.putusnpc <no/nama>*: Putus atau cerai"),
    slotLine,
  ].join("\n");
}

export function formatWaifuSlotPrices(): string {
  const lines = Object.entries(NPC_SLOT_UPGRADE_COSTS).map(([slot, cost]) =>
    uiBullet(`Slot ke-${slot}: *${formatCompactRupiah(cost)}*`),
  );
  return [
    uiHeader("HARGA SLOT HAREM NPC"),
    ...lines,
    "",
    "Ketik *.waifuslot* untuk membeli slot berikutnya.",
  ].join("\n");
}

export function formatWaifuSlotBought(sender: string, res: ExtraSlotResult): string {
  return [
    uiHeader("SLOT HAREM BERTAMBAH"),
    uiField("Pemilik", tagOf(sender)),
    uiBoldField("Slot", `${String(res.oldSlots)} -> ${String(res.newSlots)} / ${String(MAX_NPC_PARTNER_SLOTS)}`),
    uiField("Biaya", `-${formatCompactRupiah(res.costPaid)}`),
    uiBoldField("Dompet", formatCompactRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatPutusNpc(sender: string, res: BreakupResult): string {
  return [
    uiHeader("HUBUNGAN NPC BERAKHIR"),
    uiField("Pemilik", tagOf(sender)),
    uiField("Mantan", `${res.removed.name} (${res.removed.sourceTitle})`),
    uiBoldField("Sisa Pasangan", `${String(res.remainingCount)} aktif`),
    "",
    `_*${res.removed.name}* kini kembali bebas dan bisa dikejar anggota lain di grup ini._`,
  ].join("\n");
}
