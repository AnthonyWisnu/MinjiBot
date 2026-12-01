import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { toWibDateKey } from "../../../utils/wibDate";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import {
  DIVINE_ENCHANT_MIN_TOOL_LEVEL,
  ENCHANT_DIVINE_PITY_THRESHOLD,
  ENCHANT_MIN_TOOL_LEVEL,
  findToolEnchantSpec,
  formatToolEnchantTag,
  getToolEnchantsForTool,
  SHOP_ITEM_MAP,
  TOOL_ENCHANT_MATERIALS,
  TOOL_ENCHANT_MONEY_COST,
  TOOL_ENCHANT_TIER_LABELS,
  TOOL_SPECS,
} from "../rpgCatalog";
import {
  parseRpgState,
  reserveCappedDailyXp,
  serializeRpgState,
  TOOL_TYPES,
  withItemsDelta,
  withToolState,
  type ToolEnchantTier,
  type ToolType,
} from "../rpgState";
import type { EnchantOverviewEntry, EnchantOverviewResult, EnchantToolResult } from "./combatAndGear.types";
import { UpgradeTools } from "./upgradeTools";

const TIER_ORDER: readonly ToolEnchantTier[] = ["rare", "epic", "mythic", "divine"];

function rollEnchantTier(tierRoll: number, useStone: boolean, canDivine: boolean): ToolEnchantTier {
  const raw: ToolEnchantTier = useStone
    ? tierRoll <= 15
      ? "rare"
      : tierRoll <= 55
        ? "epic"
        : tierRoll <= 86
          ? "mythic"
          : "divine"
    : tierRoll <= 50
      ? "rare"
      : tierRoll <= 82
        ? "epic"
        : tierRoll <= 96
          ? "mythic"
          : "divine";
  return raw === "divine" && !canDivine ? "mythic" : raw;
}

export abstract class ToolEnchant extends UpgradeTools {
  async getEnchantOverview(groupJid: string, userJid: string): Promise<EnchantOverviewResult> {
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);
    const state = parseRpgState(profile.rpgState);

    const tools: EnchantOverviewEntry[] = TOOL_TYPES.map((toolId) => {
      const toolState = state.tools[toolId];
      const enchants = getToolEnchantsForTool(toolId);
      const curSpec = toolState.enchant ? findToolEnchantSpec(toolId, toolState.enchant.id) : null;
      return {
        id: toolId,
        label: TOOL_SPECS[toolId].label,
        level: toolState.level,
        durability: toolState.durability,
        eligible: toolState.level >= ENCHANT_MIN_TOOL_LEVEL,
        currentEnchantTag: toolState.enchant ? formatToolEnchantTag(toolId, toolState.enchant) : null,
        currentEnchantEffect:
          curSpec && toolState.enchant ? curSpec.effectByTier[toolState.enchant.tier] : null,
        availableEnchants: enchants.map((e) => ({
          id: e.id,
          name: e.name,
          rareEffect: e.effectByTier.rare,
          epicEffect: e.effectByTier.epic,
          mythicEffect: e.effectByTier.mythic,
          divineEffect: e.effectByTier.divine,
        })),
      };
    });

