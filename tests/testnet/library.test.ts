import { Keypair } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { buildReclaim, fundWithFriendbot, getHeldPayment, horizon, listHeldPayments, loadSource } from "@/lib/sampai";
import { balances, claim, newSender, send, signAndSubmit, wait } from "@/scripts/flows";

test.concurrent("T1: a ready account is paid directly", async () => {
  const [sender, recipient] = await Promise.all([newSender(), newSender()]);
  const result = await send(sender, recipient.publicKey());
  console.log("T1 direct", result.hash);
  expect(result.status).toBe("READY");
  expect((await balances(recipient.publicKey())).usdc).toBe("12.0000000");
});

test.concurrent("T2 + T5: an empty account claims with 0 XLM and one signature", async () => {
  const [sender, sponsor, recipient] = [await newSender(), Keypair.random(), Keypair.random()];
  await fundWithFriendbot(horizon, sponsor.publicKey());

  const sent = await send(sender, recipient.publicKey());
  expect(sent.status).toBe("NO_ACCOUNT");
  expect((await balances(sender.publicKey())).sponsoring).toBe(2); // 2 x 0.5 XLM locked for the sender
  expect(await listHeldPayments(horizon, sender.publicKey())).toMatchObject([{ id: sent.balanceId }]);

  const hash = await claim(sponsor, recipient, sent.balanceId);
  console.log("T2 held", sent.hash, "T5 claimed", hash);
  expect(await balances(recipient.publicKey())).toMatchObject({
    usdc: "2.0000000",
    xlm: "0.0000000",
    sponsored: 3, // 3 x 0.5 XLM paid by the sponsor
  });
  expect((await balances(sponsor.publicKey())).sponsoring).toBe(3);
  expect((await balances(sender.publicKey())).sponsoring).toBe(0);
});

test.concurrent("T3 + T6: an account without USDC claims and keeps all its XLM", async () => {
  const [sender, sponsor, recipient] = [await newSender(), Keypair.random(), Keypair.random()];
  await Promise.all([sponsor, recipient].map((key) => fundWithFriendbot(horizon, key.publicKey())));
  const before = await balances(recipient.publicKey());

  const sent = await send(sender, recipient.publicKey());
  expect(sent.status).toBe("NO_TRUSTLINE");
  const hash = await claim(sponsor, recipient, sent.balanceId);
  console.log("T3 held", sent.hash, "T6 claimed", hash);

  const after = await balances(recipient.publicKey());
  expect(after).toMatchObject({ usdc: "2.0000000", xlm: before.xlm, sponsored: 1 });
});

test.concurrent("T8: the sender can take money back only after the waiting time", async () => {
  const sender = await newSender();
  const sent = await send(sender, Keypair.random().publicKey(), "3", 20);
  expect((await balances(sender.publicKey())).usdc).toBe("7.0000000");
  const reclaim = async () =>
    signAndSubmit(buildReclaim(await loadSource(horizon, sender.publicKey()), sent.balanceId), sender);

  await expect(reclaim()).rejects.toMatchObject({ code: "op_cannot_claim" });
  const { reclaimableAt } = await getHeldPayment(horizon, sent.balanceId);
  await wait(reclaimableAt - Date.now() + 6000);
  console.log("T8 returned", await reclaim());
  expect((await balances(sender.publicKey())).usdc).toBe("10.0000000");
});
