import {
  buildClaim,
  expiresAt,
  getHeldPayment,
  horizon,
  isConfirmed,
  loadSource,
  MIN_AMOUNT,
  resolve,
  SampaiError,
  submitAndConfirm,
  toStroops,
  verifyClaim,
} from "@/lib/sampai";
import { channelKeypairs, getClaimDesk, getSponsor } from "./channels";

const MIN_SPONSOR_XLM = 50;
const BASE_RESERVE_XLM = 0.5;
/** Extra time before a channel is reused, in case ledger and server clocks differ. */
const LEASE_MARGIN_MS = 15_000;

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

async function assertSponsorReady(): Promise<void> {
  const available = await sponsorAvailableXlm(getSponsor().publicKey()).catch(() => {
    throw new SampaiError("NETWORK", "Could not reach the Stellar network. Please try again.", true);
  });
  if (available < MIN_SPONSOR_XLM) {
    throw new SampaiError("SPONSOR_LOW", "Sponsor is out of funds. Your USDC is still safe.");
  }
}

async function getPaymentFor(balanceId: string, recipient: string) {
  const payment = await getHeldPayment(horizon, balanceId);
  if (payment.recipient !== recipient) {
    throw new SampaiError("WRONG_WALLET", "This payment is for a different address");
  }
  if (toStroops(payment.amount) < toStroops(MIN_AMOUNT)) {
    throw new SampaiError("BAD_AMOUNT", `The minimum is ${MIN_AMOUNT} USDC.`);
  }
  return payment;
}

/** Prepares an unsigned claim. The recipient signs it first, the sponsor only in `submitClaim`. */
export async function prepareClaim(ip: string, balanceId: string, recipient: string): Promise<string> {
  const payment = await getPaymentFor(balanceId, recipient);
  const [resolution] = await Promise.all([resolve(horizon, recipient, payment.amount), assertSponsorReady()]);
  if (resolution.status === "UNSUPPORTED") throw new SampaiError("UNSUPPORTED", resolution.reason);

  const maxTime = expiresAt();
  const channel = getClaimDesk().open(ip, balanceId, maxTime * 1000 + LEASE_MARGIN_MS);
  return buildClaim({
    channel: await loadSource(horizon, channel),
    sponsor: getSponsor().publicKey(),
    recipient,
    balanceId,
    needsAccount: resolution.status === "NO_ACCOUNT",
    needsTrustline: resolution.status !== "READY",
    maxTime,
  }).toXDR();
}

export async function submitClaim(xdr: string): Promise<string> {
  const sponsor = getSponsor();
  const channels = channelKeypairs(sponsor);
  const claim = verifyClaim(xdr, sponsor.publicKey(), channels.map((key) => key.publicKey()));
  const { transaction, balanceId, recipient } = claim;

  try {
    await getPaymentFor(balanceId, recipient);
  } catch (error) {
    // The money is gone. If this very transaction took it, a repeated request is still a success.
    const hash = Buffer.from(transaction.hash()).toString("hex");
    if (error instanceof SampaiError && error.code === "GONE" && (await isConfirmed(horizon, hash))) return hash;
    throw error;
  }
  if (!getClaimDesk().holds(balanceId, claim.channel)) {
    throw new SampaiError("EXPIRED", "This claim expired. Please try again.", true);
  }
  await assertSponsorReady();

  transaction.sign(channels.find((key) => key.publicKey() === claim.channel)!);
  if (claim.needsTrustline) transaction.sign(sponsor);
  const hash = await submitAndConfirm(horizon, transaction);
  getClaimDesk().close(balanceId);
  return hash;
}
