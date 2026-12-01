import { GroupClanRepository } from "../../../repositories/groupClan.repository";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { prisma } from "../../../repositories/prismaClient";
import { readGroupEventSection, writeGroupEventSection } from "../../group/groupEventState.store";
import type { MarriageProposal, GroupAuctionSession } from "./social.types";
import type { SocialProfileStore, SocialTxStore, SocialClanStore } from "./social.ports";
import {
  parsePersistedAuctionSection,
  serializePersistedAuctionSection,
  type SocialDb,
} from "./auction.persistence";

export abstract class SocialState {
  protected readonly proposals = new Map<string, MarriageProposal>(); // groupJid::targetJid
  protected readonly auctions = new Map<string, GroupAuctionSession>(); // groupJid
  private readonly hydratedAuctionGroups = new Set<string>();

  constructor(
    protected readonly profileRepo: SocialProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: SocialTxStore = new GroupMemberTransactionRepository(),
    protected readonly clanRepo: SocialClanStore = new GroupClanRepository(),
    protected readonly db: SocialDb = prisma,
  ) {}

  protected async hydrateAuction(groupJid: string): Promise<void> {
    if (this.hydratedAuctionGroups.has(groupJid)) return;
    this.hydratedAuctionGroups.add(groupJid);

    const raw = await readGroupEventSection(this.db.tenantGroup, groupJid, "auction");
    if (!raw) return;
    const parsed = parsePersistedAuctionSection(groupJid, raw);
    if (parsed) {
      this.auctions.set(groupJid, parsed);
    }
  }

  protected async persistAuction(groupJid: string): Promise<void> {
    await writeGroupEventSection(
      this.db.tenantGroup,
      groupJid,
      "auction",
      serializePersistedAuctionSection(this.auctions.get(groupJid) ?? null),
    );
  }

  clearCacheForSeasonReset(): void {
    this.proposals.clear();
    this.auctions.clear();
    this.hydratedAuctionGroups.clear();
  }
}
