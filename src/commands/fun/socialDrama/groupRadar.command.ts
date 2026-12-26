import { socialDramaService } from "../../../services/fun/socialDrama.service";
import type { CommandContext } from "../../../types/command";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureDramaGroup, getActiveGroupHumanJids, tagOf } from "./socialDramaContext";

export async function handleSiapa(context: CommandContext): Promise<void> {
  if (!(await ensureDramaGroup(context, ".siapa"))) return;
  try {
    const prompt = context.argsText.trim();
    if (!prompt) {
      await context.reply(
        uiUsage("RADAR SIAPA", ".siapa <pertanyaan>", [".siapa yang paling sering ghosting?"]),
      );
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
        uiHeader("RADAR GRUP"),
        uiField("Pertanyaan", `Siapa ${prompt}`),
        uiField("Terpilih", tagOf(picked)),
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
      await context.reply(
        uiUsage("TOP PALING", ".paling <sifat>", [".paling gabut di grup ini"]),
      );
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
        uiHeader(`TOP PALING ${trait.slice(0, 14)}`),
        uiBoldField("Kategori", `Paling ${trait}`),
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
        uiUsage("UNDIAN ACAK", ".pick <1-10> <label>", [".pick 3 yang traktir kopi hari ini"]),
      );
      return;
    }

    const members = await getActiveGroupHumanJids(context);
    const picked = socialDramaService.pickRandomMembers(members, count);
    const lines = picked.map((jid, i) => `${String(i + 1)}. ${tagOf(jid)}`);

    await context.reply(
      [uiHeader("UNDIAN ACAK GRUP"), uiBoldField("Label", label), "", ...lines].join("\n"),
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
        uiHeader("PASANGAN ACAK GRUP"),
        uiField("Pasangan", `${tagOf(a)} x ${tagOf(b)}`),
        uiField("Kecocokan", compat.bar),
        uiField("Komentar", compat.verdict),
      ].join("\n"),
      { mentions: [a, b] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mencocokkan jodoh grup."));
  }
}
