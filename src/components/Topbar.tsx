import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Bell,
  ChevronDown,
  ChevronRight,
  LogOut,
  User as UserIcon,
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  PanelLeftClose,
  PanelLeftOpen,
  KeyRound,
  Loader2,
  Sun,
  Moon,
  Search,
  Route,
  Layers,
  X,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { DamageRecord, FacilityRecord, RoadSegment, ScheduleRecord, UserAccount } from '../types';
import { ROLE_LABELS, hasPermission } from '../utils/rbac';
import { findApproachingSchedules } from '../utils/analyticsEngine';
import { NAV_BREADCRUMB_MAP, type NavSectionKey } from './Sidebar';
import { Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';
import { useTheme } from './ui/ThemeProvider';
import { apiRequest } from '../api/client';
import { AuthorizedImage } from './ui/AuthorizedImage';
import { PWAInstallButton } from './PWAInstallButton';
import { useOffline } from './OfflineContext';

interface TopbarProps {
  activeSection: NavSectionKey;
  onSelectSection: (section: NavSectionKey) => void;
  user: UserAccount;
  onLogout: () => void;
  onOpenMobile: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  schedules: ScheduleRecord[];
  damages: DamageRecord[];
  facilities: FacilityRecord[];
  roadSegments: RoadSegment[];
  onOpenOfflineQueue?: () => void;
}

interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  target: NavSectionKey;
  tone: 'warning' | 'danger' | 'info';
}

