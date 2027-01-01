import { Account, Asset, Keypair, MuxedAccount, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, test } from "vitest";
import {
  assertClaimIsExpected,
  assertSendOnIsExpected,
  assertValidAmount,
  buildClaim,
  buildReclaim,
  buildSend,
  buildSendOn,
  expiresAt,
  formatAmount,
  NETWORK_PASSPHRASE,
  parseHeldPayment,
  USDC,
  verifyClaim,
  verifySendOn,
  type ClaimParams,
} from "@/lib/sampai";

const [sender, recipient, sponsor, channel, stranger] = Array.from({ length: 5 }, () => Keypair.random());
const balanceId = "00000000" + "ab".repeat(32);
const types = (transaction: Transaction) => transaction.operations.map((operation) => operation.type);

const sendParams = {
  sender: new Account(sender.publicKey(), "1"),
  recipient: recipient.publicKey(),
  amount: "10",
  reclaimSeconds: 20,
};

const claimParams = (overrides: Partial<ClaimParams> = {}): ClaimParams => ({
  channel: new Account(channel.publicKey(), "7"),
  sponsor: sponsor.publicKey(),
  recipient: recipient.publicKey(),
  balanceId,
  needsAccount: true,
  needsTrustline: true,
  maxTime: expiresAt(),
  ...overrides,
});

describe("buildSend", () => {
  test("pays directly only when the recipient is ready", () => {
    expect(types(buildSend({ ...sendParams, status: "READY" }))).toEqual(["payment"]);
    for (const status of ["NO_ACCOUNT", "NO_TRUSTLINE"] as const) {
      expect(types(buildSend({ ...sendParams, status }))).toEqual(["createClaimableBalance"]);
    }
  });

  test("refuses sending to yourself", () => {
    expect(() => buildSend({ ...sendParams, recipient: sender.publicKey(), status: "READY" })).toThrow(/own/);
  });

  test.each(["", "0", "0.99", "-5", "1e3", "abc", "1.12345678", "9".repeat(30)])("refuses amount %j", (amount) => {
    expect(() => assertValidAmount(amount)).toThrow();
  });

  test.each([["10.0000000", "10"], ["1.5000000", "1.5"], ["100", "100"]])("formats %s as %s", (input, output) => {
    expect(formatAmount(input)).toBe(output);
  });
});

describe("buildClaim and buildReclaim", () => {
  test("sponsors only what the recipient lacks, in the right order", () => {
    expect(types(buildClaim(claimParams()))).toEqual([
      "beginSponsoringFutureReserves",
      "createAccount",
      "changeTrust",
      "endSponsoringFutureReserves",
      "claimClaimableBalance",
    ]);
    expect(types(buildClaim(claimParams({ needsAccount: false })))).toEqual([
      "beginSponsoringFutureReserves",
      "changeTrust",
      "endSponsoringFutureReserves",
      "claimClaimableBalance",
    ]);
    expect(types(buildClaim(claimParams({ needsAccount: false, needsTrustline: false })))).toEqual([
      "claimClaimableBalance",
    ]);
  });

  test("reclaim is a single claim by the sender", () => {
    expect(types(buildReclaim(new Account(sender.publicKey(), "1"), balanceId))).toEqual(["claimClaimableBalance"]);
  });
});

