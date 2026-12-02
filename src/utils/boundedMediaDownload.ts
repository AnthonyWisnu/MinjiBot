import { downloadMediaMessage, type WAMessage } from "@whiskeysockets/baileys";

import { AppUserError } from "../errors/appUserError";

const BYTES_PER_MB = 1024 * 1024;

type DownloadMediaExtra = Parameters<typeof downloadMediaMessage>[3];

export interface BoundedMediaDownloadOptions {
  logger?: NonNullable<DownloadMediaExtra>["logger"];
  reuploadRequest?: NonNullable<DownloadMediaExtra>["reuploadRequest"];
  errorMessage?: string;
  _downloadFn?: typeof downloadMediaMessage;
}

export async function downloadBoundedMediaBuffer(
  message: WAMessage,
  maxBytes: number,
  options?: BoundedMediaDownloadOptions,
): Promise<Buffer> {
  const mbLabel = String(Math.max(1, Math.round(maxBytes / BYTES_PER_MB)));
  const errMsg = options?.errorMessage ?? `Ukuran media maksimal ${mbLabel} MB.`;
  const extraCtx =
    options?.logger || options?.reuploadRequest
      ? ({
          ...(options.logger ? { logger: options.logger } : {}),
          ...(options.reuploadRequest ? { reuploadRequest: options.reuploadRequest } : {}),
        } as DownloadMediaExtra)
      : undefined;

  const downloadFn = options?._downloadFn ?? downloadMediaMessage;
  const streamOrBuf = (await downloadFn(
    message,
    "stream" as never,
    {},
    extraCtx,
  )) as unknown;

  if (Buffer.isBuffer(streamOrBuf) || streamOrBuf instanceof Uint8Array) {
    const buf = Buffer.isBuffer(streamOrBuf) ? streamOrBuf : Buffer.from(streamOrBuf);
    if (buf.byteLength > maxBytes) {
      throw new AppUserError(errMsg);
    }
    return buf;
  }

  const stream = streamOrBuf as NodeJS.ReadableStream & { destroy?: (error?: Error) => void };
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    for await (const rawChunk of stream as AsyncIterable<Uint8Array | string>) {
      const chunk =
        typeof rawChunk === "string"
          ? Buffer.from(rawChunk)
          : Buffer.isBuffer(rawChunk)
            ? rawChunk
            : Buffer.from(rawChunk);
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        chunks.length = 0;
        stream.destroy?.();
        throw new AppUserError(errMsg);
      }
      chunks.push(chunk);
    }
  } catch (error: unknown) {
    chunks.length = 0;
    stream.destroy?.();
    throw error;
  }

  return Buffer.concat(chunks, totalBytes);
}
