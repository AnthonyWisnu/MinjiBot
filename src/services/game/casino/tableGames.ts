import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { uiBoldField, uiField, uiHeader } from "../../../utils/mobileUi";
import { ROULETTE_RED_NUMS } from "./casinoRules";
import { HiLow } from "./hiLow";

export abstract class TableGames extends HiLow {
  async playDice(groupJid: string, userJid: string, bet: bigint): Promise<string> {
    this.validateBet(bet);
    const p1 = this.random.intBetween(1, 6);
    const p2 = this.random.intBetween(1, 6);
    const d1 = this.random.intBetween(1, 6);
    const d2 = this.random.intBetween(1, 6);
    const pSum = p1 + p2;
    const dSum = d1 + d2;
    const isDoubleSix = p1 === 6 && p2 === 6 && pSum > dSum;
    const isHighTieLoss = pSum === dSum && dSum >= 8;

    const netDelta = isDoubleSix ? bet * 2n : pSum > dSum ? bet * 619n / 675n : pSum < dSum || isHighTieLoss ? -bet : 0n;
    const { newBalance } = await this.settleMoneyDelta({
      groupJid,
      userJid,
      bet,
      netDelta,
      xp: netDelta > 0n ? 50 : 15,
      note: "casino_dice",
    });

    return [
      uiHeader("ADU DADU SULTAN"),
      uiField("Dadumu", `[${String(p1)}] + [${String(p2)}] = *${String(pSum)}*`),
      uiField("Bandar", `[${String(d1)}] + [${String(d2)}] = *${String(dSum)}*`),
      netDelta > 0n
        ? uiBoldField("Menang", `+${formatRupiah(netDelta)}${isDoubleSix ? " (DOUBLE 6 JACKPOT)" : ""}`)
        : netDelta < 0n
          ? uiBoldField("Kalah", `-${formatRupiah(bet)}${isHighTieLoss ? " (Seri tinggi >=8 milik bandar)" : ""}`)
          : uiField("Hasil", "Seri, taruhan dikembalikan."),
      uiField("Dompet", formatRupiah(newBalance)),
    ].join("\n");
  }

  async playCoinflip(
    groupJid: string,
    userJid: string,
    pick: "gambar" | "angka",
    bet: bigint,
  ): Promise<string> {
    this.validateBet(bet);
    const rolled: "gambar" | "angka" = this.random.intBetween(0, 1) === 0 ? "gambar" : "angka";
    const win = rolled === pick;
    const netDelta = win ? bet : -bet;

    const { newBalance, xpCredited, deltaApplied, casinoXpUsed, casinoXpLimit } = await this.settleMoneyDelta({
      groupJid,
      userJid,
      bet,
      netDelta,
      xp: win ? 45 : 15,
      note: "casino_coinflip",
    });

    const outcomeLine = win
      ? uiBoldField("Hasil", `Menang +${formatRupiah(deltaApplied)} (potongan meja 10%)`)
      : uiBoldField("Hasil", `Kalah -${formatRupiah(bet)}`);
    return [
      uiHeader("LEMPAR KOIN"),
      uiField("Pilihanmu", `*${pick.toUpperCase()}* · Koin: *${rolled.toUpperCase()}*`),
      outcomeLine,
      uiField("XP", `+${String(xpCredited)} XP (Kuota Kasino: ${String(casinoXpUsed)}/${String(casinoXpLimit)} XP)`),
      uiField("Dompet", formatRupiah(newBalance)),
    ].join("\n");
  }

  async playGuessDie(
    groupJid: string,
    userJid: string,
    guess: number,
    bet: bigint,
  ): Promise<string> {
    this.validateBet(bet);
    if (!Number.isInteger(guess) || guess < 1 || guess > 6) {
      throw new AppUserError("Pilih angka dadu antara 1 sampai 6. Contoh: .tebakdadu 4 25rb");
    }
    const rolled = this.random.intBetween(1, 6);
    const win = rolled === guess;
    const netDelta = win ? bet * 47n / 10n : -bet;

    const { newBalance, xpCredited } = await this.settleMoneyDelta({
      groupJid,
      userJid,
      bet,
      netDelta,
      xp: win ? 80 : 15,
      note: "casino_tebakdadu",
    });

    return [
      uiHeader("TEBAK DADU"),
      uiField("Tebakanmu", `*${String(guess)}* · Dadu: *${String(rolled)}*`),
      win
        ? uiBoldField("Jackpot", `+${formatRupiah(netDelta)} (+${String(xpCredited)} XP)`)
        : uiBoldField("Kalah", `-${formatRupiah(bet)}`),
      uiField("Dompet", formatRupiah(newBalance)),
    ].join("\n");
  }

  async playRoulette(
    groupJid: string,
    userJid: string,
    rawChoice: string,
    bet: bigint,
  ): Promise<string> {
    this.validateBet(bet);
    const choice = rawChoice.trim().toLowerCase();
    const isNumberChoice = /^\d+$/.test(choice);
    const chosenNum = isNumberChoice ? Number.parseInt(choice, 10) : -1;
    const validText = ["merah", "hitam", "hijau", "genap", "ganjil"].includes(choice);
    if (!validText && (!isNumberChoice || chosenNum < 0 || chosenNum > 36)) {
      throw new AppUserError(
        "Pilihan Roulette: *merah*, *hitam*, *hijau*, *genap*, *ganjil*, atau angka *0-36*.\nContoh: *.roulette merah 25rb*",
      );
    }

    const rolled = this.random.intBetween(0, 36);
    const color = rolled === 0 ? "hijau" : ROULETTE_RED_NUMS.has(rolled) ? "merah" : "hitam";

    let profitNumerator = 0n;
    let profitDenominator = 1n;
    if (isNumberChoice && chosenNum === rolled) {
      profitNumerator = 3415n;
      profitDenominator = 100n;
    } else if (choice === "hijau" && rolled === 0) {
      profitNumerator = 3415n;
      profitDenominator = 100n;
    } else if ((choice === "merah" || choice === "hitam") && choice === color) {
      profitNumerator = 343n;
      profitDenominator = 360n;
    } else if (choice === "genap" && rolled > 0 && rolled % 2 === 0) {
      profitNumerator = 343n;
      profitDenominator = 360n;
    } else if (choice === "ganjil" && rolled % 2 === 1) {
      profitNumerator = 343n;
      profitDenominator = 360n;
    }

    const netDelta = profitNumerator > 0n ? bet * profitNumerator / profitDenominator : -bet;
    const { newBalance, xpCredited } = await this.settleMoneyDelta({
      groupJid,
      userJid,
      bet,
      netDelta,
      xp: profitNumerator > 0n ? 70 : 15,
      note: "casino_roulette",
    });

    return [
      uiHeader("ROULETTE SULTAN"),
      uiBoldField("Bola Berhenti", `${String(rolled)} (${color.toUpperCase()})`),
      uiField("Taruhanmu", choice.toUpperCase()),
      profitNumerator > 0n
        ? uiBoldField("Menang", `+${formatRupiah(netDelta)} (+${String(xpCredited)} XP)`)
        : uiBoldField("Kalah", `-${formatRupiah(bet)}`),
      uiField("Dompet", formatRupiah(newBalance)),
    ].join("\n");
  }
}
