export function isRetryableApiError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return false;
  }

  const status = 'status' in error ? error.status : undefined;
  return (
    status === 0 ||
    status === 408 ||
    status === 429 ||
    (typeof status === 'number' && status >= 500)
  );
}

export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  options: {
    attempts?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    random?: () => number;
    wait?: (milliseconds: number) => Promise<void>;
  } = {},
): Promise<T> {
  const {
    attempts = 3,
    baseDelayMs = 250,
    maxDelayMs = 2_000,
    random = Math.random,
    wait = (milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
  } = options;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt + 1 >= attempts || !isRetryableApiError(error)) {
        throw error;
      }
      const backoff = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      const jitteredDelay = Math.round(backoff * (0.5 + random()));
      await wait(jitteredDelay);
    }
  }
}
