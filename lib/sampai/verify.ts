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

/** Allows for a device clock that runs up to a minute behind. */
const MAX_CLOCK_SKEW_SECONDS = 60;

/**
 * Checks a transaction from the server before its owner signs it, so a hacked server cannot slip in
 * something else. `rebuild` makes the same transaction from what the owner sees on the screen.
 */
function assertExpected(
  submitted: Transaction,
  owner: string,
  rebuild: (channel: Account, maxTime: number) => Transaction,
): void {
  const maxTime = maxTimeOf(submitted);
  const latest = Math.floor(Date.now() / 1000) + TX_LIFETIME_SECONDS + MAX_CLOCK_SKEW_SECONDS;
  let isExpected = false;
  try {
    const channel = new Account(submitted.source, (BigInt(submitted.sequence) - 1n).toString());
    isExpected =
      submitted.source !== owner &&
      maxTime > 0 &&
      maxTime <= latest &&
      hashOf(submitted) === hashOf(rebuild(channel, maxTime));
  } catch {
    // Values that our own builder does not accept cannot come from our own server.
  }
  if (!isExpected) {
    throw new SampaiError("MISMATCH", "This request doesn't match your payment. Nothing was signed.");
  }
}

export function assertClaimIsExpected(
  submitted: Transaction,
  { recipient, balanceId }: { recipient: string; balanceId: string },
): void {
  const has = (type: string) => submitted.operations.some((operation) => operation.type === type);
  assertExpected(submitted, recipient, (channel, maxTime) => {
    const needsTrustline = has("changeTrust");
    const sponsor = needsTrustline ? (submitted.operations[0].source ?? "") : channel.accountId();
    // A muxed address (M...) could hide that the recipient is paying for their own account.
    if (sponsor === recipient || !StrKey.isValidEd25519PublicKey(sponsor)) throw reject("Unexpected sponsor.");
    return buildClaim({
      channel,
      sponsor,
      recipient,
      balanceId,
      needsAccount: has("createAccount"),
      needsTrustline,
      maxTime,
    });
  });
}

export function assertSendOnIsExpected(
  submitted: Transaction,
  payment: { from: string; to: string; amount: string },
): void {
  assertExpected(submitted, payment.from, (channel, maxTime) => buildSendOn({ channel, ...payment, maxTime }));
}
