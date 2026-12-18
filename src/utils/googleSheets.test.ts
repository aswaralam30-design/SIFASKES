import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFacilitiesSheetValues,
  buildRoadSegmentsSheetValues,
  buildSheetValuesFromTable,
  extractSpreadsheetId,
  parseSheetValuesToRecords,
  parseSheetValuesToRoadRows,
} from './googleSheets';
import { parseInventoryImportRows } from './inventoryValidation';
import type { District, FacilityCategory, FacilityRecord, RoadSegment } from '../types';

test('extractSpreadsheetId parses full Google Sheets URLs and raw spreadsheet IDs', () => {
  assert.equal(
    extractSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'
    ),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(
    extractSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(extractSpreadsheetId('invalid'), '');
});

test('buildSheetValuesFromTable, buildRoadSegmentsSheetValues, and buildFacilitiesSheetValues serialize cleanly', () => {
  const table = buildSheetValuesFromTable(['A', 'B'], [
    ['Satu', 10],
    ['Dua', 20],
  ]);
  assert.equal(table.length, 3);
  assert.deepEqual(table[0], ['A', 'B']);
  assert.deepEqual(table[1], ['Satu', '10']);

  const road: RoadSegment = {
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
    admin_notes: 'Fungsi Jalan: JAP',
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
  };
  const roadValues = buildRoadSegmentsSheetValues([road]);
  assert.equal(roadValues.length, 2);
  assert.equal(roadValues[1][0], '010 12 K');
  assert.equal(roadValues[1][3], '12.46');

  const fac: FacilityRecord = {
    id: 1,
    inventory_code: 'SIFASKES-RAMBU-2026-0001',
    name: 'Rambu Peringatan',
    category_id: 1,
    category_code: 'RAMBU',
    category_name: 'Rambu Lalu Lintas',
    module_key: 'general',
    location_id: 1,
    location_name: 'KM 10',
    district_id: 22,
    district_name: 'Kota Makassar',
    road_segment_id: 1,
    segment_number: '010 12 K',
    segment_name: 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)',
    sta: null,
    latitude: -5.13,
    longitude: 119.48,
    procurement_year: 2025,
    unit_count: 1,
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
  };
  const facValues = buildFacilitiesSheetValues([fac]);
  assert.equal(facValues.length, 2);
  assert.equal(facValues[1][0], 'SIFASKES-RAMBU-2026-0001');
});

test('parseSheetValuesToRoadRows maps spreadsheet rows into road import records and skips blank rows', () => {
  const parsed = parseSheetValuesToRoadRows([
    ['Nomor Ruas', 'Nama Ruas', 'Kabupaten/Kota', 'Panjang (km)'],
    ['001', 'BTS. PROV. SULBAR - BTS. KOTA PINRANG', 'Kabupaten Pinrang', '43.43'],
    ['', '', '', ''],
    ['002', 'BTS. KOTA PINRANG - BTS. KOTA PARE PARE', '', '20.09'],
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0]['Nomor Ruas'], '001');
  assert.equal(parsed[1]['Panjang (km)'], '20.09');
});

test('parseSheetValuesToRecords integrates cleanly with parseInventoryImportRows for Google Sheets facility import', () => {
  const sheetRecords = parseSheetValuesToRecords([
    [
      'Kategori',
      'Sistem APILL',
      'Jumlah Fase APILL',
      'Waktu Siklus APILL (Detik)',
      'Mode Program APILL',
      'Rincian Durasi Fase APILL',
      'Nama Fasilitas',
      'Kabupaten/Kota',
      'Lokasi Patokan',
      'Lintang',
      'Bujur',
    ],
    [
      'APILL',
      'FLASH',
      '3',
      '105',
      'Fixed Time',
      'Fase 1: H30/K3/AR2; Fase 2: H30/K3/AR2; Fase 3: H30/K3/AR2',
      'Simpang Baru Sulsel',
      'Kota Makassar',
      'Simpang Pettarani',
      '-5.147665',
      '119.432732',
    ],
    ['Rambu Lalu Lintas', '', '', '', '', '', 'Rambu Tikungan Tajam', 'Kabupaten Maros', 'KM 24', '-5.0044', '119.5731'],
  ]);

  const categories: FacilityCategory[] = [
    { id: 1, code: 'RAMBU', name: 'Rambu Lalu Lintas', module_key: 'general' },
    { id: 3, code: 'APILL', name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)', module_key: 'apill' },
  ];
  const districts: District[] = [
    { id: 8, code: '7308', name: 'Kabupaten Maros', type: 'Kabupaten', capital: 'Turikale' },
    { id: 22, code: '7371', name: 'Kota Makassar', type: 'Kota', capital: 'Makassar' },
  ];

  const parsed = parseInventoryImportRows(
    sheetRecords,
    { categories, subcategories: [], districts, roadSegments: [] },
    []
  );

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].status, 'valid');
  assert.equal(parsed[0].apill_system, 'OTONOM');
  assert.equal(parsed[0].apill_phase_count, 3);
  assert.equal(parsed[0].apill_cycle_time_sec, 105);
  assert.equal(parsed[0].apill_timing_mode, 'Fixed Time');
  assert.ok(parsed[0].apill_phase_durations_json?.includes('"green_sec":30'));
  assert.equal(parsed[0].latitude, -5.147665);
  assert.equal(parsed[1].category_id, 1);
  assert.equal(parsed[1].district_id, 8);
});
