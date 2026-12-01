import { AppUserError } from "../../errors/appUserError";
import { normalizeUserJid } from "../../utils/jid";
import {
  type AttendanceSession,
  GROUP_TOOLS_SESSION_TTL_MS,
  type VoteSession,
  formatWibTime,
} from "./groupTools.persistence";

export function startAttendanceSession(
  attendanceMap: Map<string, AttendanceSession>,
  groupJid: string,
  creatorJid: string,
  title: string,
  nowMs = Date.now(),
): AttendanceSession {
  const existing = attendanceMap.get(groupJid);
  if (existing && nowMs - existing.createdAt < GROUP_TOOLS_SESSION_TTL_MS) {
    throw new AppUserError(
      `Masih ada sesi absen aktif: "${existing.title}". Gunakan .hapusabsen dulu untuk membuat yang baru.`,
    );
  }
  const session: AttendanceSession = {
    groupJid,
    title: (title.trim() || "Absen Harian Grup").slice(0, 100),
    createdBy: normalizeUserJid(creatorJid),
    createdAt: nowMs,
    entries: [],
  };
  attendanceMap.set(groupJid, session);
  return session;
}

export function getActiveAttendanceSession(
  attendanceMap: Map<string, AttendanceSession>,
  groupJid: string,
  nowMs: number,
): AttendanceSession {
  const session = attendanceMap.get(groupJid);
  if (!session || nowMs - session.createdAt >= GROUP_TOOLS_SESSION_TTL_MS) {
    attendanceMap.delete(groupJid);
    throw new AppUserError("Belum ada sesi absen aktif. Mulai dengan .mulaiabsen [judul].");
  }
  return session;
}

export function markAttendanceEntry(
  attendanceMap: Map<string, AttendanceSession>,
  groupJid: string,
  userJid: string,
  now: Date = new Date(),
): { session: AttendanceSession; alreadyPresent: boolean } {
  const session = getActiveAttendanceSession(attendanceMap, groupJid, now.getTime());
  const normUser = normalizeUserJid(userJid);
  if (session.entries.some((e) => e.userJid === normUser)) {
    return { session, alreadyPresent: true };
  }
  session.entries.push({ userJid: normUser, timeWib: `${formatWibTime(now)} WIB` });
  return { session, alreadyPresent: false };
}

export function deleteAttendanceSession(
  attendanceMap: Map<string, AttendanceSession>,
  groupJid: string,
  actorJid: string,
  isAdminOrOwner: boolean,
  nowMs = Date.now(),
): AttendanceSession {
  const session = getActiveAttendanceSession(attendanceMap, groupJid, nowMs);
  if (!isAdminOrOwner && normalizeUserJid(actorJid) !== session.createdBy) {
    throw new AppUserError("Hanya pembuat absen atau Admin/Owner yang dapat menghapus sesi absen.");
  }
  attendanceMap.delete(groupJid);
  return session;
}

export function startVoteSession(
  voteMap: Map<string, VoteSession>,
  groupJid: string,
  creatorJid: string,
  topic: string,
  nowMs = Date.now(),
): VoteSession {
  const existing = voteMap.get(groupJid);
  if (existing && nowMs - existing.createdAt < GROUP_TOOLS_SESSION_TTL_MS) {
    throw new AppUserError(
      `Masih ada sesi voting aktif: "${existing.topic}". Gunakan .hapusvote dulu untuk menutupnya.`,
    );
  }
  const session: VoteSession = {
    groupJid,
    topic: (topic.trim() || "Voting Grup").slice(0, 120),
    createdBy: normalizeUserJid(creatorJid),
    createdAt: nowMs,
    upvoters: new Set<string>(),
    downvoters: new Set<string>(),
  };
  voteMap.set(groupJid, session);
  return session;
}

export function getActiveVoteSession(
  voteMap: Map<string, VoteSession>,
  groupJid: string,
  nowMs: number,
): VoteSession {
  const session = voteMap.get(groupJid);
  if (!session || nowMs - session.createdAt >= GROUP_TOOLS_SESSION_TTL_MS) {
    voteMap.delete(groupJid);
    throw new AppUserError("Belum ada sesi voting aktif. Mulai dengan .mulaivote <topik>.");
  }
  return session;
}

export function castVoteChoice(
  voteMap: Map<string, VoteSession>,
  groupJid: string,
  userJid: string,
  choice: "up" | "down",
  nowMs = Date.now(),
): VoteSession {
  const session = getActiveVoteSession(voteMap, groupJid, nowMs);
  const normUser = normalizeUserJid(userJid);
  if (choice === "up") {
    session.downvoters.delete(normUser);
    session.upvoters.add(normUser);
  } else {
    session.upvoters.delete(normUser);
    session.downvoters.add(normUser);
  }
  return session;
}

export function deleteVoteSession(
  voteMap: Map<string, VoteSession>,
  groupJid: string,
  actorJid: string,
  isAdminOrOwner: boolean,
  nowMs = Date.now(),
): VoteSession {
  const session = getActiveVoteSession(voteMap, groupJid, nowMs);
  if (!isAdminOrOwner && normalizeUserJid(actorJid) !== session.createdBy) {
    throw new AppUserError("Hanya pembuat voting atau Admin/Owner yang dapat menutup voting.");
  }
  voteMap.delete(groupJid);
  return session;
}
