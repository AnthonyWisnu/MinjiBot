import { TenantStatus, type TenantGroup } from "@prisma/client";

import { roleGuard } from "../../guards/roleGuard";
import { identityResolverService } from "../../services/identity/identityResolver.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { InvalidAmountError } from "../../types/memberEconomy";
import { memberAdminService } from "../../services/member/memberAdmin.service";
import type { AdminResult } from "../../services/member/memberAdmin.service";
import {
  formatCompactRupiah,
  formatRupiah,
  parsePositiveBigIntMoneyInput,
} from "../../utils/currency";
import { getIdentityCandidateJids, normalizeUserJid } from "../../utils/jid";

function formatAdminResult(result: AdminResult): string {
  return [
    "Koreksi berhasil.",
    "",
    `Target      : @${normalizeUserJid(result.targetJid).split("@")[0] ?? result.targetJid}`,
    `Aset        : ${result.asset}`,
    `Sebelum     : ${result.before.toLocaleString("id-ID")}`,
    `Sesudah     : ${result.after.toLocaleString("id-ID")}`,
  ].join("\n");
}

function isSuperOwner(context: CommandContext): boolean {
  if (context.role === "SUPER_OWNER") {
    return true;
  }
  const senderJids = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  return senderJids.some((jid) => roleGuard.isSuperOwner(jid));
}

function parseTarget(context: CommandContext): string | null {
  return context.mentionedJids[0] ?? context.quoted?.participantJid ?? null;
}

async function resolveAdminTargetJid(
  context: CommandContext,
  allowSelf = false,
): Promise<string | null> {
  const raw = parseTarget(context) ?? (allowSelf ? context.senderUserJid : null);
  if (!raw) return null;
  try {
    return await identityResolverService.resolveCanonicalUserJid(
      context.socket,
      context.chatJid,
      raw,
      allowSelf ? context.senderAltJids : [],
    );
  } catch {
    return normalizeUserJid(raw);
  }
}

