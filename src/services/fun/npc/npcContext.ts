import type { GroupNpcClaimEntry, NpcProfileStore, NpcTxStore, CharacterLookupProvider, NpcDb, ResolvedNpcCharacter } from "./npc.types";
import { parsePersistedNpcClaims, serializePersistedNpcClaims, normalizeGender } from "./npc.utils";
import { GroupMemberProfileRepository } from "../../../repositories/groupMemberProfile.repository";
import { GroupMemberTransactionRepository } from "../../../repositories/groupMemberTransaction.repository";
import { geekNetworkService } from "../../info/geekNetwork.service";
import { type RandomProvider, defaultRandom } from "../../member/randomProvider";
import { prisma } from "../../../repositories/prismaClient";
import { readGroupEventSection, writeGroupEventSection } from "../../group/groupEventState.store";
import { AppUserError } from "../../../errors/appUserError";
import { findCuratedGameCharacter, renderNpcFallbackAvatar } from ".././npcCharacterCatalog";

export abstract class NpcContext {

  protected readonly claimsByGroup = new Map<string, Map<string, GroupNpcClaimEntry>>();
  protected readonly hydratedGroups = new Set<string>();

  constructor(
    protected readonly profileRepo: NpcProfileStore = new GroupMemberProfileRepository(),
    protected readonly txRepo: NpcTxStore = new GroupMemberTransactionRepository(),
    protected readonly lookupProvider: CharacterLookupProvider = geekNetworkService,
    protected readonly random: RandomProvider = defaultRandom,
    protected readonly db: NpcDb = prisma,
  ) {}

  resetCacheForTests(): void {
    this.claimsByGroup.clear();
    this.hydratedGroups.clear();
  }

  protected async hydrateClaims(groupJid: string): Promise<Map<string, GroupNpcClaimEntry>> {
    if (!this.hydratedGroups.has(groupJid)) {
      this.hydratedGroups.add(groupJid);
      const raw = await readGroupEventSection(this.db.tenantGroup, groupJid, "npcClaims");
      this.claimsByGroup.set(groupJid, parsePersistedNpcClaims(raw));
    }
    let map = this.claimsByGroup.get(groupJid);
    if (!map) {
      map = new Map<string, GroupNpcClaimEntry>();
      this.claimsByGroup.set(groupJid, map);
    }
    return map;
  }

  protected async persistClaims(groupJid: string): Promise<void> {
    const map = this.claimsByGroup.get(groupJid) ?? new Map<string, GroupNpcClaimEntry>();
    await writeGroupEventSection(
      this.db.tenantGroup,
      groupJid,
      "npcClaims",
      serializePersistedNpcClaims(map),
    );
  }

  async resolveCharacter(rawQuery: string): Promise<ResolvedNpcCharacter> {
    const cleaned = rawQuery.trim();
    if (cleaned.length < 2) {
      throw new AppUserError(
        "Masukkan nama karakter anime atau game! Contoh: *.cocoknpc Frieren* atau *.cocoknpc Raiden Shogun*",
      );
    }

    const curated = findCuratedGameCharacter(cleaned);
    if (curated) {
      let imageBuffer: Buffer | null = null;
      let imageUrl: string | null = null;
      if (curated.anilistSearchHint) {
        try {
          const ani = await this.lookupProvider.searchAniListCharacter(curated.anilistSearchHint);
          imageBuffer = ani.imageBuffer;
          imageUrl = ani.imageUrl;
        } catch {
          // Gunakan avatar fallback karakter game jika AniList tidak merespons
        }
      }
      const finalBuffer =
        imageBuffer && imageBuffer.length > 0
          ? imageBuffer
          : await renderNpcFallbackAvatar({
              name: curated.name,
              sourceTitle: curated.sourceTitle,
              kind: curated.kind,
              accentColor: curated.accentColor,
            });
      return {
        characterKey: curated.key,
        name: curated.name,
        sourceTitle: curated.sourceTitle,
        kind: curated.kind,
        gender: curated.gender,
        tagline: curated.tagline,
        imageUrl,
        imageBuffer: finalBuffer,
      };
    }

    const ani = await this.lookupProvider.searchAniListCharacter(cleaned);
    const slug = ani.nameFull
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const characterKey = ani.id ? `anilist:${String(ani.id)}` : `anilist:${slug || "unknown"}`;
    const sourceTitle = ani.appearances[0] ?? "Anime / Manga";
    const gender = normalizeGender(ani.gender);
    const finalBuffer =
      ani.imageBuffer && ani.imageBuffer.length > 0
        ? ani.imageBuffer
        : await renderNpcFallbackAvatar({
            name: ani.nameFull,
            sourceTitle,
            kind: "anime",
          });

    return {
      characterKey,
      name: ani.nameFull,
      sourceTitle,
      kind: "anime",
      gender,
      tagline:
        ani.description && ani.description !== "-"
          ? ani.description.slice(0, 120)
          : `Karakter populer dari ${sourceTitle}.`,
      imageUrl: ani.imageUrl,
      imageBuffer: finalBuffer,
    };
  }
}
