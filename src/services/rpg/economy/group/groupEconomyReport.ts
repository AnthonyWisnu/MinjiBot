import { MemberTransactionType } from "@prisma/client";
import { roleGuard } from "../../../../guards/roleGuard";
import { DEFAULT_GROUP_TREASURY } from "../../rpgEconomy.service";
import { parseRpgState } from "../../rpgState";
import type { GroupEconomyReport } from "./groupEconomy.types";
import { GroupEconomyContext } from "./groupEconomyContext";

export abstract class GroupEconomyReportService extends GroupEconomyContext {
  async getGroupEconomyReport(
    groupJid: string,
    now: Date = new Date(),
  ): Promise<GroupEconomyReport> {
    const nowMs = now.getTime();
    const since24h = new Date(nowMs - 24 * 60 * 60 * 1000);
    const since7dMs = nowMs - 7 * 24 * 60 * 60 * 1000;

    const [tenant, profiles, clans, txs24h, activeXpEvent] = await Promise.all([
      this.tenantRepo.findByGroupJid(groupJid),
      this.profileRepo.listAllByGroup(groupJid),
      this.clanRepo.listByGroup(groupJid),
      this.txRepo.listMoneyTransactionsSince(groupJid, since24h),
      this.getXpEventStatus(groupJid, now),
    ]);

    const treasuryBalance = tenant?.treasuryBalance ?? DEFAULT_GROUP_TREASURY;
    let totalWallet = 0n;
    let totalBank = 0n;
    let totalDeposito = 0n;
    let totalLoanDebt = 0n;
    let totalPoints = 0;
    let totalLimits = 0;
    let activeMembers7d = 0;

    const wealthEntries: { userJid: string; wealth: bigint }[] = [];

    const eligibleProfiles = profiles.filter((p) => !roleGuard.isSuperOwner(p.userJid));
    for (const p of eligibleProfiles) {
      const state = parseRpgState(p.rpgState);
      const dep = state.deposito ? BigInt(state.deposito.principal) : 0n;
      const debt = state.loan
        ? BigInt(state.loan.principal) + BigInt(state.loan.interest)
        : 0n;

      totalWallet += p.moneyBalance;
      totalBank += p.bankBalance;
      totalDeposito += dep;
      totalLoanDebt += debt;
      totalPoints += p.pointsBalance;
      totalLimits += p.limitBalance;

      if (p.lastActiveAt.getTime() >= since7dMs) {
        activeMembers7d += 1;
      }

      wealthEntries.push({
        userJid: p.userJid,
        wealth: p.moneyBalance + p.bankBalance + dep,
      });
    }

    let totalClanTreasury = 0n;
    for (const c of clans) {
      totalClanTreasury += c.treasuryBalance;
    }

    const totalMoneySupply = totalWallet + totalBank + totalDeposito + totalClanTreasury;

    wealthEntries.sort((a, b) => (b.wealth > a.wealth ? 1 : b.wealth < a.wealth ? -1 : 0));
    const top3Holders = wealthEntries.slice(0, 3);
    const top3Sum = top3Holders.reduce((acc, item) => acc + item.wealth, 0n);
    const top3ConcentrationPercent =
      totalMoneySupply > 0n
        ? Math.min(100, Math.round(Number((top3Sum * 1000n) / totalMoneySupply) / 10))
        : 0;

    const memberCount = eligibleProfiles.length;
    const memberTotalWealth = totalWallet + totalBank + totalDeposito;
    const averageWealth = memberCount > 0 ? memberTotalWealth / BigInt(memberCount) : 0n;

    let medianWealth = 0n;
    if (wealthEntries.length > 0) {
      const mid = Math.floor(wealthEntries.length / 2);
      if (wealthEntries.length % 2 === 1) {
        medianWealth = wealthEntries[mid]?.wealth ?? 0n;
      } else {
        const left = wealthEntries[mid - 1]?.wealth ?? 0n;
        const right = wealthEntries[mid]?.wealth ?? 0n;
        medianWealth = (left + right) / 2n;
      }
    }

    let inflow24h = 0n;
    let outflow24h = 0n;
    let txCount24h = 0;

    for (const tx of txs24h) {
      // Abaikan transfer internal dompet <-> bank agar tidak mendistorsi arus masuk/keluar
      if (
        tx.type === MemberTransactionType.BANK_DEPOSIT ||
        tx.type === MemberTransactionType.BANK_WITHDRAW
      ) {
        continue;
      }
      txCount24h += 1;
      if (tx.amount > 0n) {
        inflow24h += tx.amount;
      } else if (tx.amount < 0n) {
        outflow24h += -tx.amount;
      }
    }

    const netFlow24h = inflow24h - outflow24h;
    let healthStatus = "SEHAT & TERKENDALI";
    const recommendations: string[] = [];

    if (inflow24h === 0n && outflow24h === 0n) {
      healthStatus = "TENANG (Minim Transaksi 24j)";
      recommendations.push("Ajak member bermain saat Happy Hour Global 19:00-21:00 WIB atau Cuaca Global 12:00 & 20:00 WIB.");
    } else if (netFlow24h <= 0n) {
      healthStatus = "DEFLASI / SINK KUAT (Sangat Sehat)";
      recommendations.push("Peredaran uang terkendali baik. Bisa cairkan bansos/event berkala.");
    } else if (outflow24h === 0n || inflow24h * 10n >= outflow24h * 50n) {
      healthStatus = "INFLASI TINGGI (Waspada)";
      recommendations.push(
        "Uang masuk jauh lebih besar dari money sink. Dorong belanja .temaprofil, .telurpet, .enchant, dan .rebirth (pajak kekayaan otomatis berjalan di atas Rp 200 Jt).",
      );
    } else if (inflow24h * 10n > outflow24h * 25n) {
      healthStatus = "WASPADA INFLASI";
      recommendations.push(
        "Arus masuk mulai tinggi. Ajak member koleksi .temaprofil, .petshop, dan upgrade .gengupgrade.",
      );
    } else {
      healthStatus = "SEHAT & TERKENDALI";
      recommendations.push("Rasio cetak uang dan money sink seimbang.");
    }

    if (top3ConcentrationPercent >= 65 && memberCount >= 5) {
      recommendations.push(
        `Konsentrasi Top 3 mencapai ${String(top3ConcentrationPercent)}%. Pajak kekayaan otomatis harian akan menyeimbangkan arus ke Kas Negara.`,
      );
    }

    return {
      groupJid,
      treasuryBalance,
      totalMembers: memberCount,
      activeMembers7d,
      totalWallet,
      totalBank,
      totalDeposito,
      totalClanTreasury,
      totalMoneySupply,
      totalLoanDebt,
      totalPoints,
      totalLimits,
      averageWealth,
      medianWealth,
      top3Holders,
      top3ConcentrationPercent,
      inflow24h,
      outflow24h,
      netFlow24h,
      txCount24h,
      healthStatus,
      recommendations,
      activeXpEvent,
    };
  }
}
