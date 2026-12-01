import { GroupRewards } from "./rewards/groupRewards";

export type { GameRewardResult } from "./rewards/rewardBase";
export class GameRewardService extends GroupRewards {}
export const gameRewardService = new GameRewardService();
