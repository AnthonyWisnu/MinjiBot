import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { getToolUpgradeRequirements, MAX_TOOL_LEVEL, TOOL_SPECS } from "../rpgCatalog";
import { parseRpgState, serializeRpgState, withItemsDelta, withToolState, type ToolType } from "../rpgState";
import type { ToolForgeResult, ToolUpgradeBatchResult } from "./adventureAndShop.types";
import { CraftTools } from "./craftTools";

export abstract class UpgradeTools extends CraftTools {
  async upgradeTool(groupJid: string, userJid: string, tool: ToolType): Promise<ToolForgeResult> {
    const res = await this.upgradeToolBatch(groupJid, userJid, tool, 1);
    return {
      mode: "upgrade",
      toolId: res.toolId,
      toolLabel: res.toolLabel,
      newLevel: res.newLevel,
      durability: res.durability,
      moneySpent: res.totalMoneySpent,
      currentMoney: res.currentMoney,
    };
  }

  async upgradeToolBatch(
    groupJid: string,
    userJid: string,
    tool: ToolType,
    stepsOrMax: number | "max" = 1,
  ): Promise<ToolUpgradeBatchResult> {
    if (
      stepsOrMax !== "max" &&
      (!Number.isInteger(stepsOrMax) || stepsOrMax <= 0 || stepsOrMax > MAX_TOOL_LEVEL)
    ) {
      throw new AppUserError(
        `Jumlah upgrade harus antara 1 sampai ${String(MAX_TOOL_LEVEL)} atau 'max'.`,
      );
    }

    const spec = TOOL_SPECS[tool];
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const current = state.tools[tool];

      if (current.level <= 0) {
        throw new AppUserError(
          `Kamu belum punya ${spec.label}. Buat dulu dengan *.craft ${tool}*!`,
        );
      }
      if (current.level >= MAX_TOOL_LEVEL) {
        throw new AppUserError(
          `${spec.label} kamu sudah mencapai level maksimal (Lv. ${String(MAX_TOOL_LEVEL)})!`,
        );
      }

      const remainingLevels = MAX_TOOL_LEVEL - current.level;
      if (stepsOrMax !== "max" && stepsOrMax > remainingLevels) {
        throw new AppUserError(
          `${spec.label} saat ini Lv.${String(current.level)}, sisa upgrade hingga Lv.${String(MAX_TOOL_LEVEL)} hanya *${String(remainingLevels)} level*. Gunakan *.upgrade ${tool} max* atau masukkan <= ${String(remainingLevels)}.`,
        );
      }

      const maxTargetSteps = stepsOrMax === "max" ? remainingLevels : stepsOrMax;
      let runningMoney = profile.moneyBalance;
      const runningItems: Record<string, number> = { ...state.items };
      const materialsUsed: Record<string, number> = {};
      let totalMoneyCost = 0n;
      let totalXpGained = 0;
      let levelsGained = 0;
      let stoppedReason: ToolUpgradeBatchResult["stoppedReason"] = "reached_target";

      for (let step = 0; step < maxTargetSteps; step += 1) {
        const nextLevel = current.level + levelsGained + 1;
        const stepReq = getToolUpgradeRequirements(tool, nextLevel);
        const stepMoney = stepReq.moneyCost;
        const stepMissing: string[] = [];

        for (const [mat, reqQty] of Object.entries(stepReq.materials)) {
          const owned = runningItems[mat] ?? 0;
          if (owned < reqQty) {
            stepMissing.push(`${mat} (${String(owned)}/${String(reqQty)})`);
          }
        }

        if (runningMoney < stepMoney || stepMissing.length > 0) {
          if (stepsOrMax !== "max" || levelsGained === 0) {
            if (runningMoney < stepMoney && levelsGained === 0) {
              throw new AppUserError(
                `Biaya upgrade ${spec.label} ke Lv. ${String(nextLevel)} adalah ${formatRupiah(stepMoney)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
              );
            }
            if (stepMissing.length > 0 && levelsGained === 0) {
              throw new AppUserError(
                `Bahan kurang untuk upgrade ${spec.label} ke Lv. ${String(nextLevel)}: ${stepMissing.join(", ")}.`,
              );
            }
            if (runningMoney < stepMoney) {
              const totalNeededSoFar = totalMoneyCost + stepMoney;
              throw new AppUserError(
                `Dompet kurang untuk upgrade +${String(maxTargetSteps)} level ke Lv.${String(current.level + maxTargetSteps)} (kurang untuk tahap Lv.${String(nextLevel)}, butuh minimal ${formatRupiah(totalNeededSoFar)}).`,
              );
            }
            throw new AppUserError(
              `Bahan kurang saat tahap upgrade ke Lv.${String(nextLevel)}: ${stepMissing.join(", ")}.`,
            );
          }

          stoppedReason = "insufficient_resources";
          break;
        }

        runningMoney -= stepMoney;
        totalMoneyCost += stepMoney;
        totalXpGained += 50 + 15 * nextLevel;
        for (const [mat, reqQty] of Object.entries(stepReq.materials)) {
          runningItems[mat] = (runningItems[mat] ?? 0) - reqQty;
          materialsUsed[mat] = (materialsUsed[mat] ?? 0) + reqQty;
        }
        levelsGained += 1;
      }

      const finalLevel = current.level + levelsGained;
      if (finalLevel >= MAX_TOOL_LEVEL) {
        stoppedReason = "max_level";
      }

      const itemDeltas: Record<string, number> = {};
      for (const [mat, qty] of Object.entries(materialsUsed)) {
        itemDeltas[mat] = -qty;
      }

      const nextState = withToolState(withItemsDelta(state, itemDeltas), tool, {
        level: finalLevel,
        durability: 100,
        enchant: current.enchant ?? null,
      });

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalMoneyCost } },
        data: {
          moneyBalance: { decrement: totalMoneyCost },
          experience: { increment: totalXpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat upgrade alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -totalMoneyCost,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note:
            levelsGained === 1
              ? `upgrade_${tool}_lv${String(finalLevel)}`
              : `upgrade_${tool}_lv${String(current.level)}_to_${String(finalLevel)}`,
        },
        tx,
      );

      return {
        toolId: tool,
        toolLabel: spec.label,
        oldLevel: current.level,
        newLevel: finalLevel,
        levelsGained,
        durability: 100,
        totalMoneySpent: totalMoneyCost,
        materialsUsed,
        xpGained: totalXpGained,
        stoppedReason,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
