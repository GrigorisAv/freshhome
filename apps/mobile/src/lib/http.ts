import { Platform } from 'react-native';
import type { ApiErrorBody } from '@freshhome/shared';

export const isWeb = Platform.OS === 'web';

/**
 * Base URL of the FreshHome API. The production PWA is served by the API itself,
 * so on web an empty value means "same origin". Native/dev builds set EXPO_PUBLIC_API_URL.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly issues: ApiErrorBody['issues'] = [],
    /** Full error body (e.g. 409 VERSION_CONFLICT carries the server's current item). */
    public readonly body?: unknown,
  ) {
    super(message);
  }
  get isNetwork() {
    return this.code === 'NETWORK';
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Send this text as-is (e.g. a CSV file) instead of a JSON body. */
  rawBody?: string;
  contentType?: string;
  token?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function rawRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  if (!API_URL && !isWeb) throw new ApiError(0, 'API_NOT_CONFIGURED', 'EXPO_PUBLIC_API_URL is not set');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  opts.signal?.addEventListener('abort', () => controller.abort());
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        // Anti-CSRF header required by cookie-authenticated endpoints.
        'X-Requested-With': 'freshhome',
        // Native apps keep the refresh token in the Keychain; browsers get an httpOnly cookie instead.
        ...(isWeb ? {} : { 'X-Token-Transport': 'body' }),
        ...(opts.rawBody !== undefined ? { 'Content-Type': opts.contentType ?? 'text/plain' } : opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.rawBody !== undefined ? opts.rawBody : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: isWeb ? 'include' : 'omit',
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Network request failed');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json = text ? safeJson(text) : undefined;
  if (!res.ok) {
    const b = (json ?? {}) as Partial<ApiErrorBody>;
    throw new ApiError(res.status, b.code ?? 'generic', b.message ?? res.statusText, b.issues, json);
  }
  return json as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
