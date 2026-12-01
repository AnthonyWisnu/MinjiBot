export interface PropertySpec {
  id: string;
  name: string;
  minLevel: number;
  price: bigint;
  incomePerHour: bigint;
  upkeepPercent: number;
  maxOwned: number;
}

export const PROPERTY_CATALOG: readonly PropertySpec[] = [
  {
    id: "warung",
    name: "Warung Kopi Tongkrongan",
    minLevel: 1,
    price: 1_500_000n,
    incomePerHour: 8_100n,
    upkeepPercent: 5,
    maxOwned: 10,
  },
  {
    id: "kosan",
    name: "Kos-Kosan 10 Pintu",
    minLevel: 15,
    price: 5_000_000n,
    incomePerHour: 26_500n,
    upkeepPercent: 7,
    maxOwned: 6,
  },
  {
    id: "cafe",
    name: "Cafe Estetik 24 Jam",
    minLevel: 35,
    price: 15_000_000n,
    incomePerHour: 78_000n,
    upkeepPercent: 9,
    maxOwned: 4,
  },
  {
    id: "spbu",
    name: "SPBU Pasti Pas",
    minLevel: 65,
    price: 40_000_000n,
    incomePerHour: 205_000n,
    upkeepPercent: 11,
    maxOwned: 3,
  },
  {
    id: "hotel",
    name: "Hotel Bintang 5",
    minLevel: 85,
    price: 90_000_000n,
    incomePerHour: 452_000n,
    upkeepPercent: 13,
    maxOwned: 2,
  },
  {
    id: "mall",
    name: "Mall Pusat Kota",
    minLevel: 120,
    price: 160_000_000n,
    incomePerHour: 790_000n,
    upkeepPercent: 15,
    maxOwned: 2,
  },
  {
    id: "maskapai",
    name: "Maskapai Jet Pribadi",
    minLevel: 155,
    price: 230_000_000n,
    incomePerHour: 1_135_000n,
    upkeepPercent: 17,
    maxOwned: 1,
  },
  {
    id: "pulau",
    name: "Pulau Resort Pribadi",
    minLevel: 190,
    price: 300_000_000n,
    incomePerHour: 1_475_000n,
    upkeepPercent: 19,
    maxOwned: 1,
  },
  {
    id: "kota",
    name: "Kota Mandiri Pribadi",
    minLevel: 230,
    price: 360_000_000n,
    incomePerHour: 1_760_000n,
    upkeepPercent: 21,
    maxOwned: 1,
  },
] as const;

export const PROPERTY_MAP = new Map<string, PropertySpec>(
  PROPERTY_CATALOG.map((item) => [item.id, item]),
);

export const PROPERTY_SELL_REFUND_PERCENT = 65;
export const PROPERTY_HARVEST_TAX_PERCENT = 10;
export const PROPERTY_MAX_ACCUMULATION_HOURS = 24;
export const MAX_PROPERTY_TRADE_QTY = 10;
