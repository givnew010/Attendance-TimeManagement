import type { AuthSession, ProblemDetails } from '../shared/types';

// حالة الرموز محفوظة في ذاكرة JavaScript فقط (آمنة ضد سرقة localStorage)
let accessTokenMemory: string | null = null;
let refreshTokenMemory: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export class ApiError extends Error {
  public readonly status: number;
  public readonly title: string;
  public readonly detail: string;
  public readonly traceId?: string;
  public readonly problem?: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail || problem.title || 'حدث خطأ غير متوقع في الاتصال بالخادم.');
    this.name = 'ApiError';
    this.status = problem.status;
    this.title = problem.title;
    this.detail = problem.detail;
    this.traceId = problem.traceId;
    this.problem = problem;
  }
}

export function setAuthTokens(access: string | null, refresh: string | null): void {
  accessTokenMemory = access;
  refreshTokenMemory = refresh;
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function setUnauthorizedHandler(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefreshToken(): Promise<boolean> {
  if (!refreshTokenMemory) return false;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch('/api/v1/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: refreshTokenMemory }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as AuthSession;
        accessTokenMemory = data.accessToken;
        refreshTokenMemory = data.refreshToken;
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function parseProblem(res: Response): Promise<ApiError> {
  try {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('json')) {
      const json = (await res.json()) as Partial<ProblemDetails>;
      return new ApiError({
        type: json.type || 'about:blank',
        title: json.title || `خطأ (${res.status})`,
        status: json.status || res.status,
        detail: json.detail || 'تعذر تنفيذ الطلب، يرجى التحقق من البيانات والصلاحيات.',
        traceId: json.traceId,
        errors: json.errors,
      });
    }
  } catch {
    // fallback below
  }
  return new ApiError({
    type: 'about:blank',
    title: `خطأ في الخادم (${res.status})`,
    status: res.status,
    detail: res.statusText || 'حدث خطأ أثناء معالجة الطلب.',
  });
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }

  const res = await fetch(path, { ...options, headers });

  if (res.status === 401 && retryOn401 && !path.includes('/auth/login') && !path.includes('/auth/refresh')) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return apiFetch<T>(path, options, false);
    }
    setAuthTokens(null, null);
    if (onUnauthorizedCallback) onUnauthorizedCallback();
    throw await parseProblem(res);
  }

  if (!res.ok) {
    throw await parseProblem(res);
  }

  return (await res.json()) as T;
}

export async function apiDownloadFile(path: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  if (accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    throw await parseProblem(res);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * تصدير CSV محلي آمن للجدول الحالي مع UTF-8 BOM لدعم Excel العربي
 */
export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
