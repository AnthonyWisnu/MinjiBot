import { identityResolverService } from "../../../services/identity/identityResolver.service";
import { walletBankService } from "../../../services/member/walletBank.service";
import type { CommandContext } from "../../../types/command";
import { InsufficientMoneyError, InvalidAmountError } from "../../../types/memberEconomy";
import { formatRupiah, parsePositiveBigIntMoneyInput } from "../../../utils/currency";
import { isBotUserJid, normalizeUserJid } from "../../../utils/jid";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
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
    context.markFailed?.();
    await context.reply(
      uiUsage(
        "TRANSFER UANG",
        ".transfer @anggota <jumlah> (atau reply pesan target: .transfer <jumlah>)",
        [".transfer @anggota 5jt", ".tf @anggota 500rb"],
        "Dana dipotong otomatis dari Bank/ATM dulu, lalu sisa dari Dompet.",
      ),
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
      context.markFailed?.();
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
        ? `${formatRupiah(result.tax)} (Pajak progresif ${String(result.feePct)}%, masuk Kas Negara)`
        : `${formatRupiah(result.tax)} (Masuk Kas Negara)`;

    const bankPaid = result.bankPaid ?? 0n;
    const walletPaid = result.walletPaid ?? 0n;
    const sourceLabel =
      bankPaid > 0n && walletPaid > 0n
        ? `Bank ${formatRupiah(bankPaid)} + Dompet ${formatRupiah(walletPaid)}`
        : bankPaid > 0n
          ? "Bank/ATM"
          : "Dompet";

    await context.reply(
      [
        uiHeader("TRANSFER UANG BERHASIL"),
        uiField("Pengirim", `@${senderPhone}`),
        uiField("Penerima", `@${targetPhone}`),
        uiBoldField("Nominal", formatRupiah(result.amount)),
        uiBoldField("Diterima", formatRupiah(result.receivedAmount)),
        uiField("Pajak", feeNote),
        uiField("Sumber Dana", sourceLabel),
        ...(result.senderBankBalance !== undefined
          ? [uiField("Sisa Bank", formatRupiah(result.senderBankBalance))]
          : []),
        uiField("Sisa Dompet", formatRupiah(result.senderMoneyBalance)),
      ].join("\n"),
      { mentions: [senderJid, targetJid] },
    );
  } catch (error: unknown) {
    context.markFailed?.();
    if (error instanceof InsufficientMoneyError || error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply(formatUserSafeError(error, "Gagal melakukan transfer uang."));
  }
}
