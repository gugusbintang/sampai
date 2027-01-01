import { Keypair, Transaction } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { POST as build } from "@/app/api/claim/build/route";
import { POST as submit } from "@/app/api/claim/submit/route";
import { GET as health } from "@/app/api/health/route";
import { buildReclaim, horizon, loadSource, NETWORK_PASSPHRASE } from "@/lib/sampai";
import { useChannels } from "./useChannels";
import { balances, newSender, send, signAndSubmit, wait } from "@/scripts/flows";

/** Needs the .env made by `npm run setup`. */
process.loadEnvFile(".env");
useChannels(0, 5);

const post = async (route: (request: Request) => Promise<Response>, body: object, ip = "test") => {
  const request = new Request("http://test", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "x-forwarded-for": ip },
  });
  const response = await route(request);
  const text = await response.text();
  expect(text).not.toContain(process.env.SPONSOR_SECRET);
  return { status: response.status, body: JSON.parse(text) as Record<string, string> };
};

async function buildAndSign(balanceId: string, recipient: Keypair, ip?: string) {
  const { body } = await post(build, { balanceId, recipient: recipient.publicKey() }, ip);
  const transaction = new Transaction(body.xdr, NETWORK_PASSPHRASE);
  transaction.sign(recipient);
  return transaction.toXDR();
}

test.concurrent("two claims at the same moment both succeed", async () => {
  const sender = await newSender();
  const people = [Keypair.random(), Keypair.random()];
  const sent: Awaited<ReturnType<typeof send>>[] = [];
  for (const person of people) sent.push(await send(sender, person.publicKey(), "1"));
  const signed = await Promise.all(people.map((person, index) => buildAndSign(sent[index].balanceId, person)));
  const results = await Promise.all(signed.map((xdr) => post(submit, { xdr })));

  expect(results.map((result) => result.status)).toEqual([200, 200]);
  for (const person of people) {
    expect(await balances(person.publicKey())).toMatchObject({ usdc: "1.0000000", xlm: "0.0000000" });
  }
});

test.concurrent("T9: a payment is claimed once, and never after it was returned", async () => {
  const sender = await newSender();
  const recipient = Keypair.random();
  const sent = await send(sender, recipient.publicKey(), "1");
  const xdr = await buildAndSign(sent.balanceId, recipient);
  const [first, twin] = await Promise.all([post(submit, { xdr }), post(submit, { xdr })]);
  const later = await post(submit, { xdr });
  expect(first.status).toBe(200);
  expect([twin.body.hash, later.body.hash]).toEqual([first.body.hash, first.body.hash]);
  expect((await balances(recipient.publicKey())).usdc).toBe("1.0000000");
  const again = await post(build, { balanceId: sent.balanceId, recipient: recipient.publicKey() });
  expect(again).toMatchObject({ status: 410, body: { message: "Already claimed or returned" } });

  const other = Keypair.random();
  const returned = await send(sender, other.publicKey(), "1", 1);
  const signedEarly = await buildAndSign(returned.balanceId, other);
  await wait(7000);
  await signAndSubmit(buildReclaim(await loadSource(horizon, sender.publicKey()), returned.balanceId), sender);
  expect((await post(submit, { xdr: signedEarly })).status).toBe(410);
});

test.concurrent("wrong wallet and bad input are refused", async () => {
  const sender = await newSender();
  const recipient = Keypair.random();
  const { balanceId } = await send(sender, recipient.publicKey(), "1");
  const stranger = await post(build, { balanceId, recipient: Keypair.random().publicKey() });
  expect(stranger.body.message).toBe("This payment is for a different address");
  expect((await post(build, { balanceId: "nope", recipient: "x" })).status).toBe(400);
  expect((await post(submit, {})).status).toBe(400);
  expect(await (await health()).json()).toEqual({ network: "testnet", sponsorReady: true });
});
