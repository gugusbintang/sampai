import { Account, Horizon } from "@stellar/stellar-sdk";
import { readOrNull, SampaiError } from "./errors";

/** Loads the current sequence number of an account that is about to be a transaction source. */
export async function loadSource(server: Horizon.Server, address: string): Promise<Account> {
  const account = await readOrNull(() => server.loadAccount(address));
  if (!account) throw new SampaiError("NO_SOURCE", "This wallet has no account on Stellar testnet yet.");
  return new Account(address, account.sequenceNumber());
}
