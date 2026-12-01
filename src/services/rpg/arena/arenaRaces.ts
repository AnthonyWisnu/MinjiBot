import { AppUserError } from "../../../errors/appUserError";
import { HORSE_NAMES, SNAIL_NAMES } from "./arena.constants";
import type {
  ColorWheelChoice,
  CockfightSide,
  RaceResult,
  CockfightResult,
  ColorWheelResult,
} from "./arena.types";
import { ArenaSettlement } from "./arenaSettlement";

export abstract class ArenaRaces extends ArenaSettlement {
  // ======================== 3. ARENA TARUHAN CEPAT ========================

  async playRace(
    groupJid: string,
    userJid: string,
    kind: "kuda" | "siput",
    pickedLane: number,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<RaceResult> {
    if (!Number.isInteger(pickedLane) || pickedLane < 1 || pickedLane > 5) {
      throw new AppUserError(
        `Pilih nomor lintasan antara 1 sampai 5! Contoh: .balap${kind} 2 500k`,
      );
    }
    this.validateArenaBet(bet);

    const names = kind === "kuda" ? HORSE_NAMES : SNAIL_NAMES;
    const winnerLane = this.random.intBetween(1, 5);
    const won = pickedLane === winnerLane;
    const netDelta = won ? (bet * 15n) / 4n : -bet;
    const xpGained = won ? 24 : 6;

    const lanes = names.map((name, idx) => {
      const lane = idx + 1;
      const progress = lane === winnerLane ? 10 : this.random.intBetween(4, 9);
      return { lane, name, progress };
    });

    const settled = await this.settleArenaBet({
      groupJid,
      userJid,
      cooldownKey: `balap_${kind}`,
      bet,
      netDelta,
      xpGained,
      note: `balap_${kind}_${won ? "win" : "lose"}`,
      nowMs,
    });

    return {
      kind,
      pickedLane,
      winnerLane,
      won,
      bet,
      netDelta: settled.deltaApplied,
      xpGained: settled.xpApplied,
      lanes,
      currentMoney: settled.currentMoney,
    };
  }

  async playCockfight(
    groupJid: string,
    userJid: string,
    pickedSide: CockfightSide,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<CockfightResult> {
    this.validateArenaBet(bet);
    const won = this.random.chance(0.5);
    const winnerSide: CockfightSide = won ? pickedSide : pickedSide === "merah" ? "putih" : "merah";
    const netDelta = won ? bet * 9n / 10n : -bet;
    const xpGained = won ? 18 : 6;

    const winStories = [
      `Jago ${winnerSide.toUpperCase()} melancarkan tendangan taji kilat dan menjatuhkan lawan!`,
      `Serangan sayap bertubi-tubi Jago ${winnerSide.toUpperCase()} bikin lawan kabur keluar arena!`,
    ] as const;
    const loseStories = [
      `Jago ${pickedSide.toUpperCase()} terpeleset pasir dan terkena serangan telak Jago ${winnerSide.toUpperCase()}!`,
      `Jago ${pickedSide.toUpperCase()} malah sibuk mematuk jagung lalu kalah KO dari Jago ${winnerSide.toUpperCase()}!`,
    ] as const;
    const pool = won ? winStories : loseStories;
    const story = pool[this.random.intBetween(0, pool.length - 1)] ?? pool[0];

    const settled = await this.settleArenaBet({
      groupJid,
      userJid,
      cooldownKey: "aduayam",
      bet,
      netDelta,
      xpGained,
      note: `aduayam_${won ? "win" : "lose"}`,
      nowMs,
    });

    return {
      pickedSide,
      winnerSide,
      won,
      bet,
      netDelta: settled.deltaApplied,
      xpGained: settled.xpApplied,
      story,
      currentMoney: settled.currentMoney,
    };
  }

  async playColorWheel(
    groupJid: string,
    userJid: string,
    pickedColor: ColorWheelChoice,
    bet: bigint,
    nowMs = Date.now(),
  ): Promise<ColorWheelResult> {
    this.validateArenaBet(bet);
    const roll = this.random.intBetween(1, 100);
    const landedColor: ColorWheelChoice =
      roll <= 35 ? "merah" : roll <= 70 ? "biru" : roll <= 92 ? "hijau" : "emas";
    const won = landedColor === pickedColor;
    const isJackpotGold = won && landedColor === "emas";

    let netDelta = -bet;
    if (won) {
      if (landedColor === "emas") {
        netDelta = bet * 87n / 8n;
      } else if (landedColor === "hijau") {
        netDelta = bet * 73n / 22n;
      } else {
        netDelta = bet * 12n / 7n;
      }
    }
    const xpGained = isJackpotGold ? 48 : won ? 24 : 6;

    const settled = await this.settleArenaBet({
      groupJid,
      userJid,
      cooldownKey: "tebakwarna",
      bet,
      netDelta,
      xpGained,
      note: `tebakwarna_${landedColor}_${won ? "win" : "lose"}`,
      nowMs,
    });

    return {
      pickedColor,
      landedColor,
      won,
      isJackpotGold,
      bet,
      netDelta: settled.deltaApplied,
      xpGained: settled.xpApplied,
      currentMoney: settled.currentMoney,
    };
  }
}
