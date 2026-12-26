import { roleGuard } from "./roleGuard";
import type { CommandContext } from "../types/command";
import type { TenantFeatureKey } from "../types/feature";
import { tenantFeatureService } from "../services/tenant/tenantFeature.service";
import { COMMAND_FEATURE_MAP } from "./featureGuard.catalog";

interface TenantFeatureLookup {
  isFeatureEnabled(groupJid: string, feature: TenantFeatureKey): Promise<boolean>;
}

export { COMMAND_FEATURE_MAP };

export type FeatureGuardResult =
  | {
      allowed: true;
    }
  | {
      allowed: false;
      message: string;
    };

export class FeatureGuard {
  constructor(private readonly featureLookup: TenantFeatureLookup = tenantFeatureService) {}

  async checkCommandFeature(context: CommandContext): Promise<FeatureGuardResult> {
    if (!context.isGroup || context.commandName === "feature") {
      return { allowed: true };
    }

    const sender =
      typeof context.senderUserJid === "string" && context.senderUserJid.length > 0
        ? context.senderUserJid
        : context.senderJid;
    if (sender && roleGuard.isSuperOwner(sender)) {
      return { allowed: true };
    }

    const feature = COMMAND_FEATURE_MAP.get(context.commandName);
    if (!feature || !context.tenantGroup) {
      return { allowed: true };
    }

    const enabled = await this.featureLookup.isFeatureEnabled(
      context.tenantGroup.groupJid,
      feature,
    );

    if (enabled) {
      return { allowed: true };
    }

    return {
      allowed: false,
      message: `Fitur ini sedang dinonaktifkan di grup ini. Admin dapat mengaktifkannya lewat *.feature ${feature} on*.`,
    };
  }
}

export const featureGuard = new FeatureGuard();
