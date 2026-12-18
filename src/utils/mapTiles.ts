export type MapTileSource = 'local' | 'osm' | 'grid';

export type MapTileStatus = 'ready' | 'loading' | 'unreachable';

export const DEFAULT_LOCAL_TILE_URL = './tiles/{z}/{x}/{y}.png';
export const DEFAULT_OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

function sanitizeOptionalValue(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'null') {
    return '';
  }
  return trimmed;
}

export function normalizeLocalTileTemplate(rawUrl?: string | null): string {
  const trimmed = sanitizeOptionalValue(rawUrl);
  if (!trimmed) {
    return DEFAULT_LOCAL_TILE_URL;
  }
  if (/^(https?:)?\/\//i.test(trimmed)) {
    return trimmed;
  }
  const withoutLeadingSlashes = trimmed.replace(/^\/+/, '');
  return `./${withoutLeadingSlashes}`;
}

export function getConfiguredLocalTileUrl(): string {
  try {
    return normalizeLocalTileTemplate(import.meta.env.VITE_LOCAL_TILE_URL);
  } catch {
    return DEFAULT_LOCAL_TILE_URL;
  }
}

export function resolveInitialMapSource(params: {
  isOnline: boolean;
  configuredDefault?: string | null;
}): MapTileSource {
  const norm = sanitizeOptionalValue(params.configuredDefault).toLowerCase();
  if (norm === 'grid') return 'grid';
  if (norm === 'local') return 'local';
  if (norm === 'osm') {
    return params.isOnline ? 'osm' : 'local';
  }
  return params.isOnline ? 'osm' : 'local';
}

export function getDefaultMapSourceFromEnv(isOnline: boolean): MapTileSource {
  try {
    return resolveInitialMapSource({
      isOnline,
      configuredDefault: import.meta.env.VITE_DEFAULT_MAP_SOURCE,
    });
  } catch {
    return resolveInitialMapSource({ isOnline, configuredDefault: 'auto' });
  }
}

export function getMapSourceLabel(source: MapTileSource): string {
  if (source === 'local') return 'Tile Lokal (LAN)';
  if (source === 'osm') return 'Peta Online (OSM)';
  return 'Grid Koordinat Offline';
}

export function getTileUnreachableMessage(source: MapTileSource, localTileUrl: string): string {
  if (source === 'osm') {
    return 'Server peta online OpenStreetMap tidak terjangkau atau koneksi internet tidak aktif. Lapisan dasar dialihkan ke grid koordinat agar koridor ruas jalan dan titik fasilitas tetap tampil.';
  }
  if (source === 'local') {
    return `Server tile peta lokal (${localTileUrl}) belum tersedia atau tidak dapat dijangkau. Peta tetap menampilkan grid koordinat, koridor ruas jalan, dan seluruh titik aset tanpa halaman kosong.`;
  }
  return 'Mode Grid Koordinat Offline aktif.';
}
