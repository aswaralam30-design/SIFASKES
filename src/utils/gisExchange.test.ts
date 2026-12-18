import test from 'node:test';
import assert from 'node:assert/strict';
import type { FacilityRecord, RoadSegment } from '../types';
import {
  buildGeoJsonFeatureCollection,
  buildKmlDocument,
  parseGisFileContent,
} from './gisExchange';

const sampleRoads: RoadSegment[] = [
  {
    id: 1,
    segment_number: '010',
    segment_name: 'BTS. KOTA MAROS - BTS. KOTA MAKASSAR',
    district_id: 8,
    district_name: 'Kabupaten Maros',
    district_name_raw: 'Kabupaten Maros',
    length_km: 4.81,
    start_point: 'Maros',
    end_point: 'Makassar',
    sta_start: 'KM 25',
    sta_end: 'KM 30',
    geometry_json: JSON.stringify({
      type: 'LineString',
      coordinates: [
        [119.5731, -5.0044],
        [119.521, -5.075],
      ],
    }),
    admin_notes: null,
    is_active: 1,
    source_name: 'BBPJN Sulawesi Selatan',
    source_document_number: null,
    data_year: 2025,
    retrieval_date: '2025-01-01',
    verification_status: 'Terverifikasi',
    source_id: 1,
    import_id: null,
    updated_by: 1,
    created_at: '2025-01-01',
    updated_at: '2025-01-01',
  },
];

const sampleFacilities = [
  {
    id: 11,
    inventory_code: 'SIFASKES-APILL-2022-0001',
    name: 'SIMPANG 5 BANDARA (Kota Makassar)',
    category_id: 3,
    category_code: 'APILL',
    category_name: 'Alat Pemberi Isyarat Lalu Lintas (APILL)',
    module_key: 'apill',
    subcategory_id: null,
    subcategory_name: null,
    location_id: 1,
    location_name: 'Simpang 5 Bandara',
    province: 'Sulawesi Selatan',
    district_id: 22,
    district_name: 'Kota Makassar',
    subdistrict: null,
    road_segment_id: 1,
    segment_number: '010',
    segment_name: 'BTS. KOTA MAROS - BTS. KOTA MAKASSAR',
    road_verification_status: 'Terverifikasi',
    sta: null,
    latitude: -5.0789,
    longitude: 119.5289,
    procurement_year: 2022,
    installation_year: 2022,
    unit_count: 1,
    unit_label: 'Simpang',
    brand_model: null,
    technical_specs: null,
    condition_status: 'Baik',
    operational_status: 'Berfungsi Normal',
    last_inspection_date: null,
    surveyor_name: null,
    asset_owner_id: 1,
    asset_owner_name: 'BPTD Kelas II Sulawesi Selatan',
    managing_institution_id: 1,
    managing_institution_name: 'BPTD Kelas II Sulawesi Selatan',
    maintenance_institution_id: 1,
    maintenance_institution_name: 'BPTD Kelas II Sulawesi Selatan',
    bptd_authority_status: 'Kewenangan Penuh BPTD',
    budget_source: 'APBN',
    asset_control_status: 'Aset Milik BPTD',
    inventory_status: 'Terdata',
    verification_status: 'Terverifikasi',
    verified_at: null,
    duplicate_flag_note: null,
    notes: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
  } as FacilityRecord,
];

test('round-trips GeoJSON FeatureCollection export and import cleanly', () => {
  const fc = buildGeoJsonFeatureCollection({
    roadSegments: sampleRoads,
    facilities: sampleFacilities,
  });
  assert.equal(fc.features.length, 2);

  const parsed = parseGisFileContent(JSON.stringify(fc), 'sulsel.geojson');
  assert.equal(parsed.format, 'geojson');
  assert.equal(parsed.corridors.length, 1);
  assert.equal(parsed.points.length, 1);
  assert.equal(parsed.corridors[0].segment_number, '010');
  assert.equal(parsed.points[0].inventory_code, 'SIFASKES-APILL-2022-0001');
  assert.equal(parsed.points[0].latitude, -5.0789);
});

test('round-trips KML XML export and import cleanly', () => {
  const kml = buildKmlDocument({
    roadSegments: sampleRoads,
    facilities: sampleFacilities,
  });
  assert.ok(kml.includes('<kml xmlns="http://www.opengis.net/kml/2.2">'));

  const parsed = parseGisFileContent(kml, 'sulsel.kml');
  assert.equal(parsed.format, 'kml');
  assert.equal(parsed.corridors.length, 1);
  assert.equal(parsed.points.length, 1);
  assert.equal(parsed.corridors[0].segment_number, '010');
  assert.equal(parsed.points[0].inventory_code, 'SIFASKES-APILL-2022-0001');
  assert.equal(parsed.points[0].longitude, 119.5289);
});

test('rejects invalid coordinates outside Indonesia during GIS import', () => {
  const badGeoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { inventory_code: 'SIFASKES-APILL-2022-9999', name: 'Invalid' },
        geometry: { type: 'Point', coordinates: [2.35, 48.85] }, // Paris
      },
    ],
  });
  const parsed = parseGisFileContent(badGeoJson, 'bad.geojson');
  assert.equal(parsed.points.length, 0);
  assert.equal(parsed.warnings.length, 1);
});
