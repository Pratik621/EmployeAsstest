const TOKEN_KEY = 'token';
// In production the API lives on another host (set VITE_API_URL). In dev the Vite proxy handles /api.
const API = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '') + '/api';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  status: number;
  errors?: { field: string; message: string }[];
  constructor(status: number, message: string, errors?: { field: string; message: string }[]) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(API + path, {
    method,
    headers: { ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    setToken(null);
    if (!location.pathname.startsWith('/login')) location.href = `/login?from=${encodeURIComponent(location.pathname + location.search)}`;
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const detail = j.errors?.length ? `: ${j.errors.map((e: any) => e.message).join(', ')}` : '';
    throw new ApiError(res.status, (j.message ?? 'Request failed') + (j.errors ? detail : ''), j.errors);
  }
  return res.json();
}

/** Builds a query string, skipping empty values. */
export const qs = (p: Record<string, unknown>) => {
  const s = new URLSearchParams();
  Object.entries(p).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && s.set(k, String(v)));
  const t = s.toString();
  return t ? `?${t}` : '';
};

export const api = {
  get: <T = any>(p: string) => request<T>('GET', p),
  post: <T = any>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T = any>(p: string, b?: unknown) => request<T>('PUT', p, b ?? {}),
  del: <T = any>(p: string) => request<T>('DELETE', p),
  /** Downloads a file response (Excel etc.) through fetch so the auth header is sent. */
  async download(path: string, fileName: string) {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new ApiError(res.status, 'Download failed');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.click();
    URL.revokeObjectURL(url);
  },
  async blobUrl(path: string) {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new ApiError(res.status, 'Not found');
    return URL.createObjectURL(await res.blob());
  },
};
