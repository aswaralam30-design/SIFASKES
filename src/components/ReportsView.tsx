import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FileSpreadsheet, FileText, Printer, Loader2, Sheet } from 'lucide-react';
import { apiRequest } from '../api/client';
import type {
  DamageRecord,
  District,
  FacilityCategory,
  FacilityRecord,
  InspectionRecord,
  MaintenanceRecord,
  RoadSegment,
} from '../types';
import { buildSheetValuesFromTable } from '../utils/googleSheets';
import { getFacilityApillSystem } from '../utils/apillSystem';
import { formatApillCycleSummary } from '../utils/apillTiming';
import {
  STANDARD_CONDITIONS,
  STANDARD_OPERATIONAL_STATUSES,
  normalizeConditionStatus,
  normalizeOperationalStatus,
} from '../utils/inventoryValidation';
import type { PrintableDocumentSpec } from '../utils/printDocument';
import { isGoogleSheetsAvailable } from '../utils/googleAuth';
import { GoogleSheetsModal } from './GoogleSheetsModal';
import { useOffline } from './OfflineContext';
import { PrintPreviewModal } from './PrintPreviewModal';
import { useToast } from './ui/ToastProvider';

interface ReportsViewProps {
  facilities: FacilityRecord[];
  inspections: InspectionRecord[];
  damages: DamageRecord[];
  maintenance: MaintenanceRecord[];
  districts: District[];
  roadSegments: RoadSegment[];
  categories: FacilityCategory[];
}

const REPORT_TYPES = [
  { id: 'rekap_semua', label: 'Rekapitulasi Inventarisasi Seluruh Fasilitas' },
  { id: 'rekap_kategori', label: 'Rekapitulasi Berdasarkan Kategori' },
  { id: 'rekap_kabkota', label: 'Rekapitulasi per Kabupaten/Kota' },
  { id: 'rekap_ruas', label: 'Rekapitulasi per Ruas Jalan Nasional' },
  { id: 'lap_apill', label: 'Laporan APILL' },
  { id: 'lap_cctv', label: 'Laporan CCTV Lalu Lintas' },
  { id: 'lap_zoss', label: 'Laporan ZoSS' },
  { id: 'lap_rambu_marka', label: 'Laporan Rambu dan Marka' },
  { id: 'lap_pju_pln', label: 'Laporan PJU Konvensional (PLN)' },
  { id: 'lap_pju_solar', label: 'Laporan PJU Tenaga Surya' },
  { id: 'lap_warning_light', label: 'Laporan Warning Light' },
  { id: 'lap_kondisi', label: 'Laporan Kondisi Fasilitas' },
  { id: 'lap_kerusakan', label: 'Laporan Kerusakan' },
  { id: 'lap_perbaikan', label: 'Laporan Perbaikan' },
  { id: 'lap_pemeliharaan', label: 'Laporan Pemeliharaan' },
  { id: 'lap_komponen', label: 'Laporan Penggantian Komponen' },
  { id: 'lap_kepemilikan', label: 'Laporan Fasilitas Berdasarkan Kepemilikan & Kewenangan' },
] as const;

const SELECT_CLS = 'glass-input w-full px-3 py-2 text-sm';

