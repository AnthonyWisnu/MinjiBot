import { randomUUID } from "node:crypto";
import { InvalidAmountError } from "../../../types/memberEconomy";
import { MAX_SAFE_ECONOMY_INT } from "../../../utils/currency";

export { MAX_SAFE_ECONOMY_INT };

export function validatePositiveAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_SAFE_ECONOMY_INT) {
    throw new InvalidAmountError(
      `Jumlah harus berupa bilangan bulat positif (maksimal ${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")})`,
    );
  }
}

export function validateNonNegativeAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_SAFE_ECONOMY_INT) {
    throw new InvalidAmountError(
      `Jumlah harus berupa bilangan bulat non-negatif (maksimal ${MAX_SAFE_ECONOMY_INT.toLocaleString("id-ID")})`,
    );
  }
}

// Generates a unique correlation ID for multi-step operations.
export function generateCorrelationId(): string {
  return randomUUID();
}
