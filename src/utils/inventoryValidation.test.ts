import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDuplicateFacility,
  matchCategory,
  matchRoadSegment,
  normalizeConditionStatus,
  normalizeOperationalStatus,
  parseInventoryImportRows,
  validateFacilityInput,
} from './inventoryValidation';
import type { District, FacilityCategory, FacilityRecord, FacilitySubcategory, RoadSegment } from '../types';

const sampleCategories: FacilityCategory[] = [
  { id: 1, code: 'RAMBU', name: 'Rambu Lalu Lintas', module_key: 'general' },
  { id: 2, code: 'MARKA', name: 'Marka Jalan', module_key: 'general' },
  { id: 3, code: 'WARNING_LIGHT_PLN', name: 'Warning Light Konvensional', module_key: 'general' },
  { id: 4, code: 'WARNING_LIGHT_SOLAR', name: 'Warning Light Tenaga Surya', module_key: 'general' },
  { id: 5, code: 'GUARDRAIL', name: 'Alat Pengaman Pengguna Jalan', module_key: 'general' },
  { id: 6, code: 'LRK', name: 'Lokasi Rawan Kecelakaan (LRK)', module_key: 'general' },
];

const sampleSubcategories: FacilitySubcategory[] = [
  { id: 10, category_id: 1, code: 'RAMBU_PERINGATAN', name: 'Rambu Peringatan' },
  { id: 11, category_id: 5, code: 'PG_GUARDRAIL', name: 'Pagar Pengaman Jalan (Guardrail Baja)' },
];

const sampleDistricts: District[] = [
  { id: 22, code: '7371', name: 'Kota Makassar', type: 'Kota', capital: 'Makassar' },
  { id: 8, code: '7308', name: 'Kabupaten Maros', type: 'Kabupaten', capital: 'Turikale' },
];

const sampleRoads: RoadSegment[] = [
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

const existingFacilities: FacilityRecord[] = [
  {
    id: 1,
    inventory_code: 'SIFASKES-RAMBU-2026-0001',
    name: 'Rambu Peringatan Tikungan KM 12',
    category_id: 1,
    category_code: 'RAMBU',
    category_name: 'Rambu Lalu Lintas',
    subcategory_id: 10,
    module_key: 'general',
    location_id: 1,
    location_name: 'Depan Kampus Unhas KM 12',
    district_id: 22,
    district_name: 'Kota Makassar',
    road_segment_id: 1,
    segment_number: '010 12 K',
    segment_name: 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)',
    road_verification_status: 'Terverifikasi',
    sta: 'KM 12+200',
    latitude: -5.1342,
    longitude: 119.4892,
    procurement_year: 2024,
    unit_count: 2,
    unit_label: 'Unit',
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
  },
];

test('normalizes physical conditions and operational statuses cleanly and separately', () => {
  assert.equal(normalizeConditionStatus('rusak ringan'), 'Rusak Ringan');
  assert.equal(normalizeConditionStatus('Hilang'), 'Hilang');
  assert.equal(normalizeConditionStatus('Tidak berfungsi'), 'Rusak Berat');

  assert.equal(normalizeOperationalStatus('Beroperasi Normal'), 'Berfungsi Normal');
  assert.equal(normalizeOperationalStatus('Dalam proses'), 'Dalam Perbaikan');
  assert.equal(normalizeOperationalStatus(undefined, 'Hilang'), 'Tidak Berfungsi');
});

test('validates Indonesian coordinates and rejects unpaired/out-of-bounds GPS', () => {
  const badLat = validateFacilityInput({
    name: 'Rambu A',
    category_id: 1,
    district_id: 22,
    location_name: 'Simpang Lima',
    unit_count: 1,
    latitude: 45.2,
    longitude: 119.4,
  });
  assert.equal(badLat.valid, false);
  assert.ok(badLat.errors.some((e) => e.includes('lintang')));

  const validSulsel = validateFacilityInput({
    name: 'Rambu A',
    category_id: 1,
    district_id: 22,
    location_name: 'Simpang Lima',
    unit_count: 2,
    procurement_year: 2024,
    installation_year: 2024,
    latitude: -5.13,
    longitude: 119.42,
  });
  assert.equal(validSulsel.valid, true);
  assert.equal(validSulsel.warnings.length, 0);
});

