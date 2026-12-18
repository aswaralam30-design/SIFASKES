import * as XLSX from 'xlsx';
import type { District, FacilityCategory, FacilityRecord } from '../types';
import { isValidSulselCoordinate } from './coordinates';
import { normalizeConditionStatus } from './inventoryValidation';

export interface VerificationEligibilityResult {
  eligible: boolean;
  missingFields: string[];
}

export interface ColumnCompletenessMetrics {
  koordinatPct: number;
  ruasPct: number;
  staPct: number;
  kecamatanPct: number;
  merekModelPct: number;
  tahunPct: number;
  dataTeknisPct: number;
  kondisiSurveiPct: number;
  rataRataPct: number;
}

export interface CategoryDataQualityRow {
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  totalAssets: number;
  unverifiedCount: number;
  invalidVerifiedCount: number;
  completeness: ColumnCompletenessMetrics;
}

export interface DistrictDataQualityRow {
  districtId: number;
  districtCode: string;
  districtName: string;
  districtType: 'Kabupaten' | 'Kota';
  totalAssets: number;
  unverifiedCount: number;
  invalidVerifiedCount: number;
  completeness: ColumnCompletenessMetrics;
}

export interface FacilityDeficiencyRow {
  facilityId: number;
  inventoryCode: string;
  name: string;
  categoryName: string;
  districtName: string;
  verificationStatus: string;
  conditionStatus: string;
  missingFields: string[];
  invalidVerifiedReasons: string[];
}

export interface DataQualityReport {
  summary: {
    totalAssets: number;
    unverifiedCount: number;
    invalidVerifiedCount: number;
    emptyDistrictsCount: number;
    surveyedConditionPct: number;
    overallCompletenessPct: number;
  };
  byCategory: CategoryDataQualityRow[];
  byDistrict: DistrictDataQualityRow[];
  emptyDistricts: District[];
  invalidVerifiedFacilities: FacilityRecord[];
  deficiencies: FacilityDeficiencyRow[];
}

