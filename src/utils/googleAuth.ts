import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export interface GoogleUserProfile {
  name: string | null;
  email: string | null;
}

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

// Token akses OAuth dan profil disimpan ketat di memori JavaScript saja (bukan localStorage/sessionStorage).
let memoryGoogleAccessToken: string | null = null;
let memoryGoogleUser: GoogleUserProfile | null = null;
let isSigningIn = false;
let authInstance: Auth | null = null;
let authListenerBound = false;
const listeners = new Set<(user: GoogleUserProfile | null) => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener(memoryGoogleUser);
  }
}

function sanitizeEnvString(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || value === '-' || value.toLowerCase() === 'none' || value.toLowerCase() === 'null') {
    return '';
  }
  return value;
}

function hasValidFirebaseConfig(config: unknown): config is FirebaseOptions {
  if (!config || typeof config !== 'object') return false;
  const candidate = config as Record<string, unknown>;
  return (
    sanitizeEnvString(candidate.apiKey).length > 0 &&
    sanitizeEnvString(candidate.projectId).length > 0 &&
    sanitizeEnvString(candidate.appId).length > 0
  );
}

export function resolveGoogleSheetsConfigured(input: {
  envFlag?: unknown;
  firebaseOptions?: unknown;
  legacyClientId?: unknown;
}): boolean {
  const normalizedFlag = sanitizeEnvString(input.envFlag).toLowerCase();
  if (normalizedFlag === 'false' || normalizedFlag === '0' || normalizedFlag === 'no') {
    return false;
  }
  const hasFirebase = hasValidFirebaseConfig(input.firebaseOptions);
  const hasLegacyClient = sanitizeEnvString(input.legacyClientId).length > 0;
  if (normalizedFlag === 'true' || normalizedFlag === '1' || normalizedFlag === 'yes') {
    return hasFirebase || hasLegacyClient;
  }
  return hasFirebase;
}

function readEnvSafe(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    return sanitizeEnvString(env?.[key]);
  } catch {
    return '';
  }
}

export function isGoogleSheetsConfigured(): boolean {
  return resolveGoogleSheetsConfigured({
    envFlag: readEnvSafe('VITE_ENABLE_GOOGLE_SHEETS'),
    firebaseOptions: firebaseConfig,
    legacyClientId: readEnvSafe('VITE_GOOGLE_CLIENT_ID'),
  });
}

export function isGoogleSheetsAvailable(isEffectivelyOffline: boolean): boolean {
  return !isEffectivelyOffline && isGoogleSheetsConfigured();
}

export function getGoogleAccessToken(): string | null {
  return memoryGoogleAccessToken;
}

function ensureFirebaseAuth(): Auth {
  if (authInstance) return authInstance;
  if (!hasValidFirebaseConfig(firebaseConfig)) {
    throw new Error('Konfigurasi Firebase Auth belum tersedia pada firebase-applet-config.json.');
  }
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  return authInstance;
}

function createGoogleWorkspaceProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function bindAuthStateListener(): void {
  if (authListenerBound || typeof window === 'undefined' || !isGoogleSheetsConfigured()) {
    return;
  }
  if (!hasValidFirebaseConfig(firebaseConfig)) {
    return;
  }
  try {
    const auth = ensureFirebaseAuth();
    authListenerBound = true;
    onAuthStateChanged(auth, (user: User | null) => {
      if (user) {
        if (!memoryGoogleAccessToken && !isSigningIn) {
          memoryGoogleAccessToken = null;
          memoryGoogleUser = {
            name: user.displayName || user.email || 'Pengguna Google',
            email: user.email || null,
          };
          notifyListeners();
        }
      } else {
        memoryGoogleAccessToken = null;
        memoryGoogleUser = null;
        notifyListeners();
      }
    });
  } catch {
    // Abaikan jika inisialisasi auth ditunda pada lingkungan non-browser
  }
}

export function subscribeGoogleUser(
  callback: (user: GoogleUserProfile | null) => void
): () => void {
  bindAuthStateListener();
  listeners.add(callback);
  callback(memoryGoogleUser);
  return () => {
    listeners.delete(callback);
  };
}

function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Jendela masuk Google ditutup sebelum proses selesai. Silakan coba lagi.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up masuk Google diblokir oleh peramban. Izinkan pop-up untuk situs ini lalu coba lagi.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Koneksi jaringan ke layanan Google gagal. Periksa koneksi internet Anda.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Domain aplikasi belum terdaftar di Authorized Domains Firebase Authentication.';
  }
  return error instanceof Error && error.message
    ? error.message
    : 'Gagal menghubungkan akun Google.';
}

export async function signInWithGoogleForSheets(): Promise<{
  user: GoogleUserProfile;
  accessToken: string;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Tidak ada koneksi internet. Integrasi Google Sheets hanya tersedia saat online.');
  }
  if (!isGoogleSheetsConfigured()) {
    throw new Error(
      'Integrasi Google Sheets dinonaktifkan pada konfigurasi lingkungan (VITE_ENABLE_GOOGLE_SHEETS).'
    );
  }

  const auth = ensureFirebaseAuth();
  const provider = createGoogleWorkspaceProvider();

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Token akses Google Sheets tidak diterima. Pastikan izin akses Google Sheets disetujui.');
    }

    memoryGoogleAccessToken = credential.accessToken;
    memoryGoogleUser = {
      name: result.user.displayName || result.user.email || 'Pengguna Google',
      email: result.user.email || null,
    };
    notifyListeners();

    return {
      user: memoryGoogleUser,
      accessToken: memoryGoogleAccessToken,
    };
  } catch (error) {
    throw new Error(mapFirebaseAuthError(error));
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleForSheets(): Promise<void> {
  if (typeof window !== 'undefined' && authInstance) {
    try {
      await signOut(authInstance);
    } catch {
      // Tetap bersihkan token di memori jika signOut gagal
    }
  }
  memoryGoogleAccessToken = null;
  memoryGoogleUser = null;
  notifyListeners();
}
