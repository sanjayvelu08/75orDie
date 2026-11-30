export const SYNC_POLL_INTERVAL_MS = 10_000;
export const SYNC_MIN_TRIGGER_GAP_MS = 2_000;
export const SYNC_MAX_BACKOFF_MS = 30_000;

export class OfflineError extends Error {
  constructor(message = "You appear to be offline.") {
    super(message);
    this.name = "OfflineError";
  }
}

export function isNavigatorOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function delayWithSignal(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Executes fetch with safe retries on transient network errors or 502/503/504.
 * Callers must only use this for reads or idempotent / version-guarded writes.
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit & { maxRetries?: number } = {}
): Promise<Response> {
  const { maxRetries = 2, ...fetchInit } = init;
  const delays = [600, 1500, 3000];

  if (!isNavigatorOnline()) {
    throw new OfflineError();
  }

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (!isNavigatorOnline()) {
      throw new OfflineError();
    }

    try {
      const response = await fetch(input, fetchInit);
      const isTransientGateway =
        response.status === 502 || response.status === 503 || response.status === 504;

      if (!isTransientGateway || attempt === maxRetries) {
        return response;
      }

      await delayWithSignal(delays[attempt] ?? 1500, fetchInit.signal);
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      if (!isNavigatorOnline()) {
        throw new OfflineError();
      }
      lastError = error;
      if (attempt === maxRetries) {
        throw error;
      }
      await delayWithSignal(delays[attempt] ?? 1500, fetchInit.signal);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Network request failed.");
}
