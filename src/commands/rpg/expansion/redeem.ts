import { rpgExpansionService } from "../../../services/rpg/rpgExpansion.service";
import type { CommandContext } from "../../../types/command";
import { formatCompactRupiah, formatRupiah, parseBigIntAmountOrAll } from "../../../utils/currency";
import { uiBoldField, uiBullet, uiField, uiHeader } from "../../../utils/mobileUi";
import { formatUserSafeError } from "../../../utils/userSafeError";
import { ensureActiveGroup, resolveSender, tagOf } from "./expansionContext";

export async function handleBuatKode(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const allowed = context.role === "SUPER_OWNER" || context.role === "TENANT_OWNER";
  if (!allowed) {
    await context.reply("Hanya Owner Grup atau Super Owner yang dapat membuat kode redeem.");
    return;
  }

  const rawCode = context.args[0];
  const rawLimit = context.args[1];
  const rawMoney = context.args[2];
  const extras = context.args.slice(3).map((arg) => arg.toLowerCase());
  const rawMaxClaims = extras[0] && /^\d+$/.test(extras[0]) ? extras.shift() : undefined;

  if (!rawCode || !rawLimit || !rawMoney) {
    await context.reply("Format: .buatkode <kode> <limit> <uang> [kuota] [kas|dompet] [event]");
    return;
  }
  if (extras.some((arg) => !["kas", "dompet", "event"].includes(arg))
    || (extras.includes("kas") && extras.includes("dompet"))) {
    await context.reply("Pilih sumber hadiah kas atau dompet. Tambahkan event untuk kode grup non-global.");
    return;
  }

  const rewardLimit = Number.parseInt(rawLimit, 10);
  const parsedMoney = rawMoney === "0" ? 0n : parseBigIntAmountOrAll(rawMoney);
  const maxClaims = rawMaxClaims ? Number.parseInt(rawMaxClaims, 10) : 20;

  if (!Number.isInteger(rewardLimit) || parsedMoney === null || parsedMoney === "all") {
    await context.reply("Format angka salah.\nContoh: .buatkode BAGIBAGI 5 25jt 30 (atau 0 jika tanpa limit/uang)");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const created = await rpgExpansionService.createRedeemCode(
      context.chatJid,
      sender,
      rawCode,
      rewardLimit,
      parsedMoney,
      maxClaims,
      {
        funding: extras.includes("kas") ? "treasury" : "wallet",
        nonGlobalEvent: extras.includes("event"),
        isSuperOwner: context.role === "SUPER_OWNER",
      },
    );

    await context.reply(
      [
        uiHeader("KODE REDEEM DIBUAT"),
        uiBoldField("Kode", created.code),
        uiField("Hadiah", `+${String(created.rewardLimit)} Limit | +${formatRupiah(created.rewardMoney)}`),
        uiField("Kuota", `${String(created.maxClaims)} member`),
        "",
        `Klaim dengan: .redeem ${created.code}`,
      ].join("\n"),
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal membuat kode redeem."));
  }
}

export async function handleRedeem(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  const rawCode = context.args[0];
  if (!rawCode) {
    await context.reply("Format: .redeem <kode>\nContoh: .redeem SULTAN2026");
    return;
  }

  try {
    const sender = await resolveSender(context);
    const res = await rpgExpansionService.redeemCode(context.chatJid, sender, rawCode);
    await context.reply(
      [
        uiHeader("REDEEM BERHASIL"),
        uiField("Penerima", tagOf(sender)),
        uiField("Kode", `*${res.code}* (${String(res.claimsUsed)}/${String(res.maxClaims)})`),
        uiBoldField("Hadiah", `+${String(res.rewardLimit)} Limit | +${formatRupiah(res.rewardMoney)}`),
        "",
        uiField("Dompet", formatRupiah(res.currentMoney)),
        uiField("Limit", String(res.currentLimit)),
      ].join("\n"),
      { mentions: [sender] },
    );
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal menukar kode redeem."));
  }
}

export async function handleListKode(context: CommandContext): Promise<void> {
  if (!(await ensureActiveGroup(context))) return;
  try {
    const list = await rpgExpansionService.listRedeemCodes(context.chatJid);
    if (list.length === 0) {
      await context.reply(
        "Belum ada kode redeem di grup ini. Owner bisa membuatnya lewat .buatkode <kode> <limit> <uang>.",
      );
      return;
    }

    const lines = list.map((item) => {
      const status =
        item.claimsUsed >= item.maxClaims ? "HABIS" : `Sisa ${String(item.maxClaims - item.claimsUsed)}`;
      return uiBullet(`*${item.code}* (${status}) | +${String(item.rewardLimit)} Limit, +${formatCompactRupiah(item.rewardMoney)}`);
    });

    await context.reply([uiHeader("DAFTAR KODE REDEEM"), "", ...lines].join("\n"));
  } catch (error: unknown) {
    await context.reply(formatUserSafeError(error, "Gagal mengambil daftar kode redeem."));
  }
}
