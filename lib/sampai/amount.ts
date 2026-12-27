import { SampaiError } from "./errors";
import { MIN_AMOUNT } from "./network";

const MAX_STROOPS = 2n ** 63n - 1n;

/** Stellar amounts have 7 decimals. Integers avoid floating point rounding on money. */
export function toStroops(amount: string): bigint {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole + fraction.padEnd(7, "0"));
}

export function assertValidAmount(amount: string): void {
  if (!/^\d+(\.\d{1,7})?$/.test(amount) || toStroops(amount) > MAX_STROOPS) {
    throw new SampaiError("BAD_AMOUNT", "Enter an amount such as 10 or 10.50.");
  }
  if (toStroops(amount) < toStroops(MIN_AMOUNT)) {
    throw new SampaiError("BAD_AMOUNT", `The minimum is ${MIN_AMOUNT} USDC.`);
  }
}

/** "10.0000000" becomes "10", "1.5000000" becomes "1.5". */
export const formatAmount = (amount: string) =>
  amount.includes(".") ? amount.replace(/\.?0+$/, "") : amount;
