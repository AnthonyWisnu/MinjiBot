import type { GroupMetadata, WASocket } from "@whiskeysockets/baileys";

import { roleGuard } from "../../guards/roleGuard";
import {
  extractContactCandidateJids,
  getBotCanonicalJids,
  isGroupJid,
  isPhoneUserJid,
  normalizeJid,
  normalizeUserJid,
  type ParticipantOrContactLike,
} from "../../utils/jid";

interface CachedMetadata {
  metadata: GroupMetadata;
  expiresAt: number;
}

export class IdentityResolverService {
  private readonly metadataCache = new Map<string, CachedMetadata>();
  private readonly cacheTtlMs = 5 * 60 * 1000; // 5 minutes

  async getGroupMetadata(
    socket: WASocket,
    groupJid: string,
    forceFresh = false,
  ): Promise<GroupMetadata | null> {
    const normalizedGroupJid = normalizeJid(groupJid);
    if (!isGroupJid(normalizedGroupJid)) {
      return null;
    }

    const cached = this.metadataCache.get(normalizedGroupJid);
    const now = Date.now();
    if (!forceFresh && cached && cached.expiresAt > now) {
      return cached.metadata;
    }

    try {
      if (typeof socket.groupMetadata !== "function") {
        return cached?.metadata ?? null;
      }

      const metadata = await socket.groupMetadata(normalizedGroupJid);
      for (const p of metadata.participants) {
        roleGuard.registerSuperOwnerAliases(
          extractContactCandidateJids(p),
        );
      }
      this.metadataCache.set(normalizedGroupJid, {
        metadata,
        expiresAt: now + this.cacheTtlMs,
      });
      return metadata;
    } catch {
      return cached?.metadata ?? null;
    }

    return cached?.metadata ?? null;
  }

  async resolveCanonicalUserJid(
    socket: WASocket,
    groupJid: string,
    rawJidOrLid: string,
    altJids?: string[],
  ): Promise<string> {
    if (!rawJidOrLid || typeof rawJidOrLid !== "string") {
      return "";
    }

    const normalized = normalizeJid(rawJidOrLid);
    if (isPhoneUserJid(normalized)) {
      return normalizeUserJid(normalized);
    }

    if (altJids && altJids.length > 0) {
      const phoneAlt = altJids.find((j) => isPhoneUserJid(normalizeJid(j)));
      if (phoneAlt) {
        return normalizeUserJid(phoneAlt);
      }
    }

    if (groupJid && isGroupJid(normalizeJid(groupJid))) {
      const metadata = await this.getGroupMetadata(socket, groupJid);
      if (metadata?.participants) {
        const participant = metadata.participants.find((p) =>
          extractContactCandidateJids(p as ParticipantOrContactLike).includes(
            normalizeUserJid(normalized) || normalized,
          ),
        );

        if (participant) {
          const contact = participant as ParticipantOrContactLike;
          for (const rawCandidate of [contact.phoneNumber, contact.jid, contact.id]) {
            if (rawCandidate && isPhoneUserJid(normalizeJid(rawCandidate))) {
              return normalizeUserJid(rawCandidate);
            }
          }
        }
      }
    }

    return normalizeUserJid(normalized) || normalized;
  }

  getCanonicalCandidateSet(
    first: GroupMetadata | string | null | undefined,
    second?: string | string[] | null,
    third?: string[],
  ): Set<string> {
    const candidates = new Set<string>();

    const addJid = (jid: string | null | undefined) => {
      if (!jid) return;
      const normalized = normalizeJid(jid);
      if (normalized) {
        candidates.add(normalized);
        const userJid = normalizeUserJid(normalized);
        if (userJid) candidates.add(userJid);
      }
    };

    if (first && typeof first === "object" && "participants" in first) {
      // Style 1: (metadata, rawJid)
      const metadata = first;
      const rawJid = typeof second === "string" ? second : "";
      addJid(rawJid);

      const normalized = normalizeJid(rawJid);
      const participant = metadata.participants.find((p) => {
        const contact = p as ParticipantOrContactLike;
        return [contact.id, contact.lid, contact.phoneNumber, contact.jid].some((val) =>
          val ? normalizeJid(val) === normalized : false,
        );
      });

      if (participant) {
        const contact = participant as ParticipantOrContactLike;
        addJid(contact.id);
        addJid(contact.lid);
        addJid(contact.phoneNumber);
        addJid(contact.jid);
      }
      return candidates;
    }

    // Style 2: (rawJid, altJids, extraAltJids)
    if (typeof first === "string") {
      addJid(first);
    }
    if (typeof second === "string") {
      addJid(second);
    } else if (Array.isArray(second)) {
      second.forEach(addJid);
    }
    if (Array.isArray(third)) {
      third.forEach(addJid);
    }

    return candidates;
  }

  async isGroupMember(
    socket: WASocket,
    groupJid: string,
    rawJid: string,
    altJids?: readonly string[],
  ): Promise<boolean> {
    const metadata = await this.getGroupMetadata(socket, groupJid);
    if (!metadata?.participants) {
      return false;
    }

    const candidates = this.getCanonicalCandidateSet(metadata, rawJid);
    if (altJids) {
      for (const alt of altJids) {
        for (const c of this.getCanonicalCandidateSet(metadata, alt)) {
          candidates.add(c);
        }
      }
    }
    return metadata.participants.some((p) => {
      const contact = p as ParticipantOrContactLike;
      return [contact.id, contact.lid, contact.phoneNumber, contact.jid].some((val) =>
        val ? candidates.has(normalizeJid(val)) : false,
      );
    });
  }

  async isGroupAdmin(
    socket: WASocket,
    groupJid: string,
    rawJid: string,
    altJids?: string[],
  ): Promise<boolean> {
    const metadata = await this.getGroupMetadata(socket, groupJid);
    if (!metadata?.participants) {
      return false;
    }

    const candidates = this.getCanonicalCandidateSet(metadata, rawJid);
    if (altJids) {
      altJids.forEach((j) => {
        for (const c of this.getCanonicalCandidateSet(metadata, j)) {
          candidates.add(c);
        }
      });
    }

    return metadata.participants.some((p) => {
      const contact = p as ParticipantOrContactLike;
      return (
        Boolean(p.admin) &&
        [contact.id, contact.lid, contact.phoneNumber, contact.jid].some((val) =>
          val ? candidates.has(normalizeJid(val)) : false,
        )
      );
    });
  }

  async isBotGroupAdmin(socket: WASocket, groupJid: string): Promise<boolean> {
    const metadata = await this.getGroupMetadata(socket, groupJid);
    if (!metadata?.participants) {
      return false;
    }

    const botJids = getBotCanonicalJids(socket);
    if (botJids.size === 0) {
      return false;
    }

    return metadata.participants.some((p) => {
      const contact = p as ParticipantOrContactLike;
      return (
        Boolean(p.admin) &&
        [contact.id, contact.lid, contact.phoneNumber, contact.jid].some((val) =>
          val ? botJids.has(normalizeJid(val)) : false,
        )
      );
    });
  }

  invalidateGroup(groupJid: string): void {
    const normalized = normalizeJid(groupJid);
    this.metadataCache.delete(normalized);
  }
}

export const identityResolverService = new IdentityResolverService();
