export interface LatLonPair {
  lat: number;
  lon: number;
}

export const DEFAULT_SULSEL_CENTER: LatLonPair = {
  lat: -5.147665,
  lon: 119.432732,
};

export const SULSEL_COORDINATE_BOUNDS = {
  minLat: -7.8,
  maxLat: -1.5,
  minLon: 118.2,
  maxLon: 122.2,
} as const;

export const DISTRICT_COORDINATE_CENTERS: Record<string, LatLonPair> = {
  '7301': { lat: -6.1194, lon: 120.4606 }, // Kepulauan Selayar
  '7302': { lat: -5.5544, lon: 120.1942 }, // Bulukumba
  '7303': { lat: -5.5458, lon: 119.9467 }, // Bantaeng
  '7304': { lat: -5.6761, lon: 119.7492 }, // Jeneponto
  '7305': { lat: -5.4178, lon: 119.4422 }, // Takalar
  '7306': { lat: -5.2072, lon: 119.4572 }, // Gowa
  '7307': { lat: -5.1244, lon: 120.2547 }, // Sinjai
  '7308': { lat: -5.0044, lon: 119.5731 }, // Maros
  '7309': { lat: -4.8397, lon: 119.5536 }, // Pangkep
  '7310': { lat: -4.4075, lon: 119.6194 }, // Barru
  '7311': { lat: -4.5394, lon: 120.3289 }, // Bone
  '7312': { lat: -4.3519, lon: 119.8878 }, // Soppeng
  '7313': { lat: -4.1292, lon: 120.0322 }, // Wajo
  '7314': { lat: -3.9306, lon: 119.7964 }, // Sidrap
  '7315': { lat: -3.7858, lon: 119.6514 }, // Pinrang
  '7316': { lat: -3.5653, lon: 119.7764 }, // Enrekang
  '7317': { lat: -3.3947, lon: 120.3653 }, // Luwu
  '7318': { lat: -3.1039, lon: 119.8528 }, // Tana Toraja
  '7322': { lat: -2.5514, lon: 120.3228 }, // Luwu Utara
  '7324': { lat: -2.6333, lon: 121.0897 }, // Luwu Timur
  '7326': { lat: -2.9711, lon: 119.9014 }, // Toraja Utara
  '7371': { lat: -5.147665, lon: 119.432732 }, // Kota Makassar
  '7372': { lat: -4.0135, lon: 119.6255 }, // Kota Parepare
  '7373': { lat: -2.9922, lon: 120.1969 }, // Kota Palopo
};

export function formatCoordinateValue(value: number): string {
  return value.toFixed(6);
}

export function isValidIndonesiaCoordinate(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -11 &&
    lat <= 6 &&
    lon >= 95 &&
    lon <= 141
  );
}

export function isValidSulselCoordinate(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= SULSEL_COORDINATE_BOUNDS.minLat &&
    lat <= SULSEL_COORDINATE_BOUNDS.maxLat &&
    lon >= SULSEL_COORDINATE_BOUNDS.minLon &&
    lon <= SULSEL_COORDINATE_BOUNDS.maxLon
  );
}

export function parseCoordinatePair(
  latInput: string | number | null | undefined,
  lonInput: string | number | null | undefined
): LatLonPair | null {
  if (
    latInput === null ||
    latInput === undefined ||
    lonInput === null ||
    lonInput === undefined ||
    String(latInput).trim() === '' ||
    String(lonInput).trim() === ''
  ) {
    return null;
  }
  const lat = Number(String(latInput).trim().replace(',', '.'));
  const lon = Number(String(lonInput).trim().replace(',', '.'));
  if (!isValidIndonesiaCoordinate(lat, lon)) return null;
  return { lat, lon };
}

export function resolveMapInitialCenter(params: {
  latText?: string | number | null;
  lonText?: string | number | null;
  districtCode?: string | null;
}): { lat: number; lon: number; zoom: number; hasPin: boolean } {
  const existing = parseCoordinatePair(params.latText, params.lonText);
  if (existing) {
    return { lat: existing.lat, lon: existing.lon, zoom: 15, hasPin: true };
  }
  if (params.districtCode && DISTRICT_COORDINATE_CENTERS[params.districtCode]) {
    const center = DISTRICT_COORDINATE_CENTERS[params.districtCode];
    return { lat: center.lat, lon: center.lon, zoom: 12, hasPin: false };
  }
  return {
    lat: DEFAULT_SULSEL_CENTER.lat,
    lon: DEFAULT_SULSEL_CENTER.lon,
    zoom: 9,
    hasPin: false,
  };
}

export function formatGeolocationErrorMessage(code?: number): string {
  if (code === 1) {
    return 'Izin akses lokasi/GPS ditolak oleh browser. Aktifkan izin lokasi atau pilih titik langsung di peta.';
  }
  if (code === 2) {
    return 'Sinyal posisi GPS perangkat tidak tersedia saat ini. Silakan pilih titik langsung di peta.';
  }
  if (code === 3) {
    return 'Waktu pencarian lokasi GPS habis. Coba lagi atau pilih titik langsung di peta.';
  }
  return 'Perangkat tidak mendukung akses GPS otomatis. Silakan pilih titik langsung di peta.';
}