describe("S.1 verifyClaim", () => {
  const verify = (transaction: Transaction) =>
    verifyClaim(transaction.toXDR(), sponsor.publicKey(), [channel.publicKey()]);
  const signed = (transaction: Transaction, signer = recipient) => {
    transaction.sign(signer);
    return transaction;
  };
  /** Rebuilds a valid claim after changing its list of operations, as an attacker would. */
  const tampered = (change: (operations: ReturnType<typeof validOperations>) => void, fee = "10000") => {
    const operations = validOperations();
    change(operations);
    const builder = new TransactionBuilder(new Account(channel.publicKey(), "7"), {
      fee,
      networkPassphrase: NETWORK_PASSPHRASE,
      timebounds: { minTime: 0, maxTime: expiresAt() },
    });
    operations.forEach((operation) => builder.addOperation(operation));
    return signed(builder.build());
  };
  const validOperations = (to = recipient.publicKey()) => [
    Operation.beginSponsoringFutureReserves({ sponsoredId: to, source: sponsor.publicKey() }),
    Operation.createAccount({ destination: to, startingBalance: "0", source: sponsor.publicKey() }),
    Operation.changeTrust({ asset: USDC, source: to }),
    Operation.endSponsoringFutureReserves({ source: to }),
    Operation.claimClaimableBalance({ balanceId, source: to }),
  ];

  test("accepts an untouched claim signed by the recipient", () => {
    expect(verify(tampered(() => {}))).toMatchObject({
      recipient: recipient.publicKey(),
      balanceId,
      needsAccount: true,
      needsTrustline: true,
    });
  });

  test("T7: refuses an added operation", () => {
    const steal = Operation.payment({
      destination: stranger.publicKey(),
      asset: Asset.native(),
      amount: "100",
      source: sponsor.publicKey(),
    });
    expect(() => verify(tampered((operations) => operations.unshift(steal)))).toThrow(/changed/);
  });

  test("T7: refuses another asset", () => {
    const other = Operation.changeTrust({
      asset: new Asset("USDC", stranger.publicKey()),
      source: recipient.publicKey(),
    });
    expect(() => verify(tampered((operations) => (operations[2] = other)))).toThrow(/changed/);
  });

  test("T7: refuses another recipient", () => {
    const other = Operation.createAccount({
      destination: stranger.publicKey(),
      startingBalance: "0",
      source: sponsor.publicKey(),
    });
    expect(() => verify(tampered((operations) => (operations[1] = other)))).toThrow(/changed/);
  });

  test("refuses a starting balance, a different order and a higher fee", () => {
    const gift = Operation.createAccount({
      destination: recipient.publicKey(),
      startingBalance: "500",
      source: sponsor.publicKey(),
    });
    expect(() => verify(tampered((operations) => (operations[1] = gift)))).toThrow(/changed/);
    expect(() =>
      verify(tampered((operations) => operations.splice(1, 2, operations[2], operations[1]))),
    ).toThrow(/changed/);
    expect(() => verify(tampered(() => {}, "5000000"))).toThrow(/changed/);
  });

  test("refuses a wrong source, an expired claim and one valid for too long", () => {
    const wrongSource = claimParams({ channel: new Account(stranger.publicKey(), "7") });
    expect(() => verify(signed(buildClaim(wrongSource)))).toThrow(/source/);
    expect(() => verify(signed(buildClaim(claimParams({ maxTime: expiresAt() - 200 }))))).toThrow(/expired/);
    expect(() => verify(signed(buildClaim(claimParams({ maxTime: expiresAt() + 600 }))))).toThrow(/too long/);
  });

  test("refuses a missing or foreign signature, and garbage", () => {
    expect(() => verify(buildClaim(claimParams()))).toThrow(/not signed/);
    expect(() => verify(signed(buildClaim(claimParams()), stranger))).toThrow(/not signed/);
    expect(() => verifyClaim("garbage", sponsor.publicKey(), [])).toThrow(/not a valid/);
  });
});

describe("C.2 verifySendOn", () => {
  const [from, to] = [recipient.publicKey(), sender.publicKey()];
  const sendOn = (operations: ReturnType<typeof Operation.payment>[], fee = "10000") => {
    const builder = new TransactionBuilder(new Account(channel.publicKey(), "7"), {
      fee,
      networkPassphrase: NETWORK_PASSPHRASE,
      timebounds: { minTime: 0, maxTime: expiresAt() },
    });
    operations.forEach((operation) => builder.addOperation(operation));
    const transaction = builder.build();
    transaction.sign(recipient);
    return transaction;
  };
  const payment = (overrides = {}) =>
    Operation.payment({ destination: to, asset: USDC, amount: "1", source: from, ...overrides });
  const verify = (transaction: Transaction) => verifySendOn(transaction.toXDR(), [channel.publicKey()]);

  test("accepts what buildSendOn makes, and keeps only the owner's signature", () => {
    const params = { from, to, amount: "1", channel: new Account(channel.publicKey(), "7"), maxTime: expiresAt() };
    const transaction = buildSendOn(params);
    transaction.sign(recipient, stranger);
    expect(verify(transaction).transaction.signatures).toHaveLength(1);
    expect(types(transaction)).toEqual(["payment"]);
  });

  test("T12: refuses another asset, an added operation, a higher fee and a tiny amount", () => {
    expect(() => verify(sendOn([payment({ asset: Asset.native() })]))).toThrow(/changed/);
    expect(() => verify(sendOn([payment(), payment({ asset: Asset.native(), source: channel.publicKey() })]))).toThrow(
      /changed/,
    );
    expect(() => verify(sendOn([payment()], "5000000"))).toThrow(/changed/);
    expect(() => verify(sendOn([payment({ amount: "0.5" })]))).toThrow(/minimum/);
  });

  test("never lets the channel itself be the payer, and needs the owner's signature", () => {
    expect(() => verify(sendOn([payment({ source: channel.publicKey() })]))).toThrow(/not signed/);
    expect(() => verify(sendOn([payment({ source: undefined })]))).toThrow(/not a payment/);
    expect(() => verify(sendOn([payment({ source: stranger.publicKey() })]))).toThrow(/not signed/);
  });
});

