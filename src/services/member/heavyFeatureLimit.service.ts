import type { GroupMemberProfile, HeavyFeatureType } from "@prisma/client";

import type { TenantFeatureKey } from "../../types/feature";
import { InsufficientLimitError } from "../../types/memberEconomy";
import { getIdentityCandidateJids } from "../../utils/jid";
import { uiBullet, uiHeader, uiSection } from "../../utils/mobileUi";
import { getFeatureCost, getFeatureTenantKey } from "./heavyFeatureCost";
import { MemberEconomyService, generateCorrelationId } from "./memberEconomy.service";

export interface HeavyFeatureReservation {
  groupJid: string;
  userJid: string;
  feature: HeavyFeatureType;
  correlationId: string;
}

export interface ResolvePrivateGroupOptions {
  senderAltJids?: readonly string[];
  isFeatureEnabled?: (groupJid: string, featureKey: TenantFeatureKey) => Promise<boolean>;
  isGroupMember?: (groupJid: string) => Promise<boolean>;
}

// Minimal interfaces for DI and testing.
interface LimitEconomyService {
  findBestLimitProfileForPrivateChat(
    userJid: string,
    minLimit: number,
  ): Promise<GroupMemberProfile | null>;
  findEligiblePrivateProfiles?(
    candidateJids: readonly string[],
    minLimit: number,
  ): Promise<GroupMemberProfile[]>;
  reserveLimit(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    feature: HeavyFeatureType;
    correlationId: string;
  }): Promise<GroupMemberProfile>;
  consumeLimit(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    feature: HeavyFeatureType;
    correlationId: string;
  }): Promise<GroupMemberProfile>;
  refundLimit(input: {
    groupJid: string;
    userJid: string;
    amount: number;
    feature: HeavyFeatureType;
    correlationId: string;
  }): Promise<GroupMemberProfile>;
}

export class HeavyFeatureLimitService {
  constructor(private readonly economyService: LimitEconomyService = new MemberEconomyService()) {}

  /**
   * Generates a stable correlation ID for a feature execution cycle.
   * All three operations (reserve/consume/refund) should share this ID.
   */
  newCorrelationId(): string {
    return generateCorrelationId();
  }

  /**
   * Reserve limit for a feature. Throws InsufficientLimitError if balance insufficient.
   * For private chat resolution: groupJid is the group with highest available limit.
   */
  async reserve(reservation: HeavyFeatureReservation): Promise<void> {
    const cost = getFeatureCost(reservation.feature);
    if (cost === 0) return;

    await this.economyService.reserveLimit({
      groupJid: reservation.groupJid,
      userJid: reservation.userJid,
      amount: cost,
      feature: reservation.feature,
      correlationId: reservation.correlationId,
    });
  }

  /**
   * Consume the reserved limit (permanent deduction after success).
   */
  async consume(reservation: HeavyFeatureReservation): Promise<void> {
    const cost = getFeatureCost(reservation.feature);
    if (cost === 0) return;

    await this.economyService.consumeLimit({
      groupJid: reservation.groupJid,
      userJid: reservation.userJid,
      amount: cost,
      feature: reservation.feature,
      correlationId: reservation.correlationId,
    });
  }

  /**
   * Refund the reserved limit back to available balance (on failure).
   */
  async refund(reservation: HeavyFeatureReservation): Promise<void> {
    const cost = getFeatureCost(reservation.feature);
    if (cost === 0) return;

    await this.economyService.refundLimit({
      groupJid: reservation.groupJid,
      userJid: reservation.userJid,
      amount: cost,
      feature: reservation.feature,
      correlationId: reservation.correlationId,
    });
  }

  async resolvePrivateChatReservationTarget(
    userJid: string,
    feature: HeavyFeatureType,
    options?: ResolvePrivateGroupOptions,
  ): Promise<{ groupJid: string; userJid: string } | null> {
    const cost = getFeatureCost(feature);
    if (cost === 0) return null;

    if (!options) {
      const profile = await this.economyService.findBestLimitProfileForPrivateChat(userJid, cost);
      return profile ? { groupJid: profile.groupJid, userJid: profile.userJid } : null;
    }

    const candidates = getIdentityCandidateJids(userJid, [...(options.senderAltJids ?? [])]);
    const profiles = this.economyService.findEligiblePrivateProfiles
      ? await this.economyService.findEligiblePrivateProfiles(candidates, cost)
      : (
          await Promise.all(
            candidates.map((c) => this.economyService.findBestLimitProfileForPrivateChat(c, cost)),
          )
        ).filter((p): p is GroupMemberProfile => p !== null);

    profiles.sort((a, b) => b.limitBalance - a.limitBalance);
    const featureKey = getFeatureTenantKey(feature);

    for (const profile of profiles) {
      if (featureKey && options.isFeatureEnabled) {
        const enabled = await options.isFeatureEnabled(profile.groupJid, featureKey);
        if (!enabled) continue;
      }
      if (options.isGroupMember) {
        const member = await options.isGroupMember(profile.groupJid);
        if (!member) continue;
      }
      return { groupJid: profile.groupJid, userJid: profile.userJid };
    }

    return null;
  }

  /**
   * For private chat: resolve groupJid from the profile with highest limit balance
   * that can cover the feature cost, passes tenant feature settings, and is an active group member.
   */
  async resolvePrivateChatGroupJid(
    userJid: string,
    feature: HeavyFeatureType,
    options?: ResolvePrivateGroupOptions,
  ): Promise<string | null> {
    const target = await this.resolvePrivateChatReservationTarget(userJid, feature, options);
    return target?.groupJid ?? null;
  }

  /**
   * Returns insufficient balance message for commands.
   */
  getInsufficientLimitMessage(): string {
    return [
      uiHeader("LIMIT TIDAK CUKUP"),
      "Limit kamu belum cukup untuk menggunakan fitur ini.",
      "",
      uiSection("Cara Menambah Limit"),
      uiBullet("Main kuis (*.kuis*, *.family100*, *.tebakkata*) untuk dapat poin"),
      uiBullet("Tukar poin jadi limit lewat *.belilimit <jumlah>*"),
      uiBullet("Klaim hadiah harian lewat *.daily*"),
      uiBullet("Terima kiriman limit dari teman lewat *.giftlimit*"),
    ].join("\n");
  }

  getRefundedMessage(): string {
    return "Proses gagal. Limit kamu tidak terpotong.";
  }
}

export { InsufficientLimitError };
export const heavyFeatureLimitService = new HeavyFeatureLimitService();
