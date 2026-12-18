import type { District, FacilityRecord } from '../types';

export type ApillSystemType = 'ATCS' | 'OTONOM' | 'SEMI ATCS';

export const APILL_SYSTEM_TYPES: readonly ApillSystemType[] = [
  'ATCS',
  'OTONOM',
  'SEMI ATCS',
] as const;

export interface ApillSystemMeta {
  value: ApillSystemType;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  chartColor: string;
}

export const APILL_SYSTEM_META: Record<ApillSystemType, ApillSystemMeta> = {
  ATCS: {
    value: 'ATCS',
    label: 'ATCS (Kendali Terpusat)',
    shortLabel: 'ATCS',
    description: 'Area Traffic Control System — Terhubung ke ruang kendali lalu lintas pusat secara real-time.',
    badgeClass:
      'bg-cyan-50/90 dark:bg-cyan-400/15 text-cyan-800 dark:text-cyan-200 border-cyan-300/80 dark:border-cyan-400/35',
    chartColor: '#38BDF8',
  },
  OTONOM: {
    value: 'OTONOM',
    label: 'OTONOM (Mandiri Lokal)',
    shortLabel: 'OTONOM',
    description: 'Sistem kontrol mandiri lokal di simpang (stand-alone) tanpa koneksi kendali pusat.',
    badgeClass:
      'bg-indigo-50/90 dark:bg-indigo-400/15 text-indigo-800 dark:text-indigo-200 border-indigo-300/80 dark:border-indigo-400/35',
    chartColor: '#818CF8',
  },
  'SEMI ATCS': {
    value: 'SEMI ATCS',
    label: 'SEMI ATCS (Semi-Terpusat)',
    shortLabel: 'SEMI ATCS',
    description: 'Sistem kontrol simpang dengan pemantauan atau koordinasi semi-terpusat.',
    badgeClass:
      'bg-teal-50/90 dark:bg-teal-400/15 text-teal-800 dark:text-teal-200 border-teal-300/80 dark:border-teal-400/35',
    chartColor: '#2DD4BF',
  },
};

export function normalizeApillSystemType(
  raw: unknown
): ApillSystemType | null {
  const key = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!key) return null;
  if (key === 'SEMI ATCS' || key === 'SEMIATCS') return 'SEMI ATCS';
  if (key === 'ATCS') return 'ATCS';
  if (
    key === 'OTONOM' ||
    key === 'AUTONOMOUS' ||
    key === 'STAND ALONE' ||
    key === 'STANDALONE' ||
    key === 'FLASH' ||
    key === 'FLASHING' ||
    key === 'KEDIP'
  ) {
    return 'OTONOM';
  }
  return null;
}

export function getFacilityApillSystem(facility: FacilityRecord): ApillSystemType | null {
  if (facility.category_code !== 'APILL' && facility.module_key !== 'apill') {
    return null;
  }
  const tl = (facility.traffic_light || {}) as Record<string, unknown>;
  return (
    normalizeApillSystemType(tl.controller_type) ||
    normalizeApillSystemType(tl.apill_system_type) ||
    null
  );
}

export interface ApillSystemSummary {
  total: number;
  atcs: number;
  otonom: number;
  semiAtcs: number;
  unspecified: number;
  byDistrict: Array<{
    districtId: number;
    districtName: string;
    shortDistrict: string;
    total: number;
    atcs: number;
    otonom: number;
    semiAtcs: number;
  }>;
}

