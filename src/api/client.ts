let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function resolveAppPath(rawPath: string): string {
  const trimmed = (rawPath || '').trim();
  if (!trimmed) return './';
  if (/^(https?:\/\/|blob:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  const clean = trimmed.replace(/^\/+/, '');
  return `./${clean}`;
}

export async function apiRequest<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveAppPath(url), {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Permintaan gagal (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function requestFileDownloadUrl(filePath: string): Promise<string> {
  const res = await apiRequest<{
    download_token: string;
    expires_in: number;
    url: string;
  }>('api/files/token', {
    method: 'POST',
    body: JSON.stringify({ file_path: filePath }),
  });
  return resolveAppPath(res.url);
}

export async function fetchAuthorizedBlobUrl(
  filePath: string,
  signal?: AbortSignal
): Promise<string> {
  if (!filePath) {
    throw new Error('Lokasi berkas tidak valid.');
  }
  if (filePath.startsWith('blob:') || filePath.startsWith('data:')) {
    return filePath;
  }

  const headers = new Headers();
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(resolveAppPath(filePath), {
    headers,
    signal,
  });
  if (!res.ok) {
    throw new Error(`Gagal memuat berkas (${res.status}).`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadAuthorizedFile(
  filePath: string,
  fileName?: string
): Promise<void> {
  const singleUseUrl = await requestFileDownloadUrl(filePath);
  const a = document.createElement('a');
  a.href = singleUseUrl;
  if (fileName) {
    a.download = fileName;
  }
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
