import type {
  DepositoState,
  StockHoldingState,
  CryptoHoldingMeta,
  CareerState,
  StartupState,
  LoanState,
  InsuranceKey,
  MemberRpgState,
} from "./rpgState.types";

export function withUpdatedCryptoHolding(
  state: MemberRpgState,
  symbol: string,
  newQuantity: number,
  meta?: CryptoHoldingMeta | null,
): MemberRpgState {
  const normalized = symbol.toUpperCase();
  const nextCrypto: Record<string, number> = {};
  for (const [key, val] of Object.entries(state.crypto)) {
    if (key !== normalized) {
      nextCrypto[key] = val;
    }
  }
  const nextCryptoMeta: Record<string, CryptoHoldingMeta> = {};
  for (const [key, val] of Object.entries(state.cryptoMeta)) {
    if (key !== normalized) {
      nextCryptoMeta[key] = { ...val };
    }
  }
  if (newQuantity > 0) {
    nextCrypto[normalized] = Math.floor(newQuantity);
    if (meta && meta.boughtAt > 0) {
      nextCryptoMeta[normalized] = { ...meta };
    } else if (meta === undefined && state.cryptoMeta[normalized]) {
      nextCryptoMeta[normalized] = { ...state.cryptoMeta[normalized] };
    }
  }
  return {
    ...state,
    crypto: nextCrypto,
    cryptoMeta: nextCryptoMeta,
  };
}

export function withCustomTitle(state: MemberRpgState, title: string | null): MemberRpgState {
  return {
    ...state,
    customTitle: title ? title.trim().slice(0, 32) : null,
  };
}

export function withMarriage(
  state: MemberRpgState,
  spouseJid: string | null,
  marriedAt = 0,
  dowryAmount = "0",
): MemberRpgState {
  return {
    ...state,
    spouseJid,
    marriedAt: spouseJid ? marriedAt : 0,
    dowryAmount: spouseJid ? dowryAmount : "0",
  };
}

export function withDailyQuestClaimed(
  state: MemberRpgState,
  dateKey: string,
  newlyClaimedIds: string[],
): MemberRpgState {
  const existing = state.dailyQuest.dateKey === dateKey ? state.dailyQuest.claimedIds : [];
  const merged = Array.from(new Set([...existing, ...newlyClaimedIds]));
  return {
    ...state,
    dailyQuest: {
      dateKey,
      claimedIds: merged,
    },
  };
}

export function withAchievementsAdded(state: MemberRpgState, newIds: string[]): MemberRpgState {
  const merged = Array.from(new Set([...state.achievements, ...newIds]));
  return {
    ...state,
    achievements: merged,
  };
}

export function withPropertyDelta(
  state: MemberRpgState,
  propertyId: string,
  delta: number,
): MemberRpgState {
  const key = propertyId.toLowerCase();
  const current = state.properties[key] ?? 0;
  const nextQty = Math.max(0, Math.floor(current + delta));
  const nextProps: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.properties)) {
    if (k !== key) {
      nextProps[k] = v;
    }
  }
  if (nextQty > 0) {
    nextProps[key] = nextQty;
  }
  return {
    ...state,
    properties: nextProps,
  };
}

export function withPropertyHarvestAt(state: MemberRpgState, timestampMs: number): MemberRpgState {
  return {
    ...state,
    lastPropertyHarvestAt: Math.max(0, Math.floor(timestampMs)),
  };
}

export function withStockDividendAt(state: MemberRpgState, timestampMs: number): MemberRpgState {
  return {
    ...state,
    lastStockDividendAt: Math.max(0, Math.floor(timestampMs)),
  };
}

export function withSalaryDateKey(state: MemberRpgState, dateKey: string): MemberRpgState {
  return {
    ...state,
    lastSalaryDateKey: dateKey,
  };
}

export function withDeposito(
  state: MemberRpgState,
  deposito: DepositoState | null,
): MemberRpgState {
  return {
    ...state,
    deposito: deposito ? { ...deposito } : null,
  };
}

