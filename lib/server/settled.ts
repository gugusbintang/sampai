import { hashOf, horizon, isConfirmed, maxTimeOf, parseTransaction, SampaiError } from "@/lib/sampai";

/** Time the ledger may need to publish a transaction that made it in just before it expired. */
const SETTLE_MS = 10_000;

/**
 * Runs `submit`, but never reports "expired" or "gone" for a transaction that already succeeded.
 * A lost connection makes people send the same request again, and a wrong "expired" would make them
 * pay twice.
 */
export async function unlessConfirmed(xdr: string, submit: () => Promise<string>): Promise<string> {
  try {
    return await submit();
  } catch (error) {
    if (!(error instanceof SampaiError) || !["EXPIRED", "GONE"].includes(error.code)) throw error;
    const transaction = parseTransaction(xdr);
    const sinceExpiry = Date.now() - maxTimeOf(transaction) * 1000;
    if (sinceExpiry >= 0 && sinceExpiry < SETTLE_MS) {
      await new Promise((done) => setTimeout(done, SETTLE_MS - sinceExpiry));
    }
    const confirmed = await isConfirmed(horizon, hashOf(transaction)).catch((failure) => {
      if (failure instanceof SampaiError) throw failure;
      throw new SampaiError("NETWORK", "Could not reach the Stellar network. Please try again.", true);
    });
    if (confirmed) return hashOf(transaction);
    throw error;
  }
}
