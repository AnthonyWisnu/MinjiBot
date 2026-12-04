import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { walletBankService } from "../../../services/member/walletBank.service";
import type { CommandContext } from "../../../types/command";
import { InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { isBotUserJid, normalizeUserJid } from "../../../utils/jid";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveCanonicalSender } from "./walletContext";

export async function handleTransferMoney(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  let rawTargetJid: string | null = null;
  let rawAmountArg: string | undefined;

  if (context.mentionedJids.length > 0 && context.mentionedJids[0]) {
    rawTargetJid = normalizeUserJid(context.mentionedJids[0]);
    rawAmountArg = context.args.find((arg) => !arg.startsWith("@"));
  } else if (context.quoted?.participantJid) {
    rawTargetJid = normalizeUserJid(context.quoted.participantJid);
    rawAmountArg = context.args[0];
  } else if (context.args.length >= 2 && context.args[0]) {
    const rawNum = context.args[0].replace(/^@/, "").trim();
    if (/^\d{8,15}$/.test(rawNum)) {
      rawTargetJid = normalizeUserJid(`${rawNum}@s.whatsapp.net`);
      rawAmountArg = context.args[1];
    }
  }

  const amount = parsePositiveBigIntMoneyInput(rawAmountArg);
  if (!rawTargetJid || amount === null) {
    await context.reply(
      "Format salah.\nGunakan: .transfer @user <jumlah> (atau reply pesan target: .transfer <jumlah>)\nContoh: .transfer @user 5jt",
    );
    return;
  }

  try {
    const senderJid = await resolveCanonicalSender(context);
    const targetJid = await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      rawTargetJid,
    );

    if (isBotUserJid(context.socket, rawTargetJid, targetJid)) {
      await context.reply("Tidak dapat mentransfer uang ke bot.");
      return;
    }

    const result = await walletBankService.transferMoney(
      context.chatJid,
      senderJid,
      targetJid,
      amount,
      new Date(),
      {
        senderAltJids: [context.senderJid, ...context.senderAltJids],
        recipientIsMember: await identityResolverService.isGroupMember(context.socket, context.chatJid, targetJid),
      },
    );

    const senderPhone = senderJid.split("@")[0] ?? senderJid;
    const targetPhone = targetJid.split("@")[0] ?? targetJid;

    const feeNote =
      result.feePct && result.feePct > 5n
        ? `${formatRupiah(result.tax)} (Pajak progresif ${String(result.feePct)}% - transfer berulang 24 jam)`
        : formatRupiah(result.tax);

    await context.reply(
      [
        "*TRANSFER UANG BERHASIL*",
        "",
        `*Pengirim*: @${senderPhone}`,
        `*Penerima*: @${targetPhone}`,
        `*Nominal*: ${formatRupiah(result.amount)}`,
        `*Diterima*: ${formatRupiah(result.receivedAmount)}`,
        `*Pajak*: ${feeNote}`,
        `*Sisa Dompet*: ${formatRupiah(result.senderMoneyBalance)}`,
      ].join("\n"),
      { mentions: [senderJid, targetJid] },
    );
  } catch (error: unknown) {
    if (error instanceof InsufficientMoneyError || error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply(formatUserSafeError(error, "Gagal melakukan transfer uang."));
  }
}
