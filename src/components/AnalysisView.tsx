import React, { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type { DamageRecord, FacilityRecord, MaintenanceRecord } from '../types';
import {
  buildPriorityRecommendations,
  computeConditionSummary,
  computeOperationalSummary,
} from '../utils/analyticsEngine';
import {
  APILL_SYSTEM_META,
  APILL_SYSTEM_TYPES,
  summarizeApillSystems,
} from '../utils/apillSystem';
import { useTheme } from './ui/ThemeProvider';

interface AnalysisViewProps {
  facilities: FacilityRecord[];
  damages: DamageRecord[];
  maintenance: MaintenanceRecord[];
}

export const AnalysisView: React.FC<AnalysisViewProps> = ({
  facilities,
  damages,
  maintenance,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: isDark ? 'rgba(11, 31, 58, 0.90)' : 'rgba(255, 255, 255, 0.95)',
      backdropFilter: 'blur(16px)',
      border: isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid rgba(15, 23, 42, 0.1)',
      borderRadius: '14px',
      boxShadow: isDark ? '0 12px 32px rgba(0, 0, 0, 0.45)' : '0 10px 25px -5px rgba(15, 23, 42, 0.14)',
      fontSize: '12px',
      color: isDark ? '#f8fafc' : '#0f172a',
    }),
    [isDark]
  );

  const gridStroke = isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.08)';
  const tickColor = isDark ? '#cbd5e1' : '#475569';
  const barTooltipCursor = useMemo(
    () => ({ fill: isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(37, 99, 235, 0.06)' }),
    [isDark]
  );

  const conditionSummary = useMemo(() => computeConditionSummary(facilities), [facilities]);
  const operationalSummary = useMemo(() => computeOperationalSummary(facilities), [facilities]);
  const apillSummary = useMemo(() => summarizeApillSystems(facilities), [facilities]);
  const recommendations = useMemo(
    () => buildPriorityRecommendations(facilities, damages),
    [facilities, damages]
  );

  const damageByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of damages) {
      const k = d.category_name || d.category_code || 'Lainnya';
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries()).map(([kategori, jumlah]) => ({ kategori, jumlah }));
  }, [damages]);

  const damageByDistrict = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of damages) {
      const k = d.district_name || 'Tidak tercatat';
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries()).map(([wilayah, jumlah]) => ({ wilayah, jumlah }));
  }, [damages]);

  const damageByRoad = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of damages) {
      const k = d.segment_name || 'Belum terkait ruas jalan';
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries()).map(([ruas, jumlah]) => ({ ruas, jumlah }));
  }, [damages]);

  const frequentDamages = useMemo(() => {
    const counts = new Map<number, { name: string; code: string; district: string; count: number }>();
    for (const d of damages) {
      const cur = counts.get(d.facility_id) || {
        name: d.facility_name || `Fasilitas #${d.facility_id}`,
        code: d.inventory_code || '-',
        district: d.district_name || '-',
        count: 0,
      };
      cur.count += 1;
      counts.set(d.facility_id, cur);
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [damages]);

  const unhandledDamages = useMemo(
    () => damages.filter((d) => d.follow_up_status === 'Menunggu' || d.follow_up_status === 'Ditunda'),
    [damages]
  );

  const maintenanceByMonth = useMemo(() => {
    const map = new Map<string, { bulan: string; total: number; selesai: number }>();
    for (const m of maintenance) {
      const ym = (m.start_date || m.created_at || '').slice(0, 7) || 'Tidak tercatat';
      const entry = map.get(ym) || { bulan: ym, total: 0, selesai: 0 };
      entry.total += 1;
      if (m.status === 'Selesai') entry.selesai += 1;
      map.set(ym, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.bulan.localeCompare(b.bulan));
  }, [maintenance]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Analisis & Evaluasi Kondisi Fasilitas
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Evaluasi berbasis data aktual inventarisasi, laporan kerusakan, dan tren pemeliharaan. Rekomendasi tidak dibuat apabila data belum tersedia.
        </p>
      </div>

      {/* Persentase Kondisi Fisik & Status Operasional Terpisah */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
            Persentase Kondisi Fisik (Total Terdata: {conditionSummary.total})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-4">
            {Object.entries(conditionSummary.percentages).map(([label, pct]) => (
              <div key={label}>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-300">{label}</p>
                <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">{pct}%</p>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4 pb-3 border-b border-slate-200/70 dark:border-white/15">
            Persentase Status Operasional (Total Terdata: {operationalSummary.total})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-4">
            {Object.entries(operationalSummary.percentages).map(([label, pct]) => (
              <div key={label}>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-300">{label}</p>
                <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1 tabular-nums">{pct}%</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Evaluasi Sistem Kontrol APILL: ATCS vs Otonom */}
      <section aria-label="Evaluasi Sistem Kontrol APILL" className="glass-panel p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-white/15">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Evaluasi Sistem Kontrol APILL (ATCS vs Otonom)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
              Pemisahan persimpangan kendali pusat real-time (ATCS), mandiri lokal (OTONOM), dan semi-terpusat di Sulawesi Selatan
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-blue-700 dark:text-cyan-300 shrink-0">
            Total APILL: {apillSummary.total} simpang
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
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
              <div key={sysKey} className="glass-subtile p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeClass}`}>
                    {meta.shortLabel}
                  </span>
                  <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    {pct}%
                  </span>
                </div>
                <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                  {count} <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-300">simpang</span>
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {meta.description}
                </p>
              </div>
            );
          })}
        </div>

        {apillSummary.total === 0 ? (
          <p className="glass-subtile text-xs text-slate-500 dark:text-slate-300 py-10 text-center border-dashed">
            Belum ada data persimpangan APILL untuk dievaluasi.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={apillSummary.byDistrict.slice(0, 10)} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="shortDistrict"
                    tick={{ fontSize: 10, fill: tickColor }}
                    interval={0}
                    angle={-22}
                    textAnchor="end"
                    height={56}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: tickColor }} />
                  <Bar dataKey="atcs" name="ATCS" stackId="ev" fill={APILL_SYSTEM_META.ATCS.chartColor} animationDuration={450} />
                  <Bar dataKey="otonom" name="OTONOM" stackId="ev" fill={APILL_SYSTEM_META.OTONOM.chartColor} animationDuration={450} />
                  <Bar dataKey="semiAtcs" name="SEMI ATCS" stackId="ev" fill={APILL_SYSTEM_META['SEMI ATCS'].chartColor} radius={[6, 6, 0, 0]} animationDuration={450} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="lg:col-span-5 glass-subtile p-3.5 max-h-64 overflow-y-auto">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white mb-2 pb-2 border-b border-slate-200/70 dark:border-white/15">
                Sebaran Sistem APILL per Wilayah ({apillSummary.byDistrict.length})
              </h3>
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {apillSummary.byDistrict.map((row) => (
                  <div key={row.districtId} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      {row.districtName}
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                      {row.atcs > 0 && <span className="text-cyan-700 dark:text-cyan-300">ATCS:{row.atcs}</span>}
                      {row.otonom > 0 && <span className="text-indigo-700 dark:text-indigo-300">OTO:{row.otonom}</span>}
                      {row.semiAtcs > 0 && <span className="text-teal-700 dark:text-teal-300">SEMI:{row.semiAtcs}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Kerusakan per Kategori Fasilitas
          </h2>
          {damageByCategory.length === 0 ? (
            <p className="glass-subtile text-xs text-slate-500 dark:text-slate-300 py-12 text-center border-dashed">
              Belum ada data laporan kerusakan untuk dianalisis.
            </p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={damageByCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="kategori" tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Bar dataKey="jumlah" name="Laporan Kerusakan" fill="#FB7185" radius={[6, 6, 0, 0]} animationDuration={450} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="glass-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Tren Pekerjaan Pemeliharaan Antarperiode
          </h2>
          {maintenanceByMonth.length === 0 ? (
            <p className="glass-subtile text-xs text-slate-500 dark:text-slate-300 py-12 text-center border-dashed">
              Belum ada riwayat pemeliharaan antarperiode.
            </p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={maintenanceByMonth}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={barTooltipCursor} />
                  <Bar dataKey="total" name="Total Pekerjaan" fill="#2563EB" radius={[6, 6, 0, 0]} animationDuration={450} />
                  <Bar dataKey="selesai" name="Selesai" fill="#38BDF8" radius={[6, 6, 0, 0]} animationDuration={450} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Kerusakan per Kabupaten/Kota & per Ruas Jalan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 pb-2.5 border-b border-slate-200/70 dark:border-white/15">
            Kerusakan Berdasarkan Kabupaten / Kota
          </h2>
          {damageByDistrict.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-300 py-4">Belum ada data kerusakan berdasarkan wilayah.</p>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
              {damageByDistrict.map((d) => (
                <div key={d.wilayah} className="flex justify-between py-2.5">
                  <span className="font-medium text-slate-700 dark:text-slate-200">{d.wilayah}</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-cyan-300 tabular-nums">{d.jumlah} laporan</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 pb-2.5 border-b border-slate-200/70 dark:border-white/15">
            Kerusakan Berdasarkan Ruas Jalan Nasional
          </h2>
          {damageByRoad.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-300 py-4">Belum ada data kerusakan berdasarkan ruas jalan.</p>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
              {damageByRoad.map((r) => (
                <div key={r.ruas} className="flex justify-between py-2.5">
                  <span className="font-medium text-slate-700 dark:text-slate-200">{r.ruas}</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-cyan-300 tabular-nums">{r.jumlah} laporan</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Rekomendasi Prioritas & Fasilitas Sering Rusak / Belum Ditangani */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-panel p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white pb-2.5 border-b border-slate-200/70 dark:border-white/15">
            Rekomendasi Prioritas Pemeliharaan (Berbasis Data Aktual)
          </h2>
          {recommendations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-300 py-4">
              Belum ada fasilitas bermasalah atau laporan kerusakan aktif yang memerlukan rekomendasi prioritas.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
              {recommendations.slice(0, 8).map((rec) => (
                <div key={rec.facilityId} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-blue-700 dark:text-cyan-300">{rec.inventoryCode}</span>
                    <span className="font-mono font-bold text-red-700 dark:text-rose-300">Skor {rec.score}</span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-white mt-1">
                    {rec.facilityName} · {rec.districtName}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">{rec.rationale}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel p-5 space-y-5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2.5 pb-2 border-b border-slate-200/70 dark:border-white/15">
              Fasilitas Sering Mengalami Kerusakan
            </h2>
            {frequentDamages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-300 py-2">Belum ada riwayat kerusakan berulang.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {frequentDamages.slice(0, 5).map((f) => (
                  <div key={f.code} className="flex justify-between py-2.5">
                    <span className="text-slate-700 dark:text-slate-200">
                      <span className="font-mono font-semibold text-slate-900 dark:text-cyan-300">{f.code}</span> — {f.name}
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">{f.count}x</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200/70 dark:border-white/15">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2.5">
              Kerusakan Belum Ditangani ({unhandledDamages.length})
            </h2>
            {unhandledDamages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-300">Tidak ada laporan kerusakan yang menunggu penanganan.</p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {unhandledDamages.slice(0, 5).map((d) => (
                  <div key={d.id} className="flex justify-between py-2.5">
                    <span className="text-slate-800 dark:text-slate-100">
                      <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{d.report_number}</span> · {d.facility_name}
                    </span>
                    <span className="font-semibold text-amber-700 dark:text-amber-300">{d.priority}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