export function withStockHolding(
  state: MemberRpgState,
  ticker: string,
  holding: StockHoldingState | null,
): MemberRpgState {
  const key = ticker.toUpperCase();
  const nextStocks: Record<string, StockHoldingState> = {};
  for (const [k, v] of Object.entries(state.stocks)) {
    if (k !== key) {
      nextStocks[k] = { ...v };
    }
  }
  if (holding && holding.lots > 0) {
    nextStocks[key] = {
      lots: Math.floor(holding.lots),
      avgPrice: holding.avgPrice,
      ...(holding.boughtAt && holding.boughtAt > 0
        ? { boughtAt: Math.floor(holding.boughtAt) }
        : {}),
      ...(holding.batches ? { batches: holding.batches.map((batch) => ({ ...batch })) } : {}),
    };
  }
  return {
    ...state,
    stocks: nextStocks,
  };
}

export function withCardDelta(
  state: MemberRpgState,
  cardId: string,
  delta: number,
): MemberRpgState {
  const key = cardId.toLowerCase();
  const current = state.cards[key] ?? 0;
  const nextQty = Math.max(0, Math.floor(current + delta));
  const nextCards: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.cards)) {
    if (k !== key) {
      nextCards[k] = v;
    }
  }
  if (nextQty > 0) {
    nextCards[key] = nextQty;
  }
  return {
    ...state,
    cards: nextCards,
  };
}

export function withCareer(state: MemberRpgState, career: CareerState | null): MemberRpgState {
  return { ...state, career: career ? { ...career } : null };
}

export function withStartup(state: MemberRpgState, startup: StartupState | null): MemberRpgState {
  return { ...state, startup: startup ? { ...startup } : null };
}

export function withLoan(state: MemberRpgState, loan: LoanState | null): MemberRpgState {
  return { ...state, loan: loan ? { ...loan } : null };
}

export function withInsuranceUntil(
  state: MemberRpgState,
  key: InsuranceKey,
  untilMs: number,
): MemberRpgState {
  return {
    ...state,
    insurances: {
      ...state.insurances,
      [key]: Math.max(0, Math.floor(untilMs)),
    },
  };
}

export function isInsuranceActive(
  state: MemberRpgState,
  key: InsuranceKey,
  nowMs: number = Date.now(),
): boolean {
  return state.insurances[key] > nowMs;
}

export function withPrestige(state: MemberRpgState, prestige: number): MemberRpgState {
  return {
    ...state,
    prestige: Math.max(0, Math.min(10, Math.floor(prestige))),
  };
}

export function getDailyActivityForDay(
  state: MemberRpgState,
  dateKey: string,
): MemberRpgState["dailyActivity"] {
  if (state.dailyActivity.dateKey === dateKey) {
    return state.dailyActivity;
  }
  return {
    dateKey,
    jobCount: 0,
    adventureCount: 0,
    shiftCount: 0,
    alchemyXp: 0,
    petCareXp: 0,
  };
}

export function withDailyActivityUpdated(
  state: MemberRpgState,
  dateKey: string,
  deltas: Partial<Omit<MemberRpgState["dailyActivity"], "dateKey">>,
): MemberRpgState {
  const cur = getDailyActivityForDay(state, dateKey);
  return {
    ...state,
    dailyActivity: {
      dateKey,
      jobCount: cur.jobCount + Math.max(0, Math.floor(deltas.jobCount ?? 0)),
      adventureCount: cur.adventureCount + Math.max(0, Math.floor(deltas.adventureCount ?? 0)),
      shiftCount: cur.shiftCount + Math.max(0, Math.floor(deltas.shiftCount ?? 0)),
      alchemyXp: cur.alchemyXp + Math.max(0, Math.floor(deltas.alchemyXp ?? 0)),
      petCareXp: cur.petCareXp + Math.max(0, Math.floor(deltas.petCareXp ?? 0)),
    },
  };
}

export function withDonatedAdded(state: MemberRpgState, delta: bigint): MemberRpgState {
  const prev = BigInt(state.totalDonated);
  const next = prev + (delta > 0n ? delta : 0n);
  return { ...state, totalDonated: next.toString() };
}
