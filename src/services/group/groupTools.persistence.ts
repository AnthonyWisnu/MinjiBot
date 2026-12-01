import type { Prisma } from "@prisma/client";

export const GROUP_TOOLS_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface AttendanceEntry {
  userJid: string;
  timeWib: string;
}

export interface AttendanceSession {
  groupJid: string;
  title: string;
  createdBy: string;
  createdAt: number;
  entries: AttendanceEntry[];
}

export interface VoteSession {
  groupJid: string;
  topic: string;
  createdBy: string;
  createdAt: number;
  upvoters: Set<string>;
  downvoters: Set<string>;
}

export function formatWibTime(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function parsePersistedGroupToolsSection(
  groupJid: string,
  raw: unknown,
): { attendance: AttendanceSession | null; vote: VoteSession | null } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { attendance: null, vote: null };
  }
  const obj = raw as Record<string, unknown>;

  let attendance: AttendanceSession | null = null;
  if (obj.attendance && typeof obj.attendance === "object" && !Array.isArray(obj.attendance)) {
    const a = obj.attendance as Record<string, unknown>;
    if (
      typeof a.title === "string" &&
      typeof a.createdBy === "string" &&
      typeof a.createdAt === "number" &&
      Number.isFinite(a.createdAt)
    ) {
      const entries: AttendanceEntry[] = [];
      if (Array.isArray(a.entries)) {
        for (const item of a.entries) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const e = item as Record<string, unknown>;
          if (typeof e.userJid === "string" && typeof e.timeWib === "string") {
            entries.push({ userJid: e.userJid, timeWib: e.timeWib });
          }
        }
      }
      attendance = {
        groupJid,
        title: a.title.slice(0, 100),
        createdBy: a.createdBy,
        createdAt: Math.floor(a.createdAt),
        entries,
      };
    }
  }

  let vote: VoteSession | null = null;
  if (obj.vote && typeof obj.vote === "object" && !Array.isArray(obj.vote)) {
    const v = obj.vote as Record<string, unknown>;
    if (
      typeof v.topic === "string" &&
      typeof v.createdBy === "string" &&
      typeof v.createdAt === "number" &&
      Number.isFinite(v.createdAt)
    ) {
      const upvoters = new Set<string>();
      const downvoters = new Set<string>();
      if (Array.isArray(v.upvoters)) {
        for (const u of v.upvoters) {
          if (typeof u === "string" && u.length > 0) upvoters.add(u);
        }
      }
      if (Array.isArray(v.downvoters)) {
        for (const d of v.downvoters) {
          if (typeof d === "string" && d.length > 0) downvoters.add(d);
        }
      }
      vote = {
        groupJid,
        topic: v.topic.slice(0, 120),
        createdBy: v.createdBy,
        createdAt: Math.floor(v.createdAt),
        upvoters,
        downvoters,
      };
    }
  }

  return { attendance, vote };
}

export function serializePersistedGroupToolsSection(
  attendance: AttendanceSession | null,
  vote: VoteSession | null,
): Prisma.InputJsonValue | null {
  if (!attendance && !vote) return null;
  return {
    attendance: attendance
      ? {
          title: attendance.title,
          createdBy: attendance.createdBy,
          createdAt: attendance.createdAt,
          entries: attendance.entries.map((e) => ({ userJid: e.userJid, timeWib: e.timeWib })),
        }
      : null,
    vote: vote
      ? {
          topic: vote.topic,
          createdBy: vote.createdBy,
          createdAt: vote.createdAt,
          upvoters: Array.from(vote.upvoters),
          downvoters: Array.from(vote.downvoters),
        }
      : null,
  };
}
