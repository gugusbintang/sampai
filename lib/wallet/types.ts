import type { Transaction } from "@stellar/stellar-sdk";

export type Wallet = {
  kind: "demo" | "varial";
  address: string;
  sign(transaction: Transaction): Promise<Transaction>;
};
