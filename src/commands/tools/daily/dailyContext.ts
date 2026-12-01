import type { CommandContext } from "../../../types/command";

export function resolveTextOrQuoted(context: CommandContext): string {
  const inline = context.argsText.trim();
  if (inline.length > 0) return inline;
  return (context.quoted?.text ?? "").trim();
}
