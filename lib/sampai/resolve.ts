import { Horizon, StrKey } from "@stellar/stellar-sdk";
import { toStroops } from "./amount";
import { readOrNull } from "./errors";
import { USDC } from "./network";

export type Resolution =
  | { status: "READY" }
  | { status: "NO_ACCOUNT" }
  | { status: "NO_TRUSTLINE" }
  | { status: "UNSUPPORTED"; reason: string };

export type AccountReader = Pick<Horizon.Server, "loadAccount">;

/** "MQ==" is base64 for "1", the SEP-29 marker for "a memo is required". */
const MEMO_REQUIRED = "MQ==";

const unsupported = (reason: string): Resolution => ({ status: "UNSUPPORTED", reason });

export function findUsdcTrustline(account: Horizon.AccountResponse) {
  return account.balances.find(
    (line): line is Horizon.HorizonApi.BalanceLineAsset<"credit_alphanum4"> =>
      line.asset_type === "credit_alphanum4" &&
      line.asset_code === USDC.getCode() &&
      line.asset_issuer === USDC.getIssuer(),
  );
}

/** Decides how `amount` USDC can reach `address`. Bad addresses are rejected without a network call. */
export async function resolve(server: AccountReader, address: string, amount: string): Promise<Resolution> {
  if (StrKey.isValidContract(address)) return unsupported("Contract addresses (C...) are not supported.");
  if (StrKey.isValidMed25519PublicKey(address)) return unsupported("Muxed addresses (M...) are not supported.");
  if (!StrKey.isValidEd25519PublicKey(address)) return unsupported("This is not a valid Stellar address.");
  if (address === USDC.getIssuer()) return unsupported("This is the USDC issuer, not a person's account.");

  const account = await readOrNull(() => server.loadAccount(address));
  if (!account) return { status: "NO_ACCOUNT" };
  if (account.data_attr["config.memo_required"] === MEMO_REQUIRED) {
    return unsupported("This account requires a memo, which is common for exchanges. Sampai cannot add one.");
  }

  const trustline = findUsdcTrustline(account);
  if (!trustline) return { status: "NO_TRUSTLINE" };
  if (!trustline.is_authorized) return unsupported("This account's USDC is frozen by the issuer.");

  const room =
    toStroops(trustline.limit) - toStroops(trustline.balance) - toStroops(trustline.buying_liabilities);
  if (room < toStroops(amount)) return unsupported("This account has reached its USDC limit.");
  return { status: "READY" };
}
