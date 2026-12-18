import type {
  ConditionStatus,
  District,
  FacilityCategory,
  FacilityRecord,
  FacilitySubcategory,
  OperationalStatus,
  RoadSegment,
  RoadVerificationStatus,
  StandardConditionStatus,
} from '../types';
import { normalizeApillSystemType, type ApillSystemType } from './apillSystem';
import {
  calculateCycleTotalFromPhases,
  normalizeApillTimingMode,
  parsePhaseDurations,
  serializePhaseDurations,
  type ApillTimingMode,
} from './apillTiming';

import { isValidSulselCoordinate, SULSEL_COORDINATE_BOUNDS } from './coordinates';

export const STANDARD_CONDITIONS: readonly StandardConditionStatus[] = [
  'Baik',
  'Rusak Ringan',
  'Rusak Sedang',
  'Rusak Berat',
  'Hilang',
  'Belum Disurvei',
] as const;

export const STANDARD_OPERATIONAL_STATUSES: readonly OperationalStatus[] = [
  'Berfungsi Normal',
  'Berfungsi Sebagian',
  'Tidak Berfungsi',
  'Dalam Perbaikan',
  'Belum Dioperasikan',
] as const;

export function normalizeTextKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizeConditionStatus(
  value: string | null | undefined,
  fallback: StandardConditionStatus = 'Baik'
): StandardConditionStatus {
  const key = normalizeTextKey(value);
  if (!key) return fallback;
  if (key === 'baik' || key === 'normal') return 'Baik';
  if (key === 'rusak ringan' || key === 'ringan') return 'Rusak Ringan';
  if (key === 'rusak sedang' || key === 'sedang') return 'Rusak Sedang';
  if (key === 'rusak berat' || key === 'berat' || key === 'tidak berfungsi') return 'Rusak Berat';
  if (key === 'hilang') return 'Hilang';
  if (key === 'belum disurvei' || key === 'belum disurvey' || key === 'belum diperiksa') {
    return 'Belum Disurvei';
  }
  return fallback;
}

export function normalizeOperationalStatus(
  value: string | null | undefined,
  conditionHint?: ConditionStatus | string | null
): OperationalStatus {
  const key = normalizeTextKey(value);
  if (key === 'berfungsi normal' || key === 'beroperasi normal' || key === 'menyala normal' || key === 'normal') {
    return 'Berfungsi Normal';
  }
  if (key === 'berfungsi sebagian' || key === 'beroperasi sebagian' || key === 'menyala sebagian' || key === 'sebagian') {
    return 'Berfungsi Sebagian';
  }
  if (key === 'tidak berfungsi' || key === 'mati / tidak berfungsi' || key === 'mati total' || key === 'mati' || key === 'rusak') {
    return 'Tidak Berfungsi';
  }
  if (key === 'dalam perbaikan' || key === 'perbaikan' || key === 'dalam proses') {
    return 'Dalam Perbaikan';
  }
  if (key === 'belum dioperasikan' || key === 'belum diperiksa' || key === 'belum disurvei' || key === 'nonaktif') {
    return 'Belum Dioperasikan';
  }

  const cond = normalizeTextKey(conditionHint);
  if (cond === 'hilang' || cond === 'rusak berat' || cond === 'tidak berfungsi') {
    return 'Tidak Berfungsi';
  }
  if (cond === 'rusak sedang' || cond === 'rusak ringan') {
    return 'Berfungsi Sebagian';
  }
  if (cond === 'belum disurvei' || cond === 'belum diperiksa') {
    return 'Belum Dioperasikan';
  }
  return 'Berfungsi Normal';
}

export interface FacilityInputValidationTarget {
  name?: string | null;
  category_id?: number | string | null;
  district_id?: number | string | null;
  location_name?: string | null;
  unit_count?: number | string | null;
  procurement_year?: number | string | null;
  installation_year?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  condition_status?: string | null;
  operational_status?: string | null;
}

export interface FacilityValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface FacilityValidationOptions {
  requireSulselBounds?: boolean;
}

