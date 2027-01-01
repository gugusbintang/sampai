import { hash, Keypair } from "@stellar/stellar-sdk";
import { SampaiError } from "@/lib/sampai";

/**
 * The sponsor's helper accounts. Each one can have a single transaction in flight, so ten of them let
 * several people finish at the same moment.
 */
const CHANNEL_COUNT = 10;
/** Unfinished requests one IP may have open. */
const MAX_OPEN_PER_IP = 5;
/** Unfinished requests kept in memory for everyone together. */
const MAX_ISSUED = 5_000;
/** How long a signed transaction waits for its channel before we give up. */
const LOCK_WAIT_MS = 20_000;
const LOCK_POLL_MS = 200;
const DEFAULT_REQUESTS_PER_HOUR = 30;
const HOUR_MS = 3_600_000;
/** Extra time before a request is forgotten, in case ledger and server clocks differ. */
const CLOCK_MARGIN_MS = 15_000;

/** A transaction we handed out. The hash is empty until the transaction has been built. */
export type Issued = { ip: string; key: string; channel: string; expiresAt: number; hash: string };

export function getSponsor(): Keypair {
  try {
    return Keypair.fromSecret(process.env.SPONSOR_SECRET ?? "");
  } catch {
    throw new SampaiError("SPONSOR_MISSING", "The sponsor is not set up. Run `npm run setup` first.");
  }
}

/** Channel keys are derived from the sponsor key, so there is only one secret to look after. */
export function channelKeypairs(sponsor: Keypair): Keypair[] {
  return Array.from({ length: CHANNEL_COUNT }, (_, index) =>
    Keypair.fromRawEd25519Seed(
      Buffer.from(hash(Buffer.from(`sampai-channel-${index}:${sponsor.secret()}`))),
    ),
  );
}

/**
 * Keeps requests and limits in memory, which is enough for a single server process.
 *
 * Asking for a transaction never reserves a channel, so people who do not sign cannot block others.
 * A channel is locked only while a transaction that its owner already signed is being submitted.
 */
export class ClaimDesk {
  private issued = new Map<string, Issued>();
  private requestsByIp = new Map<string, Map<string, number>>();
  /** What each busy channel is submitting: the transaction hash and its result. */
  private sending = new Map<string, { hash: string; result: Promise<string> }>();

  constructor(
    private channels: readonly string[],
    private requestsPerHour: number,
  ) {}

  /**
   * Picks the channel with the least work and counts the request towards the IP limits. Asking again
   * with the same key (a claim uses its balance ID) replaces the earlier request and is not counted twice.
   */
  open(ip: string, key: string, expiresAt: number, now = Date.now()): Issued {
    this.forgetOld(now);
    const requests = this.requestsByIp.get(ip) ?? new Map<string, number>();
    if (!requests.has(key) && requests.size >= this.requestsPerHour) {
      throw new SampaiError("RATE_LIMITED", "Too many requests from this network. Please try again in an hour.");
    }
    const id = `${ip} ${key}`;
    if (!this.issued.has(id)) {
      const openForIp = [...this.issued.values()].filter((request) => request.ip === ip).length;
      if (openForIp >= MAX_OPEN_PER_IP) {
        throw new SampaiError("BUSY", "You have several unfinished requests. Please try again in two minutes.", true);
      }
      if (this.issued.size >= MAX_ISSUED) {
        throw new SampaiError("BUSY", "Many people are using Sampai right now. Please try again shortly.", true);
      }
    }
    if (!requests.has(key)) requests.set(key, now);
    this.requestsByIp.set(ip, requests);
    const request = { ip, key, channel: this.leastUsedChannel(), expiresAt: expiresAt + CLOCK_MARGIN_MS, hash: "" };
    this.issued.set(id, request);
    return request;
  }

  /** The request behind this exact transaction. An edited transaction has another hash, so it is not found. */
  findIssued(hash: string): Issued | undefined {
    for (const request of this.issued.values()) if (request.hash === hash) return request;
  }

  close(request: Issued): void {
    const id = `${request.ip} ${request.key}`;
    if (this.issued.get(id) === request) this.issued.delete(id);
  }

  /**
   * Runs `submit` while no other transaction uses the channel. A repeat of the transaction that is being
   * submitted right now gets the same result: telling its owner "busy" could make them pay twice.
   */
  async submitAlone(
    channel: string,
    hash: string,
    submit: () => Promise<string>,
    waitMs = LOCK_WAIT_MS,
  ): Promise<string> {
    const deadline = Date.now() + waitMs;
    for (let current = this.sending.get(channel); current; current = this.sending.get(channel)) {
      if (current.hash === hash) return current.result;
      if (Date.now() >= deadline) {
        throw new SampaiError("BUSY", "Many people are using Sampai right now. Please try again shortly.", true);
      }
      await new Promise((done) => setTimeout(done, LOCK_POLL_MS));
    }
    const result = submit().finally(() => this.sending.delete(channel));
    this.sending.set(channel, { hash, result });
    return result;
  }

  private leastUsedChannel(): string {
    const use = new Map(this.channels.map((channel) => [channel, 0]));
    for (const { channel } of this.issued.values()) use.set(channel, (use.get(channel) ?? 0) + 1);
    const idle = this.channels.filter((channel) => !this.sending.has(channel));
    const candidates = idle.length > 0 ? idle : this.channels;
    return candidates.reduce((best, channel) => (use.get(channel)! < use.get(best)! ? channel : best));
  }

  private forgetOld(now: number): void {
    for (const [id, request] of this.issued) {
      if (request.expiresAt <= now) this.issued.delete(id);
    }
    for (const [ip, requests] of this.requestsByIp) {
      for (const [key, startedAt] of requests) {
        if (startedAt <= now - HOUR_MS) requests.delete(key);
      }
      if (requests.size === 0) this.requestsByIp.delete(ip);
    }
  }
}

const shared = globalThis as typeof globalThis & { sampaiClaimDesk?: ClaimDesk };

/** Next.js may load this module once per route, so the desk lives on globalThis. */
export function getClaimDesk(): ClaimDesk {
  shared.sampaiClaimDesk ??= new ClaimDesk(
    channelKeypairs(getSponsor()).map((key) => key.publicKey()),
    Number(process.env.CLAIMS_PER_HOUR) || DEFAULT_REQUESTS_PER_HOUR,
  );
  return shared.sampaiClaimDesk;
}