interface GlobalSearchItem {
  id: string;
  kind: 'road' | 'facility';
  title: string;
  subtitle: string;
  target: NavSectionKey;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export const Topbar: React.FC<TopbarProps> = ({
  activeSection,
  onSelectSection,
  user,
  onLogout,
  onOpenMobile,
  collapsed,
  onToggleCollapse,
  schedules,
  damages,
  facilities,
  roadSegments,
  onOpenOfflineQueue,
}) => {
  const { showToast } = useToast();
  const { theme, toggleTheme } = useTheme();
  const { isEffectivelyOffline, queueItems } = useOffline();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLDivElement | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPassword.length < 8) {
      setPwdError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setSavingPwd(true);
    try {
      await apiRequest('api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setShowPwdModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('success', 'Kata Sandi Diperbarui', 'Kata sandi akun Anda berhasil diubah.');
    } catch (err) {
      setPwdError((err as Error).message);
    } finally {
      setSavingPwd(false);
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const searchResults = useMemo<GlobalSearchItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const items: GlobalSearchItem[] = [];

    for (const f of facilities) {
      if (
        f.name.toLowerCase().includes(q) ||
        f.inventory_code.toLowerCase().includes(q) ||
        (f.segment_name || '').toLowerCase().includes(q) ||
        f.district_name.toLowerCase().includes(q)
      ) {
        items.push({
          id: `fac-${f.id}`,
          kind: 'facility',
          title: `${f.inventory_code} · ${f.name}`,
          subtitle: `${f.category_name} · ${f.district_name}`,
          target: 'facilities_all',
        });
      }
      if (items.length >= 5) break;
    }

    for (const r of roadSegments) {
      if (
        r.segment_number.toLowerCase().includes(q) ||
        r.segment_name.toLowerCase().includes(q) ||
        (r.district_name || r.district_name_raw || '').toLowerCase().includes(q)
      ) {
        items.push({
          id: `road-${r.id}`,
          kind: 'road',
          title: `${r.segment_number} — ${r.segment_name}`,
          subtitle: `${r.district_name || r.district_name_raw || 'Lintas Wilayah'} · ${r.length_km ? `${r.length_km} km` : '-'}`,
          target: 'road_segments',
        });
      }
      if (items.length >= 9) break;
    }

    return items;
  }, [searchQuery, facilities, roadSegments]);

  const notifications = useMemo<NotificationItem[]>(() => {
    const list: NotificationItem[] = [];
    const today = new Date().toISOString().slice(0, 10);
    const approaching = findApproachingSchedules(schedules, today, 7);
    if (approaching.length > 0) {
      list.push({
        id: 'sched',
        title: `${approaching.length} Jadwal Mendekati Tenggat`,
        detail: 'Pemeliharaan terjadwal dalam 7 hari ke depan.',
        target: 'schedules',
        tone: 'warning',
      });
    }

    const urgentDamages = damages.filter(
      (d) =>
        (d.priority === 'Darurat' || d.priority === 'Tinggi') &&
        d.follow_up_status !== 'Selesai'
    );
    if (urgentDamages.length > 0) {
      list.push({
        id: 'dmg',
        title: `${urgentDamages.length} Kerusakan Prioritas Tinggi/Darurat`,
        detail: 'Memerlukan penjadwalan atau tindak lanjut perbaikan.',
        target: 'damages',
        tone: 'danger',
      });
    }

    if (hasPermission(user.role, 'verify_data')) {
      const unverifiedFac = facilities.filter((f) => f.verification_status !== 'Terverifikasi');
      if (unverifiedFac.length > 0) {
        list.push({
          id: 'fac-ver',
          title: `${unverifiedFac.length} Fasilitas Menunggu Verifikasi`,
          detail: 'Tinjau dan verifikasi data inventarisasi lapangan.',
          target: 'facilities_all',
          tone: 'info',
        });
      }
      const unverifiedRoads = roadSegments.filter((r) => r.verification_status !== 'Terverifikasi');
      if (unverifiedRoads.length > 0) {
        list.push({
          id: 'road-ver',
          title: `${unverifiedRoads.length} Ruas Jalan Menunggu Verifikasi`,
          detail: 'Validasi daftar ruas jalan nasional Sulawesi Selatan.',
          target: 'road_segments',
          tone: 'info',
        });
      }
    }

    return list;
  }, [schedules, damages, facilities, roadSegments, user.role]);

  const crumb = NAV_BREADCRUMB_MAP[activeSection];

  const renderAvatar = (sizeClass: string, radiusClass: string) => {
    const fallbackNode = (
      <div
        className={`${sizeClass} ${radiusClass} bg-gradient-to-br from-[#2563EB] to-[#38BDF8] text-white text-xs font-bold flex items-center justify-center shadow-[0_0_12px_rgba(56,189,248,0.28)] shrink-0`}
      >
        {getInitials(user.full_name)}
      </div>
    );
    if (user.photo_path) {
      return (
        <AuthorizedImage
          srcPath={user.photo_path}
          alt={`Foto profil ${user.full_name}`}
          className={`${sizeClass} ${radiusClass} object-cover shrink-0 bg-slate-800 border border-sky-300/35`}
          fallback={fallbackNode}
        />
      );
    }
    return fallbackNode;
  };

  return (
    <header className="sticky top-0 z-30 glass-header px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 no-print transition-colors duration-250">
      {/* Left: Drawer/Collapse Trigger + Breadcrumb & Page Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Buka menu navigasi"
          className="lg:hidden glass-btn-secondary p-2 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Perluas sidebar' : 'Kecilkan sidebar'}
          title={collapsed ? 'Perluas sidebar' : 'Kecilkan sidebar'}
          className="hidden lg:flex glass-btn-secondary p-2 cursor-pointer"
        >
          {collapsed ? (
            <PanelLeftOpen className="w-4 h-4 text-blue-600 dark:text-sky-300" />
          ) : (
            <PanelLeftClose className="w-4 h-4 text-blue-600 dark:text-sky-300" />
          )}
        </button>

        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-300/80">
            <span className="font-medium text-slate-700 dark:text-slate-200 hidden sm:inline">
              BPTD Kelas II Sulsel
            </span>
            <ChevronRight className="w-3 h-3 text-slate-400 hidden sm:inline shrink-0" aria-hidden="true" />
            <span className="truncate">{crumb.group}</span>
            <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-blue-700 dark:text-sky-300 truncate">{crumb.label}</span>
          </nav>
          <p className="text-sm font-bold text-slate-900 dark:text-white tracking-tight truncate">
            {crumb.label}
          </p>
        </div>
      </div>

      {/* Center: Glass Search Bar */}
      <div ref={searchRef} className="relative hidden md:block flex-1 max-w-sm">
        <Search className="w-4 h-4 text-slate-400 dark:text-sky-300/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          aria-label="Pencarian cepat ruas jalan dan fasilitas"
          value={searchQuery}
          onFocus={() => setSearchOpen(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setSearchOpen(true);
          }}
          placeholder="Cari ruas jalan nasional atau kode fasilitas..."
          className="glass-input w-full pl-9 pr-8 py-1.5 text-xs"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSearchOpen(false);
            }}
            aria-label="Hapus pencarian"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {searchOpen && searchQuery.trim().length >= 2 && (
          <div
            role="listbox"
            aria-label="Hasil pencarian cepat"
            className="absolute left-0 right-0 mt-2 glass-dropdown overflow-hidden z-50 animate-dropdown-enter"
          >
            {searchResults.length === 0 ? (
              <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-300 text-center">
                Tidak ada ruas jalan atau aset yang cocok dengan "{searchQuery}".
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 max-h-72 overflow-y-auto">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(item.target);
                      setSearchOpen(false);
                      setSearchQuery('');
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 dark:hover:bg-sky-400/10 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    {item.kind === 'road' ? (
                      <Route className="w-4 h-4 text-blue-600 dark:text-sky-300 mt-0.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Layers className="w-4 h-4 text-cyan-600 dark:text-cyan-300 mt-0.5 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300/80 truncate">
                        {item.subtitle}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: PWA Install + Offline Mode + Theme Toggle + Operational Notifications + Profile Dropdown */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <PWAInstallButton />

        {onOpenOfflineQueue && (
          <button
            type="button"
            onClick={onOpenOfflineQueue}
            aria-label={`Mode pengawasan offline dan antrean (${queueItems.length} tertunda)`}
            title="Mode Pengawasan Offline & Antrean Lapangan"
            className={`relative px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 rounded-xl border transition-all cursor-pointer ${
              isEffectivelyOffline
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                : 'glass-btn-secondary'
            }`}
          >
            {isEffectivelyOffline ? (
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" aria-hidden="true" />
            ) : (
              <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
            )}
            <span className="hidden lg:inline">
              {isEffectivelyOffline ? 'Offline' : 'Lapangan'}
            </span>
            {queueItems.length > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold font-mono flex items-center justify-center">
                {queueItems.length}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          title={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          className="glass-btn-secondary p-2 cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-sky-300" aria-hidden="true" />
          ) : (
            <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
          )}
        </button>

        {/* Notifications Popover */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              setNotifOpen((v) => !v);
              setProfileOpen(false);
            }}
            aria-label={`Notifikasi operasional (${notifications.length})`}
            aria-expanded={notifOpen}
            className="relative glass-btn-secondary p-2 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-slate-700 dark:text-sky-200" aria-hidden="true" />
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-[#2563EB] to-[#38BDF8] text-white text-[10px] font-bold font-mono flex items-center justify-center ring-2 ring-white dark:ring-[#071426] shadow-[0_0_10px_rgba(56,189,248,0.5)]">
                {notifications.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div
              role="menu"
              aria-label="Daftar notifikasi operasional"
              className="absolute right-0 mt-2 w-80 glass-dropdown overflow-hidden z-50 animate-dropdown-enter"
            >
              <div className="px-4 py-3 border-b border-slate-200/70 dark:border-white/15 flex items-center justify-between bg-white/40 dark:bg-white/[0.04]">
                <p className="text-xs font-bold text-slate-900 dark:text-white">Notifikasi Operasional</p>
                <span className="text-[11px] font-mono text-slate-500 dark:text-sky-300/90">
                  {notifications.length} item
                </span>
              </div>
              {notifications.length === 0 ? (
                <div className="p-6 text-center space-y-1.5">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Semua Tugas Terkendali
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-300">
                    Tidak ada jadwal mendekati tenggat, kerusakan prioritas tinggi, atau antrean verifikasi.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200/60 dark:divide-white/10 max-h-80 overflow-y-auto">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        onSelectSection(n.target);
                        setNotifOpen(false);
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-blue-50/60 dark:hover:bg-sky-400/10 transition-colors flex items-start gap-3 cursor-pointer"
                    >
                      {n.tone === 'warning' ? (
                        <CalendarClock className="w-4 h-4 text-amber-500 dark:text-amber-300 mt-0.5 shrink-0" />
                      ) : n.tone === 'danger' ? (
                        <AlertTriangle className="w-4 h-4 text-red-500 dark:text-rose-400 mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-sky-300 mt-0.5 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5 leading-snug">
                          {n.detail}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Profile & Account Menu */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setProfileOpen((v) => !v);
              setNotifOpen(false);
            }}
            aria-label="Menu akun pengguna"
            aria-expanded={profileOpen}
            className="glass-btn-secondary flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 cursor-pointer"
          >
            {renderAvatar('w-8 h-8', 'rounded-lg')}
            <div className="text-left hidden sm:block min-w-0 max-w-[160px]">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {user.full_name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-sky-200/80 truncate">
                {ROLE_LABELS[user.role]}
              </p>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-sky-300/80 hidden sm:block" aria-hidden="true" />
          </button>

          {profileOpen && (
            <div
              role="menu"
              aria-label="Detail akun pengguna"
              className="absolute right-0 mt-2 w-64 glass-dropdown overflow-hidden z-50 animate-dropdown-enter"
            >
              <div className="px-4 py-3.5 border-b border-slate-200/70 dark:border-white/15 bg-white/40 dark:bg-white/[0.04]">
                <div className="flex items-center gap-2.5">
                  {renderAvatar('w-9 h-9', 'rounded-xl')}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {user.full_name}
                    </p>
                    <p className="text-[11px] text-blue-700 dark:text-sky-300 font-medium truncate">
                      {ROLE_LABELS[user.role]}
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-300 space-y-0.5">
                  <p className="font-mono truncate">@{user.username}</p>
                  {user.nip && <p className="font-mono truncate">NIP: {user.nip}</p>}
                  {user.email && <p className="truncate">{user.email}</p>}
                </div>
              </div>

              <div className="p-1.5 space-y-0.5">
                {hasPermission(user.role, 'manage_users') && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSection('admin_users');
                      setProfileOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-100 hover:bg-blue-50/70 dark:hover:bg-sky-400/10 rounded-xl transition-colors cursor-pointer"
                  >
                    <UserIcon className="w-3.5 h-3.5 text-blue-600 dark:text-sky-300" aria-hidden="true" />
                    <span>Kelola Pengguna & Hak Akses</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    setPwdError(null);
                    setCurrentPassword('');
                    setNewPassword('');
                    setConfirmPassword('');
                    setShowPwdModal(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-100 hover:bg-blue-50/70 dark:hover:bg-sky-400/10 rounded-xl transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-sky-300" aria-hidden="true" />
                  <span>Ubah Kata Sandi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    onLogout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-red-600 dark:text-rose-400 hover:bg-red-500/10 rounded-xl transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Keluar dari Sistem</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={showPwdModal}
        onClose={() => setShowPwdModal(false)}
        title="Ubah Kata Sandi Akun"
        subtitle={`Pembaruan kredensial mandiri untuk @${user.username}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          {pwdError && (
            <div role="alert" className="p-3 rounded-xl bg-red-500/15 border border-red-400/35 text-xs text-red-700 dark:text-red-200">
              {pwdError}
            </div>
          )}
          <div>
            <label htmlFor="pwd-current" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Kata Sandi Saat Ini *
            </label>
            <input
              id="pwd-current"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="pwd-new" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Kata Sandi Baru (Minimal 8 karakter) *
            </label>
            <input
              id="pwd-new"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="pwd-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Konfirmasi Kata Sandi Baru *
            </label>
            <input
              id="pwd-confirm"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/60 dark:border-white/10">
            <button
              type="button"
              onClick={() => setShowPwdModal(false)}
              className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingPwd}
              className="glass-btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {savingPwd && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {savingPwd ? 'Menyimpan...' : 'Simpan Kata Sandi'}
            </button>
          </div>
        </form>
      </Modal>
    </header>
  );
};
