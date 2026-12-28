import { Keypair } from "@stellar/stellar-sdk";
import { createUsdcHolder, horizon } from "@/lib/sampai";
import type { Wallet } from "./types";

/** Demo keys are throwaway testnet keys. They live in this browser and are never sent anywhere. */
const SENDER_KEY = "sampai.demo.sender";
const RECIPIENTS_KEY = "sampai.demo.recipients";
const STARTING_USDC = "25";

const toWallet = (keypair: Keypair): Wallet => ({
  kind: "demo",
  address: keypair.publicKey(),
  async sign(transaction) {
    transaction.sign(keypair);
    return transaction;
  },
});

export function loadDemoSender(): Wallet | null {
  const secret = localStorage.getItem(SENDER_KEY);
  return secret ? toWallet(Keypair.fromSecret(secret)) : null;
}

export async function createDemoSender(): Promise<Wallet> {
  const keypair = Keypair.random();
  await createUsdcHolder(horizon, keypair, STARTING_USDC);
  localStorage.setItem(SENDER_KEY, keypair.secret());
  return toWallet(keypair);
}

const recipientSecrets = () => JSON.parse(localStorage.getItem(RECIPIENTS_KEY) ?? "[]") as string[];

/** Creates only a key pair. The account does not exist on the ledger, which is the case we demo. */
export function createDemoRecipient(): Wallet {
  const keypair = Keypair.random();
  localStorage.setItem(RECIPIENTS_KEY, JSON.stringify([...recipientSecrets(), keypair.secret()]));
  return toWallet(keypair);
}

export const hasDemoRecipient = (address: string) => loadDemoRecipient(address)?.address === address;

/** The demo recipient with this address, or else the newest one. */
export function loadDemoRecipient(address: string): Wallet | null {
  const wallets = recipientSecrets().map((secret) => toWallet(Keypair.fromSecret(secret)));
  return wallets.find((wallet) => wallet.address === address) ?? wallets.at(-1) ?? null;
}
