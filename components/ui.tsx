"use client";

import { useState, type ReactNode } from "react";
import { explorerTxUrl, SampaiError } from "@/lib/sampai";

export const messageOf = (error: unknown) =>
  error instanceof SampaiError ? error.message : "Something went wrong. Please try again.";

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-6)}`;

export const formatDate = (time: number) =>
  new Date(time).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });

export const Notice = ({ tone, children }: { tone: "error" | "info" | "success"; children: ReactNode }) => (
  <div className={`notice ${tone}`} role={tone === "error" ? "alert" : "status"}>
    {children}
  </div>
);

export const TransactionLink = ({ hash, label = "View transaction" }: { hash: string; label?: string }) => (
  <a href={explorerTxUrl(hash)} target="_blank" rel="noreferrer" data-testid="tx-link" data-hash={hash}>
    {label}
  </a>
);

export function CopyLink({ path }: { path: string }) {
  const [label, setLabel] = useState("Copy link");
  const url = `${window.location.origin}${path}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setLabel("Copied");
    } catch {
      setLabel("Select the link and copy it");
    }
    setTimeout(() => setLabel("Copy link"), 2500);
  };
  return (
    <div className="copy">
      <input readOnly value={url} aria-label="Claim link" onFocus={(event) => event.target.select()} />
      <button type="button" className="secondary" onClick={copy}>
        {label}
      </button>
    </div>
  );
}
