import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { AppUserError } from "../../../errors/appUserError";
import { resolveEffectiveLevel } from "../../member/level.service";
import {
  CAREER_CATALOG,
  CAREER_MAP,
  CAREER_MAX_LEVEL,
  CAREER_SHIFT_COOLDOWN_MS,
  getRequiredShiftsForPromotion,
  type CareerSpec,
} from "../careerPrestigeCatalog";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withCareer } from "../rpgState";
import type { CareerOverview } from "./career.types";
import { CareerContext } from "./careerContext";

export abstract class CareerOverviewService extends CareerContext {
  async getCareerOverview(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<CareerOverview> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);
    const spec = state.career ? CAREER_MAP.get(state.career.jobId) : undefined;

    return {
      current:
        state.career && spec
          ? {
              spec,
              level: state.career.level,
              shiftsDone: state.career.shiftsDone,
              shiftCooldownMs: getRemainingCooldownMs(
                state,
                "career_shift",
                CAREER_SHIFT_COOLDOWN_MS,
                now.getTime(),
              ),
              nextPromoteCost:
                state.career.level < CAREER_MAX_LEVEL
                  ? spec.promoteCostPerLevel * BigInt(state.career.level)
                  : null,
              requiredShiftsForPromote:
                state.career.level < CAREER_MAX_LEVEL
                  ? getRequiredShiftsForPromotion(state.career.level)
                  : null,
            }
          : null,
      playerLevel: resolveEffectiveLevel(profile),
      prestige: state.prestige,
      catalog: CAREER_CATALOG,
    };
  }

  async applyCareer(groupJid: string, userJid: string, rawJobId: string): Promise<CareerSpec> {
    const spec = CAREER_MAP.get(rawJobId.trim().toLowerCase());
    if (!spec) {
      const list = CAREER_CATALOG.map((c) => c.id).join(", ");
      throw new AppUserError(`Profesi "${rawJobId}" tidak ditemukan. Pilihan: ${list}.`);
    }

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const playerLevel = resolveEffectiveLevel(profile);
      if (playerLevel < spec.minLevel) {
        throw new AppUserError(
          `Profesi *${spec.title}* membutuhkan minimal Level ${String(spec.minLevel)} (levelmu: Lv.${String(playerLevel)}). Naikkan lewat .levelup!`,
        );
      }

      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, Date.now(), "melamar profesi");
      if (state.career?.jobId === spec.id) {
        throw new AppUserError(`Kamu sudah bekerja sebagai *${spec.title}*.`);
      }

      const nextState = withCareer(state, { jobId: spec.id, level: 1, shiftsDone: 0 });
      await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { rpgState: serializeRpgState(nextState) },
      });

      return spec;
    });
  }
}
