import { AppUserError } from "../../errors/appUserError";
import { formatRemainingDuration } from "../../utils/currency";
import { uiBoldField, uiBullet, uiDivider, uiField, uiHeader, uiSection } from "../../utils/mobileUi";
import {
  formatRewardLines,
  GLOBAL_REDEEM_DEFAULT_DURATION_MS,
  GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS,
  GLOBAL_REDEEM_DEFAULT_MIN_LEVEL,
  GLOBAL_REDEEM_PRESETS,
  hasAnyReward,
} from "./globalRedeem.catalog";
import {
  applyRedeemOption,
  isBlankTemplateValue,
  splitKeyValueToken,
  type MutableRedeemDraftState,
} from "./globalRedeem.parser";
import type { CreateGlobalRedeemInput, GlobalRedeemBroadcastReport } from "./globalRedeem.types";

export const WIZARD_CHOICE_PROMPT = [
  uiHeader("WIZARD KODE REDEEM (2/4)"),
  "Pilih nomor preset di bawah, atau ketik *custom*:",
  uiBullet(`*1.* sapa (${GLOBAL_REDEEM_PRESETS.sapa.summary})`),
  uiBullet(`*2.* weekend (${GLOBAL_REDEEM_PRESETS.weekend.summary})`),
  uiBullet(`*3.* kompensasi (${GLOBAL_REDEEM_PRESETS.kompensasi.summary})`),
  uiBullet(`*4.* sultan (${GLOBAL_REDEEM_PRESETS.sultan.summary})`),
  uiBullet(`*5.* mystery (${GLOBAL_REDEEM_PRESETS.mystery.summary})`),
  uiBullet("*6.* custom (isi hadiah uang/poin/xp/peti/item sendiri)"),
].join("\n");

export const WIZARD_CURRENCIES_PROMPT = [
  uiHeader("WIZARD KODE REDEEM - HADIAH DASAR"),
  "Ketik nominal dipisah koma, atau *skip* untuk lewati:",
  "Contoh: uang 5jt, poin 500, xp 500, limit 10",
  "",
  "_(Ketik *batal* kapan saja untuk membatalkan)_",
].join("\n");

export const WIZARD_LOOT_PROMPT = [
  uiHeader("WIZARD KODE REDEEM - PETI & ITEM"),
  "Ketik peti/item dipisah koma, atau *skip* untuk lewati:",
  "Contoh: uncommon 3, mythic 3, legendary 1, batutempa 7",
  "",
  uiField("Peti", "common, uncommon, mythic, legendary"),
  uiField("Item Populer", "batutempa, jampasir, elixir, kapsulpet, makananpet, ramuanpet, emas, berlian"),
].join("\n");

export const WIZARD_RULES_PROMPT = [
  uiHeader("WIZARD KODE REDEEM - ATURAN & TARGET"),
  `Balas *default* (kuota ${String(GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS)}, min Lv.${String(GLOBAL_REDEEM_DEFAULT_MIN_LEVEL)}, durasi 24j, target semua grup),`,
  "atau atur sendiri dipisah koma:",
  "Contoh: kuota 30, minlv 5, durasi 24j, target all",
  "Target valid: all | nonglobal | KODE_GRUP",
].join("\n");

function parseNaturalPairTokens(raw: string, draft: MutableRedeemDraftState): void {
  const tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
  for (const token of tokens) {
    const kv = splitKeyValueToken(token);
    if (kv) {
      applyRedeemOption(draft, kv.key, kv.value);
      continue;
    }
    const parts = token.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      applyRedeemOption(draft, parts[0] ?? "", parts.slice(1).join(" "));
      continue;
    }
    if (parts.length === 1) {
      const single = (parts[0] ?? "").toLowerCase();
      if (single === "mystery" || single === "acak") {
        draft.isMystery = true;
        continue;
      }
      if (single === "nobc") {
        draft.autoBroadcast = false;
        continue;
      }
      if (single === "nohidetag") {
        draft.useHidetag = false;
        continue;
      }
    }
    throw new AppUserError(`Input "${token}" tidak dikenali. Gunakan format: kunci nilai (contoh: kuota 30).`);
  }
}

export function applyCurrenciesReply(raw: string, draft: MutableRedeemDraftState): void {
  if (isBlankTemplateValue(raw)) return;
  parseNaturalPairTokens(raw, draft);
}

