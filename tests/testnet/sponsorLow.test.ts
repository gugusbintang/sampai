import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { expect, test, vi } from "vitest";
import { horizon } from "@/lib/sampai";
import { prepareClaim } from "@/lib/server/claims";
import { newSender, send } from "@/scripts/flows";

/** Needs the .env made by `npm run setup`. */
process.loadEnvFile(".env");

test("S.2: a sponsor below 50 available XLM refuses new claims", async () => {
  const sponsor = Keypair.fromSecret(process.env.SPONSOR_SECRET!).publicKey();
  const recipient = Keypair.random().publicKey();
  const { balanceId } = await send(await newSender(), recipient, "1");

  const load = horizon.loadAccount.bind(horizon);
  vi.spyOn(horizon, "loadAccount").mockImplementation(async (address) => {
    const account = await load(address);
    if (address !== sponsor) return account;
    const balances = account.balances.map((line) => ({ ...line, balance: "50.5" }));
    return { ...account, balances } as Horizon.AccountResponse;
  });
  await expect(prepareClaim("ip", balanceId, recipient)).rejects.toMatchObject({
    code: "SPONSOR_LOW",
    message: "Sponsor is out of funds. Your USDC is still safe.",
  });
});
