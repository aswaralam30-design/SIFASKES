import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  FileEdit,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useOffline } from './OfflineContext';
import { Modal } from './ui/Modal';

interface OfflineQueueModalProps {
  open: boolean;
  onClose: () => void;
}

const ENTITY_LABELS: Record<string, string> = {
  facility: 'Inventarisasi Fasilitas',
  inspection: 'Pemeriksaan Kondisi',
  damage: 'Laporan Kerusakan',
};

export const OfflineQueueModal: React.FC<OfflineQueueModalProps> = ({ open, onClose }) => {
  const {
    browserOnline,
    manualOfflineLock,
    isEffectivelyOffline,
    setManualOfflineLock,
    queueItems,
    drafts,
    syncing,
    removeQueueItem,
    syncNow,
    clearDraft,
  } = useOffline();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mode Pengawasan Offline & Antrean Lapangan"
      subtitle="Simpan draf otomatis di perangkat dan sinkronkan antrean inspeksi/aset saat koneksi aktif"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Status & Manual Offline Mode Control */}
        <div className="glass-subtile p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {isEffectivelyOffline ? (
              <div className="p-2 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300">
                <WifiOff className="w-4 h-4" aria-hidden="true" />
              </div>
            ) : (
              <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                <Wifi className="w-4 h-4" aria-hidden="true" />
              </div>
            )}
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {isEffectivelyOffline
                  ? 'Mode Pengawasan Offline Aktif'
                  : 'Koneksi Server Tersambung (Online)'}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {!browserOnline
                  ? 'Sinyal seluler/internet perangkat terputus. Pengisian form otomatis masuk ke antrean perangkat.'
                  : manualOfflineLock
                    ? 'Mode kerja lapangan offline dikunci manual — pengiriman baru disimpan di perangkat hingga Anda membuka kunci.'
                    : 'Draf formulir tetap disimpan otomatis di perangkat; pengiriman langsung tersinkron ke server.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {browserOnline && (
              <button
                type="button"
                onClick={() => setManualOfflineLock(!manualOfflineLock)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 ${
                  manualOfflineLock
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-900 dark:text-amber-200'
                    : 'glass-btn-secondary'
                }`}
              >
                <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
                {manualOfflineLock ? 'Kembali Online' : 'Aktifkan Mode Lapangan Offline'}
              </button>
            )}
            <button
              type="button"
              disabled={syncing || isEffectivelyOffline || queueItems.length === 0}
              onClick={() => void syncNow()}
              className="glass-btn-primary px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Sinkronkan ({queueItems.length})
            </button>
          </div>
        </div>

        {/* Submission Queue */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-sky-200">
              Antrean Pengiriman Offline ({queueItems.length})
            </h3>
          </div>

          {queueItems.length === 0 ? (
            <div className="glass-subtile p-5 rounded-xl text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" aria-hidden="true" />
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Tidak Ada Antrean Tertunda
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-300">
                Seluruh data pengawasan lapangan sudah tersinkron dengan server.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {queueItems.map((item) => (
                <div
                  key={item.id}
                  className="glass-subtile p-3 rounded-xl flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-blue-700 dark:text-cyan-200 border border-sky-400/25">
                        {ENTITY_LABELS[item.entityType] || item.entityType}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          item.status === 'failed'
                            ? 'bg-rose-500/20 text-rose-700 dark:text-rose-200'
                            : item.status === 'syncing'
                              ? 'bg-sky-500/20 text-sky-700 dark:text-sky-200'
                              : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                        }`}
                      >
                        {item.status === 'failed'
                          ? 'Gagal Validasi'
                          : item.status === 'syncing'
                            ? 'Mengirim...'
                            : 'Menunggu Sinkron'}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                      {item.subtitle} · Disimpan {new Date(item.createdAt).toLocaleString('id-ID')}
                    </p>
                    {item.errorMessage && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-300 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                        {item.errorMessage}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeQueueItem(item.id)}
                    aria-label={`Hapus antrean ${item.title}`}
                    title="Hapus dari antrean"
                    className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Auto-saved Drafts */}
        <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-sky-200">
            Draf Formulir Tersimpan Otomatis ({drafts.length})
          </h3>
          {drafts.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Belum ada draf formulir yang tersimpan. Draf dibuat otomatis saat Anda mengisi formulir aset, pemeriksaan, atau kerusakan.
            </p>
          ) : (
            <div className="space-y-1.5">
              {drafts.map((d) => (
                <div
                  key={d.key}
                  className="glass-subtile px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileEdit className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{d.label}</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-300">
                        Terakhir disimpan {new Date(d.updatedAt).toLocaleString('id-ID')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void clearDraft(d.formType)}
                    aria-label={`Hapus draf ${d.label}`}
                    className="text-[11px] font-medium text-rose-600 dark:text-rose-300 hover:underline cursor-pointer shrink-0"
                  >
                    Hapus Draf
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
