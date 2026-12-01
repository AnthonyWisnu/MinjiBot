import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";
import { lockTenantOperation, lockTenantRow } from "../../../repositories/economyLocks.repository";
import {
  readGroupEventSection,
  writeGroupEventSection,
  writeGroupEventSectionInTx,
} from "../../group/groupEventState.store";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { GroupClanRepository } from "../../../repositories/groupClan.repository";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { KeyedMutex } from "../../../utils/keyedMutex";
import { GroupStateCache } from "../../group/groupStateCache";
import { clampMoneyCredit } from "../../../utils/currency";
import { defaultRandom, type RandomProvider } from "../../member/randomProvider";
import { careerPrestigeService } from "../careerPrestige.service";
import { DEFAULT_GROUP_TREASURY } from "../rpgEconomy.service";
import { MAX_POLITICS_GROUPS } from "./politics.constants";
import type {
  GroupElectionSession,
  GroupPresidency,
  ElectionFinalizeResult,
} from "./politics.types";
import type {
  PoliticsProfileStore,
  PoliticsTxStore,
  PoliticsClanStore,
  PoliticsPrestigeStore,
  PoliticsTx,
  PoliticsDb,
} from "./politics.ports";
import {
  parsePersistedPoliticsSection,
  serializePersistedPoliticsSection,
} from "./politics.persistence";

export abstract class PoliticsState {
  protected readonly elections = new Map<string, GroupElectionSession>();

  protected readonly presidencies = new Map<string, GroupPresidency>();

  protected readonly coupCooldowns = new Map<string, number>();

  protected readonly politicsMutex = new KeyedMutex();
  private readonly politicsCache = new GroupStateCache(
    MAX_POLITICS_GROUPS,
    (groupJid) => {
      this.elections.delete(groupJid);
      this.presidencies.delete(groupJid);
      this.coupCooldowns.delete(groupJid);
      this.clanWarCooldownsByGroup.delete(groupJid);
    },
    (groupJid) => this.politicsMutex.has(groupJid),
  );

  protected readonly clanWarCooldownsByGroup = new Map<string, Map<string, number>>();

  constructor(
    protected readonly profileRepo: PoliticsProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: PoliticsTxStore = new GroupMemberTransactionRepository(),
    protected readonly clanRepo: PoliticsClanStore = new GroupClanRepository(),
    protected readonly prestigeService: PoliticsPrestigeStore = careerPrestigeService,
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: PoliticsDb = prisma,
  ) {}

  clearCacheForSeasonReset(): void {
    this.elections.clear();
    this.presidencies.clear();
    this.coupCooldowns.clear();
    this.politicsCache.clear();
    this.clanWarCooldownsByGroup.clear();
  }

  resetStateForTests(): void {
    this.clearCacheForSeasonReset();
  }

  protected async hydratePoliticsState(groupJid: string): Promise<void> {
    await this.politicsCache.hydrate(
      groupJid,
      () => readGroupEventSection(this.db.tenantGroup, groupJid, "politics"),
      (raw) => {
        const parsed = parsePersistedPoliticsSection(groupJid, raw);
        if (parsed.election) this.elections.set(groupJid, parsed.election);
        if (parsed.presidency) this.presidencies.set(groupJid, parsed.presidency);
        if (parsed.lastCoupAt > 0) this.coupCooldowns.set(groupJid, parsed.lastCoupAt);
        if (parsed.clanWarCooldowns.size > 0)
          this.clanWarCooldownsByGroup.set(groupJid, parsed.clanWarCooldowns);
      },
    );
  }

  protected async lockPoliticsInTx(tx: PoliticsTx, groupJid: string): Promise<void> {
    await lockTenantOperation(tx, groupJid, "politics");
    await lockTenantRow(tx, groupJid);
  }

  protected async persistPoliticsState(
    groupJid: string,
    nowMs?: number,
    tx?: PoliticsTx,
  ): Promise<void> {
    const payload = serializePersistedPoliticsSection(
      this.elections.get(groupJid) ?? null,
      this.presidencies.get(groupJid) ?? null,
      this.coupCooldowns.get(groupJid) ?? 0,
      this.clanWarCooldownsByGroup.get(groupJid),
      nowMs,
    );
    try {
      if (tx?.tenantGroup) {
        await lockTenantOperation(tx, groupJid, "politics");
        await writeGroupEventSectionInTx(tx, tx.tenantGroup, groupJid, "politics", payload);
      } else {
        await writeGroupEventSection(this.db.tenantGroup, groupJid, "politics", payload, true);
      }
      this.politicsCache.remember(groupJid);
    } catch (error) {
      this.politicsCache.forget(groupJid);
      throw error;
    }
  }

  getActivePresident(groupJid: string, now: Date = new Date()): GroupPresidency | null {
    const current = this.presidencies.get(groupJid);
    if (!current) return null;
    if (current.termEndsAt <= now.getTime()) {
      this.presidencies.delete(groupJid);
      return null;
    }
    return current;
  }

  getActiveElection(groupJid: string): GroupElectionSession | null {
    return this.elections.get(groupJid) ?? null;
  }

  protected async getTreasuryBalance(groupJid: string): Promise<bigint> {
    if (!this.db.tenantGroup) {
      return DEFAULT_GROUP_TREASURY;
    }
    const tenant = await this.db.tenantGroup.findUnique({ where: { groupJid } });
    return tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
  }

  protected async creditTreasuryInTx(
    tx: PoliticsTx,
    groupJid: string,
    amount: bigint,
  ): Promise<bigint> {
    if (!tx.tenantGroup || amount <= 0n) {
      return DEFAULT_GROUP_TREASURY;
    }
    const tenant = await tx.tenantGroup.findUnique({ where: { groupJid } });
    const before = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
    const credit = clampMoneyCredit(before, amount);
    if (tenant && credit > 0n) {
      const updated = await tx.tenantGroup.update({
        where: { groupJid },
        data: { treasuryBalance: { increment: credit } },
      });
      return updated.treasuryBalance;
    }
    return before + credit;
  }

  protected async grantXpInTx(
    tx: PoliticsTx,
    groupJid: string,
    userJid: string,
    xpAmount: number,
    note: string,
    correlationId: string,
  ): Promise<GroupMemberProfile> {
    const effectiveXp = applyGroupXpEvent(groupJid, xpAmount);
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
    const updated = await tx.groupMemberProfile.update({
      where: { id: profile.id },
      data: { experience: { increment: effectiveXp } },
    });
    await this.txRepo.create(
      {
        profileId: profile.id,
        groupJid,
        userJid,
        asset: MemberTransactionAsset.EXPERIENCE,
        type: MemberTransactionType.GAME_REWARD,
        amount: effectiveXp,
        balanceBefore: profile.experience,
        balanceAfter: updated.experience,
        correlationId,
        note,
      },
      tx,
    );
    return updated;
  }

  protected abstract finalizeElectionLocked(
    groupJid: string,
    isPrivileged: boolean,
    now?: Date,
  ): Promise<ElectionFinalizeResult>;
}
