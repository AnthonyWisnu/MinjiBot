import { WerewolfActions } from "./werewolf/werewolfActions.service";
export * from "./werewolf/werewolf.models";

export class WerewolfService extends WerewolfActions {}
export const werewolfService = new WerewolfService();
