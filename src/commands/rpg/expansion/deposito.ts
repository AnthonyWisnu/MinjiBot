import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import {
  DEPOSITO_DAILY_INTEREST_PERCENT,
  DEPOSITO_EARLY_PENALTY_PERCENT,
  DEPOSITO_LOCK_MS,
  DEPOSITO_MAX_INTEREST_DAYS,
  DEPOSITO_MAX_PRINCIPAL,
  DEPOSITO_MIN_AMOUNT,
} from "../../../services/rpg/rpgExpansionCatalog";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah, parseBigIntAmountOrAll } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader, uiQuickNav, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";

const DEPOSITO_LOCK_DAYS = Math.max(1, Math.round(DEPOSITO_LOCK_MS / (24 * 60 * 60 * 1000)));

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
            uiHeader("BANK DEPOSITO"),
            uiField("Nasabah", tagOf(sender)),
            uiField("Status", "Belum aktif"),
            uiField("Bunga", `*${String(DEPOSITO_DAILY_INTEREST_PERCENT)}% / 24 jam* (maks ${String(DEPOSITO_MAX_INTEREST_DAYS)} hari)`),
            uiField("Minimal", formatCompactRupiah(DEPOSITO_MIN_AMOUNT)),
            uiField("Maksimal", formatCompactRupiah(DEPOSITO_MAX_PRINCIPAL)),
            uiField("Penalti Awal", `${String(DEPOSITO_EARLY_PENALTY_PERCENT)}% dari pokok jika cair < ${String(DEPOSITO_LOCK_DAYS)} hari`),
            uiBoldField("Dompet", formatCompactRupiah(info.moneyBalance)),
            "",
            uiQuickNav([".deposito <jumlah|all>"]),
          ].join("\n"),
          { mentions: [sender] },
        );
        return;
      }

      await context.reply(
        [
          uiHeader("BANK DEPOSITO AKTIF"),
          uiField("Nasabah", tagOf(sender)),
          uiBoldField("Pokok", formatCompactRupiah(info.principal)),
          uiField("Durasi", `${String(info.daysHeld)} hari (${String(info.ratePercent)}%/hari)`),
          uiBoldField("Bunga", `+${formatCompactRupiah(info.accruedInterest)}`),
          uiField("Penalti Cair Awal", formatCompactRupiah(info.earlyPenalty)),
          uiBoldField("Total Cair", formatCompactRupiah(info.totalWithdrawValue)),
          "",
          uiQuickNav([".cairdeposito", ".deposito cair"]),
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
        uiUsage("BANK DEPOSITO", ".deposito <jumlah|all|info|cair>", [
          ".deposito 50jt",
          ".deposito all",
        ]),
      );
      return;
    }

    const res = await rpgExpansionService.openDeposito(context.chatJid, sender, parsed);
    await context.reply(
      [
        uiHeader("DEPOSITO DIBUKA"),
        uiField("Nasabah", tagOf(sender)),
        uiField("Pokok", formatRupiah(res.principal)),
        uiField("Bunga", `${String(res.ratePercent)}% setiap 24 jam (maks ${String(DEPOSITO_MAX_INTEREST_DAYS)} hari)`),
        uiField("Penalti", `${String(DEPOSITO_EARLY_PENALTY_PERCENT)}% dari pokok jika cair < ${String(DEPOSITO_LOCK_DAYS)} hari`),
        uiField("Dompet", formatRupiah(res.currentMoney)),
        "",
        uiQuickNav([".deposito", ".cairdeposito"]),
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
        uiHeader("PENCAIRAN DEPOSITO"),
        uiField("Nasabah", tagOf(sender)),
        uiField("Pokok", formatRupiah(res.principal)),
        uiField("Durasi", `${String(res.daysHeld)} hari penuh`),
        uiField("Bunga", `+${formatRupiah(res.interest)}`),
        uiField("Penalti", `-${formatRupiah(res.earlyPenalty)}`),
        uiBoldField("Diterima", `+${formatRupiah(res.totalReceived)}`),
        uiField("Dompet", formatRupiah(res.currentMoney)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencairkan deposito."));
  }
}
