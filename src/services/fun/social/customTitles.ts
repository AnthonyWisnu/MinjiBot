import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { parseRpgState, serializeRpgState, withCustomTitle } from "../../rpg/rpgState";
import { CUSTOM_TITLE_PRICE } from "./social.constants";
import { SocialState } from "./socialState";

export abstract class CustomTitles extends SocialState {
  // ======================== GELAR SULTAN ========================

  async buyCustomTitle(
    groupJid: string,
    userJid: string,
    rawTitle: string,
  ): Promise<{ title: string; remainingMoney: bigint }> {
    const cleaned = rawTitle
      .replace(/[\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length < 2 || cleaned.length > 24) {
      throw new AppUserError("Panjang gelar harus antara 2 sampai 24 karakter.");
    }

    const normUser = normalizeUserJid(userJid);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      if (profile.moneyBalance < CUSTOM_TITLE_PRICE) {
        throw new AppUserError(
          `Uang dompetmu kurang! Harga beli gelar adalah ${formatRupiah(CUSTOM_TITLE_PRICE)} (dompet: ${formatRupiah(profile.moneyBalance)}).`,
        );
      }

      const nextState = withCustomTitle(parseRpgState(profile.rpgState), cleaned);
      let updated: { moneyBalance: bigint };
      if (tx.groupMemberProfile.updateMany && tx.groupMemberProfile.findUniqueOrThrow) {
        const debitRes = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: CUSTOM_TITLE_PRICE } },
          data: {
            moneyBalance: { decrement: CUSTOM_TITLE_PRICE },
            rpgState: serializeRpgState(nextState),
          },
        });
        if (debitRes.count === 0) {
          throw new AppUserError("Saldo dompet tidak cukup untuk membeli gelar.");
        }
        updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      } else {
        updated = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            moneyBalance: { decrement: CUSTOM_TITLE_PRICE },
            rpgState: serializeRpgState(nextState),
          },
        });
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -CUSTOM_TITLE_PRICE,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `buy_title:${cleaned}`,
        },
        tx,
      );

      return { title: cleaned, remainingMoney: updated.moneyBalance };
    });
  }

  async getCurrentTitle(groupJid: string, userJid: string): Promise<string | null> {
    const profile = await this.profileRepo.findOrCreate(groupJid, normalizeUserJid(userJid));
    return parseRpgState(profile.rpgState).customTitle;
  }

  async clearCustomTitle(groupJid: string, userJid: string): Promise<void> {
    const normUser = normalizeUserJid(userJid);
    await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const nextState = withCustomTitle(parseRpgState(profile.rpgState), null);
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });
    });
  }
}
