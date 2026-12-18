import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SULSEL_CENTER,
  formatCoordinateValue,
  formatGeolocationErrorMessage,
  isValidIndonesiaCoordinate,
  parseCoordinatePair,
  resolveMapInitialCenter,
} from './coordinates';

test('parseCoordinatePair validates numeric Indonesia coordinates and rejects invalid or out-of-range inputs', () => {
  assert.deepEqual(parseCoordinatePair('-5.147665', '119.432732'), {
    lat: -5.147665,
    lon: 119.432732,
  });
  assert.deepEqual(parseCoordinatePair('-5,147665', '119,432732'), {
    lat: -5.147665,
    lon: 119.432732,
  });
  assert.equal(parseCoordinatePair('', '119.432732'), null);
  assert.equal(parseCoordinatePair('-45.0', '119.432732'), null);
  assert.equal(isValidIndonesiaCoordinate(-5.15, 119.44), true);
  assert.equal(isValidIndonesiaCoordinate(35.6, 139.7), false);
});

test('resolveMapInitialCenter uses existing pin first, then district center, then Sulsel default', () => {
  assert.deepEqual(
    resolveMapInitialCenter({ latText: '-3.01', lonText: '120.2', districtCode: '7371' }),
    { lat: -3.01, lon: 120.2, zoom: 15, hasPin: true }
  );
  const palopo = resolveMapInitialCenter({ latText: '', lonText: '', districtCode: '7373' });
  assert.equal(palopo.zoom, 12);
  assert.equal(palopo.hasPin, false);
  assert.ok(palopo.lat < -2.5 && palopo.lat > -3.5);

  const fallback = resolveMapInitialCenter({ districtCode: null });
  assert.deepEqual(fallback, {
    lat: DEFAULT_SULSEL_CENTER.lat,
    lon: DEFAULT_SULSEL_CENTER.lon,
    zoom: 9,
    hasPin: false,
  });
});

test('formatCoordinateValue and formatGeolocationErrorMessage return expected strings', () => {
  assert.equal(formatCoordinateValue(-5.1476654), '-5.147665');
  assert.match(formatGeolocationErrorMessage(1), /ditolak/i);
  assert.match(formatGeolocationErrorMessage(2), /tidak tersedia/i);
  assert.match(formatGeolocationErrorMessage(3), /habis/i);
});
