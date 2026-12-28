import { clientIp, readFields, respond } from "@/lib/server/http";
import { prepareSendOn } from "@/lib/server/sendOn";

export const POST = (request: Request) =>
  respond(async () => {
    const { from, to, amount } = await readFields(request, "from", "to", "amount");
    return { xdr: await prepareSendOn(clientIp(request), from, to, amount) };
  });
