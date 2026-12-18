export type OfflineQueueEntityType = 'facility' | 'inspection' | 'damage';

export type OfflineQueueStatus = 'pending' | 'syncing' | 'failed';

export type OfflineQueueEndpoint =
  | 'api/facilities'
  | 'api/inspections'
  | 'api/damages'
  | '/api/facilities'
  | '/api/inspections'
  | '/api/damages';

export interface OfflineQueueItem {
  id: string;
  userId: number;
  entityType: OfflineQueueEntityType;
  endpoint: OfflineQueueEndpoint;
  title: string;
  subtitle: string;
  payload: Record<string, unknown>;
  status: OfflineQueueStatus;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfflineDraftRecord {
  key: string;
  userId: number;
  formType: string;
  label: string;
  data: Record<string, unknown>;
  updatedAt: string;
}

const DB_NAME = 'sifaskes_offline_store';
const DB_VERSION = 1;
const STORE_QUEUE = 'field_queue';
const STORE_DRAFTS = 'form_drafts';
const STORE_CACHE = 'workspace_cache';

const LS_QUEUE_KEY = 'sifaskes_offline_queue_v1';
const LS_DRAFTS_KEY = 'sifaskes_offline_drafts_v1';
const LS_CACHE_KEY_PREFIX = 'sifaskes_workspace_cache_v1_';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB tidak tersedia'));
  });
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function isLikelyOfflineOrNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err) return false;
  const msg = String((err as Error).message || err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('the internet connection appears to be offline')
  );
}

