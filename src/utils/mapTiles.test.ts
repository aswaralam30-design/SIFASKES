import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOCAL_TILE_URL,
  getMapSourceLabel,
  getTileUnreachableMessage,
  normalizeLocalTileTemplate,
  resolveInitialMapSource,
} from './mapTiles';

test('normalizeLocalTileTemplate produces relative URLs safe for LAN subdirectory hosting', () => {
  assert.equal(normalizeLocalTileTemplate(undefined), DEFAULT_LOCAL_TILE_URL);
  assert.equal(normalizeLocalTileTemplate(''), DEFAULT_LOCAL_TILE_URL);
  assert.equal(normalizeLocalTileTemplate('-'), DEFAULT_LOCAL_TILE_URL);
  assert.equal(normalizeLocalTileTemplate('/tiles/{z}/{x}/{y}.png'), './tiles/{z}/{x}/{y}.png');
  assert.equal(normalizeLocalTileTemplate('tiles/{z}/{x}/{y}.png'), './tiles/{z}/{x}/{y}.png');
  assert.equal(
    normalizeLocalTileTemplate('http://192.168.1.10/tiles/{z}/{x}/{y}.png'),
    'http://192.168.1.10/tiles/{z}/{x}/{y}.png'
  );
});

test('resolveInitialMapSource respects offline state and configured default', () => {
  assert.equal(resolveInitialMapSource({ isOnline: true, configuredDefault: 'auto' }), 'osm');
  assert.equal(resolveInitialMapSource({ isOnline: false, configuredDefault: 'auto' }), 'local');
  assert.equal(resolveInitialMapSource({ isOnline: false, configuredDefault: 'osm' }), 'local');
  assert.equal(resolveInitialMapSource({ isOnline: true, configuredDefault: 'local' }), 'local');
  assert.equal(resolveInitialMapSource({ isOnline: true, configuredDefault: 'grid' }), 'grid');
});

test('getMapSourceLabel and getTileUnreachableMessage return Indonesian guidance', () => {
  assert.equal(getMapSourceLabel('local'), 'Tile Lokal (LAN)');
  assert.match(getTileUnreachableMessage('osm', DEFAULT_LOCAL_TILE_URL), /OpenStreetMap tidak terjangkau/);
  assert.match(getTileUnreachableMessage('local', './tiles/{z}/{x}/{y}.png'), /tile peta lokal/);
});
