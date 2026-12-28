import { horizon, SampaiError } from "@/lib/sampai";
import { getSponsor } from "./channels";

const MIN_SPONSOR_XLM = 50;
const BASE_RESERVE_XLM = 0.5;

/** XLM the sponsor can still spend, after the reserves it already has locked. */
async function sponsorAvailableXlm(address: string): Promise<number> {
  const account = await horizon.loadAccount(address);
  const native = account.balances.find((line) => line.asset_type === "native");
  const entries = 2 + account.subentry_count + account.num_sponsoring - account.num_sponsored;
  return Number(native?.balance ?? 0) - entries * BASE_RESERVE_XLM;
}

export async function isSponsorReady(): Promise<boolean> {
  try {
    return (await sponsorAvailableXlm(getSponsor().publicKey())) >= MIN_SPONSOR_XLM;
  } catch {
    return false;
  }
}

export async function assertSponsorReady(): Promise<void> {
  const available = await sponsorAvailableXlm(getSponsor().publicKey()).catch(() => {
    throw new SampaiError("NETWORK", "Could not reach the Stellar network. Please try again.", true);
  });
  if (available < MIN_SPONSOR_XLM) {
    throw new SampaiError("SPONSOR_LOW", "Sponsor is out of funds. Your USDC is still safe.");
  }
}
