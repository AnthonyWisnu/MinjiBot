import type { TenantFeatureSetting, TenantGroup, TenantGroupSetting } from "@prisma/client";

import { welcomeService } from "../../services/welcome/welcome.service";
import type { CommandContext, CommandDefinition } from "../../types/command";
import { formatNullableText } from "../../utils/format";
import { uiBoldField, uiField, uiHeader, uiUsage } from "../../utils/mobileUi";

export const welcomeCommands: CommandDefinition[] = [
  {
    name: "welcome",
    execute: handleWelcome,
  },
  {
    name: "setwelcome",
    execute: handleSetWelcome,
  },
  {
    name: "goodbye",
    execute: handleGoodbye,
  },
  {
    name: "leave",
    execute: handleGoodbye,
  },
  {
    name: "setgoodbye",
    execute: handleSetGoodbye,
  },
  {
    name: "setleave",
    execute: handleSetGoodbye,
  },
];

async function handleWelcome(context: CommandContext): Promise<void> {
  const [statusText] = context.args;
  if (!statusText) {
    await context.reply(uiUsage("WELCOME", ".welcome <on|off>", [".welcome on", ".welcome off"]));
    return;
  }

  const enabled = welcomeService.parseWelcomeToggle(statusText);
  const result = await welcomeService.setWelcomeEnabled(context, enabled);

  await context.reply(formatWelcomeConfig(result));
}

async function handleSetWelcome(context: CommandContext): Promise<void> {
  const welcomeMessage = context.argsText.trim();
  if (welcomeMessage.length === 0) {
    await context.reply(
      uiUsage("PESAN WELCOME", ".setwelcome <pesan>", [
        ".setwelcome Selamat datang di grup, jangan lupa baca aturan ya!",
      ]),
    );
    return;
  }

  const result = await welcomeService.setWelcomeMessage(context, welcomeMessage);

  await context.reply(formatWelcomeConfig(result));
}

async function handleGoodbye(context: CommandContext): Promise<void> {
  const [statusText] = context.args;
  if (!statusText) {
    await context.reply(uiUsage("GOODBYE", ".goodbye <on|off>", [".goodbye on", ".goodbye off"]));
    return;
  }

  const enabled = welcomeService.parseGoodbyeToggle(statusText);
  const result = await welcomeService.setGoodbyeEnabled(context, enabled);

  await context.reply(formatGoodbyeConfig(result));
}

async function handleSetGoodbye(context: CommandContext): Promise<void> {
  const goodbyeMessage = context.argsText.trim();
  if (goodbyeMessage.length === 0) {
    await context.reply(
      uiUsage("PESAN GOODBYE", ".setgoodbye <pesan>", [
        ".setgoodbye Sampai jumpa lagi di kesempatan berikutnya.",
      ]),
    );
    return;
  }

  const result = await welcomeService.setGoodbyeMessage(context, goodbyeMessage);

  await context.reply(formatGoodbyeConfig(result));
}

function formatWelcomeConfig(result: {
  tenantGroup: TenantGroup;
  featureSetting: TenantFeatureSetting;
  groupSetting: TenantGroupSetting;
}): string {
  return [
    uiHeader("WELCOME DIPERBARUI"),
    uiField("Grup", formatNullableText(result.tenantGroup.name)),
    uiField("Kode Grup", result.tenantGroup.tenantCode),
    uiBoldField("Welcome", result.featureSetting.welcomeEnabled ? "Aktif" : "Nonaktif"),
    uiField("Pesan", formatNullableText(result.groupSetting.welcomeMessage)),
  ].join("\n");
}

function formatGoodbyeConfig(result: {
  tenantGroup: TenantGroup;
  featureSetting: TenantFeatureSetting;
  groupSetting: TenantGroupSetting;
}): string {
  return [
    uiHeader("GOODBYE DIPERBARUI"),
    uiField("Grup", formatNullableText(result.tenantGroup.name)),
    uiField("Kode Grup", result.tenantGroup.tenantCode),
    uiBoldField("Goodbye", result.featureSetting.goodbyeEnabled ? "Aktif" : "Nonaktif"),
    uiField("Pesan", formatNullableText(result.groupSetting.goodbyeMessage)),
  ].join("\n");
}
