"use client";

import { useCallback, useEffect, useState } from "react";
import { SenderWallet } from "@/components/SenderWallet";
import { CopyLink, formatDate, messageOf, Notice, shortAddress, TransactionLink } from "@/components/ui";
import {
  buildReclaim,
  formatAmount,
  horizon,
  listHeldPayments,
  loadSource,
  submitAndConfirm,
  type HeldPayment,
} from "@/lib/sampai";
import type { Wallet } from "@/lib/wallet/types";

export default function SentPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [payments, setPayments] = useState<HeldPayment[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [returned, setReturned] = useState<{ hash: string; amount: string } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async (sender: Wallet) => {
    setMessage("");
    try {
      setPayments(await listHeldPayments(horizon, sender.address));
    } catch (error) {
      setMessage(messageOf(error));
    }
  }, []);
  useEffect(() => {
    setPayments(null);
    if (wallet) void load(wallet);
  }, [wallet, load]);

  const takeBack = async (sender: Wallet, payment: HeldPayment) => {
    setBusyId(payment.id);
    setMessage("");
    setReturned(null);
    try {
      const transaction = buildReclaim(await loadSource(horizon, sender.address), payment.id);
      const hash = await submitAndConfirm(horizon, await sender.sign(transaction));
      setReturned({ hash, amount: payment.amount });
      await load(sender);
    } catch (error) {
      setMessage(messageOf(error));
    } finally {
      setBusyId("");
    }
  };

  return (
    <>
      <h1>Waiting to be claimed</h1>
      <p className="lead">Read live from the Stellar ledger. Recipients can claim until you take a payment back.</p>
      <section className="card">
        <SenderWallet wallet={wallet} onChange={setWallet} refreshKey={returned} locked={busyId !== ""} />
      </section>

      {returned && (
        <Notice tone="success">
          {formatAmount(returned.amount)} USDC is back in your wallet. <TransactionLink hash={returned.hash} />
        </Notice>
      )}
      {message && <Notice tone="error">{message}</Notice>}
      {wallet && !payments && !message && <p role="status">Loading payments…</p>}
      {payments?.length === 0 && <p>No payments are waiting right now.</p>}

      {wallet &&
        payments?.map((payment) => {
          const early = now < payment.reclaimableAt;
          return (
            <article key={payment.id} className="card stack" data-testid="held-payment">
              <h2>{formatAmount(payment.amount)} USDC</h2>
              <p>
                For <code title={payment.recipient}>{shortAddress(payment.recipient)}</code>
              </p>
              <CopyLink path={`/claim/${payment.id}`} />
              <button
                type="button"
                disabled={early || busyId !== ""}
                onClick={() => takeBack(wallet, payment)}
              >
                {busyId === payment.id ? "Returning…" : "Take it back"}
              </button>
              {early && <p className="hint">Available from {formatDate(payment.reclaimableAt)}</p>}
            </article>
          );
        })}
    </>
  );
}
