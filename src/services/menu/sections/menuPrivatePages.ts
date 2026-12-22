import { MenuLayout } from "./menuLayout";
import type { CommandContext } from "../../../types/command";

export class MenuPrivatePages extends MenuLayout {
  buildOwnerMenu(): string {
    return this.renderNumberedSections(
      ["*── [ MENU SUPER OWNER ] ──*", "Mode: Private Chat"],
      [
        {
          title: "*── [ MANAJEMEN TENANT ] ──*",
          items: [
            ".pendinggroup",
            ".activatetenant <kode> <owner>",
            ".listtenant",
            ".tenantinfo <kode>",
            ".extendtenant <kode> <durasi>",
            ".settenantexpire <kode> <tgl>",
            ".blocktenant <kode>",
            ".unblocktenant <kode>",
            ".removetenant <kode>",
            ".purgetenant <kode>",
            ".addlimitall <kode> <jumlah>",
            ".koderedeem wizard | form | edit | list",
            ".setglobalgroup <on|off> <kode>",
            ".season reset",
            ".pajaktop <kode> <persen>",
            ".bc [-raw] [-tag] [kode] <pesan>",
          ],
        },
        {
          title: "*── [ NAVIGASI ] ──*",
          items: [".tenantmenu", ".featuremenu", ".menu"],
        },
      ],
    );
  }

  buildTenantOwnerMenu(): string {
    return this.renderNumberedSections(
      ["*── [ MENU TENANT ] ──*", "Mode: Private Chat"],
      [
        {
          title: "*── [ KONTROL SEWA ] ──*",
          items: [
            ".mytenant",
            ".usetenant <nomor/kode>",
            ".currenttenant",
            ".cleartenant",
            ".transferowner @user",
            ".addtenantadmin <nomor>",
            ".removetenantadmin <nomor>",
            ".listtenantadmin",
            ".pajaktop <kode> <persen>",
          ],
        },
        {
          title: "*── [ ATUR GRUP ] ──*",
          items: [
            ".feature <fitur> <on/off>",
            ".welcome [on|off]",
            ".setwelcome <pesan>",
            ".goodbye [on|off]",
            ".setgoodbye <pesan>",
            ".antilink [on|off]",
            ".antispam [on|off]",
            ".bmkg [on|off]",
          ],
        },
        {
          title: "*── [ AI & MEDIA ] ──*",
          items: [
            ".ai <pertanyaan> (L)",
            ".simi <pesan> (L)",
            ".tt <url> (L)",
            ".ig <url> (L)",
            ".yt / .ytmp4 <url> (L)",
            ".x <url> (L)",
            ".pin <kata/url> (L)",
            ".play / .ytmp3 <lagu> (L)",
            ".lirik [doc] <judul> (L)",
            ".hd [doc] (L)",
            ".s / .sticker",
            ".sa (stiker suara)",
            ".smeme <teks>",
            ".brat <teks>",
            ".toimg",
          ],
        },
        {
          title: "*── [ INFORMASI ] ──*",
          items: [".profile", ".menu"],
        },
      ],
    );
  }

  buildFeatureMenu(): string {
    return [
      "*── [ KONTROL FITUR ] ──*",
      "Format: .feature <fitur> <on/off>",
      "",
      "1. downloader",
      "2. hd",
      "3. game",
      "4. welcome",
      "5. antilink",
      "6. antispam",
      "7. reminder",
      "8. tagall",
      "9. antidelete",
      "10. goodbye",
      "11. antiraid",
      "12. bmkg",
    ].join("\n");
  }

  protected buildPrivateMenu(context: CommandContext): string {
    if (context.role === "SUPER_OWNER") {
      return this.buildOwnerMenu();
    }

    if (context.role === "TENANT_OWNER") {
      return this.buildTenantOwnerMenu();
    }

    return [
      "*── [ BANTUAN BOT ] ──*",
      "Fitur bot aktif di grup terdaftar.",
      "Hubungi Owner untuk sewa bot.",
      "",
      "1. .menu",
      "2. .ai <pertanyaan> (L)",
      "3. .simi <pesan> (L)",
      "4. .menfess <kode> <pesan>",
      "5. .ww <aksi> <nomor>",
    ].join("\n");
  }
}
