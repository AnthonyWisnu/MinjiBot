import type {
  CockfightResult,
  ColorWheelResult,
  RaceResult,
} from "../../../services/rpg/arenaGiveawayShop.service";
import { absBigInt, formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";

export function formatRaceBoards(
  res: RaceResult,
  kind: "kuda" | "siput",
): { frames: string[]; finalBoard: string } {
  const icon = kind === "kuda" ? "K" : "S";
  const trackLines = res.lanes.map((l) => {
    const bar = "=".repeat(l.progress) + icon + "-".repeat(Math.max(0, 10 - l.progress));
    const mark =
      l.lane === res.winnerLane ? " [JUARA]" : l.lane === res.pickedLane ? " [PILIHANMU]" : "";
    return `${String(l.lane)}. [${bar}] ${l.name}${mark}`;
  });

  const title = kind === "kuda" ? "BALAP KUDA SULTAN" : "BALAP SIPUT TURBO";
  const verdict = res.won
    ? `MENANG! Profit *+${formatRupiah(res.netDelta)}* (+${String(res.xpGained)} XP)`
    : `KALAH! Taruhan hangus *-${formatRupiah(absBigInt(res.netDelta))}* (+${String(res.xpGained)} XP)`;

  const midTrackLines = res.lanes.map((l) => {
    const half = Math.max(1, Math.min(8, Math.floor(l.progress / 2)));
    const bar = "=".repeat(half) + icon + "-".repeat(Math.max(0, 10 - half));
    const mark = l.lane === res.pickedLane ? " [PILIHANMU]" : "";
    return `${String(l.lane)}. [${bar}] ${l.name}${mark}`;
  });

  const finalBoard = [
    uiHeader(title),
    ...trackLines,
    "",
    uiField("Juara", `Lintasan #${String(res.winnerLane)}`),
    uiField("Hasil", verdict),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");

  const frames = [
    `${uiHeader(`${title} - START`)}\n${res.lanes.map((l) => `${String(l.lane)}. [${icon}----------] ${l.name}`).join("\n")}\n\n_Lintasan dimulai..._`,
    `${uiHeader(`${title} - TENGAH LOMBA`)}\n${midTrackLines.join("\n")}\n\n_Saling salip menuju garis finish..._`,
  ];

  return { frames, finalBoard };
}

export function formatCockfightMessage(res: CockfightResult): string {
  const verdict = res.won
    ? `MENANG! Profit *+${formatRupiah(res.netDelta)}* (+${String(res.xpGained)} XP)`
    : `KALAH! Taruhan hangus *-${formatRupiah(absBigInt(res.netDelta))}* (+${String(res.xpGained)} XP)`;

  return [
    uiHeader("ARENA ADU AYAM"),
    uiBoldField("Jagoanmu", `Jago ${res.pickedSide.toUpperCase()}`),
    uiBoldField("Pemenang", `Jago ${res.winnerSide.toUpperCase()}`),
    res.story,
    "",
    uiField("Hasil", verdict),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}

export function formatColorWheelCaption(res: ColorWheelResult): string {
  const verdict = res.won
    ? `TEPAT! Profit *+${formatRupiah(res.netDelta)}* (+${String(res.xpGained)} XP)`
    : `MELESET! Taruhan hangus *-${formatRupiah(absBigInt(res.netDelta))}* (+${String(res.xpGained)} XP)`;

  return [
    uiHeader("RODA TEBAK WARNA"),
    uiBoldField("Pilihanmu", res.pickedColor.toUpperCase()),
    uiBoldField("Hasil", res.landedColor.toUpperCase()),
    uiField("Status", verdict),
    uiField("Dompet", formatRupiah(res.currentMoney)),
  ].join("\n");
}
