import { identityResolverService } from "../../services/identity/identityResolver.service";
import { giftService } from "../../services/member/gift.service";
import type { GiftResult } from "../../services/member/gift.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import {
  DuplicateOperationError,
  InsufficientLimitError,
  InsufficientPointsError,
  InvalidAmountError,
} from "../../types/memberEconomy";
import { getBotCanonicalJids, getIdentityCandidateJids, normalizeUserJid } from "../../utils/jid";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";
import { formatUserSafeError } from "../../utils/userSafeError";

function formatGiftResult(result: GiftResult, recipientJid: string, asset: string): string {
  return [
    uiHeader(`KIRIM ${asset.toUpperCase()} BERHASIL`),
    uiField("Penerima", `@${normalizeUserJid(recipientJid).split("@")[0] ?? recipientJid}`),
    uiBoldField("Jumlah", `${result.amountSent.toLocaleString("id-ID")} ${asset}`),
    uiField(`Sisa ${asset.toLowerCase()} kamu`, `${result.senderBalance.toLocaleString("id-ID")} ${asset}`),
  ].join("\n");
}

async function executeGift(context: CommandContext, assetType: "point" | "limit"): Promise<void> {
  if (!context.isGroup || !context.tenantGroup) {
    context.markFailed?.("rejected");
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return;
  }

  const rawRecipient = context.mentionedJids[0];
  if (!rawRecipient) {
    context.markFailed?.("rejected");
    await context.reply(
      assetType === "point"
        ? uiUsage("KIRIM POIN", ".giftpoint @anggota <jumlah>", [".giftpoint @budi 500"])
        : uiUsage("KIRIM LIMIT", ".giftlimit @anggota <jumlah>", [".giftlimit @budi 5"]),
    );
    return;
  }

  const rawAmount = context.args.find((arg) => /^\d+$/.test(arg));
  if (!rawAmount) {
    context.markFailed?.("rejected");
    await context.reply("Jumlah tidak valid. Masukkan angka positif.");
    return;
  }

  const amount = parseInt(rawAmount, 10);

  const recipientJid = await identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    rawRecipient,
  );
  const canonicalSenderJid =
    (await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      context.senderUserJid,
      context.senderAltJids,
    )) || context.senderUserJid;
  const senderAltWithOriginal = [
    ...new Set([context.senderUserJid, ...context.senderAltJids]),
  ];

  const senderCandidates = getIdentityCandidateJids(canonicalSenderJid, senderAltWithOriginal);
  if (
    senderCandidates.includes(recipientJid) ||
    senderCandidates.includes(normalizeUserJid(rawRecipient))
  ) {
    context.markFailed?.("rejected");
    await context.reply("Tidak bisa mengirim ke diri sendiri.");
    return;
  }

  const botJids = getBotCanonicalJids(context.socket);
  if (botJids.has(recipientJid) || botJids.has(normalizeUserJid(rawRecipient))) {
    context.markFailed?.("rejected");
    await context.reply("Tidak bisa mengirim ke bot.");
    return;
  }

  const isMember = await identityResolverService.isGroupMember(
    context.socket,
    context.chatJid,
    rawRecipient,
  );
  if (!isMember) {
    context.markFailed?.("rejected");
    await context.reply("Penerima bukan peserta grup ini.");
    return;
  }

  const participantJids = [recipientJid];

  try {
    const result =
      assetType === "point"
        ? await giftService.giftPoints({
            groupJid: context.chatJid,
            senderJid: canonicalSenderJid,
            senderAltJids: senderAltWithOriginal,
            recipientJid,
            amount,
            idempotencyKey: context.message.key.id ?? undefined,
            participantJids,
            botJids,
          })
        : await giftService.giftLimit({
            groupJid: context.chatJid,
            senderJid: canonicalSenderJid,
            senderAltJids: senderAltWithOriginal,
            recipientJid,
            amount,
            idempotencyKey: context.message.key.id ?? undefined,
            participantJids,
            botJids,
          });

    const assetLabel = assetType === "point" ? "Poin" : "Limit";
    await context.reply(formatGiftResult(result, recipientJid, assetLabel), {
      mentions: [recipientJid],
    });
  } catch (error: unknown) {
    if (error instanceof DuplicateOperationError) {
      context.markFailed?.("rejected");
      await context.reply("Transfer ini sudah pernah dilakukan.");
      return;
    }
    if (error instanceof InsufficientPointsError || error instanceof InsufficientLimitError) {
      context.markFailed?.("rejected");
      await context.reply(error.message || "Saldo tidak cukup untuk transfer.");
      return;
    }
    if (error instanceof InvalidAmountError) {
      context.markFailed?.("rejected");
      await context.reply(error.message);
      return;
    }
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal melakukan transfer. Silakan coba lagi."));
  }
}

export const giftCommands: CommandDefinition[] = [
  {
    name: "giftpoint",
    execute: (context) => executeGift(context, "point"),
  },
  {
    name: "giftlimit",
    execute: (context) => executeGift(context, "limit"),
  },
];
