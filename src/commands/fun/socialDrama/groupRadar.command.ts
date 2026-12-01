import { socialDramaService } from "../../../services/fun/socialDrama.service";
import type { CommandContext } from "../../../types/command";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureDramaGroup, getActiveGroupHumanJids, tagOf } from "./socialDramaContext";

export async function handleSiapa(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".siapa"))) return;
  try {
    const prompt = context.argsText.trim();
    if (!prompt) {
      await context.reply("Gunakan: *.siapa <pertanyaan>*\nContoh: *.siapa yang paling sering ghosting?*");
      return;
    }
    const members = await getActiveGroupHumanJids(context);
    const [picked] = socialDramaService.pickRandomMembers(members, 1);
    if (!picked) {
      await context.reply("Gagal membaca anggota grup.");
      return;
    }

    await context.reply(
      [
        "*── [ RADAR GRUP ] ──*",
        `Pertanyaan : Siapa ${prompt}`,
        `Terpilih   : ${tagOf(picked)}`,
      ].join("\n"),
      { mentions: [picked] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memilih anggota grup."));
  }
}

export async function handlePaling(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".paling"))) return;
  try {
    const trait = context.argsText.trim();
    if (!trait) {
      await context.reply("Gunakan: *.paling <sifat>*\nContoh: *.paling gabut di grup ini*");
      return;
    }
    const members = await getActiveGroupHumanJids(context);
    const top = socialDramaService.pickRandomMembers(members, Math.min(3, members.length));
    const pcts = [99, 86, 73];
    const lines = top.map(
      (jid, i) => `${String(i + 1)}. ${tagOf(jid)} (${String(pcts[i] ?? 70)}%)`,
    );

    await context.reply(
      [
        `*── [ TOP PALING ${trait.toUpperCase().slice(0, 14)} ] ──*`,
        `Kategori: Paling *${trait}*`,
        "",
        ...lines,
      ].join("\n"),
      { mentions: top },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal memproses peringkat acak."));
  }
}

export async function handlePick(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".pick"))) return;
  try {
    const count = Number.parseInt(context.args[0] ?? "", 10);
    const label = context.args.slice(1).join(" ").trim() || "Peserta Terpilih";
    if (!Number.isInteger(count) || count < 1 || count > 10) {
      await context.reply(
        "Format salah.\nGunakan: *.pick <1-10> <label>*\nContoh: *.pick 3 yang traktir kopi hari ini*",
      );
      return;
    }

    const members = await getActiveGroupHumanJids(context);
    const picked = socialDramaService.pickRandomMembers(members, count);
    const lines = picked.map((jid, i) => `${String(i + 1)}. ${tagOf(jid)}`);

    await context.reply(
      [
        "*── [ UNDIAN ACAK GRUP ] ──*",
        `Label: *${label}*`,
        "",
        ...lines,
      ].join("\n"),
      { mentions: picked },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal melakukan undian anggota."));
  }
}

export async function handleJodohGrup(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".jodohgrup"))) return;
  try {
    const members = await getActiveGroupHumanJids(context);
    if (members.length < 2) {
      await context.reply("Minimal butuh 2 anggota di grup untuk mencocokkan jodoh.");
      return;
    }
    const [a, b] = socialDramaService.pickRandomMembers(members, 2);
    if (!a || !b) return;
    const compat = socialDramaService.computeCompatibility(a, b);

    await context.reply(
      [
        "*── [ PASANGAN ACAK GRUP ] ──*",
        `Pasangan  : ${tagOf(a)} x ${tagOf(b)}`,
        `Kecocokan : ${compat.bar}`,
        `Komentar  : ${compat.verdict}`,
      ].join("\n"),
      { mentions: [a, b] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencocokkan jodoh grup."));
  }
}
