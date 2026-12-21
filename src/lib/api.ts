const rawBase = (import.meta.env?.VITE_API_URL || '').trim().replace(/\/+$/, '');

export const API_BASE = rawBase;

export function apiUrl(path: string): string {
  if (!path.startsWith('/')) return `${API_BASE}/${path}`;
  return `${API_BASE}${path}`;
}

export function wsUrl(query: string): string {
  if (API_BASE) {
    try {
      const parsed = new URL(API_BASE);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws?${query}`;
    } catch {
      // fall back to current origin
    }
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?${query}`;
}

export async function parseJsonSafe<T = Record<string, unknown>>(res: Response): Promise<{
  data: T | null;
  isHtmlFallback: boolean;
}> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    const text = await res.text().catch(() => '');
    const looksHtml = ct.includes('text/html') || /^\s*<!doctype html|^\s*<html/i.test(text);
    return { data: null, isHtmlFallback: looksHtml };
  }
  try {
    return { data: (await res.json()) as T, isHtmlFallback: false };
  } catch {
    return { data: null, isHtmlFallback: false };
  }
}