export function summarizeApillSystems(
  facilities: FacilityRecord[],
  districts: District[] = []
): ApillSystemSummary {
  const apillItems = facilities.filter(
    (f) => f.category_code === 'APILL' || f.module_key === 'apill'
  );

  let atcs = 0;
  let otonom = 0;
  let semiAtcs = 0;
  let unspecified = 0;

  const districtNameMap = new Map(districts.map((d) => [d.id, d.name]));
  const byDistrictMap = new Map<
    number,
    {
      districtId: number;
      districtName: string;
      shortDistrict: string;
      total: number;
      atcs: number;
      otonom: number;
      semiAtcs: number;
    }
  >();

  for (const fac of apillItems) {
    const sys = getFacilityApillSystem(fac);
    if (sys === 'ATCS') atcs += 1;
    else if (sys === 'OTONOM') otonom += 1;
    else if (sys === 'SEMI ATCS') semiAtcs += 1;
    else unspecified += 1;

    const dName = fac.district_name || districtNameMap.get(fac.district_id) || `Wilayah #${fac.district_id}`;
    const shortDistrict = dName
      .replace(/Kabupaten\s+Pangkajene\s+dan\s+Kepulauan/i, 'Kab. Pangkep')
      .replace(/Kabupaten\s+Kepulauan\s+Selayar/i, 'Kep. Selayar')
      .replace(/^Kabupaten\s+/i, 'Kab. ')
      .replace(/^Kota\s+/i, 'Kota ');
    const entry = byDistrictMap.get(fac.district_id) ?? {
      districtId: fac.district_id,
      districtName: dName,
      shortDistrict,
      total: 0,
      atcs: 0,
      otonom: 0,
      semiAtcs: 0,
    };
    entry.total += 1;
    if (sys === 'ATCS') entry.atcs += 1;
    else if (sys === 'OTONOM') entry.otonom += 1;
    else if (sys === 'SEMI ATCS') entry.semiAtcs += 1;
    byDistrictMap.set(fac.district_id, entry);
  }

  return {
    total: apillItems.length,
    atcs,
    otonom,
    semiAtcs,
    unspecified,
    byDistrict: Array.from(byDistrictMap.values()).sort(
      (a, b) => b.total - a.total || b.atcs - a.atcs
    ),
  };
}

export function isAtcsCapableApill(facility: FacilityRecord): boolean {
  const sys = getFacilityApillSystem(facility);
  return sys === 'ATCS' || sys === 'SEMI ATCS';
}

export function getAtcsCapableIntersections(
  facilities: FacilityRecord[]
): FacilityRecord[] {
  return facilities
    .filter(isAtcsCapableApill)
    .sort(
      (a, b) =>
        (a.district_name || '').localeCompare(b.district_name || '') ||
        a.name.localeCompare(b.name)
    );
}

export function getFacilityLinkedApillId(facility: FacilityRecord): number | null {
  const cam = (facility.cctv_cameras || [])[0] as Record<string, unknown> | undefined;
  const raw = cam?.apill_facility_id;
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export interface CctvIntersectionEntry {
  apillFacility: FacilityRecord;
  systemType: 'ATCS' | 'SEMI ATCS';
  cctvFacilities: FacilityRecord[];
}

export interface CctvIntersectionSummary {
  eligibleTotal: number;
  atcsIntersections: number;
  semiAtcsIntersections: number;
  cctvTotal: number;
  coveredIntersections: number;
  uncoveredIntersections: number;
  intersections: CctvIntersectionEntry[];
}

export function summarizeCctvByAtcsIntersections(
  facilities: FacilityRecord[]
): CctvIntersectionSummary {
  const eligible = getAtcsCapableIntersections(facilities);
  const cctvList = facilities.filter(
    (f) => f.category_code === 'CCTV' || f.module_key === 'cctv'
  );

  const cctvByApill = new Map<number, FacilityRecord[]>();
  for (const camFac of cctvList) {
    const linkedId = getFacilityLinkedApillId(camFac);
    if (!linkedId) continue;
    const arr = cctvByApill.get(linkedId) || [];
    arr.push(camFac);
    cctvByApill.set(linkedId, arr);
  }

  let atcsIntersections = 0;
  let semiAtcsIntersections = 0;
  let coveredIntersections = 0;

  const intersections: CctvIntersectionEntry[] = eligible.map((apillFacility) => {
    const systemType = getFacilityApillSystem(apillFacility) as 'ATCS' | 'SEMI ATCS';
    if (systemType === 'ATCS') atcsIntersections += 1;
    else semiAtcsIntersections += 1;
    const matchedCctvs = cctvByApill.get(apillFacility.id) || [];
    if (matchedCctvs.length > 0) coveredIntersections += 1;
    return {
      apillFacility,
      systemType,
      cctvFacilities: matchedCctvs,
    };
  });

  return {
    eligibleTotal: eligible.length,
    atcsIntersections,
    semiAtcsIntersections,
    cctvTotal: cctvList.length,
    coveredIntersections,
    uncoveredIntersections: Math.max(0, eligible.length - coveredIntersections),
    intersections,
  };
}

