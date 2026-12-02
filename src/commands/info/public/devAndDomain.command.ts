import { publicInfoService } from "../../../services/info/publicInfo.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleGithubStalk(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const user = context.args[0]?.trim() ?? "";
    if (!user) {
      await context.reply("Format salah.\nGunakan: *.githubstalk <username>*\nContoh: *.githubstalk torvalds*");
      return;
    }

    const p = await publicInfoService.getGithubProfile(user);
    await context.reply(
      [
        "*── [ PROFIL GITHUB ] ──*",
        `Nama      : *${p.name}* (@${p.login})`,
        `Bio       : ${p.bio}`,
        `Repo      : ${String(p.publicRepos)} publik`,
        `Followers : ${String(p.followers)} | Following: ${String(p.following)}`,
        `Lokasi    : ${p.location}`,
        `Perusahaan: ${p.company}`,
        `Bergabung : ${p.createdAt}`,
        `Profil    : ${p.htmlUrl}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil profil GitHub."));
  }
}

async function handleNpmSearch(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const query = context.argsText.trim();
    if (!query) {
      await context.reply("Format salah.\nGunakan: *.npmsearch <nama_paket>*\nContoh: *.npmsearch sharp*");
      return;
    }

    const items = await publicInfoService.searchNpmPackages(query);
    const lines = items.map(
      (pkg, idx) =>
        `${String(idx + 1)}. *${pkg.name}* (v${pkg.version})\n   ${pkg.description}\n   ${pkg.npmUrl}`,
    );
    await context.reply(["*── [ PENCARIAN NPM ] ──*", ...lines].join("\n\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencari paket NPM."));
  }
}

async function handleWhois(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const domain = context.args[0]?.trim() ?? "";
    if (!domain) {
      await context.reply("Format salah.\nGunakan: *.whois <domain>*\nContoh: *.whois google.com*");
      return;
    }

    const w = await publicInfoService.getWhoisDomain(domain);
    await context.reply(
      [
        "*── [ WHOIS / RDAP DOMAIN ] ──*",
        `Domain     : *${w.domain}*`,
        `Registrar  : ${w.registrar}`,
        `Terdaftar  : ${w.createdAt}`,
        `Diperbarui : ${w.updatedAt}`,
        `Kadaluarsa : ${w.expiresAt}`,
        `Status     : ${w.statuses.length > 0 ? w.statuses.join(", ") : "-"}`,
        `Nameserver : ${w.nameservers.length > 0 ? w.nameservers.join(", ") : "-"}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memeriksa WHOIS domain."));
  }
}

async function handleTinyUrl(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const rawUrl = context.args[0]?.trim() ?? "";
    if (!rawUrl) {
      await context.reply("Format salah.\nGunakan: *.tinyurl <link>*\nContoh: *.tinyurl https://example.com*");
      return;
    }

    const short = await publicInfoService.shortenUrl(rawUrl);
    await context.reply(["*── [ PERPENDEK LINK ] ──*", `Link Pendek: ${short}`].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memperpendek link."));
  }
}

export const devAndDomainCommands: CommandDefinition[] = [
  { name: "githubstalk", aliases: ["ghstalk"], execute: handleGithubStalk },
  { name: "npmsearch", aliases: ["npm"], execute: handleNpmSearch },
  { name: "whois", execute: handleWhois },
  { name: "tinyurl", aliases: ["shortlink"], execute: handleTinyUrl },
];
