"use client";

import { useCallback, useEffect, useState } from "react";
import { findUsdcTrustline, formatAmount, horizon } from "@/lib/sampai";
import type { Wallet } from "@/lib/wallet/types";
import { SendOn } from "./SendOn";

type Balances = { usdc: string; xlm: string };

async function readBalances(address: string): Promise<Balances | null> {
  const account = await horizon.loadAccount(address).catch(() => null);
  if (!account) return null;
  const xlm = account.balances.find((line) => line.asset_type === "native")?.balance ?? "0";
  return { usdc: formatAmount(findUsdcTrustline(account)?.balance ?? "0"), xlm: formatAmount(xlm) };
}

/** What a recipient has, and the form to send it on. `payer` fills in the form if we know who paid. */
export function RecipientAccount({ wallet, payer }: { wallet: Wallet; payer?: string }) {
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState("Reading your balance…");

  const refresh = useCallback(async () => {
    const latest = await readBalances(wallet.address);
    setBalances(latest);
    setStatus(latest ? "" : "Your balance is unavailable right now.");
  }, [wallet.address]);
  useEffect(() => void refresh(), [refresh]);

  return (
    <>
      <div data-testid="balances">
        <p className="hint">You have</p>
        {balances ? (
          <p className="amount">
            {balances.usdc} USDC <span className="xlm">and {balances.xlm} XLM</span>
          </p>
        ) : (
          <p>{status}</p>
        )}
      </div>
      <SendOn wallet={wallet} defaultTo={payer} onSent={refresh} />
    </>
  );
}
