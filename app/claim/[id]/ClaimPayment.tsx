"use client";

import { Transaction } from "@stellar/stellar-sdk";
import { useCallback, useEffect, useState } from "react";
import { post } from "@/components/api";
import { RecipientAccount } from "@/components/RecipientAccount";
import { formatDate, messageOf, Notice, shortAddress, TransactionLink } from "@/components/ui";
import {
  formatAmount,
  getHeldPayment,
  getPastPayment,
  horizon,
  NETWORK_PASSPHRASE,
  SampaiError,
  type HeldPayment,
  type PastPayment,
} from "@/lib/sampai";
import { hasDemoRecipient, loadDemoRecipient } from "@/lib/wallet/demo";
import type { Wallet } from "@/lib/wallet/types";
import { connectVarial } from "@/lib/wallet/varial";

const KEY_IS_ELSEWHERE =
  "This demo recipient lives in the browser that created it. Open the link there, or connect the wallet that owns this address.";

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
  const [claimHash, setClaimHash] = useState("");
  const [past, setPast] = useState<PastPayment | null>(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      setPayment(await getHeldPayment(horizon, balanceId));
    } catch (error) {
      if (error instanceof SampaiError && error.code === "GONE") {
        const history = await getPastPayment(horizon, balanceId).catch(() => null);
        if (history?.claimedByRecipient) {
          if (hasDemoRecipient(history.recipient)) setWallet(loadDemoRecipient(history.recipient));
          setPast(history);
          return;
        }
      }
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
      setClaimHash(hash);
    });

  const recipient = payment?.recipient ?? past?.recipient;
  const wrongWallet = wallet !== null && wallet.address !== recipient;
  const walletPicker = recipient && (!wallet || wrongWallet) && (
    <>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => run(async () => setWallet(await connectDemo(recipient)))}>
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
      {wrongWallet && <Notice tone="error">This payment is for a different address</Notice>}
      {!message && !hasDemoRecipient(recipient) && <Notice tone="info">{KEY_IS_ELSEWHERE}</Notice>}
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
        {wallet && !wrongWallet ? (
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
        {message && <Notice tone="error">{message}</Notice>}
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

      {wallet && !wrongWallet && (
        <button type="button" disabled={busy} onClick={() => claim(wallet)}>
          {busy ? "Claiming…" : `Claim ${formatAmount(payment.amount)} USDC`}
        </button>
      )}
      {walletPicker}
      {message && <Notice tone="error">{message}</Notice>}
    </section>
  );
}
