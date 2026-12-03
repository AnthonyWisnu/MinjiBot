import type { WASocket } from "@whiskeysockets/baileys";

import { AppUserError } from "../../errors/appUserError";
import { normalizeUserJid } from "../../utils/jid";
import { uiHeader } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";
import { cloneRewards, GLOBAL_REDEEM_PRESETS, normalizePresetAlias } from "./globalRedeem.catalog";
import {
  createInitialDraftState,
  finalizeCreateInputFromDraft,
  generateAutoRedeemCode,
  parseMixedLootLine,
  REDEEM_CODE_REGEX,
  RESERVED_REDEEM_SUBCOMMANDS,
  type MutableRedeemDraftState,
} from "./globalRedeem.parser";
import { globalRedeemService, type GlobalRedeemService } from "./globalRedeem.service";
import type { BroadcastSocketLike, CreateGlobalRedeemInput, GlobalRedeemBroadcastReport } from "./globalRedeem.types";
import {
  applyCurrenciesReply,
  applyRulesReply,
  formatWizardFinalCreatedText,
  formatWizardPreviewMessage,
  validateDraftHasRewardOrThrow,
  WIZARD_CHOICE_PROMPT,
  WIZARD_CURRENCIES_PROMPT,
  WIZARD_LOOT_PROMPT,
  WIZARD_RULES_PROMPT,
} from "./globalRedeemWizard.helper";

export type WizardStep = "code" | "choice" | "currencies" | "loot" | "rules" | "confirm";

export interface SuperRedeemWizardSession {
  chatJid: string;
  ownerCandidates: string[];
  createdBy: string;
  step: WizardStep;
  draft: MutableRedeemDraftState;
  expiresAtMs: number;
}

const WIZARD_TTL_MS = 15 * 60 * 1000;
const WIZARD_MAX_SESSIONS = 50;

const PRESET_BY_NUMBER: Record<string, string> = {
  "1": "sapa",
  "2": "weekend",
  "3": "kompensasi",
  "4": "sultan",
  "5": "mystery",
};

/** Mengelola alur wizard interaktif pembuatan kode redeem Super Owner & preview konfirmasi. */
export class GlobalRedeemWizardService {
  private readonly sessions = new Map<string, SuperRedeemWizardSession>();

  constructor(
    private readonly service: Pick<GlobalRedeemService, "createEventCode" | "broadcastEventCode"> = globalRedeemService,
  ) {}

  startWizard(
    chatJid: string,
    ownerCandidates: readonly string[],
    createdBy: string,
    nowMs = Date.now(),
  ): string {
    this.sweepExpired(nowMs);
    this.clearByOwnerAndChat(chatJid, ownerCandidates);
    const key = this.sessionKey(chatJid, createdBy);
    this.sessions.set(key, {
      chatJid,
      ownerCandidates: ownerCandidates.map(normalizeUserJid).filter(Boolean),
      createdBy: normalizeUserJid(createdBy) || createdBy,
      step: "code",
      draft: createInitialDraftState(),
      expiresAtMs: nowMs + WIZARD_TTL_MS,
    });
    return [
      uiHeader("WIZARD KODE REDEEM (1/4)"),
      "Balas dengan NAMA KODE (3-24 huruf/angka) atau ketik *auto* untuk acak.",
      "Contoh: MINJINEVERDIE",
      "",
      "_(Ketik *batal* kapan saja untuk membatalkan)_",
    ].join("\n");
  }

