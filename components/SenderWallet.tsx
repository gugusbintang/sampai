"use client";

import { useEffect, useState } from "react";
import { findUsdcTrustline, formatAmount, horizon } from "@/lib/sampai";
import { createDemoSender, loadDemoSender } from "@/lib/wallet/demo";
import type { Wallet } from "@/lib/wallet/types";
import { connectVarial } from "@/lib/wallet/varial";
import { messageOf, Notice, shortAddress } from "./ui";

type Props = {
  wallet: Wallet | null;
  onChange: (wallet: Wallet | null) => void;
  /** Change this value to read the balance again. */
  refreshKey?: unknown;
  locked?: boolean;
};

export function SenderWallet({ wallet, onChange, refreshKey, locked = false }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [balance, setBalance] = useState("");

  useEffect(() => onChange(loadDemoSender()), [onChange]);

  useEffect(() => {
    if (!wallet) return;
    let current = true;
    setBalance("");
    horizon
      .loadAccount(wallet.address)
      .then((account) => current && setBalance(`${formatAmount(findUsdcTrustline(account)?.balance ?? "0")} USDC`))
      .catch(() => current && setBalance("Balance unavailable"));
    return () => {
      current = false;
    };
  }, [wallet, refreshKey]);

  const choose = async (connect: () => Promise<Wallet>) => {
    setBusy(true);
    setError("");
    try {
      onChange(await connect());
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  if (wallet) {
    return (
      <div className="wallet">
        <div>
          <strong>{wallet.kind === "demo" ? "Demo sender" : "Varial"}</strong>{" "}
          <code title={wallet.address}>{shortAddress(wallet.address)}</code>
          <div data-testid="balance">{balance || "Reading balance…"}</div>
        </div>
        <button type="button" className="link" disabled={locked} onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );
  }
  return (
    <div className="stack">
      <p>Who is sending?</p>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => choose(createDemoSender)}>
          {busy ? "Preparing wallet…" : "Create a demo sender"}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => choose(connectVarial)}>
          Connect Varial
        </button>
      </div>
      <p className="hint">A demo sender gets 25 test USDC. This takes about 15 seconds.</p>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
