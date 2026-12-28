import { readFields, respond } from "@/lib/server/http";
import { submitSendOn } from "@/lib/server/sendOn";

export const POST = (request: Request) =>
  respond(async () => {
    const { xdr } = await readFields(request, "xdr");
    return { hash: await submitSendOn(xdr) };
  });
