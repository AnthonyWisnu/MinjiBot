import { randomUUID } from "node:crypto";

import { BoundedTtlCache } from "../../utils/ttlCache";
import {
  type AgeResult,
  type BmiResult,
  type ColorPreviewResult,
  type CurrencyConvertResult,
  type EnglishDictResult,
  type NewsArticle,
  type NewsFeedResult,
  parseDateDmy,
  parseRssItems,
} from "./daily/dailyUtility.types";
import {
  calculateAgeLogic,
  calculateBmiLogic,
  convertUnitLogic,
  decodeBinaryText,
  decodeMorseText,
  encodeBinaryText,
  encodeMorseText,
  generatePasswordText,
  getWorldClocksList,
  hashTextValue,
  renderColorPreviewImage,
  shuffleArrayItems,
} from "./daily/dailyUtilityLocal.helper";
import {
  convertCurrencyOnline,
  fetchNewsFeed,
  lookupEnglishDictionary,
} from "./daily/dailyUtilityNetwork.helper";

export {
  type AgeResult,
  type BmiResult,
  type ColorPreviewResult,
  type CurrencyConvertResult,
  type EnglishDictResult,
  type NewsArticle,
  type NewsFeedResult,
  parseDateDmy,
  parseRssItems,
};

type FetchFn = typeof fetch;

export class DailyUtilityService {
  private readonly rateCache = new BoundedTtlCache<Record<string, number>>(40, 15 * 60 * 1000);
  private readonly newsCache = new BoundedTtlCache<NewsFeedResult>(20, 5 * 60 * 1000);
  private readonly dictCache = new BoundedTtlCache<EnglishDictResult>(60, 30 * 60 * 1000);

  constructor(private readonly fetchFn: FetchFn = fetch) {}

  async convertCurrency(amount: number, rawFrom: string, rawTo: string): Promise<CurrencyConvertResult> {
    return convertCurrencyOnline(this.fetchFn, this.rateCache, amount, rawFrom, rawTo);
  }

  async getNews(rawCategory?: string): Promise<NewsFeedResult> {
    return fetchNewsFeed(this.fetchFn, this.newsCache, rawCategory);
  }

  async lookupEnglishWord(rawWord: string): Promise<EnglishDictResult> {
    return lookupEnglishDictionary(this.fetchFn, this.dictCache, rawWord);
  }

  calculateAge(birthDate: Date, now: Date = new Date()): AgeResult {
    return calculateAgeLogic(birthDate, now);
  }

  calculateBmi(weightKg: number, heightCm: number): BmiResult {
    return calculateBmiLogic(weightKg, heightCm);
  }

  getWorldClocks(query?: string, now: Date = new Date()): { label: string; timeText: string }[] {
    return getWorldClocksList(query, now);
  }

  convertUnit(value: number, rawFrom: string, rawTo: string): { result: number; group: string } {
    return convertUnitLogic(value, rawFrom, rawTo);
  }

  encodeMorse(text: string): string {
    return encodeMorseText(text);
  }

  decodeMorse(morse: string): string {
    return decodeMorseText(morse);
  }

  encodeBinary(text: string): string {
    return encodeBinaryText(text);
  }

  decodeBinary(binary: string): string {
    return decodeBinaryText(binary);
  }

  hashText(rawAlgo: string, text: string): { algo: string; digest: string } {
    return hashTextValue(rawAlgo, text);
  }

  generatePassword(length = 16): string {
    return generatePasswordText(length);
  }

  generateUuid(): string {
    return randomUUID();
  }

  shuffleItems<T>(items: readonly T[]): T[] {
    return shuffleArrayItems(items);
  }

  async renderColorPreview(rawHex: string): Promise<ColorPreviewResult> {
    return renderColorPreviewImage(rawHex);
  }
}

export const dailyUtilityService = new DailyUtilityService();
