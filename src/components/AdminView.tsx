import React, { useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Upload,
  Download,
  RotateCcw,
  ShieldAlert,
  Server,
  Search,
  Loader2,
  CheckCircle2,
  XCircle,
  Camera,
  Pencil,
  Trash2,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile, getAuthToken, resolveAppPath } from '../api/client';
import type {
  AuditLogRecord,
  DocumentRecord,
  FacilityRecord,
  PhotoRecord,
  UserAccount,
  UserRole,
} from '../types';
import { ALLOWED_ROLES, ROLE_LABELS } from '../utils/rbac';
import { AuthorizedImage } from './ui/AuthorizedImage';
import { ConfirmDialog, Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

interface AdminViewProps {
  mode: 'admin_users' | 'media' | 'admin_audit' | 'admin_backup';
  currentUser: UserAccount;
  users: UserAccount[];
  facilities: FacilityRecord[];
  photos: PhotoRecord[];
  documents: DocumentRecord[];
  auditLogs: AuditLogRecord[];
  backups: Array<Record<string, unknown>>;
  onRefresh: () => Promise<void>;
}

const INPUT_CLS = 'glass-input w-full px-3 py-2 text-sm';

function getInitials(name: string): string {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase() || 'U'
  );
}

export const AdminView: React.FC<AdminViewProps> = ({
  mode,
  currentUser,
  users,
  facilities,
  photos,
  documents,
  auditLogs,
  backups,
  onRefresh,
}) => {
  const { showToast } = useToast();

  // Create user modal states
  const [showUserModal, setShowUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newNip, setNewNip] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('admin');
  const [newPassword, setNewPassword] = useState('');
  const [newPhotoFile, setNewPhotoFile] = useState<File | null>(null);
  const [newPhotoPreview, setNewPhotoPreview] = useState<string | null>(null);
  const [userError, setUserError] = useState<string | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<number | null>(null);

  // Edit user & photo modal states
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editNip, setEditNip] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('admin');
  const [editPassword, setEditPassword] = useState('');
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);
  const [editPhotoPreview, setEditPhotoPreview] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEditUser, setSavingEditUser] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);

  // Media upload states
  const [uploadKind, setUploadKind] = useState<'photo' | 'document'>('photo');
  const [entityId, setEntityId] = useState(String(facilities[0]?.id || '1'));
  const [photoCategory, setPhotoCategory] = useState('Kondisi Lapangan');
  const [captionOrTitle, setCaptionOrTitle] = useState('');
  const [takenDate, setTakenDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Audit search filter
  const [auditSearch, setAuditSearch] = useState('');

  // Backup states
  const [backupType, setBackupType] = useState('Paket Lengkap');
  const [storageNote, setStorageNote] = useState('Disimpan ke media penyimpanan eksternal kantor');
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [pendingRestoreBundle, setPendingRestoreBundle] = useState<{
    fileName: string;
    bundle: unknown;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!newPhotoFile) {
      setNewPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(newPhotoFile);
    setNewPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [newPhotoFile]);

  useEffect(() => {
    if (!editPhotoFile) {
      setEditPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(editPhotoFile);
    setEditPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [editPhotoFile]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        (log.username || '').toLowerCase().includes(q) ||
        log.activity_type.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const uploadUserPhoto = async (userId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    await apiRequest(`api/users/${userId}/photo`, {
      method: 'POST',
      body: fd,
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    setSavingUser(true);
    try {
      const res = await apiRequest<{ id: number }>('api/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername.trim(),
          full_name: newFullName.trim(),
          nip: newNip.trim() || null,
          email: newEmail.trim() || null,
          role: newRole,
          password: newPassword,
        }),
      });
      if (newPhotoFile && res.id) {
        try {
          await uploadUserPhoto(res.id, newPhotoFile);
        } catch (photoErr) {
          showToast('warning', 'Akun Dibuat, Foto Gagal Diunggah', (photoErr as Error).message);
        }
      }
      const createdName = newFullName.trim();
      setShowUserModal(false);
      setNewUsername('');
      setNewFullName('');
      setNewNip('');
      setNewEmail('');
      setNewPassword('');
      setNewPhotoFile(null);
      await onRefresh();
      showToast('success', 'Akun Pengguna Dibuat', `${createdName} (${ROLE_LABELS[newRole]}) aktif.`);
    } catch (err) {
      setUserError((err as Error).message);
    } finally {
      setSavingUser(false);
    }
  };

  const openEditUserModal = (u: UserAccount) => {
    setEditingUser(u);
    setEditFullName(u.full_name);
    setEditNip(u.nip || '');
    setEditEmail(u.email || '');
    setEditRole(u.role);
    setEditPassword('');
    setEditPhotoFile(null);
    setEditError(null);
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);
    setSavingEditUser(true);
    try {
      await apiRequest(`api/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: editFullName.trim(),
          nip: editNip.trim() || null,
          email: editEmail.trim() || null,
          role: editingUser.id === currentUser.id ? editingUser.role : editRole,
          ...(editPassword.trim() ? { password: editPassword.trim() } : {}),
        }),
      });
      if (editPhotoFile) {
        await uploadUserPhoto(editingUser.id, editPhotoFile);
      }
      const updatedName = editFullName.trim();
      setEditingUser(null);
      setEditPhotoFile(null);
      await onRefresh();
      showToast('success', 'Profil Pengguna Diperbarui', `Data akun ${updatedName} berhasil disimpan.`);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEditUser(false);
    }
  };

  const handleRemoveUserPhoto = async () => {
    if (!editingUser) return;
    setRemovingPhoto(true);
    setEditError(null);
    try {
      await apiRequest(`api/users/${editingUser.id}/photo`, { method: 'DELETE' });
      setEditingUser({ ...editingUser, photo_path: null });
      setEditPhotoFile(null);
      await onRefresh();
      showToast('info', 'Foto Profil Dihapus', `Foto akun ${editingUser.username} telah dihapus.`);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setRemovingPhoto(false);
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    setTogglingUserId(u.id);
    try {
      const nextActive = u.is_active ? 0 : 1;
      await apiRequest(`api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: u.full_name,
          role: u.role,
          is_active: nextActive,
        }),
      });
      await onRefresh();
      showToast(
        'info',
        nextActive ? 'Akun Diaktifkan' : 'Akun Dinonaktifkan',
        `Status akun ${u.username} telah diperbarui.`
      );
    } catch (err) {
      showToast('error', 'Gagal memperbarui status akun', (err as Error).message);
    } finally {
      setTogglingUserId(null);
    }
  };

  const handleUploadMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setMediaError('Pilih file foto atau dokumen terlebih dahulu.');
      return;
    }
    setMediaError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('upload_kind', uploadKind);
      fd.append('entity_type', 'facility');
      fd.append('entity_id', entityId || '1');
      if (uploadKind === 'photo') {
        fd.append('photo_category', photoCategory);
        fd.append('caption', captionOrTitle);
        fd.append('taken_date', takenDate);
      } else {
        fd.append('title', captionOrTitle || selectedFile.name);
        fd.append('document_date', takenDate);
      }
      fd.append('file', selectedFile);

      await apiRequest('api/media/upload', {
        method: 'POST',
        body: fd,
      });
      const uploadedName = selectedFile.name;
      setSelectedFile(null);
      setCaptionOrTitle('');
      await onRefresh();
      showToast('success', 'Berkas Berhasil Diunggah', `${uploadedName} tersimpan di server lokal.`);
    } catch (err) {
      setMediaError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupStatus(null);
    setCreatingBackup(true);
    try {
      const res = await apiRequest<{ backup_code: string; file_name: string; bundle: unknown }>(
        'api/backups/create',
        {
          method: 'POST',
          body: JSON.stringify({ backup_type: backupType, storage_note: storageNote }),
        }
      );
      const blob = new Blob([JSON.stringify(res.bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.file_name;
      a.click();
      URL.revokeObjectURL(url);
      setBackupStatus(
        `Backup ${res.backup_code} berhasil dibuat dan diunduh untuk penyimpanan eksternal.`
      );
      await onRefresh();
      showToast('success', 'Arsip Backup Dibuat', `Backup ${res.backup_code} siap disimpan eksternal.`);
    } catch (err) {
      setBackupStatus((err as Error).message);
      showToast('error', 'Gagal membuat backup', (err as Error).message);
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDownloadSqlite = async () => {
    const token = getAuthToken();
    const res = await fetch(resolveAppPath('api/backups/download-sqlite'), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      showToast('error', 'Gagal mengunduh database (.db)');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sifaskes_${new Date().toISOString().slice(0, 10)}.db`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'File Database Diunduh', 'Salinan SQLite (.db) berhasil diunduh.');
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupStatus(null);
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      setPendingRestoreBundle({ fileName: file.name, bundle });
    } catch (err) {
      setBackupStatus(`Format arsip backup tidak valid: ${(err as Error).message}`);
      showToast('error', 'Berkas Backup Tidak Valid', (err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreBundle) return;
    setRestoring(true);
    setBackupStatus(null);
    try {
      await apiRequest('api/backups/restore', {
        method: 'POST',
        body: JSON.stringify({ bundle: pendingRestoreBundle.bundle }),
      });
      setPendingRestoreBundle(null);
      setBackupStatus('Pemulihan data berhasil dijalankan.');
      await onRefresh();
      showToast('success', 'Pemulihan Data Selesai', 'Seluruh data operasional berhasil dipulihkan.');
    } catch (err) {
      setBackupStatus(`Gagal memulihkan data: ${(err as Error).message}`);
      showToast('error', 'Pemulihan Data Gagal', (err as Error).message);
    } finally {
      setRestoring(false);
    }
  };

  if (mode === 'admin_users') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Manajemen Akun & Hak Akses Pengguna
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Aplikasi hanya mendukung tiga peran resmi: Super Admin, Admin, dan Teknisi. Kelola identitas, peran akses, serta foto profil pengguna.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setUserError(null);
              setNewPhotoFile(null);
              setShowUserModal(true);
            }}
            className="glass-btn-primary px-4 py-2.5 text-xs sm:text-sm font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            Tambah Pengguna Baru
          </button>
        </div>

        <div className="glass-panel p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
            Daftar Pengguna Terdaftar ({users.length})
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/15">
            <table className="w-full text-sm">
              <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Username & NIP</th>
                  <th className="py-3 px-4">Peran</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Login Terakhir</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {users.map((u) => {
                  const initialsFallback = (
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0A2458] to-[#2563EB] dark:from-[#2563EB] dark:to-[#38BDF8] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {getInitials(u.full_name)}
                    </div>
                  );
                  return (
                    <tr
                      key={u.id}
                      className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {u.photo_path ? (
                            <AuthorizedImage
                              srcPath={u.photo_path}
                              alt={`Foto profil ${u.full_name}`}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-sky-300/40 shrink-0"
                              fallback={initialsFallback}
                            />
                          ) : (
                            initialsFallback
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {u.full_name}
                            </p>
                            {u.email && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-300 truncate">
                                {u.email}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-cyan-200">
                          {u.username}
                        </p>
                        {u.nip && (
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            NIP {u.nip}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {ROLE_LABELS[u.role]}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            u.is_active
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-red-700 dark:text-rose-300'
                          }`}
                        >
                          {u.is_active ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )}
                          {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-300">
                        {u.last_login_at || '-'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUserModal(u)}
                            className="glass-btn-secondary px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            Edit & Foto
                          </button>
                          {u.id !== currentUser.id && (
                            <button
                              type="button"
                              disabled={togglingUserId === u.id}
                              onClick={() => handleToggleActive(u)}
                              className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                            >
                              {togglingUserId === u.id
                                ? 'Memproses...'
                                : u.is_active
                                ? 'Nonaktifkan'
                                : 'Aktifkan'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal Create User */}
        <Modal
          open={showUserModal}
          onClose={() => setShowUserModal(false)}
          title="Buat Akun Pengguna Baru"
          subtitle="Tentukan identitas akun, peran akses, dan foto profil opsional."
          maxWidthClass="max-w-2xl"
        >
          <form onSubmit={handleCreateUser} className="space-y-4">
            {userError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-xs text-red-800 dark:text-rose-200"
              >
                {userError}
              </div>
            )}

            <div className="glass-subtile flex items-center gap-4 p-3.5">
              {newPhotoPreview ? (
                <img
                  src={newPhotoPreview}
                  alt="Pratinjau foto profil"
                  className="w-14 h-14 rounded-full object-cover border border-slate-300 dark:border-sky-300/40 shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-cyan-300 flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" aria-hidden="true" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="u-photo-create"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                >
                  Foto Profil Pengguna (Opsional, JPG/PNG/WEBP Maks. 5 MB)
                </label>
                <input
                  id="u-photo-create"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (f && f.size > 5 * 1024 * 1024) {
                      setUserError('Ukuran foto profil maksimal 5 MB.');
                      e.target.value = '';
                      return;
                    }
                    setUserError(null);
                    setNewPhotoFile(f);
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#0A2458] dark:file:bg-sky-500/25 file:text-white dark:file:text-cyan-200 hover:file:bg-[#0F3174] dark:hover:file:bg-sky-500/35 file:cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="u-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Username *
                </label>
                <input
                  id="u-name"
                  type="text"
                  required
                  minLength={4}
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="admin.makassar"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="u-full" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Nama Lengkap *
                </label>
                <input
                  id="u-full"
                  type="text"
                  required
                  minLength={3}
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="u-role" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Peran Pengguna *
                </label>
                <select
                  id="u-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className={INPUT_CLS}
                >
                  {ALLOWED_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="u-nip" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  NIP (Opsional)
                </label>
                <input
                  id="u-nip"
                  type="text"
                  value={newNip}
                  onChange={(e) => setNewNip(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label htmlFor="u-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Email (Opsional)
                </label>
                <input
                  id="u-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="u-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Kata Sandi (Min. 8 Karakter) *
                </label>
                <input
                  id="u-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowUserModal(false)}
                className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
              >
                {savingUser && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {savingUser ? 'Menyimpan...' : 'Simpan Akun Pengguna'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Modal Edit User & Upload Foto */}
        <Modal
          open={Boolean(editingUser)}
          onClose={() => setEditingUser(null)}
          title={`Edit Pengguna & Foto Profil`}
          subtitle={editingUser ? `Akun @${editingUser.username} · Perbarui profil, peran, dan foto resmi.` : undefined}
          maxWidthClass="max-w-2xl"
        >
          {editingUser && (
            <form onSubmit={handleSaveEditUser} className="space-y-4">
              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-xs text-red-800 dark:text-rose-200"
                >
                  {editError}
                </div>
              )}

              <div className="glass-subtile flex flex-col sm:flex-row sm:items-center gap-4 p-4">
                {editPhotoPreview || editingUser.photo_path ? (
                  <AuthorizedImage
                    srcPath={editPhotoPreview || editingUser.photo_path}
                    alt={`Foto profil ${editingUser.full_name}`}
                    className="w-16 h-16 rounded-full object-cover border-2 border-blue-200 dark:border-sky-300/50 shrink-0"
                    fallback={
                      <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#0A2458] to-[#2563EB] dark:from-[#2563EB] dark:to-[#38BDF8] text-white text-base font-bold flex items-center justify-center shrink-0">
                        {getInitials(editingUser.full_name)}
                      </div>
                    }
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#0A2458] to-[#2563EB] dark:from-[#2563EB] dark:to-[#38BDF8] text-white text-base font-bold flex items-center justify-center shrink-0">
                    {getInitials(editingUser.full_name)}
                  </div>
                )}

                <div className="flex-1 min-w-0 space-y-2">
                  <label
                    htmlFor="u-photo-edit"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Unggah / Ganti Foto Profil (JPG/PNG/WEBP, Maks. 5 MB)
                  </label>
                  <input
                    id="u-photo-edit"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f && f.size > 5 * 1024 * 1024) {
                        setEditError('Ukuran foto profil maksimal 5 MB.');
                        e.target.value = '';
                        return;
                      }
                      setEditError(null);
                      setEditPhotoFile(f);
                    }}
                    className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#0A2458] dark:file:bg-sky-500/25 file:text-white dark:file:text-cyan-200 hover:file:bg-[#0F3174] dark:hover:file:bg-sky-500/35 file:cursor-pointer"
                  />
                  {editingUser.photo_path && (
                    <button
                      type="button"
                      disabled={removingPhoto}
                      onClick={handleRemoveUserPhoto}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-rose-300 hover:underline disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      {removingPhoto ? 'Menghapus foto...' : 'Hapus Foto Profil Saat Ini'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="eu-full" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Nama Lengkap *
                  </label>
                  <input
                    id="eu-full"
                    type="text"
                    required
                    minLength={3}
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label htmlFor="eu-role" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Peran Pengguna *
                  </label>
                  <select
                    id="eu-role"
                    disabled={editingUser.id === currentUser.id}
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className={`${INPUT_CLS} disabled:opacity-60`}
                  >
                    {ALLOWED_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="eu-nip" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    NIP
                  </label>
                  <input
                    id="eu-nip"
                    type="text"
                    value={editNip}
                    onChange={(e) => setEditNip(e.target.value)}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="eu-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Email
                  </label>
                  <input
                    id="eu-email"
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="eu-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Reset Kata Sandi (Opsional, Min. 8 Karakter)
                  </label>
                  <input
                    id="eu-pass"
                    type="password"
                    minLength={8}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Kosongkan jika tidak mengubah kata sandi"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEditUser}
                  className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                >
                  {savingEditUser && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {savingEditUser ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      </div>
    );
  }

  if (mode === 'media') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Pengelolaan Foto & Dokumen Pendukung
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Unggah foto lapangan, foto kerusakan, foto sebelum dan sesudah perbaikan, serta dokumen resmi ke server lokal kantor.
          </p>
        </div>

        <form onSubmit={handleUploadMedia} className="glass-panel p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Upload className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
            <h2>Unggah Berkas Baru</h2>
          </div>
          {mediaError && (
            <div role="alert" className="p-3 rounded-xl bg-red-50/90 dark:bg-rose-500/15 border border-red-200 dark:border-rose-400/30 text-xs text-red-800 dark:text-rose-200">
              {mediaError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Jenis Berkas</label>
              <select
                value={uploadKind}
                onChange={(e) => setUploadKind(e.target.value as 'photo' | 'document')}
                className={INPUT_CLS}
              >
                <option value="photo">Foto Lapangan / Perbaikan</option>
                <option value="document">Dokumen Pendukung (PDF/Excel/Word)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Fasilitas Terkait</label>
              <select
                value={entityId}
                onChange={(e) => setEntityId(e.target.value)}
                className={INPUT_CLS}
              >
                {facilities.length === 0 ? (
                  <option value="1">Umum / Arsip Kantor</option>
                ) : (
                  facilities.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.inventory_code} — {f.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            {uploadKind === 'photo' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Kategori Foto</label>
                <select
                  value={photoCategory}
                  onChange={(e) => setPhotoCategory(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="Kondisi Lapangan">Kondisi Lapangan</option>
                  <option value="Pemeriksaan">Pemeriksaan</option>
                  <option value="Kerusakan">Kerusakan</option>
                  <option value="Sebelum Perbaikan">Sebelum Perbaikan</option>
                  <option value="Sesudah Perbaikan">Sesudah Perbaikan</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Tanggal Pengambilan</label>
              <input
                type="date"
                value={takenDate}
                onChange={(e) => setTakenDate(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                {uploadKind === 'photo' ? 'Keterangan Foto' : 'Judul Dokumen'}
              </label>
              <input
                type="text"
                value={captionOrTitle}
                onChange={(e) => setCaptionOrTitle(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Pilih File (Maks. 10 MB)
              </label>
              <input
                type="file"
                accept={uploadKind === 'photo' ? 'image/jpeg,image/png,image/webp' : '.pdf,.csv,.xlsx,.xls,.docx'}
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#0A2458] dark:file:bg-sky-500/25 file:text-white dark:file:text-cyan-200 hover:file:bg-[#0F3174] dark:hover:file:bg-sky-500/35 file:cursor-pointer"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading}
              className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
            >
              {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {uploading ? 'Mengunggah...' : 'Unggah ke Server Lokal'}
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-panel p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Galeri Foto ({photos.length})</h2>
            {photos.length === 0 ? (
              <p className="glass-subtile text-xs text-slate-500 dark:text-slate-300 py-6 text-center border-dashed">
                Belum ada foto yang diunggah.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3.5">
                {photos.map((p) => (
                  <div key={p.id} className="glass-subtile overflow-hidden">
                    <AuthorizedImage
                      srcPath={p.file_path}
                      alt={p.caption || p.file_name}
                      className="w-full h-32 object-cover bg-slate-100 dark:bg-white/5"
                      fallback={
                        <div className="w-full h-32 bg-slate-100 dark:bg-white/5 flex items-center justify-center text-xs text-slate-400">
                          Memuat foto...
                        </div>
                      }
                    />
                    <div className="p-3 text-xs">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{p.photo_category}</p>
                      <p className="text-slate-600 dark:text-slate-300 truncate mt-0.5">{p.caption || p.file_name}</p>
                      <p className="text-slate-400 font-mono text-[11px] mt-1">
                        {p.taken_date || '-'} · {p.uploader_name || '-'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-panel p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Dokumen Pendukung ({documents.length})
            </h2>
            {documents.length === 0 ? (
              <p className="glass-subtile text-xs text-slate-500 dark:text-slate-300 py-6 text-center border-dashed">
                Belum ada dokumen yang diunggah.
              </p>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {documents.map((d) => (
                  <div key={d.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{d.title}</p>
                      <p className="text-slate-500 dark:text-slate-300 mt-0.5">
                        {d.document_date || '-'} · Diunggah oleh {d.uploader_name || '-'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void downloadAuthorizedFile(d.file_path, d.file_name).catch((err) =>
                          showToast('error', 'Gagal mengunduh dokumen', (err as Error).message)
                        );
                      }}
                      className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Unduh
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'admin_audit') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Riwayat Aktivitas & Audit Sistem
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Catatan login/logout, penambahan/perubahan/penghapusan data, impor ruas jalan nasional, ekspor laporan, unggah dokumen, serta backup/pemulihan.
          </p>
        </div>

        <div className="glass-panel p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Log Audit ({filteredAuditLogs.length})
            </h2>
            <div className="relative w-full sm:w-80">
              <Search
                className="w-4 h-4 text-slate-400 dark:text-cyan-300/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari aktivitas atau username audit"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Cari pengguna / jenis aktivitas..."
                className="glass-input w-full pl-9 pr-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/15">
            <table className="w-full text-sm">
              <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Aktivitas</th>
                  <th className="py-3 px-4">Ringkasan</th>
                  <th className="py-3 px-4">Alamat IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {filteredAuditLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-300 whitespace-nowrap">
                      {log.created_at}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-cyan-200">
                      {log.username || 'Sistem'}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-semibold text-slate-800 dark:text-white whitespace-nowrap">
                      {log.activity_type}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 dark:text-slate-300">{log.summary}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {log.ip_address || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Backup, Pemulihan Data & Arsitektur XAMPP LAN
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Unduh salinan lengkap database, foto, dan dokumen untuk disimpan pada media penyimpanan eksternal (tidak hanya di drive server yang sama).
        </p>
      </div>

      {backupStatus && (
        <div className="glass-subtile p-4 text-xs font-medium text-slate-900 dark:text-cyan-100 border-blue-200 dark:border-sky-400/30">
          {backupStatus}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="glass-panel p-6 space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
            <Download className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
            <h2>Buat & Unduh Backup Eksternal</h2>
          </div>
          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Cakupan Backup</label>
              <select
                value={backupType}
                onChange={(e) => setBackupType(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="Paket Lengkap">Paket Lengkap (Database + Foto + Dokumen)</option>
                <option value="Database">Database Saja</option>
                <option value="Foto & Dokumen">Foto & Dokumen Saja</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Catatan Lokasi Penyimpanan Eksternal
              </label>
              <input
                type="text"
                value={storageNote}
                onChange={(e) => setStorageNote(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                disabled={creatingBackup}
                onClick={handleCreateBackup}
                className="glass-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
              >
                {creatingBackup && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                Buat & Unduh Arsip Backup (.json)
              </button>
              <button
                type="button"
                onClick={handleDownloadSqlite}
                className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Unduh File Database (.db)
              </button>
            </div>
          </div>
        </div>

        <div className="glass-panel p-6 space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
            <RotateCcw className="w-4 h-4 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <h2>Pemulihan Data (Khusus Super Admin)</h2>
          </div>
          <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <span className="leading-relaxed">
              Pemulihan akan menimpa data operasional berjalan dengan arsip backup yang dipilih. Pastikan Anda sudah membuat backup terbaru sebelum memulihkan data.
            </span>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Unggah File Arsip Backup (.json)
            </label>
            <input
              type="file"
              accept=".json"
              onChange={handleSelectRestoreFile}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#0A2458] dark:file:bg-sky-500/25 file:text-white dark:file:text-cyan-200 hover:file:bg-[#0F3174] dark:hover:file:bg-sky-500/35 file:cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Riwayat Backup */}
      <div className="glass-panel p-6">
        <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
          Riwayat Pembuatan Backup ({backups.length})
        </h2>
        {backups.length === 0 ? (
          <p className="glass-subtile text-xs text-slate-500 dark:text-slate-300 py-8 text-center border-dashed">
            Belum ada backup yang tercatat.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-white/15">
            <table className="w-full text-sm">
              <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Jenis</th>
                  <th className="py-3 px-4">Ukuran</th>
                  <th className="py-3 px-4">Catatan Penyimpanan</th>
                  <th className="py-3 px-4">Dibuat Oleh & Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {backups.map((b) => (
                  <tr
                    key={String(b.id)}
                    className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors text-xs"
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-cyan-200">
                      {String(b.backup_code)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">{String(b.backup_type)}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {(Number(b.file_size || 0) / 1024).toFixed(1)} KB
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">{String(b.storage_note || '-')}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-300">
                      {String(b.created_by_name || '-')} · {String(b.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Informasi Arsitektur XAMPP LAN & Paket PHP/MySQL */}
      <div className="glass-panel p-6 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
        <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
          <Server className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
          <h2>Paket Produksi Jaringan Lokal Kantor (XAMPP + PHP 8.1+ + MySQL/MariaDB)</h2>
        </div>
        <p className="leading-relaxed">
          Skema database MySQL/MariaDB lengkap (33+ tabel relasional) tersedia di{' '}
          <span className="font-mono font-semibold text-slate-900 dark:text-cyan-200">database/schema.sql</span> dan implementasi backend PHP 8.1+ REST API tersedia di folder{' '}
          <span className="font-mono font-semibold text-slate-900 dark:text-cyan-200">php-api/</span> beserta panduan konfigurasi LAN di{' '}
          <span className="font-mono font-semibold text-slate-900 dark:text-cyan-200">php-api/README_XAMPP.md</span>.
        </p>
        <p className="leading-relaxed">
          Konfigurasi keamanan LAN: gunakan IP lokal tetap pada server XAMPP kantor, aktifkan firewall hanya untuk subnet jaringan kantor, nonaktifkan port forwarding router ke internet, dan simpan konfigurasi database di luar direktori publik web.
        </p>
      </div>

      <ConfirmDialog
        open={Boolean(pendingRestoreBundle)}
        onClose={() => setPendingRestoreBundle(null)}
        onConfirm={handleConfirmRestore}
        title="Konfirmasi Pemulihan Database"
        message={
          pendingRestoreBundle
            ? `Anda akan memulihkan seluruh data dari arsip "${pendingRestoreBundle.fileName}". Data operasional saat ini akan ditimpa. Lanjutkan pemulihan?`
            : ''
        }
        confirmLabel="Pulihkan Data"
        loading={restoring}
      />
    </div>
  );
};
