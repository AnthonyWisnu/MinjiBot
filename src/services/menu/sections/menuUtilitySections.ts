import { MenuInfoSections } from "./menuInfoSections";
import type { TenantFeatureSetting } from "@prisma/client";
import type { MenuSection } from "../menu.types";

export class MenuUtilitySections extends MenuInfoSections {
  protected buildInteractiveToolsSection(): MenuSection {
    return {
      title: "*[ INTERAKSI GRUP ]*",
      items: [
        ".mulaiabsen <judul>",
        ".absen",
        ".cekabsen",
        ".hapusabsen",
        ".poll tanya|opsi1|opsi2",
        ".mulaivote / .vote <topik>",
        ".upvote",
        ".devote",
        ".cekvote",
        ".hapusvote",
        ".buatcatatan <judul>|<isi>",
        ".lihatcatatan <judul>",
        ".listcatatan",
        ".hapuscatatan <judul>",
        ".infogrup",
        ".listadmin",
        ".tagme",
        ".link",
        ".buatevent <j>|<tgl>|[lok]",
        ".pinpesan [24j|7h|30h] (Admin)",
        ".unpinpesan (Admin)",
        ".react <emoji>",
        ".lokasi <tempat>",
        ".kontakowner / .owner",
        ".buatkontak <nama>|<no>",
        ".setnamagrup <nama> (Admin)",
        ".setdeskripsigrup <teks> (Admin)",
        ".setppgrup (Admin)",
        ".revokelink (Admin)",
        ".pesansementara <dur> (Admin)",
        ".setcmd <perintah> (Admin)",
        ".delcmd (Admin)",
        ".listcmd",
      ],
    };
  }

  protected buildUtilitySection(featureSetting: TenantFeatureSetting | null): MenuSection | null {
    const reminderOn = !featureSetting || featureSetting.reminderEnabled;
    const tagAllOn = !featureSetting || featureSetting.tagAllEnabled;
    const items: string[] = [];

    if (reminderOn) {
      items.push(".remind <waktu> <pesan>", ".listreminder");
    }
    if (tagAllOn) {
      items.push(".tagall (Admin)", ".hidetag <pesan> (Admin)");
    }

    if (items.length === 0) {
      return null;
    }

    return {
      title: "*[ PENGINGAT ]*",
      items,
    };
  }

  protected buildModerationSection(includeAdvanced: boolean): MenuSection {
    const items: string[] = [
      ".antilink [on|off] (Admin)",
      ".antispam [on|off] (Admin)",
      ".antidelete [on|off] (Admin)",
      ".antiraid [on|off] (Admin)",
    ];

    if (includeAdvanced) {
      items.push(".antispam mode <mode>");
      items.push(".antiraid setting <n> <detik>");
    }

    items.push(
      ".grup [buka|tutup] (Admin)",
      ".warn @anggota [alasan] (Admin)",
      ".unwarn @anggota (Admin)",
      ".warns [@anggota]",
      ".resetwarn @anggota (Admin)",
      ".setwarn <jumlah> (Admin)",
      ".silent [hari] (Admin)",
      ".kick @anggota (Admin)",
      ".add <nomor> (Admin)",
      ".promote @anggota (Admin)",
      ".demote @anggota (Admin)",
      ".del (Admin)",
    );

    return {
      title: "*[ MODERASI GRUP ]*",
      items,
    };
  }
}