export function validateFacilityInput(
  input: FacilityInputValidationTarget,
  options?: FacilityValidationOptions
): FacilityValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!String(input.name ?? '').trim()) {
    errors.push('Nama fasilitas wajib diisi.');
  }
  if (!Number(input.category_id)) {
    errors.push('Kategori perlengkapan wajib dipilih.');
  }
  if (!Number(input.district_id)) {
    errors.push('Kabupaten/Kota wajib dipilih.');
  }
  if (!String(input.location_name ?? '').trim()) {
    errors.push('Lokasi patokan wajib diisi.');
  }

  const units = Number(input.unit_count ?? 1);
  if (!Number.isFinite(units) || units < 1 || !Number.isInteger(units)) {
    errors.push('Jumlah unit harus berupa bilangan bulat minimal 1.');
  }

  const currentYear = new Date().getFullYear() + 1;
  if (input.procurement_year !== null && input.procurement_year !== undefined && String(input.procurement_year).trim() !== '') {
    const py = Number(input.procurement_year);
    if (!Number.isInteger(py) || py < 1970 || py > currentYear) {
      errors.push(`Tahun pengadaan harus antara 1970 dan ${currentYear}.`);
    }
  }
  if (input.installation_year !== null && input.installation_year !== undefined && String(input.installation_year).trim() !== '') {
    const iy = Number(input.installation_year);
    if (!Number.isInteger(iy) || iy < 1970 || iy > currentYear) {
      errors.push(`Tahun pemasangan harus antara 1970 dan ${currentYear}.`);
    }
  }

  const hasLat = input.latitude !== null && input.latitude !== undefined && String(input.latitude).trim() !== '';
  const hasLon = input.longitude !== null && input.longitude !== undefined && String(input.longitude).trim() !== '';

  if (hasLat !== hasLon) {
    errors.push('Koordinat lintang dan bujur harus diisi berpasangan.');
  } else if (hasLat && hasLon) {
    const lat = Number(input.latitude);
    const lon = Number(input.longitude);
    if (!Number.isFinite(lat) || lat < -11 || lat > 6) {
      errors.push('Koordinat lintang tidak valid untuk wilayah Indonesia (-11 s/d 6).');
    }
    if (!Number.isFinite(lon) || lon < 95 || lon > 141) {
      errors.push('Koordinat bujur tidak valid untuk wilayah Indonesia (95 s/d 141).');
    }
    if (errors.length === 0 && !isValidSulselCoordinate(lat, lon)) {
      const boundsMsg = `Koordinat (${lat}, ${lon}) berada di luar wilayah Provinsi Sulawesi Selatan (Lintang ${SULSEL_COORDINATE_BOUNDS.minLat} s/d ${SULSEL_COORDINATE_BOUNDS.maxLat}, Bujur ${SULSEL_COORDINATE_BOUNDS.minLon} s/d ${SULSEL_COORDINATE_BOUNDS.maxLon}).`;
      if (options?.requireSulselBounds) {
        errors.push(boundsMsg);
      } else {
        warnings.push(boundsMsg);
      }
    }
  } else {
    warnings.push('Titik koordinat belum diisi sehingga aset belum tampil di peta GIS.');
  }

  return { valid: errors.length === 0, errors, warnings };
}

