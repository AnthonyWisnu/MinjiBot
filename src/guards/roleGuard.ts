import { env } from "../config/env";
import { logger } from "../config/logger";
import { AppUserError } from "../errors/appUserError";
import { TenantAdminRepository } from "../repositories/tenantAdmin.repository";
import { TenantGroupRepository } from "../repositories/tenantGroup.repository";
import type { Role } from "../types/role";
import { getIdentityCandidateJids, normalizeUserJid } from "../utils/jid";

export interface RoleResolutionInput {
  chatJid: string;
  senderJid: string;
  senderAltJids?: string[];
  isGroup: boolean;
}

const MAX_SUPER_OWNER_PRIMARY_KEYS = 20;
const MAX_ALIASES_PER_OWNER = 10;

export class RoleGuard {
  private readonly superOwnerJids = new Set(
    env.SUPER_OWNER_JIDS.map((jid) => normalizeUserJid(jid)),
  );
  private readonly superOwnerAliasesByPrimary = new Map<string, Set<string>>();

  constructor(
    private readonly tenantGroupRepository = new TenantGroupRepository(),
    private readonly tenantAdminRepository = new TenantAdminRepository(),
  ) {}

  async resolveRole(input: RoleResolutionInput): Promise<Role> {
    const senderJid = normalizeUserJid(input.senderJid);
    const senderJids = this.getSenderCandidateJids(input);

    if (this.matchAndLearnSuperOwner(senderJids)) {
      return "SUPER_OWNER";
    }

    try {
      if (input.isGroup) {
        return await this.resolveGroupRole(input.chatJid, senderJids);
      }

      return await this.resolvePrivateRole(senderJids);
    } catch (error: unknown) {
      logger.error(
        {
          error,
          senderJid,
          chatJid: input.chatJid,
          isGroup: input.isGroup,
        },
        "Gagal resolve role pengguna",
      );

      return "MEMBER";
    }
  }

  isSuperOwner(userJid: string, altJids?: readonly string[]): boolean {
    const candidates = getIdentityCandidateJids(userJid, altJids);
    const directSet = this.getDirectSuperOwnerSet();
    for (const candidate of candidates) {
      if (directSet.has(candidate)) {
        return true;
      }
    }
    for (const [primary, aliases] of this.superOwnerAliasesByPrimary) {
      if (!directSet.has(primary)) continue;
      for (const candidate of candidates) {
        if (aliases.has(candidate)) {
          return true;
        }
      }
    }
    return false;
  }

  registerSuperOwnerAliases(candidateJids: readonly string[]): boolean {
    return this.matchAndLearnSuperOwner(candidateJids);
  }

  getAllSuperOwnerJids(): string[] {
    const directSet = this.getDirectSuperOwnerSet();
    const all = new Set<string>(directSet);
    for (const [primary, aliases] of this.superOwnerAliasesByPrimary) {
      if (!directSet.has(primary)) continue;
      for (const alias of aliases) all.add(alias);
    }
    return Array.from(all);
  }

  private getDirectSuperOwnerSet(): Set<string> {
    const set = new Set(this.superOwnerJids);
    const envJids = process.env.SUPER_OWNER_JIDS;
    if (envJids) {
      for (const raw of envJids.split(",")) {
        const normalized = normalizeUserJid(raw.trim());
        if (normalized) set.add(normalized);
      }
    }
    return set;
  }

