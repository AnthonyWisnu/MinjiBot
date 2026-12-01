import { avatarService } from "../../../services/media/avatar.service";
import { memberProfileViewService } from "../../../services/member/memberProfileView.service";
import { profileCardService } from "../../../services/member/profileCard.service";
import { getProfileThemeSpec, normalizeProfileThemeId } from "../../../services/member/profileThemes";
import { groupEconomyControlService } from "../../../services/rpg/groupEconomyControl.service";
import { getPetDisplayName } from "../../../services/rpg/rpgCatalog";
import { getFeaturedPet, parseRpgState } from "../../../services/rpg/rpgState";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah } from "../../../utils/currency";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./groupEconomyContext";

// ==================== 2. TOKO TEMA PROFIL & FLEX ====================

export async function handleTemaProfil(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;

  const sub = (context.args[0] ?? "list").trim().toLowerCase();
  const argTheme = context.args[1];

  try {
    const sender = await resolveSender(context);

    if (sub === "list" || sub === "daftar" || sub === "katalog" || sub === "info") {
      const ov = await groupEconomyControlService.getProfileThemesOverview(context.chatJid, sender);
      const lines = ov.items.map((item, idx) => {
        const tag = item.equipped
          ? "[DIPAKAI]"
          : item.owned
            ? "[DIMILIKI]"
            : item.spec.price > 0n
              ? `*${formatCompactRupiah(item.spec.price)}*`
              : "*GRATIS*";
        return [
          `*${String(idx + 1)}. ${item.spec.name}* (\`${item.spec.id}\`)`,
          `  ├ Status : ${tag}`,
          `  └ Info   : ${item.spec.tagline}`,
        ].join("\n");
      });

      await context.reply(
        [
          "╭─〔 TOKO TEMA PROFIL & FLEX 〕─╮",
          `│ Pemilik : ${tagOf(sender)}`,
          `│ Dompet  : *${formatCompactRupiah(ov.moneyBalance)}*`,
          `│ Aktif   : *${getProfileThemeSpec(ov.activeTheme).name}*`,
          "╰──────────────────────────────╯",
          "",
          ...lines,
          "",
          "*Perintah Cepat:*",
          "• `.temaprofil beli <kode>`",
          "• `.temaprofil pakai <kode>`",
          "• `.temaprofil preview <kode>`",
        ].join("\n"),
        { mentions: [sender] },
      );
      return;
    }

    if (sub === "beli" || sub === "buy") {
      const themeId = normalizeProfileThemeId(argTheme);
      if (!themeId) {
        await context.reply(
          "Format: *.temaprofil beli <kode>*\nContoh: *.temaprofil beli sakura*\nCek daftar: *.temaprofil*",
        );
        return;
      }
      const res = await groupEconomyControlService.buyProfileTheme(context.chatJid, sender, themeId);
      await context.reply(
        [
          "*── [ TEMA BARU TERPASANG! ] ──*",
          `Pemilik : ${tagOf(sender)}`,
          `Tema    : *${res.spec.name}* (${res.spec.id})`,
          `Biaya   : -${formatRupiah(res.pricePaid)}`,
          `Dompet  : ${formatRupiah(res.currentMoney)}`,
          "",
          "Langsung pamerkan kartu barumu dengan *.profile* atau *.flex*!",
        ].join("\n"),
        { mentions: [sender] },
      );
      return;
    }

    if (sub === "pakai" || sub === "use" || sub === "equip" || sub === "pasang") {
      const themeId = normalizeProfileThemeId(argTheme);
      if (!themeId) {
        await context.reply("Format: *.temaprofil pakai <kode>*\nContoh: *.temaprofil pakai midnight*");
        return;
      }
      const res = await groupEconomyControlService.equipProfileTheme(context.chatJid, sender, themeId);
      await context.reply(
        `Tema kartu profil & Black Card kamu diganti ke *${res.spec.name}*! Cek hasilnya lewat *.profile* atau *.flex*.`,
      );
      return;
    }

    if (sub === "preview" || sub === "contoh") {
      const themeId = normalizeProfileThemeId(argTheme);
      if (!themeId) {
        await context.reply("Format: *.temaprofil preview <kode>*\nContoh: *.temaprofil preview celestial*");
        return;
      }
      const spec = getProfileThemeSpec(themeId);
      const view = await memberProfileViewService.getOwnProfile(context.chatJid, sender);
      const state = parseRpgState(view.profile.rpgState);
      const featured = getFeaturedPet(state);
      const avatar = await avatarService
        .getAvatarWithFallback(context.socket, sender, context.senderAltJids)
        .catch(() => null);
      const phone = sender.split("@")[0] ?? sender;
      const pushName = context.message.pushName?.trim();
      const label = pushName && pushName.length > 0 ? pushName : phone;

      const cardPng = await profileCardService.generateCard({
        view,
        label,
        phone,
        role: "PREVIEW TEMA",
        isSuperOwner: false,
        avatarBuffer: avatar,
        themeId: spec.id,
        featuredPet: featured
          ? { label: getPetDisplayName(featured.id, featured.stage), level: featured.level }
          : null,
        customTitle: state.customTitle,
      });

      const caption = [
        `*── [ PREVIEW TEMA: ${spec.name.toUpperCase()} ] ──*`,
        `Harga : *${spec.price > 0n ? formatRupiah(spec.price) : "GRATIS"}*`,
        spec.price > 0n
          ? `Tertarik? Beli dengan *.temaprofil beli ${spec.id}*`
          : `Pasang dengan *.temaprofil pakai ${spec.id}*`,
      ].join("\n");

      const rawSocket = ((context as { socket?: unknown }).socket ?? {}) as {
        sendMessage?: (
          chatJid: string,
          content: { image: Buffer; caption: string },
          options?: { quoted?: unknown },
        ) => Promise<unknown>;
      };
      if (typeof rawSocket.sendMessage === "function") {
        await rawSocket.sendMessage(
          context.chatJid,
          { image: cardPng, caption },
          { quoted: context.message },
        );
        return;
      }
      await context.reply(caption);
      return;
    }

    await context.reply(
      "Sub-perintah tema:\n• *.temaprofil* (daftar tema)\n• *.temaprofil beli <kode>*\n• *.temaprofil pakai <kode>*\n• *.temaprofil preview <kode>*",
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses tema profil."));
  }
}