export function applyRulesReply(raw: string, draft: MutableRedeemDraftState): void {
  const lower = raw.trim().toLowerCase();
  if (lower === "default" || isBlankTemplateValue(raw)) {
    draft.maxClaims = GLOBAL_REDEEM_DEFAULT_MAX_CLAIMS;
    draft.minLevel = GLOBAL_REDEEM_DEFAULT_MIN_LEVEL;
    draft.durationMs = GLOBAL_REDEEM_DEFAULT_DURATION_MS;
    draft.scope = "ALL";
    draft.targetTenantCode = null;
    return;
  }
  parseNaturalPairTokens(raw, draft);
}

export function formatWizardPreviewMessage(input: CreateGlobalRedeemInput): string {
  const scopeLabel =
    input.scope === "GROUP"
      ? `Grup ${input.targetTenantCode ?? "-"}`
      : input.scope === "NON_GLOBAL"
        ? "Grup Non-Global"
        : "Semua Grup Aktif (ALL)";
  const durLabel =
    input.durationMs !== null ? formatRemainingDuration(input.durationMs) : "Permanen";
  const rewardLines = formatRewardLines(input.rewards, input.isMystery);

  return [
    uiHeader("PREVIEW KODE REDEEM"),
    uiBoldField("Kode", input.code),
    uiField("Target", scopeLabel),
    `Kuota: *${String(input.maxClaims)}* klaim | Min Level: *${input.minLevel > 0 ? `Lv.${String(input.minLevel)}+` : "Bebas"}*`,
    uiField("Durasi", durLabel),
    uiSection("Hadiah"),
    ...(rewardLines.length > 0 ? rewardLines : ["- Belum ada hadiah"]),
    uiDivider(),
    "Konfirmasi sebelum disimpan & dikirim ke grup:",
    uiBullet("Balas *GAS* untuk simpan + auto-broadcast"),
    uiBullet("Balas *NOBC* untuk simpan tanpa broadcast"),
    uiBullet("Balas *ULANG* untuk pilih hadiah ulang"),
    uiBullet("Balas *BATAL* untuk membatalkan"),
  ].join("\n");
}

export function formatWizardFinalCreatedText(
  code: string,
  maxClaims: number,
  autoBroadcast: boolean,
  report: GlobalRedeemBroadcastReport | null,
  broadcastError?: string,
  input?: CreateGlobalRedeemInput,
): string {
  const rewardLines = input ? formatRewardLines(input.rewards, input.isMystery) : [];
  let bcNote = autoBroadcast
    ? "Tidak ada grup target aktif."
    : "Disimpan tanpa broadcast (mode NOBC).";
  if (broadcastError) {
    bcNote = `Gagal auto-broadcast (${broadcastError}). Jalankan: .koderedeem bc ${code}`;
  } else if (report) {
    bcNote = report.useHidetag
      ? `Terkirim ke *${String(report.sentCount)}/${String(report.totalGroups)}* grup (${String(report.totalMentioned)} member ter-hidetag)`
      : `Terkirim ke *${String(report.sentCount)}/${String(report.totalGroups)}* grup (broadcast tanpa tag)`;
  }
  return [
    uiHeader("KODE REDEEM AKTIF"),
    uiBoldField("Kode", code),
    uiField("Kuota", `${String(maxClaims)} klaim (1x/akun global)`),
    ...(rewardLines.length > 0 ? [uiSection("Hadiah"), ...rewardLines] : []),
    uiDivider(),
    uiField("Broadcast", bcNote),
    `Klaim member: .redeem ${code}`,
  ].join("\n");
}

export function validateDraftHasRewardOrThrow(draft: MutableRedeemDraftState): boolean {
  const temp = {
    limit: draft.overrideLimit ?? draft.baseRewards.limit,
    money: draft.overrideMoney ?? draft.baseRewards.money,
    points: draft.overridePoints ?? draft.baseRewards.points,
    xp: draft.overrideXp ?? draft.baseRewards.xp,
    crates: { ...draft.baseRewards.crates, ...draft.overrideCrates },
    items: { ...draft.baseRewards.items, ...draft.overrideItems },
  };
  return Boolean(draft.isMystery) || hasAnyReward(temp);
}
