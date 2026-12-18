import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Loader2,
  MapPinOff,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type {
  District,
  FacilityCategory,
  FacilityRecord,
  UserAccount,
} from '../types';
import {
  buildDataQualityDeficiencyWorkbook,
  computeDataQualityReport,
} from '../utils/dataQuality';
import { hasPermission } from '../utils/rbac';
import { ConfirmDialog } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

interface DataQualityViewProps {
  user: UserAccount;
  facilities: FacilityRecord[];
  categories: FacilityCategory[];
  districts: District[];
  onRefresh: () => Promise<void>;
  onNavigateToFacilities?: () => void;
}

function pctBarTone(pct: number): string {
  if (pct >= 80) return 'bg-emerald-500 dark:bg-emerald-400';
  if (pct >= 50) return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-rose-500 dark:bg-rose-400';
}

function pctTextTone(pct: number): string {
  if (pct >= 80) return 'text-emerald-700 dark:text-emerald-300';
  if (pct >= 50) return 'text-amber-700 dark:text-amber-300';
  return 'text-rose-700 dark:text-rose-300';
}

export const DataQualityView: React.FC<DataQualityViewProps> = ({
  user,
  facilities,
  categories,
  districts,
  onRefresh,
  onNavigateToFacilities,
}) => {
  const { showToast } = useToast();
  const canVerifyAdmin = hasPermission(user.role, 'verify_data');

  const [activeTab, setActiveTab] = useState<'category' | 'district' | 'deficiencies'>('category');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyInvalidVerified, setOnlyInvalidVerified] = useState(false);
  const [confirmRevertOpen, setConfirmRevertOpen] = useState(false);
  const [reverting, setReverting] = useState(false);

  const report = useMemo(
    () => computeDataQualityReport(facilities, categories, districts),
    [facilities, categories, districts]
  );

  const filteredDeficiencies = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return report.deficiencies.filter((item) => {
      if (onlyInvalidVerified && item.invalidVerifiedReasons.length === 0) return false;
      if (!q) return true;
      return (
        item.inventoryCode.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q) ||
        item.districtName.toLowerCase().includes(q) ||
        item.missingFields.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [report.deficiencies, searchTerm, onlyInvalidVerified]);

  const handleExportExcel = () => {
    const wb = buildDataQualityDeficiencyWorkbook(report);
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `kualitas_data_daftar_kekurangan_${stamp}.xlsx`);
    showToast(
      'success',
      'Daftar Kekurangan Diekspor',
      'Berkas Excel kelengkapan per kategori, kab/kota, dan daftar aset tidak lengkap telah diunduh.'
    );
  };

  const handleRevertIncompleteVerification = async () => {
    if (!canVerifyAdmin || report.invalidVerifiedFacilities.length === 0) return;
    setReverting(true);
    try {
      let revertedCount = 0;
      try {
        const res = await apiRequest<{ reverted: number }>(
          'api/facilities/revert-incomplete-verification',
          {
            method: 'POST',
            body: JSON.stringify({
              facility_ids: report.invalidVerifiedFacilities.map((f) => f.id),
            }),
          }
        );
        revertedCount = Number(res.reverted ?? report.invalidVerifiedFacilities.length);
      } catch (err) {
        const msg = (err as Error).message || '';
        // Fallback kompatibilitas server lokal jika endpoint massal belum tersedia
        if (msg.includes('404') || msg.toLowerCase().includes('tidak ditemukan') || msg.toLowerCase().includes('not found')) {
          for (const fac of report.invalidVerifiedFacilities) {
            await apiRequest(`api/facilities/${fac.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ verification_status: 'Perlu Verifikasi' }),
            });
            revertedCount += 1;
          }
        } else {
          throw err;
        }
      }

      setConfirmRevertOpen(false);
      await onRefresh();
      showToast(
        'success',
        'Status Verifikasi Dikembalikan',
        `${revertedCount} fasilitas dengan data tidak lengkap dikembalikan ke status "Perlu Verifikasi".`
      );
    } catch (err) {
      showToast('error', 'Gagal Mengembalikan Status Verifikasi', (err as Error).message);
    } finally {
      setReverting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Kualitas Data Inventarisasi
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Pemantauan kelengkapan kolom wajib per kategori dan kabupaten/kota, kepatuhan aturan verifikasi, serta cakupan wilayah Sulawesi Selatan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onNavigateToFacilities && (
            <button
              type="button"
              onClick={onNavigateToFacilities}
              className="glass-btn-secondary px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Database className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
              <span>Buka Inventarisasi</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            className="glass-btn-primary px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            <span>Ekspor Daftar Kekurangan (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Ringkasan KPI Kualitas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Kelengkapan Rata-Rata Kolom Wajib
            </p>
            <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-cyan-300 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-2 tabular-nums">
            {report.summary.overallCompletenessPct}%
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Survei kondisi terisi: <span className="font-semibold">{report.summary.surveyedConditionPct}%</span> dari {report.summary.totalAssets} aset
          </p>
        </div>

        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Status Belum Terverifikasi
            </p>
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono text-amber-700 dark:text-amber-300 mt-2 tabular-nums">
            {report.summary.unverifiedCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Aset menunggu verifikasi koordinat, ruas & kondisi
          </p>
        </div>

        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Terverifikasi Namun Data Kosong
            </p>
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-300 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono text-rose-700 dark:text-rose-300 mt-2 tabular-nums">
            {report.summary.invalidVerifiedCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Melanggar syarat wajib koordinat, ruas jalan & kondisi
          </p>
        </div>

        <div className="glass-stat-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Kabupaten/Kota Tanpa Data
            </p>
            <MapPinOff className="w-4 h-4 text-orange-600 dark:text-orange-300 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono text-orange-700 dark:text-orange-300 mt-2 tabular-nums">
            {report.summary.emptyDistrictsCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Dari total {districts.length} kabupaten/kota di Sulawesi Selatan
          </p>
        </div>
      </div>

      {/* Peringatan Kab/Kota yang Belum Memiliki Data */}
      {report.emptyDistricts.length > 0 && (
        <section
          aria-label="Daftar kabupaten dan kota tanpa data"
          className="glass-panel p-5 border-orange-300/60 dark:border-orange-400/35 bg-orange-50/70 dark:bg-orange-500/10"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <MapPinOff className="w-5 h-5 text-orange-700 dark:text-orange-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {report.emptyDistricts.length} Kabupaten/Kota Belum Memiliki Data Fasilitas
                </h2>
                <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 leading-relaxed">
                  Wilayah berikut masih tercatat 0 fasilitas pada basis data aktif dan memerlukan pendataan lapangan atau impor inventarisasi resmi:
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {report.emptyDistricts.map((d) => (
                    <span
                      key={d.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-orange-300 dark:border-orange-400/40 bg-white/85 dark:bg-slate-900/50 text-orange-900 dark:text-orange-200"
                    >
                      <span className="font-mono text-[11px] opacity-75">{d.code}</span>
                      <span>{d.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('district')}
              className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0 cursor-pointer"
            >
              Lihat Tabel Wilayah
            </button>
          </div>
        </section>
      )}

      {/* Peringatan & Aksi Massal: Terverifikasi Namun Data Wajib Kosong */}
      {report.invalidVerifiedFacilities.length > 0 && (
        <section
          role="alert"
          aria-label="Peringatan status terverifikasi tidak memenuhi syarat"
          className="glass-panel p-5 border-rose-300/70 dark:border-rose-400/40 bg-rose-50/75 dark:bg-rose-500/10"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-700 dark:text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-rose-950 dark:text-rose-100">
                  Peringatan Kepatuhan Verifikasi: {report.invalidVerifiedFacilities.length} Fasilitas Berstatus &ldquo;Terverifikasi&rdquo; dengan Data Kosong
                </h2>
                <p className="text-xs text-rose-900 dark:text-rose-200 mt-1 leading-relaxed">
                  Sesuai aturan baru, status <strong>Terverifikasi</strong> hanya sah apabila koordinat GPS (wilayah Sulawesi Selatan), ruas jalan nasional, dan kondisi fisik hasil survei (bukan Belum Disurvei) sudah terisi lengkap.
                </p>
                <p className="text-[11px] text-rose-800 dark:text-rose-300 mt-1.5">
                  Contoh terdampak:{' '}
                  {report.invalidVerifiedFacilities
                    .slice(0, 4)
                    .map((f) => `${f.inventory_code} (${f.name})`)
                    .join(', ')}
                  {report.invalidVerifiedFacilities.length > 4
                    ? `, dan ${report.invalidVerifiedFacilities.length - 4} lainnya`
                    : ''}
                  .
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setOnlyInvalidVerified(true);
                  setActiveTab('deficiencies');
                }}
                className="glass-btn-secondary px-3 py-2 text-xs font-semibold rounded-xl cursor-pointer"
              >
                Tampilkan Daftar ({report.invalidVerifiedFacilities.length})
              </button>
              {canVerifyAdmin && (
                <button
                  type="button"
                  onClick={() => setConfirmRevertOpen(true)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Kembalikan ke Perlu Verifikasi</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Tab Navigasi Analisis Kualitas */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/70 dark:border-white/15 pb-3">
        {[
          { key: 'category' as const, label: `Per Kategori (${report.byCategory.length})` },
          { key: 'district' as const, label: `Per Kab/Kota (${report.byDistrict.length})` },
          { key: 'deficiencies' as const, label: `Daftar Kekurangan (${report.deficiencies.length})` },
        ].map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                active
                  ? 'bg-[#0A2458] dark:bg-sky-500 text-white shadow-sm'
                  : 'glass-btn-secondary text-slate-700 dark:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Kelengkapan per Kategori */}
      {activeTab === 'category' && (
        <div className="glass-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/15">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Persentase Kelengkapan Kolom Wajib per Kategori Perlengkapan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
              Mengukur keterisian koordinat, ruas jalan, STA, kecamatan, merek/model, tahun, data teknis modul, dan kondisi survei lapangan.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50/90 dark:bg-white/[0.04] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-3 text-right">Aset</th>
                  <th className="py-3 px-3 text-right">Blm Verifikasi</th>
                  <th className="py-3 px-3 text-right">Koordinat</th>
                  <th className="py-3 px-3 text-right">Ruas</th>
                  <th className="py-3 px-3 text-right">STA</th>
                  <th className="py-3 px-3 text-right">Kecamatan</th>
                  <th className="py-3 px-3 text-right">Merek</th>
                  <th className="py-3 px-3 text-right">Tahun</th>
                  <th className="py-3 px-3 text-right">Teknis</th>
                  <th className="py-3 px-4 text-right">Rata-Rata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {report.byCategory.map((row) => (
                  <tr
                    key={row.categoryId}
                    className="even:bg-slate-50/40 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.08]"
                  >
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{row.categoryName}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{row.categoryCode}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {row.totalAssets}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300 font-semibold">
                      {row.unverifiedCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.koordinatPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.ruasPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.staPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.kecamatanPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.merekModelPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.tahunPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.dataTeknisPct}%</td>
                    <td className="py-3 px-4 text-right">
                      {row.totalAssets === 0 ? (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">Belum ada data</span>
                      ) : (
                        <div className="inline-flex items-center gap-2 justify-end">
                          <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-white/15 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${pctBarTone(row.completeness.rataRataPct)}`}
                              style={{ width: `${Math.min(100, row.completeness.rataRataPct)}%` }}
                            />
                          </div>
                          <span className={`font-mono font-bold tabular-nums ${pctTextTone(row.completeness.rataRataPct)}`}>
                            {row.completeness.rataRataPct}%
                          </span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Kelengkapan per Kabupaten/Kota */}
      {activeTab === 'district' && (
        <div className="glass-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/15">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Cakupan & Kelengkapan Data per Kabupaten/Kota Sulawesi Selatan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
              Wilayah dengan 0 fasilitas ditampilkan di urutan teratas agar segera mendapat prioritas pendataan.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50/90 dark:bg-white/[0.04] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">Kabupaten / Kota</th>
                  <th className="py-3 px-3 text-right">Aset</th>
                  <th className="py-3 px-3 text-right">Blm Verifikasi</th>
                  <th className="py-3 px-3 text-right">Koordinat</th>
                  <th className="py-3 px-3 text-right">Ruas</th>
                  <th className="py-3 px-3 text-right">STA</th>
                  <th className="py-3 px-3 text-right">Kecamatan</th>
                  <th className="py-3 px-3 text-right">Merek</th>
                  <th className="py-3 px-3 text-right">Tahun</th>
                  <th className="py-3 px-3 text-right">Teknis</th>
                  <th className="py-3 px-4 text-right">Status / Rata-Rata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {report.byDistrict.map((row) => (
                  <tr
                    key={row.districtId}
                    className={
                      row.totalAssets === 0
                        ? 'bg-orange-50/55 dark:bg-orange-500/10'
                        : 'even:bg-slate-50/40 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.08]'
                    }
                  >
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{row.districtName}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Kode {row.districtCode} · {row.districtType}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {row.totalAssets}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300 font-semibold">
                      {row.unverifiedCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.koordinatPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.ruasPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.staPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.kecamatanPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.merekModelPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.tahunPct}%</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{row.completeness.dataTeknisPct}%</td>
                    <td className="py-3 px-4 text-right">
                      {row.totalAssets === 0 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-orange-300 dark:border-orange-400/40 bg-orange-100/80 dark:bg-orange-400/20 text-orange-900 dark:text-orange-200 text-[11px] font-semibold">
                          Belum Ada Data
                        </span>
                      ) : (
                        <span className={`font-mono font-bold tabular-nums ${pctTextTone(row.completeness.rataRataPct)}`}>
                          {row.completeness.rataRataPct}%
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Daftar Kekurangan Per Aset */}
      {activeTab === 'deficiencies' && (
        <div className="glass-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Daftar Aset dengan Kekurangan Kolom Wajib / Pelanggaran Verifikasi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                Menampilkan {filteredDeficiencies.length} dari {report.deficiencies.length} fasilitas yang perlu dilengkapi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyInvalidVerified}
                  onChange={(e) => setOnlyInvalidVerified(e.target.checked)}
                  className="rounded border-slate-300 dark:border-white/25"
                />
                Hanya Terverifikasi Tidak Sah
              </label>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari kode, nama, wilayah, kekurangan..."
                  className="glass-input pl-8 pr-3 py-1.5 text-xs w-64"
                />
              </div>
            </div>
          </div>

          {filteredDeficiencies.length === 0 ? (
            <div className="p-10 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-300 mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Tidak ada kekurangan data pada filter yang dipilih
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-100/95 dark:bg-[#0c213e]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                  <tr>
                    <th className="py-2.5 px-4">Kode / Nama Fasilitas</th>
                    <th className="py-2.5 px-3">Kategori & Kab/Kota</th>
                    <th className="py-2.5 px-3">Kondisi & Verifikasi</th>
                    <th className="py-2.5 px-4">Kolom Wajib Kosong / Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                  {filteredDeficiencies.slice(0, 200).map((item) => (
                    <tr
                      key={item.facilityId}
                      className="even:bg-slate-50/40 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.08]"
                    >
                      <td className="py-2.5 px-4 align-top">
                        <p className="font-mono text-[11px] text-blue-700 dark:text-cyan-300 font-semibold">
                          {item.inventoryCode}
                        </p>
                        <p className="font-semibold text-slate-900 dark:text-white mt-0.5">{item.name}</p>
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <p className="text-slate-800 dark:text-slate-200">{item.categoryName}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.districtName}</p>
                      </td>
                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{item.conditionStatus}</p>
                        <p
                          className={`text-[11px] font-semibold mt-0.5 ${
                            item.invalidVerifiedReasons.length > 0
                              ? 'text-rose-700 dark:text-rose-300'
                              : item.verificationStatus === 'Terverifikasi'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {item.verificationStatus}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 align-top">
                        <p className="text-slate-700 dark:text-slate-200">
                          {item.missingFields.length > 0 ? item.missingFields.join(', ') : '-'}
                        </p>
                        {item.invalidVerifiedReasons.length > 0 && (
                          <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 mt-0.5">
                            Pelanggaran Terverifikasi: wajib lengkapi {item.invalidVerifiedReasons.join(', ')}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmRevertOpen}
        onClose={() => setConfirmRevertOpen(false)}
        onConfirm={handleRevertIncompleteVerification}
        title="Kembalikan Status Verifikasi Massal"
        message={`Sebanyak ${report.invalidVerifiedFacilities.length} fasilitas berstatus "Terverifikasi" tidak memenuhi syarat wajib (koordinat Sulawesi Selatan, ruas jalan nasional, dan kondisi hasil survei). Kembalikan seluruhnya ke status "Perlu Verifikasi"?`}
        confirmLabel={reverting ? 'Memproses...' : 'Kembalikan ke Perlu Verifikasi'}
        loading={reverting}
      />
    </div>
  );
};
