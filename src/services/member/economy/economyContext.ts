import type { GroupMemberProfile } from "@prisma/client";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { levelUpNotifierService, type LevelUpNotification } from "../levelUpNotifier.service";
import { MemberProfileNotFoundError } from "../../../types/memberEconomy";
import type { TransactionalDb, ProfileStore, TxStore } from "./economy.ports";

export abstract class EconomyContext {
  constructor(
    protected readonly profileRepo: ProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: TxStore = new GroupMemberTransactionRepository(),
    protected readonly db: TransactionalDb = prisma,
    protected readonly levelUpNotifier: {
      notifyLevelUp(event: LevelUpNotification): Promise<void>;
    } = levelUpNotifierService,
  ) {}

  async findOrCreateProfile(groupJid: string, userJid: string): Promise<GroupMemberProfile> {
    return this.profileRepo.findOrCreate(groupJid, userJid);
  }

  async findProfile(groupJid: string, userJid: string): Promise<GroupMemberProfile> {
    const profile = await this.profileRepo.findByGroupAndUser(groupJid, userJid);
    if (!profile) {
      throw new MemberProfileNotFoundError(groupJid, userJid);
    }
    return profile;
  }

  async findBestLimitProfileForPrivateChat(
    userJid: string,
    minLimit: number,
  ): Promise<GroupMemberProfile | null> {
    const profiles = await this.profileRepo.findActiveByUser(userJid);
    return profiles.find((p) => p.limitBalance >= minLimit) ?? null;
  }

  async findEligiblePrivateProfiles(
    candidateJids: readonly string[],
    minLimit: number,
  ): Promise<GroupMemberProfile[]> {
    const deduped = new Map<string, GroupMemberProfile>();
    for (const jid of [...new Set(candidateJids.filter(Boolean))]) {
      const profiles = await this.profileRepo.findActiveByUser(jid);
      for (const p of profiles) {
        if (p.limitBalance < minLimit) continue;
        const prev = deduped.get(p.groupJid);
        if (!prev || p.limitBalance > prev.limitBalance) {
          deduped.set(p.groupJid, p);
        }
      }
    }
    return [...deduped.values()].sort((a, b) => b.limitBalance - a.limitBalance);
  }
}