export interface DuplicateCandidate {
  inventory_code?: string | null;
  name?: string | null;
  category_id?: number | null;
  district_id?: number | null;
  road_segment_id?: number | null;
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface DuplicateMatch {
  id: number;
  inventory_code: string;
  name: string;
  reason: string;
}

export function detectDuplicateFacility(
  candidate: DuplicateCandidate,
  existing: FacilityRecord[],
  ignoreId?: number | null
): { hasExactCode: boolean; matches: DuplicateMatch[] } {
  const matches: DuplicateMatch[] = [];
  let hasExactCode = false;

  const candCode = normalizeTextKey(candidate.inventory_code);
  const candName = normalizeTextKey(candidate.name);
  const candLoc = normalizeTextKey(candidate.location_name);

  for (const row of existing) {
    if (ignoreId && row.id === ignoreId) continue;

    if (candCode && normalizeTextKey(row.inventory_code) === candCode) {
      hasExactCode = true;
      matches.push({
        id: row.id,
        inventory_code: row.inventory_code,
        name: row.name,
        reason: `Kode inventarisasi "${row.inventory_code}" sudah terdaftar`,
      });
      continue;
    }

    const sameCategory = candidate.category_id && row.category_id === Number(candidate.category_id);
    const sameDistrict = candidate.district_id && row.district_id === Number(candidate.district_id);
    if (!sameCategory || !sameDistrict) continue;

    const sameRoad =
      (candidate.road_segment_id ?? null) !== null &&
      row.road_segment_id === candidate.road_segment_id;
    const sameName = candName && normalizeTextKey(row.name) === candName;
    const sameLoc = candLoc && normalizeTextKey(row.location_name) === candLoc;

    if (sameName && (sameRoad || sameLoc)) {
      matches.push({
        id: row.id,
        inventory_code: row.inventory_code,
        name: row.name,
        reason: 'Nama, kategori, kabupaten/kota, dan ruas/lokasi identik dengan data yang sudah ada',
      });
      continue;
    }

    if (
      candidate.latitude !== null &&
      candidate.latitude !== undefined &&
      candidate.longitude !== null &&
      candidate.longitude !== undefined &&
      row.latitude !== null &&
      row.longitude !== null
    ) {
      const dLat = Math.abs(Number(candidate.latitude) - Number(row.latitude));
      const dLon = Math.abs(Number(candidate.longitude) - Number(row.longitude));
      if (dLat < 0.00025 && dLon < 0.00025) {
        matches.push({
          id: row.id,
          inventory_code: row.inventory_code,
          name: row.name,
          reason: 'Koordinat GPS sangat berdekatan (<25m) dengan kategori yang sama',
        });
      }
    }
  }

  return { hasExactCode, matches };
}

export function matchRoadSegment(
  rawNumber: string | null | undefined,
  rawName: string | null | undefined,
  roadSegments: RoadSegment[]
): RoadSegment | null {
  const numKey = normalizeTextKey(rawNumber);
  if (numKey) {
    const byNum = roadSegments.find((r) => normalizeTextKey(r.segment_number) === numKey);
    if (byNum) return byNum;
  }

  const nameKey = normalizeTextKey(rawName);
  if (nameKey) {
    const exact = roadSegments.find((r) => normalizeTextKey(r.segment_name) === nameKey);
    if (exact) return exact;
  }

  return null;
}

export function matchCategory(
  rawCategory: string | null | undefined,
  categories: FacilityCategory[]
): FacilityCategory | null {
  const key = normalizeTextKey(rawCategory);
  if (!key) return null;

  const exact = categories.find(
    (c) => normalizeTextKey(c.code) === key || normalizeTextKey(c.name) === key
  );
  if (exact) return exact;

  // Map legacy / shortened aliases cleanly to the 13 standard categories
  if (key.includes('rambu')) return categories.find((c) => c.code === 'RAMBU') ?? null;
  if (key.includes('marka') || key.includes('paku jalan') || key.includes('road stud')) {
    return categories.find((c) => c.code === 'MARKA') ?? null;
  }
  if (key.includes('apill') || key.includes('lampu lalu lintas')) {
    return categories.find((c) => c.code === 'APILL') ?? null;
  }
  if (key.includes('pju') && (key.includes('surya') || key.includes('solar') || key.includes('pjuts'))) {
    return categories.find((c) => c.code === 'PJU_SOLAR') ?? null;
  }
  if (key.includes('pju')) return categories.find((c) => c.code === 'PJU_PLN') ?? null;
  if (key.includes('warning') && (key.includes('surya') || key.includes('solar'))) {
    return categories.find((c) => c.code === 'WARNING_LIGHT_SOLAR') ?? null;
  }
  if (key.includes('warning')) return categories.find((c) => c.code === 'WARNING_LIGHT_PLN') ?? null;
  if (
    key.includes('pengaman') ||
    key.includes('guardrail') ||
    key.includes('delinator') ||
    key.includes('delineator') ||
    key.includes('cermin') ||
    key.includes('barrier')
  ) {
    return categories.find((c) => c.code === 'GUARDRAIL') ?? null;
  }
  if (key.includes('zoss') || key.includes('sekolah')) {
    return categories.find((c) => c.code === 'ZOSS') ?? null;
  }
  if (key.includes('atcs')) return categories.find((c) => c.code === 'ATCS') ?? null;
  if (key.includes('cctv')) return categories.find((c) => c.code === 'CCTV') ?? null;
  if (key.includes('lrk') || key.includes('rawan kecelakaan') || key.includes('blackspot')) {
    return categories.find((c) => c.code === 'LRK') ?? null;
  }
  if (key.includes('lain')) return categories.find((c) => c.code === 'LAINNYA') ?? null;

  return null;
}

export function matchSubcategory(
  rawSubcategory: string | null | undefined,
  categoryId: number | null,
  subcategories: FacilitySubcategory[]
): FacilitySubcategory | null {
  const key = normalizeTextKey(rawSubcategory);
  if (!key || !categoryId) return null;
  const scoped = subcategories.filter((s) => s.category_id === categoryId);
  return (
    scoped.find((s) => normalizeTextKey(s.code) === key || normalizeTextKey(s.name) === key) ??
    scoped.find((s) => normalizeTextKey(s.name).includes(key)) ??
    null
  );
}

export function matchDistrict(
  rawDistrict: string | null | undefined,
  districts: District[]
): District | null {
  const key = normalizeTextKey(rawDistrict);
  if (!key) return null;
  const cleaned = key.replace(/^(kabupaten|kab\.?|kota)\s+/i, '').trim();
  return (
    districts.find((d) => normalizeTextKey(d.name) === key || normalizeTextKey(d.code) === key) ??
    districts.find((d) => {
      const dClean = normalizeTextKey(d.name).replace(/^(kabupaten|kota)\s+/i, '').trim();
      return dClean === cleaned || dClean.includes(cleaned);
    }) ??
    null
  );
}

export interface ParsedInventoryImportRow {
  rowIndex: number;
  inventory_code: string;
  name: string;
  category_id: number | null;
  category_name: string;
  subcategory_id: number | null;
  subcategory_name: string;
  province: string;
  district_id: number | null;
  district_name: string;
  subdistrict: string;
  road_segment_id: number | null;
  segment_number: string;
  segment_name: string;
  road_verification_status: RoadVerificationStatus;
  location_name: string;
  sta: string;
  latitude: number | null;
  longitude: number | null;
  procurement_year: number | null;
  installation_year: number | null;
  unit_count: number;
  unit_label: string;
  brand_model: string;
  technical_specs: string;
  condition_status: StandardConditionStatus;
  operational_status: OperationalStatus;
  last_inspection_date: string;
  surveyor_name: string;
  apill_system: ApillSystemType | null;
  apill_phase_count: number | null;
  apill_cycle_time_sec: number | null;
  apill_timing_mode: ApillTimingMode | string | null;
  apill_phase_durations_json: string | null;
  notes: string;
  status: 'valid' | 'duplicate' | 'invalid';
  messages: string[];
}

function pickCol(row: Record<string, unknown>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    const key = normalizeTextKey(cand);
    const found = entries.find(([k]) => normalizeTextKey(k) === key);
    if (found && found[1] !== undefined && found[1] !== null && String(found[1]).trim() !== '') {
      return String(found[1]).trim();
    }
  }
  return '';
}

