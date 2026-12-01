import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../../errors/appUserError";
import { formatRupiah } from "../../../../utils/currency";
import { normalizeUserJid } from "../../../../utils/jid";
import { generateCorrelationId } from "../../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../concurrencyLock.helper";
import { PROFILE_THEME_CATALOG, PROFILE_THEME_MAP, type ProfileThemeId } from "../../../member/profileThemes";
import { parseRpgState, serializeRpgState, withProfileTheme } from "../../rpgState";
import type { ProfileThemesOverview, BuyThemeResult, EquipThemeResult } from "./groupEconomy.types";
import { GroupEconomyReportService } from "./groupEconomyReport";

export abstract class GroupProfileThemes extends GroupEconomyReportService {
  async getProfileThemesOverview(
    groupJid: string,
    userJid: string,
  ): Promise<ProfileThemesOverview> {
    const normUser = normalizeUserJid(userJid);
    const profile = await this.profileRepo.findOrCreate(groupJid, normUser);
    const state = parseRpgState(profile.rpgState);
    const ownedSet = new Set<ProfileThemeId>(state.ownedThemes);

    return {
      activeTheme: state.profileTheme,
      ownedThemes: [...state.ownedThemes],
      moneyBalance: profile.moneyBalance,
      items: PROFILE_THEME_CATALOG.map((spec) => ({
        spec,
        owned: ownedSet.has(spec.id),
        equipped: state.profileTheme === spec.id,
      })),
    };
  }

  async buyProfileTheme(
    groupJid: string,
    userJid: string,
    themeId: ProfileThemeId,
  ): Promise<BuyThemeResult> {
    const spec = PROFILE_THEME_MAP.get(themeId);
    if (!spec) {
      throw new AppUserError("Kode tema tidak dikenal. Ketik *.temaprofil* untuk melihat daftar tema.");
    }
    if (spec.price <= 0n) {
      throw new AppUserError(
        `Tema *${spec.name}* gratis bawaan! Pasang langsung dengan *.temaprofil pakai ${spec.id}*.`,
      );
    }

    const normUser = normalizeUserJid(userJid);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);

      if (state.ownedThemes.includes(themeId)) {
        throw new AppUserError(
          `Kamu sudah memiliki tema *${spec.name}*! Pasang kapan saja lewat *.temaprofil pakai ${spec.id}*.`,
        );
      }
      if (profile.moneyBalance < spec.price) {
        throw new AppUserError(
          `Dompetmu kurang! Harga tema *${spec.name}* = ${formatRupiah(spec.price)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withProfileTheme(state, themeId);
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: spec.price } },
        data: {
          moneyBalance: { decrement: spec.price },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat membeli tema profil.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -spec.price,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `buy_theme:${spec.id}`,
        },
        tx,
      );

      return {
        spec,
        pricePaid: spec.price,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async equipProfileTheme(
    groupJid: string,
    userJid: string,
    themeId: ProfileThemeId,
  ): Promise<EquipThemeResult> {
    const spec = PROFILE_THEME_MAP.get(themeId);
    if (!spec) {
      throw new AppUserError("Kode tema tidak dikenal. Ketik *.temaprofil* untuk melihat daftar.");
    }

    const normUser = normalizeUserJid(userJid);
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);

      if (!state.ownedThemes.includes(themeId)) {
        throw new AppUserError(
          `Kamu belum memiliki tema *${spec.name}* (${formatRupiah(spec.price)}). Beli dulu dengan *.temaprofil beli ${spec.id}*!`,
        );
      }

      const nextState = withProfileTheme(state, themeId);
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return { spec };
    });
  }
}