test('detects exact code and near-duplicate coordinates/names', () => {
  const dupCode = detectDuplicateFacility(
    { inventory_code: 'SIFASKES-RAMBU-2026-0001', category_id: 1, district_id: 22 },
    existingFacilities
  );
  assert.equal(dupCode.hasExactCode, true);
  assert.equal(dupCode.matches.length, 1);

  const dupCoord = detectDuplicateFacility(
    {
      name: 'Rambu Baru Berbeda',
      category_id: 1,
      district_id: 22,
      latitude: -5.13425,
      longitude: 119.48921,
    },
    existingFacilities
  );
  assert.equal(dupCoord.hasExactCode, false);
  assert.equal(dupCoord.matches.length, 1);
});

test('matches official road segments strictly without fabricating unverified roads', () => {
  const matched = matchRoadSegment('010 12 K', null, sampleRoads);
  assert.equal(matched?.id, 1);

  const missing = matchRoadSegment('999 FIKTIF', 'JALAN KHAYALAN', sampleRoads);
  assert.equal(missing, null);
});

test('parses Excel import rows and flags duplicates & unverified roads accurately', () => {
  assert.equal(matchCategory('Warning Light Tenaga Surya', sampleCategories)?.code, 'WARNING_LIGHT_SOLAR');
  assert.equal(matchCategory('Paku Jalan (Road Stud)', sampleCategories)?.code, 'MARKA');

  const parsed = parseInventoryImportRows(
    [
      {
        'Nama Fasilitas': 'Guardrail Jembatan Maros',
        Kategori: 'Alat Pengaman Pengguna Jalan',
        Subkategori: 'Pagar Pengaman Jalan (Guardrail Baja)',
        'Kabupaten/Kota': 'Maros',
        'Nomor Ruas': '999',
        'Lokasi Patokan': 'KM 25 Maros',
        'Jumlah Unit': 10,
        Satuan: 'Batang',
        'Kondisi Fisik': 'Rusak Sedang',
        'Status Operasional': 'Berfungsi Sebagian',
      },
    ],
    {
      categories: sampleCategories,
      subcategories: sampleSubcategories,
      districts: sampleDistricts,
      roadSegments: sampleRoads,
    },
    existingFacilities
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].status, 'valid');
  assert.equal(parsed[0].category_name, 'Alat Pengaman Pengguna Jalan');
  assert.equal(parsed[0].subcategory_id, 11);
  assert.equal(parsed[0].road_verification_status, 'Belum Terverifikasi');
  assert.equal(parsed[0].condition_status, 'Rusak Sedang');
  assert.equal(parsed[0].operational_status, 'Berfungsi Sebagian');

  const parsedBlankConditionAndOutOfBounds = parseInventoryImportRows(
    [
      {
        'Nama Fasilitas': 'Rambu Tanpa Kondisi',
        Kategori: 'Rambu Lalu Lintas',
        'Kabupaten/Kota': 'Maros',
        'Lokasi Patokan': 'KM 28 Maros',
        Lintang: -5.01,
        Bujur: 119.58,
      },
      {
        'Nama Fasilitas': 'Rambu Jakarta (Harus Gagal)',
        Kategori: 'Rambu Lalu Lintas',
        'Kabupaten/Kota': 'Maros',
        'Lokasi Patokan': 'KM 10',
        Lintang: -6.2,
        Bujur: 106.8,
      },
    ],
    {
      categories: sampleCategories,
      subcategories: sampleSubcategories,
      districts: sampleDistricts,
      roadSegments: sampleRoads,
    },
    existingFacilities
  );

  assert.equal(parsedBlankConditionAndOutOfBounds[0].status, 'valid');
  assert.equal(parsedBlankConditionAndOutOfBounds[0].condition_status, 'Belum Disurvei');
  assert.equal(parsedBlankConditionAndOutOfBounds[0].operational_status, 'Belum Dioperasikan');
  assert.equal(parsedBlankConditionAndOutOfBounds[1].status, 'invalid');
  assert.ok(parsedBlankConditionAndOutOfBounds[1].messages.some((m) => m.includes('Sulawesi Selatan')));
});
