import { randomUUID } from "node:crypto";
import {
  assertValidAmount,
  buildSendOn,
  findUsdcTrustline,
  hashOf,
  horizon,
  isConfirmed,
  readOrNull,
  resolve,
  SampaiError,
  toStroops,
  verifySendOn,
} from "@/lib/sampai";
import { channelKeypairs, getClaimDesk, getSponsor } from "./channels";
import { assertSponsorReady } from "./funds";
import { issue, submitIssued } from "./issue";
import { unlessConfirmed } from "./settled";

async function assertHasUsdc(address: string, amount: string): Promise<void> {
  const account = await readOrNull(() => horizon.loadAccount(address));
  const trustline = account && findUsdcTrustline(account);
  const available = trustline ? toStroops(trustline.balance) - toStroops(trustline.selling_liabilities) : 0n;
  if (available < toStroops(amount)) {
    throw new SampaiError("NOT_ENOUGH", "There is not enough USDC in this wallet.");
  }
}

/** Prepares an unsigned payment. The owner of the USDC signs first, the channel only in `submitSendOn`. */
export async function prepareSendOn(ip: string, from: string, to: string, amount: string): Promise<string> {
  assertValidAmount(amount);
  if (from === to) throw new SampaiError("SELF_SEND", "You cannot send to your own address.");
  const resolution = await resolve(horizon, to, amount);
  if (resolution.status === "UNSUPPORTED") throw new SampaiError("UNSUPPORTED", resolution.reason);
  if (resolution.status !== "READY") {
    throw new SampaiError(
      "NOT_READY",
      "This address can't receive USDC yet. Sending on works only to ready accounts for now.",
    );
  }
  await Promise.all([assertHasUsdc(from, amount), assertSponsorReady()]);

  // A fresh key each time, so repeated payments from one address all count towards the IP limit.
  return issue(ip, `send-on:${randomUUID()}`, (channel, maxTime) =>
    buildSendOn({ channel, from, to, amount, maxTime }),
  );
}

export const submitSendOn = (xdr: string): Promise<string> =>
  unlessConfirmed(xdr, async () => {
    const channels = channelKeypairs(getSponsor());
    const { transaction, channel } = verifySendOn(xdr, channels.map((key) => key.publicKey()));
    const hash = hashOf(transaction);
    const issued = getClaimDesk().findIssued(hash);
    if (!issued) {
      if (await isConfirmed(horizon, hash)) return hash;
      // We never handed this out, or we lost track of it after a restart. In that case it may still arrive.
      throw new SampaiError("PENDING", "We are still checking this payment. Please try again in two minutes.", true);
    }
    await assertSponsorReady();
    return submitIssued(issued, transaction, [channels.find((key) => key.publicKey() === channel)!]);
  });
