import { hash, Keypair } from "@stellar/stellar-sdk";
import { SampaiError } from "@/lib/sampai";

/**
 * A Stellar account can only have one transaction in flight per sequence number. Giving each open
 * claim its own "channel" account lets several people claim at the same moment.
 */
const CHANNEL_COUNT = 10;
const HOUR_MS = 3_600_000;

type Lease = { channel: string; expiresAt: number };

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

/** Keeps leases and claim limits in memory, which is enough for a single server process. */
export class ClaimDesk {
  private leases = new Map<string, Lease>();
  private claimsByIp = new Map<string, Map<string, number>>();

  constructor(
    private channels: readonly string[],
    private claimsPerHour: number,
  ) {}

  /** Reserves a channel for this payment. Asking again for the same payment returns the same channel. */
  open(ip: string, balanceId: string, expiresAt: number, now = Date.now()): string {
    this.forgetOld(now);
    const claims = this.claimsByIp.get(ip) ?? new Map<string, number>();
    if (!claims.has(balanceId) && claims.size >= this.claimsPerHour) {
      throw new SampaiError("RATE_LIMITED", "Too many claims from this network. Please try again in an hour.");
    }
    const busy = new Set([...this.leases.values()].map((lease) => lease.channel));
    const channel =
      this.leases.get(balanceId)?.channel ?? this.channels.find((candidate) => !busy.has(candidate));
    if (!channel) throw new SampaiError("BUSY", "Many people are claiming right now. Please try again shortly.", true);

    if (!claims.has(balanceId)) claims.set(balanceId, now);
    this.claimsByIp.set(ip, claims);
    this.leases.set(balanceId, { channel, expiresAt });
    return channel;
  }

  holds(balanceId: string, channel: string): boolean {
    return this.leases.get(balanceId)?.channel === channel;
  }

  close(balanceId: string): void {
    this.leases.delete(balanceId);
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
    Number(process.env.CLAIMS_PER_HOUR) || 5,
  );
  return shared.sampaiClaimDesk;
}
