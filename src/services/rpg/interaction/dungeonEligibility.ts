import { parseRpgState } from "../rpgState";
import { validateDungeonParticipant } from "./dungeonTier";
import { PlayerAttack } from "./playerAttack";

export abstract class DungeonEligibility extends PlayerAttack {
  protected async assertReadyForDungeon(
    groupJid: string,
    userJid: string,
    nowMs: number,
    minLevel = 1,
  ): Promise<number> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    validateDungeonParticipant(profile.level, parseRpgState(profile.rpgState), minLevel, nowMs);
    return profile.level;
  }

  protected sweepExpiredLobbies(nowMs: number): void {
    for (const [key, lobby] of this.dungeonLobbies.entries()) {
      if (lobby.expiresAt <= nowMs) {
        this.dungeonLobbies.delete(key);
      }
    }
  }
}
