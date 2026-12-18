import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  Route,
  Layers,
  TrafficCone,
  Video,
  School,
  Signpost,
  Minus,
  PlugZap,
  Sun,
  AlertTriangle,
  Shield,
  SlidersHorizontal,
  RotateCcw,
  ArrowRight,
  Plus,
  Siren,
  Shapes,
} from 'lucide-react';
import type {
  District,
  FacilityCategory,
  FacilityRecord,
  MaintenanceRecord,
  RoadSegment,
} from '../types';
import {
  buildCategoryChartData,
  buildDistrictConditionChartData,
  buildDistrictDistribution,
  buildMaintenanceChartData,
  buildOperationalChartData,
  buildRoadDistrictChartData,
  buildRoadDistribution,
  computeConditionSummary,
  computeOperationalSummary,
  summarizeMaintenanceStatus,
} from '../utils/analyticsEngine';
import {
  STANDARD_CONDITIONS,
  STANDARD_OPERATIONAL_STATUSES,
  normalizeConditionStatus,
  normalizeOperationalStatus,
} from '../utils/inventoryValidation';
import {
  APILL_SYSTEM_META,
  APILL_SYSTEM_TYPES,
  summarizeApillSystems,
} from '../utils/apillSystem';
import { useTheme } from './ui/ThemeProvider';

interface DashboardMainProps {
  roadSegments: RoadSegment[];
  facilities: FacilityRecord[];
  maintenance: MaintenanceRecord[];
  districts: District[];
  categories: FacilityCategory[];
  onNavigate: (section: 'road_segments' | 'facilities_all' | 'facilities_apill' | 'maintenance') => void;
}

const CONDITION_COLORS = ['#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#881337', '#64748b'];

