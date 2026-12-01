import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { TOOL_SPECS } from "../rpgCatalog";
import { parseRpgState, serializeRpgState, TOOL_TYPES, withItemsDelta, withToolState, type ToolType } from "../rpgState";
import type { ToolForgeResult, ToolCraftBatchResult } from "./adventureAndShop.types";
import { ShopSale } from "./shopSale";

export abstract class CraftTools extends ShopSale {
  async craftTool(groupJid: string, userJid: string, tool: ToolType): Promise<ToolForgeResult> {
    const res = await this.craftToolsBatch(groupJid, userJid, tool);
    const entry = res.crafted[0];
    if (!entry) {
      throw new AppUserError("Gagal membuat alat.");
    }
    return {
      mode: "craft",
      toolId: entry.toolId,
      toolLabel: entry.toolLabel,
      newLevel: entry.newLevel,
      durability: 100,
      moneySpent: entry.moneySpent,
      currentMoney: res.currentMoney,
    };
  }

  async craftToolsBatch(
    groupJid: string,
    userJid: string,
    target: ToolType | "all",
  ): Promise<ToolCraftBatchResult> {
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const candidates: ToolType[] =
        target === "all"
          ? TOOL_TYPES.filter((t) => state.tools[t].level <= 0)
          : [target];

      if (candidates.length === 0) {
        throw new AppUserError(
          "Semua alat (Pedang, Armor, Pickaxe, Pancingan) sudah kamu miliki! Gunakan *.upgrade <alat> [jml|max]*.",
        );
      }

      if (target !== "all" && state.tools[target].level > 0) {
        const spec = TOOL_SPECS[target];
        throw new AppUserError(
          `Kamu sudah punya ${spec.label} (Lv. ${String(state.tools[target].level)}). Gunakan *.upgrade ${target}* untuk menaikkan levelnya!`,
        );
      }

      let totalMoneyCost = 0n;
      const totalMaterials: Record<string, number> = {};
      for (const toolId of candidates) {
        const spec = TOOL_SPECS[toolId];
        totalMoneyCost += spec.craftCostMoney;
        for (const [mat, qty] of Object.entries(spec.craftMaterials)) {
          totalMaterials[mat] = (totalMaterials[mat] ?? 0) + qty;
        }
      }

      if (profile.moneyBalance < totalMoneyCost) {
        const label =
          candidates.length === 1 && candidates[0]
            ? TOOL_SPECS[candidates[0]].label
            : `${String(candidates.length)} alat sekaligus`;
        throw new AppUserError(
          `Biaya craft ${label} adalah ${formatRupiah(totalMoneyCost)}, dompetmu baru ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const missing: string[] = [];
      const deltas: Record<string, number> = {};
      for (const [mat, reqQty] of Object.entries(totalMaterials)) {
        const owned = state.items[mat] ?? 0;
        if (owned < reqQty) {
          missing.push(`${mat} (${String(owned)}/${String(reqQty)})`);
        }
        deltas[mat] = -reqQty;
      }
      if (missing.length > 0) {
        const label =
          candidates.length === 1 && candidates[0]
            ? TOOL_SPECS[candidates[0]].label
            : `${String(candidates.length)} alat sekaligus`;
        throw new AppUserError(`Bahan kurang untuk craft ${label}: ${missing.join(", ")}.`);
      }

      let nextState = withItemsDelta(state, deltas);
      const crafted: ToolCraftBatchResult["crafted"] = [];
      for (const toolId of candidates) {
        const spec = TOOL_SPECS[toolId];
        nextState = withToolState(nextState, toolId, { level: 1, durability: 100 });
        crafted.push({
          toolId,
          toolLabel: spec.label,
          newLevel: 1,
          moneySpent: spec.craftCostMoney,
        });
      }

      const xpGained = 120 * crafted.length;
      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalMoneyCost } },
        data: {
          moneyBalance: { decrement: totalMoneyCost },
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Uang dompet tidak cukup saat membuat alat.");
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
            crafted.length === 1 && crafted[0]
              ? `craft_${crafted[0].toolId}`
              : `craft_all:${crafted.map((c) => c.toolId).join(",")}`,
        },
        tx,
      );

      return {
        crafted,
        totalMoneySpent: totalMoneyCost,
        materialsUsed: totalMaterials,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
