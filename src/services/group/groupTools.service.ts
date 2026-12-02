import type { GroupNote } from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { GroupNoteRepository, normalizeNoteTitle } from "../../repositories/groupNote.repository";
import { prisma } from "../../repositories/prismaClient";
import { normalizeUserJid } from "../../utils/jid";
import {
  readGroupEventSection,
  writeGroupEventSection,
  type GroupEventTenantClient,
} from "./groupEventState.store";
import {
  type AttendanceEntry,
  type AttendanceSession,
  type VoteSession,
  parsePersistedGroupToolsSection,
  serializePersistedGroupToolsSection,
} from "./groupTools.persistence";
import {
  castVoteChoice,
  deleteAttendanceSession,
  deleteVoteSession,
  getActiveAttendanceSession,
  getActiveVoteSession,
  markAttendanceEntry,
  startAttendanceSession,
  startVoteSession,
} from "./groupTools.session.helper";

export type { AttendanceEntry, AttendanceSession, VoteSession };

const MAX_NOTES_PER_GROUP = 30;
const MAX_NOTE_TITLE_LEN = 40;
const MAX_NOTE_CONTENT_LEN = 2000;

interface NoteStore {
  findByTitle(groupJid: string, title: string): Promise<GroupNote | null>;
  listByGroup(groupJid: string): Promise<GroupNote[]>;
  countByGroup(groupJid: string): Promise<number>;
  upsert(groupJid: string, title: string, content: string, createdBy: string): Promise<GroupNote>;
  deleteByTitle(groupJid: string, title: string): Promise<boolean>;
}

export class GroupToolsService {
  private readonly attendanceMap = new Map<string, AttendanceSession>();
  private readonly voteMap = new Map<string, VoteSession>();
  private readonly hydratedGroups = new Set<string>();

  constructor(
    private readonly noteRepo: NoteStore = new GroupNoteRepository(),
    private readonly tenantClient: GroupEventTenantClient | undefined = prisma.tenantGroup,
  ) {}

  private async hydrateGroup(groupJid: string): Promise<void> {
    if (this.hydratedGroups.has(groupJid)) return;
    this.hydratedGroups.add(groupJid);

    const raw = await readGroupEventSection(this.tenantClient, groupJid, "groupTools");
    if (!raw) return;
    const parsed = parsePersistedGroupToolsSection(groupJid, raw);
    if (parsed.attendance) this.attendanceMap.set(groupJid, parsed.attendance);
    if (parsed.vote) this.voteMap.set(groupJid, parsed.vote);
  }

  private async persistGroup(groupJid: string): Promise<void> {
    const payload = serializePersistedGroupToolsSection(
      this.attendanceMap.get(groupJid) ?? null,
      this.voteMap.get(groupJid) ?? null,
    );
    await writeGroupEventSection(this.tenantClient, groupJid, "groupTools", payload);
  }

  async startAttendancePersisted(groupJid: string, creatorJid: string, title: string, nowMs = Date.now()): Promise<AttendanceSession> {
    await this.hydrateGroup(groupJid);
    const session = this.startAttendance(groupJid, creatorJid, title, nowMs);
    await this.persistGroup(groupJid);
    return session;
  }

  async markAttendancePersisted(groupJid: string, userJid: string, now: Date = new Date()): Promise<{ session: AttendanceSession; alreadyPresent: boolean }> {
    await this.hydrateGroup(groupJid);
    const res = this.markAttendance(groupJid, userJid, now);
    if (!res.alreadyPresent) await this.persistGroup(groupJid);
    return res;
  }

  async getAttendancePersisted(groupJid: string, nowMs = Date.now()): Promise<AttendanceSession> {
    await this.hydrateGroup(groupJid);
    try {
      return this.getAttendance(groupJid, nowMs);
    } catch (error: unknown) {
      await this.persistGroup(groupJid);
      throw error;
    }
  }

  async deleteAttendancePersisted(groupJid: string, actorJid: string, isAdminOrOwner: boolean, nowMs = Date.now()): Promise<AttendanceSession> {
    await this.hydrateGroup(groupJid);
    const closed = this.deleteAttendance(groupJid, actorJid, isAdminOrOwner, nowMs);
    await this.persistGroup(groupJid);
    return closed;
  }

  async startVotePersisted(groupJid: string, creatorJid: string, topic: string, nowMs = Date.now()): Promise<VoteSession> {
    await this.hydrateGroup(groupJid);
    const session = this.startVote(groupJid, creatorJid, topic, nowMs);
    await this.persistGroup(groupJid);
    return session;
  }

  async castVotePersisted(groupJid: string, userJid: string, choice: "up" | "down", nowMs = Date.now()): Promise<VoteSession> {
    await this.hydrateGroup(groupJid);
    const session = this.castVote(groupJid, userJid, choice, nowMs);
    await this.persistGroup(groupJid);
    return session;
  }

