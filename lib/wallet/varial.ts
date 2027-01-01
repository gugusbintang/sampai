import { Transaction } from "@stellar/stellar-sdk";
import { getNetworkDetails, isConnected, requestAccess, signTransaction } from "@stellar/varial-sdk";
import { NETWORK_PASSPHRASE, SampaiError } from "@/lib/sampai";
import type { Wallet } from "./types";

function unwrap<Result extends { error?: { message: string } }>(result: Result): Result {
  if (result.error) throw new SampaiError("WALLET", result.error.message || "The wallet refused the request.");
  return result;
}

export const NO_VARIAL_ON_PHONE =
  "Varial's extension doesn't work in this phone browser. Open this link on a computer with Varial.";

const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export const isPhoneWithoutVarial = async () => isPhone() && !(await isConnected()).isConnected;

/** Varial is the current name of the Freighter browser extension. */
export async function connectVarial(): Promise<Wallet> {
  if (!(await isConnected()).isConnected) {
    throw new SampaiError(
      "NO_WALLET",
      isPhone() ? NO_VARIAL_ON_PHONE : "Varial was not found. Install the extension or use a demo wallet.",
    );
  }
  const { address } = unwrap(await requestAccess());
  const { networkPassphrase } = unwrap(await getNetworkDetails());
  if (networkPassphrase !== NETWORK_PASSPHRASE) {
    throw new SampaiError("WRONG_NETWORK", "Switch Varial to Testnet and connect again.");
  }
  return {
    kind: "varial",
    address,
    async sign(transaction) {
      const { signedTxXdr } = unwrap(
        await signTransaction(transaction.toXDR(), { networkPassphrase: NETWORK_PASSPHRASE, address }),
      );
      return new Transaction(signedTxXdr, NETWORK_PASSPHRASE);
    },
  };
}
