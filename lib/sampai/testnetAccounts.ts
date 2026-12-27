import { Account, Asset, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { loadSource } from "./accounts";
import { SampaiError } from "./errors";
import { FEE_PER_OPERATION, NETWORK_PASSPHRASE, TX_LIFETIME_SECONDS, USDC } from "./network";
import { submitAndConfirm } from "./submit";

/** Creates an account with free test XLM. Friendbot is sometimes busy, so one retry is allowed. */
export async function fundWithFriendbot(server: Horizon.Server, address: string): Promise<Account> {
  const request = () => server.friendbot(address).call();
  try {
    await request().catch(request);
    return await loadSource(server, address);
  } catch {
    throw new SampaiError("FRIENDBOT", "The testnet faucet is busy. Please try again in a minute.", true);
  }
}

/** Turns a fresh key into a sender holding real testnet USDC, bought with test XLM on Stellar's exchange. */
export async function createUsdcHolder(server: Horizon.Server, keypair: Keypair, usdcAmount: string) {
  const account = await fundWithFriendbot(server, keypair.publicKey());
  const transaction = new TransactionBuilder(account, {
    fee: String(FEE_PER_OPERATION),
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: "5000",
        destination: keypair.publicKey(),
        destAsset: USDC,
        destAmount: usdcAmount,
      }),
    )
    .setTimeout(TX_LIFETIME_SECONDS)
    .build();
  transaction.sign(keypair);
  await submitAndConfirm(server, transaction);
}
