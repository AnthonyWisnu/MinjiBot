import {
  TOP_WEALTH_TAX_MAX_PERCENT,
  TOP_WEALTH_TAX_MIN_PERCENT,
} from "../../../services/rpg/rpgEconomy.service";
import type { CommandContext } from "../../../types/command";
import {
  formatTopTaxDmUsageMessage,
  formatTopTaxGroupUsageMessage,
  formatTopTaxInvalidPercentMessage,
} from "./wealthTax.formatter";

export type ParsedTopTaxArgs =
  | { ok: true; tenantCode: string | null; percent: number }
  | { ok: false; errorMessage: string };

/** Mem-parsing input persentase pajak bulat (opsional berakhiran '%'). */
export function parseTaxPercent(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/%$/, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isInteger(parsed)) return null;
  return parsed;
}

/** Mem-parsing argumen perintah pajak Top 10 untuk konteks DM maupun grup. */
export function parseTopWealthTaxArgs(context: CommandContext): ParsedTopTaxArgs {
  let tenantCode: string | null = null;
  let percent: number | null = null;

  if (!context.isGroup) {
    if (context.args.length < 2) {
      return { ok: false, errorMessage: formatTopTaxDmUsageMessage() };
    }
    tenantCode = (context.args[0] ?? "").trim().toUpperCase();
    percent = parseTaxPercent(context.args[1]);
  } else if (context.args.length === 1) {
    percent = parseTaxPercent(context.args[0]);
  } else if (context.args.length >= 2) {
    const secondAsPct = parseTaxPercent(context.args[1]);
    if (secondAsPct !== null) {
      tenantCode = (context.args[0] ?? "").trim().toUpperCase();
      percent = secondAsPct;
    } else {
      percent = parseTaxPercent(context.args[0]);
    }
  } else {
    return { ok: false, errorMessage: formatTopTaxGroupUsageMessage() };
  }

  if (
    percent === null ||
    percent < TOP_WEALTH_TAX_MIN_PERCENT ||
    percent > TOP_WEALTH_TAX_MAX_PERCENT
  ) {
    return { ok: false, errorMessage: formatTopTaxInvalidPercentMessage() };
  }

  return { ok: true, tenantCode, percent };
}
