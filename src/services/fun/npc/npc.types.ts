import { type NpcCharacterKind, type NpcCharacterGender, type NpcPartnerRelation, type NpcPartnerEntry } from "../../rpg/rpgState";
import type { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { type GroupMemberProfile } from "@prisma/client";
import { type GroupEventTenantClient } from "../../group/groupEventState.store";
import { type AniListCharacterResult } from "../../info/geekNetwork.service";
export interface ResolvedNpcCharacter {
  characterKey: string;
  name: string;
  sourceTitle: string;
  kind: NpcCharacterKind;
  gender: NpcCharacterGender;
  tagline: string;
  imageUrl: string | null;
  imageBuffer: Buffer;
}

export interface GroupNpcClaimEntry {
  characterKey: string;
  ownerJid: string;
  name: string;
  sourceTitle: string;
  relation: NpcPartnerRelation;
  claimedAt: number;
}

export interface NpcCompatibilityRollResult {
  character: ResolvedNpcCharacter;
  score: number;
  verdict: string;
  canPropose: boolean;
  alreadyOwnedBySelf: boolean;
  claimedByOtherJid: string | null;
  claimedByOtherRelation: NpcPartnerRelation | null;
  lockedByMemberPartner: boolean;
  ticketExpiresAt: number | null;
}

export interface NpcProposeResult {
  accepted: boolean;
  characterName: string;
  sourceTitle: string;
  kind: NpcCharacterKind;
  score: number;
  costPaid: bigint;
  xpGained: number;
  partnerCount: number;
  maxSlots: number;
  currentMoney: bigint;
  imageUrl: string | null;
}

export interface NpcDateResult {
  partner: NpcPartnerEntry;
  story: string;
  costPaid: bigint;
  xpGained: number;
  oldAffectionLevel: number;
  newAffectionLevel: number;
  readyToMarry: boolean;
  currentMoney: bigint;
}

export interface NpcMarryResult {
  partner: NpcPartnerEntry;
  costPaid: bigint;
  xpGained: number;
  currentMoney: bigint;
}

export interface NpcSlotBuyResult {
  oldSlots: number;
  newSlots: number;
  costPaid: bigint;
  currentMoney: bigint;
}

export interface NpcBreakupResult {
  removed: NpcPartnerEntry;
  remainingCount: number;
}

export interface NpcRomanceOverview {
  userJid: string;
  ownerLevel: number;
  maxSlots: number;
  primary: NpcPartnerEntry | null;
  partners: NpcPartnerEntry[];
  nextSlotCost: bigint | null;
  lockedByMemberJid: string | null;
}

export interface NpcProfileStore {
  findOrCreate(groupJid: string, userJid: string, tx?: unknown): Promise<GroupMemberProfile>;
}

export interface NpcTxStore {
  create(
    data: {
      profileId: string;
      groupJid: string;
      userJid: string;
      asset: MemberTransactionAsset;
      type: MemberTransactionType;
      amount: number | bigint;
      balanceBefore?: number | bigint;
      balanceAfter?: number | bigint;
      correlationId?: string;
      note?: string;
    },
    tx?: unknown,
  ): Promise<unknown>;
}

export interface NpcTx {
  groupMemberProfile: {
    update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<GroupMemberProfile>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    findUniqueOrThrow(args: { where: Record<string, unknown> }): Promise<GroupMemberProfile>;
  };
}

export interface NpcDb {
  $transaction<T>(fn: (tx: NpcTx) => Promise<T>): Promise<T>;
  tenantGroup?: GroupEventTenantClient;
}

export interface CharacterLookupProvider {
  searchAniListCharacter(queryText: string): Promise<AniListCharacterResult>;
}
