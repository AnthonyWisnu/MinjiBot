import { formatRupiah } from "../../utils/currency";
import type { GameRewardResult } from "./rewards/rewardBase";

export function formatQuizOutcomeRewardLines(reward: GameRewardResult): string[] {
  if (reward.reason === "cooldown") {
    const sec = Math.max(1, Math.ceil((reward.remainingCooldownMs ?? 15_000) / 1000));
    return [`Cooldown hadiah game aktif (${String(sec)} detik), ronde ini tidak menambah hadiah.`];
  }
  if (reward.capped || reward.reason === "daily_cap") {
    const xpLine = reward.xp > 0 ? ` XP hiburan: +${String(reward.xp)} XP.` : "";
    return [
      `Info: Kuota hadiah harian kamu sudah penuh (20/20 menang).${xpLine} Kamu tetap bisa bermain untuk seru-seruan dan peringkat .topmenang.`,
    ];
  }
  const bonusTag =
    reward.levelMultiplier && reward.levelMultiplier > 1
      ? ` (Bonus Lv x${String(reward.levelMultiplier)})`
      : "";
  return [
    `Poin bertambah: +${String(reward.points)} | XP bertambah: +${String(reward.xp)}`,
    `Uang bertambah: +${formatRupiah(reward.money)}${bonusTag}`,
  ];
}
