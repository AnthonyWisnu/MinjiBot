import type { GlobalRedeemCode, Prisma, TenantGroup } from "@prisma/client";
import { AppUserError } from "../../errors/appUserError";
import type { CrateType } from "../rpg/rpgState";
import {
  GLOBAL_FAIR_REDEEM_CAPS,
  NON_GLOBAL_REDEEM_CAPS,
  parseRewardCratesMap,
  parseRewardItemsMap,
  VALID_CRATE_TYPES,
} from "./globalRedeem.catalog";
import {
  applyRedeemOption,
  createInitialDraftState,
  finalizeCreateInputFromDraft,
  isBlankTemplateValue,
  splitKeyValueToken,
} from "./globalRedeem.parser";
import type { CreateGlobalRedeemInput, GlobalRedeemRewards, GlobalRedeemScope } from "./globalRedeem.types";
import { validateGlobalRedeemCaps } from "./globalRedeemLedger.helper";

export interface EditGlobalRedeemPatch {
  code: string;
  scope?: GlobalRedeemScope;
  targetTenantCode?: string | null;
  limit?: number;
  money?: bigint;
  points?: number;
  xp?: number;
  crates?: Partial<Record<CrateType, number>>;
  items?: Record<string, number>;
  isMystery?: boolean;
  minLevel?: number;
  maxClaims?: number;
  durationMs?: number | null;
  reactivate?: boolean;
}

/** Mem-parsing input form multi-baris (hasil salin-edit .koderedeem form). */
export function parseGlobalRedeemFormText(
  argsText: string,
  createdBy: string,
): { input: CreateGlobalRedeemInput; skipPreview: boolean } {
  const draft = createInitialDraftState();
  const lines = argsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("*["));

  for (const line of lines) {
    const cleanLine = line.replace(/^[-*]\s+/, "");
    const lower = cleanLine.toLowerCase();
    if (lower === "buat" || lower === "form") continue;
    if (lower === "mystery" || lower === "acak") { draft.isMystery = true; continue; }
    if (lower === "nobc" || lower === "nobroadcast" || lower === "silent") { draft.autoBroadcast = false; continue; }
    if (lower === "nohidetag") { draft.useHidetag = false; continue; }
    if (lower === "hidetag") { draft.useHidetag = true; continue; }
    if (lower === "langsung" || lower === "gas") { draft.skipPreview = true; continue; }

    const kv = splitKeyValueToken(cleanLine);
    if (!kv) {
      throw new AppUserError(
        `Baris "${cleanLine}" tidak dikenali. Gunakan format kunci: nilai (contoh: uang: 5jt).`,
      );
    }
    applyRedeemOption(draft, kv.key, kv.value);
  }

  return {
    input: finalizeCreateInputFromDraft(draft, createdBy),
    skipPreview: draft.skipPreview ?? false,
  };
}

/** Mem-parsing argumen untuk merevisi kode redeem yang sudah ada (.koderedeem edit <KODE> ...). */
export function parseEditGlobalRedeemArgs(
  rawCode: string | undefined,
  optionTokens: readonly string[],
): EditGlobalRedeemPatch {
  const code = (rawCode ?? "").trim().toUpperCase();
  if (!code) {
    throw new AppUserError("Format: .koderedeem edit <KODE> [kuota:50] [durasi:24j] [minlv:5] ...");
  }
  if (optionTokens.length === 0) {
    throw new AppUserError(
      "Sebutkan bagian yang ingin diubah. Contoh: .koderedeem edit MINJINEVERDIE kuota:50 durasi:48j",
    );
  }

  const draft = createInitialDraftState(code);
  let hasPatch = false;
  let cratesExplicit = false;
  let itemsExplicit = false;
  let reactivate: boolean | undefined;

  for (const rawToken of optionTokens) {
    const trimmed = rawToken.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (lower === "mystery" || lower === "acak") { draft.isMystery = true; hasPatch = true; continue; }
    if (lower === "aktifkan" || lower === "aktif") { reactivate = true; hasPatch = true; continue; }

    const kv = splitKeyValueToken(trimmed);
    if (!kv) {
      throw new AppUserError(`Opsi edit "${trimmed}" harus berbentuk kunci:nilai, misal kuota:50`);
    }
    if (kv.key === "aktif") {
      if (["on", "ya", "true"].includes(kv.value.toLowerCase())) reactivate = true;
      else if (["off", "tidak", "false"].includes(kv.value.toLowerCase())) reactivate = false;
      else throw new AppUserError(`Nilai aktif "${kv.value}" harus on atau off.`);
      hasPatch = true;
      continue;
    }
    if (kv.key === "peti" || kv.key === "crate") {
      cratesExplicit = true;
      if (isBlankTemplateValue(kv.value)) {
        draft.overrideCrates = {};
        hasPatch = true;
        continue;
      }
    }
    if (kv.key === "item" || kv.key === "items") {
      itemsExplicit = true;
      if (isBlankTemplateValue(kv.value)) {
        draft.overrideItems = {};
        hasPatch = true;
        continue;
      }
    }
    applyRedeemOption(draft, kv.key, kv.value);
    hasPatch = true;
  }

  if (!hasPatch) {
    throw new AppUserError("Tidak ada perubahan yang diberikan.");
  }

  return {
    code,
    scope: draft.scope,
    targetTenantCode: draft.targetTenantCode,
    limit: draft.overrideLimit,
    money: draft.overrideMoney,
    points: draft.overridePoints,
    xp: draft.overrideXp,
    crates: cratesExplicit || VALID_CRATE_TYPES.some((c) => draft.overrideCrates[c] !== undefined)
      ? draft.overrideCrates
      : undefined,
    items: itemsExplicit || Object.keys(draft.overrideItems).length > 0
      ? draft.overrideItems
      : undefined,
    isMystery: draft.isMystery,
    minLevel: draft.minLevel,
    maxClaims: draft.maxClaims,
    durationMs: draft.durationMs,
    reactivate,
  };
}

