import { isSponsorReady } from "@/lib/server/funds";

export const dynamic = "force-dynamic";

export const GET = async () => Response.json({ network: "testnet", sponsorReady: await isSponsorReady() });
