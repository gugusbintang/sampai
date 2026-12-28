import { writeFileSync } from "node:fs";
import { Keypair, Transaction } from "@stellar/stellar-sdk";
import { buildReclaim, explorerTxUrl, horizon, loadSource, NETWORK_PASSPHRASE } from "@/lib/sampai";
import { prepareClaim, submitClaim } from "@/lib/server/claims";
import { prepareSendOn, submitSendOn } from "@/lib/server/sendOn";
import { balances, newClaimedRecipient, newSender, send, signAndSubmit, wait } from "./flows";

const RECLAIM_SECONDS = 20;

/** Signs what the server prepared, exactly as a wallet would. */
function sign(xdr: string, signer: Keypair): string {
  const transaction = new Transaction(xdr, NETWORK_PASSPHRASE);
  transaction.sign(signer);
  return transaction.toXDR();
}

const [sender, readyRecipient] = await Promise.all([newSender(), newSender()]);

const direct = await send(sender, readyRecipient.publicKey(), "1");
const { recipient, held, claimHash } = await newClaimedRecipient(sender, async (balanceId, to) =>
  submitClaim(sign(await prepareClaim("evidence", balanceId, to.publicKey()), to)),
);
const afterClaim = await balances(recipient.publicKey());
const sentOn = await submitSendOn(
  sign(await prepareSendOn("evidence", recipient.publicKey(), readyRecipient.publicKey(), "1"), recipient),
);
const afterSendOn = await balances(recipient.publicKey());

const unclaimed = await send(sender, Keypair.random().publicKey(), "3", RECLAIM_SECONDS);
await wait((RECLAIM_SECONDS + 8) * 1000);
const returned = await signAndSubmit(
  buildReclaim(await loadSource(horizon, sender.publicKey()), unclaimed.balanceId),
  sender,
);

const row = (step: string, proves: string, hash: string) =>
  `| ${step} | ${proves} | [\`${hash}\`](${explorerTxUrl(hash)}) |`;
writeFileSync(
  "EVIDENCE.md",
  `# Evidence

Real transactions on Stellar testnet, made by \`npm run evidence\` on ${new Date().toISOString()}.
Testnet is reset from time to time. If a link stops working, run the command again.

| Step | What it proves | Transaction |
| --- | --- | --- |
${row("Direct payment", "A ready account is paid at once (O1)", direct.hash)}
${row("Held payment", "Sending to an account that does not exist does not fail (O1)", held.hash)}
${row("Sponsored claim", "The recipient signs once and pays nothing (O2)", claimHash)}
${row("Sent on", "The same recipient sends 1 USDC onward with 0 XLM (O5)", sentOn)}
${row("Held, never claimed", "A second payment that nobody claims", unclaimed.hash)}
${row("Returned to sender", `The sender takes it back after ${RECLAIM_SECONDS} seconds, 7 days in the app (O3)`, returned)}

The recipient \`${recipient.publicKey()}\` held:

- after the claim: ${afterClaim.usdc} USDC and ${afterClaim.xlm} XLM
- after sending on: ${afterSendOn.usdc} USDC and ${afterSendOn.xlm} XLM
`,
);
console.log("Wrote EVIDENCE.md");
