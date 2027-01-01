import { Horizon } from "@stellar/stellar-sdk";
import { readOrNull, SampaiError } from "./errors";
import { USDC } from "./network";

export type HeldPayment = {
  id: string;
  amount: string;
  sender: string;
  recipient: string;
  /** Unix time in milliseconds after which the sender may take the money back. */
  reclaimableAt: number;
};

type BalanceRecord = Pick<
  Horizon.ServerApi.ClaimableBalanceRecord,
  "id" | "asset" | "amount" | "sponsor" | "claimants"
>;

/** Returns null for claimable balances that were not made by `buildSend`. */
export function parseHeldPayment(record: BalanceRecord): HeldPayment | null {
  if (record.asset !== USDC.toString() || record.claimants.length !== 2) return null;
  const recipient = record.claimants.find((claimant) => claimant.predicate.unconditional);
  const sender = record.claimants.find((claimant) => claimant.destination === record.sponsor);
  const reclaimAt = (sender?.predicate.not as { abs_before_epoch?: string } | undefined)?.abs_before_epoch;
  if (!recipient || !sender || !reclaimAt) return null;
  return {
    id: record.id,
    amount: record.amount,
    sender: sender.destination,
    recipient: recipient.destination,
    reclaimableAt: Number(reclaimAt) * 1000,
  };
}

export async function getHeldPayment(server: Horizon.Server, balanceId: string): Promise<HeldPayment> {
  if (!/^0{8}[0-9a-f]{64}$/.test(balanceId)) {
    throw new SampaiError("BAD_LINK", "This claim link is not valid.");
  }
  const record = await readOrNull(() => server.claimableBalances().claimableBalance(balanceId).call());
  if (!record) throw new SampaiError("GONE", "Already claimed or returned");
  const payment = parseHeldPayment(record);
  if (!payment) throw new SampaiError("BAD_LINK", "This payment was not made with Sampai.");
  return payment;
}

export type PastPayment = { sender: string; recipient: string; claimedByRecipient: boolean };

/** What happened to a payment that is no longer waiting, read from the ledger's history. */
export async function getPastPayment(server: Horizon.Server, balanceId: string): Promise<PastPayment | null> {
  const page = await readOrNull(() => server.operations().forClaimableBalance(balanceId).order("asc").call());
  const operations = page?.records ?? [];
  const created = operations.find((operation) => operation.type === "create_claimable_balance");
  const taken = operations.find((operation) => operation.type === "claim_claimable_balance");
  if (!created || !taken) return null;
  const sender = created.source_account;
  const recipient = created.claimants.find((claimant) => claimant.destination !== sender)?.destination;
  return recipient ? { sender, recipient, claimedByRecipient: taken.claimant === recipient } : null;
}

/** The most records Horizon returns at once. */
const PAGE_SIZE = 200;

export type IncomingPayments = {
  payments: HeldPayment[];
  /** True if there may be older payments that were not checked. */
  isCutOff: boolean;
};

/** Payments waiting for this address, newest first. It works before the account exists. */
export async function listIncomingPayments(server: Horizon.Server, address: string): Promise<IncomingPayments> {
  const page = await readOrNull(() =>
    server.claimableBalances().claimant(address).asset(USDC).order("desc").limit(PAGE_SIZE).call(),
  );
  const records = page?.records ?? [];
  const payments = records
    .map(parseHeldPayment)
    .filter((payment) => payment !== null)
    .filter((payment) => payment.recipient === address);
  return { payments, isCutOff: records.length === PAGE_SIZE };
}

/** The sender's payments that nobody has claimed yet, newest first (up to 200). */
export async function listHeldPayments(server: Horizon.Server, sender: string): Promise<HeldPayment[]> {
  const page = await readOrNull(() =>
    server.claimableBalances().sponsor(sender).order("desc").limit(PAGE_SIZE).call(),
  );
  return (page?.records ?? []).map(parseHeldPayment).filter((payment) => payment !== null);
}
