import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCategoryChartData,
  buildDistrictConditionChartData,
  buildDistrictDistribution,
  buildMaintenanceChartData,
  buildOperationalChartData,
  buildPriorityRecommendations,
  buildRoadDistrictChartData,
  buildRoadDistribution,
  computeConditionSummary,
  computeOperationalSummary,
  findApproachingSchedules,
  summarizeMaintenanceStatus,
} from './analyticsEngine';
import type {
  DamageRecord,
  District,
  FacilityCategory,
  FacilityRecord,
  MaintenanceRecord,
  RoadSegment,
  ScheduleRecord,
} from '../types';

function makeFacility(
  id: number,
  condition: FacilityRecord['condition_status'],
  operational: FacilityRecord['operational_status'] = 'Berfungsi Normal'
): FacilityRecord {
  return {
    id,
    inventory_code: `SIFASKES-${id}`,
    name: `Fasilitas ${id}`,
    category_id: 1,
    category_code: 'APILL',
    category_name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)',
    module_key: 'apill',
    location_id: id,
    location_name: 'Simpang Uji',
    district_id: 22,
    district_name: 'Kota Makassar',
    road_segment_id: id === 4 ? null : 1,
    segment_number: id === 4 ? null : '010 12 K',
    segment_name: id === 4 ? null : 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)',
    road_verification_status: id === 4 ? 'Belum Terverifikasi' : 'Terverifikasi',
    sta: null,
    latitude: null,
    longitude: null,
    procurement_year: 2023,
    unit_count: 2,
    unit_label: 'Unit',
    condition_status: condition,
    operational_status: operational,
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
}