function hasNonEmptyText(val: unknown): boolean {
  return String(val ?? '').trim() !== '';
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function isFacilitySurveyedCondition(conditionStatus: string | null | undefined): boolean {
  const raw = String(conditionStatus ?? '').trim();
  if (!raw) return false;
  return normalizeConditionStatus(raw, 'Belum Disurvei') !== 'Belum Disurvei';
}

export function hasFacilityCoordinates(facility: Pick<FacilityRecord, 'latitude' | 'longitude'>): boolean {
  if (facility.latitude === null || facility.latitude === undefined) return false;
  if (facility.longitude === null || facility.longitude === undefined) return false;
  const lat = Number(facility.latitude);
  const lon = Number(facility.longitude);
  return isValidSulselCoordinate(lat, lon);
}

export function getFacilityVerificationEligibility(
  facility: Pick<
    FacilityRecord,
    'latitude' | 'longitude' | 'road_segment_id' | 'condition_status'
  >
): VerificationEligibilityResult {
  const missingFields: string[] = [];

  if (
    facility.latitude === null ||
    facility.latitude === undefined ||
    facility.longitude === null ||
    facility.longitude === undefined
  ) {
    missingFields.push('Koordinat Lintang/Bujur');
  } else if (!isValidSulselCoordinate(Number(facility.latitude), Number(facility.longitude))) {
    missingFields.push('Koordinat GPS di wilayah Sulawesi Selatan');
  }

  if (!facility.road_segment_id) {
    missingFields.push('Ruas Jalan Nasional');
  }

  if (!isFacilitySurveyedCondition(facility.condition_status)) {
    missingFields.push('Kondisi Fisik hasil survei (bukan Belum Disurvei)');
  }

  return {
    eligible: missingFields.length === 0,
    missingFields,
  };
}

export function hasFacilityTechnicalData(f: FacilityRecord): boolean {
  if (hasNonEmptyText(f.technical_specs)) {
    return true;
  }

  if (f.module_key === 'apill') {
    const tl = f.traffic_light;
    if (!tl) return false;
    return Boolean(
      tl.pole_count ||
        tl.lamp_count ||
        tl.phase_count ||
        tl.cycle_time_sec ||
        hasNonEmptyText(tl.controller_type) ||
        hasNonEmptyText(tl.controller_brand_model) ||
        hasNonEmptyText(tl.phase_durations_json)
    );
  }

  if (f.module_key === 'atcs_cctv' || f.module_key === 'cctv') {
    const cams = f.cctv_cameras || [];
    return cams.some(
      (cam) =>
        hasNonEmptyText(cam.ip_address) ||
        hasNonEmptyText(cam.rtsp_endpoint) ||
        hasNonEmptyText(cam.nvr_name)
    );
  }

  if (f.module_key === 'zoss') {
    const zoss = f.zoss_location;
    return Boolean(zoss && (hasNonEmptyText(zoss.school_name) || hasNonEmptyText(zoss.road_name)));
  }

  if (f.module_key === 'pju_conventional') {
    const cp = f.conventional_pju;
    const pnl = f.conventional_pju_panel;
    const lmp = f.conventional_pju_lamp;
    return Boolean(
      (cp && (cp.pole_count || cp.pole_height_m || hasNonEmptyText(cp.pole_type))) ||
        (pnl && (hasNonEmptyText(pnl.pln_customer_id) || pnl.installed_power_va)) ||
        (lmp && (hasNonEmptyText(lmp.lamp_type) || lmp.lamp_power_watt))
    );
  }

  if (f.module_key === 'pju_solar') {
    const sp = f.solar_pju;
    const pnl = f.solar_pju_panel;
    const bat = f.solar_pju_battery;
    const ctrl = f.solar_pju_controller;
    const lmp = f.solar_pju_lamp;
    return Boolean(
      (sp && (sp.pole_height_m || hasNonEmptyText(sp.pole_type))) ||
        (pnl && (pnl.capacity_wp || hasNonEmptyText(pnl.panel_type))) ||
        (bat && (bat.capacity_ah || hasNonEmptyText(bat.battery_type))) ||
        (ctrl && hasNonEmptyText(ctrl.controller_type)) ||
        (lmp && (lmp.lamp_power_watt || hasNonEmptyText(lmp.led_type)))
    );
  }

  return false;
}

export function getFacilityMissingRequiredFields(f: FacilityRecord): string[] {
  const missing: string[] = [];
  if (!hasFacilityCoordinates(f)) missing.push('Koordinat');
  if (!f.road_segment_id) missing.push('Ruas Jalan');
  if (!hasNonEmptyText(f.sta)) missing.push('STA');
  if (!hasNonEmptyText(f.subdistrict)) missing.push('Kecamatan');
  if (!hasNonEmptyText(f.brand_model)) missing.push('Merek/Model');
  if (!f.procurement_year && !f.installation_year) missing.push('Tahun');
  if (!hasFacilityTechnicalData(f)) missing.push('Data Teknis');
  if (!isFacilitySurveyedCondition(f.condition_status)) missing.push('Kondisi Survei');
  return missing;
}

function computeGroupCompleteness(items: FacilityRecord[]): ColumnCompletenessMetrics {
  const total = items.length;
  if (total === 0) {
    return {
      koordinatPct: 0,
      ruasPct: 0,
      staPct: 0,
      kecamatanPct: 0,
      merekModelPct: 0,
      tahunPct: 0,
      dataTeknisPct: 0,
      kondisiSurveiPct: 0,
      rataRataPct: 0,
    };
  }

  let coords = 0;
  let roads = 0;
  let sta = 0;
  let subdistricts = 0;
  let brands = 0;
  let years = 0;
  let specs = 0;
  let surveyed = 0;

  for (const f of items) {
    if (hasFacilityCoordinates(f)) coords += 1;
    if (f.road_segment_id) roads += 1;
    if (hasNonEmptyText(f.sta)) sta += 1;
    if (hasNonEmptyText(f.subdistrict)) subdistricts += 1;
    if (hasNonEmptyText(f.brand_model)) brands += 1;
    if (f.procurement_year || f.installation_year) years += 1;
    if (hasFacilityTechnicalData(f)) specs += 1;
    if (isFacilitySurveyedCondition(f.condition_status)) surveyed += 1;
  }

  const koordinatPct = pct(coords, total);
  const ruasPct = pct(roads, total);
  const staPct = pct(sta, total);
  const kecamatanPct = pct(subdistricts, total);
  const merekModelPct = pct(brands, total);
  const tahunPct = pct(years, total);
  const dataTeknisPct = pct(specs, total);
  const kondisiSurveiPct = pct(surveyed, total);
  const rataRataPct =
    Math.round(
      ((koordinatPct +
        ruasPct +
        staPct +
        kecamatanPct +
        merekModelPct +
        tahunPct +
        dataTeknisPct) /
        7) *
        10
    ) / 10;

  return {
    koordinatPct,
    ruasPct,
    staPct,
    kecamatanPct,
    merekModelPct,
    tahunPct,
    dataTeknisPct,
    kondisiSurveiPct,
    rataRataPct,
  };
}

export function computeDataQualityReport(
  facilities: FacilityRecord[],
  categories: FacilityCategory[],
  districts: District[]
): DataQualityReport {
  const byCategory: CategoryDataQualityRow[] = categories.map((c) => {
    const items = facilities.filter((f) => f.category_id === c.id || f.category_code === c.code);
    const unverifiedCount = items.filter((f) => f.verification_status !== 'Terverifikasi').length;
    const invalidVerifiedCount = items.filter(
      (f) =>
        f.verification_status === 'Terverifikasi' &&
        !getFacilityVerificationEligibility(f).eligible
    ).length;

    return {
      categoryId: c.id,
      categoryCode: c.code,
      categoryName: c.name,
      totalAssets: items.length,
      unverifiedCount,
      invalidVerifiedCount,
      completeness: computeGroupCompleteness(items),
    };
  });

  const byDistrict: DistrictDataQualityRow[] = districts
    .map((d) => {
      const items = facilities.filter((f) => f.district_id === d.id);
      const unverifiedCount = items.filter((f) => f.verification_status !== 'Terverifikasi').length;
      const invalidVerifiedCount = items.filter(
        (f) =>
          f.verification_status === 'Terverifikasi' &&
          !getFacilityVerificationEligibility(f).eligible
      ).length;

      return {
        districtId: d.id,
        districtCode: d.code,
        districtName: d.name,
        districtType: d.type,
        totalAssets: items.length,
        unverifiedCount,
        invalidVerifiedCount,
        completeness: computeGroupCompleteness(items),
      };
    })
    .sort((a, b) => {
      if (a.totalAssets === 0 && b.totalAssets > 0) return -1;
      if (b.totalAssets === 0 && a.totalAssets > 0) return 1;
      return b.totalAssets - a.totalAssets || a.districtName.localeCompare(b.districtName, 'id');
    });

  const emptyDistricts = districts
    .filter((d) => !facilities.some((f) => f.district_id === d.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  const invalidVerifiedFacilities = facilities.filter(
    (f) =>
      f.verification_status === 'Terverifikasi' &&
      !getFacilityVerificationEligibility(f).eligible
  );

  const deficiencies: FacilityDeficiencyRow[] = [];
  for (const f of facilities) {
    const missingFields = getFacilityMissingRequiredFields(f);
    const elig = getFacilityVerificationEligibility(f);
    const invalidVerifiedReasons =
      f.verification_status === 'Terverifikasi' && !elig.eligible ? elig.missingFields : [];

    if (missingFields.length > 0 || invalidVerifiedReasons.length > 0) {
      deficiencies.push({
        facilityId: f.id,
        inventoryCode: f.inventory_code,
        name: f.name,
        categoryName: f.category_name,
        districtName: f.district_name,
        verificationStatus: f.verification_status,
        conditionStatus: String(f.condition_status),
        missingFields,
        invalidVerifiedReasons,
      });
    }
  }

  const globalCompleteness = computeGroupCompleteness(facilities);

  return {
    summary: {
      totalAssets: facilities.length,
      unverifiedCount: facilities.filter((f) => f.verification_status !== 'Terverifikasi').length,
      invalidVerifiedCount: invalidVerifiedFacilities.length,
      emptyDistrictsCount: emptyDistricts.length,
      surveyedConditionPct: globalCompleteness.kondisiSurveiPct,
      overallCompletenessPct: globalCompleteness.rataRataPct,
    },
    byCategory,
    byDistrict,
    emptyDistricts,
    invalidVerifiedFacilities,
    deficiencies,
  };
}

export function buildDataQualityDeficiencyWorkbook(report: DataQualityReport): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['Indikator Kualitas Data SIFASKES', 'Nilai'],
    ['Total Fasilitas Terdata', report.summary.totalAssets],
    ['Kelengkapan Rata-Rata Kolom Wajib (%)', report.summary.overallCompletenessPct],
    ['Sudah Disurvei Kondisi Fisik (%)', report.summary.surveyedConditionPct],
    ['Status Belum Terverifikasi (unit)', report.summary.unverifiedCount],
    ['Status Terverifikasi Namun Data Tidak Lengkap (unit)', report.summary.invalidVerifiedCount],
    ['Kabupaten/Kota Tanpa Data Fasilitas (wilayah)', report.summary.emptyDistrictsCount],
    [
      'Daftar Kab/Kota Tanpa Data',
      report.emptyDistricts.map((d) => d.name).join(', ') || 'Seluruh 24 Kab/Kota sudah memiliki data',
    ],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Ringkasan Kualitas');

  const categoryRows = [
    [
      'Kode Kategori',
      'Nama Kategori',
      'Jumlah Aset',
      'Belum Terverifikasi',
      'Terverifikasi Tidak Valid',
      'Koordinat (%)',
      'Ruas Jalan (%)',
      'STA (%)',
      'Kecamatan (%)',
      'Merek/Model (%)',
      'Tahun (%)',
      'Data Teknis (%)',
      'Rata-Rata (%)',
    ],
    ...report.byCategory.map((c) => [
      c.categoryCode,
      c.categoryName,
      c.totalAssets,
      c.unverifiedCount,
      c.invalidVerifiedCount,
      c.completeness.koordinatPct,
      c.completeness.ruasPct,
      c.completeness.staPct,
      c.completeness.kecamatanPct,
      c.completeness.merekModelPct,
      c.completeness.tahunPct,
      c.completeness.dataTeknisPct,
      c.completeness.rataRataPct,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(categoryRows), 'Per Kategori');

  const districtRows = [
    [
      'Kode Wilayah',
      'Kabupaten / Kota',
      'Status Cakupan',
      'Jumlah Aset',
      'Belum Terverifikasi',
      'Terverifikasi Tidak Valid',
      'Koordinat (%)',
      'Ruas Jalan (%)',
      'STA (%)',
      'Kecamatan (%)',
      'Merek/Model (%)',
      'Tahun (%)',
      'Data Teknis (%)',
      'Rata-Rata (%)',
    ],
    ...report.byDistrict.map((d) => [
      d.districtCode,
      d.districtName,
      d.totalAssets === 0 ? 'BELUM ADA DATA' : 'Terdata',
      d.totalAssets,
      d.unverifiedCount,
      d.invalidVerifiedCount,
      d.completeness.koordinatPct,
      d.completeness.ruasPct,
      d.completeness.staPct,
      d.completeness.kecamatanPct,
      d.completeness.merekModelPct,
      d.completeness.tahunPct,
      d.completeness.dataTeknisPct,
      d.completeness.rataRataPct,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(districtRows), 'Per Kab-Kota');

  const deficiencyRows = [
    [
      'Kode Inventarisasi',
      'Nama Fasilitas',
      'Kategori',
      'Kabupaten / Kota',
      'Status Verifikasi',
      'Kondisi Fisik',
      'Kolom Wajib yang Masih Kosong',
      'Pelanggaran Aturan Verifikasi',
    ],
    ...report.deficiencies.map((item) => [
      item.inventoryCode,
      item.name,
      item.categoryName,
      item.districtName,
      item.verificationStatus,
      item.conditionStatus,
      item.missingFields.join(', ') || '-',
      item.invalidVerifiedReasons.length > 0
        ? `Status Terverifikasi tidak sah (kurang: ${item.invalidVerifiedReasons.join(', ')})`
        : '-',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(deficiencyRows), 'Daftar Kekurangan Aset');

  return wb;
}
