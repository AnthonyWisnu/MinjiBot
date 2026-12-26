import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { prisma } from "../../repositories/prismaClient";
import type { GroupEventTenantClient } from "../group/groupEventState.store";
import {
  AI_COOLDOWN_MS,
  AI_MAX_CONTEXT_CHARS,
  AI_MAX_PROMPT_CHARS,
  AI_MAX_TOKENS,
  type AiPersona,
  OPENROUTER_API_URL,
  type OpenRouterCompletionResponse,
  SYSTEM_PROMPTS,
  extractAnswerText,
  prepareVisionImageDataUrl,
} from "./openRouter.prompts";
import { OpenRouterQuotaTracker } from "./openRouterQuota.helper";

export {
  AI_COOLDOWN_MS,
  AI_MAX_CONTEXT_CHARS,
  AI_MAX_PROMPT_CHARS,
  AI_MAX_TOKENS,
  type AiPersona,
  OPENROUTER_API_URL,
  prepareVisionImageDataUrl,
};

const AI_REQUEST_TIMEOUT_MS = 25_000;

export interface OpenRouterAskInput {
  groupJid: string;
  userJid: string;
  prompt: string;
  persona: AiPersona;
  imageDataUrl?: string;
  maxPromptChars?: number;
  bypassCooldown?: boolean;
  now?: Date;
}

export interface OpenRouterAskResult {
  answer: string;
  model: string;
  remainingGroupQuota: number;
  dailyQuotaLimit: number;
}

interface OpenRouterConfig {
  apiKey?: string;
  model: string;
  dailyQuotaPerGroup: number;
  fetchFn?: typeof fetch;
  tenantClient?: GroupEventTenantClient | null;
}

export class OpenRouterService {
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly dailyQuotaPerGroup: number;
  private readonly fetchFn: typeof fetch;
  private readonly quota: OpenRouterQuotaTracker;

  constructor(config?: Partial<OpenRouterConfig>) {
    this.apiKey = config && "apiKey" in config ? config.apiKey : env.OPENROUTER_API_KEY;
    this.model = config?.model ?? env.OPENROUTER_MODEL;
    this.dailyQuotaPerGroup = config?.dailyQuotaPerGroup ?? env.AI_DAILY_QUOTA_PER_GROUP;
    this.fetchFn = config?.fetchFn ?? fetch;
    const tenantClient =
      config && "tenantClient" in config
        ? (config.tenantClient ?? undefined)
        : config === undefined
          ? prisma.tenantGroup
          : undefined;
    this.quota = new OpenRouterQuotaTracker(
      this.dailyQuotaPerGroup,
      () => this.isConfigured(),
      tenantClient,
    );
  }

  syncDailyUsageFromTenantState(
    groupJid: string,
    rawGroupEventState: unknown,
    now: Date = new Date(),
  ): void {
    this.quota.syncFromTenantState(groupJid, rawGroupEventState, now);
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  getModel(): string {
    return this.model;
  }

  getDailyQuotaLimit(): number {
    return this.dailyQuotaPerGroup;
  }

  getRemainingGroupQuota(groupJid: string, now: Date = new Date()): number {
    return this.quota.getRemainingGroupQuota(groupJid, now);
  }

  validateBeforeLimitReserve(input: {
    groupJid: string;
    userJid: string;
    prompt: string;
    maxPromptChars?: number;
    bypassCooldown?: boolean;
    now?: Date;
  }): string {
    return this.quota.validateBeforeLimitReserve(input);
  }

  getRemainingCooldownMs(groupJid: string, userJid: string, nowMs = Date.now()): number {
    return this.quota.getRemainingCooldownMs(groupJid, userJid, nowMs);
  }

  async ask(input: OpenRouterAskInput): Promise<OpenRouterAskResult> {
    const now = input.now ?? new Date();
    const { cleanedPrompt, prevCooldown } = await this.quota.reserveUsageSlot(input, now, now.getTime());

    const apiKey = this.apiKey?.trim() ?? "";
    const userContent = input.imageDataUrl
      ? [
          { type: "text", text: cleanedPrompt },
          { type: "image_url", image_url: { url: input.imageDataUrl } },
        ]
      : cleanedPrompt;
    const temperature =
      input.persona === "simi" || input.persona === "roast" || input.persona === "pantunai"
        ? 0.9
        : input.persona === "ocr" || input.persona === "perbaiki"
          ? 0.2
          : 0.7;

    try {
      const response = await this.executeFetch(apiKey, input.persona, userContent, temperature);
      const payload = await this.parseCompletionPayload(response);
      const answer = extractAnswerText(payload);
      if (!answer) {
        throw new AppUserError("AI tidak memberikan jawaban. Coba ubah sedikit kalimat pertanyaanmu.");
      }

      return {
        answer,
        model: this.model,
        remainingGroupQuota: this.getRemainingGroupQuota(input.groupJid, now),
        dailyQuotaLimit: this.dailyQuotaPerGroup,
      };
    } catch (error: unknown) {
      await this.quota.rollbackUsageSlot(input.groupJid, input.userJid, now, prevCooldown);
      throw error;
    }
  }

  private async executeFetch(
    apiKey: string,
    persona: AiPersona,
    userContent: string | ({ type: string; text?: string; image_url?: { url: string } })[],
    temperature: number,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchFn(OPENROUTER_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://github.com/AnthonyWisnu/MinjiBot",
          "X-Title": "MinjiBot",
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: AI_MAX_TOKENS,
          temperature,
          messages: [
            { role: "system", content: SYSTEM_PROMPTS[persona] },
            { role: "user", content: userContent },
          ],
        }),
        signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
      });
    } catch (error: unknown) {
      logger.warn({ err: error, model: this.model }, "OpenRouter network or timeout error");
      throw new AppUserError("AI sedang tidak merespons saat ini. Coba lagi beberapa saat ya.");
    }

    if (!response.ok) {
      const status = response.status;
      logger.warn({ status, model: this.model }, "OpenRouter returned non-OK HTTP status");
      if (status === 401 || status === 402) {
        throw new AppUserError(
          "Layanan AI sedang tidak tersedia sementara. Silakan hubungi Pemilik Bot atau coba lagi nanti.",
        );
      }
      if (status === 429) {
        throw new AppUserError("Layanan AI sedang ramai, coba tanya lagi beberapa detik lagi ya.");
      }
      throw new AppUserError("Layanan AI sedang mengalami gangguan sementara. Coba lagi nanti ya.");
    }

    return response;
  }

  private async parseCompletionPayload(response: Response): Promise<OpenRouterCompletionResponse> {
    try {
      return (await response.json()) as OpenRouterCompletionResponse;
    } catch {
      throw new AppUserError("Respons AI tidak dapat dibaca. Coba ulangi pertanyaanmu ya.");
    }
  }
}

export const openRouterService = new OpenRouterService();
