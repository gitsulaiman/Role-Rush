export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const GET_CACHE_TTL_MS = 30 * 1000;
const responseCache = new Map();
const inflightRequests = new Map();

export function isSafeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getCachedResponse(path, token) {
  const key = `${token || ''}:${path}`;
  const entry = responseCache.get(key);
  if (!entry) return null;
  return {
    data: entry.data,
    stale: Date.now() > entry.expiresAt,
  };
}

export function invalidateApiCache(prefix = '') {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.includes(prefix)) responseCache.delete(key);
  }
}

export async function apiRequest(
  path,
  { token, method = 'GET', body, onAuthError, cache = false, ttlMs = GET_CACHE_TTL_MS } = {}
) {
  const isGet = method === 'GET';
  const cacheKey = `${token || ''}:${path}`;

  if (isGet && cache) {
    const hit = responseCache.get(cacheKey);
    if (hit && Date.now() <= hit.expiresAt) {
      return hit.data;
    }
    if (inflightRequests.has(cacheKey)) {
      return inflightRequests.get(cacheKey);
    }
  }

  const exec = async () => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401) {
      invalidateApiCache();
      if (onAuthError) onAuthError();
      throw new Error('Session expired. Please sign in again.');
    }

    const data = await res.json().catch(() => ({}));
    if (res.status === 403 && data?.code === 'EMAIL_NOT_VERIFIED') {
      invalidateApiCache();
      if (onAuthError) onAuthError();
    }
    if (!res.ok) {
      const err = new Error(data.error || data.message || 'Could not save changes. Please check your inputs.');
      err.status = res.status;
      err.code = data.code;
      throw err;
    }

    if (isGet && cache) {
      responseCache.set(cacheKey, { data, expiresAt: Date.now() + ttlMs });
    } else if (!isGet) {
      invalidateApiCache();
    }
    return data;
  };

  if (isGet && cache) {
    const promise = exec().finally(() => inflightRequests.delete(cacheKey));
    inflightRequests.set(cacheKey, promise);
    return promise;
  }

  return exec();
}

export async function apiUpload(path, { token, formData, onAuthError } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    body: formData,
  });

  if (res.status === 401) {
    invalidateApiCache();
    if (onAuthError) onAuthError();
    throw new Error('Session expired. Please sign in again.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not analyze the uploaded file.');
  }
  invalidateApiCache();
  return data;
}
