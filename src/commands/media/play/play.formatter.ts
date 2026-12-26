import { AppUserError } from "../../../errors/appUserError";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";

const GENERIC_PLAY_ERROR = "Audio gagal diproses. Silakan coba lagi nanti.";

export function getPlayErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

export function formatPlayError(error: unknown): string {
  if (error instanceof AppUserError) {
    return error.message;
  }

  const rawMessage = getPlayErrorMessage(error);
  const message = rawMessage.toLowerCase();

  if (message.includes("tidak ditemukan")) {
    return "Lagu tidak ditemukan. Coba kata kunci lain atau tambahkan nama penyanyi.";
  }

  if (message.includes("download audio") || message.includes("stream")) {
    return GENERIC_PLAY_ERROR;
  }

  if (message.includes("ffmpeg")) {
    return GENERIC_PLAY_ERROR;
  }

  return GENERIC_PLAY_ERROR;
}

export function formatYoutubeResult(video: { durationText: string; title: string }): string {
  return [
    uiHeader("PUTAR AUDIO"),
    uiBoldField("Judul", video.title),
    uiField("Durasi", video.durationText),
  ].join("\n");
}
