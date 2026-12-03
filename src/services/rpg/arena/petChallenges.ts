import { assertEligibleForP2pEconomy } from "../economy/p2pSecurity.guard";
import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { getPetDisplayName, PET_TIER_WEIGHT } from "../rpgCatalog";
import { PET_ARENA_COOLDOWN_MS } from "../cooldownCatalog";
import { calculateFeaturedPetPower, getRemainingCooldownMs } from "../rpgState";
import {
  PET_ARENA_MIN_BET,
  PET_ARENA_MAX_BET,
  PET_ARENA_CHALLENGE_TTL_MS,
  MAX_ACTIVE_GROUPS,
} from "./arena.constants";
import type { PendingPetArenaChallenge, PetArenaResult } from "./arena.types";
import { evictOldestIfNeeded, getStrongestPet } from "./arena.rules";
import { assertPetArenaFairPlay } from "./petArenaSecurity.helper";
import { resolveEffectiveLevel } from "../../member/level.service";
import { PointDuel } from "./pointDuel";

export abstract class PetChallenges extends PointDuel {
  async createPetArenaChallenge(
    groupJid: string,
    challengerJid: string,
    opponentJid: string,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<PendingPetArenaChallenge> {
    this.sweepPetChallenges(nowMs);
    const normA = normalizeUserJid(challengerJid);
    const normB = normalizeUserJid(opponentJid);
    if (!normA || !normB || normA === normB) {
      throw new AppUserError("Tidak bisa sabung pet melawan diri sendiri!");
    }
    if (bet < PET_ARENA_MIN_BET || bet > PET_ARENA_MAX_BET) {
      throw new AppUserError(
        `Taruhan sabung pet antara ${formatRupiah(PET_ARENA_MIN_BET)} sampai ${formatRupiah(PET_ARENA_MAX_BET)}.`,
      );
    }

    const existing = this.pendingPetChallenges.get(groupJid);
    if (existing && existing.expiresAt > nowMs) {
      throw new AppUserError(
        "Masih ada tantangan sabung pet aktif di grup ini! Ketik *.sabungpet terima* atau *.sabungpet tolak* dulu.",
      );
    }

    const [profA, profB] = await Promise.all([
      this.profileRepo.findOrCreate(groupJid, normA),
      this.profileRepo.findOrCreate(groupJid, normB),
    ]);
    const stateA = assertEligibleForP2pEconomy(profA, nowMs);
    const stateB = assertEligibleForP2pEconomy(profB, nowMs);

    const cdRem = Math.max(
      getRemainingCooldownMs(stateA, "sabungpet", PET_ARENA_COOLDOWN_MS, nowMs),
      getRemainingCooldownMs(stateB, "sabungpet", PET_ARENA_COOLDOWN_MS, nowMs),
    );
    if (cdRem > 0) {
      throw new AppUserError(
        `Pet kamu sedang istirahat! Bisa *.sabungpet* lagi dalam *${formatRemainingDuration(cdRem)}*.`,
      );
    }

    const petA = getStrongestPet(stateA);
    if (!petA) {
      throw new AppUserError(
        "Kamu belum punya Pet! Dapatkan dulu lewat *.open* peti atau kalahkan *.fightkucing*.",
      );
    }
    const petB = getStrongestPet(stateB);
    if (!petB) {
      throw new AppUserError(
        "Lawan belum memiliki Pet di kandangnya (.kandang). Cari penantang lain!",
      );
    }
    if (profA.moneyBalance < bet) {
      throw new AppUserError(
        `Dompetmu kurang untuk taruhan ${formatRupiah(bet)} (dompet: ${formatRupiah(profA.moneyBalance)}).`,
      );
    }
    if (profB.moneyBalance < bet) {
      throw new AppUserError("Dompet lawan belum cukup untuk taruhan sabung pet ini.");
    }

    const baseA = calculateFeaturedPetPower(petA.level, petA.stage);
    const tierA = PET_TIER_WEIGHT[petA.id] * 25;
    const baseB = calculateFeaturedPetPower(petB.level, petB.stage);
    const tierB = PET_TIER_WEIGHT[petB.id] * 25;

    assertPetArenaFairPlay({
      stateA,
      stateB,
      jidA: normA,
      jidB: normB,
      effectiveLevelA: resolveEffectiveLevel({ level: profA.level, experience: profA.experience }),
      effectiveLevelB: resolveEffectiveLevel({ level: profB.level, experience: profB.experience }),
      powerA: baseA + tierA,
      powerB: baseB + tierB,
      bet,
      nowMs,
    });

    evictOldestIfNeeded(this.pendingPetChallenges, MAX_ACTIVE_GROUPS);
    const pending: PendingPetArenaChallenge = {
      groupJid,
      challengerJid: normA,
      opponentJid: normB,
      challengerPet: {
        id: petA.id,
        label: getPetDisplayName(petA.id, petA.stage),
        level: petA.level,
        stage: petA.stage,
        basePower: baseA,
        tierBonus: tierA,
        power: baseA + tierA,
      },
      opponentPet: {
        id: petB.id,
        label: getPetDisplayName(petB.id, petB.stage),
        level: petB.level,
        stage: petB.stage,
        basePower: baseB,
        tierBonus: tierB,
        power: baseB + tierB,
      },
      bet,
      expiresAt: nowMs + PET_ARENA_CHALLENGE_TTL_MS,
    };
    this.pendingPetChallenges.set(groupJid, pending);
    return pending;
  }

  rejectPetArenaChallenge(
    groupJid: string,
    actorJid: string,
    nowMs = Date.now(),
  ): PendingPetArenaChallenge {
    this.sweepPetChallenges(nowMs);
    const pending = this.pendingPetChallenges.get(groupJid);
    if (!pending || pending.expiresAt <= nowMs) {
      this.pendingPetChallenges.delete(groupJid);
      throw new AppUserError("Tidak ada tantangan sabung pet yang sedang menunggu.");
    }
    const normActor = normalizeUserJid(actorJid);
    if (normActor !== pending.challengerJid && normActor !== pending.opponentJid) {
      throw new AppUserError(
        "Hanya penantang atau lawan yang bisa membatalkan tantangan sabung pet.",
      );
    }
    this.pendingPetChallenges.delete(groupJid);
    return pending;
  }

  async acceptPetArenaChallenge(
    groupJid: string,
    acceptorJid: string,
    nowMs = Date.now(),
  ): Promise<PetArenaResult> {
    this.sweepPetChallenges(nowMs);
    const pending = this.pendingPetChallenges.get(groupJid);
    if (!pending || pending.expiresAt <= nowMs) {
      this.pendingPetChallenges.delete(groupJid);
      throw new AppUserError("Tidak ada tantangan sabung pet aktif atau waktunya sudah habis.");
    }
    const normAcceptor = normalizeUserJid(acceptorJid);
    if (normAcceptor !== pending.opponentJid) {
      throw new AppUserError("Hanya member yang ditantang yang bisa menerima sabung pet ini.");
    }
    this.pendingPetChallenges.delete(groupJid);
    return this.fightPetArena(
      groupJid,
      pending.challengerJid,
      pending.opponentJid,
      pending.bet,
      nowMs,
    );
  }

  private sweepPetChallenges(nowMs: number): void {
    for (const [k, c] of this.pendingPetChallenges.entries()) {
      if (c.expiresAt <= nowMs) {
        this.pendingPetChallenges.delete(k);
      }
    }
  }
}
