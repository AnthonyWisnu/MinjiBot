import type { RouterCommandSummary } from "../services/menu/featureSearch.service";
import type { CommandDefinition } from "../types/command";
import { afkCommands } from "./afk/afk.command";
import { aiCommands } from "./ai/ai.command";
import { animeRoleplayCommands } from "./fun/animeRoleplay.command";
import { funCommands } from "./fun/fun.command";
import { localFunBankCommands } from "./fun/localFunBank.command";
import { menfessCommands } from "./fun/menfess.command";
import { npcRomanceCommands } from "./fun/npcRomance.command";
import { socialDramaCommands } from "./fun/socialDrama.command";
import { socialEconomyCommands } from "./fun/socialEconomy.command";
import { casinoPackCommands } from "./game/casinoPack.command";
import { gameCommands } from "./game/game.command";
import { quickQuizCommands } from "./game/quickQuiz.command";
import { sambungUndercoverCommands } from "./game/sambungUndercover.command";
import { teamWarCommands } from "./game/teamWar.command";
import { werewolfCommands } from "./game/werewolf.command";
import { baileysNativeCommands } from "./group/baileysNative.command";
import { createCustomStickerCommands } from "./group/customStickerCommand.command";
import { geekNetworkCommands } from "./info/geekNetwork.command";
import { publicInfoCommands } from "./info/publicInfo.command";
import { islamiCommands } from "./islami/islami.command";
import { islamiLocalCommands } from "./islami/islamiLocal.command";
import { audioEffectCommands } from "./media/audioEffect.command";
import { downloaderCommands } from "./media/downloader.command";
import { groupStatusCommands } from "./media/groupStatus.command";
import { hdCommands } from "./media/hd.command";
import { lightMakerCommands } from "./media/lightMaker.command";
import { lyricsCommands } from "./media/lyrics.command";
import { photoMemeCommands } from "./media/photoMeme.command";
import { playCommands } from "./media/play.command";
import { quoteCardCommands } from "./media/quoteCard.command";
import { stickerCommands } from "./media/sticker.command";
import { videoNoteCommands } from "./media/videoNote.command";
import { dailyCommand } from "./member/daily.command";
import { giftCommands } from "./member/gift.command";
import { leaderboardCommands } from "./member/leaderboard.command";
import { limitPurchaseCommands } from "./member/limitPurchase.command";
import { memberAdminCommands } from "./member/memberAdmin.command";
import { privacyCommands } from "./member/privacy.command";
import { profileCommands } from "./member/profile.command";
import { seasonCommands } from "./member/season.command";
import { walletCommands } from "./member/wallet.command";
import { createFeatureSearchCommands, menuCommands } from "./menu.command";
import { antiDeleteCommands } from "./moderation/antiDelete.command";
import { antiLinkCommands } from "./moderation/antiLink.command";
import { antiRaidCommands } from "./moderation/antiRaid.command";
import { antiSpamCommands } from "./moderation/antiSpam.command";
import { manualModerationCommands } from "./moderation/manualModeration.command";
import { warnCommands } from "./moderation/warn.command";
import { reminderCommands } from "./reminder/reminder.command";
import { pointShopCommand } from "./rpg/arena/pointShop.command";
import { arenaGiveawayShopCommands } from "./rpg/arenaGiveawayShop.command";
import { careerPrestigeCommands } from "./rpg/careerPrestige.command";
import { cryptoCommand } from "./rpg/crypto.command";
import { groupEconomyControlCommands } from "./rpg/groupEconomyControl.command";
import { politicsClanAnalyticsCommands } from "./rpg/politicsClanAnalytics.command";
import { raidFarmBuffBountyCommands } from "./rpg/raidFarmBuffBounty.command";
import { rpgCommands } from "./rpg/rpg.command";
import { rpgExpansionCommands } from "./rpg/rpgExpansion.command";
import { rpgInfiniteCommands } from "./rpg/rpgInfinite.command";
import { groupStatsCommands } from "./stats/groupStats.command";
import { tagAllCommands } from "./tagall/tagAll.command";
import { superOwnerTenantCommands } from "./tenant/superOwnerTenant.command";
import { superRedeemCommands } from "./redeem/superRedeem.command";
import { tenantAdminCommands } from "./tenant/tenantAdmin.command";
import { tenantFeatureCommands } from "./tenant/tenantFeature.command";
import { tenantOwnerCommands } from "./tenant/tenantOwner.command";
import { tenantPanelCommands } from "./tenant/tenantPanel.command";
import { transferOwnerCommands } from "./tenant/transferOwner.command";
import { dailyUtilityCommands } from "./tools/dailyUtility.command";
import { groupToolCommands } from "./tools/tools.command";
import { welcomeCommands } from "./welcome/welcome.command";

export function buildAllCommands(deps: {
  hasCommand: (cmd: string) => boolean;
  listCommandEntries: () => readonly RouterCommandSummary[];
}): CommandDefinition[] {
  return [
    ...menuCommands, ...superOwnerTenantCommands, ...superRedeemCommands, ...tenantOwnerCommands, ...tenantPanelCommands,
    ...transferOwnerCommands, ...tenantAdminCommands, ...tenantFeatureCommands, ...afkCommands,
    ...aiCommands, ...hdCommands, ...stickerCommands, ...lightMakerCommands, ...photoMemeCommands,
    ...groupStatusCommands, ...videoNoteCommands, ...quoteCardCommands, ...audioEffectCommands,
    ...playCommands, ...lyricsCommands, ...downloaderCommands, ...welcomeCommands, ...antiLinkCommands,
    ...antiSpamCommands, ...antiDeleteCommands, ...manualModerationCommands, ...warnCommands,
    ...antiRaidCommands, ...reminderCommands, ...tagAllCommands, ...gameCommands, ...quickQuizCommands,
    ...sambungUndercoverCommands, ...casinoPackCommands, ...werewolfCommands, ...teamWarCommands,
    ...funCommands, ...localFunBankCommands, ...menfessCommands, ...npcRomanceCommands,
    ...socialDramaCommands, ...socialEconomyCommands, ...animeRoleplayCommands, ...rpgCommands,
    cryptoCommand, ...rpgInfiniteCommands, ...rpgExpansionCommands, ...careerPrestigeCommands,
    ...arenaGiveawayShopCommands, pointShopCommand, ...raidFarmBuffBountyCommands,
    ...politicsClanAnalyticsCommands, ...groupEconomyControlCommands, dailyCommand,
    ...limitPurchaseCommands, ...walletCommands, ...giftCommands, ...memberAdminCommands,
    ...profileCommands, ...privacyCommands, ...seasonCommands, ...leaderboardCommands,
    ...groupStatsCommands, ...groupToolCommands, ...dailyUtilityCommands, ...islamiCommands,
    ...islamiLocalCommands, ...publicInfoCommands, ...geekNetworkCommands, ...baileysNativeCommands,
    ...createCustomStickerCommands(deps.hasCommand),
    ...createFeatureSearchCommands(deps.listCommandEntries),
  ];
}
