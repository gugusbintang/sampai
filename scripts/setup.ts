import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  FEE_PER_OPERATION,
  fundWithFriendbot,
  horizon,
  loadSource,
  NETWORK_PASSPHRASE,
  readOrNull,
  submitAndConfirm,
  TX_LIFETIME_SECONDS,
} from "@/lib/sampai";
import { channelKeypairs } from "@/lib/server/channels";

const CHANNEL_STARTING_XLM = "10";

const exists = async (address: string) => (await readOrNull(() => horizon.loadAccount(address))) !== null;

/** Reuses the key in an existing .env, so running setup again never throws a sponsor away. */
function loadOrCreateSponsor(): Keypair {
  const current = existsSync(".env") ? readFileSync(".env", "utf8") : "";
  const secret = current.match(/^SPONSOR_SECRET=(S\w+)/m)?.[1];
  if (secret) return Keypair.fromSecret(secret);

  const sponsor = Keypair.random();
  const template = current || readFileSync(".env.example", "utf8");
  const line = `SPONSOR_SECRET=${sponsor.secret()}`;
  const updated = /^SPONSOR_SECRET=.*$/m.test(template)
    ? template.replace(/^SPONSOR_SECRET=.*$/m, line)
    : `${template}\n${line}\n`;
  writeFileSync(".env", updated, { mode: 0o600 });
  return sponsor;
}

const sponsor = loadOrCreateSponsor();
if (!(await exists(sponsor.publicKey()))) await fundWithFriendbot(horizon, sponsor.publicKey());

const channels = channelKeypairs(sponsor).map((key) => key.publicKey());
const present = await Promise.all(channels.map(exists));
const missing = channels.filter((_, index) => !present[index]);
if (missing.length > 0) {
  const builder = new TransactionBuilder(await loadSource(horizon, sponsor.publicKey()), {
    fee: String(FEE_PER_OPERATION),
    networkPassphrase: NETWORK_PASSPHRASE,
  }).setTimeout(TX_LIFETIME_SECONDS);
  for (const destination of missing) {
    builder.addOperation(Operation.createAccount({ destination, startingBalance: CHANNEL_STARTING_XLM }));
  }
  const transaction = builder.build();
  transaction.sign(sponsor);
  await submitAndConfirm(horizon, transaction);
}

console.log(`Sponsor ready on testnet: ${sponsor.publicKey()}`);
console.log("The secret key is in .env. Next: npm run demo");
