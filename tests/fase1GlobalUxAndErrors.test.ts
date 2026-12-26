import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CommandRouter } from "../src/commands";
import { buildParsedContext } from "../src/bot/parser/messageContent.helper";
import { classifyCommandUx } from "../src/services/group/baileysNative.service";
import {
  InsufficientBankError,
  InsufficientMoneyError,
} from "../src/types/memberEconomy";
import type { CommandContext } from "../src/types/command";
import {
  isFailureReplyText,
  uiBalanceBlock,
  uiCooldown,
  uiEmpty,
  uiError,
  uiLimitSafeNotice,
  uiMoneyShortfall,
  uiUsage,
} from "../src/utils/mobileUi";
import { AppUserError, formatUserSafeError } from "../src/utils/userSafeError";

describe("Fase 1: Global 4-Status Response UX, Classifier & Safe Errors", () => {
  it("CommandRouter returns accurate ok / rejected / error outcomes", async () => {
    const replies: string[] = [];
    const socket = {
      sendMessage: async (_jid: string, payload: { text?: string }) => {
        if (payload.text) replies.push(payload.text);
      },
    } as never;
    const msg = {
      key: { remoteJid: "1203630001@g.us", participant: "628111@s.whatsapp.net", fromMe: false },
      message: { conversation: ".test" },
    } as never;

    const router = new CommandRouter([
      {
        name: "okcmd",
        execute: async (ctx) => {
          await ctx.reply("Berhasil diproses.");
        },
      },
      {
        name: "rejectcmd",
        execute: async (ctx) => {
          await ctx.replyUsage?.("TEST", ".test <arg>", [".test halo"]);
        },
      },
      {
        name: "legacyreject",
        execute: async (ctx) => {
          await ctx.reply("Format salah.\nGunakan: .legacy <arg>");
        },
      },
      {
        name: "errcmd",
        execute: async () => {
          throw new Error("PrismaClientKnownRequestError P2025");
        },
      },
    ]);

    const okCtx = buildParsedContext({
      socket,
      message: msg,
      commandName: "okcmd",
      args: [],
      argsText: "",
      text: ".okcmd",
    }) as CommandContext;
    assert.equal(await router.handle(okCtx), "ok");

    const rejCtx = buildParsedContext({
      socket,
      message: msg,
      commandName: "rejectcmd",
      args: [],
      argsText: "",
      text: ".rejectcmd",
    }) as CommandContext;
    assert.equal(await router.handle(rejCtx), "rejected");

    const legacyRejCtx = buildParsedContext({
      socket,
      message: msg,
      commandName: "legacyreject",
      args: [],
      argsText: "",
      text: ".legacyreject",
    }) as CommandContext;
    assert.equal(await router.handle(legacyRejCtx), "rejected");

    const errCtx = buildParsedContext({
      socket,
      message: msg,
      commandName: "errcmd",
      args: [],
      argsText: "",
      text: ".errcmd",
    }) as CommandContext;
    assert.equal(await router.handle(errCtx), "error");
    assert.ok(replies.length === 4);
  });

  it("classifyCommandUx removes dead orphans and covers aliases, media, API, and heavy RPG", () => {
    assert.deepEqual(classifyCommandUx("song"), { autoReact: false, presence: null });
    assert.deepEqual(classifyCommandUx("remini"), { autoReact: false, presence: null });
    assert.deepEqual(classifyCommandUx("lyrics"), { autoReact: false, presence: null });

    assert.deepEqual(classifyCommandUx("simsimi"), { autoReact: true, presence: "composing" });
    assert.deepEqual(classifyCommandUx("fast"), { autoReact: true, presence: "recording" });
    assert.deepEqual(classifyCommandUx("toaudio"), { autoReact: true, presence: "recording" });
    assert.deepEqual(classifyCommandUx("ptv"), { autoReact: true, presence: "composing" });
    assert.deepEqual(classifyCommandUx("tweet"), { autoReact: true, presence: "composing" });
    assert.deepEqual(classifyCommandUx("profile"), { autoReact: true, presence: "composing" });
    assert.deepEqual(classifyCommandUx("crypto"), { autoReact: true, presence: "composing" });
    assert.deepEqual(classifyCommandUx("bmkg"), { autoReact: true, presence: "composing" });
    assert.deepEqual(classifyCommandUx("menu"), { autoReact: false, presence: null });
  });

  it("formatUserSafeError enforces strict default-deny while allowing AppUserError and domain errors", () => {
    const fallback = "Terjadi kendala internal.";

    assert.equal(
      formatUserSafeError(new AppUserError("Video YouTube tidak ditemukan."), fallback),
      "Video YouTube tidak ditemukan.",
    );
    assert.equal(
      formatUserSafeError(new AppUserError("Link TikTok tidak valid."), fallback),
      "Link TikTok tidak valid.",
    );
    assert.equal(
      formatUserSafeError(new InsufficientMoneyError("Saldo dompet kurang Rp 50.000."), fallback),
      "Saldo dompet kurang Rp 50.000.",
    );
    assert.equal(
      formatUserSafeError(new InsufficientBankError("Saldo Bank kurang Rp 100.000."), fallback),
      "Saldo Bank kurang Rp 100.000.",
    );
    // Strict default-deny: plain Error, TypeError, Baileys, and internal messages NEVER leak
    assert.equal(
      formatUserSafeError(new Error("YT_DLP_PATH belum dikonfigurasi."), fallback),
      fallback,
    );
    assert.equal(
      formatUserSafeError(new Error("Socket Baileys belum mendukung upload/relay media Sound Sticker."), fallback),
      fallback,
    );
    assert.equal(
      formatUserSafeError(new Error("Penyimpanan pelunasan pinjol tidak tersedia"), fallback),
      fallback,
    );
    assert.equal(
      formatUserSafeError(new TypeError("Cannot read properties of undefined (reading 'participants')"), fallback),
      fallback,
    );
    assert.equal(
      formatUserSafeError(new SyntaxError("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON"), fallback),
      fallback,
    );
    assert.equal(
      formatUserSafeError(new Error("ECONNREFUSED 127.0.0.1:5432"), fallback),
      fallback,
    );
    // Secondary leak shield even on AppUserError
    assert.equal(
      formatUserSafeError(new AppUserError("Error di 628111@s.whatsapp.net via OpenRouter"), fallback),
      fallback,
    );
  });

  it("mobileUi 4-state builders produce clean mobile-first output", () => {
    const err = uiError("Saldo tidak cukup.", "Tarik dana dari bank lewat *.tarik all*.");
    assert.match(err, /^\*\[ GAGAL \]\*/);
    assert.equal(isFailureReplyText(err), true);

    const usage = uiUsage("TRANSFER", ".tf @user <jumlah>", [".tf @user 50rb"]);
    assert.match(usage, /^\*\[ CARA PAKAI TRANSFER \]\*/);
    assert.equal(isFailureReplyText(usage), true);

    const empty = uiEmpty("LELANG", "Belum ada lelang aktif.", [".lelang buka"]);
    assert.match(empty, /^\*\[ LELANG \]\*/);
    assert.match(empty, /Perintah: \.lelang buka/);

    const shortfall = uiMoneyShortfall("Saldo dompet", 500_000n, 150_000n);
    assert.match(shortfall, /^\*\[ SALDO BELUM CUKUP \]\*/);
    assert.match(shortfall, /Kebutuhan: \*Rp 500\.000\*/);
    assert.match(shortfall, /Kurang: \*Rp 350\.000\*/);
    assert.equal(isFailureReplyText(shortfall), true);

    const cd = uiCooldown("Kerja", "4 menit 20 detik");
    assert.match(cd, /^\*\[ TUNGGU SEBENTAR \]\*/);
    assert.equal(isFailureReplyText(cd), true);

    const safeLimit = uiLimitSafeNotice("Media gagal diunduh.");
    assert.match(safeLimit, /Limit kamu tidak terpotong\./);

    const bal = uiBalanceBlock([
      { label: "Dompet", value: "Rp 100.000" },
      { label: "Poin", value: "50 Poin" },
    ]);
    assert.match(bal, /\*Saldo Saat Ini:\*/);
    assert.match(bal, /• Dompet: \*Rp 100\.000\*/);
  });
});
