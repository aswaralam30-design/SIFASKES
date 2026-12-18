import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAppPath } from './client';

test('resolveAppPath normalizes root-relative API and asset paths to relative subdirectory URLs', () => {
  assert.equal(resolveAppPath('/api/auth/status'), './api/auth/status');
  assert.equal(resolveAppPath('api/facilities'), './api/facilities');
  assert.equal(resolveAppPath('/storage/photos/abc.jpg'), './storage/photos/abc.jpg');
  assert.equal(resolveAppPath('https://example.com/a'), 'https://example.com/a');
  assert.equal(resolveAppPath('blob:http://localhost:3000/123'), 'blob:http://localhost:3000/123');
});
