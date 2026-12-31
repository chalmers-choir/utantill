export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const errorMessage = (value: unknown, fallback: string) =>
  value && typeof value === "object" && "message" in value && typeof value.message === "string" && value.message
    ? value.message
    : fallback;

// Keep the generated client as the single HTTP transport; only adapt its result
// to the exceptions expected by the existing feature and query code.
export async function api<T>(request: Promise<{ data?: T; error?: unknown; response?: Response }>): Promise<T> {
  const result = await request;
  if (result.response?.ok && result.data !== undefined) return result.data;
  throw new ApiError(
    result.response?.status ?? 0,
    errorMessage(result.error, "Request failed. Check your connection."),
  );
}