export async function listOfflineQueue(userId?: number): Promise<OfflineQueueItem[]> {
  let items: OfflineQueueItem[] = [];
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      items = await new Promise<OfflineQueueItem[]>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readonly');
        const req = tx.objectStore(STORE_QUEUE).getAll();
        req.onsuccess = () => resolve((req.result as OfflineQueueItem[]) || []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      items = readLocalJson<OfflineQueueItem[]>(LS_QUEUE_KEY, []);
    }
  } else {
    items = readLocalJson<OfflineQueueItem[]>(LS_QUEUE_KEY, []);
  }
  return items
    .filter((i) => (userId === undefined ? true : i.userId === userId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function enqueueOfflineItem(input: {
  userId: number;
  entityType: OfflineQueueEntityType;
  endpoint: OfflineQueueEndpoint;
  title: string;
  subtitle: string;
  payload: Record<string, unknown>;
}): Promise<OfflineQueueItem> {
  const now = new Date().toISOString();
  const normalizedEndpoint = input.endpoint.replace(/^\/+/, '') as OfflineQueueEndpoint;
  const item: OfflineQueueItem = {
    id: `oq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    entityType: input.entityType,
    endpoint: normalizedEndpoint,
    title: input.title,
    subtitle: input.subtitle,
    payload: input.payload,
    status: 'pending',
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };

  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return item;
    } catch {
      // Fallback below
    }
  }

  const all = readLocalJson<OfflineQueueItem[]>(LS_QUEUE_KEY, []);
  all.push(item);
  writeLocalJson(LS_QUEUE_KEY, all);
  return item;
}

export async function updateOfflineQueueItem(item: OfflineQueueItem): Promise<void> {
  const updated: OfflineQueueItem = { ...item, updatedAt: new Date().toISOString() };
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).put(updated);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // Fallback below
    }
  }
  const all = readLocalJson<OfflineQueueItem[]>(LS_QUEUE_KEY, []);
  const next = all.map((entry) => (entry.id === updated.id ? updated : entry));
  writeLocalJson(LS_QUEUE_KEY, next);
}

export async function removeOfflineQueueItem(id: string): Promise<void> {
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // Fallback below
    }
  }
  const all = readLocalJson<OfflineQueueItem[]>(LS_QUEUE_KEY, []);
  writeLocalJson(
    LS_QUEUE_KEY,
    all.filter((entry) => entry.id !== id)
  );
}

export async function syncOfflineQueue(params: {
  userId: number;
  sender: (endpoint: string, payload: Record<string, unknown>) => Promise<unknown>;
}): Promise<{ synced: number; failed: number; remaining: number }> {
  const items = await listOfflineQueue(params.userId);
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    await updateOfflineQueueItem({ ...item, status: 'syncing', errorMessage: null });
    try {
      await params.sender(item.endpoint, item.payload);
      await removeOfflineQueueItem(item.id);
      synced += 1;
    } catch (err) {
      if (isLikelyOfflineOrNetworkError(err)) {
        await updateOfflineQueueItem({
          ...item,
          status: 'pending',
          errorMessage: 'Koneksi terputus saat sinkronisasi. Menunggu sinyal kembali.',
        });
        break;
      }
      await updateOfflineQueueItem({
        ...item,
        status: 'failed',
        errorMessage: (err as Error).message || 'Validasi server gagal.',
      });
      failed += 1;
    }
  }

  const left = await listOfflineQueue(params.userId);
  return { synced, failed, remaining: left.length };
}

export async function saveFormDraft(params: {
  userId: number;
  formType: string;
  label: string;
  data: Record<string, unknown>;
}): Promise<void> {
  const key = `${params.userId}:${params.formType}`;
  const draft: OfflineDraftRecord = {
    key,
    userId: params.userId,
    formType: params.formType,
    label: params.label,
    data: params.data,
    updatedAt: new Date().toISOString(),
  };

  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_DRAFTS, 'readwrite');
        tx.objectStore(STORE_DRAFTS).put(draft);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // Fallback below
    }
  }

  const drafts = readLocalJson<Record<string, OfflineDraftRecord>>(LS_DRAFTS_KEY, {});
  drafts[key] = draft;
  writeLocalJson(LS_DRAFTS_KEY, drafts);
}

export async function loadFormDraft(
  userId: number,
  formType: string
): Promise<OfflineDraftRecord | null> {
  const key = `${userId}:${formType}`;
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      const res = await new Promise<OfflineDraftRecord | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_DRAFTS, 'readonly');
        const req = tx.objectStore(STORE_DRAFTS).get(key);
        req.onsuccess = () => resolve(req.result as OfflineDraftRecord | undefined);
        req.onerror = () => reject(req.error);
      });
      return res || null;
    } catch {
      // Fallback below
    }
  }
  const drafts = readLocalJson<Record<string, OfflineDraftRecord>>(LS_DRAFTS_KEY, {});
  return drafts[key] || null;
}

export async function clearFormDraft(userId: number, formType: string): Promise<void> {
  const key = `${userId}:${formType}`;
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_DRAFTS, 'readwrite');
        tx.objectStore(STORE_DRAFTS).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // Fallback below
    }
  }
  const drafts = readLocalJson<Record<string, OfflineDraftRecord>>(LS_DRAFTS_KEY, {});
  delete drafts[key];
  writeLocalJson(LS_DRAFTS_KEY, drafts);
}

export async function listFormDrafts(userId: number): Promise<OfflineDraftRecord[]> {
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      const all = await new Promise<OfflineDraftRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_DRAFTS, 'readonly');
        const req = tx.objectStore(STORE_DRAFTS).getAll();
        req.onsuccess = () => resolve((req.result as OfflineDraftRecord[]) || []);
        req.onerror = () => reject(req.error);
      });
      return all.filter((d) => d.userId === userId);
    } catch {
      // Fallback below
    }
  }
  const drafts = readLocalJson<Record<string, OfflineDraftRecord>>(LS_DRAFTS_KEY, {});
  return Object.values(drafts).filter((d) => d.userId === userId);
}

export async function saveWorkspaceOfflineSnapshot(
  userId: number,
  snapshot: Record<string, unknown>
): Promise<void> {
  const entry = {
    key: `ws:${userId}`,
    userId,
    savedAt: new Date().toISOString(),
    snapshot,
  };
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_CACHE, 'readwrite');
        tx.objectStore(STORE_CACHE).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // Fallback below
    }
  }
  writeLocalJson(`${LS_CACHE_KEY_PREFIX}${userId}`, entry);
}

export async function loadWorkspaceOfflineSnapshot(
  userId: number
): Promise<{ savedAt: string; snapshot: Record<string, unknown> } | null> {
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      const res = await new Promise<
        { key: string; savedAt: string; snapshot: Record<string, unknown> } | undefined
      >((resolve, reject) => {
        const tx = db.transaction(STORE_CACHE, 'readonly');
        const req = tx.objectStore(STORE_CACHE).get(`ws:${userId}`);
        req.onsuccess = () =>
          resolve(
            req.result as
              | { key: string; savedAt: string; snapshot: Record<string, unknown> }
              | undefined
          );
        req.onerror = () => reject(req.error);
      });
      return res ? { savedAt: res.savedAt, snapshot: res.snapshot } : null;
    } catch {
      // Fallback below
    }
  }
  return readLocalJson<{ savedAt: string; snapshot: Record<string, unknown> } | null>(
    `${LS_CACHE_KEY_PREFIX}${userId}`,
    null
  );
}
