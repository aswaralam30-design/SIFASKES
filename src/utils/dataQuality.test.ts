import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildDataQualityDeficiencyWorkbook,
  computeDataQualityReport,
  getFacilityVerificationEligibility,
} from './dataQuality';
import {
  buildCategoryImportTemplateWorkbook,
  buildFailedImportRowsWorkbook,
  getTemplateHeadersForCategory,
} from './excelTemplates';
import { parseInventoryImportRows } from './inventoryValidation';
import type { District, FacilityCategory, FacilityRecord, FacilitySubcategory, RoadSegment } from '../types';

const categories: FacilityCategory[] = [
  { id: 1, code: 'APILL', name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)', module_key: 'apill' },
  { id: 2, code: 'PJU_PLN', name: 'PJU Konvensional (PLN)', module_key: 'pju_conventional' },
];

const subcategories: FacilitySubcategory[] = [
  { id: 10, category_id: 1, code: 'APILL_SIMPANG', name: 'APILL Persimpangan' },
  { id: 20, category_id: 2, code: 'PJU_PLN_TUNGGAL', name: 'PJU PLN Lengan Tunggal' },
];

const districts: District[] = [
  { id: 22, code: '7371', name: 'Kota Makassar', type: 'Kota', capital: 'Makassar' },
  { id: 12, code: '7312', name: 'Kabupaten Soppeng', type: 'Kabupaten', capital: 'Watansoppeng' },
  { id: 14, code: '7314', name: 'Kabupaten Sidenreng Rappang', type: 'Kabupaten', capital: 'Pangkajene' },
  { id: 18, code: '7318', name: 'Kabupaten Tana Toraja', type: 'Kabupaten', capital: 'Makale' },
];

const roadSegments: RoadSegment[] = [
  {
    id: 1,
    segment_number: '010 12 K',
    segment_name: 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)',
    district_id: 22,
    district_name: 'Kota Makassar',
    district_name_raw: 'Kota Makassar',
    length_km: 12.46,
    start_point: null,
    end_point: null,
    sta_start: null,
    sta_end: null,
    geometry_json: null,
    admin_notes: null,
    is_active: 1,
    source_id: 1,
    import_id: null,
    source_name: 'BBPJN Sulawesi Selatan',
    source_document_number: null,
    data_year: null,
    retrieval_date: null,
    verification_status: 'Terverifikasi',
    updated_by: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
  },
];

function makeSampleFacility(overrides: Partial<FacilityRecord>): FacilityRecord {
  return {
    id: 1,
    inventory_code: 'SIFASKES-APILL-2026-0001',
    name: 'APILL Simpang Uji',
    category_id: 1,
    category_code: 'APILL',
    category_name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)',
    module_key: 'apill',
    location_id: 1,
    location_name: 'Simpang Uji',
    district_id: 22,
    district_name: 'Kota Makassar',
    subdistrict: 'Tamalanrea',
    road_segment_id: 1,
    segment_number: '010 12 K',
    segment_name: 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)',
    road_verification_status: 'Terverifikasi',
    sta: 'KM 10+100',
    latitude: -5.1342,
    longitude: 119.4892,
    procurement_year: 2024,
    unit_count: 1,
    unit_label: 'Unit',
    brand_model: 'Controller XYZ',
    technical_specs: '4 Fase 90 detik',
    condition_status: 'Baik',
    operational_status: 'Berfungsi Normal',
    asset_owner_id: 1,
    managing_institution_id: 1,
    maintenance_institution_id: 1,
    bptd_authority_status: 'Kewenangan Penuh BPTD',
    budget_source: 'APBN',
    asset_control_status: 'Aset Milik BPTD',
    inventory_status: 'Terdata',
    verification_status: 'Terverifikasi',
    notes: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    ...overrides,
  };
}

test('getFacilityVerificationEligibility requires coordinates in Sulsel, road_segment_id, and surveyed condition', () => {
  const valid = getFacilityVerificationEligibility(makeSampleFacility({}));
  assert.equal(valid.eligible, true);
  assert.equal(valid.missingFields.length, 0);

  const missingAll = getFacilityVerificationEligibility(
    makeSampleFacility({
      latitude: null,
      longitude: null,
      road_segment_id: null,
      condition_status: 'Belum Disurvei',
    })
  );
  assert.equal(missingAll.eligible, false);
  assert.equal(missingAll.missingFields.length, 3);

  const outsideSulsel = getFacilityVerificationEligibility(
    makeSampleFacility({
      latitude: -6.2,
      longitude: 106.8,
    })
  );
  assert.equal(outsideSulsel.eligible, false);
  assert.ok(outsideSulsel.missingFields[0].includes('Sulawesi Selatan'));
});

