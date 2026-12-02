import { existsSync } from "node:fs";

import { env } from "../../config/env";
import { runExternalProcess } from "../../utils/processRunner";

export interface YoutubeSearchResult {
  channelTitle: string;
  durationSeconds: number;
  durationText: string;
  title: string;
  url: string;
  videoId: string;
}

const INNERTUBE_SEARCH_URL = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false";
const INNERTUBE_TIMEOUT_MS = 15_000;
const YTDLP_META_TIMEOUT_MS = 25_000;
const CHROME_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface TextRun {
  text?: string;
}

interface TextField {
  simpleText?: string;
  runs?: TextRun[];
}

interface InnertubeVideoRenderer {
  videoId?: string;
  title?: TextField;
  lengthText?: TextField;
  ownerText?: TextField;
  longBylineText?: TextField;
  shortBylineText?: TextField;
}

function readTextField(field: TextField | undefined): string {
  if (!field) return "";
  if (typeof field.simpleText === "string" && field.simpleText.trim()) {
    return field.simpleText.trim();
  }
  if (Array.isArray(field.runs)) {
    return field.runs
      .map((r) => (typeof r.text === "string" ? r.text : ""))
      .join("")
      .trim();
  }
  return "";
}

export function parseDurationTextToSeconds(durationText: string): number {
  const cleaned = durationText.trim();
  if (!cleaned || !/^\d+(?::\d{1,2}){1,2}$/.test(cleaned)) {
    return 0;
  }
  const parts = cleaned.split(":").map((part) => Number.parseInt(part, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return 0;
  }
  return parts.reduce((acc, val) => acc * 60 + val, 0);
}

export function formatSecondsToDurationText(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${String(hours)}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes)}:${String(seconds).padStart(2, "0")}`;
}

export function parseInnertubeSearchPayload(payload: unknown): YoutubeSearchResult[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as {
    contents?: {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: {
          sectionListRenderer?: {
            contents?: {
              itemSectionRenderer?: {
                contents?: { videoRenderer?: InnertubeVideoRenderer }[];
              };
            }[];
          };
        };
      };
    };
  };

  const sections =
    root.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];
  const results: YoutubeSearchResult[] = [];

  for (const section of sections) {
    const items = section.itemSectionRenderer?.contents ?? [];
    for (const item of items) {
      const v = item.videoRenderer;
      const videoId = v?.videoId?.trim();
      const title = readTextField(v?.title);
      if (!v || !videoId || !title) continue;

      const durationText = readTextField(v.lengthText);
      const durationSeconds = parseDurationTextToSeconds(durationText);
      const channelTitle =
        readTextField(v.ownerText) ||
        readTextField(v.longBylineText) ||
        readTextField(v.shortBylineText) ||
        "YouTube";

      results.push({
        videoId,
        title,
        channelTitle,
        durationSeconds,
        durationText: durationText || formatSecondsToDurationText(durationSeconds),
        url: `https://www.youtube.com/watch?v=${videoId}`,
      });
    }
  }

  return results;
}

export async function searchYouTubeViaInnertube(
  query: string,
  fetchFn: typeof fetch = fetch,
): Promise<YoutubeSearchResult[]> {
  const response = await fetchFn(INNERTUBE_SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": CHROME_USER_AGENT,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: "WEB",
          clientVersion: "2.20241126.01.00",
          hl: "en",
          gl: "US",
        },
      },
      query,
    }),
    signal: AbortSignal.timeout(INNERTUBE_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`YouTube Innertube search HTTP ${String(response.status)}`);
  }

  const payload: unknown = await response.json();
  return parseInnertubeSearchPayload(payload);
}

interface YtDlpJsonEntry {
  id?: string;
  title?: string;
  duration?: number;
  channel?: string;
  uploader?: string;
  is_live?: boolean;
  entries?: YtDlpJsonEntry[];
}

function mapYtDlpEntry(entry: YtDlpJsonEntry): YoutubeSearchResult | null {
  const videoId = typeof entry.id === "string" ? entry.id.trim() : "";
  const title = typeof entry.title === "string" ? entry.title.trim() : "";
  if (!videoId || !title) return null;

  const durationSeconds =
    entry.is_live === true
      ? 0
      : typeof entry.duration === "number" && Number.isFinite(entry.duration) && entry.duration > 0
        ? Math.floor(entry.duration)
        : 0;

  return {
    videoId,
    title,
    channelTitle: (entry.channel ?? entry.uploader ?? "YouTube").trim() || "YouTube",
    durationSeconds,
    durationText: formatSecondsToDurationText(durationSeconds),
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export async function lookupYouTubeViaYtDlp(target: string, includeCookies = false): Promise<YoutubeSearchResult[]> {
  const binary = env.DOWNLOADER_BIN;
  if (!binary) {
    throw new Error("YT_DLP_PATH belum dikonfigurasi.");
  }

  const args = [
    "--no-warnings",
    "--no-playlist",
    "--flat-playlist",
    "--dump-single-json",
    "--add-header",
    `User-Agent:${CHROME_USER_AGENT}`,
  ];

  const cookiesPath = env.YOUTUBE_COOKIES_PATH ?? env.DOWNLOADER_COOKIES_PATH;
  if (includeCookies && cookiesPath && existsSync(cookiesPath)) {
    args.push("--cookies", cookiesPath);
  }

  args.push("--", target);
  const res = await runExternalProcess(binary, args, {
    captureStdout: true,
    timeoutMs: YTDLP_META_TIMEOUT_MS,
    extraPathDirs: ["/usr/local/bin", "/usr/bin"],
  });

  const parsed = JSON.parse(res.stdout) as YtDlpJsonEntry;
  if (Array.isArray(parsed.entries)) {
    return parsed.entries
      .map(mapYtDlpEntry)
      .filter((item): item is YoutubeSearchResult => item !== null);
  }

  const single = mapYtDlpEntry(parsed);
  return single ? [single] : [];
}
