"use client";

import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import { SenderWallet } from "@/components/SenderWallet";
import { CopyLink, formatDate, messageOf, Notice, shortAddress, TransactionLink } from "@/components/ui";
import {
  assertValidAmount,
  buildSend,
  horizon,
  loadSource,
  resolve,
  SampaiError,
  submitAndConfirm,
  type Resolution,
} from "@/lib/sampai";
import { createDemoRecipient } from "@/lib/wallet/demo";
import type { Wallet } from "@/lib/wallet/types";
import { RECLAIM_SECONDS } from "./config";

type Route = Exclude<Resolution, { status: "UNSUPPORTED" }>["status"];
type Review = { recipient: string; amount: string; route: Route };
type Result = Review & { hash: string; balanceId: string; reclaimableAt: number };

async function findRoute(sender: string, recipient: string, amount: string): Promise<Route> {
  assertValidAmount(amount);
  if (recipient === sender) throw new SampaiError("SELF_SEND", "You cannot send to your own address.");
  const resolution = await resolve(horizon, recipient, amount);
  if (resolution.status === "UNSUPPORTED") throw new SampaiError("UNSUPPORTED", resolution.reason);
  return resolution.status;
}

export default function SendPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("5");
  const [review, setReview] = useState<Review | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const changeWallet = useCallback((next: Wallet | null) => {
    setWallet(next);
    setReview(null);
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      setMessage(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const check = (event: FormEvent) => {
    event.preventDefault();
    if (!wallet) return;
    const [to, value] = [recipient.trim(), amount.trim()];
    void run(async () =>
      setReview({ recipient: to, amount: value, route: await findRoute(wallet.address, to, value) }),
    );
  };

  const send = (sender: Wallet, confirmed: Review) =>
    run(async () => {
      const route = await findRoute(sender.address, confirmed.recipient, confirmed.amount);
      if (route !== confirmed.route) {
        setReview({ ...confirmed, route });
        setMessage("The recipient's account just changed. Please check the details and confirm again.");
        return;
      }
      const transaction = buildSend({
        sender: await loadSource(horizon, sender.address),
        recipient: confirmed.recipient,
        amount: confirmed.amount,
        status: route,
        reclaimSeconds: RECLAIM_SECONDS,
      });
      const hash = await submitAndConfirm(horizon, await sender.sign(transaction));
      setResult({
        ...confirmed,
        hash,
        balanceId: route === "READY" ? "" : transaction.getClaimableBalanceId(0),
        reclaimableAt: Date.now() + RECLAIM_SECONDS * 1000,
      });
      setReview(null);
    });

  return (
    <>
      <h1>Send USDC, even if the address isn&apos;t ready</h1>
      <p className="lead">
        Paste a Stellar address that starts with G. If it isn&apos;t ready, the USDC waits on the Stellar ledger until they claim it. We can&apos;t touch it.
      </p>

      <section className="card">
        <SenderWallet wallet={wallet} onChange={changeWallet} refreshKey={result} locked={busy} />
      </section>

      {wallet && !review && !result && (
        <form className="card" onSubmit={check}>
          <label>
            Recipient address
            <input
              value={recipient}
              onChange={(event) => setRecipient(event.target.value)}
              placeholder="G…"
              autoComplete="off"
              spellCheck={false}
              required
            />
          </label>
          <button type="button" className="link" onClick={() => setRecipient(createDemoRecipient().address)}>
            Use a new, empty demo recipient
          </button>
          <label>
            Amount in USDC
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" required />
          </label>
          <button disabled={busy}>{busy ? "Checking recipient…" : "Continue"}</button>
        </form>
      )}

      {wallet && review && (
        <section className="card stack" data-testid="review" data-route={review.route}>
          <h2>{review.route === "READY" ? "Arrives now" : "Held until they claim"}</h2>
          <p className="amount">{review.amount} USDC</p>
          <p>
            To <code>{review.recipient}</code>
          </p>
          <p className="hint">
            {review.route === "READY"
              ? "This account is ready. The money goes straight to it and cannot be taken back."
              : `This account cannot receive USDC yet. You will get a claim link to share. If nobody claims it, you can take it back after ${formatDate(Date.now() + RECLAIM_SECONDS * 1000)}. About 1 XLM of yours is locked until it is claimed or taken back.`}
          </p>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => send(wallet, review)}>
              {busy ? "Sending…" : "Sign and send"}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setReview(null)}>
              Back
            </button>
          </div>
        </section>
      )}

      {result && (
        <section className="card stack" data-testid="sent">
          <h2>{result.balanceId ? "Held until they claim" : "Payment arrived"}</h2>
          <p>
            {result.amount} USDC for <code title={result.recipient}>{shortAddress(result.recipient)}</code>
          </p>
          {result.balanceId && (
            <>
              <p>Share this link with the recipient. Only their wallet can claim the money.</p>
              <CopyLink path={`/claim/${result.balanceId}`} />
              <Link href={`/claim/${result.balanceId}`}>Open the claim page</Link>
              <p className="hint">You can take it back after {formatDate(result.reclaimableAt)}.</p>
            </>
          )}
          <TransactionLink hash={result.hash} />
          <button type="button" className="secondary" onClick={() => setResult(null)}>
            Send another
          </button>
        </section>
      )}

      {message && <Notice tone="error">{message}</Notice>}
    </>
  );
}
