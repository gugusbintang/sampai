import { Keypair } from "@stellar/stellar-sdk";
import { buildSend, createUsdcHolder, horizon, loadSource, resolve, submitAndConfirm } from "../lib/sampai";

// Your app already has these two. Here: a new testnet sender, and an address with no account yet.
const sender = Keypair.random();
await createUsdcHolder(horizon, sender, "10");
const recipient = Keypair.random().publicKey();

const route = await resolve(horizon, recipient, "2");
if (route.status === "UNSUPPORTED") throw new Error(route.reason);

const transaction = buildSend({
  sender: await loadSource(horizon, sender.publicKey()),
  recipient,
  amount: "2",
  status: route.status,
  reclaimSeconds: 7 * 24 * 60 * 60,
});
transaction.sign(sender);
const hash = await submitAndConfirm(horizon, transaction);

console.log(route.status === "READY" ? "Arrived" : "Waiting to be claimed", hash);
if (route.status !== "READY") console.log("Claim path: /claim/" + transaction.getClaimableBalanceId(0));
