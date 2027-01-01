# Sampai

**For payout apps: your recipient signs once and gets USDC, even if their Stellar account doesn't exist yet.**

They need no XLM, and there is no smart contract. "Sampai" is Indonesian for "arrived".

> **This is a pilot on Stellar testnet.** It uses test money only and is not ready for real money.

**Try it:** [start it on your computer](#start-it-on-your-computer) · **Proof:** [real testnet transactions](EVIDENCE.md) · **Add it to your product:** [example code](#add-it-to-your-product) · **Next:** [backlog](BACKLOG.md)

## Sampai in one minute

| | Short answer | See for yourself |
| --- | --- | --- |
| The problem | USDC sent to a Stellar address that isn't ready fails | [A common example](#when-a-payment-has-nowhere-to-land) |
| What Sampai does | The payment waits on the ledger, and the recipient collects it with one signature | [Payment held](https://stellar.expert/explorer/testnet/tx/73429878494ab554513ffd4d695a0e449dfa23a2fe52f07a10ca6eda35013a6b), [claimed](https://stellar.expert/explorer/testnet/tx/d3a82c36f5ce18113cc823a831717ba3a8f91b46b72f6e3d36e676b1a37fc642) |
| What it costs the recipient | 0 XLM, also when they send the USDC on | [Sent on with 0 XLM](https://stellar.expert/explorer/testnet/tx/831c8262a96e5b2457577d37f057d02268840fbb406bc6f3712ef21364997737) |
| If nobody claims it | The sender takes the full amount back after 7 days | [Returned to sender](https://stellar.expert/explorer/testnet/tx/71046f41ffc8cf9fa19ec57fbbc45adca9827d5bb52cb06085f4638390855dc6) |
| Why it stands out | New account, USDC and claim in **one transaction** | [`buildClaim`](lib/sampai/transactions.ts) |
| Who it is for | Developers of payout apps and wallets. This is an assumption: **we have interviewed 0 people so far** | |

## When a payment has nowhere to land

A freelancer finishes a job for a client in another country. The client pays **50 USDC** through a payout app. The freelancer makes a Stellar wallet, copies the address and sends it to the app.

The payment fails. The address is only a key: on Stellar, an account does not exist until someone puts XLM in it. The freelancer must also turn on USDC (a "trustline"), and that locks more XLM.

So to receive dollars, they must first buy a coin they may never have heard of. The app's support team now has to explain this, and the client's money is stuck.

It is the same for anyone paid at a new address: a remote worker, a seller, a grant winner or a relative abroad.

## How the money gets there

**The payment doesn't fail. It waits, and the recipient only signs.**

1. The app asks Sampai about the address. The answer: this account doesn't exist yet.
2. The client sends 50 USDC anyway. It waits on the Stellar ledger, and only the recipient or the client can move it. Sampai cannot.
3. The recipient opens the claim link and signs once. In one transaction their account is created, USDC is turned on and the 50 USDC arrives. Our sponsor locks the XLM for them.
4. If they lose the link, they connect their wallet on the **Receive** page, and the payment is there.
5. They can send USDC on to anyone who can already receive it, still with 0 XLM.
6. If they never claim, the client can take the 50 USDC back after 7 days.

If the address had been ready from the start, the USDC would have arrived at once.

## Why choose Sampai

**Account, trustline and claim in one transaction, from code small enough to read in one sitting.**

- **One signature from nothing.** The recipient can start with only a key pair.
- **Money that can move again.** After claiming, they can send USDC on with 0 XLM.
- **No smart contract.** The USDC waits in Stellar's own claimable balance.
- **Both sides check.** Your app rebuilds each claim and send-on from what the user sees, and refuses to sign if anything differs. The sponsor does the same before it adds its signature.

This lead is narrow, and others could copy it. See [Other options](#other-options).

## Under the hood

**Two built-in Stellar features: claimable balances hold the money, and sponsored reserves pay for the account.**

```
Browser                       Server                         Stellar testnet
  send, take back  ------------------------------------------> Horizon
  claim, send on  ---> build
       check, sign <---
                   ---> check, add our signature ------------> Horizon
```

### Who does what

| Who | Their part |
| --- | --- |
| **Sender** | Pays USDC, and can take it back if nobody claims it |
| **Recipient** | Signs once to claim. Needs only a key |
| **Sponsor** | Our server. Locks XLM for the recipient and pays the network fee. Never holds or supplies the USDC |
| **Helper accounts** | Ten accounts of the sponsor that submit transactions, so several people can finish at once |

### Where each payment goes

| Recipient | What Sampai does |
| --- | --- |
| Can receive this amount of USDC | Pays directly |
| Account does not exist | Holds the USDC and gives you a claim link |
| Account has not turned on USDC | Holds the USDC and gives you a claim link |
| `C...` or `M...` address, memo required, frozen, or full | Refuses before you sign, and says why |

### XLM locked while in use

| Who | Amount | Until |
| --- | --- | --- |
| Sender | 1 XLM | The payment is claimed or taken back |
| Sponsor, new account | 1.5 XLM | The account or trustline is closed |
| Sponsor, trustline only | 0.5 XLM | The trustline is closed |

### How the sponsor is protected

- **It signs only what it could have built itself.** The server rebuilds the transaction and compares hashes. It also keeps a list of what it handed out and refuses anything else.
- **Asking is free, signing counts.** A helper account is locked only while a signed transaction is being submitted. People who never sign cannot block others.
- **Two people at the same moment:** one goes first. The other sees "Someone else went first. No money moved. Please sign again."
- **Limits:** 30 requests per IP address per hour, 5 unfinished at a time, and at least 1 USDC.
- **It stops when less than 50 XLM is available.** The USDC stays safe on the ledger.

If the connection drops, the app sends the same signed payment again and gets the first result, so nobody pays twice.

## Start it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer and an internet connection. You do not need a wallet, Rust, Docker or a database.

```bash
git clone https://github.com/gugusbintang/sampai.git
cd sampai
npm install
npm run setup    # creates a testnet sponsor and saves its key in .env
npm run demo     # builds and starts the app
```

Open <http://localhost:3000> and play both people:

1. Click **Create a demo sender**. It gets 25 test USDC in about 15 seconds.
2. Click **Use a new, empty demo recipient**, then **Continue**. The screen says **Held until they claim**.
3. Click **Sign and send**. Ignore the claim link, as if you had lost it.
4. Open **Receive** and click **Use demo recipient**. The payment is there. Click **Claim**.
5. Click **Use demo recipient** again, then **Claim 5 USDC**. The recipient now has USDC and 0 XLM.
6. Under **Send some on**, click **Sign and send**. They pay 1 USDC and still have 0 XLM.

To see a refund without waiting 7 days, stop the app, set `NEXT_PUBLIC_RECLAIM_SECONDS=20` in `.env`, and run `npm run demo` again. Send a payment, do not claim it, and open **Sent payments**.

## Add it to your product

**Copy [`lib/sampai`](lib/sampai) into your project. It needs only `@stellar/stellar-sdk`.** It is not an npm package yet.

This is [`examples/send.ts`](examples/send.ts). Run it on testnet with `npm run example`.

```ts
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
```

Claims also need a sponsor, because someone has to pay for the recipient's account. Copy [`lib/server`](lib/server) too, or use it as a guide. Before your user signs something from the server, call `assertClaimIsExpected` or `assertSendOnIsExpected`.

| Endpoint | Input | Output |
| --- | --- | --- |
| `POST /api/claim/build` | `balanceId`, `recipient` | `xdr` to sign, valid for 120 seconds |
| `POST /api/claim/submit` | `xdr` signed by the recipient | `hash` |
| `POST /api/send/build` | `from`, `to`, `amount` | `xdr` to sign, valid for 120 seconds |
| `POST /api/send/submit` | `xdr` signed by `from` | `hash` |
| `GET /api/health` | none | `network`, `sponsorReady` |

Errors return `code` and `message`. After `STALE` (HTTP 409), build a new transaction and ask the user to sign again.

### Folders

```
app/          pages and API routes
components/   shared screen parts
lib/sampai/   payment logic, with no dependency on Next.js or the screens
lib/server/   sponsor and limits
lib/wallet/   demo wallet and Varial
examples/     sending from your own code
scripts/      setup and evidence
tests/        unit, testnet and browser tests
```

## Checks you can repeat

| Command | What it checks |
| --- | --- |
| `npm test` | Logic and sponsor rules, without a network. Also runs on GitHub for every change to `main` |
| `npm run test:testnet` | Real testnet transactions. Run `npm run setup` first |
| `npm run test:e2e` | The full flow in a browser. Run `npx playwright install chromium` first |
| `npm run evidence` | Makes new transactions for [EVIDENCE.md](EVIDENCE.md) |

Stop the app before the last three, and run them one at a time. They use the same sponsor accounts. After `test:e2e`, start the app with `npm run demo`, not `next start`, because the tests build a version with a 20-second waiting time.

Testnet's free faucet (Friendbot) is sometimes busy. If a test fails with "faucet is busy", run it once more.

### Not tested yet: the real Varial wallet

[Varial](https://docs.varialwallet.com/) is the new name of the Freighter wallet. Our browser tests use a stand-in that answers like the extension. **Nobody has tried the real one yet.** The biggest open question is whether it signs for an account that does not exist.

- [ ] Set Varial to Testnet and connect on the Send page. Send 1 USDC to an empty address.
- [ ] Connect a Varial account that is not funded, and claim a payment sent to it.
- [ ] From the account that just claimed and has 0 XLM, send 1 USDC on. It must still have 0 XLM.
- [ ] Connect a different account. The page must say "This payment is for a different address".

## What it cannot do yet

| Limit | What it means for you |
| --- | --- |
| Testnet only | The network is fixed in the code. Real money needs an audit and stronger sponsor limits first |
| No online demo yet | You have to run it yourself |
| Varial's extension does not work in normal phone browsers | The page says so and offers the link to copy. The demo wallets do work on a phone |
| Sending on with 0 XLM works only to addresses that can already receive USDC | It also depends on our sponsor. Without it, the recipient needs XLM for the fee |
| The recipient can still claim after 7 days, until the sender takes the money back | Whoever is first gets it |
| Limits are kept in memory | Run one server process, behind a trusted proxy, because the IP limit depends on `x-forwarded-for` |
| There is no daily limit on the sponsor's XLM | Many IP addresses together could use it up. New claims then stop, but the USDC stays safe |
| Demo keys live in your browser | If you clear its data, unclaimed demo payments can only be taken back, and only if the sender key is still there |
| `npm audit` reports issues in packages used by Stellar's own SDKs | They have to be fixed there |

## Other options

**If your recipient has no wallet at all, use Lumenia. If you need many assets or an npm package today, use Authline.**

| | [Lumenia](https://github.com/getlumenia/lumenia) | [Authline](https://github.com/theahaco/authline) | Sampai |
| --- | --- | --- | --- |
| What it is | A finished app for end users | A developer kit on [npm](https://www.npmjs.com/package/@theahaco/authline) | Code to copy, with an example app |
| Stage | Limited pilot on mainnet | Version 0.9.0 | Pilot on testnet |
| Recipient | Has no wallet | Has a `G...` address | Has a `G...` address |
| Account doesn't exist yet | A new one is created for them | Created by a separate function, not by the claim | Created in the same transaction as the claim |
| Where the money waits | A smart contract, for payments by link | Claimable balance | Claimable balance |
| Assets | USDC | Many, also ones that need the issuer's approval | USDC |
| Sending on without XLM | Yes | We did not find it | Yes, to addresses that are ready |

**What they do better.** Lumenia has real money, group payouts, a browser extension, daily limits for its sponsor, and unclaimed money that returns by itself. Authline also finds waiting payments by address, opens a trustline and claims with one signature, and supports requests to other wallets (SEP-7).

| Other project | What it does | Difference |
| --- | --- | --- |
| [stellar-walletless-claim](https://github.com/getlumenia/stellar-walletless-claim) | Lumenia's small demo of a sponsored claim, with take-back after 7 days | Sampai also chooses between a direct and a held payment |
| [Preflight](https://github.com/Goodluckigweze/stellar-preflight) | Warns before a payment fails | Sampai completes the payment |
| [Trustliner](https://github.com/cedricmagne/trustliner) | At foundation stage | Sampai can be run today |
| [Pocketlet](https://github.com/Valorthon/Pocketlet) | Claim links through an escrow contract. Its README lists them as unverified, with no refund screen | Sampai has a refund screen and testnet proof |

This is based on their public documentation and code, read between 27 December 2026 and 1 January 2027. We did not run their apps.

## What comes next

**First we find out if anyone wants this. Then we build more.**

1. Try the real Varial extension, and put a demo online.
2. Ask 10 developers of Stellar payment apps to try it. If fewer than 2 want to install it, we stop.
3. Then: more wallets, an npm package, and shared limits that are safe for real money.

Details are in [BACKLOG.md](BACKLOG.md).

## License

[MIT](LICENSE)