test('computeConditionSummary and computeOperationalSummary compute separated breakdowns accurately', () => {
  const empty = computeConditionSummary([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.percentages.Baik, 0);

  const facilities = [
    makeFacility(1, 'Baik', 'Berfungsi Normal'),
    makeFacility(2, 'Rusak Berat', 'Tidak Berfungsi'),
    makeFacility(3, 'Hilang', 'Tidak Berfungsi'),
    makeFacility(4, 'Rusak ringan', 'Berfungsi Sebagian'),
  ];

  const condSummary = computeConditionSummary(facilities);
  assert.equal(condSummary.total, 4);
  assert.equal(condSummary.baik, 1);
  assert.equal(condSummary.rusakRingan, 1);
  assert.equal(condSummary.rusakBerat, 1);
  assert.equal(condSummary.hilang, 1);
  assert.equal(condSummary.percentages.Baik, 25);
  assert.equal(condSummary.percentages.Hilang, 25);

  const opSummary = computeOperationalSummary(facilities);
  assert.equal(opSummary.berfungsiNormal, 1);
  assert.equal(opSummary.berfungsiSebagian, 1);
  assert.equal(opSummary.tidakBerfungsi, 2);
  assert.equal(opSummary.percentages['Tidak Berfungsi'], 50);
});

test('buildDistrictDistribution and buildRoadDistribution aggregate counts and unverified roads cleanly', () => {
  const districts: District[] = [
    { id: 22, code: '7371', name: 'Kota Makassar', type: 'Kota', capital: 'Makassar' },
  ];
  const roads: RoadSegment[] = [
    {
      id: 1,
      segment_number: '010 12 K',
      segment_name: 'JLN. PERINTIS KEMERDEKAAN (MAKASSAR)',
      district_id: 22,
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
  const facilities = [
    makeFacility(1, 'Baik', 'Berfungsi Normal'),
    makeFacility(4, 'Rusak Berat', 'Tidak Berfungsi'),
  ];

  const distDist = buildDistrictDistribution(facilities, districts);
  assert.equal(distDist.length, 1);
  assert.equal(distDist[0].assetCount, 2);
  assert.equal(distDist[0].unitCount, 4);
  assert.equal(distDist[0].baikCount, 1);
  assert.equal(distDist[0].damagedCount, 1);

  const roadDist = buildRoadDistribution(facilities, roads);
  assert.equal(roadDist.length, 2);
});

test('buildPriorityRecommendations ranks severe/emergency open damages highest', () => {
  const facilities = [
    makeFacility(1, 'Baik', 'Berfungsi Normal'),
    makeFacility(2, 'Rusak Berat', 'Tidak Berfungsi'),
  ];
  const damages: DamageRecord[] = [
    {
      id: 1,
      report_number: 'DMG-001',
      report_date: '2026-02-01',
      facility_id: 2,
      damage_location: 'Simpang A',
      damage_type: 'Controller Mati',
      description: 'Mati total',
      cause: null,
      priority: 'Darurat',
      handling_recommendation: 'Ganti modul',
      follow_up_status: 'Menunggu',
      created_at: '2026-02-01',
      updated_at: '2026-02-01',
    },
  ];
  const recs = buildPriorityRecommendations(facilities, damages);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].facilityId, 2);
  assert.equal(recs[0].highestPriority, 'Darurat');
});

test('findApproachingSchedules returns open tasks within 7 days', () => {
  const schedules: ScheduleRecord[] = [
    {
      id: 1,
      schedule_code: 'SCH-01',
      facility_id: 1,
      schedule_type: 'Pemeriksaan Rutin',
      planned_date: '2026-12-08',
      due_date: '2026-12-09',
      assigned_to: null,
      status: 'Terjadwal',
      notes: null,
      created_at: '2026-12-01',
    },
    {
      id: 2,
      schedule_code: 'SCH-02',
      facility_id: 1,
      schedule_type: 'Pemeliharaan Berkala',
      planned_date: '2026-12-25',
      due_date: '2026-12-28',
      assigned_to: null,
      status: 'Terjadwal',
      notes: null,
      created_at: '2026-12-01',
    },
  ];
  const approaching = findApproachingSchedules(schedules, '2026-12-05', 7);
  assert.equal(approaching.length, 1);
  assert.equal(approaching[0].schedule_code, 'SCH-01');
});

test('dashboard chart helpers build category, operational, maintenance, and road district chart series', () => {
  const categories: FacilityCategory[] = [
    { id: 1, code: 'APILL', name: 'APILL', module_key: 'apill' },
    { id: 2, code: 'RAMBU', name: 'Rambu Lalu Lintas', module_key: 'general' },
  ];
  const facilities = [
    makeFacility(1, 'Baik', 'Berfungsi Normal'),
    makeFacility(2, 'Rusak Berat', 'Tidak Berfungsi'),
  ];
  const catData = buildCategoryChartData(facilities, categories);
  assert.equal(catData.length, 1);
  assert.equal(catData[0].code, 'APILL');
  assert.equal(catData[0].jumlah, 2);
  assert.equal(catData[0].baik, 1);
  assert.equal(catData[0].rusak, 1);

  const opSeries = buildOperationalChartData(computeOperationalSummary(facilities));
  assert.equal(opSeries.length, 5);
  assert.equal(opSeries[0].jumlah, 1);
  assert.equal(opSeries[2].jumlah, 1);

  const maintList: MaintenanceRecord[] = [
    {
      id: 1,
      work_number: 'MT-01',
      facility_id: 1,
      damage_id: null,
      work_location: 'Simpang Lima',
      work_type: 'Perbaikan',
      status: 'Selesai',
      start_date: '2026-01-10',
      target_date: '2026-01-11',
      completion_date: '2026-01-11',
      technician_id: null,
      technician_name: 'Tim Lapangan',
      work_description: 'Penggantian LED',
      total_cost: 100000,
      work_result: 'Berfungsi normal kembali',
      created_at: '2026-01-10',
      updated_at: '2026-01-11',
    },
  ];
  const maintSeries = buildMaintenanceChartData(summarizeMaintenanceStatus(maintList));
  assert.equal(maintSeries.find((s) => s.name === 'Selesai')?.jumlah, 1);

  const districts: District[] = [
    { id: 22, code: '7371', name: 'Kota Makassar', type: 'Kota', capital: 'Makassar' },
    { id: 1, code: '7308', name: 'Kabupaten Bone', type: 'Kabupaten', capital: 'Watampone' },
  ];
  const roads: RoadSegment[] = [
    {
      id: 1,
      segment_number: '010 12 K',
      segment_name: 'JLN. PERINTIS KEMERDEKAAN',
      district_id: 22,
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
    {
      id: 2,
      segment_number: '025',
      segment_name: 'WATAMPONE - POMPANUA',
      district_id: 1,
      district_name_raw: 'Kabupaten Bone',
      length_km: 42.36,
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
  const roadDistrictSeries = buildRoadDistrictChartData(roads, districts, 5);
  assert.equal(roadDistrictSeries.length, 2);
  assert.equal(roadDistrictSeries[0].district, 'Kab. Bone');
  assert.equal(roadDistrictSeries[0].totalKm, 42.36);

  const distCond = buildDistrictConditionChartData(buildDistrictDistribution(facilities, districts));
  assert.equal(distCond[0].district, 'Kota Makassar');
  assert.equal(distCond[0].baik, 1);
  assert.equal(distCond[0].rusak, 1);
});
