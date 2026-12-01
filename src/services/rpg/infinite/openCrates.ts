import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { clampMoneyCredit } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { applyPetExpGain, CRATE_LOOT_SPECS, getPetDisplayName } from "../rpgCatalog";
import {
  MAX_PET_LEVEL,
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  withCrateDelta,
  withItemsDelta,
  withPetState,
  type CrateType,
} from "../rpgState";
import { MAX_OPEN_CRATE_BATCH } from "./infinite.constants";
import type { OpenCrateResult } from "./combatAndGear.types";
import { PetEvolution } from "./petEvolution";

export abstract class OpenCrates extends PetEvolution {
  async openCrate(
    groupJid: string,
    userJid: string,
    crate: CrateType,
    requestedCount = 1,
  ): Promise<OpenCrateResult> {
    if (!Number.isInteger(requestedCount) || requestedCount <= 0 || requestedCount > MAX_OPEN_CRATE_BATCH) {
      throw new AppUserError(`Jumlah buka peti harus antara 1 sampai ${String(MAX_OPEN_CRATE_BATCH)}.`);
    }

    const spec = CRATE_LOOT_SPECS[crate];
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const owned = state.crates[crate];

      if (owned < requestedCount) {
        throw new AppUserError(
          `Kamu hanya punya ${String(owned)}x ${spec.label}. Beli di *.shop buy ${crate} 1* atau cari di *.adventure*!`,
        );
      }

      let rawMoney = 0n;
      let xpGained = 0;
      const itemsGained: Record<string, number> = {};
      const petsGained: OpenCrateResult["petsGained"] = [];
      let nextState = withCrateDelta(state, crate, -requestedCount);

      for (let i = 0; i < requestedCount; i += 1) {
        rawMoney += BigInt(this.random.intBetween(spec.minMoney, spec.maxMoney));
        xpGained += spec.xp;

        const poolCandidates = [...spec.itemPool];
        const rolls = Math.min(Math.max(1, spec.itemRolls), poolCandidates.length);
        for (let r = 0; r < rolls; r += 1) {
          const pickIdx = this.random.intBetween(0, poolCandidates.length - 1);
          const chosenItem = poolCandidates.splice(pickIdx, 1)[0] ?? spec.itemPool[0];
          if (chosenItem) {
            const qty = this.random.intBetween(chosenItem.min, chosenItem.max);
            itemsGained[chosenItem.id] = (itemsGained[chosenItem.id] ?? 0) + qty;
          }
        }

        if (this.random.chance(spec.petChance)) {
          const pet =
            spec.petPool[this.random.intBetween(0, spec.petPool.length - 1)] ?? spec.petPool[0];
          if (pet) {
            const cur = nextState.pets[pet];
            const unlocked = cur.level === 0;
            let nextLevel = cur.level;
            let nextExp = cur.exp;
            if (unlocked) {
              nextLevel = 1;
              nextExp = 0;
            } else if (cur.level < 10) {
              nextLevel = Math.min(MAX_PET_LEVEL, cur.level + 1);
            } else {
              const expAward = applyPetExpGain(cur.level, cur.exp, 2_000, MAX_PET_LEVEL);
              nextLevel = expAward.level;
              nextExp = expAward.exp;
            }
            nextState = withPetState(nextState, pet, {
              level: nextLevel,
              exp: nextExp,
              hunger: 100,
              stage: cur.stage,
            });
            petsGained.push({
              pet,
              petLabel: getPetDisplayName(pet, nextState.pets[pet].stage),
              newLevel: nextLevel,
              unlocked,
            });
          }
        }
      }

      nextState = withItemsDelta(nextState, itemsGained);
      const todayKey = toWibDateKey(new Date());
      const xpReservation = reserveCappedDailyXp(nextState, todayKey, "paidSinkXp", xpGained);
      xpGained = xpReservation.xpGranted;
      nextState = xpReservation.nextState;
      // Uang crate TIDAK dikalikan level agar mustahil menjadi exploit cetak uang (.shop buy -> .open)
      const moneyGained = clampMoneyCredit(profile.moneyBalance, rawMoney);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          moneyBalance: { increment: moneyGained },
          totalMoneyEarned: { increment: moneyGained },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_EARN,
          amount: moneyGained,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `open_${crate}x${String(requestedCount)}`,
        },
        tx,
      );

      const settledProfile = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: moneyGained, correlationId: correlationId,
        txRepo: this.txRepo, now: new Date(),
      });
      return {
        crate,
        crateLabel: spec.label,
        openedCount: requestedCount,
        moneyGained,
        xpGained,
        itemsGained,
        petsGained,
        currentMoney: settledProfile.moneyBalance,
      };
    });
  }
}
