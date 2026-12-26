import type { TenantGroup } from "@prisma/client";
import type { AnyMessageContent, WASocket } from "@whiskeysockets/baileys";

import { logger } from "../../config/logger";
import { AppUserError } from "../../errors/appUserError";
import { TenantGroupRepository } from "../../repositories/tenantGroup.repository";
import { resolveParticipantWireJid } from "../../utils/jid";
import { uiBullet, uiHeader } from "../../utils/mobileUi";
import { identityResolverService } from "../identity/identityResolver.service";

const BROADCAST_DELAY_MS = 450;
const RAW_FLAGS = new Set(["-raw", "--raw", "-polos", "--polos"]);
const TAG_FLAGS = new Set(["-tag", "--tag", "-hidetag", "--hidetag"]);
const TENANT_CODE_CANDIDATE_REGEX = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9-]{2,19}$/;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface ParsedBroadcastOptions {
  rawMode: boolean;
  hideTag: boolean;
  tenantCodeCandidate: string | null;
  rawTenantCodeToken: string | null;
  messageBody: string;
}

export interface BroadcastMediaPayload {
  type: "image" | "video";
  buffer: Buffer;
  mimetype?: string;
}

export interface BroadcastExecutionInput {
  socket: WASocket;
  actorJid: string;
  rawArgsText: string;
  quotedText?: string;
  media?: BroadcastMediaPayload | null;
  now?: Date;
}

export interface BroadcastExecutionResult {
  totalTargets: number;
  sentCount: number;
  failedTargets: { tenantCode: string; name: string }[];
  rawMode: boolean;
  hideTag: boolean;
  targetScope: string;
  mediaType: "image" | "video" | "text";
}

export function parseBroadcastCommandInput(rawArgsText: string): ParsedBroadcastOptions {
  let remaining = rawArgsText.trim();
  let rawMode = false;
  let hideTag = false;
  let tenantCodeCandidate: string | null = null;
  let rawTenantCodeToken: string | null = null;

  while (remaining.length > 0) {
    const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(remaining);
    const token = match?.[1] ?? "";
    const rest = match?.[2] ?? "";
    const lower = token.toLowerCase();

    if (RAW_FLAGS.has(lower)) {
      rawMode = true;
      remaining = rest.trimStart();
      continue;
    }

    if (TAG_FLAGS.has(lower)) {
      hideTag = true;
      remaining = rest.trimStart();
      continue;
    }

    if (!tenantCodeCandidate && TENANT_CODE_CANDIDATE_REGEX.test(token)) {
      tenantCodeCandidate = token.toUpperCase();
      rawTenantCodeToken = token;
      remaining = rest.trimStart();
      continue;
    }

    break;
  }

  return {
    rawMode,
    hideTag,
    tenantCodeCandidate,
    rawTenantCodeToken,
    messageBody: remaining.trim(),
  };
}

export function formatBroadcastMessageBody(body: string, rawMode: boolean): string {
  const clean = body.trim();
  if (rawMode) return clean;
  if (!clean) {
    return [uiHeader("PENGUMUMAN RESMI MINJIBOT"), "_Pesan resmi dari Pemilik MinjiBot_"].join("\n");
  }
  return [
    uiHeader("PENGUMUMAN RESMI MINJIBOT"),
    clean,
    "",
    "_Pesan resmi dari Pemilik MinjiBot_",
  ].join("\n");
}

export class SuperOwnerBroadcastService {
  constructor(
    private readonly tenantRepo: Pick<
      TenantGroupRepository,
      "listActive" | "findByTenantCode"
    > = new TenantGroupRepository(),
    private readonly delayMs: number = BROADCAST_DELAY_MS,
  ) {}

