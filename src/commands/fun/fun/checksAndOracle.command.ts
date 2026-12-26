import { kerangAjaibService, type FunCheckType } from "../../../services/fun/kerangAjaib.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { uiUsage } from "../../../utils/mobileUi";
import { ensureActiveGroup, resolveOptionalTarget } from "./funContext";

async function handleCheck(context: CommandContext, type: FunCheckType): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const target = await resolveOptionalTarget(context);
  const res = kerangAjaibService.runPercentageCheck(type, target.jid, target.label);
  await context.reply(res.text, { mentions: target.mentions });
}

async function handleKhodam(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) {
    return;
  }

  const target = await resolveOptionalTarget(context);
  const res = kerangAjaibService.checkKhodam(target.jid, target.label);
  await context.reply(res.text, { mentions: target.mentions });
}

async function handleApakah(context: CommandContext): Promise<void> {
  const question = context.argsText.trim();
  if (!question) {
    await context.reply(
      uiUsage("APAKAH", ".apakah <pertanyaan>", [".apakah aku bakal jadi sultan?"]),
    );
    return;
  }
  await context.reply(kerangAjaibService.answerApakah(question));
}

async function handleKapan(context: CommandContext): Promise<void> {
  const question = context.argsText.trim();
  if (!question) {
    await context.reply(
      uiUsage("KAPANKAH", ".kapankah <pertanyaan>", [".kapankah aku ketemu jodoh?"]),
    );
    return;
  }
  await context.reply(kerangAjaibService.answerKapan(question));
}

async function handleRate(context: CommandContext): Promise<void> {
  const subject = context.argsText.trim();
  if (!subject) {
    await context.reply(uiUsage("RATE", ".rate <sesuatu>", [".rate kegantenganku hari ini"]));
    return;
  }
  const res = kerangAjaibService.rateThing(subject);
  await context.reply(res.text);
}

export const checksAndOracleCommands: CommandDefinition[] = [
  { name: "apakah", execute: handleApakah },
  { name: "kapan", aliases: ["kapankah"], execute: handleKapan },
  { name: "rate", execute: handleRate },
  { name: "cekkhodam", aliases: ["khodam"], execute: handleKhodam },
  { name: "cekganteng", execute: (ctx) => handleCheck(ctx, "ganteng") },
  { name: "cekcantik", execute: (ctx) => handleCheck(ctx, "cantik") },
  { name: "cekbucin", execute: (ctx) => handleCheck(ctx, "bucin") },
  { name: "cekwibu", execute: (ctx) => handleCheck(ctx, "wibu") },
  { name: "cekpintar", execute: (ctx) => handleCheck(ctx, "pintar") },
  { name: "cekgabut", execute: (ctx) => handleCheck(ctx, "gabut") },
  { name: "cekjones", execute: (ctx) => handleCheck(ctx, "jones") },
  { name: "ceksadboy", execute: (ctx) => handleCheck(ctx, "sadboy") },
  { name: "cekstress", aliases: ["cekstres"], execute: (ctx) => handleCheck(ctx, "stress") },
  { name: "cekhoki", execute: (ctx) => handleCheck(ctx, "hoki") },
  { name: "ceksultan", execute: (ctx) => handleCheck(ctx, "sultan") },
];
