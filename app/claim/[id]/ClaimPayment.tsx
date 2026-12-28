"use client";

import { Transaction } from "@stellar/stellar-sdk";
import { useCallback, useEffect, useState } from "react";
import { formatDate, messageOf, Notice, shortAddress, TransactionLink } from "@/components/ui";
import {
  findUsdcTrustline,
  formatAmount,
  getHeldPayment,
  horizon,
  NETWORK_PASSPHRASE,
  SampaiError,
  type HeldPayment,
} from "@/lib/sampai";
import { hasDemoRecipient, loadDemoRecipient } from "@/lib/wallet/demo";
import type { Wallet } from "@/lib/wallet/types";
import { connectVarial } from "@/lib/wallet/varial";

const KEY_IS_ELSEWHERE =
  "This demo recipient lives in the browser that created it. Open the link there, or connect the wallet that owns this address.";

async function post(path: string, body: object): Promise<Record<string, string>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SampaiError("NETWORK", "Could not reach the server. Please try again.", true);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new SampaiError(data.code ?? "INTERNAL", data.message ?? "Something went wrong.");
  return data;
}

async function connectDemo(recipient: string): Promise<Wallet> {
  const wallet = loadDemoRecipient(recipient);
  if (!wallet) throw new SampaiError("NO_WALLET", KEY_IS_ELSEWHERE);
  return wallet;
}

export function ClaimPayment({ balanceId }: { balanceId: string }) {
  const [payment, setPayment] = useState<HeldPayment | null>(null);
  const [loadError, setLoadError] = useState("");
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [claimed, setClaimed] = useState<{ hash: string; balance: string } | null>(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      setPayment(await getHeldPayment(horizon, balanceId));
    } catch (error) {
      setLoadError(messageOf(error));
    }
  }, [balanceId]);
  useEffect(() => void load(), [load]);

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

  const claim = (recipient: Wallet) =>
    run(async () => {
      const { xdr } = await post("/api/claim/build", { balanceId, recipient: recipient.address });
      const signed = await recipient.sign(new Transaction(xdr, NETWORK_PASSPHRASE));
      const { hash } = await post("/api/claim/submit", { xdr: signed.toXDR() });
      const account = await horizon.loadAccount(recipient.address).catch(() => null);
      setClaimed({ hash, balance: (account && findUsdcTrustline(account)?.balance) ?? "" });
    });

  if (claimed) {
    return (
      <section className="card stack" data-testid="claimed">
        <h1>The money is yours</h1>
        {claimed.balance && (
          <p>
            Your balance: <strong data-testid="balance">{formatAmount(claimed.balance)} USDC</strong>
          </p>
        )}
        <TransactionLink hash={claimed.hash} />
        <Notice tone="info">
          Receiving USDC now works directly. To send it on, you still need a little XLM for the network fee.
        </Notice>
      </section>
    );
  }
  if (loadError) {
    return (
      <section className="card stack">
        <h1>Nothing to claim here</h1>
        <Notice tone="error">{loadError}</Notice>
        <button type="button" className="secondary" onClick={load}>
          Check again
        </button>
      </section>
    );
  }
  if (!payment) return <p role="status">Looking up this payment…</p>;

  const wrongWallet = wallet !== null && wallet.address !== payment.recipient;
  return (
    <section className="card stack">
      <h1>Someone sent you USDC</h1>
      <p className="amount">{formatAmount(payment.amount)} USDC</p>
      <p>
        From <code title={payment.sender}>{shortAddress(payment.sender)}</code>, for{" "}
        <code title={payment.recipient}>{shortAddress(payment.recipient)}</code>
      </p>
      <p>
        <strong>You don&apos;t need XLM to claim.</strong> You sign once and we cover the cost.
      </p>
      <p className="hint">Claim it soon: the sender can take it back from {formatDate(payment.reclaimableAt)}.</p>

      {wallet && !wrongWallet ? (
        <button type="button" disabled={busy} onClick={() => claim(wallet)}>
          {busy ? "Claiming…" : `Claim ${formatAmount(payment.amount)} USDC`}
        </button>
      ) : (
        <div className="row">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(async () => setWallet(await connectDemo(payment.recipient)))}
          >
            Use demo recipient
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => run(async () => setWallet(await connectVarial()))}
          >
            Connect Varial
          </button>
        </div>
      )}
      {wrongWallet && <Notice tone="error">This payment is for a different address</Notice>}
      {(!wallet || wrongWallet) && !message && !hasDemoRecipient(payment.recipient) && (
        <Notice tone="info">{KEY_IS_ELSEWHERE}</Notice>
      )}
      {message && <Notice tone="error">{message}</Notice>}
    </section>
  );
}
