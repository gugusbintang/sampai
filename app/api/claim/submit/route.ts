import { submitClaim } from "@/lib/server/claims";
import { readFields, respond } from "@/lib/server/http";

export const POST = (request: Request) =>
  respond(async () => {
    const { xdr } = await readFields(request, "xdr");
    return { hash: await submitClaim(xdr) };
  });