function parseMoneyInputArg(context: CommandContext, allowZero = false): bigint | null {
  for (const arg of context.args) {
    if (arg.startsWith("@")) continue;
    if (allowZero && arg.trim() === "0") {
      return 0n;
    }
    const parsed = parsePositiveBigIntMoneyInput(arg);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

function parseAmount(context: CommandContext): number | null {
  const raw = context.args.find((arg) => /^\d+$/.test(arg));
  if (!raw) return null;
  return parseInt(raw, 10);
}

async function requireSuperOwnerGroup(context: CommandContext): Promise<boolean> {
  if (!isSuperOwner(context)) {
    await context.reply("Perintah ini hanya bisa digunakan oleh Super Owner.");
    return false;
  }
  if (!context.isGroup || !context.tenantGroup) {
    await context.reply("Perintah ini hanya bisa digunakan di grup aktif.");
    return false;
  }
  return true;
}

async function handleAdd(
  context: CommandContext,
  commandName: string,
  fn: (groupJid: string, targetJid: string, amount: number) => Promise<AdminResult>,
): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;

  const target = parseTarget(context);
  if (!target) {
    await context.reply(`Gunakan: .${commandName} @user <jumlah>`);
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

  const target = parseTarget(context);
  if (!target) {
    await context.reply(`Gunakan: .${commandName} @user <jumlah>`);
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

  const target = parseTarget(context);
  if (!target) {
    await context.reply("Gunakan: .memberinfo @user");
    return;
  }

  const info = await memberAdminService.getMemberInfo(context.chatJid, target);
  if (!info) {
    await context.reply("Member belum memiliki profil di grup ini.");
    return;
  }

  const { profile, rank } = info;
  const winRate =
    profile.totalGamesPlayed > 0
      ? `${String(profile.totalGamesWon)} / ${String(profile.totalGamesPlayed)}`
      : "0 / 0";

  await context.reply(
    [
      `Info member: @${normalizeUserJid(target).split("@")[0] ?? target}`,
      "",
      `Poin    : ${profile.pointsBalance.toLocaleString("id-ID")}`,
      `Limit   : ${String(profile.limitBalance)}`,
      `XP      : ${profile.experience.toLocaleString("id-ID")}`,
      `Rank    : ${rank}`,
      `Streak  : ${String(profile.currentStreak)} hari`,
      `Menang  : ${winRate} game`,
    ].join("\n"),
  );
}

export interface HandleAddLimitAllDeps {
  tenantGroupRepo?: {
    findByTenantCode: (code: string) => Promise<TenantGroup | null>;
    findByGroupJid: (jid: string) => Promise<TenantGroup | null>;
  };
  tenantAdminRepo?: unknown;
  adminService?: typeof memberAdminService;
}

export async function handleAddLimitAll(
  context: CommandContext,
  deps: HandleAddLimitAllDeps = {},
): Promise<void> {
  const adminService = deps.adminService ?? memberAdminService;

  const senderJids = getIdentityCandidateJids(context.senderUserJid, context.senderAltJids);
  const isSuperOwner =
    context.role === "SUPER_OWNER" || senderJids.some((jid) => roleGuard.isSuperOwner(jid));

  if (!isSuperOwner) {
    await context.reply("Perintah ini hanya bisa digunakan oleh Super Owner.");
    return;
  }

  let tenantCode: string | null = null;
  let amountStr: string | null = null;

  if (!context.isGroup) {
    if (context.args.length < 2) {
      await context.reply(
        "Format command salah.\nGunakan: .addlimitall <kode grup> <jumlah>\nContoh: .addlimitall ABC 10",
      );
      return;
    }
    tenantCode = (context.args[0] ?? "").trim().toUpperCase();
    amountStr = (context.args[1] ?? "").trim();
  } else {
    if (context.args.length === 1) {
      amountStr = (context.args[0] ?? "").trim();
    } else if (context.args.length >= 2) {
      tenantCode = (context.args[0] ?? "").trim().toUpperCase();
      amountStr = (context.args[1] ?? "").trim();
    } else {
      await context.reply(
        "Format command salah.\nGunakan: .addlimitall <jumlah> atau .addlimitall <kode grup> <jumlah>\nContoh: .addlimitall 10",
      );
      return;
    }
  }

  if (!amountStr || !/^\d+$/.test(amountStr)) {
    await context.reply("Jumlah limit harus berupa bilangan bulat positif.");
    return;
  }

  const amount = parseInt(amountStr, 10);
  if (amount < 1 || amount > 100) {
    await context.reply("Jumlah limit harus antara 1 sampai 100.");
    return;
  }

  let targetTenant: TenantGroup | null = null;
  if (tenantCode) {
    targetTenant = deps.tenantGroupRepo
      ? await deps.tenantGroupRepo.findByTenantCode(tenantCode)
      : await adminService.resolveTargetTenant(tenantCode);
    if (!targetTenant) {
      await context.reply(`Tenant dengan kode "${tenantCode}" tidak ditemukan.`);
      return;
    }
  } else {
    targetTenant =
      context.tenantGroup ??
      (deps.tenantGroupRepo
        ? await deps.tenantGroupRepo.findByGroupJid(context.chatJid)
        : await adminService.resolveTargetTenant(context.chatJid));
    if (!targetTenant) {
      await context.reply("Grup ini belum terdaftar sebagai tenant.");
      return;
    }
  }

  if (targetTenant.status === TenantStatus.REMOVED) {
    await context.reply("Grup ini sudah dihapus dari sistem tenant.");
    return;
  }

  try {
    const result = await adminService.addLimitAll(
      targetTenant.groupJid,
      amount,
      context.senderUserJid,
    );

    if (result.affectedCount === 0) {
      await context.reply(
        `Grup ${targetTenant.name ? `"${targetTenant.name}"` : targetTenant.tenantCode} belum memiliki member aktif terdaftar.`,
      );
      return;
    }

    const groupName = targetTenant.name ?? "-";
    const lines = [
      "Limit berhasil ditambahkan ke semua member.",
      "",
      `Grup         : ${groupName}`,
      `Kode Grup    : ${targetTenant.tenantCode}`,
      `Tambahan     : +${String(amount)} limit`,
      `Total Member : ${String(result.affectedCount)} member`,
    ];

    await context.reply(lines.join("\n"));
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply("Gagal menambahkan limit ke semua member. Silakan coba lagi.");
  }
}

async function handleAddMoney(context: CommandContext): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;

  const target = await resolveAdminTargetJid(context, false);
  if (!target) {
    await context.reply("Gunakan: .addmoney @user <jumlah>\nContoh: .addmoney @user 50m");
    return;
  }

  const amount = parseMoneyInputArg(context, false);
  if (!amount || amount <= 0n) {
    await context.reply("Nominal uang tidak valid. Contoh: 50m, 1.5t, atau 1000000.");
    return;
  }

  try {
    const res = await memberAdminService.addMoney(
      context.chatJid,
      target,
      amount,
      context.senderUserJid,
    );
    await context.reply(
      [
        "Koreksi uang dompet berhasil.",
        "",
        `Target  : @${normalizeUserJid(res.targetJid).split("@")[0] ?? res.targetJid}`,
        `Aset    : ${res.asset}`,
        `Sebelum : ${formatRupiah(res.before)}`,
        `Sesudah : ${formatRupiah(res.after)}`,
      ].join("\n"),
      { mentions: [res.targetJid] },
    );
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply("Koreksi uang gagal. Silakan coba lagi.");
  }
}

async function handleSetMoney(context: CommandContext): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;

  const target = await resolveAdminTargetJid(context, false);
  if (!target) {
    await context.reply("Gunakan: .setmoney @user <jumlah>\nContoh: .setmoney @user 100m");
    return;
  }

  const amount = parseMoneyInputArg(context, true);
  if (amount === null || amount < 0n) {
    await context.reply("Nominal tidak valid. Gunakan angka >= 0, contoh: 0, 500jt, 10m.");
    return;
  }

  try {
    const res = await memberAdminService.setMoney(
      context.chatJid,
      target,
      amount,
      context.senderUserJid,
    );
    await context.reply(
      [
        "Set uang dompet berhasil.",
        "",
        `Target  : @${normalizeUserJid(res.targetJid).split("@")[0] ?? res.targetJid}`,
        `Aset    : ${res.asset}`,
        `Sebelum : ${formatRupiah(res.before)}`,
        `Sesudah : ${formatRupiah(res.after)}`,
      ].join("\n"),
      { mentions: [res.targetJid] },
    );
  } catch (error: unknown) {
    if (error instanceof InvalidAmountError) {
      await context.reply(error.message);
      return;
    }
    await context.reply("Set uang gagal. Silakan coba lagi.");
  }
}

async function handleMaxAkun(context: CommandContext): Promise<void> {
  if (!(await requireSuperOwnerGroup(context))) return;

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
    await context.reply(
      [
        "*── [ AKUN MAXIMAL BERHASIL ] ──*",
        `Target    : @${normalizeUserJid(res.targetJid).split("@")[0] ?? res.targetJid}`,
        `Level     : Lv. *${String(res.level)}* (${res.experience.toLocaleString("id-ID")} XP · Immortal [MAX])`,
        `Dompet    : ${formatCompactRupiah(res.moneyBalance)}`,
        `Bank      : ${formatCompactRupiah(res.bankBalance)}`,
        `Deposito  : ${formatCompactRupiah(res.depositoPrincipal)} (2%/hr)`,
        `Investasi : Portofolio Saham (80%) & Kripto (20%) dimaksimalkan`,
        `Properti  : ${String(res.propertiesCount)} unit (Semua Tier Max)`,
        `Poin/Limit: ${res.pointsBalance.toLocaleString("id-ID")} Poin | ${res.limitBalance.toLocaleString("id-ID")} Limit`,
        `RPG       : ★10 Prestige, 5 Skill 50/50, 6 Pet ★5 Lv.50, 4 Alat Lv.30 Mythic, Slot Waifu 4/4`,
      ].join("\n"),
      { mentions: [res.targetJid] },
    );
  } catch {
    await context.reply("Gagal memaksimalkan akun. Silakan coba lagi.");
  }
}

export const memberAdminCommands: CommandDefinition[] = [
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
    name: "addmoney",
    execute: handleAddMoney,
  },
  {
    name: "setmoney",
    execute: handleSetMoney,
  },
  {
    name: "maxakun",
    aliases: ["maxaccount"],
    execute: handleMaxAkun,
  },
  {
    name: "memberinfo",
    execute: handleMemberInfo,
  },
  {
    name: "addlimitall",
    aliases: ["givelimitall", "tambahlimitall"],
    execute: handleAddLimitAll,
  },
];
