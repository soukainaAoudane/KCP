export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let csrfToken: string | null = null;

/** The server rotates the CSRF token with the session: forget the cached one after auth changes. */
export function resetCsrf(): void {
  csrfToken = null;
}

async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  const response = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  if (!response.ok) throw new ApiError(response.status, 'CSRF_UNAVAILABLE', 'Service indisponible.');
  csrfToken = ((await response.json()) as { csrfToken: string }).csrfToken;
  return csrfToken;
}

async function readError(response: Response): Promise<ApiError> {
  let payload: { error?: { code?: string; message?: string; details?: unknown } } = {};
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(
    response.status,
    payload.error?.code ?? 'ERROR',
    payload.error?.message ?? 'Une erreur est survenue.',
    payload.error?.details,
  );
}

async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const unsafe = method !== 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (unsafe) headers['X-CSRF-Token'] = await ensureCsrf();

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Impossible de joindre le serveur. Vérifiez votre connexion.');
  }
  if (!response.ok) {
    const error = await readError(response);
    if (unsafe && retry && error.code === 'CSRF_INVALID') {
      csrfToken = null;
      return request<T>(method, path, body, false);
    }
    throw error;
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, form),
};

export function toQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const details = Array.isArray(error.details)
      ? (error.details as { message?: string }[]).map((d) => d.message).filter(Boolean)
      : [];
    return details.length > 0 ? `${error.message} ${details.join(' · ')}` : error.message;
  }
  return error instanceof Error ? error.message : 'Une erreur est survenue.';
}
