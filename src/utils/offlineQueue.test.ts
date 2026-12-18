import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearFormDraft,
  enqueueOfflineItem,
  isLikelyOfflineOrNetworkError,
  listFormDrafts,
  listOfflineQueue,
  loadFormDraft,
  removeOfflineQueueItem,
  saveFormDraft,
  syncOfflineQueue,
} from './offlineQueue';

// Minimal in-memory localStorage polyfill for node:test
const memStore = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStore.set(k, v);
  },
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  clear: () => memStore.clear(),
  key: (i: number) => Array.from(memStore.keys())[i] ?? null,
  get length() {
    return memStore.size;
  },
};

test('detects offline/network errors accurately', () => {
  assert.equal(isLikelyOfflineOrNetworkError(new Error('Failed to fetch')), true);
  assert.equal(isLikelyOfflineOrNetworkError(new Error('NetworkError when attempting to fetch resource')), true);
  assert.equal(isLikelyOfflineOrNetworkError(new Error('Validasi server gagal')), false);
});

test('saves, loads, lists, and clears form auto-drafts cleanly', async () => {
  memStore.clear();
  await saveFormDraft({
    userId: 7,
    formType: 'facility_create',
    label: 'Tambah Fasilitas APILL',
    data: { name: 'SIMPANG UJI DRAFT', location_name: 'Jl. Pettarani' },
  });

  const loaded = await loadFormDraft(7, 'facility_create');
  assert.ok(loaded);
  assert.equal(loaded.data.name, 'SIMPANG UJI DRAFT');

  const allDrafts = await listFormDrafts(7);
  assert.equal(allDrafts.length, 1);

  await clearFormDraft(7, 'facility_create');
  assert.equal(await loadFormDraft(7, 'facility_create'), null);
});

test('queues offline submissions and syncs them when connectivity returns', async () => {
  memStore.clear();
  const q1 = await enqueueOfflineItem({
    userId: 9,
    entityType: 'inspection',
    endpoint: 'api/inspections',
    title: 'Inspeksi Simpang Daya',
    subtitle: 'Kondisi: Rusak Ringan',
    payload: { facility_id: 1, physical_condition: 'Rusak Ringan', operational_status: 'Berfungsi Sebagian' },
  });
  const q2 = await enqueueOfflineItem({
    userId: 9,
    entityType: 'damage',
    endpoint: 'api/damages',
    title: 'Lampu Merah Mati',
    subtitle: 'Prioritas Tinggi',
    payload: { facility_id: 2, damage_type: 'Lampu Padam', description: 'Aspek merah padam' },
  });

  assert.equal((await listOfflineQueue(9)).length, 2);

  const sentEndpoints: string[] = [];
  const res = await syncOfflineQueue({
    userId: 9,
    sender: async (endpoint) => {
      sentEndpoints.push(endpoint);
      if (endpoint === 'api/damages') {
        throw new Error('Fasilitas tidak ditemukan');
      }
      return { ok: true };
    },
  });

  assert.equal(res.synced, 1);
  assert.equal(res.failed, 1);
  assert.equal(res.remaining, 1);
  assert.deepEqual(sentEndpoints, ['api/inspections', 'api/damages']);

  const remaining = await listOfflineQueue(9);
  assert.equal(remaining[0].id, q2.id);
  assert.equal(remaining[0].status, 'failed');
  assert.match(remaining[0].errorMessage || '', /Fasilitas tidak ditemukan/);

  await removeOfflineQueueItem(q1.id);
  await removeOfflineQueueItem(q2.id);
  assert.equal((await listOfflineQueue(9)).length, 0);
});
