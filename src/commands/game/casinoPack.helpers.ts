import { getCasinoBetCap } from "../../services/game/casino/casinoBet.policy";
import { CASINO_DEFAULT_BET, type SuitChoice } from "../../services/game/casinoPack.service";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import { memberEconomyService } from "../../services/member/memberEconomy.service";
import type { CommandContext } from "../../types/command";
import { minBigInt, parseBigIntAmountOrAll } from "../../utils/currency";

export function tagOf(jid: string): string {
  return `@${jid.split("@")[0] ?? jid}`;
}

export async function resolveCasinoSender(context: CommandContext): Promise<string> {
  return identityResolverService.resolveCanonicalUserJid(
    context.socket,
    context.chatJid,
    context.senderUserJid,
    context.senderAltJids,
  );
}

export async function ensureCasinoGroup(context: CommandContext): Promise<boolean> {
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Permainan ini hanya bisa dimainkan di grup aktif.");
    return false;
  }
  return true;
}

export async function resolveCasinoBetArg(
  groupJid: string,
  userJid: string,
  rawBet: string | undefined,
): Promise<bigint | null> {
  if (!rawBet?.trim()) return CASINO_DEFAULT_BET;
  const parsed = parseBigIntAmountOrAll(rawBet);
  if (parsed === "all") {
    const prof = await memberEconomyService.findOrCreateProfile(groupJid, userJid);
    return minBigInt(prof.moneyBalance, getCasinoBetCap(prof.level));
  }
  return parsed;
}

export function parseSuitChoice(raw: string | undefined): SuitChoice | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "batu" || s === "rock" || s === "b") return "batu";
  if (s === "gunting" || s === "scissors" || s === "g") return "gunting";
  if (s === "kertas" || s === "paper" || s === "k") return "kertas";
  return null;
}
