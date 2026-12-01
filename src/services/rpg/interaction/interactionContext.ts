import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { defaultRandom, type RandomProvider } from "../../member/randomProvider";
import type { DungeonLobby, PendingBusinessInvite } from "./interaction.types";
import type { GroupRpgProfileStore, GroupRpgTxStore, GroupRpgDb } from "./interaction.ports";

export abstract class InteractionContext {
  protected readonly dungeonLobbies = new Map<string, DungeonLobby>();
  protected readonly pendingBusinessInvites = new Map<string, PendingBusinessInvite>();

  constructor(
    protected readonly profileRepo: GroupRpgProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: GroupRpgTxStore = new GroupMemberTransactionRepository(),
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: GroupRpgDb = prisma,
  ) {}

  clearCacheForSeasonReset(): void {
    this.dungeonLobbies.clear();
    this.pendingBusinessInvites.clear();
  }

  protected abstract assertReadyForDungeon(groupJid: string, userJid: string, nowMs: number, minLevel?: number): Promise<number>;

  protected abstract sweepExpiredLobbies(nowMs: number): void;
}
