import { SampaiError } from "@/lib/sampai";

const MAX_FIELD_LENGTH = 10_000;

/** The last address is the one added by the nearest proxy; earlier ones can be made up by the client. */
export const clientIp = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";

export async function readFields<Name extends string>(request: Request, ...names: Name[]) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const fields = {} as Record<Name, string>;
  for (const name of names) {
    const value = body?.[name];
    if (typeof value !== "string" || !value || value.length > MAX_FIELD_LENGTH) {
      throw new SampaiError("BAD_REQUEST", `"${name}" is missing or not valid.`);
    }
    fields[name] = value;
  }
  return fields;
}

const STATUS: Record<string, number> = {
  RATE_LIMITED: 429,
  STALE: 409,
  GONE: 410,
  WRONG_WALLET: 403,
  NETWORK: 502,
  BUSY: 503,
  PENDING: 503,
  SPONSOR_LOW: 503,
  SPONSOR_MISSING: 503,
  UNKNOWN_RESULT: 504,
};

export async function respond(work: () => Promise<object>): Promise<Response> {
  try {
    return Response.json(await work());
  } catch (error) {
    if (error instanceof SampaiError) {
      return Response.json({ code: error.code, message: error.message }, { status: STATUS[error.code] ?? 400 });
    }
    console.error("Unexpected error:", error instanceof Error ? error.message : "unknown");
    return Response.json(
      { code: "INTERNAL", message: "Something went wrong on our side. Your USDC is still safe." },
      { status: 500 },
    );
  }
}
