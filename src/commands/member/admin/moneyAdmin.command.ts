import {
  memberAdminService,
  type MoneyAdminResult,
} from "../../../services/member/memberAdmin.service";
import type { CommandContext, CommandDefinition } from "../../../types/command";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { uiUsage } from "../../../utils/mobileUi";
import { formatMaxAkunReply, formatMoneyMutationReply } from "./admin.formatter";
import { parseMoneyInputArg, requireSuperOwnerGroup, resolveAdminTargetJid } from "./adminContext";

interface MoneyMutationOptions {
  usage: string;
  allowZero: boolean;
  invalidMsg: string;
  title: string;
  fallbackError: string;
  mutate: (
    groupJid: string,
    targetJid: string,
    amount: bigint,
    actorJid: string,
  ) => Promise<MoneyAdminResult>;
}

async function executeMoneyMutation(
  context: CommandContext,
  options: MoneyMutationOptions,
): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;
  if (!context.tenantGroup?.excludedFromGlobal) {
    await context.reply(
      "Perintah koreksi uang dikunci untuk grup non-global (.setglobalgroup off) agar tidak mencemari peringkat Top Global.",
    );
    return;
  }

  const target = await resolveAdminTargetJid(context, false);
  if (!target) {
    await context.reply(options.usage);
    return;
  }

  const amount = parseMoneyInputArg(context, options.allowZero);
  if (amount === null || amount < 0n || (!options.allowZero && amount <= 0n)) {
    await context.reply(options.invalidMsg);
    return;
  }

  try {
    const res = await options.mutate(context.chatJid, target, amount, context.senderUserJid);
    await context.reply(formatMoneyMutationReply(options.title, res), {
      mentions: [res.targetJid],
    });
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply(options.fallbackError);
  }
}

async function handleAddMoney(context: CommandContext): Promise<void> {
  await executeMoneyMutation(context, {
    usage: uiUsage("TAMBAH UANG", ".addmoney @anggota <jumlah>", [".addmoney @anggota 50jt"]),
    allowZero: false,
    invalidMsg: "Nominal uang tidak valid. Contoh: 50rb, 10jt, 1m (1 Miliar), atau 1000000.",
    title: "Koreksi uang dompet berhasil.",
    fallbackError: "Koreksi uang gagal. Silakan coba lagi.",
    mutate: (g, t, a, actor) => memberAdminService.addMoney(g, t, a, actor),
  });
}

async function handleSetMoney(context: CommandContext): Promise<void> {
  await executeMoneyMutation(context, {
    usage: uiUsage("ATUR UANG", ".setmoney @anggota <jumlah>", [".setmoney @anggota 100m"]),
    allowZero: true,
    invalidMsg: "Nominal tidak valid. Gunakan angka >= 0, contoh: 0, 500jt, 10m.",
    title: "Set uang dompet berhasil.",
    fallbackError: "Set uang gagal. Silakan coba lagi.",
    mutate: (g, t, a, actor) => memberAdminService.setMoney(g, t, a, actor),
  });
}

async function handleMaxAkun(context: CommandContext): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;
  if (!context.tenantGroup?.excludedFromGlobal) {
    await context.reply(
      "Perintah .maxakun dikunci untuk grup non-global (.setglobalgroup off) agar tidak mencemari peringkat Top Global.",
    );
    return;
  }

  const target = await resolveAdminTargetJid(context, true);
  if (!target) {
    await context.reply("Target akun tidak ditemukan.");
    return;
  }

  try {
    const res = await memberAdminService.maxOutMemberAccount(
      context.chatJid,
      target,
      context.senderUserJid,
    );
    await context.reply(formatMaxAkunReply(res), { mentions: [res.targetJid] });
  } catch {
    await context.reply("Gagal memaksimalkan akun. Silakan coba lagi.");
  }
}

export const moneyAdminCommands: CommandDefinition[] = [
  { name: "addmoney", execute: handleAddMoney },
  { name: "setmoney", execute: handleSetMoney },
  { name: "maxakun", aliases: ["maxaccount"], execute: handleMaxAkun },
];
