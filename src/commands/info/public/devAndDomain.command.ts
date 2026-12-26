import { publicInfoService } from "../../../services/info/publicInfo.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { ensureMediaCommandAllowed } from "../../../utils/dmAccess";
import { uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";

async function handleGithubStalk(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const user = context.args[0]?.trim() ?? "";
    if (!user) {
      context.markFailed?.("rejected");
      await context.reply(uiUsage("PROFIL GITHUB", ".githubstalk <username>", [".githubstalk torvalds"]));
      return;
    }

    const p = await publicInfoService.getGithubProfile(user);
    await context.reply(
      [
        uiHeader("PROFIL GITHUB"),
        `Nama: *${p.name}* (@${p.login})`,
        `Bio: ${p.bio}`,
        `Repositori: *${String(p.publicRepos)} publik*`,
        `Pengikut: *${String(p.followers)}* · Mengikuti: *${String(p.following)}*`,
        `Lokasi: ${p.location}`,
        `Perusahaan: ${p.company}`,
        `Bergabung: ${p.createdAt}`,
        `Profil: ${p.htmlUrl}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mengambil profil GitHub."));
  }
}

async function handleNpmSearch(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const query = context.argsText.trim();
    if (!query) {
      context.markFailed?.("rejected");
      await context.reply(uiUsage("PENCARIAN NPM", ".npmsearch <nama_paket>", [".npmsearch sharp"]));
      return;
    }

    const items = await publicInfoService.searchNpmPackages(query);
    const lines = items.map(
      (pkg, idx) =>
        `${String(idx + 1)}. *${pkg.name}* (v${pkg.version})\n   ${pkg.description}\n   ${pkg.npmUrl}`,
    );
    await context.reply([uiHeader("PENCARIAN NPM"), "", ...lines].join("\n\n"));
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal mencari paket NPM."));
  }
}

async function handleWhois(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const domain = context.args[0]?.trim() ?? "";
    if (!domain) {
      context.markFailed?.("rejected");
      await context.reply(uiUsage("INFO DOMAIN", ".whois <domain>", [".whois google.com"]));
      return;
    }

    const w = await publicInfoService.getWhoisDomain(domain);
    await context.reply(
      [
        uiHeader("INFO DOMAIN"),
        `Domain: *${w.domain}*`,
        `Registrar: ${w.registrar}`,
        `Terdaftar: ${w.createdAt}`,
        `Diperbarui: ${w.updatedAt}`,
        `Kedaluwarsa: ${w.expiresAt}`,
        `Status: ${w.statuses.length > 0 ? w.statuses.join(", ") : "-"}`,
        `Nameserver: ${w.nameservers.length > 0 ? w.nameservers.join(", ") : "-"}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal memeriksa info domain."));
  }
}

async function handleTinyUrl(context: CommandContext): Promise<void> {
  try {
    if (!(await ensureMediaCommandAllowed(context))) return;
    const rawUrl = context.args[0]?.trim() ?? "";
    if (!rawUrl) {
      context.markFailed?.("rejected");
      await context.reply(uiUsage("PERPENDEK TAUTAN", ".tinyurl <tautan>", [".tinyurl https://example.com"]));
      return;
    }

    const short = await publicInfoService.shortenUrl(rawUrl);
    await context.reply([uiHeader("PERPENDEK TAUTAN"), `Tautan Pendek: ${short}`].join("\n"));
  } catch (error: unknown) {
    context.markFailed?.("error");
    await context.reply(formatUserSafeError(error, "Gagal memperpendek tautan."));
  }
}

export const devAndDomainCommands: CommandDefinition[] = [
  { name: "githubstalk", aliases: ["ghstalk"], execute: handleGithubStalk },
  { name: "npmsearch", aliases: ["npm"], execute: handleNpmSearch },
  { name: "whois", execute: handleWhois },
  { name: "tinyurl", aliases: ["shortlink"], execute: handleTinyUrl },
];
