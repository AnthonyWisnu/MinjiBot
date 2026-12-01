import { AppUserError } from "../../errors/appUserError";
import { formatRemainingDuration } from "../../utils/currency";
import { isGroupJid } from "../../utils/jid";
import { KeyedMutex } from "../../utils/keyedMutex";
import { toWibDateKey } from "../../utils/wibDate";
import {
  extractGroupEventStateObject,
  readGroupEventSection,
  writeGroupEventSection,
  type GroupEventTenantClient,
} from "../group/groupEventState.store";
import { AI_COOLDOWN_MS, AI_MAX_CONTEXT_CHARS, AI_MAX_PROMPT_CHARS } from "./openRouter.prompts";

const MAX_COOLDOWN_ENTRIES = 2_000;
const MAX_QUOTA_ENTRIES = 500;

function parsePersistedAiDailyUsage(raw: unknown): { dateKey: string; count: number } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.dateKey !== "string" ||
    obj.dateKey.length === 0 ||
    typeof obj.count !== "number" ||
    !Number.isInteger(obj.count) ||
    obj.count < 0
  ) {
    return null;
  }
  return { dateKey: obj.dateKey, count: obj.count };
}

export class OpenRouterQuotaTracker {
  private readonly userCooldowns = new Map<string, number>();
  private readonly groupDailyUsage = new Map<string, number>();
  private readonly hydratedQuotaGroups = new Set<string>();
  private readonly aiMutex = new KeyedMutex();

  constructor(
    private readonly dailyQuotaPerGroup: number,
    private readonly isConfigured: () => boolean,
    private readonly tenantClient: GroupEventTenantClient | undefined,
  ) {}

  syncFromTenantState(groupJid: string, rawGroupEventState: unknown, now: Date = new Date()): void {
    const obj = extractGroupEventStateObject(rawGroupEventState);
    const parsed = parsePersistedAiDailyUsage(obj.aiDailyUsage);
    const todayKey = toWibDateKey(now);
    const quotaKey = `${groupJid}:${todayKey}`;
    this.hydratedQuotaGroups.add(quotaKey);
    if (parsed?.dateKey !== todayKey) return;
    if (parsed.count > (this.groupDailyUsage.get(quotaKey) ?? 0)) {
      this.groupDailyUsage.set(quotaKey, parsed.count);
    }
  }

  getRemainingGroupQuota(groupJid: string, now: Date = new Date()): number {
    const used = this.groupDailyUsage.get(`${groupJid}:${toWibDateKey(now)}`) ?? 0;
    return Math.max(0, this.dailyQuotaPerGroup - used);
  }

  getRemainingCooldownMs(groupJid: string, userJid: string, nowMs = Date.now()): number {
    const lastUsed = this.userCooldowns.get(`${groupJid}:${userJid}`);
    if (lastUsed === undefined) return 0;
    const elapsed = nowMs - lastUsed;
    return elapsed >= AI_COOLDOWN_MS ? 0 : AI_COOLDOWN_MS - elapsed;
  }

  validateBeforeLimitReserve(input: {
    groupJid: string;
    userJid: string;
    prompt: string;
    maxPromptChars?: number;
    bypassCooldown?: boolean;
    now?: Date;
  }): string {
    if (!this.isConfigured()) {
      throw new AppUserError("Fitur AI belum diaktifkan oleh Owner bot (API Key OpenRouter belum diatur).");
    }

    const maxChars = Math.min(AI_MAX_CONTEXT_CHARS, input.maxPromptChars ?? AI_MAX_PROMPT_CHARS);
    const cleaned = input.prompt.trim();
    if (!cleaned) throw new AppUserError("Tulis pertanyaan atau pesan yang ingin dikirim ke AI.");
    if (cleaned.length > maxChars) {
      throw new AppUserError(
        `Pesan terlalu panjang (${String(cleaned.length)} karakter). Maksimal ${String(maxChars)} karakter biar hemat dan cepat dijawab.`,
      );
    }

    const now = input.now ?? new Date();
    const nowMs = now.getTime();
    if (!input.bypassCooldown) {
      const lastUsed = this.userCooldowns.get(`${input.groupJid}:${input.userJid}`);
      if (lastUsed !== undefined && nowMs - lastUsed < AI_COOLDOWN_MS) {
        throw new AppUserError(
          `Tunggu *${formatRemainingDuration(AI_COOLDOWN_MS - (nowMs - lastUsed))}* lagi sebelum bertanya ke AI.`,
        );
      }
    }

    const used = this.groupDailyUsage.get(`${input.groupJid}:${toWibDateKey(now)}`) ?? 0;
    if (used >= this.dailyQuotaPerGroup) {
      throw new AppUserError(
        `Kuota AI harian grup ini sudah habis (${String(this.dailyQuotaPerGroup)}/${String(this.dailyQuotaPerGroup)}). Kuota akan reset otomatis pukul 00:00 WIB.`,
      );
    }
    return cleaned;
  }