describe("R2: the browser checks a transaction before its owner signs", () => {
  const [me, channelKey] = [recipient.publicKey(), channel.publicKey()];
  const seen = { recipient: me, balanceId };
  const payment = { from: me, to: sender.publicKey(), amount: "1.50" };
  const sendOn = (overrides = {}) =>
    buildSendOn({ ...payment, channel: new Account(channelKey, "7"), maxTime: expiresAt(), ...overrides });
  /** Copies a transaction and adds a payment from the user, as a hacked server would. */
  const withTheft = (original: Transaction) => {
    const copy = TransactionBuilder.cloneFrom(original);
    return copy
      .addOperation(Operation.payment({ source: me, destination: stranger.publicKey(), asset: USDC, amount: "9" }))
      .build();
  };
  const mismatch = /doesn't match your payment. Nothing was signed/;

  test.each([
    ["a new account", {}],
    ["an account without USDC", { needsAccount: false }],
    ["a ready account", { needsAccount: false, needsTrustline: false }],
    ["a device clock that is 50 seconds behind", { maxTime: expiresAt() + 50 }],
  ])("accepts our own claim for %s", (_name, overrides) => {
    expect(() => assertClaimIsExpected(buildClaim(claimParams(overrides)), seen)).not.toThrow();
  });

  test.each([
    ["an added operation", () => withTheft(buildClaim(claimParams()))],
    ["another payment", () => buildClaim(claimParams({ balanceId: "00000000" + "cd".repeat(32) }))],
    ["another recipient", () => buildClaim(claimParams({ recipient: stranger.publicKey() }))],
    ["the user paying the fee", () => buildClaim(claimParams({ channel: new Account(me, "7") }))],
    ["the user as sponsor", () => buildClaim(claimParams({ sponsor: me }))],
    ["the user as sponsor, hidden in a muxed address", () =>
      buildClaim(claimParams({ sponsor: new MuxedAccount(new Account(me, "0"), "1").accountId() }))],
    ["a long lifetime", () => buildClaim(claimParams({ maxTime: expiresAt() + 300 }))],
    ["no time limit", () => buildClaim(claimParams({ maxTime: 0 }))],
  ])("refuses a claim with %s", (_name, build) => {
    expect(() => assertClaimIsExpected(build(), seen)).toThrow(mismatch);
  });

  test("accepts our own payment, however the amount is written", () => {
    expect(() => assertSendOnIsExpected(sendOn(), payment)).not.toThrow();
    expect(() => assertSendOnIsExpected(sendOn({ amount: "1.5" }), payment)).not.toThrow();
  });

  test.each([
    ["an added operation", () => withTheft(sendOn())],
    ["another destination", () => sendOn({ to: stranger.publicKey() })],
    ["another amount", () => sendOn({ amount: "15" })],
    ["the user paying the fee", () => sendOn({ channel: new Account(me, "7") })],
    ["no time limit", () => sendOn({ maxTime: 0 })],
  ])("refuses a payment with %s", (_name, build) => {
    expect(() => assertSendOnIsExpected(build(), payment)).toThrow(mismatch);
  });
});

describe("parseHeldPayment", () => {
  const record = {
    id: balanceId,
    asset: USDC.toString(),
    amount: "10.0000000",
    sponsor: sender.publicKey(),
    claimants: [
      { destination: recipient.publicKey(), predicate: { unconditional: true } },
      { destination: sender.publicKey(), predicate: { not: { abs_before_epoch: "1800000000" } } },
    ],
  };
  const parse = (value: object) => parseHeldPayment(value as Parameters<typeof parseHeldPayment>[0]);

  test("reads sender, recipient and return date", () => {
    expect(parse(record)).toEqual({
      id: balanceId,
      amount: "10.0000000",
      sender: sender.publicKey(),
      recipient: recipient.publicKey(),
      reclaimableAt: 1_800_000_000_000,
    });
  });

  test("ignores other assets and other shapes", () => {
    expect(parse({ ...record, asset: "native" })).toBeNull();
    expect(parse({ ...record, claimants: record.claimants.slice(0, 1) })).toBeNull();
  });
});
