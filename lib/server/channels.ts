import { hash, Keypair } from "@stellar/stellar-sdk";
import { SampaiError } from "@/lib/sampai";

/**
 * A Stellar account can only have one transaction in flight per sequence number. Giving each open
 * claim its own "channel" account lets several people claim at the same moment.
 */
const CHANNEL_COUNT = 10;
/** Unfinished requests one IP may have open, so it cannot reserve every channel by itself. */
const MAX_OPEN_PER_IP = 5;
const DEFAULT_REQUESTS_PER_HOUR = 30;
const HOUR_MS = 3_600_000;
/** Extra time before a channel is reused, in case ledger and server clocks differ. */
export const LEASE_MARGIN_MS = 15_000;

type Lease = { ip: string; channel: string; expiresAt: number; issuedHash?: string };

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

/** Keeps leases and limits in memory, which is enough for a single server process. */
export class ClaimDesk {
  private leases = new Map<string, Lease>();
  private claimsByIp = new Map<string, Map<string, number>>();

  constructor(
    private channels: readonly string[],
    private claimsPerHour: number,
  ) {}

  /**
   * Reserves a channel and counts the request towards the IP limit. Asking again with the same key
   * (a claim uses its balance ID) returns the same channel and is not counted twice.
   */
  open(ip: string, key: string, expiresAt: number, now = Date.now()): string {
    this.forgetOld(now);
    const claims = this.claimsByIp.get(ip) ?? new Map<string, number>();
    if (!claims.has(key) && claims.size >= this.claimsPerHour) {
      throw new SampaiError("RATE_LIMITED", "Too many requests from this network. Please try again in an hour.");
    }
    const open = [...this.leases.values()];
    if (!this.leases.has(key) && open.filter((lease) => lease.ip === ip).length >= MAX_OPEN_PER_IP) {
      throw new SampaiError("BUSY", "You have several unfinished requests. Please try again in two minutes.", true);
    }
    const busy = new Set(open.map((lease) => lease.channel));
    const channel =
      this.leases.get(key)?.channel ?? this.channels.find((candidate) => !busy.has(candidate));
    if (!channel) throw new SampaiError("BUSY", "Many people are using Sampai right now. Please try again shortly.", true);

    if (!claims.has(key)) claims.set(key, now);
    this.claimsByIp.set(ip, claims);
    this.leases.set(key, { ip, channel, expiresAt });
    return channel;
  }

  holds(balanceId: string, channel: string): boolean {
    return this.leases.get(balanceId)?.channel === channel;
  }

  /** Remembers the exact transaction we handed out, so an edited one is refused even if signed again. */
  recordIssued(key: string, hash: string): void {
    const lease = this.leases.get(key);
    if (lease) lease.issuedHash = hash;
  }

  findByChannel(channel: string): (Lease & { key: string }) | undefined {
    for (const [key, lease] of this.leases) if (lease.channel === channel) return { key, ...lease };
  }

  close(key: string): void {
    this.leases.delete(key);
  }

  private forgetOld(now: number): void {
    for (const [balanceId, lease] of this.leases) {
      if (lease.expiresAt <= now) this.leases.delete(balanceId);
    }
    for (const [ip, claims] of this.claimsByIp) {
      for (const [balanceId, startedAt] of claims) {
        if (startedAt <= now - HOUR_MS) claims.delete(balanceId);
      }
      if (claims.size === 0) this.claimsByIp.delete(ip);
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