  private matchAndLearnSuperOwner(candidateJids: readonly string[]): boolean {
    const directSet = this.getDirectSuperOwnerSet();
    let matchedPrimary: string | null = null;
    for (const raw of candidateJids) {
      const normalized = normalizeUserJid(raw);
      if (normalized && directSet.has(normalized)) {
        matchedPrimary = normalized;
        break;
      }
    }
    if (!matchedPrimary) {
      return candidateJids.some((jid) => this.isSuperOwner(jid));
    }
    if (candidateJids.length > 1) {
      let bucket = this.superOwnerAliasesByPrimary.get(matchedPrimary);
      if (!bucket) {
        if (this.superOwnerAliasesByPrimary.size >= MAX_SUPER_OWNER_PRIMARY_KEYS) {
          const oldest = this.superOwnerAliasesByPrimary.keys().next().value;
          if (oldest) this.superOwnerAliasesByPrimary.delete(oldest);
        }
        bucket = new Set();
        this.superOwnerAliasesByPrimary.set(matchedPrimary, bucket);
      }
      for (const raw of candidateJids) {
        const normalized = normalizeUserJid(raw);
        if (normalized && normalized !== matchedPrimary && bucket.size < MAX_ALIASES_PER_OWNER) {
          bucket.add(normalized);
        }
      }
    }
    return true;
  }

  hasRole(role: Role, allowedRoles: readonly Role[]): boolean {
    return allowedRoles.includes(role);
  }

  assertRole(role: Role, allowedRoles: readonly Role[]): void {
    if (!this.hasRole(role, allowedRoles)) {
      throw new AppUserError("Akses perintah tidak diizinkan untuk peranmu.");
    }
  }

  private async resolveGroupRole(groupJid: string, senderJids: string[]): Promise<Role> {
    const tenantGroup = await this.tenantGroupRepository.findByGroupJid(groupJid);

    if (tenantGroup?.ownerJid && senderJids.includes(normalizeUserJid(tenantGroup.ownerJid))) {
      return "TENANT_OWNER";
    }

    let isTenantAdmin = false;
    const adminRepo = this.tenantAdminRepository as unknown as {
      existsAny?: (groupJid: string, userJids: string[]) => Promise<boolean>;
      exists?: (groupJid: string, userJid: string) => Promise<boolean>;
      isGroupAdmin?: (groupJid: string, userJid: string) => Promise<boolean>;
    };

    if (typeof adminRepo.existsAny === "function") {
      isTenantAdmin = await adminRepo.existsAny(groupJid, senderJids);
    } else if (typeof adminRepo.exists === "function") {
      for (const senderJid of senderJids) {
        if (await adminRepo.exists(groupJid, senderJid)) {
          isTenantAdmin = true;
          break;
        }
      }
    } else if (typeof adminRepo.isGroupAdmin === "function") {
      for (const senderJid of senderJids) {
        if (await adminRepo.isGroupAdmin(groupJid, senderJid)) {
          isTenantAdmin = true;
          break;
        }
      }
    }

    if (isTenantAdmin) {
      return "TENANT_ADMIN";
    }

    return "MEMBER";
  }

  private async resolvePrivateRole(senderJids: string[]): Promise<Role> {
    const groupRepo = this.tenantGroupRepository as unknown as {
      anyOwnerExists?: (ownerJids: string[]) => Promise<boolean>;
      ownerExists?: (ownerJid: string) => Promise<boolean>;
      isOwnerOfAnyGroup?: (ownerJid: string) => Promise<boolean>;
    };

    if (typeof groupRepo.anyOwnerExists === "function") {
      const isTenantOwner = await groupRepo.anyOwnerExists(senderJids);
      if (isTenantOwner) {
        return "TENANT_OWNER";
      }
    } else if (typeof groupRepo.ownerExists === "function") {
      for (const senderJid of senderJids) {
        if (await groupRepo.ownerExists(senderJid)) {
          return "TENANT_OWNER";
        }
      }
    } else if (typeof groupRepo.isOwnerOfAnyGroup === "function") {
      for (const senderJid of senderJids) {
        if (await groupRepo.isOwnerOfAnyGroup(senderJid)) {
          return "TENANT_OWNER";
        }
      }
    }

    return "MEMBER";
  }

  private getSenderCandidateJids(input: RoleResolutionInput): string[] {
    return getIdentityCandidateJids(input.senderJid, input.senderAltJids);
  }
}

export const roleGuard = new RoleGuard();