export const ReportsView: React.FC<ReportsViewProps> = ({
  facilities,
  inspections,
  damages,
  maintenance,
  districts,
  roadSegments,
  categories,
}) => {
  const { showToast } = useToast();
  const { isEffectivelyOffline } = useOffline();
  const googleSheetsVisible = isGoogleSheetsAvailable(isEffectivelyOffline);
  const [reportType, setReportType] = useState<string>('rekap_semua');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [roadFilter, setRoadFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [conditionFilter, setConditionFilter] = useState('all');
  const [operationalFilter, setOperationalFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exportingFormat, setExportingFormat] = useState<'excel' | 'pdf' | null>(null);
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  const [printSpec, setPrintSpec] = useState<PrintableDocumentSpec | null>(null);

  const filteredFacilities = useMemo(() => {
    return facilities.filter((f) => {
      if (districtFilter !== 'all' && String(f.district_id) !== districtFilter) return false;
      if (roadFilter !== 'all' && String(f.road_segment_id || '') !== roadFilter) return false;
      if (categoryFilter !== 'all' && f.category_code !== categoryFilter) return false;
      if (conditionFilter !== 'all' && normalizeConditionStatus(f.condition_status) !== conditionFilter) {
        return false;
      }
      if (
        operationalFilter !== 'all' &&
        normalizeOperationalStatus(f.operational_status, f.condition_status) !== operationalFilter
      ) {
        return false;
      }
      if (dateFrom && f.created_at.slice(0, 10) < dateFrom) return false;
      if (dateTo && f.created_at.slice(0, 10) > dateTo) return false;
      return true;
    });
  }, [
    facilities,
    districtFilter,
    roadFilter,
    categoryFilter,
    conditionFilter,
    operationalFilter,
    dateFrom,
    dateTo,
  ]);

  const { columns, rows, title } = useMemo(() => {
    const selectedLabel = REPORT_TYPES.find((r) => r.id === reportType)?.label || 'Laporan';

    if (reportType === 'lap_kerusakan') {
      const fDamages = damages.filter((d) => {
        if (districtFilter !== 'all' && String(d.district_id || '') !== districtFilter) return false;
        if (statusFilter !== 'all' && d.follow_up_status !== statusFilter) return false;
        if (dateFrom && d.report_date < dateFrom) return false;
        if (dateTo && d.report_date > dateTo) return false;
        return true;
      });
      return {
        title: selectedLabel,
        columns: ['No. Laporan', 'Tanggal', 'Fasilitas', 'Kabupaten/Kota', 'Prioritas', 'Status'],
        rows: fDamages.map((d) => [
          d.report_number,
          d.report_date,
          d.facility_name || '-',
          d.district_name || '-',
          d.priority,
          d.follow_up_status,
        ]),
      };
    }

    if (
      reportType === 'lap_perbaikan' ||
      reportType === 'lap_pemeliharaan' ||
      reportType === 'lap_komponen'
    ) {
      const fMaint = maintenance.filter((m) => {
        if (reportType === 'lap_perbaikan' && m.work_type !== 'Perbaikan') return false;
        if (reportType === 'lap_komponen' && m.work_type !== 'Penggantian Komponen') return false;
        if (statusFilter !== 'all' && m.status !== statusFilter) return false;
        const refDate = m.start_date || m.created_at.slice(0, 10);
        if (dateFrom && refDate < dateFrom) return false;
        if (dateTo && refDate > dateTo) return false;
        return true;
      });
      return {
        title: selectedLabel,
        columns: ['No. Pekerjaan', 'Fasilitas', 'Jenis Pekerjaan', 'Teknisi', 'Material', 'Status'],
        rows: fMaint.map((m) => [
          m.work_number,
          m.facility_name || '-',
          m.work_type,
          m.technician_name || '-',
          m.details?.map((dt) => `${dt.material_name} (${dt.quantity} ${dt.unit})`).join(', ') || '-',
          m.status,
        ]),
      };
    }

    if (reportType === 'lap_kondisi') {
      return {
        title: selectedLabel,
        columns: ['Kode Pemeriksaan', 'Tanggal', 'Fasilitas', 'Petugas', 'Kondisi Fisik', 'Rekomendasi'],
        rows: inspections.map((i) => [
          i.inspection_code,
          i.inspection_date,
          i.facility_name || '-',
          i.inspector_name,
          i.physical_condition,
          i.follow_up_recommendation || '-',
        ]),
      };
    }

    if (reportType === 'rekap_kategori') {
      const counts = categories.map((c) => {
        const list = filteredFacilities.filter((f) => f.category_code === c.code);
        const baik = list.filter((f) => normalizeConditionStatus(f.condition_status) === 'Baik').length;
        const rusak = list.filter((f) => normalizeConditionStatus(f.condition_status) !== 'Baik').length;
        return [c.name, String(list.length), String(baik), String(rusak)];
      });
      return {
        title: selectedLabel,
        columns: ['Kategori Perlengkapan', 'Total Lokasi', 'Kondisi Baik', 'Rusak / Hilang'],
        rows: counts,
      };
    }

    if (reportType === 'rekap_kabkota') {
      const counts = districts.map((d) => {
        const list = filteredFacilities.filter((f) => f.district_id === d.id);
        return [d.code, d.name, String(list.length)];
      });
      return {
        title: selectedLabel,
        columns: ['Kode Wilayah', 'Kabupaten / Kota', 'Jumlah Fasilitas'],
        rows: counts,
      };
    }

    if (reportType === 'rekap_ruas') {
      const counts = roadSegments.map((rs) => {
        const list = filteredFacilities.filter((f) => f.road_segment_id === rs.id);
        return [
          rs.segment_number,
          rs.segment_name,
          rs.district_name || rs.district_name_raw || '-',
          String(list.length),
        ];
      });
      return {
        title: selectedLabel,
        columns: ['No. Ruas Nasional', 'Nama Ruas Jalan', 'Kabupaten / Kota', 'Jumlah Fasilitas'],
        rows: counts,
      };
    }

    let facSubset = filteredFacilities;
    if (reportType === 'lap_apill') facSubset = facSubset.filter((f) => f.category_code === 'APILL');
    if (reportType === 'lap_cctv')
      facSubset = facSubset.filter((f) => f.category_code === 'CCTV');
    if (reportType === 'lap_zoss') facSubset = facSubset.filter((f) => f.category_code === 'ZOSS');
    if (reportType === 'lap_rambu_marka')
      facSubset = facSubset.filter((f) => f.category_code === 'RAMBU' || f.category_code === 'MARKA');
    if (reportType === 'lap_pju_pln') facSubset = facSubset.filter((f) => f.category_code === 'PJU_PLN');
    if (reportType === 'lap_pju_solar')
      facSubset = facSubset.filter((f) => f.category_code === 'PJU_SOLAR');
    if (reportType === 'lap_warning_light')
      facSubset = facSubset.filter(
        (f) =>
          f.category_code === 'WARNING_LIGHT_PLN' ||
          f.category_code === 'WARNING_LIGHT_SOLAR' ||
          f.category_code === 'WARNING_LIGHT'
      );

    if (reportType === 'lap_kepemilikan') {
      return {
        title: selectedLabel,
        columns: [
          'Kode Inventaris',
          'Nama Fasilitas',
          'Pemilik Aset',
          'Pengelola',
          'Penanggung Jawab Pemeliharaan',
          'Kewenangan BPTD',
        ],
        rows: facSubset.map((f) => [
          f.inventory_code,
          f.name,
          f.asset_owner_name || '-',
          f.managing_institution_name || '-',
          f.maintenance_institution_name || '-',
          f.bptd_authority_status,
        ]),
      };
    }

    if (reportType === 'lap_apill') {
      return {
        title: selectedLabel,
        columns: [
          'Kode Inventaris',
          'Nama Persimpangan',
          'Kabupaten/Kota',
          'Jenis Persimpangan',
          'Sistem Kontrol APILL',
          'Siklus & Fase',
          'Tahun Pengadaan',
          'Kondisi Fisik',
          'Status Operasional',
        ],
        rows: facSubset.map((f) => {
          const tl = (f.traffic_light || {}) as Record<string, unknown>;
          return [
            f.inventory_code,
            String(tl.intersection_name || f.name),
            f.district_name,
            String(tl.intersection_type || 'Bersinyal'),
            getFacilityApillSystem(f) || '-',
            formatApillCycleSummary(tl),
            f.procurement_year ? String(f.procurement_year) : '-',
            normalizeConditionStatus(f.condition_status),
            normalizeOperationalStatus(f.operational_status, f.condition_status),
          ];
        }),
      };
    }

    if (reportType === 'lap_cctv') {
      return {
        title: selectedLabel,
        columns: [
          'Kode Inventaris',
          'Nama Kamera CCTV',
          'Persimpangan Induk (ATCS / SEMI ATCS)',
          'Sistem Kontrol Simpang',
          'Kabupaten/Kota',
          'IP / NVR / Koneksi',
          'Kondisi Fisik',
          'Status Operasional',
        ],
        rows: facSubset.map((f) => {
          const cam = ((f.cctv_cameras || [])[0] || {}) as Record<string, unknown>;
          const parentName = String(cam.apill_intersection_name || f.location_name || '-');
          const parentSys = String(cam.apill_system_type || '-');
          const netInfo = [cam.ip_address, cam.nvr_name, cam.connection_status].filter(Boolean).join(' · ') || '-';
          return [
            f.inventory_code,
            f.name,
            parentName,
            parentSys,
            f.district_name,
            netInfo,
            normalizeConditionStatus(f.condition_status),
            normalizeOperationalStatus(f.operational_status, f.condition_status),
          ];
        }),
      };
    }

    return {
      title: selectedLabel,
      columns: [
        'Kode Inventaris',
        'Nama Fasilitas',
        'Kategori & Subkategori',
        'Kabupaten/Kota',
        'Ruas Jalan',
        'Kondisi Fisik',
        'Status Operasional',
      ],
      rows: facSubset.map((f) => [
        f.inventory_code,
        f.name,
        `${f.category_name}${f.subcategory_name ? ` / ${f.subcategory_name}` : ''}`,
        f.district_name,
        f.segment_number ? `${f.segment_number} - ${f.segment_name}` : 'Belum Terverifikasi',
        normalizeConditionStatus(f.condition_status),
        normalizeOperationalStatus(f.operational_status, f.condition_status),
      ]),
    };
  }, [
    reportType,
    filteredFacilities,
    damages,
    maintenance,
    inspections,
    categories,
    districts,
    roadSegments,
    districtFilter,
    statusFilter,
    dateFrom,
    dateTo,
  ]);

  const recordExportAudit = async (format: string) => {
    try {
      await apiRequest('api/audit-logs/export-event', {
        method: 'POST',
        body: JSON.stringify({
          report_type: reportType,
          summary: `Mengekspor ${title} (${format})`,
        }),
      });
    } catch {
      // Non-blocking audit logging
    }
  };

  const handleExportExcel = async () => {
    setExportingFormat('excel');
    try {
      const aoa = [columns, ...rows];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
      XLSX.writeFile(wb, `sifaskes_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      await recordExportAudit('Excel');
      showToast('success', 'Ekspor Excel Selesai', `${title} (${rows.length} baris) telah diunduh.`);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportPdf = async () => {
    setExportingFormat('pdf');
    try {
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(12);
      doc.text('KEMENTERIAN PERHUBUNGAN - DITJEN PERHUBUNGAN DARAT', 14, 14);
      doc.setFontSize(10);
      doc.text('BPTD KELAS II SULAWESI SELATAN — SIFASKES', 14, 20);
      doc.setFontSize(11);
      doc.text(title, 14, 28);

      autoTable(doc, {
        startY: 33,
        head: [columns],
        body: rows,
        styles: { fontSize: 8 },
      });

      doc.save(`sifaskes_${reportType}_${new Date().toISOString().slice(0, 10)}.pdf`);
      await recordExportAudit('PDF');
      showToast('success', 'Ekspor PDF Selesai', `${title} (${rows.length} baris) telah diunduh.`);
    } finally {
      setExportingFormat(null);
    }
  };

  const sheetValues = useMemo(() => buildSheetValuesFromTable(columns, rows), [columns, rows]);

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (districtFilter !== 'all') {
      const d = districts.find((item) => String(item.id) === districtFilter);
      if (d) parts.push(`Wilayah: ${d.name}`);
    }
    if (roadFilter !== 'all') {
      const r = roadSegments.find((item) => String(item.id) === roadFilter);
      if (r) parts.push(`Ruas: ${r.segment_number}`);
    }
    if (categoryFilter !== 'all') parts.push(`Kategori: ${categoryFilter}`);
    if (conditionFilter !== 'all') parts.push(`Kondisi: ${conditionFilter}`);
    if (operationalFilter !== 'all') parts.push(`Operasional: ${operationalFilter}`);
    if (statusFilter !== 'all') parts.push(`Status: ${statusFilter}`);
    if (dateFrom || dateTo) parts.push(`Periode: ${dateFrom || '...'} s/d ${dateTo || '...'}`);
    return parts.join(' · ') || 'Seluruh data aktif (tanpa penyaring tambahan)';
  }, [
    districtFilter,
    roadFilter,
    categoryFilter,
    conditionFilter,
    operationalFilter,
    statusFilter,
    dateFrom,
    dateTo,
    districts,
    roadSegments,
  ]);

  const handleOpenPrintPreview = () => {
    setPrintSpec({
      title,
      subtitle: 'Laporan Resmi Perlengkapan Keselamatan Jalan Wilayah Provinsi Sulawesi Selatan',
      filterSummary: activeFilterSummary,
      orientation: columns.length >= 6 ? 'landscape' : 'portrait',
      columns,
      rows,
      summaryBadge: `${rows.length} Baris Data`,
      fileNamePrefix: `sifaskes_${reportType}`,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Modul Laporan & Ekspor Resmi
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {googleSheetsVisible
              ? 'Cetak langsung, sinkron ke Google Sheets, atau ekspor ke format PDF dan Excel (.xlsx) untuk seluruh jenis rekapitulasi BPTD Kelas II Sulawesi Selatan.'
              : 'Cetak langsung atau ekspor ke format PDF dan Excel (.xlsx) secara lokal untuk seluruh jenis rekapitulasi BPTD Kelas II Sulawesi Selatan.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenPrintPreview}
            className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
            Cetak
          </button>
          {googleSheetsVisible && (
            <button
              type="button"
              onClick={() => setShowSheetsModal(true)}
              className="px-3.5 py-2 text-xs font-semibold border border-emerald-400/50 dark:border-emerald-400/35 bg-emerald-50/85 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 rounded-xl hover:bg-emerald-100/90 dark:hover:bg-emerald-500/25 active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Sheet className="w-3.5 h-3.5" aria-hidden="true" />
              Sinkron Google Sheets
            </button>
          )}
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={handleExportExcel}
            className="px-4 py-2 text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white rounded-xl shadow-[0_8px_20px_rgba(16,185,129,0.28)] active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            {exportingFormat === 'excel' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Ekspor Excel
          </button>
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={handleExportPdf}
            className="glass-btn-primary px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            {exportingFormat === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Ekspor PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="glass-panel p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 no-print">
        <div className="sm:col-span-2">
          <label htmlFor="rep-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Jenis Laporan
          </label>
          <select
            id="rep-type"
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className={SELECT_CLS}
          >
            {REPORT_TYPES.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-dist" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Kabupaten / Kota
          </label>
          <select
            id="rep-dist"
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Semua Kabupaten/Kota</option>
            {districts.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-road" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Ruas Jalan Nasional
          </label>
          <select
            id="rep-road"
            value={roadFilter}
            onChange={(e) => setRoadFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Semua Ruas</option>
            {roadSegments.map((rs) => (
              <option key={rs.id} value={String(rs.id)}>
                {rs.segment_number} - {rs.segment_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Kategori
          </label>
          <select
            id="rep-cat"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-cond" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Kondisi Fisik
          </label>
          <select
            id="rep-cond"
            value={conditionFilter}
            onChange={(e) => setConditionFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Semua Kondisi Fisik</option>
            {STANDARD_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-op" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Status Operasional
          </label>
          <select
            id="rep-op"
            value={operationalFilter}
            onChange={(e) => setOperationalFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Semua Status Operasional</option>
            {STANDARD_OPERATIONAL_STATUSES.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-status" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
            Status Pekerjaan
          </label>
          <select
            id="rep-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Semua Status</option>
            <option value="Menunggu">Menunggu</option>
            <option value="Dijadwalkan">Dijadwalkan</option>
            <option value="Dalam proses">Dalam proses</option>
            <option value="Selesai">Selesai</option>
            <option value="Ditunda">Ditunda</option>
            <option value="Tidak dapat dilaksanakan">Tidak dapat dilaksanakan</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="rep-from" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Dari
            </label>
            <input
              id="rep-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="glass-input w-full px-2.5 py-2 text-xs font-mono"
            />
          </div>
          <div>
            <label htmlFor="rep-to" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Sampai
            </label>
            <input
              id="rep-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="glass-input w-full px-2.5 py-2 text-xs font-mono"
            />
          </div>
        </div>
      </div>

      {/* Report Table Preview */}
      <div className="glass-panel p-6 space-y-4">
        <div className="border-b border-slate-200/70 dark:border-white/15 pb-4 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-cyan-300/80">
              Kementerian Perhubungan · Ditjen Perhubungan Darat · BPTD Kelas II Sulawesi Selatan
            </p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-1">{title}</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-300 font-mono tabular-nums">
            Total Baris Data: <span className="font-semibold text-slate-900 dark:text-white">{rows.length}</span>
          </p>
        </div>

        {rows.length === 0 ? (
          <p className="glass-subtile text-sm text-slate-500 dark:text-slate-300 py-10 text-center border-dashed">
            Tidak ada data yang sesuai dengan filter laporan saat ini.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/15">
            <table className="w-full text-sm">
              <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  {columns.map((c) => (
                    <th key={c} className="py-3 px-4">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {rows.map((row, idx) => (
                  <tr
                    key={idx}
                    className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                  >
                    {row.map((cell, ci) => (
                      <td key={ci} className="py-2.5 px-4 text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {googleSheetsVisible && (
        <GoogleSheetsModal
          open={showSheetsModal}
          onClose={() => setShowSheetsModal(false)}
          mode="export"
          title={`Sinkron Google Sheets — ${title}`}
          defaultTitle={`SIFASKES - ${title} (${new Date().toISOString().slice(0, 10)})`}
          defaultTabName="Laporan SIFASKES"
          exportValues={sheetValues}
          onExportComplete={() => {
            void recordExportAudit('Google Sheets');
          }}
        />
      )}

      <PrintPreviewModal
        spec={printSpec}
        onClose={() => setPrintSpec(null)}
        onAfterPrint={() => {
          void recordExportAudit('Cetak');
        }}
        onAfterExportPdf={() => {
          void recordExportAudit('PDF Siap Cetak');
        }}
      />
    </div>
  );
};