    return {
      minToolLevel: ENCHANT_MIN_TOOL_LEVEL,
      divineMinToolLevel: DIVINE_ENCHANT_MIN_TOOL_LEVEL,
      pityCount: state.enchantDivinePity,
      pityThreshold: ENCHANT_DIVINE_PITY_THRESHOLD,
      costMoney: TOOL_ENCHANT_MONEY_COST,
      materials: { ...TOOL_ENCHANT_MATERIALS },
      forgeStoneCount: state.items.batutempa ?? 0,
      moneyBalance: profile.moneyBalance,
      items: { ...state.items },
      tools,
    };
  }

  async enchantTool(
    groupJid: string,
    userJid: string,
    tool: ToolType,
    useAlchemyStone = false,
  ): Promise<EnchantToolResult> {
    const spec = TOOL_SPECS[tool];
    const pool = getToolEnchantsForTool(tool);
    const fallbackEnchant = pool[0];
    if (!fallbackEnchant) {
      throw new AppUserError(`Alat ${spec.label} belum memiliki daftar enchant.`);
    }

    const chosen = pool[this.random.intBetween(0, pool.length - 1)] ?? fallbackEnchant;
    const tierRoll = this.random.intBetween(1, 100);
    const rawXpGained = applyGroupXpEvent(groupJid, 350);
    const todayKey = toWibDateKey(new Date());
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      const current = state.tools[tool];

      if (current.level <= 0) {
        throw new AppUserError(`Kamu belum punya ${spec.label}. Buat dulu lewat *.craft ${tool}*!`);
      }
      if (current.level < ENCHANT_MIN_TOOL_LEVEL) {
        throw new AppUserError(
          `Syarat tempa *.enchant* minimal ${spec.label} *Lv.${String(ENCHANT_MIN_TOOL_LEVEL)}* (milikmu baru Lv.${String(current.level)}). Upgrade dulu via *.upgrade ${tool}*!`,
        );
      }

      const reqMaterials: Record<string, number> = {
        ...TOOL_ENCHANT_MATERIALS,
        ...(useAlchemyStone ? { batutempa: 1 } : {}),
      };
      const missing: string[] = [];
      const deltas: Record<string, number> = {};
      for (const [matId, reqQty] of Object.entries(reqMaterials)) {
        const have = state.items[matId] ?? 0;
        if (have < reqQty) {
          const matLabel = SHOP_ITEM_MAP.get(matId)?.label ?? matId;
          missing.push(`${matLabel} (${String(have)}/${String(reqQty)})`);
        }
        deltas[matId] = -reqQty;
      }
      if (missing.length > 0) {
        throw new AppUserError(
          `Bahan tempa enchant kurang: ${missing.join(", ")}. Kumpulkan lewat *.nambang*, *.nebang*, *.racik*, atau *.shop*!`,
        );
      }
      if (profile.moneyBalance < TOOL_ENCHANT_MONEY_COST) {
        throw new AppUserError(
          `Biaya tempa enchant adalah ${formatRupiah(TOOL_ENCHANT_MONEY_COST)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const canRollDivine = current.level >= DIVINE_ENCHANT_MIN_TOOL_LEVEL;
      const pityIncrement = canRollDivine ? (useAlchemyStone ? 1 : 0.5) : 0;
      const pityTriggered =
        canRollDivine && state.enchantDivinePity + pityIncrement >= ENCHANT_DIVINE_PITY_THRESHOLD;
      const rolledTier: ToolEnchantTier = pityTriggered
        ? "divine"
        : rollEnchantTier(tierRoll, useAlchemyStone, canRollDivine);
      // Anti-downgrade saat pakai Batu Tempa: tier tidak boleh turun dari enchant alat sebelumnya
      const existingTier = current.enchant?.tier ?? null;
      const tier: ToolEnchantTier =
        useAlchemyStone &&
        existingTier &&
        TIER_ORDER.indexOf(existingTier) > TIER_ORDER.indexOf(rolledTier)
          ? existingTier
          : rolledTier;
      const nextPity = !canRollDivine
        ? state.enchantDivinePity
        : tier === "divine"
          ? 0
          : Math.min(ENCHANT_DIVINE_PITY_THRESHOLD, state.enchantDivinePity + pityIncrement);

      const previousEnchantTag = current.enchant ? formatToolEnchantTag(tool, current.enchant) : null;
      const withTool = withToolState(withItemsDelta(state, deltas), tool, {
        level: current.level,
        durability: current.durability,
        enchant: { id: chosen.id, tier },
      });
      const xpReservation = reserveCappedDailyXp(
        { ...withTool, enchantDivinePity: nextPity },
        todayKey,
        "paidSinkXp",
        rawXpGained,
      );
      const xpGained = xpReservation.xpGranted;
      const nextState = xpReservation.nextState;

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: TOOL_ENCHANT_MONEY_COST } },
        data: {
          moneyBalance: { decrement: TOOL_ENCHANT_MONEY_COST },
          ...(xpGained > 0 ? { experience: { increment: xpGained } } : {}),
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat menempakan enchant alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -TOOL_ENCHANT_MONEY_COST,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `enchant_${tool}_${chosen.id}_${tier}${useAlchemyStone ? "_batu" : ""}`,
        },
        tx,
      );

      return {
        toolId: tool,
        toolLabel: spec.label,
        toolLevel: current.level,
        enchantId: chosen.id,
        enchantName: chosen.name,
        tier,
        tierLabel: TOOL_ENCHANT_TIER_LABELS[tier],
        tag: formatToolEnchantTag(tool, { id: chosen.id, tier }),
        effect: chosen.effectByTier[tier],
        previousEnchantTag,
        usedForgeStone: useAlchemyStone,
        pityTriggered,
        pityCountAfter: nextPity,
        moneySpent: TOOL_ENCHANT_MONEY_COST,
        materialsSpent: reqMaterials,
        xpGained,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
