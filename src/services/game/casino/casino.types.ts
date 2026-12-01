export type SuitChoice = "batu" | "gunting" | "kertas";

export interface BlackjackCard {
  rank: string;
  suit: string;
  value: number;
}

export interface BlackjackSession {
  groupJid: string;
  userJid: string;
  bet: bigint;
  playerHand: BlackjackCard[];
  dealerHand: BlackjackCard[];
  expiresAt: number;
  messageId?: string;
}

export interface HiLowSession {
  groupJid: string;
  userJid: string;
  bet: bigint;
  firstCard: BlackjackCard;
  expiresAt: number;
  messageId?: string;
}

export interface SuitChallenge {
  groupJid: string;
  challengerJid: string;
  opponentJid: string;
  bet: bigint;
  choices: Map<string, SuitChoice>;
  challengerEscrowed: boolean;
  opponentEscrowed: boolean;
  expiresAt: number;
}
