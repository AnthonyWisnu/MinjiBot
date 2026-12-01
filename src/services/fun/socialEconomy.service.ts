import { Auction } from "./social/auction";

export {
  CUSTOM_TITLE_PRICE,
  MARRIAGE_DEFAULT_DOWRY,
  MARRIAGE_MIN_DOWRY,
  MARRIAGE_MAX_DOWRY,
  MARRIAGE_PROPOSAL_TTL_MS,
  MARRIAGE_XP_BONUS,
  MARRIAGE_XP_COOLDOWN_MS,
  CLAN_CREATE_PRICE,
  CLAN_MAX_PER_GROUP,
  CLAN_MAX_MEMBERS,
  CLAN_MIN_DONATION,
  AUCTION_MIN_START,
  AUCTION_TTL_MS,
  PRESET_TITLES,
} from "./social/social.constants";
export type {
  MarriageProposal,
  GroupAuctionSession,
  MarriageRecordInfo,
} from "./social/social.types";

export class SocialEconomyService extends Auction {}

export const socialEconomyService = new SocialEconomyService();
