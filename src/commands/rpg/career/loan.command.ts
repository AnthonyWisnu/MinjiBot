import { careerPrestigeService } from "../../../services/rpg/careerPrestige.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { parseBigIntAmountOrAll } from "../../../utils/currency";
import { uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender } from "./careerContext";
import {
  formatLoanBorrowMessage,
  formatLoanOverviewMessage,
  formatLoanRepayMessage,
} from "./loan.formatter";

async function handleCekUtang(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const sender = await resolveSender(context);
    const info = await careerPrestigeService.getLoanOverview(context.chatJid, sender);
    await context.reply(formatLoanOverviewMessage(sender, info), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengecek tagihan pinjol."));
  }
}

async function handlePinjam(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const parsed = parseBigIntAmountOrAll(context.args[0]);
  if (!parsed || parsed === "all") {
    await context.reply(
      uiUsage("PINJAM DANA", ".pinjam <jumlah>", [".pinjam 20jt"], "Cek plafon sesuai Rank di *.cekutang*."),
    );
    return;
  }
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.borrowLoan(context.chatJid, sender, parsed);
    await context.reply(formatLoanBorrowMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencairkan pinjaman."));
  }
}

async function handleBayarUtang(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const parsed = context.args[0] ? parseBigIntAmountOrAll(context.args[0]) : "all";
  if (!parsed) {
    await context.reply(
      uiUsage("BAYAR UTANG", ".bayarutang [jumlah|all]", [".bayarutang all", ".bayarutang 10jt"]),
    );
    return;
  }
  try {
    const sender = await resolveSender(context);
    const res = await careerPrestigeService.repayLoan(context.chatJid, sender, parsed);
    await context.reply(formatLoanRepayMessage(sender, res), { mentions: [sender] });
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membayar utang."));
  }
}

export const loanCommands: CommandDefinition[] = [
  { name: "pinjam", aliases: ["pinjol"], execute: handlePinjam },
  { name: "bayarutang", aliases: ["lunasi"], execute: handleBayarUtang },
  { name: "cekutang", aliases: ["utang"], execute: handleCekUtang },
];
