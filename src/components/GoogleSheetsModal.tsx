import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import {
  createSpreadsheetWithData,
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  listUserSpreadsheets,
  overwriteSpreadsheetRange,
  parseSheetValuesToRecords,
  readSpreadsheetValues,
  type DriveSpreadsheetItem,
  type SpreadsheetTabInfo,
} from '../utils/googleSheets';
import {
  getGoogleAccessToken,
  isGoogleSheetsAvailable,
  signInWithGoogleForSheets,
  signOutGoogleForSheets,
  subscribeGoogleUser,
  type GoogleUserProfile,
} from '../utils/googleAuth';
import { useOffline } from './OfflineContext';
import { ConfirmDialog, Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

interface GoogleSheetsModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'export' | 'import_roads' | 'import_facilities';
  title?: string;
  defaultTitle: string;
  defaultTabName?: string;
  exportValues?: string[][];
  onExportComplete?: (info: { spreadsheetUrl: string; title: string; rows: number }) => void;
  onImportRoadRows?: (rawRows: Array<Record<string, unknown>>, sourceLabel: string) => void;
  onImportFacilityRows?: (rawRows: Array<Record<string, unknown>>, sourceLabel: string) => void;
}

const INPUT_CLS = 'glass-input w-full px-3 py-2 text-sm';

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  open,
  onClose,
  mode,
  title,
  defaultTitle,
  defaultTabName = 'Data SIFASKES',
  exportValues = [],
  onExportComplete,
  onImportRoadRows,
  onImportFacilityRows,
}) => {
  const { showToast } = useToast();
  const { isEffectivelyOffline } = useOffline();
  const [activeMode, setActiveMode] = useState<'export' | 'import_roads' | 'import_facilities'>(mode);
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(null);
  const [hasToken, setHasToken] = useState(Boolean(getGoogleAccessToken()));
  const [authenticating, setAuthenticating] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetItem[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);

  const [targetType, setTargetType] = useState<'new' | 'existing'>(
    mode === 'export' ? 'new' : 'existing'
  );
  const [newSheetTitle, setNewSheetTitle] = useState(defaultTitle);
  const [newTabName, setNewTabName] = useState(defaultTabName);
  const [spreadsheetInput, setSpreadsheetInput] = useState('');
  const [selectedSpreadsheetId, setSelectedSpreadsheetId] = useState('');
  const [loadedSpreadsheetTitle, setLoadedSpreadsheetTitle] = useState('');
  const [tabs, setTabs] = useState<SpreadsheetTabInfo[]>([]);
  const [selectedTab, setSelectedTab] = useState('');
  const [loadingTabs, setLoadingTabs] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultLink, setResultLink] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    setActiveMode(mode);
    setTargetType(mode === 'export' ? 'new' : 'existing');
    setNewSheetTitle(defaultTitle);
    setNewTabName(defaultTabName);
    setResultLink(null);
    setError(null);
  }, [open, mode, defaultTitle, defaultTabName]);

  useEffect(() => {
    const unsub = subscribeGoogleUser((u) => {
      setGoogleUser(u);
      setHasToken(Boolean(getGoogleAccessToken()));
    });
    return unsub;
  }, []);

  const loadDriveList = async (token: string) => {
    setLoadingDrive(true);
    try {
      const files = await listUserSpreadsheets(token);
      setDriveFiles(files);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingDrive(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const token = getGoogleAccessToken();
    setHasToken(Boolean(token));
    if (token) {
      void loadDriveList(token);
    }
  }, [open]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setAuthenticating(true);
    try {
      const res = await signInWithGoogleForSheets();
      setGoogleUser(res.user);
      setHasToken(Boolean(res.accessToken));
      if (res.accessToken) {
        await loadDriveList(res.accessToken);
        showToast('success', 'Akun Google Terhubung', `Terhubung sebagai ${res.user.email || res.user.name || 'Akun Google'}.`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAuthenticating(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleForSheets();
    setGoogleUser(null);
    setHasToken(false);
    setDriveFiles([]);
    setTabs([]);
    setSelectedSpreadsheetId('');
    setSelectedTab('');
  };

  const handleInspectSpreadsheet = async (rawIdOrUrl: string) => {
    const token = getGoogleAccessToken();
    if (!token) {
      setError('Silakan masuk dengan akun Google terlebih dahulu.');
      return;
    }
    const id = extractSpreadsheetId(rawIdOrUrl);
    if (!id) {
      setError('ID atau tautan Google Spreadsheet tidak valid.');
      return;
    }
    setError(null);
    setLoadingTabs(true);
    try {
      const meta = await getSpreadsheetMetadata(token, id);
      setSelectedSpreadsheetId(meta.spreadsheetId);
      setLoadedSpreadsheetTitle(meta.title);
      setTabs(meta.sheets);
      setSelectedTab(meta.sheets[0]?.title || '');
    } catch (err) {
      setError((err as Error).message);
      setTabs([]);
      setSelectedTab('');
    } finally {
      setLoadingTabs(false);
    }
  };

  const executeExport = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setError('Sesi Google tidak aktif. Klik Masuk dengan Google.');
      setConfirmOpen(false);
      return;
    }
    setProcessing(true);
    setError(null);
    try {
      if (targetType === 'new') {
        const res = await createSpreadsheetWithData(
          token,
          newSheetTitle.trim() || defaultTitle,
          newTabName.trim() || 'Data SIFASKES',
          exportValues
        );
        setResultLink({ url: res.spreadsheetUrl, title: res.title });
        onExportComplete?.({
          spreadsheetUrl: res.spreadsheetUrl,
          title: res.title,
          rows: Math.max(0, exportValues.length - 1),
        });
        showToast('success', 'Diekspor ke Google Spreadsheet', `"${res.title}" berhasil dibuat.`);
      } else {
        if (!selectedSpreadsheetId || !selectedTab) {
          throw new Error('Pilih spreadsheet tujuan dan nama sheet/tab terlebih dahulu.');
        }
        const res = await overwriteSpreadsheetRange(
          token,
          selectedSpreadsheetId,
          selectedTab,
          exportValues
        );
        setResultLink({
          url: res.spreadsheetUrl,
          title: `${loadedSpreadsheetTitle || selectedSpreadsheetId} (${selectedTab})`,
        });
        onExportComplete?.({
          spreadsheetUrl: res.spreadsheetUrl,
          title: loadedSpreadsheetTitle || selectedSpreadsheetId,
          rows: Math.max(0, exportValues.length - 1),
        });
        showToast(
          'success',
          'Google Spreadsheet Diperbarui',
          `Tab "${selectedTab}" berhasil disinkronkan (${exportValues.length - 1} baris data).`
        );
      }
      setConfirmOpen(false);
    } catch (err) {
      setError((err as Error).message);
      setConfirmOpen(false);
    } finally {
      setProcessing(false);
    }
  };

  const handleImportFromSheet = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setError('Silakan masuk dengan akun Google terlebih dahulu.');
      return;
    }
    if (!selectedSpreadsheetId || !selectedTab) {
      setError('Pilih Google Spreadsheet dan tab/sheet sumber terlebih dahulu.');
      return;
    }
    setProcessing(true);
    setError(null);
    try {
      const values = await readSpreadsheetValues(token, selectedSpreadsheetId, selectedTab);
      const parsed = parseSheetValuesToRecords(values);
      if (parsed.length === 0) {
        throw new Error('Tab yang dipilih kosong atau tidak memiliki baris data di bawah header.');
      }
      const sourceLabel = `${loadedSpreadsheetTitle || 'Google Sheets'} [${selectedTab}]`;
      if (activeMode === 'import_facilities') {
        onImportFacilityRows?.(parsed, sourceLabel);
      } else {
        onImportRoadRows?.(parsed, sourceLabel);
      }
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setProcessing(false);
    }
  };

  const sheetsAvailable = isGoogleSheetsAvailable(isEffectivelyOffline);
  const dataRowCount = Math.max(0, exportValues.length - 1);
  const isImportMode = activeMode === 'import_roads' || activeMode === 'import_facilities';
  const canSwitchFacilityModes = Boolean(onImportFacilityRows) && mode !== 'import_roads';

  if (!sheetsAvailable) {
    return null;
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={
          activeMode === 'import_facilities'
            ? 'Impor Inventarisasi Fasilitas dari Google Spreadsheet'
            : activeMode === 'import_roads'
            ? title || 'Impor Ruas Jalan Nasional dari Google Spreadsheet'
            : title || 'Integrasi & Sinkronisasi Google Spreadsheet'
        }
        subtitle={
          activeMode === 'import_facilities'
            ? 'Ambil data inventarisasi fasilitas langsung dari Google Drive / Spreadsheet untuk divalidasi sebelum disimpan ke database.'
            : activeMode === 'import_roads'
            ? 'Ambil daftar ruas jalan langsung dari Google Drive / Spreadsheet Anda untuk divalidasi sebelum disimpan ke database.'
            : 'Ekspor atau sinkronkan data SIFASKES ke Google Spreadsheet milik Anda secara aman.'
        }
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          {canSwitchFacilityModes && (
            <div className="inline-flex p-1 rounded-xl bg-slate-100/85 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/15 gap-1">
              <button
                type="button"
                onClick={() => {
                  setActiveMode('export');
                  setError(null);
                  setResultLink(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  activeMode === 'export'
                    ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Ekspor ke Google Sheets
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveMode('import_facilities');
                  setTargetType('existing');
                  setError(null);
                  setResultLink(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  activeMode === 'import_facilities'
                    ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Impor dari Google Sheets
              </button>
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-xs text-red-800 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {/* Google Account Auth Status Card */}
          <div className="glass-subtile p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            {googleUser && hasToken ? (
              <>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Terhubung ke Google Sheets & Drive
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5 truncate">
                    {googleUser.name || 'Akun Google'}
                    {googleUser.email ? ` (${googleUser.email})` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const tok = getGoogleAccessToken();
                      if (tok) void loadDriveList(tok);
                    }}
                    disabled={loadingDrive}
                    className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingDrive ? 'animate-spin' : ''}`} />
                    Muat Ulang
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="px-3 py-1.5 text-xs font-semibold border border-red-200 dark:border-rose-400/30 bg-red-50/90 dark:bg-rose-500/15 text-red-700 dark:text-rose-200 rounded-xl hover:bg-red-100 dark:hover:bg-rose-500/25 flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Putuskan
                  </button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Autentikasi Akun Google Diperlukan
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    {googleUser
                      ? 'Sesi token di memori perlu diperbarui. Masuk ulang untuk mengakses Google Sheets.'
                      : 'Masuk dengan akun Google untuk membaca daftar file Drive dan menulis ke Google Spreadsheet.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={authenticating}
                  className="inline-flex items-center justify-center gap-2.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-500 bg-white dark:bg-[#131314] text-[#1f1f1f] dark:text-[#e3e3e3] hover:bg-slate-50 dark:hover:bg-[#1f1f22] shadow-xs text-xs font-semibold shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {authenticating ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-cyan-300" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  )}
                  <span>{authenticating ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
                </button>
              </>
            )}
          </div>

          {hasToken && (
            <>
              {activeMode === 'export' && (
                <div className="inline-flex p-1 rounded-xl bg-slate-100/80 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/15 gap-1">
                  <button
                    type="button"
                    onClick={() => setTargetType('new')}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      targetType === 'new'
                        ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Buat Spreadsheet Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetType('existing')}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      targetType === 'existing'
                        ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Perbarui Spreadsheet yang Ada
                  </button>
                </div>
              )}

              {activeMode === 'export' && targetType === 'new' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="gs-new-title"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Judul Google Spreadsheet Baru *
                    </label>
                    <input
                      id="gs-new-title"
                      type="text"
                      value={newSheetTitle}
                      onChange={(e) => setNewSheetTitle(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="gs-new-tab"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Nama Tab / Sheet
                    </label>
                    <input
                      id="gs-new-tab"
                      type="text"
                      value={newTabName}
                      onChange={(e) => setNewTabName(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="gs-drive-select"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Pilih dari Google Drive Anda ({driveFiles.length})
                    </label>
                    <select
                      id="gs-drive-select"
                      value={selectedSpreadsheetId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSpreadsheetInput(val);
                        if (val) void handleInspectSpreadsheet(val);
                      }}
                      className={INPUT_CLS}
                    >
                      <option value="">-- Pilih Google Spreadsheet --</option>
                      {driveFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="gs-url-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Atau Tempel URL / ID Spreadsheet
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="gs-url-input"
                        type="text"
                        value={spreadsheetInput}
                        onChange={(e) => setSpreadsheetInput(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className={INPUT_CLS}
                      />
                      <button
                        type="button"
                        disabled={loadingTabs}
                        onClick={() => handleInspectSpreadsheet(spreadsheetInput)}
                        className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        {loadingTabs ? 'Memuat...' : 'Muat Tab'}
                      </button>
                    </div>
                  </div>

                  {tabs.length > 0 && (
                    <div>
                      <label
                        htmlFor="gs-tab-select"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Pilih Tab / Sheet pada &ldquo;{loadedSpreadsheetTitle}&rdquo;
                      </label>
                      <select
                        id="gs-tab-select"
                        value={selectedTab}
                        onChange={(e) => setSelectedTab(e.target.value)}
                        className={INPUT_CLS}
                      >
                        {tabs.map((t) => (
                          <option key={t.sheetId} value={t.title}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {activeMode === 'export' && (
                <div className="glass-subtile p-3 text-xs text-slate-700 dark:text-slate-200 flex items-center justify-between">
                  <span>Data siap disinkronkan ke Google Spreadsheet</span>
                  <span className="font-mono font-bold text-[#0A2458] dark:text-cyan-300">
                    {dataRowCount} baris data
                  </span>
                </div>
              )}

              {resultLink && (
                <div className="p-3.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-emerald-900 dark:text-emerald-200">
                    <p className="font-bold">Sinkronisasi Berhasil</p>
                    <p className="mt-0.5">{resultLink.title}</p>
                  </div>
                  <a
                    href={resultLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/90 hover:bg-emerald-600 text-white font-semibold shadow-xs transition-colors"
                  >
                    <span>Buka Google Spreadsheet</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </div>
              )}
            </>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Tutup
            </button>
            {hasToken && activeMode === 'export' && (
              <button
                type="button"
                disabled={processing || dataRowCount === 0}
                onClick={() => setConfirmOpen(true)}
                className="glass-btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                {targetType === 'new' ? 'Ekspor ke Spreadsheet Baru' : 'Sinkronkan ke Tab Terpilih'}
              </button>
            )}
            {hasToken && isImportMode && (
              <button
                type="button"
                disabled={processing || !selectedSpreadsheetId || !selectedTab}
                onClick={handleImportFromSheet}
                className="glass-btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {processing && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {processing ? 'Membaca Sheet...' : 'Ambil & Validasi Data Sheet'}
              </button>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={executeExport}
        title={
          targetType === 'new'
            ? 'Konfirmasi Buat Google Spreadsheet'
            : 'Konfirmasi Pembaruan Tab Google Spreadsheet'
        }
        message={
          targetType === 'new'
            ? `Buat Google Spreadsheet baru "${newSheetTitle}" dengan ${dataRowCount} baris data dari SIFASKES?`
            : `Isi pada tab "${selectedTab}" di spreadsheet "${loadedSpreadsheetTitle}" akan ditimpa dengan ${dataRowCount} baris data SIFASKES. Lanjutkan?`
        }
        confirmLabel={targetType === 'new' ? 'Buat & Tulis Data' : 'Timpa & Sinkronkan'}
        loading={processing}
      />
    </>
  );
};
