import type { CommandDefinition } from "../../types/command";
import { crateShopCommands } from "./arena/crateShop.command";
import { giveawayCommands } from "./arena/giveaway.command";
import { lotteryCommands } from "./arena/lottery.command";
import { petArenaCommands } from "./arena/petArena.command";
import { pointDuelCommands } from "./arena/pointDuel.command";
import { quickArenaCommands } from "./arena/quickArena.command";
import { treasuryDonationCommands } from "./arena/treasuryDonation.command";

export { handleSabungPet } from "./arena/petArena.command";

export const arenaGiveawayShopCommands: CommandDefinition[] = [
  ...giveawayCommands,
  ...lotteryCommands,
  ...quickArenaCommands,
  ...pointDuelCommands,
  ...petArenaCommands,
  ...crateShopCommands,
  ...treasuryDonationCommands,
];
