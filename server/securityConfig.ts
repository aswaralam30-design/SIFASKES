export type TrustProxySetting = boolean | number | string;

export const LARGE_JSON_ROUTES = new Set<string>([
  '/api/facilities/import',
  '/api/facilities/import-gis-points',
  '/api/road-segments/import',
  '/api/road-segments/import-gis',
  '/api/backups/restore',
]);

export function parseTrustProxy(raw?: string): TrustProxySetting {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return false;

  const lower = value.toLowerCase();
  if (lower === 'false' || lower === '0' || lower === 'off' || lower === 'no') {
    return false;
  }
  if (lower === 'true' || lower === 'on' || lower === 'yes') {
    return true;
  }
  if (/^\d+$/.test(value)) {
    const hops = Number.parseInt(value, 10);
    return Number.isFinite(hops) && hops >= 0 ? hops : false;
  }

  return value;
}

export function isLargeJsonRoute(method: string, reqPath: string): boolean {
  return method.toUpperCase() === 'POST' && LARGE_JSON_ROUTES.has(reqPath);
}
