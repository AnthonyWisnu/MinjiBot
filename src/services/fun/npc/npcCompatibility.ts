import type { NpcCompatibilityRollResult } from "./npc.types";
import { NPC_COMPAT_THRESHOLD, NPC_TICKET_TTL_MS } from "./npc.constants";
import { normalizeUserJid } from "../../../utils/jid";
import { parseRpgState, getRemainingCooldownMs, withUpdatedCooldown, withNpcRomance, serializeRpgState } from "../../rpg/rpgState";
import { NPC_ROLL_COOLDOWN_MS } from "../../rpg/cooldownCatalog";
import { AppUserError } from "../../../errors/appUserError";
import { formatRemainingDuration } from "../../../utils/currency";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { NpcContext } from "./npcContext";

export abstract class NpcCompatibility extends NpcContext {


  async rollCompatibility(
    groupJid: string,
    userJid: string,
    rawQuery: string,
    now: Date = new Date(),
  ): Promise<NpcCompatibilityRollResult> {
    const normUser = normalizeUserJid(userJid);
    const nowMs = now.getTime();

    const preProfile = await this.profileRepo.findOrCreate(groupJid, normUser);
    const preState = parseRpgState(preProfile.rpgState);
    const remCd = getRemainingCooldownMs(preState, "npc_cocok", NPC_ROLL_COOLDOWN_MS, nowMs);
    if (remCd > 0) {
      throw new AppUserError(
        `Radar kecocokan masih mengisi ulang energi. Tunggu *${formatRemainingDuration(remCd)}* lagi sebelum roll karakter berikutnya!`,
      );
    }

    const character = await this.resolveCharacter(rawQuery);
    const claims = await this.hydrateClaims(groupJid);
    const existingClaim = claims.get(character.characterKey);

    // Gacha roll: 15% peluang tembus >= 90% (90-100), 85% di rentang 15-89
    const isLuckyHigh = this.random.chance(0.15);
    const score = isLuckyHigh
      ? this.random.intBetween(NPC_COMPAT_THRESHOLD, 100)
      : this.random.intBetween(15, NPC_COMPAT_THRESHOLD - 1);

    const alreadyOwnedBySelf = preState.npcRomance.partners.some(
      (p) => p.characterKey === character.characterKey,
    );
    const claimedByOtherJid =
      existingClaim && existingClaim.ownerJid !== normUser ? existingClaim.ownerJid : null;
    const claimedByOtherRelation = claimedByOtherJid ? (existingClaim?.relation ?? "pacar") : null;
    const lockedByMemberPartner = Boolean(preProfile.partnerJid ?? preState.spouseJid);

    const canPropose =
      score >= NPC_COMPAT_THRESHOLD &&
      !alreadyOwnedBySelf &&
      !claimedByOtherJid &&
      !lockedByMemberPartner;

    const ticketExpiresAt = canPropose ? nowMs + NPC_TICKET_TTL_MS : null;

    await this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const fresh = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const freshState = parseRpgState(fresh.rpgState);
      const freshCd = getRemainingCooldownMs(freshState, "npc_cocok", NPC_ROLL_COOLDOWN_MS, nowMs);
      if (freshCd > 0) {
        throw new AppUserError(
          `Radar kecocokan masih mengisi ulang energi. Tunggu *${formatRemainingDuration(freshCd)}* lagi sebelum roll karakter berikutnya!`,
        );
      }
      let nextState = withUpdatedCooldown(freshState, "npc_cocok", nowMs);
      if (canPropose && ticketExpiresAt !== null) {
        nextState = withNpcRomance(nextState, {
          ...nextState.npcRomance,
          pendingTicket: {
            characterKey: character.characterKey,
            name: character.name,
            sourceTitle: character.sourceTitle,
            kind: character.kind,
            gender: character.gender,
            score,
            rolledAt: nowMs,
            expiresAt: ticketExpiresAt,
            imageUrl: character.imageUrl,
          },
        });
      }
      await tx.groupMemberProfile.update({
        where: { id: fresh.id },
        data: { rpgState: serializeRpgState(nextState) },
      });
    });

    let verdict: string;
    if (claimedByOtherJid) {
      verdict = `Sudah resmi dimiliki member lain di grup ini!`;
    } else if (alreadyOwnedBySelf) {
      verdict = `Sudah menjadi pasanganmu! Ajak .kencan biar makin mesra.`;
    } else if (score >= 95) {
      verdict = "TAKDIR SEJATI! 100% langsung terima kalau ditembak sekarang!";
    } else if (score >= NPC_COMPAT_THRESHOLD) {
      verdict = "COCOK PARAH (>=90%)! Segera tembak pakai .tembaknpc!";
    } else if (score >= 70) {
      verdict = "Nyaris nembus 90%! Coba roll lagi setelah cooldown selesai.";
    } else if (score >= 45) {
      verdict = "Chemistry lumayan, masih perlu hoki sedikit lagi.";
    } else {
      verdict = "Belum klik hari ini, sabar dan coba roll lagi nanti ya!";
    }

    return {
      character,
      score,
      verdict,
      canPropose,
      alreadyOwnedBySelf,
      claimedByOtherJid,
      claimedByOtherRelation,
      lockedByMemberPartner,
      ticketExpiresAt,
    };
  }
}
