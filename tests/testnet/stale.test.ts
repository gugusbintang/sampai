import { Keypair, Transaction } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { horizon, listIncomingPayments, NETWORK_PASSPHRASE } from "@/lib/sampai";
import { prepareClaim, submitClaim } from "@/lib/server/claims";
import { balances, newSender, send } from "@/scripts/flows";
import { useChannels } from "./useChannels";

/** Needs the .env made by `npm run setup`. */
process.loadEnvFile(".env");
useChannels(9, 10);

test("R1 + R3: two claims share one channel, the second is asked to sign again and then succeeds", async () => {
  const sender = await newSender();
  const people = [Keypair.random(), Keypair.random()];
  for (const person of people) await send(sender, person.publicKey(), "1");

  // Neither account exists yet. The payment is found from the address alone.
  const found = await Promise.all(people.map((person) => listIncomingPayments(horizon, person.publicKey())));
  expect(found).toMatchObject(people.map(() => ({ payments: [{ sender: sender.publicKey() }], isCutOff: false })));

  const buildAndSign = async (index: number) => {
    const xdr = await prepareClaim(`ip-${index}`, found[index].payments[0].id, people[index].publicKey());
    const transaction = new Transaction(xdr, NETWORK_PASSPHRASE);
    transaction.sign(people[index]);
    return transaction.toXDR();
  };
  const signed = [await buildAndSign(0), await buildAndSign(1)];
  const results = await Promise.allSettled(signed.map(submitClaim));
  const late = results.findIndex((result) => result.status === "rejected");
  expect(results[1 - late].status).toBe("fulfilled");
  expect(results[late]).toMatchObject({
    reason: { code: "STALE", message: "Someone else went first. No money moved. Please sign again." },
  });

  await submitClaim(await buildAndSign(late));
  for (const person of people) expect((await balances(person.publicKey())).usdc).toBe("1.0000000");
});
