import {
  TenantStatus,
  type BmkgBroadcastState,
  type TenantFeatureSetting,
  type TenantGroup,
  type TenantGroupSetting,
} from "@prisma/client";

import { prisma, type PrismaTransactionClient } from "./prismaClient";

type Client = typeof prisma | PrismaTransactionClient;

export type BmkgEligibleGroup = TenantGroup & {
  featureSetting: TenantFeatureSetting | null;
  groupSetting: TenantGroupSetting | null;
};

export class BmkgBroadcastRepository {
  constructor(private readonly client: Client = prisma) {}

  getState(): Promise<BmkgBroadcastState | null> {
    return this.client.bmkgBroadcastState.findUnique({
      where: { id: "global" },
    });
  }

  saveState(input: {
    lastGempaKey: string | null;
    seenWeatherGuids: string[];
  }): Promise<BmkgBroadcastState> {
    return this.client.bmkgBroadcastState.upsert({
      where: { id: "global" },
      create: {
        id: "global",
        lastGempaKey: input.lastGempaKey,
        seenWeatherGuids: input.seenWeatherGuids,
      },
      update: {
        lastGempaKey: input.lastGempaKey,
        seenWeatherGuids: input.seenWeatherGuids,
      },
    });
  }

  async listEligibleActiveGroups(now = new Date()): Promise<BmkgEligibleGroup[]> {
    const groups = await this.client.tenantGroup.findMany({
      where: {
        status: TenantStatus.ACTIVE,
        isBlocked: false,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        featureSetting: true,
        groupSetting: true,
      },
      orderBy: { createdAt: "asc" },
    });

    return groups.filter((group) => group.featureSetting?.bmkgEnabled !== false);
  }
}

export const bmkgBroadcastRepository = new BmkgBroadcastRepository();
