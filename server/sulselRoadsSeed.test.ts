import test from 'node:test';
import assert from 'node:assert/strict';
import { SULSEL_OFFICIAL_ROADS } from './sulselRoadsSeed';

test('SULSEL_OFFICIAL_ROADS contains all 182 official Sulawesi Selatan road segments', () => {
  assert.equal(SULSEL_OFFICIAL_ROADS.length, 182);

  const numbers = new Set<string>();
  for (let i = 0; i < SULSEL_OFFICIAL_ROADS.length; i += 1) {
    const road = SULSEL_OFFICIAL_ROADS[i];
    assert.equal(road.no, i + 1);
    assert.ok(road.segment_number.trim().length > 0);
    assert.ok(road.segment_name.trim().length > 0);
    assert.ok(road.road_function === 'JAP' || road.road_function === 'JKP-1');
    assert.ok(Number.isFinite(road.length_km) && road.length_km > 0);
    assert.equal(numbers.has(road.segment_number), false, `Duplicate segment_number: ${road.segment_number}`);
    numbers.add(road.segment_number);

    // Ensure no road class fields exist on any record ("kelas jalan nya hapusa saja")
    const recordKeys = Object.keys(road).map((k) => k.toLowerCase());
    assert.equal(
      recordKeys.some((k) => k.includes('kelas') || k.includes('class')),
      false,
      'Road class fields must not be present'
    );
  }
});

test('SULSEL_OFFICIAL_ROADS preserves exact boundary segments and section totals', () => {
  assert.equal(SULSEL_OFFICIAL_ROADS[0].segment_number, '001');
  assert.equal(SULSEL_OFFICIAL_ROADS[0].segment_name, 'BTS. PROV. SULBAR - BTS. KOTA PINRANG');
  assert.equal(SULSEL_OFFICIAL_ROADS[0].length_km, 43.43);

  const row81 = SULSEL_OFFICIAL_ROADS.find((r) => r.no === 81);
  assert.ok(row81);
  assert.equal(row81.segment_number, '024');
  assert.equal(row81.segment_name, 'WATAMPONE - PELABUHAN BAJOE');
  assert.equal(row81.length_km, 0.1);

  const last = SULSEL_OFFICIAL_ROADS[SULSEL_OFFICIAL_ROADS.length - 1];
  assert.equal(last.no, 182);
  assert.equal(last.segment_number, '063 1A K');
  assert.equal(last.segment_name, 'JLN. HOS COKROAMINOTO (WATAMPONE)');
  assert.equal(last.length_km, 1.36);

  const sumKm = Number(
    SULSEL_OFFICIAL_ROADS.reduce((acc, r) => acc + r.length_km, 0).toFixed(2)
  );
  // Sum of 2-decimal rounded lengths across 182 PDF rows = 1739.60 km
  assert.equal(sumKm, 1739.6);
});
