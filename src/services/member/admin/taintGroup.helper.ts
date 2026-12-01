import { tenantGuard } from "../../../guards/tenantGuard";
import { prisma } from "../../../repositories/prismaClient";
import { seasonRepository } from "../../../repositories/season.repository";

/**
 * Marks a non-global tenant group as tainted for the active Season after any
 * Super Owner economy injection (.addmoney/.setmoney/.addxp/.setxp/.addpoint/.setpoint/.maxakun).
 */
export async function markGroupTaintedForCurrentSeason(
  groupJid: string,
  now: Date = new Date(),
): Promise<void> {
  try {
    const tenant = await prisma.tenantGroup.findUnique({
      where: { groupJid },
      select: { groupJid: true, taintedForSeasonNumber: true },
    });
    if (!tenant) return;
    const state = await seasonRepository.getOrCreateState(now);
    const seasonNumber = Math.max(0, state.currentSeasonNumber);
    if (tenant.taintedForSeasonNumber !== null && tenant.taintedForSeasonNumber >= seasonNumber) {
      return;
    }
    await prisma.tenantGroup.update({
      where: { groupJid },
      data: { taintedForSeasonNumber: seasonNumber },
    });
    tenantGuard.invalidateCache(groupJid);
  } catch {
    // Safe fallback for isolated unit tests without a live DB connection.
  }
}
