import type { CrateType } from "../rpgState";

export interface GroupBusinessResult {
  ventureName: string;
  profitable: boolean;
  participants: string[];
  capitalPerPerson: bigint;
  netDeltaPerPerson: bigint;
  xpGained: number;
}

export interface PendingBusinessInvite {
  groupJid: string;
  initiatorJid: string;
  invitedPartners: string[];
  acceptedPartners: string[];
  createdAt: number;
  expiresAt: number;
}

export interface GroupBusinessInitiateResult {
  initiatorJid: string;
  invitedPartners: string[];
  capitalPerPerson: bigint;
  expiresInMs: number;
}

export interface GroupBusinessAcceptResult {
  completed: boolean;
  initiatorJid: string;
  acceptedPartners: string[];
  pendingPartners: string[];
  result?: GroupBusinessResult;
}

export interface DungeonLobby {
  groupJid: string;
  hostJid: string;
  players: string[];
  minLevel: number;
  createdAt: number;
  expiresAt: number;
}

export interface DungeonRunResult {
  bossName: string;
  berserk: boolean;
  won: boolean;
  teamPower: number;
  bossPower: number;
  members: {
    userJid: string;
    moneyGained: bigint;
    xpGained: number;
    hpLost: number;
    hpAfter: number;
    crateGained: CrateType | null;
    itemsGained: Record<string, number>;
  }[];
}

export interface AttackPlayerResult {
  success: boolean;
  attackerJid: string;
  targetJid: string;
  attackerPower: number;
  defenderPower: number;
  damageDealt: number;
  targetHpAfter: number;
  attackerHpAfter: number;
  sentToUgd: boolean;
  attackerSentToUgd?: boolean;
  victimProtectedByBpjs?: boolean;
  ugdMinutes: number;
  moneyLooted: bigint;
  failFinePaid?: bigint;
  attackerMoney: bigint;
  targetMoney: bigint;
}
