import { XpEvents } from "./economy/group/xpEvents";

export { XP_EVENT_MIN_DURATION_MS, XP_EVENT_DEFAULT_DURATION_MS, XP_EVENT_MAX_DURATION_MS } from "./economy/group/groupEconomy.constants";
export type { GroupEconomyReport, ProfileThemesOverview, BuyThemeResult, EquipThemeResult } from "./economy/group/groupEconomy.types";
export { parseXpEventDurationMs, parseXpEventMultiplier } from "./economy/group/xpEventParsing";

export class GroupEconomyControlService extends XpEvents {}

export const groupEconomyControlService = new GroupEconomyControlService();
