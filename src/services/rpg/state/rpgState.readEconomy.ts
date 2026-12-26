import { parseStockBatches } from "../market/stockFifo.helper";
import type {
  DailyQuestProgressState,
  DepositoState,
  StockHoldingState,
  CareerState,
  StartupState,
  LoanState,
  InsuranceKey,
} from "./rpgState.types";

export function readRpgEconomy(obj: Record<string, unknown>) {
  const dailyQuest: DailyQuestProgressState = { dateKey: "", claimedIds: [] };
  if (obj.dailyQuest && typeof obj.dailyQuest === "object" && !Array.isArray(obj.dailyQuest)) {
    const rawDq = obj.dailyQuest as Record<string, unknown>;
    if (typeof rawDq.dateKey === "string") {
      dailyQuest.dateKey = rawDq.dateKey.slice(0, 16);
    }
    if (Array.isArray(rawDq.claimedIds)) {
      const seen = new Set<string>();
      for (const id of rawDq.claimedIds) {
        if (typeof id === "string" && id.trim().length > 0 && !seen.has(id)) {
          seen.add(id);
          dailyQuest.claimedIds.push(id);
        }
      }
    }
  }

  const achievements: string[] = [];
  if (Array.isArray(obj.achievements)) {
    const seen = new Set<string>();
    for (const id of obj.achievements) {
      if (typeof id === "string" && id.trim().length > 0 && !seen.has(id)) {
        seen.add(id);
        achievements.push(id);
      }
    }
  }

  const properties: Record<string, number> = {};
  if (obj.properties && typeof obj.properties === "object" && !Array.isArray(obj.properties)) {
    for (const [key, val] of Object.entries(obj.properties as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isInteger(val) && val > 0) {
        properties[key.toLowerCase()] = val;
      }
    }
  }

  const lastPropertyHarvestAt =
    typeof obj.lastPropertyHarvestAt === "number" &&
    Number.isFinite(obj.lastPropertyHarvestAt) &&
    obj.lastPropertyHarvestAt > 0
      ? Math.floor(obj.lastPropertyHarvestAt)
      : 0;
  const lastStockDividendAt =
    typeof obj.lastStockDividendAt === "number" &&
    Number.isFinite(obj.lastStockDividendAt) &&
    obj.lastStockDividendAt > 0
      ? Math.floor(obj.lastStockDividendAt)
      : 0;

  const lastSalaryDateKey =
    typeof obj.lastSalaryDateKey === "string" ? obj.lastSalaryDateKey.slice(0, 16) : "";

  let deposito: DepositoState | null = null;
  if (obj.deposito && typeof obj.deposito === "object" && !Array.isArray(obj.deposito)) {
    const rawDep = obj.deposito as Record<string, unknown>;
    if (
      typeof rawDep.principal === "string" &&
      /^\d+$/.test(rawDep.principal) &&
      rawDep.principal !== "0" &&
      typeof rawDep.depositedAt === "number" &&
      Number.isFinite(rawDep.depositedAt) &&
      rawDep.depositedAt > 0
    ) {
      const ratePercent =
        typeof rawDep.ratePercent === "number" &&
        Number.isFinite(rawDep.ratePercent) &&
        rawDep.ratePercent > 0
          ? rawDep.ratePercent
          : 5;
      deposito = {
        principal: rawDep.principal,
        depositedAt: Math.floor(rawDep.depositedAt),
        ratePercent,
      };
    }
  }

  const stocks: Record<string, StockHoldingState> = {};
  if (obj.stocks && typeof obj.stocks === "object" && !Array.isArray(obj.stocks)) {
    for (const [key, val] of Object.entries(obj.stocks as Record<string, unknown>)) {
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const rec = val as Record<string, unknown>;
        if (
          typeof rec.lots === "number" &&
          Number.isInteger(rec.lots) &&
          rec.lots > 0 &&
          typeof rec.avgPrice === "string" &&
          /^\d+$/.test(rec.avgPrice)
        ) {
          const boughtAt =
            typeof rec.boughtAt === "number" && Number.isFinite(rec.boughtAt) && rec.boughtAt > 0
              ? Math.floor(rec.boughtAt)
              : undefined;
          const batches = parseStockBatches(rec.batches, rec.lots);
          stocks[key.toUpperCase()] = {
            lots: rec.lots,
            avgPrice: rec.avgPrice,
            ...(boughtAt !== undefined ? { boughtAt } : {}),
            ...(batches ? { batches } : {}),
          };
        }
      }
    }
  }

  const cards: Record<string, number> = {};
  if (obj.cards && typeof obj.cards === "object" && !Array.isArray(obj.cards)) {
    for (const [key, val] of Object.entries(obj.cards as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isInteger(val) && val > 0) {
        cards[key.toLowerCase()] = val;
      }
    }
  }

  let career: CareerState | null = null;
  if (obj.career && typeof obj.career === "object" && !Array.isArray(obj.career)) {
    const rec = obj.career as Record<string, unknown>;
    if (typeof rec.jobId === "string" && rec.jobId.trim().length > 0) {
      career = {
        jobId: rec.jobId.trim().toLowerCase(),
        level:
          typeof rec.level === "number" && Number.isInteger(rec.level) && rec.level >= 1
            ? Math.min(10, rec.level)
            : 1,
        shiftsDone:
          typeof rec.shiftsDone === "number" &&
          Number.isInteger(rec.shiftsDone) &&
          rec.shiftsDone >= 0
            ? rec.shiftsDone
            : 0,
      };
    }
  }

  let startup: StartupState | null = null;
  if (obj.startup && typeof obj.startup === "object" && !Array.isArray(obj.startup)) {
    const rec = obj.startup as Record<string, unknown>;
    if (typeof rec.name === "string" && rec.name.trim().length > 0) {
      startup = {
        name: rec.name.trim().slice(0, 32),
        level:
          typeof rec.level === "number" && Number.isInteger(rec.level) && rec.level >= 1
            ? Math.min(20, rec.level)
            : 1,
        employees:
          typeof rec.employees === "number" && Number.isInteger(rec.employees) && rec.employees >= 0
            ? rec.employees
            : 0,
        lastDividendAt:
          typeof rec.lastDividendAt === "number" &&
          Number.isFinite(rec.lastDividendAt) &&
          rec.lastDividendAt > 0
            ? Math.floor(rec.lastDividendAt)
            : 0,
      };
    }
  }

  let loan: LoanState | null = null;
  if (obj.loan && typeof obj.loan === "object" && !Array.isArray(obj.loan)) {
    const rec = obj.loan as Record<string, unknown>;
    if (
      typeof rec.principal === "string" &&
      /^\d+$/.test(rec.principal) &&
      typeof rec.interest === "string" &&
      /^\d+$/.test(rec.interest) &&
      (rec.principal !== "0" || rec.interest !== "0")
    ) {
      const lateFeeDaysSettled =
        typeof rec.lateFeeDaysSettled === "number" &&
        Number.isInteger(rec.lateFeeDaysSettled) &&
        rec.lateFeeDaysSettled > 0
          ? rec.lateFeeDaysSettled
          : undefined;
      loan = {
        principal: rec.principal,
        interest: rec.interest,
        borrowedAt:
          typeof rec.borrowedAt === "number" && Number.isFinite(rec.borrowedAt)
            ? Math.floor(rec.borrowedAt)
            : 0,
        dueAt:
          typeof rec.dueAt === "number" && Number.isFinite(rec.dueAt) ? Math.floor(rec.dueAt) : 0,
        ...(lateFeeDaysSettled !== undefined ? { lateFeeDaysSettled } : {}),
      };
    }
  }

  const insurances: Record<InsuranceKey, number> = { brankas: 0, bpjs: 0, pengacara: 0 };
  if (obj.insurances && typeof obj.insurances === "object" && !Array.isArray(obj.insurances)) {
    const rec = obj.insurances as Record<string, unknown>;
    for (const key of ["brankas", "bpjs", "pengacara"] as const) {
      const val = rec[key];
      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        insurances[key] = Math.floor(val);
      }
    }
  }

  const prestige =
    typeof obj.prestige === "number" && Number.isInteger(obj.prestige) && obj.prestige >= 0
      ? Math.min(10, obj.prestige)
      : 0;

  const totalDonated =
    typeof obj.totalDonated === "string" && /^\d+$/.test(obj.totalDonated) ? obj.totalDonated : "0";

  return {
    dailyQuest,
    achievements,
    properties,
    lastPropertyHarvestAt,
    lastStockDividendAt,
    lastSalaryDateKey,
    deposito,
    stocks,
    cards,
    career,
    startup,
    loan,
    insurances,
    prestige,
    totalDonated,
  };
}
