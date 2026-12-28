import { randomUUID } from "node:crypto";
import {
  assertValidAmount,
  buildSendOn,
  expiresAt,
  findUsdcTrustline,
  hashOf,
  horizon,
  isConfirmed,
  loadSource,
  readOrNull,
  resolve,
  SampaiError,
  submitAndConfirm,
  toStroops,
  verifySendOn,
} from "@/lib/sampai";
import { channelKeypairs, getClaimDesk, getSponsor, LEASE_MARGIN_MS } from "./channels";
import { assertSponsorReady } from "./funds";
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
  const key = `send-on:${randomUUID()}`;
  const maxTime = expiresAt();
  const desk = getClaimDesk();
  const channel = desk.open(ip, key, maxTime * 1000 + LEASE_MARGIN_MS);
  const transaction = buildSendOn({ channel: await loadSource(horizon, channel), from, to, amount, maxTime });
  desk.recordIssued(key, hashOf(transaction));
  return transaction.toXDR();
}

export const submitSendOn = (xdr: string): Promise<string> =>
  unlessConfirmed(xdr, async () => {
    const channels = channelKeypairs(getSponsor());
    const { transaction, channel } = verifySendOn(xdr, channels.map((key) => key.publicKey()));
    const desk = getClaimDesk();
    const lease = desk.findByChannel(channel);
    if (lease?.issuedHash !== hashOf(transaction)) {
      if (await isConfirmed(horizon, hashOf(transaction))) return hashOf(transaction);
      if (lease) {
        throw new SampaiError("BAD_TRANSACTION", "This transaction was changed. The sponsor will not sign it.");
      }
      // The server lost track of this payment, for example after a restart. It may still arrive.
      throw new SampaiError("PENDING", "We are still checking this payment. Please try again in two minutes.", true);
    }
    await assertSponsorReady();

    transaction.sign(channels.find((key) => key.publicKey() === channel)!);
    const hash = await submitAndConfirm(horizon, transaction);
    desk.close(lease!.key);
    return hash;
  });