test('computeDataQualityReport computes completeness, empty districts, invalid verified assets, and Excel export', () => {
  const facilities: FacilityRecord[] = [
    makeSampleFacility({ id: 1 }),
    makeSampleFacility({
      id: 2,
      inventory_code: 'SIFASKES-APILL-2026-0002',
      latitude: null,
      longitude: null,
      road_segment_id: null,
      sta: null,
      subdistrict: null,
      brand_model: null,
      procurement_year: null,
      technical_specs: null,
      condition_status: 'Belum Disurvei',
      verification_status: 'Terverifikasi', // invalid verified!
    }),
  ];

  const report = computeDataQualityReport(facilities, categories, districts);

  assert.equal(report.summary.totalAssets, 2);
  assert.equal(report.summary.invalidVerifiedCount, 1);
  assert.equal(report.summary.emptyDistrictsCount, 3);
  assert.deepEqual(
    report.emptyDistricts.map((d) => d.name),
    ['Kabupaten Sidenreng Rappang', 'Kabupaten Soppeng', 'Kabupaten Tana Toraja']
  );

  const apillRow = report.byCategory.find((c) => c.categoryCode === 'APILL');
  assert.ok(apillRow);
  assert.equal(apillRow.totalAssets, 2);
  assert.equal(apillRow.completeness.koordinatPct, 50);
  assert.equal(apillRow.completeness.ruasPct, 50);
  assert.equal(apillRow.completeness.kondisiSurveiPct, 50);

  const wb = buildDataQualityDeficiencyWorkbook(report);
  assert.ok(wb.SheetNames.includes('Daftar Kekurangan Aset'));
  const deficiencySheet = XLSX.utils.sheet_to_json(wb.Sheets['Daftar Kekurangan Aset']);
  assert.equal(deficiencySheet.length, 1);
});

test('buildCategoryImportTemplateWorkbook creates category-specific columns without fabricated rows and exports failed rows', () => {
  const pjuHeaders = getTemplateHeadersForCategory('PJU_PLN');
  assert.ok(pjuHeaders.includes('ID Pelanggan PLN'));
  assert.ok(!pjuHeaders.includes('Jumlah Fase APILL'));

  const { workbook, fileName } = buildCategoryImportTemplateWorkbook('APILL', {
    categories,
    subcategories,
    districts,
    roadSegments,
  });
  assert.equal(fileName, 'template_impor_apill_sifaskes.xlsx');
  assert.deepEqual(workbook.SheetNames, [
    'Template Inventarisasi',
    'Panduan Pengisian',
    'Daftar Pilihan',
    'Referensi Ruas Sulsel',
  ]);
  const templateData = XLSX.utils.sheet_to_json(workbook.Sheets['Template Inventarisasi']);
  assert.equal(templateData.length, 0);

  const parsed = parseInventoryImportRows(
    [
      {
        'Nama Fasilitas': 'APILL Luar Sulsel',
        Kategori: 'APILL',
        'Kabupaten/Kota': 'Kota Makassar',
        'Lokasi Patokan': 'Simpang Luar',
        Lintang: -6.2,
        Bujur: 106.8,
      },
      {
        'Nama Fasilitas': 'APILL Kosong Kondisi',
        Kategori: 'APILL',
        'Kabupaten/Kota': 'Kota Makassar',
        'Lokasi Patokan': 'Simpang Daya',
        Lintang: -5.11,
        Bujur: 119.51,
      },
    ],
    { categories, subcategories, districts, roadSegments },
    []
  );
  assert.equal(parsed[0].status, 'invalid');
  assert.ok(parsed[0].messages.some((m) => m.includes('Sulawesi Selatan')));
  assert.equal(parsed[1].status, 'valid');
  assert.equal(parsed[1].condition_status, 'Belum Disurvei');
  assert.equal(parsed[1].operational_status, 'Belum Dioperasikan');

  const failedWb = buildFailedImportRowsWorkbook(parsed);
  const failedRows = XLSX.utils.sheet_to_json(failedWb.Sheets['Laporan Baris Gagal']);
  assert.equal(failedRows.length, 1);
});