  async executeBroadcast(input: BroadcastExecutionInput): Promise<BroadcastExecutionResult> {
    const parsed = parseBroadcastCommandInput(input.rawArgsText);
    const now = input.now ?? new Date();

    let targets: TenantGroup[];
    let targetScope: string;
    let bodyText = parsed.messageBody;

    if (parsed.tenantCodeCandidate) {
      const exactTenant = await this.tenantRepo.findByTenantCode(parsed.tenantCodeCandidate);
      if (exactTenant) {
        if (exactTenant.isBlocked || exactTenant.status !== "ACTIVE") {
          throw new AppUserError(
            `Grup *${exactTenant.tenantCode}* sedang tidak aktif (status: ${exactTenant.status.toLowerCase()}).`,
          );
        }
        if (exactTenant.expiresAt && exactTenant.expiresAt.getTime() <= now.getTime()) {
          throw new AppUserError(`Masa aktif grup *${exactTenant.tenantCode}* sudah berakhir.`);
        }
        targets = [exactTenant];
        targetScope = `${exactTenant.tenantCode} (${exactTenant.name ?? "Tanpa Nama"})`;
      } else if (parsed.tenantCodeCandidate.startsWith("MNJ-")) {
        throw new AppUserError(
          `Kode grup *${parsed.tenantCodeCandidate}* tidak ditemukan. Broadcast dibatalkan agar tidak salah kirim.`,
        );
      } else {
        // Bukan kode tenant di DB; kembalikan token asli ke awal isi pesan
        bodyText = [parsed.rawTenantCodeToken ?? parsed.tenantCodeCandidate, parsed.messageBody]
          .filter(Boolean)
          .join(" ")
          .trim();
        targets = await this.tenantRepo.listActive(now);
        targetScope = `Semua grup aktif (${String(targets.length)} grup)`;
      }
    } else {
      targets = await this.tenantRepo.listActive(now);
      targetScope = `Semua grup aktif (${String(targets.length)} grup)`;
    }

    if (!bodyText && input.quotedText?.trim()) {
      bodyText = input.quotedText.trim();
    }

    if (!bodyText && !input.media) {
      throw new AppUserError(
        [
          "Isi pesan broadcast tidak boleh kosong.",
          "Format: *.bc [-raw] [-tag] [KODE_GRUP] <pesan>*",
          "Contoh:",
          uiBullet("*.bc Mohon maaf atas kendala tadi, bot sudah normal kembali.*"),
          uiBullet("*.bc -tag Update fitur baru sudah aktif!*"),
          uiBullet("*.bc -raw Halo semuanya*"),
          uiBullet("*.bc MNJ-646D Pesan khusus 1 grup*"),
          "(Bisa sambil kirim atau balas foto/video)",
        ].join("\n"),
      );
    }

    if (targets.length === 0) {
      throw new AppUserError("Tidak ada grup aktif yang dapat menerima broadcast.");
    }

    const formattedText = formatBroadcastMessageBody(bodyText, parsed.rawMode);
    let sentCount = 0;
    const failedTargets: { tenantCode: string; name: string }[] = [];

    for (let idx = 0; idx < targets.length; idx += 1) {
      const group = targets[idx];
      if (!group) continue;

      try {
        const mentions = parsed.hideTag
          ? await this.resolveGroupMentions(input.socket, group.groupJid)
          : undefined;
        const payload = this.buildPayload(formattedText, input.media, mentions);
        await input.socket.sendMessage(group.groupJid, payload);
        sentCount += 1;
      } catch (err: unknown) {
        logger.warn(
          { err, groupJid: group.groupJid, tenantCode: group.tenantCode, actorJid: input.actorJid },
          "Gagal mengirim broadcast Super Owner ke grup",
        );
        failedTargets.push({
          tenantCode: group.tenantCode,
          name: group.name ?? "Tanpa Nama",
        });
      }

      if (idx < targets.length - 1 && this.delayMs > 0) {
        await sleep(this.delayMs);
      }
    }

    logger.info(
      {
        actorJid: input.actorJid,
        totalTargets: targets.length,
        sentCount,
        failedCount: failedTargets.length,
        rawMode: parsed.rawMode,
        hideTag: parsed.hideTag,
        mediaType: input.media?.type ?? "text",
      },
      "Broadcast Super Owner selesai",
    );

    return {
      totalTargets: targets.length,
      sentCount,
      failedTargets,
      rawMode: parsed.rawMode,
      hideTag: parsed.hideTag,
      targetScope,
      mediaType: input.media?.type ?? "text",
    };
  }

  private async resolveGroupMentions(socket: WASocket, groupJid: string): Promise<string[]> {
    const metadata = await identityResolverService.getGroupMetadata(socket, groupJid);
    if (!metadata?.participants) return [];
    const seen = new Set<string>();
    for (const participant of metadata.participants) {
      const wireJid = resolveParticipantWireJid(participant);
      if (wireJid) seen.add(wireJid);
    }
    return [...seen];
  }

  private buildPayload(
    text: string,
    media: BroadcastMediaPayload | null | undefined,
    mentions: string[] | undefined,
  ): AnyMessageContent {
    const mentionOpt = mentions && mentions.length > 0 ? { mentions } : {};
    if (media?.type === "image") {
      return {
        image: media.buffer,
        mimetype: media.mimetype ?? "image/jpeg",
        caption: text || undefined,
        ...mentionOpt,
      };
    }
    if (media?.type === "video") {
      return {
        video: media.buffer,
        mimetype: media.mimetype ?? "video/mp4",
        caption: text || undefined,
        ...mentionOpt,
      };
    }
    return {
      text,
      ...mentionOpt,
    };
  }
}

export const superOwnerBroadcastService = new SuperOwnerBroadcastService();
