import { Account, Asset, Keypair, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { POST as build } from "@/app/api/send/build/route";
import { POST as submit } from "@/app/api/send/submit/route";
import { NETWORK_PASSPHRASE, USDC } from "@/lib/sampai";
import { getClaimDesk } from "@/lib/server/channels";
import { balances, claim, newClaimedRecipient, newSender } from "@/scripts/flows";

/** Needs the .env made by `npm run setup`. */
process.loadEnvFile(".env");
process.env.CLAIMS_PER_HOUR = "5";

/** Test files run side by side with the same channels. This one leaves the first four to the server tests. */
for (let index = 0; index < 4; index++) getClaimDesk().open("reserved", `reserved-${index}`, Infinity);

const post = async (route: (request: Request) => Promise<Response>, body: object, ip: string) => {
  const headers = { "x-forwarded-for": ip };
  const response = await route(new Request("http://test", { method: "POST", body: JSON.stringify(body), headers }));
  const text = await response.text();
  expect(text).not.toContain(process.env.SPONSOR_SECRET);
  return { status: response.status, body: JSON.parse(text) as Record<string, string> };
};

/** Here a separate key sponsors the claim, so this file does not compete with the server tests. */
async function setUp() {
  const [sender, claimSponsor] = await Promise.all([newSender(), newSender()]);
  const { recipient } = await newClaimedRecipient(sender, (id, to) => claim(claimSponsor, to, id));
  return { recipient, from: recipient.publicKey(), to: sender.publicKey() };
}

const sign = (transaction: Transaction, signer: Keypair) => {
  transaction.sign(signer);
  return transaction.toXDR();
};

test("T11 + T13: 0 XLM sends USDC on, and a repeated request pays only once", async () => {
  const { recipient, from, to } = await setUp();
  expect(await balances(from)).toMatchObject({ usdc: "5.0000000", xlm: "0.0000000" });

  const built = await post(build, { from, to, amount: "1" }, "t11");
  const xdr = sign(new Transaction(built.body.xdr, NETWORK_PASSPHRASE), recipient);
  const [first, twin] = await Promise.all([post(submit, { xdr }, "t11"), post(submit, { xdr }, "t11")]);
  expect(first.status).toBe(200);
  console.log("T11 sent on", first.body.hash);

  // Someone else now gets the same channel. The old request must still report success.
  await post(build, { from, to, amount: "1" }, "t11");
  const later = await post(submit, { xdr }, "t11");
  expect([twin.body.hash, later.body.hash]).toEqual([first.body.hash, first.body.hash]);
  expect(await balances(from)).toMatchObject({ usdc: "4.0000000", xlm: "0.0000000" });
  expect((await balances(to)).usdc).toBe("6.0000000");

  // The same request long after it expired, with the real clock moved forward.
  const realNow = Date.now;
  Date.now = () => realNow() + 300_000;
  try {
    expect((await post(submit, { xdr }, "t11")).body.hash).toBe(first.body.hash);
  } finally {
    Date.now = realNow;
  }
});

test("T12 + T13: edited transactions, unready targets and a used-up limit are refused", async () => {
  const { recipient, from, to } = await setUp();
  const other = (await newSender()).publicKey();
  const payment = (overrides = {}) =>
    Operation.payment({ source: from, destination: to, asset: USDC, amount: "1", ...overrides });
  const edits = {
    amount: [payment({ amount: "2" })],
    destination: [payment({ destination: other })],
    asset: [payment({ asset: Asset.native() })],
    "added operation": [payment(), payment()],
  };

  const built = await post(build, { from, to, amount: "1" }, "t12");
  const original = new Transaction(built.body.xdr, NETWORK_PASSPHRASE);
  for (const [name, operations] of Object.entries(edits)) {
    const source = new Account(original.source, (BigInt(original.sequence) - 1n).toString());
    const maxTime = original.timeBounds!.maxTime;
    const builder = new TransactionBuilder(source, {
      fee: "10000",
      networkPassphrase: NETWORK_PASSPHRASE,
      timebounds: { minTime: 0, maxTime },
    });
    operations.forEach((operation) => builder.addOperation(operation));
    const refused = await post(submit, { xdr: sign(builder.build(), recipient) }, "t12");
    expect(refused, name).toMatchObject({ status: 400, body: { code: "BAD_TRANSACTION" } });
  }

  const unready = await post(build, { from, to: Keypair.random().publicKey(), amount: "1" }, "t12");
  expect(unready.body.message).toBe(
    "This address can't receive USDC yet. Sending on works only to ready accounts for now.",
  );
  expect((await post(build, { from, to, amount: "50" }, "t12")).body.code).toBe("NOT_ENOUGH");

  // One request was counted above. Four more from the same address reach the limit of five.
  for (let count = 0; count < 4; count++) {
    expect((await post(build, { from, to, amount: "1" }, "t12")).status).toBe(200);
  }
  expect((await post(build, { from, to, amount: "1" }, "t12")).status).toBe(429);
  expect((await balances(from)).usdc).toBe("5.0000000");
});
