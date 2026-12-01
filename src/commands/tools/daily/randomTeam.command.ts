import { randomInt } from "node:crypto";

import { dailyUtilityService } from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";

async function handleRandom(context: CommandContext): Promise<void> {
  const a = context.args[0] ? Number.parseInt(context.args[0], 10) : 1;
  const b = context.args[1] ? Number.parseInt(context.args[1], 10) : 100;
  if (!Number.isInteger(a) || !Number.isInteger(b) || Math.abs(b - a) > 1_000_000_000) {
    await context.reply("Format: .random [min] [max]\nContoh: .random 1 100");
    return;
  }
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  const picked = min === max ? min : randomInt(min, max + 1);
  await context.reply(
    `*── [ ANGKA ACAK ] ──*\nRentang : ${String(min)} - ${String(max)}\nHasil   : *${String(picked)}*`,
  );
}

async function handlePilih(context: CommandContext): Promise<void> {
  const options = context.argsText
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (options.length < 2) {
    await context.reply("Format: .pilih opsi1 | opsi2 | opsi3\nContoh: .pilih Bakso | Mie Ayam | Sate");
    return;
  }
  const picked = options[randomInt(0, options.length)] ?? options[0] ?? "";
  await context.reply(`*── [ PILIHAN MINJI ] ──*\nDari ${String(options.length)} opsi, pilih:\n\n*${picked}*`);
}

async function handleAcakUrutan(context: CommandContext): Promise<void> {
  const items = context.argsText
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (items.length < 2 || items.length > 50) {
    await context.reply(
      "Format: .acakurutan item1 | item2 | item3 (2-50 item)\nContoh: .acakurutan Andi, Budi, Cici, Doni",
    );
    return;
  }
  const shuffled = dailyUtilityService.shuffleItems(items);
  const lines = shuffled.map((item, idx) => `${String(idx + 1)}. ${item}`);
  await context.reply(["*── [ URUTAN ACAK ] ──*", "", ...lines].join("\n"));
}

async function handleTim(context: CommandContext): Promise<void> {
  const teamCount = Number.parseInt(context.args[0] ?? "", 10);
  const rest = context.args.slice(1).join(" ");
  const members = rest
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount > 10 || members.length < teamCount) {
    await context.reply(
      "Format: .tim <jumlah_tim> <nama1, nama2, ...>\nContoh: .tim 2 Andi, Budi, Cici, Doni, Eka, Fajar",
    );
    return;
  }

  const shuffled = dailyUtilityService.shuffleItems(members);
  const teams: string[][] = Array.from({ length: teamCount }, () => []);
  shuffled.forEach((member, idx) => {
    teams[idx % teamCount]?.push(member);
  });

  const blocks = teams.map(
    (team, idx) => `*Tim ${String(idx + 1)} (${String(team.length)} org):*\n${team.map((m) => `- ${m}`).join("\n")}`,
  );
  await context.reply(["*── [ PEMBAGIAN TIM ACAK ] ──*", "", ...blocks].join("\n\n"));
}

export const randomTeamCommands: CommandDefinition[] = [
  { name: "random", aliases: ["acak"], execute: handleRandom },
  { name: "pilih", execute: handlePilih },
  { name: "acakurutan", execute: handleAcakUrutan },
  { name: "tim", aliases: ["bagitim"], execute: handleTim },
];