  startPreview(
    chatJid: string,
    ownerCandidates: readonly string[],
    input: CreateGlobalRedeemInput,
    nowMs = Date.now(),
  ): string {
    this.sweepExpired(nowMs);
    this.clearByOwnerAndChat(chatJid, ownerCandidates);
    const draft = createInitialDraftState(input.code);
    draft.overrideLimit = input.rewards.limit;
    draft.overrideMoney = input.rewards.money;
    draft.overridePoints = input.rewards.points;
    draft.overrideXp = input.rewards.xp;
    draft.overrideCrates = { ...input.rewards.crates };
    draft.overrideItems = { ...input.rewards.items };
    draft.isMystery = input.isMystery;
    draft.scope = input.scope;
    draft.targetTenantCode = input.targetTenantCode ?? null;
    draft.minLevel = input.minLevel;
    draft.maxClaims = input.maxClaims;
    draft.durationMs = input.durationMs;
    draft.autoBroadcast = input.autoBroadcast;
    draft.useHidetag = input.useHidetag;

    const key = this.sessionKey(chatJid, input.createdBy);
    this.sessions.set(key, {
      chatJid,
      ownerCandidates: ownerCandidates.map(normalizeUserJid).filter(Boolean),
      createdBy: normalizeUserJid(input.createdBy) || input.createdBy,
      step: "confirm",
      draft,
      expiresAtMs: nowMs + WIZARD_TTL_MS,
    });
    return formatWizardPreviewMessage(input);
  }

  hasSession(chatJid: string, candidateJids: readonly string[], nowMs = Date.now()): boolean {
    return this.findSession(chatJid, candidateJids, nowMs) !== null;
  }

  async handleIncomingReply(input: {
    socket: BroadcastSocketLike | WASocket;
    chatJid: string;
    senderCandidates: readonly string[];
    text: string;
    sendReply: (msg: string) => Promise<void>;
    nowMs?: number;
  }): Promise<boolean> {
    const nowMs = input.nowMs ?? Date.now();
    const found = this.findSession(input.chatJid, input.senderCandidates, nowMs);
    if (!found) return false;

    const { key, session } = found;
    const rawText = input.text.trim();
    const lower = rawText.toLowerCase();
    session.expiresAtMs = nowMs + WIZARD_TTL_MS;

    if (lower === "batal" || lower === "cancel" || lower === "keluar") {
      this.sessions.delete(key);
      await input.sendReply("Pembuatan kode redeem event dibatalkan.");
      return true;
    }

    try {
      const response = await this.processStep(key, session, rawText, lower, input.socket, nowMs);
      await input.sendReply(response);
    } catch (error: unknown) {
      await input.sendReply(formatUserSafeError(error, "Input wizard tidak valid. Silakan coba lagi."));
    }
    return true;
  }

