import { Account, Claimant, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { assertValidAmount } from "./amount";
import { SampaiError } from "./errors";
import { FEE_PER_OPERATION, NETWORK_PASSPHRASE, TX_LIFETIME_SECONDS, USDC } from "./network";

export const expiresAt = () => Math.floor(Date.now() / 1000) + TX_LIFETIME_SECONDS;

const startTransaction = (source: Account, maxTime: number) =>
  new TransactionBuilder(source, {
    fee: String(FEE_PER_OPERATION),
    networkPassphrase: NETWORK_PASSPHRASE,
    timebounds: { minTime: 0, maxTime },
  });

export type SendParams = {
  sender: Account;
  recipient: string;
  amount: string;
  /** READY pays directly. The other two hold the money until the recipient claims it. */
  status: "READY" | "NO_ACCOUNT" | "NO_TRUSTLINE";
  reclaimSeconds: number;
};

export function buildSend({ sender, recipient, amount, status, reclaimSeconds }: SendParams): Transaction {
  assertValidAmount(amount);
  if (sender.accountId() === recipient) {
    throw new SampaiError("SELF_SEND", "You cannot send to your own address.");
  }
  const operation =
    status === "READY"
      ? Operation.payment({ destination: recipient, asset: USDC, amount })
      : Operation.createClaimableBalance({
          asset: USDC,
          amount,
          claimants: [
            new Claimant(recipient, Claimant.predicateUnconditional()),
            new Claimant(
              sender.accountId(),
              Claimant.predicateNot(Claimant.predicateBeforeRelativeTime(String(reclaimSeconds))),
            ),
          ],
        });
  return startTransaction(sender, expiresAt()).addOperation(operation).build();
}

export type ClaimParams = {
  /** Supplies the sequence number and pays the network fee, so parallel claims never collide. */
  channel: Account;
  /** Locks the XLM reserve for the recipient's new account and trustline. */
  sponsor: string;
  recipient: string;
  balanceId: string;
  needsAccount: boolean;
  needsTrustline: boolean;
  maxTime: number;
};

export function buildClaim(params: ClaimParams): Transaction {
  const { channel, sponsor, recipient, balanceId, needsAccount, needsTrustline, maxTime } = params;
  const builder = startTransaction(channel, maxTime);
  if (needsTrustline) {
    builder.addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: recipient, source: sponsor }));
    if (needsAccount) {
      builder.addOperation(
        Operation.createAccount({ destination: recipient, startingBalance: "0", source: sponsor }),
      );
    }
    builder
      .addOperation(Operation.changeTrust({ asset: USDC, source: recipient }))
      .addOperation(Operation.endSponsoringFutureReserves({ source: recipient }));
  }
  return builder.addOperation(Operation.claimClaimableBalance({ balanceId, source: recipient })).build();
}

export type SendOnParams = {
  /** Supplies the sequence number and pays the network fee. It never supplies USDC. */
  channel: Account;
  from: string;
  to: string;
  amount: string;
  maxTime: number;
};

/** A direct USDC payment for a sender who has no XLM for the network fee. */
export function buildSendOn({ channel, from, to, amount, maxTime }: SendOnParams): Transaction {
  assertValidAmount(amount);
  return startTransaction(channel, maxTime)
    .addOperation(Operation.payment({ destination: to, asset: USDC, amount, source: from }))
    .build();
}

export function buildReclaim(sender: Account, balanceId: string): Transaction {
  return startTransaction(sender, expiresAt())
    .addOperation(Operation.claimClaimableBalance({ balanceId }))
    .build();
}