  async getVotePersisted(groupJid: string, nowMs = Date.now()): Promise<VoteSession> {
    await this.hydrateGroup(groupJid);
    try {
      return this.getVote(groupJid, nowMs);
    } catch (error: unknown) {
      await this.persistGroup(groupJid);
      throw error;
    }
  }

  async deleteVotePersisted(groupJid: string, actorJid: string, isAdminOrOwner: boolean, nowMs = Date.now()): Promise<VoteSession> {
    await this.hydrateGroup(groupJid);
    const closed = this.deleteVote(groupJid, actorJid, isAdminOrOwner, nowMs);
    await this.persistGroup(groupJid);
    return closed;
  }

  startAttendance(groupJid: string, creatorJid: string, title: string, nowMs = Date.now()): AttendanceSession {
    return startAttendanceSession(this.attendanceMap, groupJid, creatorJid, title, nowMs);
  }

  markAttendance(groupJid: string, userJid: string, now: Date = new Date()): { session: AttendanceSession; alreadyPresent: boolean } {
    return markAttendanceEntry(this.attendanceMap, groupJid, userJid, now);
  }

  getAttendance(groupJid: string, nowMs = Date.now()): AttendanceSession {
    return getActiveAttendanceSession(this.attendanceMap, groupJid, nowMs);
  }

  deleteAttendance(groupJid: string, actorJid: string, isAdminOrOwner: boolean, nowMs = Date.now()): AttendanceSession {
    return deleteAttendanceSession(this.attendanceMap, groupJid, actorJid, isAdminOrOwner, nowMs);
  }

  startVote(groupJid: string, creatorJid: string, topic: string, nowMs = Date.now()): VoteSession {
    return startVoteSession(this.voteMap, groupJid, creatorJid, topic, nowMs);
  }

  castVote(groupJid: string, userJid: string, choice: "up" | "down", nowMs = Date.now()): VoteSession {
    return castVoteChoice(this.voteMap, groupJid, userJid, choice, nowMs);
  }

  getVote(groupJid: string, nowMs = Date.now()): VoteSession {
    return getActiveVoteSession(this.voteMap, groupJid, nowMs);
  }

  deleteVote(groupJid: string, actorJid: string, isAdminOrOwner: boolean, nowMs = Date.now()): VoteSession {
    return deleteVoteSession(this.voteMap, groupJid, actorJid, isAdminOrOwner, nowMs);
  }

  async saveNote(
    groupJid: string,
    rawTitle: string,
    rawContent: string,
    createdBy: string,
    isAdminOrOwner = false,
  ): Promise<GroupNote> {
    const title = normalizeNoteTitle(rawTitle);
    const content = rawContent.trim();
    const normActor = normalizeUserJid(createdBy);
    if (!title || title.length > MAX_NOTE_TITLE_LEN) {
      throw new AppUserError(`Judul catatan wajib diisi (maksimal ${String(MAX_NOTE_TITLE_LEN)} karakter).`);
    }
    if (!content || content.length > MAX_NOTE_CONTENT_LEN) {
      throw new AppUserError(`Isi catatan wajib diisi (maksimal ${String(MAX_NOTE_CONTENT_LEN)} karakter).`);
    }

    const existing = await this.noteRepo.findByTitle(groupJid, title);
    if (existing && !isAdminOrOwner && normActor !== normalizeUserJid(existing.createdBy)) {
      throw new AppUserError(
        "Catatan dengan judul ini dibuat oleh anggota lain. Hanya pembuat asli atau Admin/Owner yang boleh mengubahnya.",
      );
    }
    if (!existing && (await this.noteRepo.countByGroup(groupJid)) >= MAX_NOTES_PER_GROUP) {
      throw new AppUserError(`Batas maksimal ${String(MAX_NOTES_PER_GROUP)} catatan per grup tercapai. Hapus catatan lama dengan .hapuscatatan.`);
    }
    return this.noteRepo.upsert(groupJid, title, content, normActor);
  }

  async getNote(groupJid: string, rawTitle: string): Promise<GroupNote> {
    const note = await this.noteRepo.findByTitle(groupJid, rawTitle);
    if (!note) throw new AppUserError(`Catatan "${rawTitle.trim()}" tidak ditemukan. Cek daftar catatan dengan .listcatatan.`);
    return note;
  }

  listNotes(groupJid: string): Promise<GroupNote[]> {
    return this.noteRepo.listByGroup(groupJid);
  }

  async deleteNote(groupJid: string, rawTitle: string, actorJid: string, isAdminOrOwner: boolean): Promise<void> {
    const existing = await this.noteRepo.findByTitle(groupJid, rawTitle);
    if (!existing) throw new AppUserError(`Catatan "${rawTitle.trim()}" tidak ditemukan.`);
    if (!isAdminOrOwner && normalizeUserJid(actorJid) !== existing.createdBy) {
      throw new AppUserError("Hanya pembuat catatan atau Admin/Owner yang dapat menghapus catatan ini.");
    }
    await this.noteRepo.deleteByTitle(groupJid, rawTitle);
  }
}

export const groupToolsService = new GroupToolsService();
