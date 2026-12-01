import { AppUserError } from "../../../errors/appUserError";
import { normalizeUserJid } from "../../../utils/jid";
import { DUNGEON_LOBBY_TTL_MS, MAX_DUNGEON_LOBBIES, MAX_DUNGEON_PLAYERS } from "./interaction.constants";
import type { DungeonLobby } from "./interaction.types";
import { GroupBusiness } from "./groupBusiness";
import { getDungeonMinLevel } from "./dungeonTier";

export abstract class DungeonLobbyService extends GroupBusiness {
  getDungeonLobby(groupJid: string, nowMs = Date.now()): DungeonLobby | null {
    this.sweepExpiredLobbies(nowMs);
    return this.dungeonLobbies.get(groupJid) ?? null;
  }

  async createOrInspectDungeonLobby(
    groupJid: string,
    userJid: string,
    nowMs = Date.now(),
  ): Promise<{ created: boolean; lobby: DungeonLobby }> {
    this.sweepExpiredLobbies(nowMs);
    const existing = this.dungeonLobbies.get(groupJid);
    if (existing) {
      return { created: false, lobby: existing };
    }

    const normUser = normalizeUserJid(userJid);
    const hostLevel = await this.assertReadyForDungeon(groupJid, normUser, nowMs);
    const concurrentLobby = this.dungeonLobbies.get(groupJid);
    if (concurrentLobby) return { created: false, lobby: concurrentLobby };

    if (this.dungeonLobbies.size >= MAX_DUNGEON_LOBBIES) {
      const oldestKey = this.dungeonLobbies.keys().next().value;
      if (oldestKey) {
        this.dungeonLobbies.delete(oldestKey);
      }
    }

    const lobby: DungeonLobby = {
      groupJid,
      hostJid: normUser,
      players: [normUser],
      minLevel: getDungeonMinLevel(hostLevel),
      createdAt: nowMs,
      expiresAt: nowMs + DUNGEON_LOBBY_TTL_MS,
    };
    this.dungeonLobbies.set(groupJid, lobby);
    return { created: true, lobby };
  }

  async joinDungeonLobby(
    groupJid: string,
    userJid: string,
    nowMs = Date.now(),
  ): Promise<DungeonLobby> {
    this.sweepExpiredLobbies(nowMs);
    const lobby = this.dungeonLobbies.get(groupJid);
    if (!lobby) {
      throw new AppUserError("Belum ada lobby dungeon di grup ini. Ketik *.dungeon* untuk membuat!");
    }

    const normUser = normalizeUserJid(userJid);
    if (lobby.players.includes(normUser)) {
      throw new AppUserError("Kamu sudah masuk di lobby dungeon ini.");
    }
    if (lobby.players.length >= MAX_DUNGEON_PLAYERS) {
      throw new AppUserError(
        `Lobby dungeon sudah penuh (${String(MAX_DUNGEON_PLAYERS)}/${String(MAX_DUNGEON_PLAYERS)} pemain).`,
      );
    }

    await this.assertReadyForDungeon(groupJid, normUser, nowMs, lobby.minLevel);
    if (this.dungeonLobbies.get(groupJid) !== lobby || lobby.players.includes(normUser)
      || lobby.players.length >= MAX_DUNGEON_PLAYERS) {
      throw new AppUserError("Susunan lobby berubah. Periksa lobby sebelum bergabung lagi.");
    }
    lobby.players.push(normUser);
    return lobby;
  }

  cancelDungeonLobby(groupJid: string, actorJid: string, nowMs = Date.now()): void {
    this.sweepExpiredLobbies(nowMs);
    const lobby = this.dungeonLobbies.get(groupJid);
    if (!lobby) {
      throw new AppUserError("Tidak ada lobby dungeon yang aktif di grup ini.");
    }

    const normActor = normalizeUserJid(actorJid);
    if (lobby.hostJid !== normActor) {
      const idx = lobby.players.indexOf(normActor);
      if (idx > 0) {
        lobby.players.splice(idx, 1);
        return;
      }
      throw new AppUserError("Hanya pembuat lobby yang bisa membatalkan dungeon.");
    }

    this.dungeonLobbies.delete(groupJid);
  }
}
