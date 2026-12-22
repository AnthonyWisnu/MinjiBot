import { KEYWORD_SYNONYMS } from "./featureSearch.synonyms";
import { menuService, type MenuService, type SearchableMenuEntry } from "./menu.service";

export interface RouterCommandSummary {
  name: string;
  aliases: string[];
}

export interface FeatureSearchMatch {
  usage: string;
  category: string;
  primaryCommand: string;
  matchedAliases: string[];
  score: number;
}

export interface FeatureSearchResponse {
  query: string;
  matches: FeatureSearchMatch[];
  totalCatalogItems: number;
  totalRegisteredCommands: number;
  totalCommandsWithAliases: number;
}

export class FeatureSearchService {
  constructor(private readonly menu: Pick<MenuService, "getSearchableCatalog"> = menuService) {}

  search(
    rawQuery: string,
    routerCommands: readonly RouterCommandSummary[] = [],
    limit = 20,
  ): FeatureSearchResponse {
    const query = rawQuery.trim().toLowerCase().replace(/^\.+/, "");
    const catalog = this.menu.getSearchableCatalog();
    const aliasMap = new Map<string, string[]>();

    let totalWithAliases = 0;
    for (const cmd of routerCommands) {
      const lowerName = cmd.name.toLowerCase();
      const lowerAliases = cmd.aliases.map((a) => a.toLowerCase());
      aliasMap.set(lowerName, lowerAliases);
      totalWithAliases += 1 + lowerAliases.length;
    }

    if (!query) {
      return {
        query: "",
        matches: [],
        totalCatalogItems: catalog.length,
        totalRegisteredCommands: routerCommands.length,
        totalCommandsWithAliases: totalWithAliases,
      };
    }

    const tokens = query.split(/\s+/).filter((t) => t.length > 0);
    const synonymTargets = new Set<string>();
    for (const token of tokens) {
      const direct = Object.hasOwn(KEYWORD_SYNONYMS, token) ? KEYWORD_SYNONYMS[token] : undefined;
      if (direct) {
        for (const t of direct) synonymTargets.add(t);
      }
      for (const [synKey, targets] of Object.entries(KEYWORD_SYNONYMS)) {
        if (synKey.includes(token) || token.includes(synKey)) {
          for (const t of targets) synonymTargets.add(t);
        }
      }
    }

    const scored: FeatureSearchMatch[] = [];
    const seenCommands = new Set<string>();

    const evaluateEntry = (entry: SearchableMenuEntry): void => {
      const cmdAliases = aliasMap.get(entry.primaryCommand) ?? [];
      const allNames = Array.from(new Set([...entry.mentionedCommands, ...cmdAliases]));
      const usageLower = entry.usage.toLowerCase();
      const catLower = entry.category.toLowerCase();

      let score = 0;
      const matchedAliases: string[] = [];

      for (const token of tokens) {
        if (entry.primaryCommand === token) {
          score += 120;
        } else if (allNames.includes(token)) {
          score += 100;
          if (cmdAliases.includes(token)) matchedAliases.push(token);
        } else if (entry.primaryCommand.startsWith(token)) {
          score += 80;
        } else if (allNames.some((n) => n.startsWith(token))) {
          score += 70;
          for (const al of cmdAliases) {
            if (al.startsWith(token)) matchedAliases.push(al);
          }
        } else if (usageLower.includes(token)) {
          score += 55;
        } else if (allNames.some((n) => n.includes(token))) {
          score += 50;
          for (const al of cmdAliases) {
            if (al.includes(token)) matchedAliases.push(al);
          }
        } else if (catLower.includes(token)) {
          score += 35;
        }
      }

      if (allNames.some((n) => synonymTargets.has(n))) {
        score += 40;
      }

      if (score > 0) {
        seenCommands.add(entry.primaryCommand);
        scored.push({
          usage: entry.usage,
          category: entry.category,
          primaryCommand: entry.primaryCommand,
          matchedAliases: Array.from(new Set(matchedAliases)),
          score,
        });
      }
    };

    for (const entry of catalog) {
      evaluateEntry(entry);
    }

    // Also match router commands not explicitly listed in public menu (e.g., owner/special commands)
    for (const cmd of routerCommands) {
      const lowerName = cmd.name.toLowerCase();
      if (seenCommands.has(lowerName)) continue;
      const lowerAliases = cmd.aliases.map((a) => a.toLowerCase());
      const allNames = [lowerName, ...lowerAliases];

      let score = 0;
      const matchedAliases: string[] = [];
      for (const token of tokens) {
        if (lowerName === token) {
          score += 110;
        } else if (lowerAliases.includes(token)) {
          score += 95;
          matchedAliases.push(token);
        } else if (allNames.some((n) => n.includes(token))) {
          score += 45;
          for (const al of lowerAliases) {
            if (al.includes(token)) matchedAliases.push(al);
          }
        }
      }

      if (score > 0) {
        seenCommands.add(lowerName);
        scored.push({
          usage: `.${lowerName}`,
          category: "SISTEM / LAINNYA",
          primaryCommand: lowerName,
          matchedAliases: Array.from(new Set(matchedAliases)),
          score,
        });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.primaryCommand.localeCompare(b.primaryCommand);
    });

    return {
      query,
      matches: scored.slice(0, limit),
      totalCatalogItems: catalog.length,
      totalRegisteredCommands: routerCommands.length,
      totalCommandsWithAliases: totalWithAliases,
    };
  }
}

export const featureSearchService = new FeatureSearchService();
