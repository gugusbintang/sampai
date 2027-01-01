import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sampai: USDC that arrives",
  description: "Send USDC to a Stellar address that isn't ready to receive it.",
  referrer: "no-referrer",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="banner">Testnet demo, not real money</div>
        <header>
          <Link href="/" className="brand">
            Sampai
          </Link>
          <nav>
            <Link href="/">Send</Link>
            <Link href="/receive">Receive</Link>
            <Link href="/sent">Sent payments</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
