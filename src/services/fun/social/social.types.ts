export interface MarriageProposal {
  groupJid: string;
  proposerJid: string;
  targetJid: string;
  dowry: bigint;
  expiresAt: number;
}

export interface GroupAuctionSession {
  groupJid: string;
  sellerJid: string;
  itemName: string;
  startPrice: bigint;
  currentBid: bigint;
  highestBidderJid: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface MarriageRecordInfo {
  userJid: string;
  spouseJid: string;
  marriedAt: number;
  dowryAmount: bigint;
  xpBonus?: number;
}
