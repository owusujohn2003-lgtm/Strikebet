let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'STRIKEBET');
  }
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    credentials: 'include',
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string } & T;
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      data.code,
      data as Record<string, unknown>
    );
  }
  return data;
}

interface ClientCacheEntry<T> {
  data: T;
  expiresAt: number;
}

const clientGetCache = new Map<string, ClientCacheEntry<unknown>>();
const clientInFlight = new Map<string, Promise<unknown>>();

export function invalidateApiCache(urlPrefix?: string): void {
  if (!urlPrefix) {
    clientGetCache.clear();
    return;
  }
  for (const key of clientGetCache.keys()) {
    if (key.startsWith(urlPrefix)) {
      clientGetCache.delete(key);
    }
  }
}

/**
 * Shared client-side GET fetch with TTL caching and in-flight request deduplication.
 * Prevents duplicate API calls across mounting components, rapid tab switches, and re-renders.
 */
export async function cachedApiFetch<T = unknown>(
  url: string,
  ttlMs: number,
  options?: { forceRefresh?: boolean }
): Promise<T> {
  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = clientGetCache.get(url) as ClientCacheEntry<T> | undefined;
    if (cached && now < cached.expiresAt) {
      return cached.data;
    }
  }

  const inFlight = clientInFlight.get(url) as Promise<T> | undefined;
  if (inFlight) {
    return inFlight;
  }

  const promise = apiFetch<T>(url)
    .then((data) => {
      clientGetCache.set(url, {
        data,
        expiresAt: Date.now() + ttlMs,
      });
      if (clientGetCache.size > 100) {
        const oldestKey = clientGetCache.keys().next().value;
        if (oldestKey) clientGetCache.delete(oldestKey);
      }
      return data;
    })
    .finally(() => {
      clientInFlight.delete(url);
    });

  clientInFlight.set(url, promise);
  return promise;
}

export function formatGhs(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `GHS ${safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function createIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}
