import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import { env } from "../config/env";
import type { CommandContext } from "../types/command";
import { extractTextFromMessageContent } from "../utils/messageText";
import { buildParsedContext, unwrapMessageContent } from "./parser/messageContent.helper";

function parsePrefixedCommandContext(
  socket: WASocket,
  message: WAMessage,
  rawText: string,
): CommandContext | null {
  const text = rawText.trim();
  if (!text.startsWith(env.COMMAND_PREFIX)) return null;

  const commandText = text.slice(env.COMMAND_PREFIX.length).trim();
  if (commandText.length === 0) return null;

  const [commandName, ...args] = commandText.split(/\s+/);
  if (!commandName) return null;

  return buildParsedContext({
    socket,
    message,
    commandName: commandName.toLowerCase(),
    args,
    argsText: commandText.slice(commandName.length).trim(),
    text,
  });
}

export function parseCommandMessage(socket: WASocket, message: WAMessage): CommandContext | null {
  const content = unwrapMessageContent(message.message);
  if (!content) return null;
  return parsePrefixedCommandContext(socket, message, extractTextFromMessageContent(content));
}

export function parseSyntheticCommandMessage(
  socket: WASocket,
  message: WAMessage,
  syntheticText: string,
): CommandContext | null {
  return parsePrefixedCommandContext(socket, message, syntheticText);
}

export function parseRawMessageContext(
  socket: WASocket,
  message: WAMessage,
): CommandContext | null {
  const content = unwrapMessageContent(message.message);
  if (!content) return null;
  const text = extractTextFromMessageContent(content).trim();
  return buildParsedContext({
    socket,
    message,
    commandName: "",
    args: text.length > 0 ? text.split(/\s+/) : [],
    argsText: text,
    text,
  });
}
