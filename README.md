# Sampai

Send USDC to a Stellar address that isn't ready to receive it.

A normal USDC payment on Stellar fails if the recipient has no account, or has not turned on USDC (a "trustline"). To fix that, the recipient must first get XLM. Sampai removes that step:

- **The address is ready:** the USDC arrives at once.
- **The address is not ready:** the USDC waits on the Stellar ledger. The recipient opens a link, signs once, and gets it. They need no XLM.
- **After claiming:** the recipient can send USDC on to any address that is ready, still with 0 XLM.
- **Nobody claims it:** the sender can take the full amount back after 7 days.

While the USDC waits, only the recipient and the sender can move it. Sampai cannot. "Sampai" is Indonesian for "arrived".

> This is a pilot on **Stellar testnet**. It uses test money only and is not ready for mainnet.

## Who it is for

**Developers of wallets and payout apps who already have the recipient's `G...` address.** Their users are the senders and recipients. The payment logic is in [`lib/sampai`](lib/sampai), and the web app in this repo shows it working.

This is an assumption. **We have interviewed 0 people so far.**

## How to run

You need [Node.js](https://nodejs.org) 22.12 or newer and an internet connection. You do not need a wallet, Rust, Docker or a database.

```bash
git clone https://github.com/gugusbintang/sampai.git
cd sampai
npm install
npm run setup    # creates a testnet sponsor and saves its key in .env
npm run demo     # builds and starts the app
```

Open <http://localhost:3000>.

## Try it in two minutes

1. Click **Create a demo sender**. It gets 25 test USDC in about 15 seconds.
2. Click **Use a new, empty demo recipient**, then **Continue**. The screen says **Held until they claim**.
3. Click **Sign and send**, then **Open the claim page**.
4. Click **Use demo recipient**, then **Claim**. The recipient now has USDC and 0 XLM.
5. Under **Send some on**, click **Sign and send**. The recipient pays the sender 1 USDC and still has 0 XLM.
6. Reload the page. The balance and the form are still there.
7. Go to **Send** and pay the same recipient again. This time the screen says **Arrives now**.

To see a refund without waiting 7 days, stop the app, set `NEXT_PUBLIC_RECLAIM_SECONDS=20` in `.env`, and run `npm run demo` again. Send a payment, do not claim it, and open **Sent payments**.

Real transactions from a test run are listed in [EVIDENCE.md](EVIDENCE.md). `npm run evidence` creates new ones. Stop the app first, because both use the same sponsor accounts.

## Use it in your app

`lib/sampai` is a folder to copy into your project, not an npm package. It needs only `@stellar/stellar-sdk`. This example is [`examples/send.ts`](examples/send.ts). Run it on testnet with `npm run example`.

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

Claims also need a sponsor, because someone has to pay for the recipient's account. Copy `lib/server` too, or use it as a guide.

## How it works

| Recipient | What Sampai does |
| --- | --- |
| Has a USDC trustline with room | Pays directly |
| Account does not exist | Holds the USDC and gives you a claim link |
| Account has no USDC trustline | Holds the USDC and gives you a claim link |
| `C...` or `M...` address, memo required, frozen, or full | Refuses before you sign, and says why |

It uses two built-in Stellar features and no smart contract:

- **Claimable balance:** holds the USDC. The recipient can claim at any time. The sender can take it back after the waiting time.
- **Sponsored reserves:** in one transaction, the sponsor creates the recipient's account with 0 XLM, pays the reserve for the trustline, and the recipient claims.

```
Browser                       Server                         Stellar testnet
  send, take back  ------------------------------------------> Horizon
  claim, send on  ---> build, check, add our signature ------> Horizon
```

XLM locked while in use, measured on testnet:

| Who | Amount | Until |
| --- | --- | --- |
| Sender | 1 XLM | The payment is claimed or taken back |
| Sponsor, new account | 1.5 XLM | The account or trustline is closed |
| Sponsor, trustline only | 0.5 XLM | The trustline is closed |

### Sending on without XLM

A payment on Stellar normally needs XLM for the network fee. Here, one of the sponsor's helper accounts submits the payment and pays the fee. The USDC comes from the recipient, who signs once. The sponsor never supplies USDC.

If the connection drops, the app sends the same signed payment again. The server returns the first result, so nobody pays twice.

### How the sponsor is protected

- It signs only a transaction it could have built itself. The server rebuilds each claim or payment and compares hashes, so any changed operation, asset, recipient or fee is refused.
- It checks the user's signature before it adds its own.
- It allows 30 requests per IP address per hour, claims and payments together, with a minimum of 1 USDC. You can change this with `CLAIMS_PER_HOUR` in `.env`.
- One IP address can have 5 unfinished requests at a time.
- It stops when less than 50 XLM is available. The USDC stays safe on the ledger.
- Ten helper accounts submit the transactions, so several people can use it at the same moment.

### API

| Endpoint | Input | Output |
| --- | --- | --- |
| `POST /api/claim/build` | `balanceId`, `recipient` | `xdr` to sign, valid for 120 seconds |
| `POST /api/claim/submit` | `xdr` signed by the recipient | `hash` |
| `POST /api/send/build` | `from`, `to`, `amount` | `xdr` to sign, valid for 120 seconds |
| `POST /api/send/submit` | `xdr` signed by `from` | `hash` |
| `GET /api/health` | none | `network`, `sponsorReady` |

Errors return `code` and `message`.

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

## Tests

| Command | What it checks |
| --- | --- |
| `npm test` | Logic and sponsor rules, without a network |
| `npm run test:testnet` | Real testnet transactions. Run `npm run setup` first |
| `npm run test:e2e` | The full flow in a browser. Run `npx playwright install chromium` first |

After `test:e2e`, start the app with `npm run demo`, not `next start`. The tests build a version with a 20-second waiting time.

Testnet's free faucet (Friendbot) is sometimes busy. If a test fails with "faucet is busy", run it once more.

### Manual check with Varial (not done yet)

[Varial](https://docs.varialwallet.com/) is the new name of the Freighter wallet. The connection is built, but **we have not tested it with the real extension**. To check it:

- [ ] Set Varial to Testnet and connect on the Send page. Send 1 USDC to an empty address.
- [ ] Connect a Varial account that is not funded, and claim a payment sent to it.
- [ ] From the account that just claimed and has 0 XLM, send 1 USDC on. It must still have 0 XLM.
- [ ] Connect a different account. The page must say "This payment is for a different address".

If Varial does not work for you, use the demo wallets.

## Limits

- **Sending on without XLM works only to addresses that can already receive USDC.** It also depends on our sponsor. Without it, the recipient needs XLM for the fee.
- **Recipients can send on only from their claim link.** The home page has no way back to that form, so they should keep the link. If they lose it, the USDC is still in their own account, but they need XLM or another app to move it.
- The recipient can still claim after 7 days, until the sender takes the money back. Whoever is first gets it.
- Only USDC on testnet, issued by Circle. Demo senders buy it with test XLM on Stellar's testnet exchange.
- Demo keys are stored in your browser. If you clear its data, unclaimed demo payments can only be taken back, and only if the sender key is still there.
- **Two IP addresses can block everyone else for about two minutes.** Together they can reserve all ten helper accounts without signing anything. No money is at risk, but this must be fixed before a public launch.
- Limits are kept in memory, so run one server process. Put a trusted proxy in front of a public server, because the IP limit depends on `x-forwarded-for`.
- `npm audit` reports issues in packages used by Stellar's own SDKs (`axios` and `semver`). They have to be fixed there.

Ideas for later are in [BACKLOG.md](BACKLOG.md).

## Similar projects

[Lumenia](https://github.com/getlumenia/lumenia) is the closest, and it is further along than Sampai. If your recipient has no wallet at all, use Lumenia.

| | Lumenia | Sampai |
| --- | --- | --- |
| Stage | Limited pilot on mainnet | Pilot on testnet |
| Recipient | Has no wallet. A new account is created for them | Already has a `G...` address and holds the key |
| Where the money waits | A smart contract, for payments by link | Stellar's built-in claimable balance, no smart contract |
| Sending on without XLM | Yes | Yes, to addresses that are ready |
| Form | A finished app for end users | Small logic that picks the route, with an example app |

What Lumenia does better: real money, no wallet needed, group payouts, a browser extension, and stronger spending limits for its sponsor.

| Other project | What it does | Difference |
| --- | --- | --- |
| [stellar-walletless-claim](https://github.com/getlumenia/stellar-walletless-claim) | Lumenia's small demo of a sponsored claim, with take-back after 7 days | Sampai also chooses between a direct and a held payment |
| [Preflight](https://github.com/Goodluckigweze/stellar-preflight) | Warns before a payment fails | Sampai completes the payment |
| [Trustliner](https://github.com/cedricmagne/trustliner) | At foundation stage | Sampai can be run today |
| [Pocketlet](https://github.com/Valorthon/Pocketlet) | Claim links through an escrow contract. Its README lists them as unverified, with no refund screen | Sampai has a refund screen and testnet proof |

This is based on their READMEs, read on 27 and 28 December 2026. We did not run their apps.

## License

[MIT](LICENSE)
