import { Account, Keypair, Transaction } from "@stellar/stellar-sdk";
import { SampaiError } from "./errors";
import { NETWORK_PASSPHRASE, TX_LIFETIME_SECONDS } from "./network";
import { buildClaim } from "./transactions";

export type VerifiedClaim = {
  /** A clean copy carrying only the recipient's signature, ready for the sponsor to sign. */
  transaction: Transaction;
  channel: string;
  recipient: string;
  balanceId: string;
  needsAccount: boolean;
  needsTrustline: boolean;
};

const reject = (message: string) => new SampaiError("BAD_TRANSACTION", message);

/**
 * Accepts only a transaction that `buildClaim` itself could have produced.
 *
 * Instead of checking fields one by one, it rebuilds the transaction from the few values that may
 * vary and compares hashes. Any extra operation, other asset, other source or higher fee changes
 * the hash, so nothing can be forgotten here.
 */
export function verifyClaim(xdr: string, sponsor: string, channels: readonly string[]): VerifiedClaim {
  let submitted: Transaction;
  try {
    submitted = new Transaction(xdr, NETWORK_PASSPHRASE);
  } catch {
    throw reject("This is not a valid transaction.");
  }

  const claim = submitted.operations.at(-1);
  if (claim?.type !== "claimClaimableBalance" || !claim.source) throw reject("This is not a claim.");
  if (!channels.includes(submitted.source)) throw reject("Unexpected transaction source.");

  const now = Math.floor(Date.now() / 1000);
  const maxTime = Number(submitted.timeBounds?.maxTime ?? 0);
  if (maxTime <= now) throw new SampaiError("EXPIRED", "This claim expired. Please try again.", true);
  if (maxTime > now + TX_LIFETIME_SECONDS) throw reject("This transaction is valid for too long.");

  const variable = {
    recipient: claim.source,
    balanceId: claim.balanceId,
    needsAccount: submitted.operations.some((operation) => operation.type === "createAccount"),
    needsTrustline: submitted.operations.some((operation) => operation.type === "changeTrust"),
  };
  const transaction = buildClaim({
    ...variable,
    sponsor,
    maxTime,
    channel: new Account(submitted.source, (BigInt(submitted.sequence) - 1n).toString()),
  });
  const hash = transaction.hash();
  if (!Buffer.from(hash).equals(Buffer.from(submitted.hash()))) {
    throw reject("This transaction was changed. The sponsor will not sign it.");
  }

  const recipientKey = Keypair.fromPublicKey(variable.recipient);
  const signature = submitted.signatures.find((candidate) => {
    try {
      return recipientKey.verify(hash, candidate.signature.value);
    } catch {
      return false;
    }
  });
  if (!signature) throw new SampaiError("NOT_SIGNED", "The recipient has not signed this claim.");
  transaction.addDecoratedSignature(signature);
  return { ...variable, transaction, channel: submitted.source };
}
