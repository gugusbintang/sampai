import {
  buildClaim,
  expiresAt,
  getHeldPayment,
  horizon,
  loadSource,
  MIN_AMOUNT,
  resolve,
  SampaiError,
  submitAndConfirm,
  toStroops,
  verifyClaim,
} from "@/lib/sampai";
import { channelKeypairs, getClaimDesk, getSponsor, LEASE_MARGIN_MS } from "./channels";
import { assertSponsorReady } from "./funds";
import { unlessConfirmed } from "./settled";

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

export const submitClaim = (xdr: string): Promise<string> =>
  unlessConfirmed(xdr, async () => {
    const sponsor = getSponsor();
    const channels = channelKeypairs(sponsor);
    const claim = verifyClaim(xdr, sponsor.publicKey(), channels.map((key) => key.publicKey()));
    const { transaction, balanceId } = claim;

    await getPaymentFor(balanceId, claim.recipient);
    if (!getClaimDesk().holds(balanceId, claim.channel)) {
      throw new SampaiError("EXPIRED", "This claim expired. Please try again.", true);
    }
    await assertSponsorReady();

    transaction.sign(channels.find((key) => key.publicKey() === claim.channel)!);
    if (claim.needsTrustline) transaction.sign(sponsor);
    const hash = await submitAndConfirm(horizon, transaction);
    getClaimDesk().close(balanceId);
    return hash;
  });
