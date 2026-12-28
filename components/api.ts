import { SampaiError } from "@/lib/sampai";

export async function post(path: string, body: object): Promise<Record<string, string>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SampaiError("NETWORK", "Could not reach the server. Please try again.", true);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new SampaiError(data.code ?? "INTERNAL", data.message ?? "Something went wrong.");
  return data;
}
