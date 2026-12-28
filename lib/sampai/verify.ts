import { Account, Keypair, StrKey, Transaction } from "@stellar/stellar-sdk";
import { SampaiError } from "./errors";
import { NETWORK_PASSPHRASE, TX_LIFETIME_SECONDS } from "./network";
import { buildClaim, buildSendOn } from "./transactions";

export type VerifiedClaim = {
  /** A clean copy carrying only the recipient's signature, ready for the sponsor to sign. */
  transaction: Transaction;
  channel: string;
  recipient: string;
  balanceId: string;
  needsAccount: boolean;
  needsTrustline: boolean;
};

export type VerifiedSendOn = {
  /** A clean copy carrying only the sender's signature, ready for the channel to sign. */
  transaction: Transaction;
  channel: string;
};

const reject = (message: string) => new SampaiError("BAD_TRANSACTION", message);

export function parseTransaction(xdr: string): Transaction {
  try {
    return new Transaction(xdr, NETWORK_PASSPHRASE);
  } catch {
    throw reject("This is not a valid transaction.");
  }
}

export const hashOf = (transaction: Transaction) => Buffer.from(transaction.hash()).toString("hex");

export const maxTimeOf = (transaction: Transaction) => Number(transaction.timeBounds?.maxTime ?? 0);

/** Checks the source and lifetime, and returns what is needed to build the same transaction again. */
function readEnvelope(submitted: Transaction, channels: readonly string[]) {
  if (!channels.includes(submitted.source)) throw reject("Unexpected transaction source.");
  const now = Math.floor(Date.now() / 1000);
  const maxTime = maxTimeOf(submitted);
  if (maxTime <= now) throw new SampaiError("EXPIRED", "This request expired. Please try again.", true);
  if (maxTime > now + TX_LIFETIME_SECONDS) throw reject("This transaction is valid for too long.");
  return { maxTime, channel: new Account(submitted.source, (BigInt(submitted.sequence) - 1n).toString()) };
}

/**
 * Accepts only a transaction that our own builder could have produced.
 *
 * Instead of checking fields one by one, the caller rebuilds the transaction from the few values that
 * may vary and we compare hashes. Any extra operation, other asset, other source or higher fee changes
 * the hash, so nothing can be forgotten here.
 */
function acceptIfIdentical(submitted: Transaction, rebuilt: Transaction, signer: string): Transaction {
  if (hashOf(submitted) !== hashOf(rebuilt)) {
    throw reject("This transaction was changed. The sponsor will not sign it.");
  }
  const key = Keypair.fromPublicKey(signer);
  const signature = submitted.signatures.find((candidate) => {
    try {
      return key.verify(rebuilt.hash(), candidate.signature.value);
    } catch {
      return false;
    }
  });
  if (!signature) throw new SampaiError("NOT_SIGNED", "The owner of this account has not signed.");
  rebuilt.addDecoratedSignature(signature);
  return rebuilt;
}

export function verifyClaim(xdr: string, sponsor: string, channels: readonly string[]): VerifiedClaim {
  const submitted = parseTransaction(xdr);
  const claim = submitted.operations.at(-1);
  if (claim?.type !== "claimClaimableBalance" || !StrKey.isValidEd25519PublicKey(claim.source ?? "")) {
    throw reject("This is not a claim.");
  }
  const variable = {
    recipient: claim.source!,
    balanceId: claim.balanceId,
    needsAccount: submitted.operations.some((operation) => operation.type === "createAccount"),
    needsTrustline: submitted.operations.some((operation) => operation.type === "changeTrust"),
  };
  const rebuilt = buildClaim({ ...variable, sponsor, ...readEnvelope(submitted, channels) });
  return {
    ...variable,
    transaction: acceptIfIdentical(submitted, rebuilt, variable.recipient),
    channel: submitted.source,
  };
}

export function verifySendOn(xdr: string, channels: readonly string[]): VerifiedSendOn {
  const submitted = parseTransaction(xdr);
  const payment = submitted.operations[0];
  if (payment?.type !== "payment" || !StrKey.isValidEd25519PublicKey(payment.source ?? "")) {
    throw reject("This is not a payment.");
  }
  const { source, destination, amount } = payment;
  const rebuilt = buildSendOn({ from: source!, to: destination, amount, ...readEnvelope(submitted, channels) });
  return { transaction: acceptIfIdentical(submitted, rebuilt, source!), channel: submitted.source };
}
