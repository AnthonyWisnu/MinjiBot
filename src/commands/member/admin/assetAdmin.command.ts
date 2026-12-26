import { memberAdminService, type AdminResult } from "../../../services/member/memberAdmin.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { uiUsage } from "../../../utils/mobileUi";
import { formatAdminResult, formatMemberInfoReply } from "./admin.formatter";
import { parseAmount, requireSuperOwnerGroup, resolveAdminTargetJid } from "./adminContext";

const NON_GLOBAL_LOCKED_COMMANDS = new Set(["addpoint", "setpoint", "addxp", "setxp"]);

async function handleAdd(
  context: CommandContext,
  commandName: string,
  fn: (groupJid: string, targetJid: string, amount: number) => Promise<AdminResult>,
): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;
  if (NON_GLOBAL_LOCKED_COMMANDS.has(commandName) && !context.tenantGroup?.excludedFromGlobal) {
    await context.reply(
      `Perintah .${commandName} dikunci untuk grup non-global (.setglobalgroup off) agar tidak mencemari peringkat Top Global.`,
    );
    return;
  }

  const target = await resolveAdminTargetJid(context, false);
  if (!target) {
    await context.reply(
      uiUsage(commandName.toUpperCase(), `.${commandName} @anggota <jumlah>`, [
        `.${commandName} @anggota 10`,
      ]),
    );
    return;
  }

  const amount = parseAmount(context);
  if (!amount || amount <= 0) {
    await context.reply("Jumlah harus bilangan bulat positif.");
    return;
  }

  try {
    const result = await fn(context.chatJid, target, amount);
    await context.reply(formatAdminResult(result));
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply("Koreksi gagal. Silakan coba lagi.");
  }
}

async function handleSet(
  context: CommandContext,
  commandName: string,
  fn: (groupJid: string, targetJid: string, amount: number) => Promise<AdminResult>,
): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;
  if (NON_GLOBAL_LOCKED_COMMANDS.has(commandName) && !context.tenantGroup?.excludedFromGlobal) {
    await context.reply(
      `Perintah .${commandName} dikunci untuk grup non-global (.setglobalgroup off) agar tidak mencemari peringkat Top Global.`,
    );
    return;
  }

  const target = await resolveAdminTargetJid(context, false);
  if (!target) {
    await context.reply(
      uiUsage(commandName.toUpperCase(), `.${commandName} @anggota <jumlah>`, [
        `.${commandName} @anggota 10`,
      ]),
    );
    return;
  }

  // set accepts 0, so check for digit pattern including "0"
  const rawArg = context.args.find((arg) => /^\d+$/.test(arg));
  if (rawArg === undefined) {
    await context.reply("Jumlah tidak valid. Gunakan angka 0 atau lebih.");
    return;
  }

  const amount = parseInt(rawArg, 10);

  try {
    const result = await fn(context.chatJid, target, amount);
    await context.reply(formatAdminResult(result));
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply("Koreksi gagal. Silakan coba lagi.");
  }
}

async function handleMemberInfo(context: CommandContext): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;

  const target = await resolveAdminTargetJid(context, false);
  if (!target) {
    await context.reply(uiUsage("INFO ANGGOTA", ".memberinfo @anggota", [".memberinfo @anggota"]));
    return;
  }

  const info = await memberAdminService.getMemberInfo(context.chatJid, target);
  if (!info) {
    await context.reply("Member belum memiliki profil di grup ini.");
    return;
  }

  await context.reply(formatMemberInfoReply(target, info));
}

export const assetAdminCommands: CommandDefinition[] = [
  {
    name: "addpoint",
    execute: (ctx) =>
      handleAdd(ctx, "addpoint", (g, t, a) => memberAdminService.addPoints(g, t, a)),
  },
  {
    name: "setpoint",
    execute: (ctx) =>
      handleSet(ctx, "setpoint", (g, t, a) => memberAdminService.setPoints(g, t, a)),
  },
  {
    name: "addlimit",
    execute: (ctx) => handleAdd(ctx, "addlimit", (g, t, a) => memberAdminService.addLimit(g, t, a)),
  },
  {
    name: "setlimit",
    execute: (ctx) => handleSet(ctx, "setlimit", (g, t, a) => memberAdminService.setLimit(g, t, a)),
  },
  {
    name: "addxp",
    execute: (ctx) => handleAdd(ctx, "addxp", (g, t, a) => memberAdminService.addXp(g, t, a)),
  },
  {
    name: "setxp",
    execute: (ctx) => handleSet(ctx, "setxp", (g, t, a) => memberAdminService.setXp(g, t, a)),
  },
  {
    name: "memberinfo",
    execute: handleMemberInfo,
  },
];
