import type { Prisma } from "@prisma/client";
import { lockTenantRow } from "../../repositories/economyLocks.repository";
import { updateStoredGroupEventSection } from "../../repositories/groupEventState.repository";
import { prisma } from "../../repositories/prismaClient";

export type GroupEventSectionKey =
  | "politics"
  | "lottery"
  | "bounties"
  | "xpEvent"
  | "flashWeather"
  | "drops"
  | "groupTools"
  | "auction"
  | "redeem"
  | "topWealthTax"
  | "aiDailyUsage"
  | "npcClaims";

export interface GroupEventTenantClient {
  findUnique(args: {
    where: { groupJid: string };
  }): Promise<{ groupEventState?: Prisma.JsonValue | null; treasuryBalance?: bigint } | null>;
  update?(args: { where: { groupJid: string }; data: Record<string, unknown> }): Promise<unknown>;
}

const groupWriteQueues = new Map<string, Promise<void>>();

export async function writeGroupEventSectionInTx(
  tx: object,
  client: GroupEventTenantClient | undefined,
  groupJid: string,
  key: GroupEventSectionKey,
  value: Prisma.InputJsonValue | null,
): Promise<boolean> {
  if (!client?.update) return false;
  await lockTenantRow(tx, groupJid);
  const tenant = await client.findUnique({ where: { groupJid } });
  if (!tenant) return false;
  const state = extractGroupEventStateObject(tenant.groupEventState);
  if (value === null) Reflect.deleteProperty(state, key);
  else state[key] = value;
  await client.update({ where: { groupJid }, data: { groupEventState: state } });
  return true;
}

export function extractGroupEventStateObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return { ...(raw as Record<string, unknown>) };
}

export async function readGroupEventSection(
  client: GroupEventTenantClient | undefined,
  groupJid: string,
  sectionKey: GroupEventSectionKey,
): Promise<unknown> {
  if (!client) return undefined;
  try {
    const tenant = await client.findUnique({ where: { groupJid } });
    if (!tenant?.groupEventState) return undefined;
    const obj = extractGroupEventStateObject(tenant.groupEventState);
    return obj[sectionKey];
  } catch {
    return undefined;
  }
}

export async function writeGroupEventSection(
  client: GroupEventTenantClient | undefined,
  groupJid: string,
  sectionKey: GroupEventSectionKey,
  value: Prisma.InputJsonValue | null,
  strict = false,
): Promise<void> {
  if (!client?.update) return;

  if (Object.is(client, prisma.tenantGroup)) {
    try {
      const saved = await updateStoredGroupEventSection(groupJid, sectionKey, value);
      if (!saved && strict) throw new Error("Grup tidak ditemukan ketika menyimpan status event");
    } catch (error) {
      if (strict) throw error;
    }
    return;
  }

  const prev = groupWriteQueues.get(groupJid) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      try {
        const tenant = await client.findUnique({ where: { groupJid } });
        if (!tenant) return;
        const existing = extractGroupEventStateObject(tenant.groupEventState);
        const merged: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(existing)) {
          if (k !== sectionKey) {
            merged[k] = v;
          }
        }
        if (value !== null) {
          merged[sectionKey] = value;
        }
        await client.update?.({
          where: { groupJid },
          data: { groupEventState: merged },
        });
      } catch (error) {
        if (strict) throw error;
      }
    });

  groupWriteQueues.set(groupJid, next);
  try {
    await next;
  } finally {
    if (groupWriteQueues.get(groupJid) === next) {
      groupWriteQueues.delete(groupJid);
    }
  }
}
