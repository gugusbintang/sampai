"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RecipientAccount } from "@/components/RecipientAccount";
import { RecipientWallet } from "@/components/RecipientWallet";
import { formatDate, messageOf, Notice, shortAddress } from "@/components/ui";
import {
  findUsdcTrustline,
  formatAmount,
  horizon,
  listIncomingPayments,
  readOrNull,
  toStroops,
  type IncomingPayments,
} from "@/lib/sampai";
import type { Wallet } from "@/lib/wallet/types";

type Found = IncomingPayments & { hasUsdc: boolean };

async function findMoney(address: string): Promise<Found> {
  const [incoming, account] = await Promise.all([
    listIncomingPayments(horizon, address),
    readOrNull(() => horizon.loadAccount(address)),
  ]);
  const balance = account && findUsdcTrustline(account)?.balance;
  return { ...incoming, hasUsdc: toStroops(balance || "0") > 0n };
}

export default function ReceivePage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFound(null);
    setError("");
    if (!wallet) return;
    let current = true;
    findMoney(wallet.address)
      .then((result) => current && setFound(result))
      .catch((failure) => current && setError(messageOf(failure)));
    return () => {
      current = false;
    };
  }, [wallet, attempt]);

  return (
    <>
      <h1>Find USDC sent to you</h1>
      <p className="lead">Lost your claim link? Connect the wallet it was sent to. You don&apos;t need XLM.</p>

      <section className="card stack">
        {wallet ? (
          <div className="wallet">
            <div>
              <strong>{wallet.kind === "demo" ? "Demo recipient" : "Varial"}</strong>{" "}
              <code title={wallet.address}>{shortAddress(wallet.address)}</code>
            </div>
            <button type="button" className="link" onClick={() => setWallet(null)}>
              Change
            </button>
          </div>
        ) : (
          <>
            <p>Who is receiving?</p>
            <RecipientWallet onConnect={setWallet} />
          </>
        )}
      </section>

      {wallet && error && (
        <section className="card stack">
          <Notice tone="error">{error}</Notice>
          <button type="button" className="secondary" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        </section>
      )}
      {wallet && !found && !error && <p role="status">Looking for payments…</p>}

      {wallet && found && (
        <>
          {found.payments.length === 0 && <p>No payments are waiting for this address.</p>}
          {found.payments.map((payment) => (
            <article key={payment.id} className="card stack" data-testid="incoming-payment">
              <h2>{formatAmount(payment.amount)} USDC</h2>
              <p>
                From <code title={payment.sender}>{shortAddress(payment.sender)}</code>
              </p>
              <p className="hint">The sender can take it back from {formatDate(payment.reclaimableAt)}.</p>
              <Link className="button" href={`/claim/${payment.id}`}>
                Claim
              </Link>
            </article>
          ))}
          {found.isCutOff && <p className="hint">Only the 200 newest payments were checked.</p>}
          {found.hasUsdc && (
            <section className="card stack" data-testid="account">
              <RecipientAccount wallet={wallet} />
            </section>
          )}
        </>
      )}
    </>
  );
}