  async reserveUsageSlot(
    input: { groupJid: string; userJid: string; prompt: string; maxPromptChars?: number; bypassCooldown?: boolean },
    now: Date,
    nowMs: number,
  ): Promise<{ cleanedPrompt: string; prevCooldown: number | undefined }> {
    return this.aiMutex.run(input.groupJid, async () => {
      await this.hydrateGroupDailyUsage(input.groupJid, now);
      const cleanedPrompt = this.validateBeforeLimitReserve({ ...input, now });
      const cdKey = `${input.groupJid}:${input.userJid}`;
      const prevCooldown = this.userCooldowns.get(cdKey);
      await this.recordUsage(input.groupJid, input.userJid, now, nowMs);
      return { cleanedPrompt, prevCooldown };
    });
  }

  async rollbackUsageSlot(
    groupJid: string,
    userJid: string,
    now: Date,
    prevCooldown: number | undefined,
  ): Promise<void> {
    await this.aiMutex.run(groupJid, async () => {
      const cdKey = `${groupJid}:${userJid}`;
      if (prevCooldown === undefined) this.userCooldowns.delete(cdKey);
      else this.userCooldowns.set(cdKey, prevCooldown);

      const todayKey = toWibDateKey(now);
      const quotaKey = `${groupJid}:${todayKey}`;
      const nextCount = Math.max(0, (this.groupDailyUsage.get(quotaKey) ?? 0) - 1);
      this.groupDailyUsage.set(quotaKey, nextCount);

      if (this.tenantClient && isGroupJid(groupJid)) {
        await writeGroupEventSection(this.tenantClient, groupJid, "aiDailyUsage", {
          dateKey: todayKey,
          count: nextCount,
        });
      }
    });
  }

  private async hydrateGroupDailyUsage(groupJid: string, now: Date): Promise<void> {
    if (!this.tenantClient || !isGroupJid(groupJid)) return;
    const todayKey = toWibDateKey(now);
    const quotaKey = `${groupJid}:${todayKey}`;
    if (this.hydratedQuotaGroups.has(quotaKey)) return;
    this.hydratedQuotaGroups.add(quotaKey);

    const parsed = parsePersistedAiDailyUsage(await readGroupEventSection(this.tenantClient, groupJid, "aiDailyUsage"));
    if (parsed?.dateKey === todayKey && parsed.count > (this.groupDailyUsage.get(quotaKey) ?? 0)) {
      this.groupDailyUsage.set(quotaKey, parsed.count);
    }
  }

  private async recordUsage(groupJid: string, userJid: string, now: Date, nowMs: number): Promise<void> {
    this.userCooldowns.set(`${groupJid}:${userJid}`, nowMs);
    if (this.userCooldowns.size > MAX_COOLDOWN_ENTRIES) {
      for (const [k, ts] of this.userCooldowns.entries()) {
        if (nowMs - ts > AI_COOLDOWN_MS * 4 || this.userCooldowns.size > MAX_COOLDOWN_ENTRIES) {
          this.userCooldowns.delete(k);
        }
        if (this.userCooldowns.size <= Math.floor(MAX_COOLDOWN_ENTRIES * 0.75)) break;
      }
    }

    const todayKey = toWibDateKey(now);
    const quotaKey = `${groupJid}:${todayKey}`;
    const nextCount = (this.groupDailyUsage.get(quotaKey) ?? 0) + 1;
    this.groupDailyUsage.set(quotaKey, nextCount);
    this.hydratedQuotaGroups.add(quotaKey);

    if (this.groupDailyUsage.size > MAX_QUOTA_ENTRIES) {
      for (const k of this.groupDailyUsage.keys()) {
        if (!k.endsWith(`:${todayKey}`)) {
          this.groupDailyUsage.delete(k);
          this.hydratedQuotaGroups.delete(k);
        }
      }
      while (this.groupDailyUsage.size > MAX_QUOTA_ENTRIES) {
        const oldest = this.groupDailyUsage.keys().next().value;
        if (!oldest) break;
        this.groupDailyUsage.delete(oldest);
        this.hydratedQuotaGroups.delete(oldest);
      }
    }

    if (this.tenantClient && isGroupJid(groupJid)) {
      await writeGroupEventSection(this.tenantClient, groupJid, "aiDailyUsage", {
        dateKey: todayKey,
        count: nextCount,
      });
    }
  }
}
