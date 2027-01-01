"use client";

import { useState, type FormEvent } from "react";
import { assertSendOnIsExpected, parseTransaction, SampaiError } from "@/lib/sampai";
import type { Wallet } from "@/lib/wallet/types";
import { post } from "./api";
import { isStale, messageOf, Notice, TransactionLink } from "./ui";

/** After these errors the payment may still have gone through, so we must not build a new one. */
const UNCERTAIN = ["NETWORK", "PENDING", "UNKNOWN_RESULT", "INTERNAL"];

type Props = {
  wallet: Wallet;
  defaultTo?: string;
  /** Called before the result is shown, so the balance on the page is already up to date. */
  onSent: () => Promise<void>;
};

export function SendOn({ wallet, defaultTo = "", onSent }: Props) {
  const [to, setTo] = useState(defaultTo);
  const [amount, setAmount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** Signed, but we do not know yet whether it arrived. */
  const [unsettledXdr, setUnsettledXdr] = useState("");
  const [result, setResult] = useState<{ hash: string; amount: string } | null>(null);

  const buildAndSign = async () => {
    const payment = { from: wallet.address, to: to.trim(), amount: amount.trim() };
    const { xdr } = await post("/api/send/build", payment);
    const transaction = parseTransaction(xdr);
    assertSendOnIsExpected(transaction, payment);
    return (await wallet.sign(transaction)).toXDR();
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const xdr = unsettledXdr || (await buildAndSign());
      setUnsettledXdr(xdr);
      const { hash } = await post("/api/send/submit", { xdr });
      setUnsettledXdr("");
      await onSent();
      setResult({ hash, amount: amount.trim() });
    } catch (failure) {
      if (!(failure instanceof SampaiError && UNCERTAIN.includes(failure.code))) setUnsettledXdr("");
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <div className="stack" data-testid="sent-on">
        <Notice tone="success">You sent {result.amount} USDC without paying any XLM.</Notice>
        <TransactionLink hash={result.hash} />
        <button type="button" className="secondary" onClick={() => setResult(null)}>
          Send more
        </button>
      </div>
    );
  }
  const locked = busy || unsettledXdr !== "";
  const signLabel = isStale(error) ? "Sign again" : "Sign and send";
  const idleLabel = unsettledXdr ? "Check this payment again" : signLabel;
  return (
    <form onSubmit={send}>
      <h2>Send some on. Still no XLM needed.</h2>
      <label>
        To
        <input
          value={to}
          onChange={(event) => setTo(event.target.value)}
          disabled={locked}
          autoComplete="off"
          spellCheck={false}
          required
        />
      </label>
      {defaultTo && <p className="hint">Filled in with the person who paid you. You can change it.</p>}
      <label>
        Amount in USDC
        <input
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          disabled={locked}
          inputMode="decimal"
          required
        />
      </label>
      <button disabled={busy}>{busy ? "Sending…" : idleLabel}</button>
      {error !== null && <Notice tone="error">{messageOf(error)}</Notice>}
    </form>
  );
}