export const DashboardMain: React.FC<DashboardMainProps> = ({
  roadSegments,
  facilities,
  maintenance,
  districts,
  categories,
  onNavigate,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const gridStroke = isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.08)';
  const tickFill = isDark ? '#cbd5e1' : '#475569';
  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: isDark ? 'rgba(11, 31, 58, 0.90)' : 'rgba(255, 255, 255, 0.95)',
      backdropFilter: 'blur(16px)',
      border: `1px solid ${isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(15, 23, 42, 0.1)'}`,
      borderRadius: '14px',
      boxShadow: isDark ? '0 12px 32px rgba(0, 0, 0, 0.45)' : '0 10px 25px -5px rgba(15, 23, 42, 0.14)',
      fontSize: '12px',
      color: isDark ? '#f8fafc' : '#0f172a',
    }),
    [isDark]
  );
  const barTooltipCursor = useMemo(
    () => ({ fill: isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(37, 99, 235, 0.06)' }),
    [isDark]
  );

  const [filterDistrict, setFilterDistrict] = useState<string>('all');
  const [filterRoad, setFilterRoad] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterCondition, setFilterCondition] = useState<string>('all');
  const [filterOperational, setFilterOperational] = useState<string>('all');
  const [filterYear, setFilterYear] = useState<string>('all');
  const [filterMonth, setFilterMonth] = useState<string>('all');
  const [filterWorkStatus, setFilterWorkStatus] = useState<string>('all');

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    facilities.forEach((f) => {
      if (f.procurement_year) years.add(String(f.procurement_year));
      if (f.created_at) years.add(f.created_at.slice(0, 4));
    });
    return Array.from(years).sort().reverse();
  }, [facilities]);

  const filteredFacilities = useMemo(() => {
    return facilities.filter((f) => {
      if (filterDistrict !== 'all' && String(f.district_id) !== filterDistrict) return false;
      if (filterRoad !== 'all' && String(f.road_segment_id || '') !== filterRoad) return false;
      if (filterCategory !== 'all' && f.category_code !== filterCategory) return false;
      if (filterCondition !== 'all' && normalizeConditionStatus(f.condition_status) !== filterCondition) {
        return false;
      }
      if (
        filterOperational !== 'all' &&
        normalizeOperationalStatus(f.operational_status, f.condition_status) !== filterOperational
      ) {
        return false;
      }
      if (filterYear !== 'all') {
        const y = f.procurement_year ? String(f.procurement_year) : f.created_at.slice(0, 4);
        if (y !== filterYear) return false;
      }
      if (filterMonth !== 'all') {
        if (f.created_at.slice(5, 7) !== filterMonth) return false;
      }
      return true;
    });
  }, [
    facilities,
    filterDistrict,
    filterRoad,
    filterCategory,
    filterCondition,
    filterOperational,
    filterYear,
    filterMonth,
  ]);

  const filteredFacilityIds = useMemo(
    () => new Set(filteredFacilities.map((f) => f.id)),
    [filteredFacilities]
  );

  const filteredMaintenance = useMemo(() => {
    return maintenance.filter((m) => {
      if (filterWorkStatus !== 'all' && m.status !== filterWorkStatus) return false;
      if (
        (filterDistrict !== 'all' ||
          filterRoad !== 'all' ||
          filterCategory !== 'all' ||
          filterCondition !== 'all' ||
          filterOperational !== 'all') &&
        !filteredFacilityIds.has(m.facility_id)
      ) {
        return false;
      }
      return true;
    });
  }, [
    maintenance,
    filterWorkStatus,
    filterDistrict,
    filterRoad,
    filterCategory,
    filterCondition,
    filterOperational,
    filteredFacilityIds,
  ]);

  const conditionSummary = useMemo(() => computeConditionSummary(filteredFacilities), [filteredFacilities]);
  const operationalSummary = useMemo(
    () => computeOperationalSummary(filteredFacilities),
    [filteredFacilities]
  );
  const maintSummary = useMemo(() => summarizeMaintenanceStatus(filteredMaintenance), [filteredMaintenance]);
  const districtDist = useMemo(
    () => buildDistrictDistribution(filteredFacilities, districts),
    [filteredFacilities, districts]
  );
  const roadDist = useMemo(
    () => buildRoadDistribution(filteredFacilities, roadSegments),
    [filteredFacilities, roadSegments]
  );

  const countByCat = (code: string) =>
    filteredFacilities.filter((f) => f.category_code === code).length;

  const categoryChartData = useMemo(
    () => buildCategoryChartData(filteredFacilities, categories, false),
    [categories, filteredFacilities]
  );

  const conditionChartData = useMemo(() => {
    return [
      { name: 'Baik', value: conditionSummary.baik },
      { name: 'Rusak Ringan', value: conditionSummary.rusakRingan },
      { name: 'Rusak Sedang', value: conditionSummary.rusakSedang },
      { name: 'Rusak Berat', value: conditionSummary.rusakBerat },
      { name: 'Hilang', value: conditionSummary.hilang },
      { name: 'Belum Disurvei', value: conditionSummary.belumDisurvei },
    ].filter((d) => d.value > 0);
  }, [conditionSummary]);

  const operationalChartData = useMemo(
    () => buildOperationalChartData(operationalSummary),
    [operationalSummary]
  );

  const maintenanceChartData = useMemo(
    () => buildMaintenanceChartData(maintSummary),
    [maintSummary]
  );

  const roadDistrictChartData = useMemo(
    () => buildRoadDistrictChartData(roadSegments, districts, 12),
    [roadSegments, districts]
  );

  const districtConditionChartData = useMemo(
    () => buildDistrictConditionChartData(districtDist, 10),
    [districtDist]
  );

  const apillSummary = useMemo(
    () => summarizeApillSystems(filteredFacilities, districts),
    [filteredFacilities, districts]
  );

  const apillDistrictChartData = useMemo(
    () => apillSummary.byDistrict.slice(0, 12),
    [apillSummary]
  );

  const resetFilters = () => {
    setFilterDistrict('all');
    setFilterRoad('all');
    setFilterCategory('all');
    setFilterCondition('all');
    setFilterOperational('all');
    setFilterYear('all');
    setFilterMonth('all');
    setFilterWorkStatus('all');
  };

  const kpiCards = [
    { label: 'Ruas Jalan Nasional', value: roadSegments.length, icon: Route },
    { label: 'Total Aset Terdata', value: filteredFacilities.length, icon: Layers },
    { label: 'Rambu Lalu Lintas', value: countByCat('RAMBU'), icon: Signpost },
    { label: 'Marka Jalan', value: countByCat('MARKA'), icon: Minus },
    { label: 'APILL', value: countByCat('APILL'), icon: TrafficCone },
    { label: 'PJU Konvensional', value: countByCat('PJU_PLN'), icon: PlugZap },
    { label: 'PJU Tenaga Surya', value: countByCat('PJU_SOLAR'), icon: Sun },
    { label: 'Warning Light PLN', value: countByCat('WARNING_LIGHT_PLN'), icon: AlertTriangle },
    { label: 'Warning Light Surya', value: countByCat('WARNING_LIGHT_SOLAR'), icon: Sun },
    { label: 'Pengaman Jalan', value: countByCat('GUARDRAIL'), icon: Shield },
    { label: 'ZoSS', value: countByCat('ZOSS'), icon: School },
    { label: 'CCTV Lalu Lintas', value: countByCat('CCTV'), icon: Video },
    { label: 'Lokasi Rawan Kecelakaan', value: countByCat('LRK'), icon: Siren },
    { label: 'Fasilitas Lainnya', value: countByCat('LAINNYA'), icon: Shapes },
  ];

  const cardCls = 'glass-panel';
  const selectCls = 'glass-input w-full px-3 py-2 text-xs sm:text-sm';

  return (
    <div className="space-y-6">
      {/* Header Hero Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Dashboard Utama SIFASKES Sulawesi Selatan
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Rekapitulasi {categories.length} kategori perlengkapan keselamatan jalan, analisis grafik kondisi fisik, status operasional, dan pemeliharaan BPTD Kelas II Sulawesi Selatan.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('road_segments')}
            className="glass-btn-secondary px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Route className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
            <span>Ruas Jalan</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('facilities_all')}
            className="glass-btn-primary px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Kelola Inventarisasi</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <section aria-label="Filter dashboard" className={`${cardCls} p-5`}>
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Filter Data Rekapitulasi</h2>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:text-blue-800 dark:hover:text-cyan-200 px-2.5 py-1.5 rounded-lg hover:bg-blue-50/80 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset Filter
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label htmlFor="f-district" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Kabupaten/Kota
            </label>
            <select
              id="f-district"
              value={filterDistrict}
              onChange={(e) => setFilterDistrict(e.target.value)}
              className={selectCls}
            >
              <option value="all">Semua 24 Kabupaten/Kota</option>
              {districts.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-road" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Ruas Jalan Nasional Sulsel
            </label>
            <select
              id="f-road"
              value={filterRoad}
              onChange={(e) => setFilterRoad(e.target.value)}
              className={selectCls}
            >
              <option value="all">Semua Ruas Jalan</option>
              {roadSegments.map((rs) => (
                <option key={rs.id} value={String(rs.id)}>
                  {rs.segment_number} - {rs.segment_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-category" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Kategori Perlengkapan
            </label>
            <select
              id="f-category"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className={selectCls}
            >
              <option value="all">Semua {categories.length} Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-cond" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Kondisi Fisik
            </label>
            <select
              id="f-cond"
              value={filterCondition}
              onChange={(e) => setFilterCondition(e.target.value)}
              className={selectCls}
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
            <label htmlFor="f-opstatus" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Status Operasional
            </label>
            <select
              id="f-opstatus"
              value={filterOperational}
              onChange={(e) => setFilterOperational(e.target.value)}
              className={selectCls}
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
            <label htmlFor="f-year" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Tahun Pengadaan
            </label>
            <select
              id="f-year"
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className={selectCls}
            >
              <option value="all">Semua Tahun</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-month" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Bulan Pendataan
            </label>
            <select
              id="f-month"
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className={selectCls}
            >
              <option value="all">Semua Bulan</option>
              {[
                ['01', 'Januari'],
                ['02', 'Februari'],
                ['03', 'Maret'],
                ['04', 'April'],
                ['05', 'Mei'],
                ['06', 'Juni'],
                ['07', 'Juli'],
                ['08', 'Agustus'],
                ['09', 'September'],
                ['10', 'Oktober'],
                ['11', 'November'],
                ['12', 'Desember'],
              ].map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="f-workstatus" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Status Pekerjaan
            </label>
            <select
              id="f-workstatus"
              value={filterWorkStatus}
              onChange={(e) => setFilterWorkStatus(e.target.value)}
              className={selectCls}
            >
              <option value="all">Semua Status Pekerjaan</option>
              <option value="Menunggu">Menunggu</option>
              <option value="Dijadwalkan">Dijadwalkan</option>
              <option value="Dalam proses">Dalam proses</option>
              <option value="Selesai">Selesai</option>
              <option value="Ditunda">Ditunda</option>
              <option value="Tidak dapat dilaksanakan">Tidak dapat dilaksanakan</option>
            </select>
          </div>
        </div>
      </section>

      {/* Primary 15 KPI Cards (13 Categories + Roads + Total) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="glass-stat-card p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300 leading-snug">{kpi.label}</p>
                <div className="w-8 h-8 rounded-xl bg-blue-50/90 text-blue-700 border border-blue-200/70 dark:bg-sky-400/15 dark:text-cyan-300 dark:border-sky-300/25 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-2.5 tabular-nums">
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Separated Condition, Operational & Maintenance Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${cardCls} p-5`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
            Rekapitulasi Kondisi Fisik
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-4">
            {[
              { label: 'Baik', value: conditionSummary.baik, tone: 'text-emerald-700 dark:text-emerald-300' },
              { label: 'Rusak Ringan', value: conditionSummary.rusakRingan, tone: 'text-amber-700 dark:text-amber-300' },
              { label: 'Rusak Sedang', value: conditionSummary.rusakSedang, tone: 'text-orange-700 dark:text-orange-300' },
              { label: 'Rusak Berat', value: conditionSummary.rusakBerat, tone: 'text-red-700 dark:text-rose-300' },
              { label: 'Hilang', value: conditionSummary.hilang, tone: 'text-rose-900 dark:text-rose-200' },
              { label: 'Belum Disurvei', value: conditionSummary.belumDisurvei, tone: 'text-slate-600 dark:text-slate-300' },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-300">{item.label}</p>
                <p className={`text-2xl font-bold font-mono mt-1 tabular-nums ${item.tone}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className={`${cardCls} p-5`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
            Rekapitulasi Status Operasional
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-4">
            {[
              { label: 'Berfungsi Normal', value: operationalSummary.berfungsiNormal, tone: 'text-emerald-700 dark:text-emerald-300' },
              { label: 'Berfungsi Sebagian', value: operationalSummary.berfungsiSebagian, tone: 'text-amber-700 dark:text-amber-300' },
              { label: 'Tidak Berfungsi', value: operationalSummary.tidakBerfungsi, tone: 'text-red-700 dark:text-rose-300' },
              { label: 'Dalam Perbaikan', value: operationalSummary.dalamPerbaikan, tone: 'text-blue-700 dark:text-cyan-300' },
              { label: 'Belum Dioperasikan', value: operationalSummary.belumDioperasikan, tone: 'text-slate-600 dark:text-slate-300' },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-300">{item.label}</p>
                <p className={`text-2xl font-bold font-mono mt-1 tabular-nums ${item.tone}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className={`${cardCls} p-5`}>
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Pekerjaan Pemeliharaan</h2>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:text-blue-800 dark:hover:text-cyan-200 cursor-pointer whitespace-nowrap"
            >
              <span>Lihat</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-y-4 gap-x-4">
            {[
              { label: 'Total Pekerjaan', value: maintSummary.total, tone: 'text-slate-900 dark:text-white' },
              { label: 'Selesai', value: maintSummary.selesai, tone: 'text-emerald-700 dark:text-emerald-300' },
              { label: 'Dalam Proses', value: maintSummary.dalamProses, tone: 'text-blue-700 dark:text-cyan-300' },
              { label: 'Tertunda / Menunggu', value: maintSummary.ditunda + maintSummary.menunggu, tone: 'text-amber-700 dark:text-amber-300' },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-300">{item.label}</p>
                <p className={`text-2xl font-bold font-mono mt-1 tabular-nums ${item.tone}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Analytics Charts Row 1: Category & Physical Condition */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-7 ${cardCls} p-5`}>
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Grafik Distribusi Fasilitas per Kategori
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                Perbandingan jumlah lokasi aset pada {categories.length} kategori keselamatan jalan
              </p>
            </div>
          </div>
          {categoryChartData.length === 0 ? (
            <div className="glass-subtile h-64 flex flex-col items-center justify-center text-center border-dashed p-6">
              <p className="text-sm font-semibold text-slate-800 dark:text-white">
                Belum ada data fasilitas tercatat
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 max-w-sm leading-relaxed">
                Tambahkan aset keselamatan jalan pada menu Inventarisasi untuk melihat sebaran kategori.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
                <button
                  type="button"
                  onClick={() => onNavigate('facilities_all')}
                  className="glass-btn-primary px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Tambah Inventarisasi
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('road_segments')}
                  className="glass-btn-secondary px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Lihat Ruas Jalan Sulsel
                </button>
              </div>
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: tickFill }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickFill }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: tickFill }} />
                  <Bar
                    dataKey="baik"
                    name="Kondisi Baik"
                    stackId="cond"
                    fill="#38BDF8"
                    radius={[0, 0, 0, 0]}
                    animationDuration={450}
                  />
                  <Bar
                    dataKey="rusak"
                    name="Rusak / Hilang"
                    stackId="cond"
                    fill="#FB7185"
                    radius={[6, 6, 0, 0]}
                    animationDuration={450}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className={`lg:col-span-5 ${cardCls} p-5`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            Grafik Proporsi Kondisi Fisik
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-300 mb-3">
            Komposisi status fisik fasilitas terinventarisasi
          </p>
          {conditionChartData.length === 0 ? (
            <div className="glass-subtile h-64 flex items-center justify-center border-dashed text-xs text-slate-500 dark:text-slate-300">
              Belum ada data kondisi fisik untuk ditampilkan.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={conditionChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                    animationDuration={450}
                  >
                    {conditionChartData.map((_, idx) => (
                      <Cell key={idx} fill={CONDITION_COLORS[idx % CONDITION_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Legend wrapperStyle={{ fontSize: '12px', color: tickFill }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Analytics Charts Row 2: Operational Status & Maintenance Workflow */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${cardCls} p-5`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            Grafik Status Operasional Fasilitas
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-300 mb-4">
            Kinerja keberfungsian perangkat keselamatan jalan di lapangan
          </p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={operationalChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: tickFill }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickFill }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                <Bar dataKey="jumlah" name="Jumlah Aset" radius={[6, 6, 0, 0]} animationDuration={450}>
                  {operationalChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${cardCls} p-5`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Grafik Status Pekerjaan Pemeliharaan
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:underline cursor-pointer"
            >
              Detail
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-300 mb-4">
            Sebaran progres perbaikan, penggantian komponen, dan pemeliharaan berkala
          </p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={maintenanceChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: tickFill }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickFill }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                <Bar dataKey="jumlah" name="Jumlah Pekerjaan" radius={[6, 6, 0, 0]} animationDuration={450}>
                  {maintenanceChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Analytics Row 2B: APILL Control System Comparison (ATCS vs OTONOM) */}
      <section aria-label="Analisis Sistem Kontrol APILL" className={`${cardCls} p-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Analisis Sistem Kontrol APILL (ATCS vs Otonom)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
              Perbandingan persimpangan bersinyal berbasis kendali terpusat (ATCS), mandiri lokal (OTONOM), dan semi-terpusat
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('facilities_apill')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:text-blue-800 dark:hover:text-cyan-200 whitespace-nowrap cursor-pointer shrink-0"
          >
            <span>Kelola Modul APILL ({apillSummary.total})</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
          {APILL_SYSTEM_TYPES.map((sysKey) => {
            const meta = APILL_SYSTEM_META[sysKey];
            const count =
              sysKey === 'ATCS'
                ? apillSummary.atcs
                : sysKey === 'OTONOM'
                ? apillSummary.otonom
                : apillSummary.semiAtcs;
            const pct = apillSummary.total > 0 ? Math.round((count / apillSummary.total) * 100) : 0;
            return (
              <div key={sysKey} className="glass-subtile p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeClass}`}>
                    {meta.shortLabel}
                  </span>
                  <span className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-300 tabular-nums">
                    {pct}%
                  </span>
                </div>
                <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  {count}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5 line-clamp-1">
                  {meta.label}
                </p>
              </div>
            );
          })}
        </div>

        {apillDistrictChartData.length === 0 ? (
          <div className="glass-subtile h-56 flex items-center justify-center border-dashed text-xs text-slate-500 dark:text-slate-300">
            Belum ada data persimpangan APILL yang sesuai dengan filter aktif.
          </div>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={apillDistrictChartData} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="shortDistrict"
                  tick={{ fontSize: 10, fill: tickFill }}
                  interval={0}
                  angle={-22}
                  textAnchor="end"
                  height={56}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickFill }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                <Legend wrapperStyle={{ fontSize: '11px', color: tickFill }} />
                <Bar
                  dataKey="atcs"
                  name="ATCS (Terpusat)"
                  stackId="apill"
                  fill={APILL_SYSTEM_META.ATCS.chartColor}
                  animationDuration={450}
                />
                <Bar
                  dataKey="otonom"
                  name="OTONOM (Mandiri)"
                  stackId="apill"
                  fill={APILL_SYSTEM_META.OTONOM.chartColor}
                  animationDuration={450}
                />
                <Bar
                  dataKey="semiAtcs"
                  name="SEMI ATCS"
                  stackId="apill"
                  fill={APILL_SYSTEM_META['SEMI ATCS'].chartColor}
                  radius={[6, 6, 0, 0]}
                  animationDuration={450}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Analytics Charts Row 3: Sulsel National Road Network Coverage & District Asset Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${districtConditionChartData.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'} ${cardCls} p-5`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Grafik Jaringan Ruas Jalan Nasional Sulsel per Kabupaten/Kota (km)
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('road_segments')}
              className="text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              Kelola Ruas ({roadSegments.length})
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-300 mb-4">
            Panjang total jaringan ruas jalan nasional terdata per wilayah administratif (12 wilayah terpanjang)
          </p>
          {roadDistrictChartData.length === 0 ? (
            <div className="glass-subtile h-60 flex items-center justify-center border-dashed text-xs text-slate-500 dark:text-slate-300">
              Belum ada data panjang ruas jalan nasional.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={roadDistrictChartData} margin={{ top: 8, right: 12, left: 24, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="district"
                    tick={{ fontSize: 10, fill: tickFill }}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                    height={54}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 11, fill: tickFill }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: tickFill }} />
                  <Bar
                    dataKey="totalKm"
                    name="Panjang Ruas (km)"
                    fill="#2563EB"
                    radius={[6, 6, 0, 0]}
                    animationDuration={450}
                  />
                  <Bar
                    dataKey="segmentCount"
                    name="Jumlah Ruas"
                    fill="#38BDF8"
                    radius={[6, 6, 0, 0]}
                    animationDuration={450}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {districtConditionChartData.length > 0 && (
          <div className={`lg:col-span-5 ${cardCls} p-5`}>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
              Kondisi Aset per Kabupaten/Kota
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-300 mb-4">
              Perbandingan fasilitas kondisi baik vs rusak pada wilayah aktif
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={districtConditionChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="district"
                    tick={{ fontSize: 10, fill: tickFill }}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                    height={54}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickFill }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: tickFill }} />
                  <Bar dataKey="baik" name="Baik" stackId="dc" fill="#38BDF8" animationDuration={450} />
                  <Bar dataKey="rusak" name="Rusak/Hilang" stackId="dc" fill="#FB7185" radius={[6, 6, 0, 0]} animationDuration={450} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* Distribusi per Kabupaten/Kota & Jumlah Aset per Ruas Jalan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${cardCls} p-5`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 pb-2.5 border-b border-slate-200/70 dark:border-white/15">
            Distribusi Aset per Kabupaten / Kota ({districtDist.length})
          </h2>
          {districtDist.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-300 py-8 text-center">
              Belum ada data distribusi aset per kabupaten/kota.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
              {districtDist.map((row) => (
                <div key={String(row.id)} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{row.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-300">
                      Baik: {row.baikCount} · Rusak/Hilang: {row.damagedCount}
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="font-bold text-[#0A2458] dark:text-cyan-300">{row.assetCount} lokasi</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-300">{row.unitCount} unit</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`${cardCls} p-5`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 pb-2.5 border-b border-slate-200/70 dark:border-white/15">
            Jumlah Aset per Ruas Jalan Nasional ({roadDist.length})
          </h2>
          {roadDist.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-300 py-8 text-center">
              Belum ada data aset yang terhubung ke ruas jalan.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
              {roadDist.map((row) => (
                <div key={String(row.id)} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{row.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-300 truncate">{row.sublabel}</p>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <p className="font-bold text-[#0A2458] dark:text-cyan-300">{row.assetCount} aset</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-300">{row.unitCount} unit</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
