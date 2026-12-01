import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import {
  DEPOSITO_DAILY_INTEREST_PERCENT,
  DEPOSITO_EARLY_PENALTY_PERCENT,
  DEPOSITO_MAX_INTEREST_DAYS,
  DEPOSITO_MAX_PRINCIPAL,
  DEPOSITO_MIN_AMOUNT,
} from "../../../services/rpg/rpgExpansionCatalog";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah, parseBigIntAmountOrAll } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";

export async function handleDeposito(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const arg = context.args[0]?.trim().toLowerCase();

    if (!arg || arg === "info" || arg === "status") {
      const info = await rpgExpansionService.getDepositoInfo(context.chatJid, sender);
      if (!info.active) {
        await context.reply(
          [
            "╭─〔 BANK DEPOSITO 〕─╮",
            `│ Nasabah : ${tagOf(sender)}`,
            `│ Status  : Belum aktif`,
            `│ Bunga   : *${String(DEPOSITO_DAILY_INTEREST_PERCENT)}% / 24 jam* (maks ${String(DEPOSITO_MAX_INTEREST_DAYS)} hari)`,
            `│ Minimal : ${formatCompactRupiah(DEPOSITO_MIN_AMOUNT)}`,
            `│ Maksimal: ${formatCompactRupiah(DEPOSITO_MAX_PRINCIPAL)}`,
            `│ Cair sebelum 7 hari: penalti ${String(DEPOSITO_EARLY_PENALTY_PERCENT)}% dari pokok`,
            `│ Dompet  : *${formatCompactRupiah(info.moneyBalance)}*`,
            "╰────────────────────╯",
            "",
            "*Cara Buka:* `.deposito <jumlah|all>`",
          ].join("\n"),
          { mentions: [sender] },
        );
        return;
      }

      await context.reply(
        [
          "╭─〔 BANK DEPOSITO AKTIF 〕─╮",
          `│ Nasabah  : ${tagOf(sender)}`,
          `│ Pokok    : *${formatCompactRupiah(info.principal)}*`,
          `│ Durasi   : ${String(info.daysHeld)} hari (${String(info.ratePercent)}%/hari)`,
          `│ Bunga    : *+${formatCompactRupiah(info.accruedInterest)}*`,
          `│ Penalti cair sekarang: ${formatCompactRupiah(info.earlyPenalty)}`,
          `│ Nilai    : *${formatCompactRupiah(info.totalWithdrawValue)}*`,
          "╰──────────────────────────╯",
          "",
          "*Cairkan:* `.cairdeposito` atau `.deposito cair`",
        ].join("\n"),
        { mentions: [sender] },
      );
      return;
    }

    if (arg === "cair" || arg === "tarik" || arg === "withdraw") {
      await handleCairDeposito(context);
      return;
    }

    const parsed = parseBigIntAmountOrAll(arg);
    if (!parsed) {
      await context.reply(
        "Format: .deposito <jumlah|all|info|cair>\nContoh: .deposito 50jt atau .deposito all",
      );
      return;
    }

    const res = await rpgExpansionService.openDeposito(context.chatJid, sender, parsed);
    await context.reply(
      [
        "*── [ DEPOSITO DIBUKA ] ──*",
        `Nasabah : ${tagOf(sender)}`,
        `Pokok   : ${formatRupiah(res.principal)}`,
        `Bunga   : ${String(res.ratePercent)}% setiap 24 jam (maks ${String(DEPOSITO_MAX_INTEREST_DAYS)} hari)`,
        `Penalti : ${String(DEPOSITO_EARLY_PENALTY_PERCENT)}% dari pokok jika dicairkan sebelum 7 hari`,
        `Dompet  : ${formatRupiah(res.currentMoney)}`,
        "",
        "Ketik *.deposito* untuk cek bunga atau *.cairdeposito* untuk mencairkan.",
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses deposito."));
  }
}

export async function handleCairDeposito(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.withdrawDeposito(context.chatJid, sender);
    await context.reply(
      [
        "*── [ PENCAIRAN DEPOSITO ] ──*",
        `Nasabah : ${tagOf(sender)}`,
        `Pokok   : ${formatRupiah(res.principal)}`,
        `Durasi  : ${String(res.daysHeld)} hari penuh`,
        `Bunga   : +${formatRupiah(res.interest)}`,
        `Penalti : -${formatRupiah(res.earlyPenalty)}`,
        `Diterima: +${formatRupiah(res.totalReceived)}`,
        `Dompet  : ${formatRupiah(res.currentMoney)}`,
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencairkan deposito."));
  }
}
