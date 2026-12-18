import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload,
  Download,
  Plus,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Pencil,
  Search,
  Loader2,
  Clock,
  Route,
  MapPin,
  Sheet,
  Printer,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type { District, Institution, RoadSegment, UserAccount } from '../types';
import { hasPermission } from '../utils/rbac';
import { parseCsvText, validateErbisRows, type ErbisParseSummary } from '../utils/erbisParser';
import { buildRoadSegmentsSheetValues } from '../utils/googleSheets';
import type { PrintableDocumentSpec } from '../utils/printDocument';
import { Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';
import { isGoogleSheetsAvailable } from '../utils/googleAuth';
import { GoogleSheetsModal } from './GoogleSheetsModal';
import { useOffline } from './OfflineContext';
import { PrintPreviewModal } from './PrintPreviewModal';

interface MasterDataViewProps {
  viewMode: 'road_segments' | 'master_reference';
  user: UserAccount;
  districts: District[];
  institutions: Institution[];
  roadSegments: RoadSegment[];
  imports: Array<Record<string, unknown>>;
  history: Array<Record<string, unknown>>;
  onRefresh: () => Promise<void>;
}

const INPUT_CLS = 'glass-input w-full px-3 py-2 text-sm';

export const MasterDataView: React.FC<MasterDataViewProps> = ({
  viewMode,
  user,
  districts,
  institutions,
  roadSegments,
  imports,
  history,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { isEffectivelyOffline } = useOffline();
  const googleSheetsVisible = isGoogleSheetsAvailable(isEffectivelyOffline);
  const [refTab, setRefTab] = useState<'districts' | 'ownership'>('districts');

  // Road segment filters
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [verFilter, setVerFilter] = useState('all');

  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingSegment, setEditingSegment] = useState<RoadSegment | null>(null);
  const [sheetsMode, setSheetsMode] = useState<'export' | 'import_roads' | null>(null);
  const [printSpec, setPrintSpec] = useState<PrintableDocumentSpec | null>(null);

  // Import state
  const [importFileName, setImportFileName] = useState('');
  const [docNumber, setDocNumber] = useState('');
  const [dataYear, setDataYear] = useState(String(new Date().getFullYear()));
  const [retrievalDate, setRetrievalDate] = useState(new Date().toISOString().slice(0, 10));
  const [updateDuplicates, setUpdateDuplicates] = useState(false);
  const [parseSummary, setParseSummary] = useState<ErbisParseSummary | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  // Manual road form state
  const [mSegNumber, setMSegNumber] = useState('');
  const [mSegName, setMSegName] = useState('');
  const [mDistrictId, setMDistrictId] = useState('');
  const [mLengthKm, setMLengthKm] = useState('');
  const [mStartPoint, setMStartPoint] = useState('');
  const [mEndPoint, setMEndPoint] = useState('');
  const [mStaStart, setMStaStart] = useState('');
  const [mStaEnd, setMStaEnd] = useState('');
  const [mGeometry, setMGeometry] = useState('');
  const [mDocNo, setMDocNo] = useState('');
  const [mRetrievalDate, setMRetrievalDate] = useState(new Date().toISOString().slice(0, 10));
  const [mNotes, setMNotes] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);

  // Edit road segment state
  const [eSegName, setESegName] = useState('');
  const [eDistrictId, setEDistrictId] = useState('');
  const [eLengthKm, setELengthKm] = useState('');
  const [eStartPoint, setEStartPoint] = useState('');
  const [eEndPoint, setEEndPoint] = useState('');
  const [eStaStart, setEStaStart] = useState('');
  const [eStaEnd, setEStaEnd] = useState('');
  const [eGeometry, setEGeometry] = useState('');
  const [eNotes, setENotes] = useState('');
  const [eIsActive, setEIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);

  const canEditMaster = hasPermission(user.role, 'manage_master_data');
  const canManualInput = canEditMaster;
  const canVerify = hasPermission(user.role, 'verify_data');

  const existingNumbers = useMemo(
    () => new Set(roadSegments.map((r) => r.segment_number)),
    [roadSegments]
  );

  const filteredSegments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roadSegments.filter((r) => {
      if (districtFilter !== 'all' && String(r.district_id || '') !== districtFilter) return false;
      if (verFilter !== 'all' && r.verification_status !== verFilter) return false;
      if (!q) return true;
      return (
        r.segment_number.toLowerCase().includes(q) ||
        r.segment_name.toLowerCase().includes(q) ||
        (r.district_name || r.district_name_raw || '').toLowerCase().includes(q)
      );
    });
  }, [roadSegments, search, districtFilter, verFilter]);

  const totalLengthKm = useMemo(
    () => filteredSegments.reduce((acc, r) => acc + (typeof r.length_km === 'number' ? r.length_km : 0), 0),
    [filteredSegments]
  );

  const verifiedCount = useMemo(
    () => roadSegments.filter((r) => r.verification_status === 'Terverifikasi').length,
    [roadSegments]
  );

  const pendingVerificationCount = useMemo(
    () => roadSegments.length - verifiedCount,
    [roadSegments.length, verifiedCount]
  );

  const lastUpdatedLabel = useMemo(() => {
    if (roadSegments.length === 0) return 'Belum ada data ruas jalan yang diimpor';
    const sorted = [...roadSegments].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return sorted[0].updated_at;
  }, [roadSegments]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportFileName(file.name);

    try {
      const ext = file.name.toLowerCase();
      let rawRows: Array<Record<string, unknown>> = [];
      if (ext.endsWith('.csv')) {
        const text = await file.text();
        rawRows = parseCsvText(text);
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (sheetName) {
          rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
            defval: '',
          });
        }
      }

      if (rawRows.length === 0) {
        setImportError('File tidak memiliki baris data atau format kolom tidak terbaca.');
        setParseSummary(null);
        return;
      }

      const summary = validateErbisRows(rawRows, existingNumbers);
      setParseSummary(summary);
    } catch (err) {
      setImportError(`Gagal membaca berkas: ${(err as Error).message}`);
    }
  };

  const handleImportedFromGoogleSheets = (
    rawRows: Array<Record<string, unknown>>,
    sourceLabel: string
  ) => {
    setSheetsMode(null);
    const summary = validateErbisRows(rawRows, existingNumbers);
    setImportFileName(`Google Sheets: ${sourceLabel}`);
    setImportError(null);
    setParseSummary(summary);
    setShowImportModal(true);
    showToast(
      'info',
      'Data Spreadsheet Diterima',
      `${rawRows.length} baris dari Google Sheets siap ditinjau dan disimpan.`
    );
  };

  const handleConfirmImport = async () => {
    if (!parseSummary) return;
    const rowsToSave = parseSummary.rows.filter(
      (r) =>
        r.status === 'valid' ||
        (updateDuplicates && r.status === 'duplicate_existing')
    );
    if (rowsToSave.length === 0) {
      setImportError('Tidak ada baris valid yang dapat disimpan.');
      return;
    }

    setImporting(true);
    setImportError(null);
    try {
      const res = await apiRequest<{ inserted: number; updated: number }>(
        'api/road-segments/import',
        {
          method: 'POST',
          body: JSON.stringify({
            file_name: importFileName,
            document_number: docNumber.trim() || null,
            data_year: Number(dataYear) || new Date().getFullYear(),
            retrieval_date: retrievalDate,
            update_duplicates: updateDuplicates,
            rows: rowsToSave,
          }),
        }
      );
      setParseSummary(null);
      setShowImportModal(false);
      await onRefresh();
      showToast(
        'success',
        'Impor Ruas Jalan Nasional Berhasil',
        `${res.inserted} ruas ditambahkan, ${res.updated} diperbarui dari ${importFileName}.`
      );
    } catch (err) {
      setImportError((err as Error).message);
      showToast('error', 'Gagal mengimpor data ruas jalan', (err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadTemplate = () => {
    const headers = [
      'nomor_ruas',
      'nama_ruas',
      'kabupaten_kota',
      'panjang_km',
      'titik_awal',
      'titik_akhir',
      'sta_awal',
      'sta_akhir',
      'geometri_geojson',
      'keterangan_administratif',
      'status_aktif',
    ];
    const csvContent = `${headers.join(';')}\n`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_impor_ruas_jalan_sulsel.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('info', 'Template CSV ruas jalan nasional diunduh');
  };

  const handleExportMasterXlsx = () => {
    const exportRows = filteredSegments.map((rs) => ({
      'Nomor Ruas': rs.segment_number,
      'Nama Ruas Jalan': rs.segment_name,
      'Kabupaten/Kota': rs.district_name || rs.district_name_raw || '',
      'Panjang (km)': rs.length_km ?? '',
      'Titik Awal': rs.start_point || '',
      'Titik Akhir': rs.end_point || '',
      'STA Awal': rs.sta_start || '',
      'STA Akhir': rs.sta_end || '',
      'Status Aktif': rs.is_active ? 'Aktif' : 'Nonaktif',
      'Sumber Data': rs.source_name,
      'Nomor Dokumen Sumber': rs.source_document_number || '',
      'Tahun Data': rs.data_year ?? '',
      'Tanggal Pengambilan': rs.retrieval_date || '',
      'Status Verifikasi': rs.verification_status,
      'Terakhir Diperbarui': rs.updated_at,
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ruas Jalan Nasional');
    XLSX.writeFile(wb, `master_ruas_jalan_nasional_sulsel_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('success', 'Daftar Ruas Jalan Diekspor', 'File Excel (.xlsx) berhasil diunduh.');
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setSavingManual(true);
    try {
      await apiRequest('api/road-segments', {
        method: 'POST',
        body: JSON.stringify({
          segment_number: mSegNumber.trim(),
          segment_name: mSegName.trim(),
          district_id: mDistrictId ? Number(mDistrictId) : null,
          length_km: mLengthKm ? Number(mLengthKm) : null,
          start_point: mStartPoint.trim() || null,
          end_point: mEndPoint.trim() || null,
          sta_start: mStaStart.trim() || null,
          sta_end: mStaEnd.trim() || null,
          geometry_json: mGeometry.trim() || null,
          source_document_number: mDocNo.trim() || null,
          retrieval_date: mRetrievalDate,
          admin_notes: mNotes.trim() || null,
        }),
      });
      const savedNum = mSegNumber.trim();
      setShowManualModal(false);
      setMSegNumber('');
      setMSegName('');
      setMLengthKm('');
      setMStartPoint('');
      setMEndPoint('');
      setMStaStart('');
      setMStaEnd('');
      setMGeometry('');
      setMDocNo('');
      setMNotes('');
      await onRefresh();
      showToast('success', 'Ruas Jalan Tersimpan', `Ruas jalan resmi ${savedNum} berhasil dicatat.`);
    } catch (err) {
      setManualError((err as Error).message);
    } finally {
      setSavingManual(false);
    }
  };

  const openEditModal = (seg: RoadSegment) => {
    setEditingSegment(seg);
    setESegName(seg.segment_name);
    setEDistrictId(seg.district_id ? String(seg.district_id) : '');
    setELengthKm(seg.length_km !== null ? String(seg.length_km) : '');
    setEStartPoint(seg.start_point || '');
    setEEndPoint(seg.end_point || '');
    setEStaStart(seg.sta_start || '');
    setEStaEnd(seg.sta_end || '');
    setEGeometry(seg.geometry_json || '');
    setENotes(seg.admin_notes || '');
    setEIsActive(Boolean(seg.is_active));
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSegment) return;
    setEditError(null);
    setSavingEdit(true);
    try {
      await apiRequest(`api/road-segments/${editingSegment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          segment_name: eSegName.trim(),
          district_id: eDistrictId ? Number(eDistrictId) : null,
          length_km: eLengthKm.trim() ? Number(eLengthKm) : null,
          start_point: eStartPoint.trim() || null,
          end_point: eEndPoint.trim() || null,
          sta_start: eStaStart.trim() || null,
          sta_end: eStaEnd.trim() || null,
          geometry_json: eGeometry.trim() || null,
          admin_notes: eNotes.trim() || null,
          is_active: eIsActive,
        }),
      });
      const num = editingSegment.segment_number;
      setEditingSegment(null);
      await onRefresh();
      showToast('success', 'Ruas Jalan Diperbarui', `Perubahan ruas ${num} berhasil disimpan.`);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleVerifySegment = async (seg: RoadSegment) => {
    setVerifyingId(seg.id);
    try {
      await apiRequest(`api/road-segments/${seg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ verification_status: 'Terverifikasi' }),
      });
      await onRefresh();
      showToast('success', 'Ruas Terverifikasi', `Ruas ${seg.segment_number} telah diverifikasi.`);
    } catch (err) {
      showToast('error', 'Gagal memverifikasi ruas', (err as Error).message);
    } finally {
      setVerifyingId(null);
    }
  };

  const cardCls = 'glass-panel';

  if (viewMode === 'master_reference') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Wilayah Administratif & Kewenangan Aset
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Referensi resmi 24 Kabupaten/Kota di Provinsi Sulawesi Selatan serta daftar instansi kepemilikan dan kewenangan pemeliharaan fasilitas.
            </p>
          </div>
        </div>

        {/* Segmented Tab Navigation */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/75 dark:bg-white/[0.06] border border-slate-200 dark:border-white/15 rounded-xl backdrop-blur-md">
          {[
            { key: 'districts', label: '24 Kabupaten/Kota Sulsel' },
            { key: 'ownership', label: 'Kepemilikan & Kewenangan' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setRefTab(t.key as typeof refTab)}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                refTab === t.key
                  ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-white/[0.08]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {refTab === 'districts' && (
          <div className={`${cardCls} p-6 space-y-4`}>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Referensi Resmi 24 Kabupaten/Kota Provinsi Sulawesi Selatan
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Daftar wilayah administratif valid sebagai acuan penempatan ruas jalan nasional dan lokasi fasilitas keselamatan jalan.
              </p>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/15">
              <table className="w-full text-sm">
                <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                  <tr>
                    <th className="py-3 px-4">Kode Kemendagri</th>
                    <th className="py-3 px-4">Nama Kabupaten / Kota</th>
                    <th className="py-3 px-4">Jenis</th>
                    <th className="py-3 px-4">Ibu Kota</th>
                    <th className="py-3 px-4 text-right">Ruas Jalan Tercatat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                  {districts.map((d) => {
                    const segCount = roadSegments.filter((r) => r.district_id === d.id).length;
                    return (
                      <tr
                        key={d.id}
                        className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{d.code}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">{d.name}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 text-xs">{d.type}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 text-xs">{d.capital || '-'}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-cyan-200">
                          {segCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {refTab === 'ownership' && (
          <div className={`${cardCls} p-6 space-y-4`}>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Master Instansi Kepemilikan dan Kewenangan Pemeliharaan
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Tidak semua fasilitas di ruas jalan nasional merupakan aset BPTD. Setiap fasilitas memisahkan pemilik aset, instansi pengelola, penanggung jawab pemeliharaan, dan status kewenangan BPTD.
              </p>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/15">
              <table className="w-full text-sm">
                <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                  <tr>
                    <th className="py-3 px-4">Kode</th>
                    <th className="py-3 px-4">Nama Instansi</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                  {institutions.map((inst) => (
                    <tr
                      key={inst.id}
                      className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 dark:text-cyan-300">
                        {inst.code}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{inst.name}</td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 text-xs">{inst.category}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">{inst.notes || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Jaringan Ruas Jalan Nasional Sulawesi Selatan
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Pengelolaan daftar ruas jalan nasional BBPJN Sulawesi Selatan, panjang jaringan, dan sinkronisasi data koridor (terpisah dari inventarisasi fasilitas).
          </p>
        </div>
      </div>

      {/* KPI Strip for National Road Segments */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-300">Total Ruas Nasional</p>
            <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-sky-400/15 text-blue-700 dark:text-cyan-300 border border-transparent dark:border-sky-300/20 flex items-center justify-center">
              <Route className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-2 tabular-nums">
            {roadSegments.length}
          </p>
        </div>
        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-300">Panjang Jaringan (Filter)</p>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-cyan-400/15 text-sky-700 dark:text-cyan-300 border border-transparent dark:border-cyan-300/20 flex items-center justify-center">
              <MapPin className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-2 tabular-nums">
            {totalLengthKm.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km
          </p>
        </div>
        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-300">Terverifikasi</p>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300 border border-transparent dark:border-emerald-300/20 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-2 tabular-nums">
            {verifiedCount}
          </p>
        </div>
        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-300">Menunggu Verifikasi</p>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-400/15 text-amber-700 dark:text-amber-300 border border-transparent dark:border-amber-300/20 flex items-center justify-center">
              <Clock className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="text-2xl font-bold font-mono text-amber-700 dark:text-amber-300 mt-2 tabular-nums">
            {pendingVerificationCount}
          </p>
        </div>
      </div>

      {/* Action Toolbar */}
      <div className={`${cardCls} p-5 flex flex-col gap-4`}>
        <div className="space-y-1 min-w-0">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Sumber Resmi: Daftar Ruas Jalan Nasional BBPJN Sulawesi Selatan
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-cyan-300 shrink-0" aria-hidden="true" />
            <span>Pembaruan terakhir:</span>
            <span className="font-mono text-slate-800 dark:text-white">{lastUpdatedLabel}</span>
            <span aria-hidden="true">·</span>
            <span>Data ruas mengacu pada dokumen resmi ruas jalan nasional tanpa perkiraan.</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500 dark:text-cyan-300" aria-hidden="true" />
            Unduh Template CSV
          </button>
          {roadSegments.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  const filterParts: string[] = [];
                  if (districtFilter !== 'all') {
                    const d = districts.find((item) => String(item.id) === districtFilter);
                    if (d) filterParts.push(`Wilayah: ${d.name}`);
                  }
                  if (verFilter !== 'all') filterParts.push(`Verifikasi: ${verFilter}`);
                  if (search.trim()) filterParts.push(`Cari: "${search.trim()}"`);
                  setPrintSpec({
                    title: 'Daftar Ruas Jalan Nasional Provinsi Sulawesi Selatan',
                    subtitle: 'Referensi Master Jaringan Jalan Nasional (BBPJN Sulawesi Selatan)',
                    filterSummary: filterParts.join(' · ') || 'Seluruh ruas jalan nasional terdaftar',
                    orientation: 'landscape',
                    printedBy: user.full_name,
                    summaryBadge: `${filteredSegments.length} Ruas Jalan`,
                    fileNamePrefix: 'sifaskes_ruas_jalan',
                    columns: [
                      'No. Ruas',
                      'Nama Ruas Jalan',
                      'Kabupaten / Kota',
                      'Panjang (km)',
                      'Titik Awal — Akhir',
                      'Status Verifikasi',
                    ],
                    rows: filteredSegments.map((rs) => [
                      rs.segment_number,
                      rs.segment_name,
                      rs.district_name || rs.district_name_raw || '-',
                      rs.length_km !== null && rs.length_km !== undefined ? String(rs.length_km) : '-',
                      [rs.start_point, rs.end_point].filter(Boolean).join(' → ') || '-',
                      rs.verification_status,
                    ]),
                  });
                }}
                className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-cyan-300" aria-hidden="true" />
                Cetak
              </button>
              <button
                type="button"
                onClick={handleExportMasterXlsx}
                className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500 dark:text-cyan-300" aria-hidden="true" />
                Ekspor Excel
              </button>
              {googleSheetsVisible && (
                <button
                  type="button"
                  onClick={() => setSheetsMode('export')}
                  className="px-3.5 py-2 text-xs font-semibold border border-emerald-300 dark:border-emerald-400/35 bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-500/25 active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Sheet className="w-3.5 h-3.5" aria-hidden="true" />
                  Ekspor Google Sheets
                </button>
              )}
            </>
          )}
          {canEditMaster && googleSheetsVisible && (
            <button
              type="button"
              onClick={() => setSheetsMode('import_roads')}
              className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold border-emerald-300/80 dark:border-emerald-400/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Sheet className="w-3.5 h-3.5" aria-hidden="true" />
              Impor Google Sheets
            </button>
          )}
          {canManualInput && (
            <button
              type="button"
              onClick={() => {
                setManualError(null);
                setShowManualModal(true);
              }}
              className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 dark:text-cyan-300" aria-hidden="true" />
              Input Ruas Resmi
            </button>
          )}
          {canEditMaster && (
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setShowImportModal(true);
              }}
              className="glass-btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Impor Excel / CSV
            </button>
          )}
        </div>
      </div>

      {/* Road Segments Table */}
      <div className={`${cardCls} p-6 space-y-4`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Daftar Ruas Jalan Nasional ({filteredSegments.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5 tabular-nums">
              Seluruh ruas jalan tervalidasi untuk referensi jaringan jalan nasional Sulawesi Selatan
              {filteredSegments.length > 0 && (
                <>
                  {' '}
                  · Total panjang:{' '}
                  <span className="font-semibold text-slate-700 dark:text-cyan-200">
                    {totalLengthKm.toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    km
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter kabupaten/kota ruas jalan"
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="glass-input px-3 py-2 text-xs"
            >
              <option value="all">Semua Kab/Kota</option>
              {districts.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter status verifikasi ruas jalan"
              value={verFilter}
              onChange={(e) => setVerFilter(e.target.value)}
              className="glass-input px-3 py-2 text-xs"
            >
              <option value="all">Semua Verifikasi</option>
              <option value="Terverifikasi">Terverifikasi</option>
              <option value="Menunggu Verifikasi">Menunggu Verifikasi</option>
            </select>

            <div className="relative w-full sm:w-72">
              <Search
                className="w-4 h-4 text-slate-400 dark:text-cyan-300/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari nomor ruas, nama ruas, atau kabupaten/kota"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nomor ruas / nama ruas / wilayah..."
                className="glass-input w-full pl-9 pr-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {filteredSegments.length === 0 ? (
          <div className="glass-subtile py-12 px-4 text-center border-dashed">
            <AlertTriangle className="w-7 h-7 text-amber-600 dark:text-amber-300 mx-auto mb-2.5" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-800 dark:text-white">
              Tidak ditemukan data ruas jalan nasional yang sesuai filter
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 max-w-md mx-auto leading-relaxed">
              {googleSheetsVisible
                ? 'Ubah kata kunci/filter atau impor file resmi (Excel, CSV, atau Google Sheets) dari BBPJN Sulawesi Selatan.'
                : 'Ubah kata kunci/filter atau impor file resmi (Excel atau CSV) dari BBPJN Sulawesi Selatan.'}
            </p>
          </div>
        ) : (
          <div className="overflow-auto max-h-[680px] rounded-2xl border border-slate-200/80 dark:border-white/15">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-slate-100/95 dark:bg-[#0c213e]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">No. Ruas</th>
                  <th className="py-3 px-4">Nama Ruas Jalan</th>
                  <th className="py-3 px-4">Kabupaten / Kota</th>
                  <th className="py-3 px-4 text-right">Panjang (km)</th>
                  <th className="py-3 px-4">STA</th>
                  <th className="py-3 px-4">Sumber & Keterangan</th>
                  <th className="py-3 px-4">Verifikasi</th>
                  {canEditMaster && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {filteredSegments.map((rs) => (
                  <tr
                    key={rs.id}
                    className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-cyan-200 whitespace-nowrap">
                      {rs.segment_number}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{rs.segment_name}</p>
                      {(rs.start_point || rs.end_point) && (
                        <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                          {rs.start_point || '-'} — {rs.end_point || '-'}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 text-xs">
                      {rs.district_name || rs.district_name_raw || (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                      {rs.length_km !== null ? rs.length_km.toFixed(2) : '-'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {rs.sta_start || rs.sta_end
                        ? `${rs.sta_start || '?'} s.d. ${rs.sta_end || '?'}`
                        : '-'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-700 dark:text-slate-200">{rs.source_name}</p>
                      <p className="font-mono text-[11px] text-slate-400 dark:text-slate-400">
                        {rs.data_year || rs.retrieval_date
                          ? `${rs.data_year || '-'} · ${rs.retrieval_date || '-'}`
                          : rs.admin_notes || '-'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          rs.verification_status === 'Terverifikasi'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {rs.verification_status === 'Terverifikasi' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {rs.verification_status}
                      </span>
                    </td>
                    {canEditMaster && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(rs)}
                            aria-label={`Edit ruas ${rs.segment_number}`}
                            className="glass-btn-secondary p-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {canVerify && rs.verification_status !== 'Terverifikasi' && (
                            <button
                              type="button"
                              disabled={verifyingId === rs.id}
                              onClick={() => handleVerifySegment(rs)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-600 text-white rounded-lg shadow-xs active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
                            >
                              {verifyingId === rs.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              Verifikasi
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Import & Change History */}
      {(imports.length > 0 || history.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={`${cardCls} p-6`}>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Riwayat Impor Ruas Jalan</h3>
            {imports.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-300">Belum ada riwayat impor berkas.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {imports.slice(0, 6).map((imp) => (
                  <div key={String(imp.id)} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="font-semibold text-slate-800 dark:text-white">{String(imp.file_name)}</p>
                    <p className="text-slate-500 dark:text-slate-300 mt-0.5 tabular-nums">
                      Tambah: <span className="font-medium text-emerald-700 dark:text-emerald-300">{String(imp.inserted_rows)}</span> · Perbarui:{' '}
                      <span className="font-medium text-blue-700 dark:text-cyan-300">{String(imp.updated_rows)}</span> · Lewati:{' '}
                      {String(imp.skipped_rows)} · Oleh {String(imp.imported_by_name)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className={`${cardCls} p-6`}>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Riwayat Perubahan Data Ruas</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-300">Belum ada riwayat perubahan data ruas.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {history.slice(0, 6).map((h) => (
                  <div key={String(h.id)} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-white truncate">
                        {String(h.segment_number)} — {String(h.change_type)}
                      </p>
                      <p className="text-slate-500 dark:text-slate-300 mt-0.5">
                        Oleh {String(h.changed_by_name || 'Sistem')}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {String(h.changed_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Impor Ruas Jalan Nasional */}
      <Modal
        open={showImportModal && canEditMaster}
        onClose={() => setShowImportModal(false)}
        title="Impor & Validasi Daftar Ruas Jalan Nasional Sulsel"
        subtitle="Unggah berkas Excel (.xlsx/.xls) atau CSV resmi dari BBPJN Sulawesi Selatan untuk divalidasi sebelum disimpan."
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="imp-docno" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Nomor / Identitas Dokumen Sumber
              </label>
              <input
                id="imp-docno"
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="Contoh: BBPJN-SULSEL/2026/01"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="imp-year" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Tahun Data
              </label>
              <input
                id="imp-year"
                type="number"
                value={dataYear}
                onChange={(e) => setDataYear(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="imp-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Tanggal Pengambilan Data
              </label>
              <input
                id="imp-date"
                type="date"
                value={retrievalDate}
                onChange={(e) => setRetrievalDate(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="imp-file" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Pilih File Excel (.xlsx / .xls) atau CSV (.csv) Daftar Ruas Jalan
            </label>
            <input
              id="imp-file"
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileSelected}
              className="block w-full text-sm text-slate-600 dark:text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#0A2458] dark:file:bg-sky-500/25 file:text-white dark:file:text-cyan-200 hover:file:bg-[#0F3174] dark:hover:file:bg-sky-500/35 file:cursor-pointer"
            />
          </div>

          {importError && (
            <div role="alert" className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-red-800 dark:text-rose-200 text-xs">
              {importError}
            </div>
          )}

          {parseSummary && (
            <div className="space-y-3 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4 tabular-nums">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    Valid Baru: {parseSummary.validCount}
                  </span>
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    Duplikat Master: {parseSummary.duplicateExistingCount}
                  </span>
                  <span className="font-semibold text-orange-700 dark:text-orange-300">
                    Duplikat dalam File: {parseSummary.duplicateInFileCount}
                  </span>
                  <span className="font-semibold text-red-700 dark:text-rose-300">
                    Tidak Valid: {parseSummary.invalidCount}
                  </span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={updateDuplicates}
                    onChange={(e) => setUpdateDuplicates(e.target.checked)}
                    className="rounded border-slate-300 dark:border-white/30"
                  />
                  <span>Perbarui data yang sudah ada jika nomor ruas cocok</span>
                </label>
              </div>

              <div className="max-h-60 overflow-auto border border-slate-200/80 dark:border-white/15 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100/95 dark:bg-[#0c213e]/95 border-b border-slate-200/80 dark:border-white/15 text-left sticky top-0 text-slate-600 dark:text-cyan-200">
                    <tr>
                      <th className="p-2.5">Baris</th>
                      <th className="p-2.5">No. Ruas</th>
                      <th className="p-2.5">Nama Ruas</th>
                      <th className="p-2.5">Kabupaten/Kota</th>
                      <th className="p-2.5">Panjang (km)</th>
                      <th className="p-2.5">Status Validasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                    {parseSummary.rows.map((r) => (
                      <tr key={r.rowIndex} className="even:bg-slate-50/45 dark:even:bg-white/[0.025]">
                        <td className="p-2.5 font-mono">{r.rowIndex}</td>
                        <td className="p-2.5 font-mono font-semibold">{r.segment_number || '-'}</td>
                        <td className="p-2.5">{r.segment_name || '-'}</td>
                        <td className="p-2.5">{r.district_name_raw || '-'}</td>
                        <td className="p-2.5 font-mono">{r.length_km ?? 'Belum tersedia'}</td>
                        <td className="p-2.5">
                          {r.status === 'valid' && (
                            <span className="text-emerald-700 dark:text-emerald-300 font-semibold">Siap Impor</span>
                          )}
                          {r.status === 'duplicate_existing' && (
                            <span className="text-amber-700 dark:text-amber-300 font-semibold">Duplikat di Database</span>
                          )}
                          {r.status === 'duplicate_in_file' && (
                            <span className="text-orange-700 dark:text-orange-300 font-semibold">Duplikat di File</span>
                          )}
                          {r.status === 'invalid' && (
                            <span className="text-red-700 dark:text-rose-300 font-semibold">
                              Gagal: {r.errors.join(' ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setParseSummary(null)}
                  className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Batalkan Pratinjau
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={handleConfirmImport}
                  className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                >
                  {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {importing ? 'Menyimpan...' : 'Simpan Data Tervalidasi ke Database'}
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Input Dokumen Resmi Ruas Jalan */}
      <Modal
        open={showManualModal && canManualInput}
        onClose={() => setShowManualModal(false)}
        title="Catat Ruas Jalan Nasional Berdasarkan Dokumen Resmi"
        subtitle="Pastikan nomor ruas, nama ruas, dan panjang sesuai data terverifikasi dari BBPJN Sulawesi Selatan."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleManualSubmit} className="space-y-4">
          {manualError && (
            <div role="alert" className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-red-800 dark:text-rose-200 text-xs">
              {manualError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="m-segno" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Nomor Ruas Resmi *
              </label>
              <input
                id="m-segno"
                type="text"
                required
                value={mSegNumber}
                onChange={(e) => setMSegNumber(e.target.value)}
                placeholder="Contoh: 010 12 K"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="m-segname" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Nama Ruas Jalan Resmi *
              </label>
              <input
                id="m-segname"
                type="text"
                required
                value={mSegName}
                onChange={(e) => setMSegName(e.target.value)}
                placeholder="Sesuai nomenklatur ruas jalan nasional BBPJN Sulsel"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="m-dist" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Kabupaten / Kota
              </label>
              <select
                id="m-dist"
                value={mDistrictId}
                onChange={(e) => setMDistrictId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">-- Pilih Kabupaten/Kota --</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="m-len" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Panjang Ruas (km) — Opsional
              </label>
              <input
                id="m-len"
                type="number"
                step="0.001"
                min="0"
                value={mLengthKm}
                onChange={(e) => setMLengthKm(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="m-docno" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                No. Dokumen Sumber Resmi
              </label>
              <input
                id="m-docno"
                type="text"
                value={mDocNo}
                onChange={(e) => setMDocNo(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="m-awal" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Titik Awal
              </label>
              <input
                id="m-awal"
                type="text"
                value={mStartPoint}
                onChange={(e) => setMStartPoint(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="m-akhir" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Titik Akhir
              </label>
              <input
                id="m-akhir"
                type="text"
                value={mEndPoint}
                onChange={(e) => setMEndPoint(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="m-ret" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Tanggal Pengambilan Data
              </label>
              <input
                id="m-ret"
                type="date"
                value={mRetrievalDate}
                onChange={(e) => setMRetrievalDate(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="m-staa" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                STA Awal
              </label>
              <input
                id="m-staa"
                type="text"
                value={mStaStart}
                onChange={(e) => setMStaStart(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="m-stae" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                STA Akhir
              </label>
              <input
                id="m-stae"
                type="text"
                value={mStaEnd}
                onChange={(e) => setMStaEnd(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="m-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Keterangan Administratif
              </label>
              <input
                id="m-notes"
                type="text"
                value={mNotes}
                onChange={(e) => setMNotes(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
          </div>
          <div>
            <label htmlFor="m-geom" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Geometri / Koordinat Ruas (GeoJSON LineString opsional — kosongkan jika belum tersedia)
            </label>
            <textarea
              id="m-geom"
              rows={2}
              value={mGeometry}
              onChange={(e) => setMGeometry(e.target.value)}
              placeholder='{"type":"LineString","coordinates":[[119.43,-5.14],[119.55,-5.01]]}'
              className={`${INPUT_CLS} font-mono text-xs`}
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <button
              type="button"
              onClick={() => setShowManualModal(false)}
              className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingManual}
              className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
            >
              {savingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {savingManual ? 'Menyimpan...' : 'Simpan Ruas Jalan Nasional'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Edit Ruas Jalan Nasional */}
      <Modal
        open={Boolean(editingSegment) && canEditMaster}
        onClose={() => setEditingSegment(null)}
        title={`Edit Ruas Jalan ${editingSegment?.segment_number || ''}`}
        subtitle="Perubahan ruas dicatat otomatis pada riwayat perubahan data ruas dan log audit."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div role="alert" className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-red-800 dark:text-rose-200 text-xs">
              {editError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="e-segname" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Nama Ruas Jalan Resmi *
              </label>
              <input
                id="e-segname"
                type="text"
                required
                value={eSegName}
                onChange={(e) => setESegName(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="e-dist" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Kabupaten / Kota
              </label>
              <select
                id="e-dist"
                value={eDistrictId}
                onChange={(e) => setEDistrictId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">-- Pilih Kabupaten/Kota --</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="e-len" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Panjang Ruas (km)
              </label>
              <input
                id="e-len"
                type="number"
                step="0.001"
                min="0"
                value={eLengthKm}
                onChange={(e) => setELengthKm(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="e-awal" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Titik Awal
              </label>
              <input
                id="e-awal"
                type="text"
                value={eStartPoint}
                onChange={(e) => setEStartPoint(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="e-akhir" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Titik Akhir
              </label>
              <input
                id="e-akhir"
                type="text"
                value={eEndPoint}
                onChange={(e) => setEEndPoint(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="e-staa" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                STA Awal
              </label>
              <input
                id="e-staa"
                type="text"
                value={eStaStart}
                onChange={(e) => setEStaStart(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="e-stae" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                STA Akhir
              </label>
              <input
                id="e-stae"
                type="text"
                value={eStaEnd}
                onChange={(e) => setEStaEnd(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="e-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Keterangan Administratif
              </label>
              <input
                id="e-notes"
                type="text"
                value={eNotes}
                onChange={(e) => setENotes(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="e-geom" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Geometri / Koordinat Ruas (GeoJSON LineString opsional)
              </label>
              <textarea
                id="e-geom"
                rows={2}
                value={eGeometry}
                onChange={(e) => setEGeometry(e.target.value)}
                className={`${INPUT_CLS} font-mono text-xs`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={eIsActive}
                  onChange={(e) => setEIsActive(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                <span>Ruas jalan berstatus aktif dalam master data</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <button
              type="button"
              onClick={() => setEditingSegment(null)}
              className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
            >
              {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Google Sheets Sync / Import Modal */}
      {googleSheetsVisible && sheetsMode && (
        <GoogleSheetsModal
          open={Boolean(sheetsMode)}
          onClose={() => setSheetsMode(null)}
          mode={sheetsMode}
          title={
            sheetsMode === 'import_roads'
              ? 'Impor Daftar Ruas Jalan dari Google Spreadsheet'
              : 'Ekspor Ruas Jalan Nasional ke Google Spreadsheet'
          }
          defaultTabName="Ruas Jalan Nasional Sulsel"
          defaultTitle={`SIFASKES Ruas Jalan Nasional Sulsel ${new Date().toISOString().slice(0, 10)}`}
          exportValues={
            sheetsMode === 'export' ? buildRoadSegmentsSheetValues(filteredSegments) : undefined
          }
          onImportRoadRows={handleImportedFromGoogleSheets}
        />
      )}

      <PrintPreviewModal spec={printSpec} onClose={() => setPrintSpec(null)} />
    </div>
  );
};
