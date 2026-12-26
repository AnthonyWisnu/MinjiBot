import { randomInt } from "node:crypto";

import { dailyUtilityService } from "../../../services/tools/dailyUtility.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiBoldField, uiBullet, uiField, uiHeader, uiUsage } from "../../../utils/mobileUi";

async function handleRandom(context: CommandContext): Promise<void> {
  const a = context.args[0] ? Number.parseInt(context.args[0], 10) : 1;
  const b = context.args[1] ? Number.parseInt(context.args[1], 10) : 100;
  if (!Number.isInteger(a) || !Number.isInteger(b) || Math.abs(b - a) > 1_000_000_000) {
    await context.reply(uiUsage("ANGKA ACAK", ".random [min] [max]", [".random 1 100"]));
    return;
  }
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  const picked = min === max ? min : randomInt(min, max + 1);
  await context.reply(
    [
      uiHeader("ANGKA ACAK"),
      uiField("Rentang", `${String(min)} - ${String(max)}`),
      uiBoldField("Hasil", String(picked)),
    ].join("\n"),
  );
}

async function handlePilih(context: CommandContext): Promise<void> {
  const options = context.argsText
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (options.length < 2) {
    await context.reply(
      uiUsage("PILIH ACAK", ".pilih <opsi1> | <opsi2> | ...", [
        ".pilih Bakso | Mie Ayam | Sate",
      ]),
    );
    return;
  }
  const picked = options[randomInt(0, options.length)] ?? options[0] ?? "";
  await context.reply(
    [
      uiHeader("PILIHAN MINJI"),
      `Dari *${String(options.length)} opsi*, terpilih:`,
      "",
      `*${picked}*`,
    ].join("\n"),
  );
}

async function handleAcakUrutan(context: CommandContext): Promise<void> {
  const items = context.argsText
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (items.length < 2 || items.length > 50) {
    await context.reply(
      uiUsage(
        "ACAK URUTAN",
        ".acakurutan <item1>, <item2>, ...",
        [".acakurutan Andi, Budi, Cici, Doni"],
        "Minimal 2 dan maksimal 50 item.",
      ),
    );
    return;
  }
  const shuffled = dailyUtilityService.shuffleItems(items);
  const lines = shuffled.map((item, idx) => `${String(idx + 1)}. ${item}`);
  await context.reply([uiHeader("URUTAN ACAK"), ...lines].join("\n"));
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
      uiUsage("BAGI TIM ACAK", ".tim <jumlah_tim> <nama1, nama2, ...>", [
        ".tim 2 Andi, Budi, Cici, Doni, Eka, Fajar",
      ]),
    );
    return;
  }

  const shuffled = dailyUtilityService.shuffleItems(members);
  const teams: string[][] = Array.from({ length: teamCount }, () => []);
  shuffled.forEach((member, idx) => {
    teams[idx % teamCount]?.push(member);
  });

  const blocks = teams.map(
    (team, idx) =>
      `*Tim ${String(idx + 1)} (${String(team.length)} org):*\n${team.map((m) => uiBullet(m)).join("\n")}`,
  );
  await context.reply([uiHeader("PEMBAGIAN TIM ACAK"), blocks.join("\n\n")].join("\n"));
}

export const randomTeamCommands: CommandDefinition[] = [
  { name: "random", aliases: ["acak"], execute: handleRandom },
  { name: "pilih", execute: handlePilih },
  { name: "acakurutan", execute: handleAcakUrutan },
  { name: "tim", aliases: ["bagitim"], execute: handleTim },
];
