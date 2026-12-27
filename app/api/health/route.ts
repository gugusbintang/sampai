import { isSponsorReady } from "@/lib/server/claims";

export const dynamic = "force-dynamic";

export const GET = async () => Response.json({ network: "testnet", sponsorReady: await isSponsorReady() });
