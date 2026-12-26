import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  applyPrestigeMoneyBoost,
  getStartupDividendPayout,
  getStartupMaxEmployees,
  getStartupUpgradeCost,
  getStartupValuation,
  STARTUP_CREATE_COST,
  STARTUP_DIVIDEND_COOLDOWN_MS,
  STARTUP_DIVIDEND_MAX_CYCLES,
  STARTUP_MAX_LEVEL,
  STARTUP_MIN_PLAYER_LEVEL,
  STARTUP_RECRUIT_COST,
} from "../careerPrestigeCatalog";
import { parseRpgState, serializeRpgState, withStartup } from "../rpgState";
import type { StartupOverview } from "./career.types";
import { CareerAdvancement } from "./careerAdvancement";

export abstract class Startup extends CareerAdvancement {
  async getStartupOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<StartupOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    if (!state.startup) {
      return { startup: null, moneyBalance: profile.moneyBalance };
    }

    const s = state.startup;
    const elapsed = Math.max(0, now.getTime() - s.lastDividendAt);
    const pendingCycles =
      s.lastDividendAt <= 0
        ? 1
        : Math.min(STARTUP_DIVIDEND_MAX_CYCLES, Math.floor(elapsed / STARTUP_DIVIDEND_COOLDOWN_MS));
    const cd =
      s.lastDividendAt > 0 && pendingCycles === 0
        ? STARTUP_DIVIDEND_COOLDOWN_MS - elapsed
        : 0;

    return {
      startup: {
        name: s.name,
        level: s.level,
        employees: s.employees,
        maxEmployees: getStartupMaxEmployees(s.level),
        valuation: getStartupValuation(s.level, s.employees),
        dividendPayout: applyPrestigeMoneyBoost(
          getStartupDividendPayout(s.level, s.employees),
          state.prestige,
        ),
        dividendCooldownMs: cd,
        pendingCycles,
        nextUpgradeCost: s.level < STARTUP_MAX_LEVEL ? getStartupUpgradeCost(s.level) : null,
      },
      moneyBalance: profile.moneyBalance,
    };
  }

  async createStartup(
    groupJid: string,
    userJid: string,
    rawName: string,
    now: Date = new Date(),
  ): Promise<{ name: string; costPaid: bigint; currentMoney: bigint }> {
    const name = rawName.trim().replace(/\s+/g, " ");
    if (name.length < 3 || name.length > 28) {
      throw new AppUserError("Nama startup harus 3 sampai 28 karakter. Contoh: .buatstartup PT Minji Jaya");
    }

    const nowMs = now.getTime();
    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, nowMs, "mendirikan startup");
      if (state.startup) {
        throw new AppUserError(`Kamu sudah memiliki startup *${state.startup.name}*!`);
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < STARTUP_MIN_PLAYER_LEVEL) {
        throw new AppUserError(
          `Mendirikan startup membutuhkan minimal *Level ${String(STARTUP_MIN_PLAYER_LEVEL)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup*!`,
        );
      }
      if (profile.moneyBalance < STARTUP_CREATE_COST) {
        throw new AppUserError(
          `Modal pendirian startup ${formatRupiah(STARTUP_CREATE_COST)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const nextState = withStartup(state, {
        name,
        level: 1,
        employees: 1,
        lastDividendAt: nowMs,
      });

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: STARTUP_CREATE_COST } },
        data: {
          moneyBalance: { decrement: STARTUP_CREATE_COST },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup mendirikan startup.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -STARTUP_CREATE_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `create_startup:${name}`,
        },
        tx,
      );

      return { name, costPaid: STARTUP_CREATE_COST, currentMoney: updated.moneyBalance };
    });
  }

  async recruitEmployees(
    groupJid: string,
    userJid: string,
    count = 1,
  ): Promise<{ startupName: string; added: number; totalEmployees: number; costPaid: bigint; currentMoney: bigint }> {
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new AppUserError("Jumlah rekruit karyawan harus 1 sampai 20.");
    }

    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "merekrut karyawan startup");
      if (!state.startup) {
        throw new AppUserError("Kamu belum punya startup. Buat dulu dengan .buatstartup <nama>.");
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < STARTUP_MIN_PLAYER_LEVEL) {
        throw new AppUserError(
          `Mengelola startup membutuhkan minimal *Level ${String(STARTUP_MIN_PLAYER_LEVEL)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup*!`,
        );
      }

      const maxEmp = getStartupMaxEmployees(state.startup.level);
      if (state.startup.employees + count > maxEmp) {
        throw new AppUserError(
          `Kapasitas maksimal karyawan Lv.${String(state.startup.level)} adalah ${String(maxEmp)} orang (saat ini ${String(state.startup.employees)}). Upgrade dulu pakai .upgradestartup!`,
        );
      }

      const cost = STARTUP_RECRUIT_COST * BigInt(count);
      if (profile.moneyBalance < cost) {
        throw new AppUserError(
          `Biaya rekruit ${String(count)} karyawan = ${formatRupiah(cost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const totalEmployees = state.startup.employees + count;
      const nextState = withStartup(state, { ...state.startup, employees: totalEmployees });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: cost } },
        data: {
          moneyBalance: { decrement: cost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup untuk rekruit karyawan.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -cost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `startup_recruit:${String(count)}`,
        },
        tx,
      );

      return {
        startupName: state.startup.name,
        added: count,
        totalEmployees,
        costPaid: cost,
        currentMoney: updated.moneyBalance,
      };
    });
  }

  async upgradeStartup(
    groupJid: string,
    userJid: string,
  ): Promise<{ startupName: string; newLevel: number; maxEmployees: number; costPaid: bigint; currentMoney: bigint }> {
    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "meng-upgrade startup");
      if (!state.startup) {
        throw new AppUserError("Kamu belum punya startup. Buat dulu dengan .buatstartup <nama>.");
      }
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < STARTUP_MIN_PLAYER_LEVEL) {
        throw new AppUserError(
          `Mengelola startup membutuhkan minimal *Level ${String(STARTUP_MIN_PLAYER_LEVEL)}* (levelmu saat ini Lv.${String(playerLevel)}). Naikkan lewat *.levelup*!`,
        );
      }
      if (state.startup.level >= STARTUP_MAX_LEVEL) {
        throw new AppUserError(`Startup *${state.startup.name}* sudah di level maksimal (Lv.${String(STARTUP_MAX_LEVEL)})!`);
      }

      const cost = getStartupUpgradeCost(state.startup.level);
      if (profile.moneyBalance < cost) {
        throw new AppUserError(
          `Biaya upgrade ke Lv.${String(state.startup.level + 1)} = ${formatRupiah(cost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const newLevel = state.startup.level + 1;
      const nextState = withStartup(state, { ...state.startup, level: newLevel });
      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: cost } },
        data: {
          moneyBalance: { decrement: cost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (res.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup upgrade startup.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -cost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `startup_upgrade:lv${String(newLevel)}`,
        },
        tx,
      );

      return {
        startupName: state.startup.name,
        newLevel,
        maxEmployees: getStartupMaxEmployees(newLevel),
        costPaid: cost,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
