import test from 'node:test';
import assert from 'node:assert/strict';
import { SULSEL_OFFICIAL_APILL } from '../../server/apillSulselSeed';
import type { FacilityRecord } from '../types';
import {
  getFacilityApillSystem,
  normalizeApillSystemType,
  summarizeApillSystems,
} from './apillSystem';

test('SULSEL_OFFICIAL_APILL contains 95 curated rows with FLASH merged into OTONOM', () => {
  assert.equal(SULSEL_OFFICIAL_APILL.length, 95);

  const codes = new Set(SULSEL_OFFICIAL_APILL.map((item) => item.inventory_code));
  assert.equal(codes.size, 95);

  const counts = {
    ATCS: 0,
    OTONOM: 0,
    'SEMI ATCS': 0,
  };
  for (const item of SULSEL_OFFICIAL_APILL) {
    counts[item.apill_system] += 1;
  }

  assert.equal(counts.ATCS, 30);
  assert.equal(counts.OTONOM, 52);
  assert.equal(counts['SEMI ATCS'], 13);
  assert.equal(counts.ATCS + counts.OTONOM + counts['SEMI ATCS'], 95);
});

test('normalizeApillSystemType normalizes ATCS, OTONOM, SEMI ATCS, and legacy FLASH aliases to OTONOM', () => {
  assert.equal(normalizeApillSystemType('atcs'), 'ATCS');
  assert.equal(normalizeApillSystemType('SEMI-ATCS'), 'SEMI ATCS');
  assert.equal(normalizeApillSystemType('semi_atcs'), 'SEMI ATCS');
  assert.equal(normalizeApillSystemType('otonom'), 'OTONOM');
  assert.equal(normalizeApillSystemType('Standalone'), 'OTONOM');
  assert.equal(normalizeApillSystemType('flash'), 'OTONOM');
  assert.equal(normalizeApillSystemType('kedip'), 'OTONOM');
  assert.equal(normalizeApillSystemType('unknown-type'), null);
});

test('summarizeApillSystems aggregates system counts and district comparison', () => {
  const mkFacility = (
    id: number,
    districtId: number,
    districtName: string,
    controllerType: string
  ): FacilityRecord => ({
    id,
    inventory_code: `SIFASKES-APILL-2022-000${id}`,
    name: `Simpang Test ${id}`,
    category_id: 3,
    category_code: 'APILL',
    category_name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)',
    module_key: 'apill',
    location_id: id,
    location_name: `Simpang Test ${id}`,
    district_id: districtId,
    district_name: districtName,
    road_segment_id: null,
    segment_number: null,
    segment_name: null,
    sta: null,
    latitude: null,
    longitude: null,
    procurement_year: 2022,
    unit_count: 1,
    unit_label: 'Simpang',
    condition_status: 'Baik',
    operational_status: 'Berfungsi Normal',
    asset_owner_id: 1,
    managing_institution_id: 1,
    maintenance_institution_id: 1,
    bptd_authority_status: 'Kewenangan Penuh BPTD',
    budget_source: null,
    asset_control_status: 'Aset Milik Pemerintah Daerah',
    inventory_status: 'Terdata',
    verification_status: 'Terverifikasi',
    notes: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    traffic_light: { controller_type: controllerType },
  });

  const sample: FacilityRecord[] = [
    mkFacility(1, 22, 'Kota Makassar', 'ATCS'),
    mkFacility(2, 22, 'Kota Makassar', 'OTONOM'),
    mkFacility(3, 24, 'Kota Palopo', 'SEMI ATCS'),
    mkFacility(4, 5, 'Kabupaten Takalar', 'FLASH'),
  ];

  assert.equal(getFacilityApillSystem(sample[0]), 'ATCS');
  assert.equal(getFacilityApillSystem(sample[1]), 'OTONOM');
  assert.equal(getFacilityApillSystem(sample[3]), 'OTONOM');

  const summary = summarizeApillSystems(sample);
  assert.equal(summary.total, 4);
  assert.equal(summary.atcs, 1);
  assert.equal(summary.otonom, 2);
  assert.equal(summary.semiAtcs, 1);
  assert.equal(summary.byDistrict.length, 3);
  assert.equal(summary.byDistrict[0].shortDistrict, 'Kota Makassar');
  assert.equal(summary.byDistrict[0].atcs, 1);
  assert.equal(summary.byDistrict[0].otonom, 1);
});

test('getAtcsCapableIntersections and summarizeCctvByAtcsIntersections include only ATCS and SEMI ATCS', () => {
  const mkApill = (id: number, sys: string): FacilityRecord => ({
    id,
    inventory_code: `SIFASKES-APILL-2022-000${id}`,
    name: `Simpang ${sys} ${id}`,
    category_id: 3,
    category_code: 'APILL',
    category_name: 'APILL',
    module_key: 'apill',
    location_id: id,
    location_name: `Simpang ${sys} ${id}`,
    district_id: 22,
    district_name: 'Kota Makassar',
    road_segment_id: null,
    segment_number: null,
    segment_name: null,
    sta: null,
    latitude: null,
    longitude: null,
    procurement_year: 2022,
    unit_count: 1,
    unit_label: 'Simpang',
    condition_status: 'Baik',
    operational_status: 'Berfungsi Normal',
    asset_owner_id: 1,
    managing_institution_id: 1,
    maintenance_institution_id: 1,
    bptd_authority_status: 'Kewenangan Bersama',
    budget_source: null,
    asset_control_status: 'Aset Milik Pemerintah Daerah',
    inventory_status: 'Terdata',
    verification_status: 'Terverifikasi',
    notes: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    traffic_light: { controller_type: sys },
  });

  const cctvLinked: FacilityRecord = {
    ...mkApill(99, 'ATCS'),
    inventory_code: 'SIFASKES-CCTV-001',
    name: 'CCTV Simpang ATCS 1',
    category_id: 11,
    category_code: 'CCTV',
    category_name: 'CCTV Lalu Lintas',
    module_key: 'cctv',
    traffic_light: null,
    cctv_cameras: [{ id: 1, apill_facility_id: 1, camera_name: 'Kamera PTZ 1' }],
  };

  const rows: FacilityRecord[] = [
    mkApill(1, 'ATCS'),
    mkApill(2, 'OTONOM'),
    mkApill(3, 'SEMI ATCS'),
    mkApill(4, 'FLASH'),
    cctvLinked,
  ];

  // Dynamic import checks exact exported functions
  return import('./apillSystem').then((mod) => {
    const eligible = mod.getAtcsCapableIntersections(rows);
    assert.equal(eligible.length, 2);
    assert.deepEqual(
      eligible.map((f) => f.id).sort((a, b) => a - b),
      [1, 3]
    );

    const summary = mod.summarizeCctvByAtcsIntersections(rows);
    assert.equal(summary.eligibleTotal, 2);
    assert.equal(summary.atcsIntersections, 1);
    assert.equal(summary.semiAtcsIntersections, 1);
    assert.equal(summary.cctvTotal, 1);
    assert.equal(summary.coveredIntersections, 1);
    assert.equal(summary.uncoveredIntersections, 1);
  });
});

