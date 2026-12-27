# Sampai

**Send USDC on Stellar to someone who is not ready to receive it.**

A normal USDC payment on Stellar fails if the recipient has no account, or has not turned on USDC (a "trustline"). To fix that, the recipient must first get XLM. Sampai removes that step:

- **Recipient is ready:** the USDC arrives at once.
- **Recipient is not ready:** the USDC is held on the ledger. The recipient opens a link, signs once, and gets it. They need no XLM.
- **Nobody claims it:** the sender can take the full amount back after 7 days.

"Sampai" is Indonesian for "arrived".

> This is a pilot on **Stellar testnet**. It uses test money only and is not ready for mainnet.

## Who it is for

- People who hold USDC and want to pay someone new to Stellar.
- Recipients who have a `G...` address, but no XLM or no USDC trustline.
- Wallet developers who want to reuse the logic in [`lib/sampai`](lib/sampai).

These are assumptions. We have not interviewed users yet.

## Run it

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
5. Send to the same address again. This time the screen says **Arrives now**.

To see a refund without waiting 7 days, stop the app, set `NEXT_PUBLIC_RECLAIM_SECONDS=20` in `.env`, and run `npm run demo` again. Send a payment, do not claim it, and open **Sent payments**.

Real transactions from a test run are listed in [EVIDENCE.md](EVIDENCE.md). `npm run evidence` creates new ones. Stop the app first, because both use the same sponsor accounts.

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
  claim  ------------> build, check, add sponsor signature --> Horizon
```

XLM locked while in use, measured on testnet:

| Who | Amount | Until |
| --- | --- | --- |
| Sender | 1 XLM | The payment is claimed or taken back |
| Sponsor, new account | 1.5 XLM | The account or trustline is closed |
| Sponsor, trustline only | 0.5 XLM | The trustline is closed |

### How the sponsor is protected

- It signs only a transaction it could have built itself. The server rebuilds each claim and compares hashes, so any changed operation, asset, recipient or fee is refused.
- It checks the recipient's signature before it adds its own.
- It allows 5 claims per IP address per hour, with a minimum of 1 USDC.
- It stops when less than 50 XLM is available. The USDC stays safe on the ledger.
- Ten helper accounts submit the claims, so people can claim at the same moment.

### API

| Endpoint | Input | Output |
| --- | --- | --- |
| `POST /api/claim/build` | `balanceId`, `recipient` | `xdr` to sign, valid for 120 seconds |
| `POST /api/claim/submit` | `xdr` signed by the recipient | `hash` |
| `GET /api/health` | none | `network`, `sponsorReady` |

Errors return `code` and `message`.

### Folders

```
app/          pages and API routes
components/   shared screen parts
lib/sampai/   payment logic, with no dependency on Next.js or the screens
lib/server/   sponsor and limits
lib/wallet/   demo wallet and Varial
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
- [ ] Connect a different account. The page must say "This payment is for a different address".

If Varial does not work for you, use the demo wallets.

## Limits

- After claiming, the recipient has USDC but 0 XLM. **To send it on, they still need XLM** or someone to pay the fee.
- The recipient can still claim after 7 days, until the sender takes the money back. Whoever is first gets it.
- Only USDC on testnet, issued by Circle. Demo senders buy it with test XLM on Stellar's testnet exchange.
- Demo keys are stored in your browser. If you clear its data, unclaimed demo payments can only be taken back, and only if the sender key is still there.
- Claim limits are kept in memory, so run one server process. Put a trusted proxy in front of a public server, because the IP limit depends on `x-forwarded-for`.
- `npm audit` reports issues in packages used by Stellar's own SDKs (`axios` and `semver`). They have to be fixed there.

Ideas for later are in [BACKLOG.md](BACKLOG.md).

## Similar projects

Based on their READMEs in December 2026. We did not run their code.

| Project | What it does | What Sampai adds |
| --- | --- | --- |
| [Preflight](https://github.com/Goodluckigweze/stellar-preflight) | Warns before a payment fails | Completes the payment |
| [Trustliner](https://github.com/cedricmagne/trustliner) | At foundation stage | A working flow you can run |
| [Pocketlet](https://github.com/Valorthon/Pocketlet) | Claim links through an escrow contract. Its README lists them as unverified, with no refund screen | A refund screen, no smart contract, and testnet proof |
| [stellar-walletless-claim](https://github.com/getlumenia/stellar-walletless-claim) | The closest one: a minimal demo of a sponsored claim, where the sender can also take the money back after 7 days | Chooses direct or held payment for you, in a full web app with a protected sponsor API |
