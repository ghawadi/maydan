// Tiny fetch wrapper for the Maydan API.

export class ApiError extends Error {
  code: string;
  status: number;
  detail?: string;
  constructor(code: string, status: number, detail?: string) {
    super(code);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method || (opts.body !== undefined ? 'POST' : 'GET');
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (err) {
    throw new ApiError('network', 0);
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new ApiError(data?.error || `http_${res.status}`, res.status, data?.detail);
  }
  return data as T;
}

export function errCode(err: unknown): string {
  if (err instanceof ApiError) return err.code;
  if (err && typeof err === 'object' && 'code' in err) return String((err as any).code);
  return 'unknown';
}
