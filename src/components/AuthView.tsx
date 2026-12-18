import React, { useState } from 'react';
import { ShieldCheck, UserCheck, AlertCircle, Eye, EyeOff, Loader2, Sun, Moon } from 'lucide-react';
import { apiRequest, setAuthToken } from '../api/client';
import type { UserAccount } from '../types';
import { useTheme } from './ui/ThemeProvider';
import sulselHighwayImg from '../assets/images/sulsel_highway_safety_1796472938809.jpg';

interface AuthViewProps {
  needsBootstrap: boolean;
  bootstrapConfigured?: boolean;
  onAuthenticated: (user: UserAccount) => void;
}

const LOGO_URL = './assets/aistudio/Logo_SIFASKES_Keselamatan_Jalan_17efa066.png';

export const AuthView: React.FC<AuthViewProps> = ({
  needsBootstrap,
  bootstrapConfigured = true,
  onAuthenticated,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [nip, setNip] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    if (!bootstrapToken.trim()) {
      setError('Token aktivasi awal (BOOTSTRAP_TOKEN) wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: UserAccount }>('api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          bootstrap_token: bootstrapToken.trim(),
          username: username.trim(),
          full_name: fullName.trim(),
          nip: nip.trim() || null,
          email: email.trim() || null,
          password,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: UserAccount }>('api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls = 'glass-input w-full px-3.5 py-2.5 text-sm';

  return (
    <div className="min-h-screen relative grid grid-cols-1 lg:grid-cols-12 text-slate-900 dark:text-slate-100 transition-colors overflow-hidden">
      {/* Ambient Midnight Navy light orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 hidden dark:block"
        style={{
          background:
            'radial-gradient(circle at 18% 20%, rgba(56, 189, 248, 0.22) 0%, transparent 42%), radial-gradient(circle at 84% 72%, rgba(37, 99, 235, 0.28) 0%, transparent 46%)',
        }}
      />

      {/* Left Institutional Visual Panel */}
      <div className="relative z-10 hidden lg:flex lg:col-span-6 flex-col justify-between bg-[#071426]/80 text-white overflow-hidden border-r border-white/15">
        <img
          src={sulselHighwayImg}
          alt="Koridor jalan nasional di Sulawesi Selatan dengan fasilitas penerangan jalan dan rambu keselamatan"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#071426]/95 via-[#0B1F3A]/82 to-[#153B63]/72" />

        <div className="relative z-10 p-10">
          <div className="inline-flex items-center gap-5 bg-white/[0.08] backdrop-blur-xl rounded-[22px] p-4 pr-6 shadow-[0_12px_36px_rgba(0,0,0,0.32)] border border-white/20">
            <img
              src={LOGO_URL}
              alt="Logo SIFASKES Keselamatan Jalan BPTD Kelas II Sulawesi Selatan"
              referrerPolicy="no-referrer"
              className="h-24 xl:h-28 w-auto object-contain shrink-0 [filter:drop-shadow(0_0_1.2px_rgba(255,255,255,0.92))_drop-shadow(0_8px_24px_rgba(56,189,248,0.36))]"
            />
            <div className="border-l border-white/20 pl-5">
              <p className="text-sm font-bold tracking-wide text-white">
                Kementerian Perhubungan
              </p>
              <p className="text-xs text-sky-200/90 mt-1">
                Ditjen Perhubungan Darat · BPTD Kelas II Sulsel
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 p-10 space-y-6 max-w-xl">
          <div className="space-y-3">
            <p className="text-xs font-semibold tracking-wider text-sky-300 uppercase">
              Enterprise Road Safety Asset Management
            </p>
            <h1
              className="text-3xl xl:text-4xl font-bold leading-tight tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              SIFASKES
            </h1>
            <p className="text-base text-slate-200/90 leading-relaxed">
              Sistem Informasi Fasilitas Keselamatan Jalan — Pemantauan Kondisi, Inventarisasi,
              dan Pemeliharaan pada Jaringan Jalan Nasional di Wilayah Kerja BPTD Kelas II Sulawesi Selatan.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-6 pt-5 border-t border-white/15 text-sm">
            <div>
              <p className="font-semibold text-white">Referensi Ruas Nasional</p>
              <p className="text-slate-300/90 text-xs mt-1 leading-relaxed">
                Integrasi daftar ruas jalan nasional BBPJN Sulawesi Selatan dan 24 Kabupaten/Kota.
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">Kendali Akses Terstruktur</p>
              <p className="text-slate-300/90 text-xs mt-1 leading-relaxed">
                Operasional terpusat berbasis server dengan tiga peran resmi: Super Admin, Admin, dan Teknisi.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="relative z-10 lg:col-span-6 flex items-center justify-center p-6 sm:p-10 lg:p-12">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
          className="glass-btn-secondary absolute top-5 right-5 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
              <span>Terang</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
              <span>Gelap</span>
            </>
          )}
        </button>

        <div className="w-full max-w-md glass-panel p-7 sm:p-9 animate-page-enter">
          <div className="mb-7">
            <div className="flex flex-col items-center">
              <img
                src={LOGO_URL}
                alt="Logo SIFASKES Keselamatan Jalan BPTD Kelas II Sulawesi Selatan"
                referrerPolicy="no-referrer"
                className="h-32 sm:h-36 w-auto max-w-full object-contain drop-shadow-[0_6px_18px_rgba(15,23,42,0.12)] dark:[filter:drop-shadow(0_0_1.4px_rgba(255,255,255,0.95))_drop-shadow(0_0_14px_rgba(186,230,253,0.42))_drop-shadow(0_12px_28px_rgba(37,99,235,0.4))]"
              />
            </div>

            {needsBootstrap && (
              <div className="space-y-2 mt-6 pt-5 border-t border-slate-200/70 dark:border-white/15">
                <div className="flex items-center gap-2.5 text-[#0A2458] dark:text-sky-300">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-sky-300" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                      Aktivasi Awal Super Admin
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-300">Inisialisasi sistem pertama kali</p>
                  </div>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
                  Belum ada akun pengguna di database. Buat akun Super Admin pertama untuk mengelola
                  konfigurasi sistem serta membuat akun Admin dan Teknisi.
                </p>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-red-500/15 border border-red-400/35 text-red-800 dark:text-red-200 text-xs sm:text-sm flex items-start gap-2.5 animate-modal-enter"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-500 dark:text-red-300" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              {!bootstrapConfigured && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-900 dark:text-amber-200 text-xs leading-relaxed"
                >
                  Variabel lingkungan <span className="font-mono font-semibold">BOOTSTRAP_TOKEN</span> belum
                  diatur pada server. Atur token tersebut terlebih dahulu sebelum mengaktifkan Super Admin.
                </div>
              )}

              <div>
                <label htmlFor="boot-token" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Token Aktivasi Server (BOOTSTRAP_TOKEN) *
                </label>
                <input
                  id="boot-token"
                  type="password"
                  required
                  value={bootstrapToken}
                  onChange={(e) => setBootstrapToken(e.target.value)}
                  placeholder="Masukkan token aktivasi dari konfigurasi server"
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="boot-fullname" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Nama Lengkap *
                </label>
                <input
                  id="boot-fullname"
                  type="text"
                  required
                  minLength={3}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama lengkap pejabat/pengelola"
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="boot-username" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Username *
                  </label>
                  <input
                    id="boot-username"
                    type="text"
                    required
                    minLength={4}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="superadmin.bptd"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="boot-nip" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    NIP (Opsional)
                  </label>
                  <input
                    id="boot-nip"
                    type="text"
                    value={nip}
                    onChange={(e) => setNip(e.target.value)}
                    placeholder="18 digit NIP"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="boot-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Email Kedinasan (Opsional)
                </label>
                <input
                  id="boot-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@dephub.go.id"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="boot-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Kata Sandi (Minimal 8 karakter) *
                </label>
                <div className="relative">
                  <input
                    id="boot-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputCls} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-sky-300 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="boot-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Konfirmasi Kata Sandi *
                </label>
                <input
                  id="boot-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputCls}
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="glass-btn-primary w-full py-2.5 px-4 text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserCheck className="w-4 h-4" aria-hidden="true" />
                )}
                {submitting ? 'Mengaktifkan Akun...' : 'Aktifkan Super Admin'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Username
                </label>
                <input
                  id="login-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className={`${inputCls} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-sky-300 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="glass-btn-primary w-full py-2.5 px-4 text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {submitting ? 'Memverifikasi...' : 'Masuk ke Aplikasi'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