  private async processStep(
    key: string,
    session: SuperRedeemWizardSession,
    rawText: string,
    lower: string,
    socket: BroadcastSocketLike | WASocket,
    nowMs: number,
  ): Promise<string> {
    switch (session.step) {
      case "code": {
        const code = lower === "auto" ? generateAutoRedeemCode() : rawText.toUpperCase();
        if (!REDEEM_CODE_REGEX.test(code) || RESERVED_REDEEM_SUBCOMMANDS.has(code)) {
          throw new AppUserError("Kode harus 3-24 karakter huruf/angka (_ atau -). Contoh: MINJI26 atau auto.");
        }
        session.draft.code = code;
        session.step = "choice";
        return `Kode diset: *${code}*\n\n${WIZARD_CHOICE_PROMPT}`;
      }
      case "choice": {
        const presetAlias = PRESET_BY_NUMBER[lower] ?? lower;
        const presetId = normalizePresetAlias(presetAlias);
        if (presetId) {
          const preset = GLOBAL_REDEEM_PRESETS[presetId];
          session.draft = {
            ...createInitialDraftState(session.draft.code),
            baseRewards: cloneRewards(preset.rewards),
            isMystery: preset.isMystery,
          };
          session.step = "rules";
          return `Dipilih paket *${preset.id}* (${preset.summary}).\n\n${WIZARD_RULES_PROMPT}`;
        }
        if (lower === "6" || lower === "custom" || lower === "manual") {
          session.draft = createInitialDraftState(session.draft.code);
          session.step = "currencies";
          return WIZARD_CURRENCIES_PROMPT;
        }
        throw new AppUserError("Pilih angka 1-6 atau ketik nama preset (sapa, weekend, kompensasi, sultan, mystery, custom).");
      }
      case "currencies": {
        applyCurrenciesReply(rawText, session.draft);
        session.step = "loot";
        return WIZARD_LOOT_PROMPT;
      }
      case "loot": {
        const { crates, items } = parseMixedLootLine(rawText);
        session.draft.overrideCrates = crates;
        session.draft.overrideItems = items;
        if (!validateDraftHasRewardOrThrow(session.draft)) {
          throw new AppUserError("Minimal harus ada satu hadiah (uang, poin, xp, limit, peti, atau item). Ketik ulang atau isi peti/item.");
        }
        session.step = "rules";
        return WIZARD_RULES_PROMPT;
      }
      case "rules": {
        applyRulesReply(rawText, session.draft);
        const previewInput = finalizeCreateInputFromDraft(session.draft, session.createdBy);
        session.step = "confirm";
        return formatWizardPreviewMessage(previewInput);
      }
      case "confirm": {
        if (lower === "ulang" || lower === "edit") {
          session.step = "choice";
          return WIZARD_CHOICE_PROMPT;
        }
        if (!["gas", "ok", "ya", "kirim", "setuju", "nobc", "simpan"].includes(lower)) {
          throw new AppUserError("Balas *GAS* (simpan + broadcast), *NOBC* (simpan saja), *ULANG*, atau *BATAL*.");
        }
        const finalInput = finalizeCreateInputFromDraft(session.draft, session.createdBy);
        finalInput.autoBroadcast = !["nobc", "simpan"].includes(lower);
        finalInput.now = new Date(nowMs);

        const outcome = await this.service.createEventCode(finalInput);
        this.sessions.delete(key);

        let report: GlobalRedeemBroadcastReport | null = null;
        let bcError: string | undefined;
        if (outcome.autoBroadcast) {
          try {
            report = await this.service.broadcastEventCode({
              socket,
              code: outcome.record.code,
              useHidetag: outcome.useHidetag,
            });
          } catch (err: unknown) {
            bcError = formatUserSafeError(err, "Gagal broadcast ke grup.");
          }
        }
        return formatWizardFinalCreatedText(
          outcome.record.code,
          outcome.record.maxClaims,
          outcome.autoBroadcast,
          report,
          bcError,
          finalInput,
        );
      }
    }
  }

  private sessionKey(chatJid: string, ownerJid: string): string {
    return `${chatJid}:${normalizeUserJid(ownerJid) || ownerJid}`;
  }

  private clearByOwnerAndChat(chatJid: string, candidates: readonly string[]): void {
    const normSet = new Set(candidates.map(normalizeUserJid).filter(Boolean));
    for (const [k, sess] of this.sessions.entries()) {
      if (sess.chatJid === chatJid && sess.ownerCandidates.some((c) => normSet.has(c))) {
        this.sessions.delete(k);
      }
    }
  }

  private findSession(
    chatJid: string,
    candidates: readonly string[],
    nowMs: number,
  ): { key: string; session: SuperRedeemWizardSession } | null {
    this.sweepExpired(nowMs);
    const normSet = new Set(candidates.map(normalizeUserJid).filter(Boolean));
    for (const [k, sess] of this.sessions.entries()) {
      if (sess.chatJid === chatJid && sess.ownerCandidates.some((c) => normSet.has(c))) {
        return { key: k, session: sess };
      }
    }
    return null;
  }

  private sweepExpired(nowMs: number): void {
    for (const [k, sess] of this.sessions.entries()) {
      if (nowMs >= sess.expiresAtMs) this.sessions.delete(k);
    }
    while (this.sessions.size >= WIZARD_MAX_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      if (!oldestKey) break;
      this.sessions.delete(oldestKey);
    }
  }
}

export const globalRedeemWizardService = new GlobalRedeemWizardService();