export function parseInventoryImportRows(
  rawRows: Array<Record<string, unknown>>,
  refs: {
    categories: FacilityCategory[];
    subcategories: FacilitySubcategory[];
    districts: District[];
    roadSegments: RoadSegment[];
  },
  existingFacilities: FacilityRecord[]
): ParsedInventoryImportRow[] {
  const results: ParsedInventoryImportRow[] = [];
  const seenCodes = new Set<string>();

  rawRows.forEach((raw, idx) => {
    const messages: string[] = [];
    const inventoryCode = pickCol(raw, ['Kode Inventarisasi', 'inventory_code', 'Kode']);
    const name = pickCol(raw, ['Nama Fasilitas', 'name', 'Nama']);
    const rawCat = pickCol(raw, ['Kategori', 'Kategori Perlengkapan', 'category_name', 'category_code']);
    const rawSubcat = pickCol(raw, ['Subkategori', 'Subkategori Perlengkapan', 'subcategory_name', 'subcategory_code']);
    const province = pickCol(raw, ['Provinsi', 'province']) || 'Sulawesi Selatan';
    const rawDistrict = pickCol(raw, ['Kabupaten/Kota', 'Kabupaten', 'district_name']);
    const subdistrict = pickCol(raw, ['Kecamatan', 'subdistrict']);
    const rawSegNum = pickCol(raw, ['Nomor Ruas', 'No Ruas', 'segment_number']);
    const rawSegName = pickCol(raw, ['Nama Ruas Jalan', 'Ruas Jalan', 'segment_name']);
    const locationName = pickCol(raw, ['Lokasi Patokan', 'Lokasi', 'location_name']) || name || rawSegName;
    const sta = pickCol(raw, ['STA', 'sta', 'KM']);
    const rawLat = pickCol(raw, ['Lintang', 'Latitude', 'latitude']);
    const rawLon = pickCol(raw, ['Bujur', 'Longitude', 'longitude']);
    const rawProcYear = pickCol(raw, ['Tahun Pengadaan', 'procurement_year']);
    const rawInstYear = pickCol(raw, ['Tahun Pemasangan', 'installation_year']);
    const rawUnits = pickCol(raw, ['Jumlah Unit', 'Jumlah', 'unit_count']);
    const unitLabel = pickCol(raw, ['Satuan', 'unit_label']) || 'Unit';
    const brandModel = pickCol(raw, ['Merek/Tipe', 'Merek atau Tipe', 'brand_model']);
    const technicalSpecs = pickCol(raw, ['Spesifikasi Teknis', 'technical_specs']);
    const rawCond = pickCol(raw, ['Kondisi Fisik', 'condition_status', 'Kondisi']);
    const rawOp = pickCol(raw, ['Status Operasional', 'operational_status']);
    const lastInsp = pickCol(raw, ['Tanggal Pemeriksaan Terakhir', 'Pemeriksaan Terakhir', 'last_inspection_date']);
    const surveyorName = pickCol(raw, ['Petugas Pendata', 'Nama Petugas Pendata', 'surveyor_name']);
    const rawApillSys = pickCol(raw, ['Sistem APILL', 'Sistem Kontrol APILL', 'Sistem Kontrol', 'controller_type', 'apill_system']);
    const rawPhaseCount = pickCol(raw, ['Jumlah Fase APILL', 'Jumlah Fase', 'phase_count']);
    const rawCycleSec = pickCol(raw, ['Waktu Siklus APILL (Detik)', 'Waktu Siklus', 'Durasi Siklus', 'cycle_time_sec']);
    const rawTimingMode = pickCol(raw, ['Mode Program APILL', 'Mode Siklus', 'timing_mode']);
    const rawPhaseDurations = pickCol(raw, ['Rincian Durasi Fase APILL', 'Durasi Fase APILL', 'phase_durations_json']);
    const notes = pickCol(raw, ['Keterangan', 'notes']);

    const cat = matchCategory(rawCat, refs.categories);
    const subcat = matchSubcategory(rawSubcat, cat?.id ?? null, refs.subcategories);
    const dist = matchDistrict(rawDistrict, refs.districts);
    const road = matchRoadSegment(rawSegNum, rawSegName, refs.roadSegments);
    const isApill = cat?.module_key === 'apill';
    const apillSystem = isApill
      ? normalizeApillSystemType(rawApillSys) || 'OTONOM'
      : null;
    const parsedPhases = isApill ? parsePhaseDurations(rawPhaseDurations) : [];
    const rawPhaseNum = rawPhaseCount ? Math.round(Number(rawPhaseCount)) : NaN;
    const apillPhaseCount = isApill
      ? Number.isFinite(rawPhaseNum) && rawPhaseNum > 0
        ? rawPhaseNum
        : parsedPhases.length > 0
        ? parsedPhases.length
        : null
      : null;
    const rawCycleNum = rawCycleSec ? Math.round(Number(rawCycleSec)) : NaN;
    const apillCycleSec = isApill
      ? Number.isFinite(rawCycleNum) && rawCycleNum > 0
        ? rawCycleNum
        : parsedPhases.length > 0
        ? calculateCycleTotalFromPhases(parsedPhases)
        : null
      : null;
    const apillTimingMode = isApill
      ? normalizeApillTimingMode(rawTimingMode) || (rawTimingMode || null)
      : null;
    const apillPhaseDurationsJson = isApill ? serializePhaseDurations(parsedPhases) : null;

    const roadVerificationStatus: RoadVerificationStatus = road ? 'Terverifikasi' : 'Belum Terverifikasi';
    if (!road && (rawSegNum || rawSegName)) {
      messages.push('Ruas jalan tidak cocok dengan master Sulsel — ditandai Belum Terverifikasi');
    } else if (!road) {
      messages.push('Ruas jalan belum dipilih — ditandai Belum Terverifikasi');
    }

    const lat = rawLat ? Number(rawLat.replace(',', '.')) : null;
    const lon = rawLon ? Number(rawLon.replace(',', '.')) : null;
    const procYear = rawProcYear ? Number(rawProcYear) : null;
    const instYear = rawInstYear ? Number(rawInstYear) : null;
    const units = rawUnits ? Math.max(1, Math.round(Number(rawUnits))) : 1;

    const conditionStatus = normalizeConditionStatus(rawCond, 'Belum Disurvei');
    const operationalStatus = normalizeOperationalStatus(rawOp, conditionStatus);

    const validation = validateFacilityInput(
      {
        name,
        category_id: cat?.id ?? null,
        district_id: dist?.id ?? null,
        location_name: locationName,
        unit_count: units,
        procurement_year: procYear,
        installation_year: instYear,
        latitude: lat,
        longitude: lon,
      },
      { requireSulselBounds: true }
    );

    if (!validation.valid) {
      messages.push(...validation.errors);
    }

    let isDup = false;
    if (inventoryCode) {
      const codeKey = normalizeTextKey(inventoryCode);
      if (seenCodes.has(codeKey)) {
        isDup = true;
        messages.push(`Kode inventarisasi "${inventoryCode}" duplikat di file impor`);
      }
      seenCodes.add(codeKey);
    }

    const dupCheck = detectDuplicateFacility(
      {
        inventory_code: inventoryCode,
        name,
        category_id: cat?.id ?? null,
        district_id: dist?.id ?? null,
        road_segment_id: road?.id ?? null,
        location_name: locationName,
        latitude: Number.isFinite(lat) ? lat : null,
        longitude: Number.isFinite(lon) ? lon : null,
      },
      existingFacilities
    );
    if (dupCheck.matches.length > 0) {
      isDup = true;
      messages.push(dupCheck.matches[0].reason);
    }

    const rowStatus: 'valid' | 'duplicate' | 'invalid' = !validation.valid
      ? 'invalid'
      : isDup
      ? 'duplicate'
      : 'valid';

    results.push({
      rowIndex: idx + 1,
      inventory_code: inventoryCode,
      name,
      category_id: cat?.id ?? null,
      category_name: cat?.name ?? rawCat,
      subcategory_id: subcat?.id ?? null,
      subcategory_name: subcat?.name ?? rawSubcat,
      province,
      district_id: dist?.id ?? null,
      district_name: dist?.name ?? rawDistrict,
      subdistrict,
      road_segment_id: road?.id ?? null,
      segment_number: road?.segment_number ?? rawSegNum,
      segment_name: road?.segment_name ?? rawSegName,
      road_verification_status: roadVerificationStatus,
      location_name: locationName,
      sta,
      latitude: lat !== null && Number.isFinite(lat) ? lat : null,
      longitude: lon !== null && Number.isFinite(lon) ? lon : null,
      procurement_year: procYear !== null && Number.isFinite(procYear) ? procYear : null,
      installation_year: instYear !== null && Number.isFinite(instYear) ? instYear : null,
      unit_count: Number.isFinite(units) ? units : 1,
      unit_label: unitLabel,
      brand_model: brandModel,
      technical_specs: technicalSpecs,
      condition_status: conditionStatus,
      operational_status: operationalStatus,
      last_inspection_date: lastInsp,
      surveyor_name: surveyorName,
      apill_system: apillSystem,
      apill_phase_count: apillPhaseCount,
      apill_cycle_time_sec: apillCycleSec,
      apill_timing_mode: apillTimingMode,
      apill_phase_durations_json: apillPhaseDurationsJson,
      notes,
      status: rowStatus,
      messages,
    });
  });

  return results;
}
