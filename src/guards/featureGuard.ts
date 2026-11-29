import { roleGuard } from "./roleGuard";
import type { CommandContext } from "../types/command";
import type { TenantFeatureKey } from "../types/feature";
import { tenantFeatureService } from "../services/tenant/tenantFeature.service";

interface TenantFeatureLookup {
  isFeatureEnabled(groupJid: string, feature: TenantFeatureKey): Promise<boolean>;
}

const COMMAND_FEATURE_MAP = new Map<string, TenantFeatureKey>([
  ["tt", "downloader"],
  ["ig", "downloader"],
  ["igstory", "downloader"],
  ["yt", "downloader"],
  ["facebook", "downloader"],
  ["fb", "downloader"],
  ["threads", "downloader"],
  ["gitclone", "downloader"],
  ["play", "downloader"],
  ["lirik", "downloader"],
  ["hd", "hd"],
  ["remind", "reminder"],
  ["remindall", "reminder"],
  ["listreminder", "reminder"],
  ["delreminder", "reminder"],
  ["tagall", "tagall"],
  ["hidetag", "tagall"],
  ["kuis", "game"],
  ["family100", "game"],
  ["tebakkata", "game"],
  ["tebakemoji", "game"],
  ["tebakangka", "game"],
  ["mtk", "game"],
  ["math", "game"],
  ["katla", "game"],
  ["caklontong", "game"],
  ["cakl", "game"],
  ["bom", "game"],
  ["clue", "game"],
  ["hint", "game"],
  ["slot", "game"],
  ["tictactoe", "game"],
  ["nyerah", "game"],
  ["mulung", "game"],
  ["kerja", "game"],
  ["work", "game"],
  ["ojek", "game"],
  ["nambang", "game"],
  ["berburu", "game"],
  ["hunt", "game"],
  ["mancing", "game"],
  ["kolam", "game"],
  ["korupsi", "game"],
  ["megakorupsi", "game"],
  ["pajak", "game"],
  ["kas", "game"],
  ["maling", "game"],
  ["rob", "game"],
  ["merampok", "game"],
  ["bansos", "game"],
  ["casino", "game"],
  ["judi", "game"],
  ["duel", "game"],
  ["terimaduel", "game"],
  ["tolakduel", "game"],
  ["crypto", "game"],
  ["kripto", "game"],
  ["cooldown", "game"],
  ["cd", "game"],
  ["inventory", "game"],
  ["inv", "game"],
  ["tas", "game"],
  ["kandang", "game"],
  ["pet", "game"],
  ["pets", "game"],
  ["petshop", "game"],
  ["tokopet", "game"],
  ["adopsipet", "game"],
  ["telurpet", "game"],
  ["tetaspet", "game"],
  ["eggpet", "game"],
  ["ekspedisipet", "game"],
  ["petekspedisi", "game"],
  ["kirimpet", "game"],
  ["heal", "game"],
  ["adventure", "game"],
  ["petualangan", "game"],
  ["adv", "game"],
  ["nebang", "game"],
  ["berkebon", "game"],
  ["berkebun", "game"],
  ["masak", "game"],
  ["cook", "game"],
  ["shop", "game"],
  ["toko", "game"],
  ["craft", "game"],
  ["upgrade", "game"],
  ["repair", "game"],
  ["perbaikialat", "game"],
  ["open", "game"],
  ["gacha", "game"],
  ["bukapeti", "game"],
  ["feed", "game"],
  ["ramuan", "game"],
  ["evolusi", "game"],
  ["evolve", "game"],
  ["evo", "game"],
  ["fight", "game"],
  ["bosslist", "game"],
  ["soloboss", "game"],
  ["fightkucing", "game"],
  ["fightkyubi", "game"],
  ["fightcentaur", "game"],
  ["fightgriffin", "game"],
  ["fightnaga", "game"],
  ["fightphonix", "game"],
  ["fightphoenix", "game"],
  ["fightponix", "game"],
  ["fighttitan", "game"],
  ["fightmonarch", "game"],
  ["fightoverlord", "game"],
  ["fightchronos", "game"],
  ["berbisnis", "game"],
  ["bisnis", "game"],
  ["dungeon", "game"],
  ["serang", "game"],
  ["membunuh", "game"],
  ["werewolf", "game"],
  ["ww", "game"],
  ["war", "game"],
  ["attack", "game"],
  ["susunkata", "game"],
  ["tebakbendera", "game"],
  ["siapakahaku", "game"],
  ["tebakkalimat", "game"],
  ["tebaklirik", "game"],
  ["tekateki", "game"],
  ["asahotak", "game"],
  ["tebakkimia", "game"],
  ["tebakibukota", "game"],
  ["tebakprovinsi", "game"],
  ["tebaklagu", "game"],
  ["benarsalah", "game"],
  ["sambungkata", "game"],
  ["undercover", "game"],
  ["uc", "game"],
  ["blackjack", "game"],
  ["bj", "game"],
  ["suit", "game"],
  ["dadu", "game"],
  ["koin", "game"],
  ["roulette", "game"],
  ["tebakdadu", "game"],
  ["hilow", "game"],
  ["russian", "game"],
  ["spin", "game"],
  ["wheel", "game"],
]);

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
      message: "Fitur ini sedang dinonaktifkan untuk grup ini.",
    };
  }
}

export const featureGuard = new FeatureGuard();
