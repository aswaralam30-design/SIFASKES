import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  clearFormDraft,
  enqueueOfflineItem,
  listFormDrafts,
  listOfflineQueue,
  loadFormDraft,
  removeOfflineQueueItem,
  saveFormDraft,
  syncOfflineQueue,
  type OfflineDraftRecord,
  type OfflineQueueEntityType,
  type OfflineQueueItem,
} from '../utils/offlineQueue';
import { useToast } from './ui/ToastProvider';

interface OfflineContextValue {
  browserOnline: boolean;
  manualOfflineLock: boolean;
  isEffectivelyOffline: boolean;
  setManualOfflineLock: (locked: boolean) => void;
  queueItems: OfflineQueueItem[];
  drafts: OfflineDraftRecord[];
  syncing: boolean;
  refreshOfflineState: () => Promise<void>;
  enqueueSubmission: (input: {
    entityType: OfflineQueueEntityType;
    endpoint: 'api/facilities' | 'api/inspections' | 'api/damages' | '/api/facilities' | '/api/inspections' | '/api/damages';
    title: string;
    subtitle: string;
    payload: Record<string, unknown>;
  }) => Promise<OfflineQueueItem>;
  removeQueueItem: (id: string) => Promise<void>;
  syncNow: () => Promise<{ synced: number; failed: number; remaining: number }>;
  saveDraft: (formType: string, label: string, data: Record<string, unknown>) => Promise<void>;
  getDraft: (formType: string) => Promise<OfflineDraftRecord | null>;
  clearDraft: (formType: string) => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

interface OfflineProviderProps {
  userId: number | null;
  onSyncCompleted?: () => Promise<void>;
  children: React.ReactNode;
}

export const OfflineProvider: React.FC<OfflineProviderProps> = ({
  userId,
  onSyncCompleted,
  children,
}) => {
  const { showToast } = useToast();
  const browserOnline = useOnlineStatus();
  const [manualOfflineLock, setManualOfflineLock] = useState(false);
  const [queueItems, setQueueItems] = useState<OfflineQueueItem[]>([]);
  const [drafts, setDrafts] = useState<OfflineDraftRecord[]>([]);
  const [syncing, setSyncing] = useState(false);

  const isEffectivelyOffline = !browserOnline || manualOfflineLock;

  const refreshOfflineState = useCallback(async () => {
    if (!userId) {
      setQueueItems([]);
      setDrafts([]);
      return;
    }
    const [q, d] = await Promise.all([listOfflineQueue(userId), listFormDrafts(userId)]);
    setQueueItems(q);
    setDrafts(d);
  }, [userId]);

  useEffect(() => {
    void refreshOfflineState();
  }, [refreshOfflineState]);

  const syncNow = useCallback(async () => {
    if (!userId) return { synced: 0, failed: 0, remaining: 0 };
    if (isEffectivelyOffline) {
      showToast(
        'info',
        'Masih dalam Mode Offline',
        'Aktifkan koneksi internet atau matikan kunci mode lapangan untuk menyinkronkan data.'
      );
      return { synced: 0, failed: 0, remaining: queueItems.length };
    }
    setSyncing(true);
    try {
      const result = await syncOfflineQueue({
        userId,
        sender: (endpoint, payload) =>
          apiRequest(endpoint, {
            method: 'POST',
            body: JSON.stringify(payload),
          }),
      });
      await refreshOfflineState();
      if (result.synced > 0 && onSyncCompleted) {
        await onSyncCompleted();
      }
      if (result.synced > 0 && result.failed === 0) {
        showToast(
          'success',
          'Sinkronisasi Antrean Berhasil',
          `${result.synced} data lapangan berhasil dikirim ke server.`
        );
      } else if (result.synced > 0 || result.failed > 0) {
        showToast(
          result.failed > 0 ? 'error' : 'info',
          'Hasil Sinkronisasi Antrean',
          `${result.synced} berhasil dikirim, ${result.failed} memerlukan peninjauan ulang.`
        );
      }
      return result;
    } finally {
      setSyncing(false);
    }
  }, [userId, isEffectivelyOffline, queueItems.length, refreshOfflineState, onSyncCompleted, showToast]);

  // Auto-sync when connectivity returns and items are pending
  useEffect(() => {
    if (
      userId &&
      !isEffectivelyOffline &&
      !syncing &&
      queueItems.some((item) => item.status === 'pending')
    ) {
      void syncNow();
    }
  }, [userId, isEffectivelyOffline, syncing, queueItems, syncNow]);

  const enqueueSubmission = useCallback(
    async (input: {
      entityType: OfflineQueueEntityType;
      endpoint: 'api/facilities' | 'api/inspections' | 'api/damages' | '/api/facilities' | '/api/inspections' | '/api/damages';
      title: string;
      subtitle: string;
      payload: Record<string, unknown>;
    }) => {
      if (!userId) {
        throw new Error('Sesi pengguna tidak aktif.');
      }
      const item = await enqueueOfflineItem({ ...input, userId });
      await refreshOfflineState();
      return item;
    },
    [userId, refreshOfflineState]
  );

  const removeQueueItem = useCallback(
    async (id: string) => {
      await removeOfflineQueueItem(id);
      await refreshOfflineState();
    },
    [refreshOfflineState]
  );

  const saveDraft = useCallback(
    async (formType: string, label: string, data: Record<string, unknown>) => {
      if (!userId) return;
      await saveFormDraft({ userId, formType, label, data });
      await refreshOfflineState();
    },
    [userId, refreshOfflineState]
  );

  const getDraft = useCallback(
    async (formType: string) => {
      if (!userId) return null;
      return loadFormDraft(userId, formType);
    },
    [userId]
  );

  const clearDraft = useCallback(
    async (formType: string) => {
      if (!userId) return;
      await clearFormDraft(userId, formType);
      await refreshOfflineState();
    },
    [userId, refreshOfflineState]
  );

  return (
    <OfflineContext.Provider
      value={{
        browserOnline,
        manualOfflineLock,
        isEffectivelyOffline,
        setManualOfflineLock,
        queueItems,
        drafts,
        syncing,
        refreshOfflineState,
        enqueueSubmission,
        removeQueueItem,
        syncNow,
        saveDraft,
        getDraft,
        clearDraft,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
};

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error('useOffline must be used inside OfflineProvider');
  }
  return ctx;
}
