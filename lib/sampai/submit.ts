import { Horizon, Transaction } from "@stellar/stellar-sdk";
import { httpStatus, resultCodes, SampaiError } from "./errors";

const MESSAGES: Record<string, string> = {
  op_underfunded: "There is not enough USDC in this wallet.",
  op_src_no_trust: "This wallet does not hold USDC yet.",
  op_low_reserve: "This wallet needs about 1 more XLM, which is locked until the payment is claimed or returned.",
  op_does_not_exist: "Already claimed or returned",
  op_cannot_claim: "This payment cannot be taken back yet.",
  op_no_trust: "This account no longer accepts USDC. Turn USDC on and try again.",
  op_no_destination: "The recipient's account no longer exists.",
  op_line_full: "This account has reached its USDC limit.",
  op_already_exists: "The account changed in the meantime. Please try again.",
  tx_insufficient_balance: "This wallet does not have enough XLM for the network fee.",
  tx_bad_seq: "Another transaction went first. Please try again.",
  tx_too_late: "This took too long and expired. No money moved. Please try again.",
  tx_bad_auth: "The signature does not match this account.",
};

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const rejected = (codes: string[]) => {
  const known = codes.findLast((code) => MESSAGES[code]);
  return new SampaiError(
    known ?? "TX_FAILED",
    known ? MESSAGES[known] : `The network rejected this transaction (${codes.join(", ")}).`,
  );
};

/** True if the transaction succeeded, false if the ledger has no record of it. Throws if it failed. */
export async function isConfirmed(server: Horizon.Server, hash: string): Promise<boolean> {
  try {
    const record = await server.transactions().transaction(hash).call();
    if (!record.successful) throw rejected([]);
    return true;
  } catch (error) {
    if (httpStatus(error) === 404) return false;
    throw error;
  }
}

/**
 * Submits a signed transaction and returns its hash once the ledger confirms it.
 *
 * A timeout does not mean failure. If the outcome is unknown, this follows the same hash until the
 * transaction expires, so the caller never pays twice by building a new one too early.
 */
export async function submitAndConfirm(server: Horizon.Server, transaction: Transaction): Promise<string> {
  const hash = Buffer.from(transaction.hash()).toString("hex");
  try {
    await server.submitTransaction(transaction);
    return hash;
  } catch (error) {
    const codes = resultCodes(error);
    // A repeat of a transaction that already succeeded is reported as a bad sequence number.
    if (codes && !codes.includes("tx_bad_seq")) throw rejected(codes);
    if (codes) {
      if (await isConfirmed(server, hash)) return hash;
      throw rejected(codes);
    }
  }

  const deadline = Number(transaction.timeBounds?.maxTime ?? 0) * 1000 + 10_000;
  while (Date.now() < deadline) {
    await wait(3000);
    try {
      if (await isConfirmed(server, hash)) return hash;
    } catch (error) {
      if (error instanceof SampaiError) throw error;
      // Horizon is still unreachable, so the outcome is still unknown. Keep following the hash.
    }
  }
  if (await isConfirmed(server, hash).catch(() => null) === false) throw rejected(["tx_too_late"]);
  throw new SampaiError(
    "UNKNOWN_RESULT",
    `We could not confirm the result. Check this transaction before trying again: ${hash}`,
  );
}
