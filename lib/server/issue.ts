import type { Account, Keypair, Transaction } from "@stellar/stellar-sdk";
import { expiresAt, hashOf, horizon, isConfirmed, loadSource, SampaiError, submitAndConfirm } from "@/lib/sampai";
import { getClaimDesk, type Issued } from "./channels";

/** How long the ledger's public record may lag behind a transaction that succeeded. */
const LEDGER_LAG_MS = 10_000;
const LEDGER_POLL_MS = 2_000;

/** Builds an unsigned transaction on one of our channels and remembers exactly what we handed out. */
export async function issue(
  ip: string,
  key: string,
  build: (channel: Account, maxTime: number) => Transaction,
): Promise<string> {
  const maxTime = expiresAt();
  const desk = getClaimDesk();
  const request = desk.open(ip, key, maxTime * 1000);
  try {
    const transaction = build(await loadSource(horizon, request.channel), maxTime);
    request.hash = hashOf(transaction);
    return transaction.toXDR();
  } catch (error) {
    desk.close(request);
    throw error;
  }
}

/** The channel moved on. Either this transaction did it, or another one did and ours can never run. */
async function findResultOrStale(hash: string): Promise<string> {
  const deadline = Date.now() + LEDGER_LAG_MS;
  for (;;) {
    const confirmed = await isConfirmed(horizon, hash).catch((error) => {
      if (error instanceof SampaiError) throw error;
      return null;
    });
    if (confirmed) return hash;
    if (Date.now() >= deadline) {
      if (confirmed === false) {
        throw new SampaiError("STALE", "Someone else went first. No money moved. Please sign again.", true);
      }
      throw new SampaiError("NETWORK", "Could not reach the Stellar network. Please try again.", true);
    }
    await new Promise((done) => setTimeout(done, LEDGER_POLL_MS));
  }
}

/** Adds our signatures and submits. The owner's signature must already be checked. */
export function submitIssued(issued: Issued, transaction: Transaction, signers: Keypair[]): Promise<string> {
  const desk = getClaimDesk();
  const hash = hashOf(transaction);
  return desk.submitAlone(issued.channel, hash, async () => {
    try {
      const channel = await loadSource(horizon, issued.channel);
      const isUsed = BigInt(channel.sequenceNumber()) >= BigInt(transaction.sequence);
      if (!isUsed) transaction.sign(...signers);
      const result = isUsed
        ? await findResultOrStale(hash)
        : await submitAndConfirm(horizon, transaction).catch((error) => {
            if (error instanceof SampaiError && error.code === "tx_bad_seq") return findResultOrStale(hash);
            throw error;
          });
      desk.close(issued);
      return result;
    } catch (error) {
      if (error instanceof SampaiError && error.code === "STALE") desk.close(issued);
      throw error;
    }
  });
}
