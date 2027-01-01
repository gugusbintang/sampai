import {
  buildClaim,
  getHeldPayment,
  hashOf,
  horizon,
  MIN_AMOUNT,
  resolve,
  SampaiError,
  toStroops,
  verifyClaim,
} from "@/lib/sampai";
import { channelKeypairs, getClaimDesk, getSponsor } from "./channels";
import { assertSponsorReady } from "./funds";
import { issue, submitIssued } from "./issue";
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

  return issue(ip, balanceId, (channel, maxTime) =>
    buildClaim({
      channel,
      sponsor: getSponsor().publicKey(),
      recipient,
      balanceId,
      needsAccount: resolution.status === "NO_ACCOUNT",
      needsTrustline: resolution.status !== "READY",
      maxTime,
    }),
  );
}

export const submitClaim = (xdr: string): Promise<string> =>
  unlessConfirmed(xdr, async () => {
    const sponsor = getSponsor();
    const channels = channelKeypairs(sponsor);
    const claim = verifyClaim(xdr, sponsor.publicKey(), channels.map((key) => key.publicKey()));
    await getPaymentFor(claim.balanceId, claim.recipient);
    const issued = getClaimDesk().findIssued(hashOf(claim.transaction));
    if (!issued) throw new SampaiError("EXPIRED", "This claim expired. Please try again.", true);
    await assertSponsorReady();

    const channel = channels.find((key) => key.publicKey() === claim.channel)!;
    return submitIssued(issued, claim.transaction, claim.needsTrustline ? [channel, sponsor] : [channel]);
  });
