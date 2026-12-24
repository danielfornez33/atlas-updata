import { ApiClientError, buildQuery, type QueryValue } from './hooks';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new ApiClientError('No se pudo conectar con el servidor local (BFF). ¿Está corriendo?', 0);
  }
  if (!response.ok) {
    if (response.status === 401 && !url.includes('/auth/login')) {
      window.dispatchEvent(new CustomEvent('atlas:unauthorized'));
    }
    let message = `Error ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string; detail?: string };
      message = body?.error || body?.detail || message;
    } catch {
      // Respuesta sin cuerpo JSON
    }
    throw new ApiClientError(message, response.status);
  }
  return (await response.json()) as T;
}

/**
 * Cliente del BFF local. Todas las llamadas van a `/api/*`;
 * la clave de la fuente de datos permanece exclusivamente en el servidor.
 */
export const api = {
  get<T>(path: string, params?: Record<string, QueryValue>): Promise<T> {
    return request<T>(`/api${path}${buildQuery(params)}`);
  },
  post<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(`/api${path}`, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
  },
  patch<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(`/api${path}`, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) });
  },
  put<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(`/api${path}`, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) });
  },
  delete<T>(path: string): Promise<T> {
    return request<T>(`/api${path}`, { method: 'DELETE' });
  },
  /** Proxy autenticado hacia las consultas analíticas de mercado (con caché y validación de rutas). */
  market<T>(path: string, params?: Record<string, QueryValue>): Promise<T> {
    return request<T>(`/api/market/${path.replace(/^\/+/, '')}${buildQuery(params)}`);
  },
};
