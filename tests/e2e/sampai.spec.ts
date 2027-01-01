import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { Account, Asset, Keypair, MuxedAccount, Operation, StrKey, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { fundWithFriendbot, horizon, loadSource, NETWORK_PASSPHRASE } from "../../lib/sampai";
import { balances, newSender, send, signAndSubmit } from "../../scripts/flows";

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
  await expect(visitor.getByText("A demo recipient works only in the browser that created it.")).toBeVisible();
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

/**
 * A computer with a stand-in for the Varial extension. It answers the same messages as the real one,
 * but it is not the real one: README lists what still has to be checked by hand.
 */
async function openWithFakeVarial(browser: Browser, owner: Keypair) {
  const context = await browser.newContext({ ...devices["Desktop Chrome"] });
  const page = await context.newPage();
  const signed: string[] = [];
  await page.exposeFunction("signAsOwner", (xdr: string) => {
    const transaction = new Transaction(xdr, NETWORK_PASSPHRASE);
    transaction.sign(owner);
    signed.push(xdr);
    return transaction.toXDR();
  });
  await page.addInitScript(
    ({ publicKey, networkPassphrase }) => {
      window.addEventListener("message", async ({ data }) => {
        if (data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const { signAsOwner } = window as unknown as { signAsOwner: (xdr: string) => Promise<string> };
        const answers: Record<string, () => object | Promise<object>> = {
          REQUEST_CONNECTION_STATUS: () => ({ isConnected: true }),
          REQUEST_ACCESS: () => ({ publicKey }),
          REQUEST_NETWORK_DETAILS: () => ({ networkDetails: { networkPassphrase } }),
          SUBMIT_TRANSACTION: async () => ({ signedTransaction: await signAsOwner(data.transactionXdr) }),
        };
        const answer = await answers[data.type]?.();
        window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: data.messageId, ...answer }, "*");
      });
    },
    { publicKey: owner.publicKey(), networkPassphrase: NETWORK_PASSPHRASE },
  );
  return { page, signed, close: () => context.close() };
}

test("R1 + R2 + R3: find a payment without the link, refuse a changed one, claim, and send on later", async ({ browser }) => {
  const [sender, recipient] = [await newSender(), Keypair.random()];
  await send(sender, recipient.publicKey(), "5");
  const { page, signed, close } = await openWithFakeVarial(browser, recipient);
  const connect = () => page.getByRole("button", { name: "Connect Varial" }).click();

  // A network failure is an error with a way to retry, never an empty list.
  await page.route("**/claimable_balances?**", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("link", { name: "Receive" }).click();
  await connect();
  await expect(page.getByText("Could not reach the Stellar network. Please try again.")).toBeVisible();
  await expect(page.getByText("No payments are waiting for this address.")).toHaveCount(0);
  await page.unroute("**/claimable_balances?**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("incoming-payment")).toContainText("5 USDC");
  await expect(page.getByTestId("account")).toHaveCount(0);
  await page.getByRole("link", { name: "Claim" }).click();
  await connect();

  // R2: a hacked server adds a payment to the claim. The wallet is never asked to sign it.
  const claim = page.getByRole("button", { name: "Claim 5 USDC" });
  await page.route("**/api/claim/build", async (route) => {
    const response = await route.fetch();
    const original = new Transaction((await response.json()).xdr, NETWORK_PASSPHRASE);
    const theft = Operation.payment({
      source: recipient.publicKey(),
      destination: sender.publicKey(),
      asset: Asset.native(),
      amount: "1",
    });
    const xdr = TransactionBuilder.cloneFrom(original).addOperation(theft).build().toXDR();
    await route.fulfill({ response, json: { xdr } });
  }, { times: 1 });
  await claim.click();
  await expect(page.getByText("This request doesn't match your payment. Nothing was signed.")).toBeVisible();
  expect(signed).toHaveLength(0);

  // R1: someone else went first. The wallet must not open again by itself.
  await page.route("**/api/claim/submit", (route) =>
    route.fulfill({
      status: 409,
      json: { code: "STALE", message: "Someone else went first. No money moved. Please sign again." },
    }), { times: 1 });
  await claim.click();
  await expect(page.getByText("Someone else went first. No money moved. Please sign again.")).toBeVisible();
  expect(signed).toHaveLength(1);
  await page.getByRole("button", { name: "Sign again" }).click();
  await expect(page.getByTestId("balances")).toContainText("5 USDC and 0 XLM");
  expect(signed).toHaveLength(2);

  // R3: later, without the link, the same wallet still finds its money and sends it on with 0 XLM.
  await page.goto("/receive");
  await connect();
  await expect(page.getByText("No payments are waiting for this address.")).toBeVisible();
  const to = page.getByLabel("To", { exact: true });
  await expect(to).toHaveValue("");
  await expect(page.getByText("Filled in with the person who paid you.")).toHaveCount(0);
  await to.fill(sender.publicKey());
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByTestId("balances")).toContainText("4 USDC and 0 XLM");
  await close();
});

test("T14 + R4a: a phone without the key gets a way out, and a demo recipient finds the payment again", async ({ page, browser }) => {
  await openAsDemoSender(page);
  const { link } = await sendHeld(page, "1");
  expect(link).not.toMatch(/S[A-Z2-7]{55}/);

  const phone = await browser.newContext({ ...devices["Pixel 7"] });
  const visitor = await phone.newPage();
  await visitor.goto(link);
  await expect(visitor.getByText("Varial's extension doesn't work in this phone browser.")).toBeVisible();
  await expect(visitor.getByLabel("Link to this page")).toHaveValue(link);
  await expect(visitor.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: /Use demo recipient|Connect Varial|^Claim/ })).toHaveCount(0);
  await phone.close();

  await page.getByRole("link", { name: "Receive" }).click();
  await page.getByRole("button", { name: "Use demo recipient" }).click();
  await expect(page.getByTestId("incoming-payment")).toContainText("1 USDC");
});

test("T4 + W.2: unsupported addresses are refused before signing, and a wrong wallet cannot claim", async ({ page, browser }) => {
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
  const stranger = await openWithFakeVarial(browser, Keypair.random());
  await stranger.page.goto(link);
  await stranger.page.getByRole("button", { name: "Connect Varial" }).click();
  await expect(stranger.page.getByText("This payment is for a different address")).toBeVisible();
  await expect(stranger.page.getByRole("button", { name: /^Claim/ })).toHaveCount(0);
  await stranger.close();
});
