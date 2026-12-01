import {
  AUTO_WEALTH_TAX_DAILY_CAP,
  AUTO_WEALTH_TAX_THRESHOLD,
  AUTO_WEALTH_TAX_TIER1_BPS,
  AUTO_WEALTH_TAX_TIER3_BPS,
} from "../../services/rpg/autoWealthTax";
import { formatRupiah } from "../../utils/currency";

const percent = (basisPoints: bigint): string =>
  (Number(basisPoints) / 100).toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const WEALTH_TAX_DESCRIPTION =
  `Net Worth di atas ${formatRupiah(AUTO_WEALTH_TAX_THRESHOLD)}, ` +
  `${percent(AUTO_WEALTH_TAX_TIER1_BPS)}-${percent(AUTO_WEALTH_TAX_TIER3_BPS)}% per hari, ` +
  `maksimal ${formatRupiah(AUTO_WEALTH_TAX_DAILY_CAP)} ke Kas Grup`;
