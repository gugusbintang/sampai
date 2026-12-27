import { prepareClaim } from "@/lib/server/claims";
import { clientIp, readFields, respond } from "@/lib/server/http";

export const POST = (request: Request) =>
  respond(async () => {
    const { balanceId, recipient } = await readFields(request, "balanceId", "recipient");
    return { xdr: await prepareClaim(clientIp(request), balanceId, recipient) };
  });
