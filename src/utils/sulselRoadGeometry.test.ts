import test from 'node:test';
import assert from 'node:assert/strict';
import { SULSEL_OFFICIAL_ROADS } from '../../server/sulselRoadsSeed';
import {
  generateSulselRoadGeometryJson,
  generateSulselRoadLineString,
} from './sulselRoadGeometry';

test('generates valid GeoJSON LineString geometry for all 182 official Sulsel road segments', () => {
  assert.equal(SULSEL_OFFICIAL_ROADS.length, 182);

  for (let i = 0; i < SULSEL_OFFICIAL_ROADS.length; i++) {
    const road = SULSEL_OFFICIAL_ROADS[i];
    const line = generateSulselRoadLineString(road, i);
    assert.equal(line.type, 'LineString', `Segment ${road.segment_number} should be LineString`);
    assert.ok(line.coordinates.length >= 2, `Segment ${road.segment_number} needs >= 2 coords`);

    for (const [lon, lat] of line.coordinates) {
      assert.ok(
        lat >= -7.5 && lat <= -1.5 && lon >= 118.5 && lon <= 122.5,
        `Coordinate out of Sulawesi Selatan bounds on ${road.segment_number}: [${lon}, ${lat}]`
      );
    }

    const jsonText = generateSulselRoadGeometryJson(road, i);
    const parsed = JSON.parse(jsonText);
    assert.equal(parsed.type, 'LineString');
  }
});

test('places interurban Makassar-Maros and Selayar island corridors at distinct coordinates', () => {
  const marosMakassar = generateSulselRoadLineString(
    { segment_number: '010', segment_name: 'BTS. KOTA MAROS - BTS. KOTA MAKASSAR', length_km: 4.81 },
    23
  );
  const selayar = generateSulselRoadLineString(
    { segment_number: '060', segment_name: 'PATORI - BTS. KOTA BENTENG', length_km: 46.9, district_code: '7301' },
    165
  );

  // Makassar/Maros around -5.00 to -5.15; Selayar around -5.8 to -6.2 and lon ~120.46
  assert.ok(marosMakassar.coordinates[0][1] > -5.2 && marosMakassar.coordinates[0][1] < -4.9);
  assert.ok(selayar.coordinates[1][1] < -5.7 && selayar.coordinates[1][0] > 120.3);
});
