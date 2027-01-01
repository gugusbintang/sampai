"use client";

import { useEffect, useState } from "react";
import { loadDemoRecipient } from "@/lib/wallet/demo";
import type { Wallet } from "@/lib/wallet/types";
import { connectVarial, NO_VARIAL_ON_PHONE, isPhoneWithoutVarial } from "@/lib/wallet/varial";
import { CopyLink, messageOf, Notice } from "./ui";

type Props = {
  /** The address the money is for. Leave it out to offer the newest demo recipient. */
  recipient?: string;
  onConnect: (wallet: Wallet) => void;
};

/** Lets a recipient pick a wallet. It offers only what can work in this browser. */
export function RecipientWallet({ recipient, onConnect }: Props) {
  const [demo, setDemo] = useState<Wallet | null>(null);
  const [varial, setVarial] = useState<"checking" | "available" | "missing on phone">("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => setDemo(loadDemoRecipient(recipient)), [recipient]);
  useEffect(() => {
    void isPhoneWithoutVarial().then((isMissing) => setVarial(isMissing ? "missing on phone" : "available"));
  }, []);

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      onConnect(await connectVarial());
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="row">
        {varial === "available" && (
          <button type="button" disabled={busy} onClick={connect}>
            {busy ? "Connecting…" : "Connect Varial"}
          </button>
        )}
        {demo && (
          <button type="button" className="secondary" disabled={busy} onClick={() => onConnect(demo)}>
            Use demo recipient
          </button>
        )}
      </div>
      {varial === "missing on phone" && !demo && (
        <>
          <Notice tone="info">{NO_VARIAL_ON_PHONE}</Notice>
          <CopyLink path={window.location.pathname} label="Link to this page" />
        </>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </>
  );
}
