import { Account, Horizon, Keypair, MuxedAccount, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, test, vi } from "vitest";
import { resolve, USDC } from "@/lib/sampai";

const address = Keypair.random().publicKey();

const usdcLine = (overrides = {}) => ({
  asset_type: "credit_alphanum4",
  asset_code: "USDC",
  asset_issuer: USDC.getIssuer(),
  balance: "5.0000000",
  limit: "100.0000000",
  buying_liabilities: "0.0000000",
  is_authorized: true,
  ...overrides,
});

const serverWith = (balances: object[], data_attr = {}) => ({
  loadAccount: vi.fn(async () => ({ balances, data_attr }) as unknown as Horizon.AccountResponse),
});
const serverFailing = (status?: number) => ({
  loadAccount: vi.fn(async () => {
    throw Object.assign(new Error("failed"), { response: status ? { status } : undefined });
  }),
});

describe("C.1 resolve", () => {
  test("READY when the trustline is active and has room", async () => {
    expect(await resolve(serverWith([usdcLine()]), address, "95")).toEqual({ status: "READY" });
  });

  test("NO_ACCOUNT when the ledger has no such account", async () => {
    expect(await resolve(serverFailing(404), address, "1")).toEqual({ status: "NO_ACCOUNT" });
  });

  test("NO_TRUSTLINE when the account has no USDC, or USDC from another issuer", async () => {
    const lookalike = usdcLine({ asset_issuer: address });
    expect(await resolve(serverWith([]), address, "1")).toEqual({ status: "NO_TRUSTLINE" });
    expect(await resolve(serverWith([lookalike]), address, "1")).toEqual({ status: "NO_TRUSTLINE" });
  });

  test.each([
    ["frozen", [usdcLine({ is_authorized: false })], {}, /frozen/],
    ["full", [usdcLine({ limit: "5.5" })], {}, /limit/],
    ["memo required", [usdcLine()], { "config.memo_required": "MQ==" }, /memo/],
  ])("UNSUPPORTED when the account is: %s", async (_name, balances, data, reason) => {
    expect(await resolve(serverWith(balances, data), address, "1")).toEqual({
      status: "UNSUPPORTED",
      reason: expect.stringMatching(reason),
    });
  });

  test.each([
    ["contract", StrKey.encodeContract(Buffer.alloc(32))],
    ["muxed", new MuxedAccount(new Account(address, "0"), "1").accountId()],
    ["malformed", "GABC"],
    ["empty", ""],
  ])("T4: rejects a %s address without calling the network", async (_name, input) => {
    const server = serverWith([]);
    expect((await resolve(server, input, "1")).status).toBe("UNSUPPORTED");
    expect(server.loadAccount).not.toHaveBeenCalled();
  });

  test.each([[500], [undefined]])("a Horizon failure (%s) is retryable, never NO_ACCOUNT", async (status) => {
    await expect(resolve(serverFailing(status), address, "1")).rejects.toMatchObject({
      code: "NETWORK",
      retryable: true,
    });
  });
});
