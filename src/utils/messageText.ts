import { extractMessageContent } from "@whiskeysockets/baileys";
import type { WAMessageContent } from "@whiskeysockets/baileys";

export function extractTextFromMessageContent(
  content: WAMessageContent | null | undefined,
): string {
  const normalizedContent = extractMessageContent(content) ?? undefined;

  return (
    normalizedContent?.conversation ??
    normalizedContent?.extendedTextMessage?.text ??
    normalizedContent?.imageMessage?.caption ??
    normalizedContent?.videoMessage?.caption ??
    normalizedContent?.documentMessage?.caption ??
    normalizedContent?.buttonsResponseMessage?.selectedButtonId ??
    normalizedContent?.templateButtonReplyMessage?.selectedId ??
    normalizedContent?.listResponseMessage?.singleSelectReply?.selectedRowId ??
    normalizedContent?.interactiveResponseMessage?.nativeFlowResponseMessage?.name ??
    ""
  );
}

export function extractInspectableTextForAntiLink(
  content: WAMessageContent | null | undefined,
): string {
  const normalized = extractMessageContent(content) ?? undefined;
  if (!normalized) return "";

  const parts: string[] = [extractTextFromMessageContent(content)];
  const ext = normalized.extendedTextMessage;
  if (ext) {
    if (ext.matchedText) parts.push(ext.matchedText);
    const extWithCanonical = ext as { canonicalUrl?: string | null };
    if (extWithCanonical.canonicalUrl) parts.push(extWithCanonical.canonicalUrl);
    if (ext.title) parts.push(ext.title);
    if (ext.description) parts.push(ext.description);
  }

  const poll = normalized.pollCreationMessage ?? normalized.pollCreationMessageV3;
  if (poll) {
    if (poll.name) parts.push(poll.name);
    for (const opt of poll.options ?? []) {
      if (opt.optionName) parts.push(opt.optionName);
    }
  }

  if (normalized.contactMessage?.vcard) parts.push(normalized.contactMessage.vcard);
  for (const c of normalized.contactsArrayMessage?.contacts ?? []) {
    if (c.vcard) parts.push(c.vcard);
  }

  const evt = (normalized as { eventMessage?: { name?: string | null; description?: string | null; joinLink?: string | null } }).eventMessage;
  if (evt) {
    if (evt.name) parts.push(evt.name);
    if (evt.description) parts.push(evt.description);
    if (evt.joinLink) parts.push(evt.joinLink);
  }

  const loc = normalized.locationMessage;
  if (loc) {
    if (loc.url) parts.push(loc.url);
    if (loc.name) parts.push(loc.name);
    if (loc.address) parts.push(loc.address);
  }

  return parts.filter(Boolean).join(" ");
}
