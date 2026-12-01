import type { GameWinInput, GameWinSettlement } from "../../member/economy/gameRewardsEconomy";

export interface SocialGameEconomy {
  awardGameWinBundle?(input: GameWinInput): Promise<GameWinSettlement>;
  creditMoney(input: { groupJid: string; userJid: string; amount: bigint; type: "GAME_REWARD"; scaleByLevel?: boolean; correlationId?: string; note?: string }): Promise<unknown>;
  creditPoints(input: { groupJid: string; userJid: string; amount: number; type: "GAME_REWARD"; correlationId?: string; note?: string }): Promise<unknown>;
  creditXp(input: { groupJid: string; userJid: string; amount: number; type: "GAME_REWARD"; correlationId?: string; note?: string }): Promise<unknown>;
}

export async function settleSocialGameWinner(
  economy: SocialGameEconomy,
  input: GameWinInput,
): Promise<GameWinSettlement> {
  if (economy.awardGameWinBundle) return economy.awardGameWinBundle(input);
  const base = { groupJid: input.groupJid, userJid: input.userJid, type: "GAME_REWARD" as const, correlationId: input.correlationId };
  await Promise.all([
    economy.creditMoney({ ...base, amount: input.money, scaleByLevel: false, note: input.note }),
    economy.creditPoints({ ...base, amount: input.points, note: `${input.note}_points` }),
    economy.creditXp({ ...base, amount: input.xp, note: `${input.note}_xp` }),
  ]);
  return { points: input.points, xp: input.xp, money: input.money, capped: false, levelMultiplier: 1 };
}
