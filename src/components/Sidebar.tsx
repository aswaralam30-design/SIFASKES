import React from 'react';
import {
  LayoutDashboard,
  Map as MapIcon,
  Route,
  Database,
  ClipboardList,
  TrafficCone,
  Video,
  School,
  PlugZap,
  Sun,
  ClipboardCheck,
  AlertTriangle,
  Wrench,
  CalendarClock,
  BarChart3,
  FileSpreadsheet,
  FolderOpen,
  Users,
  Shield,
  ShieldCheck,
  HardDrive,
  LogOut,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { UserAccount } from '../types';
import { AuthorizedImage } from './ui/AuthorizedImage';
import { ROLE_LABELS, hasPermission } from '../utils/rbac';

export type NavSectionKey =
  | 'dashboard_main'
  | 'road_segments'
  | 'master_reference'
  | 'facilities_all'
  | 'facilities_apill'
  | 'facilities_cctv'
  | 'facilities_zoss'
  | 'facilities_pju_pln'
  | 'facilities_pju_solar'
  | 'inspections'
  | 'damages'
  | 'maintenance'
  | 'schedules'
  | 'map'
  | 'analysis'
  | 'data_quality'
  | 'reports'
  | 'media'
  | 'admin_users'
  | 'admin_audit'
  | 'admin_backup';

interface SidebarProps {
  activeSection: NavSectionKey;
  onSelectSection: (key: NavSectionKey) => void;
  user: UserAccount;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

interface NavGroup {
  label: string;
  items: Array<{
    key: NavSectionKey;
    label: string;
    icon: React.FC<{ className?: string }>;
    visible: boolean;
  }>;
}

const LOGO_URL = './assets/aistudio/Logo_SIFASKES_Keselamatan_Jalan_17efa066.png';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export const NAV_BREADCRUMB_MAP: Record<NavSectionKey, { group: string; label: string }> = {
  dashboard_main: { group: 'Ringkasan', label: 'Dashboard Utama' },
  map: { group: 'Ringkasan', label: 'Peta Digital Fasilitas' },
  road_segments: { group: 'Jaringan Jalan Nasional', label: 'Ruas Jalan Nasional Sulsel' },
  master_reference: { group: 'Jaringan Jalan Nasional', label: 'Wilayah & Kewenangan Aset' },
  facilities_all: { group: 'Inventarisasi Fasilitas', label: 'Inventarisasi Umum' },
  facilities_apill: { group: 'Inventarisasi Fasilitas', label: 'Modul APILL' },
  facilities_cctv: { group: 'Inventarisasi Fasilitas', label: 'Modul CCTV Lalu Lintas' },
  facilities_zoss: { group: 'Inventarisasi Fasilitas', label: 'Modul ZoSS' },
  facilities_pju_pln: { group: 'Inventarisasi Fasilitas', label: 'PJU Konvensional (PLN)' },
  facilities_pju_solar: { group: 'Inventarisasi Fasilitas', label: 'PJU Tenaga Surya' },
  inspections: { group: 'Operasional Lapangan', label: 'Pemeriksaan Kondisi' },
  damages: { group: 'Operasional Lapangan', label: 'Kerusakan & Rekomendasi' },
  maintenance: { group: 'Operasional Lapangan', label: 'Perbaikan & Pemeliharaan' },
  schedules: { group: 'Operasional Lapangan', label: 'Jadwal Pemeliharaan' },
  analysis: { group: 'Evaluasi & Laporan', label: 'Analisis & Evaluasi' },
  data_quality: { group: 'Evaluasi & Laporan', label: 'Kualitas Data' },
  reports: { group: 'Evaluasi & Laporan', label: 'Laporan PDF & Excel' },
  media: { group: 'Evaluasi & Laporan', label: 'Foto & Dokumen' },
  admin_users: { group: 'Administrasi Sistem', label: 'Pengguna & Hak Akses' },
  admin_audit: { group: 'Administrasi Sistem', label: 'Riwayat Aktivitas Audit' },
  admin_backup: { group: 'Administrasi Sistem', label: 'Backup, Pemulihan & XAMPP' },
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  user,
  onLogout,
  mobileOpen,
  onCloseMobile,
  collapsed,
  onToggleCollapse,
}) => {
  const groups: NavGroup[] = [
    {
      label: 'Ringkasan',
      items: [
        { key: 'dashboard_main', label: 'Dashboard Utama', icon: LayoutDashboard, visible: true },
        { key: 'map', label: 'Peta Digital', icon: MapIcon, visible: true },
      ],
    },
    {
      label: 'Jaringan Jalan Nasional',
      items: [
        { key: 'road_segments', label: 'Ruas Jalan Nasional', icon: Route, visible: true },
        { key: 'master_reference', label: 'Wilayah & Kewenangan', icon: Database, visible: true },
      ],
    },
    {
      label: 'Inventarisasi Fasilitas',
      items: [
        { key: 'facilities_all', label: 'Inventarisasi Umum', icon: ClipboardList, visible: true },
        { key: 'facilities_apill', label: 'Modul APILL', icon: TrafficCone, visible: true },
        { key: 'facilities_cctv', label: 'Modul CCTV Lalu Lintas', icon: Video, visible: true },
        { key: 'facilities_zoss', label: 'Modul ZoSS', icon: School, visible: true },
        { key: 'facilities_pju_pln', label: 'PJU Konvensional (PLN)', icon: PlugZap, visible: true },
        { key: 'facilities_pju_solar', label: 'PJU Tenaga Surya', icon: Sun, visible: true },
      ],
    },
    {
      label: 'Operasional Lapangan',
      items: [
        { key: 'inspections', label: 'Pemeriksaan Kondisi', icon: ClipboardCheck, visible: true },
        { key: 'damages', label: 'Kerusakan & Rekomendasi', icon: AlertTriangle, visible: true },
        { key: 'maintenance', label: 'Perbaikan & Pemeliharaan', icon: Wrench, visible: true },
        { key: 'schedules', label: 'Jadwal Pemeliharaan', icon: CalendarClock, visible: true },
      ],
    },
    {
      label: 'Evaluasi & Laporan',
      items: [
        { key: 'analysis', label: 'Analisis & Evaluasi', icon: BarChart3, visible: true },
        { key: 'data_quality', label: 'Kualitas Data', icon: ShieldCheck, visible: true },
        { key: 'reports', label: 'Laporan PDF & Excel', icon: FileSpreadsheet, visible: true },
        { key: 'media', label: 'Foto & Dokumen', icon: FolderOpen, visible: true },
      ],
    },
    {
      label: 'Administrasi Sistem',
      items: [
        {
          key: 'admin_users',
          label: 'Pengguna & Hak Akses',
          icon: Users,
          visible: hasPermission(user.role, 'manage_users'),
        },
        {
          key: 'admin_audit',
          label: 'Riwayat Aktivitas Audit',
          icon: Shield,
          visible: hasPermission(user.role, 'view_audit_logs'),
        },
        {
          key: 'admin_backup',
          label: 'Backup, Pemulihan & XAMPP',
          icon: HardDrive,
          visible: hasPermission(user.role, 'manage_config_backup'),
        },
      ],
    },
  ];

  const renderNavBody = (isCollapsed: boolean, isMobile = false) => (
    <div
      className={`flex flex-col h-full text-slate-900 dark:text-slate-100 select-none ${
        isMobile ? 'glass-sidebar-mobile' : 'glass-sidebar'
      }`}
    >
      {/* Brand Header with SIFASKES Logo */}
      <div
        className={`px-4 py-3.5 border-b border-slate-200/70 dark:border-white/15 flex items-center ${
          isCollapsed ? 'justify-center' : 'justify-between gap-2.5'
        }`}
      >
        <div className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'justify-center' : ''}`}>
          <img
            src={LOGO_URL}
            alt="Logo SIFASKES BPTD Kelas II Sulawesi Selatan"
            referrerPolicy="no-referrer"
            className={`${
              isCollapsed ? 'h-10 w-10' : 'h-12 w-auto max-w-[92px]'
            } object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(15,23,42,0.12)] dark:[filter:drop-shadow(0_0_1px_rgba(255,255,255,0.95))_drop-shadow(0_4px_14px_rgba(56,189,248,0.38))]`}
          />
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
                SIFASKES
              </p>
              <p className="text-[11px] text-sky-700 dark:text-sky-300/90 font-medium truncate">
                BPTD Kelas II Sulsel
              </p>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu navigasi"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/50 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          !isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Kecilkan sidebar"
              aria-label="Kecilkan sidebar navigasi"
              className="hidden lg:flex p-1.5 rounded-lg text-slate-500 dark:text-sky-200/80 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/50 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {isCollapsed && !isMobile && (
        <div className="px-2 pt-2.5 flex justify-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Perluas sidebar"
            aria-label="Perluas sidebar navigasi"
            className="p-1.5 rounded-lg text-slate-500 dark:text-sky-200/80 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/50 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Groups */}
      <nav aria-label="Menu utama aplikasi" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => {
          const visibleItems = grp.items.filter((i) => i.visible);
          if (visibleItems.length === 0) return null;
          return (
            <div key={grp.label}>
              {!isCollapsed ? (
                <p className="px-3 mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-sky-200/60">
                  {grp.label}
                </p>
              ) : (
                <div className="mx-2 mb-2 border-t border-slate-200/70 dark:border-white/10" />
              )}
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={isCollapsed ? item.label : undefined}
                      aria-label={isCollapsed ? item.label : undefined}
                      onClick={() => {
                        onSelectSection(item.key);
                        onCloseMobile();
                      }}
                      className={`group relative w-full flex items-center ${
                        isCollapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'
                      } rounded-xl text-[13px] font-medium transition-all duration-250 text-left whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-[#2563EB]/90 to-[#38BDF8]/80 dark:from-[#2563EB]/45 dark:to-[#38BDF8]/30 text-white border border-sky-300/45 shadow-[0_4px_20px_rgba(56,189,248,0.24)]'
                          : 'text-slate-700 dark:text-slate-200/90 border border-transparent hover:bg-blue-50/70 dark:hover:bg-sky-400/10 hover:text-blue-900 dark:hover:text-white hover:border-blue-200/60 dark:hover:border-sky-300/20 dark:hover:shadow-[0_0_16px_rgba(56,189,248,0.14)]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 transition-all duration-250 ${
                          active
                            ? 'text-white drop-shadow-[0_0_6px_rgba(186,230,253,0.7)]'
                            : 'text-blue-600 dark:text-sky-300/85 group-hover:text-blue-700 dark:group-hover:text-cyan-300'
                        }`}
                        aria-hidden="true"
                      />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom User & Logout Panel */}
      <div className="p-3 border-t border-slate-200/70 dark:border-white/15 bg-white/30 dark:bg-white/[0.03] space-y-2.5">
        <div className={`flex items-center gap-2.5 px-1 ${isCollapsed ? 'justify-center' : ''}`}>
          {user.photo_path ? (
            <AuthorizedImage
              srcPath={user.photo_path}
              alt={`Foto ${user.full_name}`}
              className="w-8 h-8 rounded-lg object-cover ring-1 ring-sky-300/40 shrink-0 bg-slate-800"
              fallback={
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#38BDF8] text-white text-xs font-bold flex items-center justify-center ring-1 ring-white/30 shadow-[0_0_12px_rgba(56,189,248,0.28)] shrink-0">
                  {getInitials(user.full_name)}
                </div>
              }
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#38BDF8] text-white text-xs font-bold flex items-center justify-center ring-1 ring-white/30 shadow-[0_0_12px_rgba(56,189,248,0.28)] shrink-0">
              {getInitials(user.full_name)}
            </div>
          )}
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{user.full_name}</p>
              <p className="text-[11px] text-slate-500 dark:text-sky-200/75 truncate">
                {ROLE_LABELS[user.role]} · @{user.username}
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onLogout}
          title={isCollapsed ? 'Keluar dari Sistem' : undefined}
          aria-label="Keluar dari Sistem"
          className={`w-full flex items-center justify-center gap-2 ${
            isCollapsed ? 'p-2' : 'px-3 py-2'
          } glass-btn-secondary text-xs font-medium cursor-pointer`}
        >
          <LogOut className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-300" aria-hidden="true" />
          {!isCollapsed && <span>Keluar dari Sistem</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 z-20 transition-all duration-250 no-print ${
          collapsed ? 'w-[78px]' : 'w-[264px]'
        }`}
      >
        {renderNavBody(collapsed, false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 h-full shadow-2xl animate-modal-enter">
            {renderNavBody(false, true)}
          </div>
          <button
            type="button"
            aria-label="Tutup latar menu"
            onClick={onCloseMobile}
            className="flex-1 bg-[#030a16]/65 backdrop-blur-xs"
          />
        </div>
      )}
    </>
  );
};
