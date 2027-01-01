import { channelKeypairs, ClaimDesk, getSponsor } from "@/lib/server/channels";

/**
 * Test files run side by side and share the sponsor's ten channels. Each file takes its own part of
 * them, because a real server is also the only one that uses its channels.
 */
export function useChannels(from: number, to: number, requestsPerHour = 30): void {
  const channels = channelKeypairs(getSponsor()).slice(from, to).map((key) => key.publicKey());
  Object.assign(globalThis, { sampaiClaimDesk: new ClaimDesk(channels, requestsPerHour) });
}
