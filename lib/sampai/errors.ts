/** An error whose message is safe and useful to show to a user. */
export class SampaiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "SampaiError";
  }
}

type HorizonFailure = {
  response?: { status?: number; extras?: unknown; data?: { status?: number; extras?: unknown } };
};

export function httpStatus(error: unknown): number | undefined {
  const response = (error as HorizonFailure)?.response;
  return response?.data?.status ?? response?.status;
}

/** Result codes from a transaction the ledger rejected, or null if the outcome is unknown. */
export function resultCodes(error: unknown): string[] | null {
  const response = (error as HorizonFailure)?.response;
  const extras = (response?.data?.extras ?? response?.extras) as
    | { result_codes?: { transaction?: string; operations?: string[] } }
    | undefined;
  const codes = extras?.result_codes;
  if (!codes) return null;
  return [codes.transaction, ...(codes.operations ?? [])].filter(
    (code): code is string => !!code && code !== "op_success",
  );
}

/** Runs a Horizon read. A missing record becomes null; any other failure is a retryable error. */
export async function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (httpStatus(error) === 404) return null;
    throw new SampaiError("NETWORK", "Could not reach the Stellar network. Please try again.", true);
  }
}
