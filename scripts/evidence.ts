import { writeFileSync } from "node:fs";
import { Keypair, Transaction } from "@stellar/stellar-sdk";
import { buildReclaim, explorerTxUrl, horizon, loadSource, NETWORK_PASSPHRASE } from "@/lib/sampai";
import { prepareClaim, submitClaim } from "@/lib/server/claims";
import { balances, newSender, send, signAndSubmit, wait } from "./flows";

const RECLAIM_SECONDS = 20;

const recipient = Keypair.random();
const [sender, readyRecipient] = await Promise.all([newSender(), newSender()]);

const direct = await send(sender, readyRecipient.publicKey(), "1");
const held = await send(sender, recipient.publicKey(), "2");
const claim = new Transaction(await prepareClaim("evidence", held.balanceId, recipient.publicKey()), NETWORK_PASSPHRASE);
claim.sign(recipient);
const claimed = await submitClaim(claim.toXDR());
const after = await balances(recipient.publicKey());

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
${row("Sponsored claim", "The recipient signs once and pays nothing (O2)", claimed)}
${row("Held, never claimed", "A second payment that nobody claims", unclaimed.hash)}
${row("Returned to sender", `The sender takes it back after ${RECLAIM_SECONDS} seconds, 7 days in the app (O3)`, returned)}

After the claim, the recipient \`${recipient.publicKey()}\` held ${after.usdc} USDC and ${after.xlm} XLM.
`,
);
console.log("Wrote EVIDENCE.md");