/** Menghitung payload Prisma update hasil revisi kode event dengan validasi batas keadilan & kuota. */
export function buildEditedGlobalRedeemPayload(input: {
  existing: GlobalRedeemCode;
  patch: EditGlobalRedeemPatch;
  targetGroup: TenantGroup | null;
  now: Date;
}): {
  updateData: Prisma.GlobalRedeemCodeUpdateInput;
  mergedRewards: GlobalRedeemRewards;
} {
  const { existing, patch, targetGroup, now } = input;
  const nextScope = (patch.scope ?? existing.scope) as GlobalRedeemScope;
  const nextTargetGroupJid =
    patch.scope === "GROUP"
      ? (targetGroup?.groupJid ?? null)
      : patch.scope
        ? null
        : existing.targetGroupJid;
  const nextTargetTenantCode =
    patch.scope === "GROUP"
      ? (targetGroup?.tenantCode ?? null)
      : patch.scope
        ? null
        : existing.targetTenantCode;

  const cratesPayload: Record<string, number> = {};
  const sourceCrates = patch.crates ?? parseRewardCratesMap(existing.rewardCrates);
  for (const crate of VALID_CRATE_TYPES) {
    const qty = sourceCrates[crate] ?? 0;
    if (qty > 0) cratesPayload[crate] = qty;
  }

  const mergedRewards: GlobalRedeemRewards = {
    limit: patch.limit ?? existing.rewardLimit,
    money: patch.money ?? existing.rewardMoney,
    points: patch.points ?? existing.rewardPoints,
    xp: patch.xp ?? existing.rewardXp,
    crates: cratesPayload,
    items: patch.items ?? parseRewardItemsMap(existing.rewardItems),
  };

  const nextMinLevel = patch.minLevel ?? existing.minLevel;
  const nextMaxClaims = patch.maxClaims ?? existing.maxClaims;
  const nextIsMystery = patch.isMystery ?? existing.isMystery;
  if (nextMaxClaims < existing.claimedCount) {
    throw new AppUserError(
      `Kuota tidak boleh lebih kecil dari jumlah klaim terpakai (${String(existing.claimedCount)}).`,
    );
  }

  const useNonGlobalCaps =
    nextScope === "NON_GLOBAL" ||
    Boolean(nextScope === "GROUP" && targetGroup?.excludedFromGlobal);
  const caps = useNonGlobalCaps ? NON_GLOBAL_REDEEM_CAPS : GLOBAL_FAIR_REDEEM_CAPS;
  validateGlobalRedeemCaps(
    {
      code: existing.code,
      createdBy: existing.createdBy,
      scope: nextScope,
      targetTenantCode: nextTargetTenantCode,
      rewards: mergedRewards,
      isMystery: nextIsMystery,
      minLevel: nextMinLevel,
      maxClaims: nextMaxClaims,
      durationMs: patch.durationMs ?? null,
      autoBroadcast: false,
      useHidetag: false,
    },
    caps,
    useNonGlobalCaps,
  );

  const nextExpiresAt =
    patch.durationMs !== undefined
      ? patch.durationMs === null
        ? null
        : new Date(now.getTime() + patch.durationMs)
      : existing.expiresAt;

  return {
    mergedRewards,
    updateData: {
      scope: nextScope,
      targetGroupJid: nextTargetGroupJid,
      targetTenantCode: nextTargetTenantCode,
      rewardLimit: mergedRewards.limit,
      rewardMoney: mergedRewards.money,
      rewardPoints: mergedRewards.points,
      rewardXp: mergedRewards.xp,
      rewardCrates: cratesPayload,
      rewardItems: mergedRewards.items,
      isMystery: nextIsMystery,
      minLevel: nextMinLevel,
      maxClaims: nextMaxClaims,
      expiresAt: nextExpiresAt,
      ...(patch.reactivate !== undefined ? { isActive: patch.reactivate } : {}),
    },
  };
}
