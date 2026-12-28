import { expect, test, type Page } from "@playwright/test";
import { Account, Keypair, MuxedAccount, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { fundWithFriendbot, horizon, loadSource, NETWORK_PASSPHRASE } from "../../lib/sampai";
import { balances, signAndSubmit } from "../../scripts/flows";

async function openAsDemoSender(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Testnet demo, not real money")).toBeVisible();
  await page.getByRole("button", { name: "Create a demo sender" }).click();
  await expect(page.getByTestId("balance")).toHaveText("25 USDC");
}

async function sendHeld(page: Page, amount: string) {
  await page.getByRole("button", { name: "Use a new, empty demo recipient" }).click();
  const recipient = await page.getByLabel("Recipient address").inputValue();
  await page.getByLabel("Amount in USDC").fill(amount);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Held until they claim" })).toBeVisible();
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByTestId("sent")).toBeVisible();
  return { recipient, link: await page.getByLabel("Claim link").inputValue() };
}

test("O1 + O2 + O5: send to an empty account, claim, send on with 0 XLM, then pay it directly", async ({ page, browser }) => {
  await openAsDemoSender(page);
  const { recipient, link } = await sendHeld(page, "5");

  await page.goto(link);
  await expect(page.getByText("You don't need XLM to claim.")).toBeVisible();
  await page.getByRole("button", { name: "Use demo recipient" }).click();
  await page.getByRole("button", { name: "Claim 5 USDC" }).click();
  await expect(page.getByTestId("balances")).toContainText("5 USDC and 0 XLM");
  const sender = await page.getByLabel("To", { exact: true }).inputValue();
  expect(await balances(recipient)).toMatchObject({ usdc: "5.0000000", xlm: "0.0000000" });

  await expect(page.getByRole("heading", { name: "Send some on. Still no XLM needed." })).toBeVisible();
  await page.getByLabel("To", { exact: true }).fill(Keypair.random().publicKey());
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(
    page.getByText("This address can't receive USDC yet. Sending on works only to ready accounts for now."),
  ).toBeVisible();

  // T13: the payment succeeds, but the browser never hears back. Trying again must not pay twice.
  await page.getByLabel("To", { exact: true }).fill(sender);
  await page.route("**/api/send/submit", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await page.getByRole("button", { name: "Sign and send" }).click();
  await page.getByRole("button", { name: "Check this payment again" }).click();
  await expect(page.getByTestId("sent-on")).toBeVisible();
  await expect(page.getByTestId("balances")).toContainText("4 USDC and 0 XLM");
  await expect(page.getByText("5 USDC")).toHaveCount(0);
  expect(await balances(recipient)).toMatchObject({ usdc: "4.0000000", xlm: "0.0000000" });
  expect((await balances(sender)).usdc).toBe("21.0000000");

  // After a reload the recipient can still send on. In another browser the page explains what to do.
  await page.reload();
  await expect(page.getByRole("heading", { name: "This payment was claimed" })).toBeVisible();
  await expect(page.getByTestId("balances")).toContainText("4 USDC and 0 XLM");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(sender);
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByTestId("balances")).toContainText("3 USDC and 0 XLM");
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByText("This demo recipient lives in the browser that created it.")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Sign and send" })).toHaveCount(0);
  await visitor.context().close();

  await page.goto("/");
  await page.getByLabel("Recipient address").fill(recipient);
  await page.getByLabel("Amount in USDC").fill("1");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Arrives now" })).toBeVisible();
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByRole("heading", { name: "Payment arrived" })).toBeVisible();
  expect((await balances(recipient)).usdc).toBe("4.0000000");
});

test("O3: the sender takes an unclaimed payment back, but not too early", async ({ page }) => {
  await openAsDemoSender(page);
  const { link } = await sendHeld(page, "4");
  await page.getByRole("link", { name: "Sent payments" }).click();
  const takeBack = page.getByTestId("held-payment").getByRole("button", { name: "Take it back" });
  await expect(takeBack).toBeDisabled();
  await expect(page.getByText(/Available from/)).toBeVisible();
  await expect(page.getByTestId("balance")).toHaveText("21 USDC");

  await expect(takeBack).toBeEnabled();
  await page.waitForTimeout(8000); // The ledger clock may run a few seconds behind this computer.
  await takeBack.click();
  await expect(page.getByText("4 USDC is back in your wallet.")).toBeVisible();
  await expect(page.getByTestId("balance")).toHaveText("25 USDC");
  await expect(page.getByText("No payments are waiting right now.")).toBeVisible();

  await page.goto(link);
  await expect(page.getByText("Already claimed or returned")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign and send" })).toHaveCount(0);
});

test("T14 + W.6: a claim link opened in another browser explains where the key is", async ({ page, browser }) => {
  await openAsDemoSender(page);
  const { link } = await sendHeld(page, "1");
  expect(link).not.toMatch(/S[A-Z2-7]{55}/);

  const otherBrowser = await browser.newContext();
  const visitor = await otherBrowser.newPage();
  await visitor.goto(link);
  const explanation = visitor.getByText(
    "This demo recipient lives in the browser that created it. Open the link there, or connect the wallet that owns this address.",
  );
  await expect(explanation).toBeVisible();
  await visitor.getByRole("button", { name: "Use demo recipient" }).click();
  await expect(explanation).toHaveCount(1);
  await expect(visitor.getByRole("button", { name: /^Claim/ })).toHaveCount(0);
  await otherBrowser.close();
});

test("T4 + W.2: unsupported addresses are refused before signing, and a wrong wallet cannot claim", async ({ page }) => {
  const exchange = Keypair.random();
  await fundWithFriendbot(horizon, exchange.publicKey());
  const requireMemo = new TransactionBuilder(await loadSource(horizon, exchange.publicKey()), {
    fee: "10000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.manageData({ name: "config.memo_required", value: "1" }))
    .setTimeout(60)
    .build();
  await signAndSubmit(requireMemo, exchange);

  await openAsDemoSender(page);
  const cases: [string, RegExp][] = [
    [StrKey.encodeContract(Buffer.alloc(32)), /Contract addresses/],
    [new MuxedAccount(new Account(exchange.publicKey(), "0"), "1").accountId(), /Muxed addresses/],
    [exchange.publicKey(), /requires a memo/],
    ["hello", /not a valid Stellar address/],
  ];
  for (const [address, reason] of cases) {
    await page.getByLabel("Recipient address").fill(address);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText(reason)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign and send" })).toHaveCount(0);
  }

  const { link } = await sendHeld(page, "1");
  await page.evaluate((secret) => {
    localStorage.setItem("sampai.demo.recipients", JSON.stringify([secret]));
  }, Keypair.random().secret());
  await page.goto(link);
  await page.getByRole("button", { name: "Use demo recipient" }).click();
  await expect(page.getByText("This payment is for a different address")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Claim/ })).toHaveCount(0);
});
