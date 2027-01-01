"use client";

import { useCallback, useEffect, useState } from "react";
import { post } from "@/components/api";
import { RecipientAccount } from "@/components/RecipientAccount";
import { RecipientWallet } from "@/components/RecipientWallet";
import { formatDate, isStale, messageOf, Notice, shortAddress, TransactionLink } from "@/components/ui";
import {
  assertClaimIsExpected,
  formatAmount,
  getHeldPayment,
  getPastPayment,
  horizon,
  parseTransaction,
  SampaiError,
  type HeldPayment,
  type PastPayment,
} from "@/lib/sampai";
import { loadDemoRecipient } from "@/lib/wallet/demo";
import type { Wallet } from "@/lib/wallet/types";

export function ClaimPayment({ balanceId }: { balanceId: string }) {
  const [payment, setPayment] = useState<HeldPayment | null>(null);
  const [loadError, setLoadError] = useState("");
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [claimHash, setClaimHash] = useState("");
  const [past, setPast] = useState<PastPayment | null>(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      setPayment(await getHeldPayment(horizon, balanceId));
    } catch (failure) {
      if (failure instanceof SampaiError && failure.code === "GONE") {
        const history = await getPastPayment(horizon, balanceId).catch(() => null);
        if (history?.claimedByRecipient) {
          setWallet(loadDemoRecipient(history.recipient));
          setPast(history);
          return;
        }
      }
      setLoadError(messageOf(failure));
    }
  }, [balanceId]);
  useEffect(() => void load(), [load]);

  const claim = async (recipient: Wallet) => {
    setBusy(true);
    setError(null);
    try {
      const { xdr } = await post("/api/claim/build", { balanceId, recipient: recipient.address });
      const transaction = parseTransaction(xdr);
      assertClaimIsExpected(transaction, { balanceId, recipient: recipient.address });
      const signed = await recipient.sign(transaction);
      const { hash } = await post("/api/claim/submit", { xdr: signed.toXDR() });
      setClaimHash(hash);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const recipient = payment?.recipient ?? past?.recipient;
  const isRightWallet = wallet !== null && wallet.address === recipient;
  const walletPicker = recipient && !isRightWallet && (
    <>
      <RecipientWallet recipient={recipient} onConnect={setWallet} />
      {wallet && <Notice tone="error">This payment is for a different address</Notice>}
      <p className="hint">
        Only the wallet that owns this address can use this payment. A demo recipient works only in the browser that created it.
      </p>
    </>
  );

  if (claimHash && wallet && payment) {
    return (
      <section className="card stack" data-testid="claimed">
        <h1>The money is yours</h1>
        <RecipientAccount wallet={wallet} payer={payment.sender} />
        <TransactionLink hash={claimHash} label="View the claim" />
      </section>
    );
  }
  if (past) {
    return (
      <section className="card stack" data-testid="past">
        <h1>This payment was claimed</h1>
        {isRightWallet ? (
          <RecipientAccount wallet={wallet} payer={past.sender} />
        ) : (
          <>
            <p>
              Is <code title={past.recipient}>{shortAddress(past.recipient)}</code> your address? Connect it to see
              your balance and send USDC on without XLM.
            </p>
            {walletPicker}
          </>
        )}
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

  const claimLabel = isStale(error) ? "Sign again" : `Claim ${formatAmount(payment.amount)} USDC`;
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

      {isRightWallet && (
        <button type="button" disabled={busy} onClick={() => claim(wallet)}>
          {busy ? "Claiming…" : claimLabel}
        </button>
      )}
      {walletPicker}
      {error !== null && <Notice tone="error">{messageOf(error)}</Notice>}
    </section>
  );
}
