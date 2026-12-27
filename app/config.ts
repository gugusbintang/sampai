import { DEFAULT_RECLAIM_SECONDS } from "@/lib/sampai";

export const RECLAIM_SECONDS = Number(process.env.NEXT_PUBLIC_RECLAIM_SECONDS) || DEFAULT_RECLAIM_SECONDS;
