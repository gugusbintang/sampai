import { Keypair, Transaction } from "@stellar/stellar-sdk";
import {
  buildClaim,
  buildSend,
  createUsdcHolder,
  expiresAt,
  findUsdcTrustline,
  horizon,
  loadSource,
  resolve,
  submitAndConfirm,
} from "@/lib/sampai";

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function newSender() {
  const keypair = Keypair.random();
  await createUsdcHolder(horizon, keypair, "10");
  return keypair;
}

export async function balances(address: string) {
  const account = await horizon.loadAccount(address);
  return {
    usdc: findUsdcTrustline(account)?.balance,
    xlm: account.balances.find((line) => line.asset_type === "native")!.balance,
    sponsored: account.num_sponsored,
    sponsoring: account.num_sponsoring,
  };
}

export async function signAndSubmit(transaction: Transaction, ...signers: Keypair[]) {
  transaction.sign(...signers);
  return submitAndConfirm(horizon, transaction);
}

export async function send(sender: Keypair, recipient: string, amount = "2", reclaimSeconds = 604_800) {
  const resolution = await resolve(horizon, recipient, amount);
  if (resolution.status === "UNSUPPORTED") throw new Error(resolution.reason);
  const account = await loadSource(horizon, sender.publicKey());
  const transaction = buildSend({
    sender: account,
    recipient,
    amount,
    status: resolution.status,
    reclaimSeconds,
  });
  const hash = await signAndSubmit(transaction, sender);
  const held = resolution.status !== "READY";
  return { hash, status: resolution.status, balanceId: held ? transaction.getClaimableBalanceId(0) : "" };
}

/** A recipient who just claimed 5 USDC: an account that holds USDC and 0 XLM. */
export async function newClaimedRecipient(sender: Keypair, claimWith: (held: string, to: Keypair) => Promise<string>) {
  const recipient = Keypair.random();
  const held = await send(sender, recipient.publicKey(), "5");
  const claimHash = await claimWith(held.balanceId, recipient);
  return { recipient, held, claimHash };
}

/** Claims at library level, with one key acting as both sponsor and channel. */
export async function claim(sponsor: Keypair, recipient: Keypair, balanceId: string) {
  const { status } = await resolve(horizon, recipient.publicKey(), "1");
  const transaction = buildClaim({
    channel: await loadSource(horizon, sponsor.publicKey()),
    sponsor: sponsor.publicKey(),
    recipient: recipient.publicKey(),
    balanceId,
    needsAccount: status === "NO_ACCOUNT",
    needsTrustline: status !== "READY",
    maxTime: expiresAt(),
  });
  return signAndSubmit(transaction, recipient, sponsor);
}
