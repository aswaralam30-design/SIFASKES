import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  AlertCircle,
  Clock,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Pencil,
  Trash2,
  FileText,
  Printer,
  CloudOff,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type {
  DamagePriority,
  DamageRecord,
  FacilityRecord,
  InspectionRecord,
  MaintenanceDetail,
  MaintenanceRecord,
  OperationalStatus,
  ScheduleRecord,
  StandardConditionStatus,
  UserAccount,
  WorkStatus,
} from '../types';
import { findApproachingSchedules } from '../utils/analyticsEngine';
import {
  STANDARD_CONDITIONS,
  STANDARD_OPERATIONAL_STATUSES,
  normalizeConditionStatus,
  normalizeOperationalStatus,
} from '../utils/inventoryValidation';
import type { PrintableDocumentSpec } from '../utils/printDocument';
import { hasPermission } from '../utils/rbac';
import { exportWorkOrderPdf } from '../utils/workOrderPdf';
import { PrintPreviewModal } from './PrintPreviewModal';
import { ConfirmDialog, Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';
import { useOffline } from './OfflineContext';
import { isLikelyOfflineOrNetworkError } from '../utils/offlineQueue';

interface OperationsViewProps {
  mode: 'inspections' | 'damages' | 'maintenance' | 'schedules';
  user: UserAccount;
  users: UserAccount[];
  facilities: FacilityRecord[];
  inspections: InspectionRecord[];
  damages: DamageRecord[];
  damageHistory: Array<Record<string, unknown>>;
  maintenance: MaintenanceRecord[];
  schedules: ScheduleRecord[];
  onRefresh: () => Promise<void>;
}

const INPUT_CLS = 'glass-input w-full px-3 py-2 text-sm';

export const OperationsView: React.FC<OperationsViewProps> = ({
  mode,
  user,
  users,
  facilities,
  inspections,
  damages,
  damageHistory,
  maintenance,
  schedules,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { isEffectivelyOffline, enqueueSubmission, saveDraft, getDraft, clearDraft } = useOffline();
  const [restoredDraftAt, setRestoredDraftAt] = useState<string | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    mode: OperationsViewProps['mode'];
    id: number;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [printSpec, setPrintSpec] = useState<PrintableDocumentSpec | null>(null);

  // Inspection form
  const [inspFacId, setInspFacId] = useState(String(facilities[0]?.id || ''));
  const [inspDate, setInspDate] = useState(new Date().toISOString().slice(0, 10));
  const [inspCond, setInspCond] = useState<StandardConditionStatus>('Baik');
  const [inspTechCond, setInspTechCond] = useState('');
  const [inspOpStatus, setInspOpStatus] = useState<OperationalStatus>('Berfungsi Normal');
  const [inspDmgType, setInspDmgType] = useState('');
  const [inspRec, setInspRec] = useState('');

  // Damage form
  const [dmgFacId, setDmgFacId] = useState(String(facilities[0]?.id || ''));
  const [dmgDate, setDmgDate] = useState(new Date().toISOString().slice(0, 10));
  const [dmgLocation, setDmgLocation] = useState('');
  const [dmgType, setDmgType] = useState('');
  const [dmgDesc, setDmgDesc] = useState('');
  const [dmgCause, setDmgCause] = useState('');
  const [dmgPriority, setDmgPriority] = useState<DamagePriority>('Sedang');
  const [dmgRec, setDmgRec] = useState('');

  // Maintenance form
  const [mFacId, setMFacId] = useState(String(facilities[0]?.id || ''));
  const [mDamageId, setMDamageId] = useState('');
  const [mLocation, setMLocation] = useState('');
  const [mType, setMType] = useState<MaintenanceRecord['work_type']>('Perbaikan');
  const [mStartDate, setMStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [mTargetDate, setMTargetDate] = useState('');
  const [mTechId, setMTechId] = useState(String(user.id));
  const [mCondBefore, setMCondBefore] = useState<StandardConditionStatus>('Rusak Ringan');
  const [mDamageType, setMDamageType] = useState('');
  const [mCondAfter, setMCondAfter] = useState<string>('');
  const [mWorkResult, setMWorkResult] = useState('');
  const [mBeforePhoto, setMBeforePhoto] = useState<File | null>(null);
  const [mAfterPhoto, setMAfterPhoto] = useState<File | null>(null);
  const [mDesc, setMDesc] = useState('');
  const [mCost, setMCost] = useState('');
  const [mStatus, setMStatus] = useState<WorkStatus>('Dijadwalkan');
  const [mMaterials, setMMaterials] = useState<MaintenanceDetail[]>([
    { material_name: '', specification: null, quantity: 1, unit: 'Unit', unit_cost: null, notes: null },
  ]);

  // Schedule form
  const [schFacId, setSchFacId] = useState(String(facilities[0]?.id || ''));
  const [schType, setSchType] = useState<ScheduleRecord['schedule_type']>('Pemeriksaan Rutin');
  const [schPlannedDate, setSchPlannedDate] = useState(new Date().toISOString().slice(0, 10));
  const [schDueDate, setSchDueDate] = useState('');
  const [schAssignedTo, setSchAssignedTo] = useState('');
  const [schNotes, setSchNotes] = useState('');
  const [completingId, setCompletingId] = useState<number | null>(null);

  const canCreateInspection = hasPermission(user.role, 'create_inspection');
  const canCreateDamage = hasPermission(user.role, 'create_damage') || user.role === 'teknisi';
  const canExecuteMaint = hasPermission(user.role, 'execute_maintenance');
  const canManageSchedule = hasPermission(user.role, 'manage_schedules');

  const canDeleteOps = hasPermission(user.role, 'verify_data');

  const getFacilityLocation = (facIdStr: string) =>
    facilities.find((f) => String(f.id) === facIdStr)?.location_name || '';

  const handleSubmitInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const payload = {
      facility_id: Number(inspFacId),
      inspection_date: inspDate,
      inspector_name: user.full_name,
      physical_condition: inspCond,
      technical_condition: inspTechCond.trim() || null,
      operational_status: inspOpStatus,
      damage_type: inspDmgType.trim() || null,
      damage_level: null,
      follow_up_recommendation: inspRec.trim() || null,
    };

    const enqueueInspOffline = async () => {
      const fac = facilities.find((f) => String(f.id) === inspFacId);
      await enqueueSubmission({
        entityType: 'inspection',
        endpoint: 'api/inspections',
        title: fac ? `${fac.inventory_code} — ${fac.name}` : `Fasilitas #${inspFacId}`,
        subtitle: `Inspeksi ${inspDate} · ${inspCond}`,
        payload,
      });
      await clearDraft('inspection_create');
      setShowFormModal(false);
      setEditingId(null);
      setInspTechCond('');
      setInspDmgType('');
      setInspRec('');
      setRestoredDraftAt(null);
      showToast(
        'info',
        'Tersimpan di Antrean Offline',
        'Hasil pemeriksaan disimpan di perangkat dan akan disinkronkan saat koneksi kembali aktif.'
      );
    };

    try {
      if (!editingId && isEffectivelyOffline) {
        await enqueueInspOffline();
        return;
      }
      if (editingId) {
        await apiRequest(`api/inspections/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('api/inspections', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await clearDraft('inspection_create');
      }
      setShowFormModal(false);
      setEditingId(null);
      setInspTechCond('');
      setInspDmgType('');
      setInspRec('');
      setRestoredDraftAt(null);
      await onRefresh();
      showToast(
        'success',
        editingId ? 'Pemeriksaan Diperbarui' : 'Pemeriksaan Tersimpan',
        'Hasil pemeriksaan kondisi fasilitas berhasil disimpan.'
      );
    } catch (err) {
      if (!editingId && isLikelyOfflineOrNetworkError(err)) {
        await enqueueInspOffline();
        return;
      }
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const approachingSchedules = useMemo(
    () => findApproachingSchedules(schedules, new Date().toISOString().slice(0, 10), 7),
    [schedules]
  );

  const handleSubmitDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const payload = {
      facility_id: Number(dmgFacId),
      report_date: dmgDate,
      damage_location: dmgLocation.trim(),
      damage_type: dmgType.trim() || null,
      description: dmgDesc.trim(),
      cause: dmgCause.trim() || null,
      priority: dmgPriority,
      handling_recommendation: dmgRec.trim() || null,
    };

    const enqueueDamageOffline = async () => {
      const fac = facilities.find((f) => String(f.id) === dmgFacId);
      await enqueueSubmission({
        entityType: 'damage',
        endpoint: 'api/damages',
        title: fac ? `${fac.inventory_code} — ${fac.name}` : dmgLocation.trim(),
        subtitle: `Kerusakan ${dmgPriority} · ${dmgLocation.trim()}`,
        payload,
      });
      await clearDraft('damage_create');
      setShowFormModal(false);
      setEditingId(null);
      setDmgLocation('');
      setDmgType('');
      setDmgDesc('');
      setDmgCause('');
      setDmgRec('');
      setRestoredDraftAt(null);
      showToast(
        'info',
        'Tersimpan di Antrean Offline',
        'Laporan kerusakan disimpan di perangkat dan akan disinkronkan saat koneksi kembali aktif.'
      );
    };

    try {
      if (!editingId && isEffectivelyOffline) {
        await enqueueDamageOffline();
        return;
      }
      if (editingId) {
        await apiRequest(`api/damages/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('api/damages', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await clearDraft('damage_create');
      }
      setShowFormModal(false);
      setEditingId(null);
      setDmgLocation('');
      setDmgType('');
      setDmgDesc('');
      setDmgCause('');
      setDmgRec('');
      setRestoredDraftAt(null);
      await onRefresh();
      showToast(
        'success',
        editingId ? 'Laporan Kerusakan Diperbarui' : 'Laporan Kerusakan Disimpan',
        `Laporan prioritas ${dmgPriority} berhasil disimpan.`
      );
    } catch (err) {
      if (!editingId && isLikelyOfflineOrNetworkError(err)) {
        await enqueueDamageOffline();
        return;
      }
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateDamageStatus = async (damageId: number, status: WorkStatus) => {
    try {
      await apiRequest(`api/damages/${damageId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ follow_up_status: status }),
      });
      await onRefresh();
      showToast('success', 'Status Kerusakan Diperbarui', `Status tindak lanjut diubah menjadi "${status}".`);
    } catch (err) {
      showToast('error', 'Gagal memperbarui status', (err as Error).message);
    }
  };

  const uploadMaintPhoto = async (maintId: number, file: File, photoCategory: 'Sebelum Perbaikan' | 'Sesudah Perbaikan') => {
    const fd = new FormData();
    fd.append('upload_kind', 'photo');
    fd.append('entity_type', 'maintenance');
    fd.append('entity_id', String(maintId));
    fd.append('photo_category', photoCategory);
    fd.append('file', file);
    await apiRequest('api/media/upload', { method: 'POST', body: fd });
  };

  const handleSubmitMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const techUser = users.find((u) => String(u.id) === mTechId);
      const unsavedMaterials = mMaterials.filter((m) => !m.id && m.material_name.trim().length > 0);
      let targetMaintId = editingId;
      let workCodeLabel = '';

      if (editingId) {
        await apiRequest(`api/maintenance/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            work_location: mLocation.trim(),
            work_type: mType,
            start_date: mStartDate || null,
            target_date: mTargetDate || null,
            technician_id: techUser ? techUser.id : user.id,
            technician_name: techUser ? techUser.full_name : user.full_name,
            work_description: mDesc.trim(),
            condition_before: mCondBefore,
            damage_type: mDamageType.trim() || null,
            condition_after: mCondAfter || (mStatus === 'Selesai' ? 'Baik' : null),
            work_result: mWorkResult.trim() || null,
            total_cost: mCost ? Number(mCost) : null,
            status: mStatus,
            new_materials: unsavedMaterials,
          }),
        });
        const existingRec = maintenance.find((x) => x.id === editingId);
        workCodeLabel = existingRec?.work_number || `#${editingId}`;
      } else {
        const created = await apiRequest<{ id: number; work_number: string }>('api/maintenance', {
          method: 'POST',
          body: JSON.stringify({
            facility_id: Number(mFacId),
            damage_id: mDamageId ? Number(mDamageId) : null,
            work_location: mLocation.trim(),
            work_type: mType,
            start_date: mStartDate || null,
            target_date: mTargetDate || null,
            technician_id: techUser ? techUser.id : user.id,
            technician_name: techUser ? techUser.full_name : user.full_name,
            work_description: mDesc.trim(),
            condition_before: mCondBefore,
            damage_type: mDamageType.trim() || null,
            condition_after: mCondAfter || (mStatus === 'Selesai' ? 'Baik' : null),
            work_result: mWorkResult.trim() || null,
            total_cost: mCost ? Number(mCost) : null,
            status: mStatus,
            details: unsavedMaterials,
          }),
        });
        targetMaintId = created.id;
        workCodeLabel = created.work_number;
      }

      if (targetMaintId) {
        if (mBeforePhoto) {
          try {
            await uploadMaintPhoto(targetMaintId, mBeforePhoto, 'Sebelum Perbaikan');
          } catch {
            // Non-blocking upload warning
          }
        }
        if (mAfterPhoto) {
          try {
            await uploadMaintPhoto(targetMaintId, mAfterPhoto, 'Sesudah Perbaikan');
          } catch {
            // Non-blocking upload warning
          }
        }
      }

      setShowFormModal(false);
      setEditingId(null);
      setMLocation('');
      setMDesc('');
      setMDamageType('');
      setMCondAfter('');
      setMWorkResult('');
      setMBeforePhoto(null);
      setMAfterPhoto(null);
      setMCost('');
      setMMaterials([
        { material_name: '', specification: null, quantity: 1, unit: 'Unit', unit_cost: null, notes: null },
      ]);
      await onRefresh();
      showToast(
        'success',
        editingId ? 'Pekerjaan Diperbarui' : 'Pekerjaan Pemeliharaan Dicatat',
        `${workCodeLabel} (${mType}) berhasil disimpan.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateMaintStatus = async (id: number, status: WorkStatus) => {
    try {
      await apiRequest(`api/maintenance/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          mark_facility_good: status === 'Selesai',
        }),
      });
      await onRefresh();
      showToast('success', 'Status Pekerjaan Diperbarui', `Status pekerjaan menjadi "${status}".`);
    } catch (err) {
      showToast('error', 'Gagal memperbarui status pekerjaan', (err as Error).message);
    }
  };

  const handleSubmitSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        facility_id: Number(schFacId),
        schedule_type: schType,
        planned_date: schPlannedDate,
        due_date: schDueDate || null,
        assigned_to: schAssignedTo ? Number(schAssignedTo) : null,
        notes: schNotes.trim() || null,
      };
      if (editingId) {
        await apiRequest(`api/schedules/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('api/schedules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowFormModal(false);
      setEditingId(null);
      setSchNotes('');
      await onRefresh();
      showToast(
        'success',
        editingId ? 'Jadwal Pemeliharaan Diperbarui' : 'Jadwal Pemeliharaan Dibuat',
        `${schType} dijadwalkan pada ${schPlannedDate}.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteSchedule = async (id: number) => {
    setCompletingId(id);
    try {
      await apiRequest(`api/schedules/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Selesai' }),
      });
      await onRefresh();
      showToast('success', 'Jadwal Diselesaikan', 'Jadwal pemeliharaan ditandai selesai.');
    } catch (err) {
      showToast('error', 'Gagal menyelesaikan jadwal', (err as Error).message);
    } finally {
      setCompletingId(null);
    }
  };

  const titles: Record<OperationsViewProps['mode'], { h: string; p: string; modal: string }> = {
    inspections: {
      h: 'Pemeriksaan Kondisi Fasilitas',
      p: 'Pencatatan hasil inspeksi fisik, teknis, dan operasional fasilitas keselamatan jalan di lapangan.',
      modal: 'Formulir Pemeriksaan Kondisi',
    },
    damages: {
      h: 'Kerusakan & Rekomendasi Penanganan',
      p: 'Pelaporan kerusakan fasilitas dengan tingkat prioritas dan riwayat status tindak lanjut.',
      modal: 'Laporan Kerusakan & Rekomendasi',
    },
    maintenance: {
      h: 'Perbaikan & Pemeliharaan',
      p: 'Pencatatan pekerjaan perbaikan, penggantian komponen, material terpakai, dan pembaruan status pekerjaan.',
      modal: 'Catat Pekerjaan Perbaikan & Pemeliharaan',
    },
    schedules: {
      h: 'Jadwal Pemeliharaan & Pengingat Tenggat',
      p: 'Perencanaan pemeriksaan rutin, pemeliharaan berkala, jadwal perbaikan, serta pengingat pekerjaan mendekati tenggat.',
      modal: 'Buat Jadwal Pemeliharaan',
    },
  };

  const canShowAddBtn =
    (mode === 'inspections' && canCreateInspection) ||
    (mode === 'damages' && canCreateDamage) ||
    (mode === 'maintenance' && canExecuteMaint) ||
    (mode === 'schedules' && canManageSchedule);

  const openModal = () => {
    setError(null);
    setEditingId(null);
    setRestoredDraftAt(null);
    const today = new Date().toISOString().slice(0, 10);
    if (facilities[0]) {
      const firstId = String(facilities[0].id);
      const firstLoc = facilities[0].location_name || '';
      setInspFacId(firstId);
      setDmgFacId(firstId);
      setMFacId(firstId);
      setSchFacId(firstId);
      setDmgLocation(firstLoc);
      setMLocation(firstLoc);
    }
    setInspDate(today);
    setInspCond('Baik');
    setInspTechCond('');
    setInspOpStatus('Berfungsi Normal');
    setInspDmgType('');
    setInspRec('');

    setDmgDate(today);
    setDmgType('');
    setDmgDesc('');
    setDmgCause('');
    setDmgPriority('Sedang');
    setDmgRec('');

    setMDamageId('');
    setMType('Perbaikan');
    setMStartDate(today);
    setMTargetDate('');
    setMTechId(String(user.id));
    setMCondBefore('Rusak Ringan');
    setMDamageType('');
    setMCondAfter('');
    setMWorkResult('');
    setMBeforePhoto(null);
    setMAfterPhoto(null);
    setMDesc('');
    setMCost('');
    setMStatus('Dijadwalkan');
    setMMaterials([
      { material_name: '', specification: null, quantity: 1, unit: 'Unit', unit_cost: null, notes: null },
    ]);

    setSchType('Pemeriksaan Rutin');
    setSchPlannedDate(today);
    setSchDueDate('');
    setSchAssignedTo('');
    setSchNotes('');
    setShowFormModal(true);

    if (mode === 'inspections') {
      void getDraft('inspection_create').then((draft) => {
        if (!draft?.data) return;
        const d = draft.data;
        if (typeof d.inspFacId === 'string' && d.inspFacId) setInspFacId(d.inspFacId);
        if (typeof d.inspDate === 'string' && d.inspDate) setInspDate(d.inspDate);
        if (typeof d.inspCond === 'string') setInspCond(normalizeConditionStatus(d.inspCond));
        if (typeof d.inspTechCond === 'string') setInspTechCond(d.inspTechCond);
        if (typeof d.inspOpStatus === 'string') {
          setInspOpStatus(normalizeOperationalStatus(d.inspOpStatus));
        }
        if (typeof d.inspDmgType === 'string') setInspDmgType(d.inspDmgType);
        if (typeof d.inspRec === 'string') setInspRec(d.inspRec);
        setRestoredDraftAt(draft.updatedAt);
      });
    } else if (mode === 'damages') {
      void getDraft('damage_create').then((draft) => {
        if (!draft?.data) return;
        const d = draft.data;
        if (typeof d.dmgFacId === 'string' && d.dmgFacId) setDmgFacId(d.dmgFacId);
        if (typeof d.dmgDate === 'string' && d.dmgDate) setDmgDate(d.dmgDate);
        if (typeof d.dmgLocation === 'string') setDmgLocation(d.dmgLocation);
        if (typeof d.dmgType === 'string') setDmgType(d.dmgType);
        if (typeof d.dmgDesc === 'string') setDmgDesc(d.dmgDesc);
        if (typeof d.dmgCause === 'string') setDmgCause(d.dmgCause);
        if (typeof d.dmgPriority === 'string') setDmgPriority(d.dmgPriority as DamagePriority);
        if (typeof d.dmgRec === 'string') setDmgRec(d.dmgRec);
        setRestoredDraftAt(draft.updatedAt);
      });
    }
  };

  useEffect(() => {
    if (!showFormModal || editingId) return;
    if (mode === 'inspections') {
      const hasContent = Boolean(inspTechCond.trim() || inspDmgType.trim() || inspRec.trim());
      if (!hasContent) return;
      const timer = window.setTimeout(() => {
        const fac = facilities.find((f) => String(f.id) === inspFacId);
        void saveDraft('inspection_create', `Draf Inspeksi: ${fac?.name || 'Lapangan'}`, {
          inspFacId,
          inspDate,
          inspCond,
          inspTechCond,
          inspOpStatus,
          inspDmgType,
          inspRec,
        });
      }, 300);
      return () => window.clearTimeout(timer);
    }
    if (mode === 'damages') {
      const hasContent = Boolean(
        dmgDesc.trim() || dmgType.trim() || dmgCause.trim() || dmgRec.trim()
      );
      if (!hasContent) return;
      const timer = window.setTimeout(() => {
        const fac = facilities.find((f) => String(f.id) === dmgFacId);
        void saveDraft('damage_create', `Draf Kerusakan: ${fac?.name || dmgLocation || 'Lapangan'}`, {
          dmgFacId,
          dmgDate,
          dmgLocation,
          dmgType,
          dmgDesc,
          dmgCause,
          dmgPriority,
          dmgRec,
        });
      }, 300);
      return () => window.clearTimeout(timer);
    }
  }, [
    showFormModal,
    editingId,
    mode,
    facilities,
    saveDraft,
    inspFacId,
    inspDate,
    inspCond,
    inspTechCond,
    inspOpStatus,
    inspDmgType,
    inspRec,
    dmgFacId,
    dmgDate,
    dmgLocation,
    dmgType,
    dmgDesc,
    dmgCause,
    dmgPriority,
    dmgRec,
  ]);

  const handleClearOpsDraft = () => {
    setRestoredDraftAt(null);
    if (mode === 'inspections') {
      setInspTechCond('');
      setInspDmgType('');
      setInspRec('');
      void clearDraft('inspection_create');
    } else if (mode === 'damages') {
      setDmgType('');
      setDmgDesc('');
      setDmgCause('');
      setDmgRec('');
      void clearDraft('damage_create');
    }
  };

  const openEditInspection = (rec: InspectionRecord) => {
    setError(null);
    setEditingId(rec.id);
    setInspFacId(String(rec.facility_id));
    setInspDate(rec.inspection_date);
    setInspCond(normalizeConditionStatus(rec.physical_condition));
    setInspTechCond(rec.technical_condition || '');
    setInspOpStatus(normalizeOperationalStatus(rec.operational_status, rec.physical_condition));
    setInspDmgType(rec.damage_type || '');
    setInspRec(rec.follow_up_recommendation || '');
    setShowFormModal(true);
  };

  const openEditDamage = (rec: DamageRecord) => {
    setError(null);
    setEditingId(rec.id);
    setDmgFacId(String(rec.facility_id));
    setDmgDate(rec.report_date);
    setDmgLocation(rec.damage_location);
    setDmgType(rec.damage_type || '');
    setDmgDesc(rec.description);
    setDmgCause(rec.cause || '');
    setDmgPriority(rec.priority);
    setDmgRec(rec.handling_recommendation || '');
    setShowFormModal(true);
  };

  const openEditMaintenance = (rec: MaintenanceRecord) => {
    setError(null);
    setEditingId(rec.id);
    setMFacId(String(rec.facility_id));
    setMDamageId(rec.damage_id ? String(rec.damage_id) : '');
    setMLocation(rec.work_location);
    setMType(rec.work_type);
    setMStartDate(rec.start_date || '');
    setMTargetDate(rec.target_date || '');
    setMTechId(rec.technician_id ? String(rec.technician_id) : String(user.id));
    setMCondBefore(normalizeConditionStatus(rec.condition_before || 'Rusak Ringan'));
    setMDamageType(rec.damage_type || '');
    setMCondAfter(rec.condition_after || '');
    setMWorkResult(rec.work_result || '');
    setMBeforePhoto(null);
    setMAfterPhoto(null);
    setMDesc(rec.work_description);
    setMCost(rec.total_cost !== null && rec.total_cost !== undefined ? String(rec.total_cost) : '');
    setMStatus(rec.status);
    setMMaterials(
      rec.details && rec.details.length > 0
        ? rec.details
        : [{ material_name: '', specification: null, quantity: 1, unit: 'Unit', unit_cost: null, notes: null }]
    );
    setShowFormModal(true);
  };

  const openEditSchedule = (rec: ScheduleRecord) => {
    setError(null);
    setEditingId(rec.id);
    setSchFacId(String(rec.facility_id));
    setSchType(rec.schedule_type);
    setSchPlannedDate(rec.planned_date);
    setSchDueDate(rec.due_date || '');
    setSchAssignedTo(rec.assigned_to ? String(rec.assigned_to) : '');
    setSchNotes(rec.notes || '');
    setShowFormModal(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const endpointMap: Record<OperationsViewProps['mode'], string> = {
        inspections: `api/inspections/${deleteTarget.id}`,
        damages: `api/damages/${deleteTarget.id}`,
        maintenance: `api/maintenance/${deleteTarget.id}`,
        schedules: `api/schedules/${deleteTarget.id}`,
      };
      await apiRequest(endpointMap[deleteTarget.mode], { method: 'DELETE' });
      setDeleteTarget(null);
      await onRefresh();
      showToast('success', 'Catatan Dihapus', `${deleteTarget.label} berhasil dihapus dari sistem.`);
    } catch (err) {
      showToast('error', 'Gagal menghapus catatan', (err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const handleExportSpkPdf = async (rec: MaintenanceRecord) => {
    try {
      const fileName = exportWorkOrderPdf(rec);
      try {
        await apiRequest('api/audit-logs/export-event', {
          method: 'POST',
          body: JSON.stringify({
            report_type: 'spk_berita_acara',
            summary: `Mencetak SPK & Berita Acara ${rec.work_number} (${fileName})`,
          }),
        });
      } catch {
        // Non-blocking audit log
      }
      showToast('success', 'SPK / Berita Acara PDF Diunduh', `Dokumen ${fileName} berhasil dibuat.`);
    } catch (err) {
      showToast('error', 'Gagal membuat PDF SPK', (err as Error).message);
    }
  };

  const handleOpenPrintOps = () => {
    if (mode === 'inspections') {
      setPrintSpec({
        title: 'Rekapitulasi Pemeriksaan Kondisi Fasilitas',
        subtitle: 'Riwayat Inspeksi Fisik & Operasional Perlengkapan Keselamatan Jalan',
        orientation: 'landscape',
        printedBy: user.full_name,
        summaryBadge: `${inspections.length} Pemeriksaan`,
        fileNamePrefix: 'sifaskes_pemeriksaan',
        columns: ['Kode', 'Tanggal', 'Fasilitas & Wilayah', 'Petugas', 'Kondisi Fisik', 'Operasional', 'Rekomendasi'],
        rows: inspections.map((i) => [
          i.inspection_code,
          i.inspection_date,
          `${i.facility_name || '-'}${i.district_name ? ` (${i.district_name})` : ''}`,
          i.inspector_name,
          normalizeConditionStatus(i.physical_condition),
          normalizeOperationalStatus(i.operational_status, i.physical_condition),
          i.follow_up_recommendation || '-',
        ]),
      });
    } else if (mode === 'damages') {
      setPrintSpec({
        title: 'Rekapitulasi Laporan Kerusakan Fasilitas',
        subtitle: 'Daftar Aduan & Kerusakan Perlengkapan Keselamatan Jalan',
        orientation: 'landscape',
        printedBy: user.full_name,
        summaryBadge: `${damages.length} Laporan`,
        fileNamePrefix: 'sifaskes_kerusakan',
        columns: ['No. Laporan', 'Tanggal', 'Fasilitas & Lokasi', 'Uraian Kerusakan', 'Prioritas', 'Status Tindak Lanjut'],
        rows: damages.map((d) => [
          d.report_number,
          d.report_date,
          `${d.facility_name || '-'} — ${d.damage_location}`,
          d.description,
          d.priority,
          d.follow_up_status,
        ]),
      });
    } else if (mode === 'maintenance') {
      setPrintSpec({
        title: 'Rekapitulasi Pemeliharaan & Perbaikan Fasilitas',
        subtitle: 'Catatan Pekerjaan Lapangan, Material, dan Kondisi Akhir',
        orientation: 'landscape',
        printedBy: user.full_name,
        summaryBadge: `${maintenance.length} Pekerjaan`,
        fileNamePrefix: 'sifaskes_pemeliharaan',
        columns: ['No. Pekerjaan', 'Fasilitas & Lokasi', 'Jenis & Teknisi', 'Sebelum → Sesudah', 'Material', 'Status'],
        rows: maintenance.map((m) => [
          m.work_number,
          `${m.facility_name || '-'} — ${m.work_location}`,
          `${m.work_type} (${m.technician_name || '-'})`,
          `${m.condition_before || '-'} → ${m.condition_after || 'Menunggu'}`,
          m.details && m.details.length > 0
            ? m.details.map((dt) => `${dt.material_name} (${dt.quantity} ${dt.unit})`).join(', ')
            : '-',
          m.status,
        ]),
      });
    } else {
      setPrintSpec({
        title: 'Rekapitulasi Jadwal Pemeliharaan Berkala',
        subtitle: 'Rencana & Pelaksanaan Inspeksi / Perbaikan Fasilitas Keselamatan Jalan',
        orientation: 'landscape',
        printedBy: user.full_name,
        summaryBadge: `${schedules.length} Jadwal`,
        fileNamePrefix: 'sifaskes_jadwal',
        columns: ['Kode Jadwal', 'Fasilitas', 'Jenis Jadwal', 'Rencana → Tenggat', 'Pelaksana', 'Status'],
        rows: schedules.map((s) => [
          s.schedule_code,
          `${s.facility_name || '-'}${s.district_name ? ` (${s.district_name})` : ''}`,
          s.schedule_type,
          `${s.planned_date}${s.due_date ? ` → ${s.due_date}` : ''}`,
          s.assigned_name || 'Belum ditugaskan',
          s.status,
        ]),
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">{titles[mode].h}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{titles[mode].p}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenPrintOps}
            className="glass-btn-secondary px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
            Cetak Rekap
          </button>
          {canShowAddBtn && facilities.length > 0 && (
            <button
              type="button"
              onClick={openModal}
              className="glass-btn-primary px-4 py-2.5 text-xs sm:text-sm rounded-xl flex items-center gap-2 shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Tambah Catatan
            </button>
          )}
        </div>
      </div>

      {facilities.length === 0 && (
        <div className="glass-subtile p-4 rounded-2xl border-amber-300/60 dark:border-amber-400/25 bg-amber-50/75 dark:bg-amber-500/[0.08] text-amber-900 dark:text-amber-200 text-sm flex items-start gap-3">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <span>
            Belum ada fasilitas terdaftar. Tambahkan fasilitas terlebih dahulu di modul Inventarisasi agar dapat dicatat pada pemeriksaan, kerusakan, pemeliharaan, dan jadwal.
          </span>
        </div>
      )}

      {mode === 'schedules' && approachingSchedules.length > 0 && (
        <div className="glass-subtile border-amber-300/60 dark:border-amber-400/25 bg-amber-50/75 dark:bg-amber-500/[0.08] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-sm">
            <Clock className="w-4 h-4 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <span>Pengingat: {approachingSchedules.length} Jadwal Mendekati Tenggat (≤ 7 Hari)</span>
          </div>
          <div className="divide-y divide-amber-200/60 dark:divide-amber-400/20 text-xs text-amber-950 dark:text-amber-100">
            {approachingSchedules.map((s) => (
              <div key={s.id} className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  <span className="font-mono">{s.schedule_code}</span> · {s.facility_name}
                </p>
                <p className="text-amber-800 dark:text-amber-300">
                  {s.schedule_type} · Tenggat:{' '}
                  <span className="font-mono font-semibold">{s.due_date || s.planned_date}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tables */}
      {mode === 'inspections' && (
        <div className="glass-panel p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
            Riwayat Pemeriksaan Kondisi ({inspections.length})
          </h2>
          {inspections.length === 0 ? (
            <p className="glass-subtile text-sm text-slate-500 dark:text-slate-300 py-10 text-center rounded-xl border border-dashed border-slate-300/80 dark:border-white/15">
              Belum ada data pemeriksaan kondisi fasilitas.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-white/15">
              <table className="w-full text-sm">
                <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                  <tr>
                    <th className="py-3 px-4">Kode</th>
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Fasilitas</th>
                    <th className="py-3 px-4">Petugas</th>
                    <th className="py-3 px-4">Kondisi Fisik</th>
                    <th className="py-3 px-4">Operasional</th>
                    <th className="py-3 px-4">Rekomendasi</th>
                    {(canCreateInspection || canDeleteOps) && (
                      <th className="py-3 px-4 text-right">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                  {inspections.map((i) => {
                    const normCond = normalizeConditionStatus(i.physical_condition);
                    const normOp = normalizeOperationalStatus(i.operational_status, normCond);
                    return (
                      <tr
                        key={i.id}
                        className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                      >
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {i.inspection_code}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {i.inspection_date}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">{i.facility_name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{i.district_name}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">{i.inspector_name}</td>
                        <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              normCond === 'Baik' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-rose-300'
                            }
                          >
                            {normCond}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">{normOp}</td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {i.follow_up_recommendation || '-'}
                        </td>
                        {(canCreateInspection || canDeleteOps) && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canCreateInspection && (
                                <button
                                  type="button"
                                  title="Edit Pemeriksaan"
                                  aria-label={`Edit ${i.inspection_code}`}
                                  onClick={() => openEditInspection(i)}
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300 hover:bg-blue-50 dark:hover:bg-sky-400/15 transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                              {canDeleteOps && (
                                <button
                                  type="button"
                                  title="Hapus Pemeriksaan"
                                  aria-label={`Hapus ${i.inspection_code}`}
                                  onClick={() =>
                                    setDeleteTarget({
                                      mode: 'inspections',
                                      id: i.id,
                                      label: `Pemeriksaan ${i.inspection_code}`,
                                    })
                                  }
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {mode === 'damages' && (
        <div className="space-y-5">
          <div className="glass-panel p-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
              Daftar Laporan Kerusakan ({damages.length})
            </h2>
            {damages.length === 0 ? (
              <p className="glass-subtile text-sm text-slate-500 dark:text-slate-300 py-10 text-center rounded-xl border border-dashed border-slate-300/80 dark:border-white/15">
                Belum ada laporan kerusakan tercatat.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-white/15">
                <table className="w-full text-sm">
                  <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                    <tr>
                      <th className="py-3 px-4">No. Laporan</th>
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Fasilitas & Lokasi</th>
                      <th className="py-3 px-4">Uraian</th>
                      <th className="py-3 px-4">Prioritas</th>
                      <th className="py-3 px-4">Status Tindak Lanjut</th>
                      {(canCreateDamage || canDeleteOps) && (
                        <th className="py-3 px-4 text-right">Aksi</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                    {damages.map((d) => (
                      <tr
                        key={d.id}
                        className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                      >
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {d.report_number}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {d.report_date}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-white">{d.facility_name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{d.damage_location}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200 max-w-xs">{d.description}</td>
                        <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              d.priority === 'Darurat'
                                ? 'text-red-700 dark:text-rose-300'
                                : d.priority === 'Tinggi'
                                ? 'text-orange-700 dark:text-amber-300'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {(d.priority === 'Darurat' || d.priority === 'Tinggi') && (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {d.priority}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <select
                            aria-label={`Ubah status ${d.report_number}`}
                            value={d.follow_up_status}
                            onChange={(e) =>
                              handleUpdateDamageStatus(d.id, e.target.value as WorkStatus)
                            }
                            className="glass-input !w-auto px-2.5 py-1.5 text-xs font-medium"
                          >
                            <option value="Menunggu">Menunggu</option>
                            <option value="Dijadwalkan">Dijadwalkan</option>
                            <option value="Dalam proses">Dalam proses</option>
                            <option value="Selesai">Selesai</option>
                            <option value="Ditunda">Ditunda</option>
                            <option value="Tidak dapat dilaksanakan">Tidak dapat dilaksanakan</option>
                          </select>
                        </td>
                        {(canCreateDamage || canDeleteOps) && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canCreateDamage && (
                                <button
                                  type="button"
                                  title="Edit Laporan Kerusakan"
                                  aria-label={`Edit ${d.report_number}`}
                                  onClick={() => openEditDamage(d)}
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300 hover:bg-blue-50 dark:hover:bg-sky-400/15 transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                              {canDeleteOps && (
                                <button
                                  type="button"
                                  title="Hapus Laporan Kerusakan"
                                  aria-label={`Hapus ${d.report_number}`}
                                  onClick={() =>
                                    setDeleteTarget({
                                      mode: 'damages',
                                      id: d.id,
                                      label: `Laporan Kerusakan ${d.report_number}`,
                                    })
                                  }
                                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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

          {damageHistory.length > 0 && (
            <div className="glass-panel p-6">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                Riwayat Perubahan Status Kerusakan
              </h2>
              <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {damageHistory.slice(0, 10).map((h) => (
                  <div
                    key={String(h.id)}
                    className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap justify-between gap-3"
                  >
                    <span className="text-slate-700 dark:text-slate-200">
                      Kerusakan #{String(h.damage_id)}: {String(h.previous_status || 'Baru')} →{' '}
                      <strong className="text-slate-900 dark:text-white">{String(h.new_status)}</strong> oleh{' '}
                      {String(h.changed_by_name || 'Petugas')}
                    </span>
                    <span className="font-mono text-slate-400 dark:text-slate-400">{String(h.changed_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'maintenance' && (
        <div className="glass-panel p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
            Daftar Pekerjaan Perbaikan & Pemeliharaan ({maintenance.length})
          </h2>
          {maintenance.length === 0 ? (
            <p className="glass-subtile text-sm text-slate-500 dark:text-slate-300 py-10 text-center rounded-xl border border-dashed border-slate-300/80 dark:border-white/15">
              Belum ada catatan pekerjaan pemeliharaan.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-white/15">
              <table className="w-full text-sm">
                <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                  <tr>
                    <th className="py-3 px-4">No. Pekerjaan</th>
                    <th className="py-3 px-4">Fasilitas & Lokasi</th>
                    <th className="py-3 px-4">Jenis & Teknisi</th>
                    <th className="py-3 px-4">Kondisi Sebelum → Sesudah</th>
                    <th className="py-3 px-4">Material Terpakai</th>
                    <th className="py-3 px-4">Status Pekerjaan</th>
                    <th className="py-3 px-4 text-right">SPK / Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                  {maintenance.map((m) => (
                    <tr
                      key={m.id}
                      className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {m.work_number}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{m.facility_name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{m.work_location}</p>
                        {m.damage_type && (
                          <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">Kerusakan: {m.damage_type}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-semibold text-slate-800 dark:text-white">{m.work_type}</p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">{m.technician_name || '-'}</p>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {m.condition_before || '-'} →{' '}
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">{m.condition_after || 'Menunggu'}</span>
                        </p>
                        {m.work_result && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[200px]">{m.work_result}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">
                        {m.details && m.details.length > 0
                          ? m.details.map((d) => `${d.material_name} (${d.quantity} ${d.unit})`).join(', ')
                          : 'Belum ada material'}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {canExecuteMaint ? (
                          <select
                            aria-label={`Ubah status pekerjaan ${m.work_number}`}
                            value={m.status}
                            onChange={(e) =>
                              handleUpdateMaintStatus(m.id, e.target.value as WorkStatus)
                            }
                            className="glass-input !w-auto px-2.5 py-1.5 text-xs font-medium"
                          >
                            <option value="Menunggu">Menunggu</option>
                            <option value="Dijadwalkan">Dijadwalkan</option>
                            <option value="Dalam proses">Dalam proses</option>
                            <option value="Selesai">Selesai</option>
                            <option value="Ditunda">Ditunda</option>
                            <option value="Tidak dapat dilaksanakan">Tidak dapat dilaksanakan</option>
                          </select>
                        ) : (
                          <span className="font-semibold text-slate-800 dark:text-white">{m.status}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Cetak SPK / Berita Acara PDF"
                            aria-label={`Cetak SPK ${m.work_number}`}
                            onClick={() => handleExportSpkPdf(m)}
                            className="glass-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-800 dark:text-cyan-200 border-sky-400/30 dark:bg-sky-400/10"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>SPK PDF</span>
                          </button>
                          {canExecuteMaint && (
                            <button
                              type="button"
                              title="Edit Pekerjaan"
                              aria-label={`Edit ${m.work_number}`}
                              onClick={() => openEditMaintenance(m)}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300 hover:bg-blue-50 dark:hover:bg-sky-400/15 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {canDeleteOps && (
                            <button
                              type="button"
                              title="Hapus Pekerjaan"
                              aria-label={`Hapus ${m.work_number}`}
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'maintenance',
                                  id: m.id,
                                  label: `Pekerjaan ${m.work_number}`,
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {mode === 'schedules' && (
        <div className="glass-panel p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
            Daftar Jadwal Pemeliharaan ({schedules.length})
          </h2>
          {schedules.length === 0 ? (
            <p className="glass-subtile text-sm text-slate-500 dark:text-slate-300 py-10 text-center rounded-xl border border-dashed border-slate-300/80 dark:border-white/15">
              Belum ada jadwal pemeliharaan terdaftar.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-white/15">
              <table className="w-full text-sm">
                <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                  <tr>
                    <th className="py-3 px-4">Kode Jadwal</th>
                    <th className="py-3 px-4">Fasilitas</th>
                    <th className="py-3 px-4">Jenis</th>
                    <th className="py-3 px-4">Rencana / Tenggat</th>
                    <th className="py-3 px-4">Pelaksana</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                  {schedules.map((s) => (
                    <tr
                      key={s.id}
                      className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {s.schedule_code}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{s.facility_name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.district_name}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">{s.schedule_type}</td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {s.planned_date} {s.due_date ? `→ ${s.due_date}` : ''}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">
                        {s.assigned_name || 'Belum ditugaskan'}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            s.status === 'Selesai' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                          }
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {s.status !== 'Selesai' && (
                            <button
                              type="button"
                              disabled={completingId === s.id}
                              onClick={() => handleCompleteSchedule(s.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-lg shadow-xs active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
                            >
                              {completingId === s.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              Selesaikan
                            </button>
                          )}
                          {canManageSchedule && (
                            <button
                              type="button"
                              title="Edit Jadwal"
                              aria-label={`Edit ${s.schedule_code}`}
                              onClick={() => openEditSchedule(s)}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300 hover:bg-blue-50 dark:hover:bg-sky-400/15 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {canDeleteOps && (
                            <button
                              type="button"
                              title="Hapus Jadwal"
                              aria-label={`Hapus ${s.schedule_code}`}
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'schedules',
                                  id: s.id,
                                  label: `Jadwal ${s.schedule_code}`,
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Form per Mode */}
      <Modal
        open={showFormModal}
        onClose={() => {
          setShowFormModal(false);
          setEditingId(null);
        }}
        title={editingId ? `Edit ${titles[mode].modal}` : titles[mode].modal}
        subtitle={titles[mode].p}
        maxWidthClass="max-w-3xl"
      >
        {mode === 'inspections' && (
          <form onSubmit={handleSubmitInspection} className="space-y-4">
            {!editingId && (isEffectivelyOffline || restoredDraftAt) && (
              <div className="glass-subtile px-3.5 py-2.5 rounded-xl border-amber-300/60 dark:border-amber-400/30 bg-amber-50/75 dark:bg-amber-500/[0.08] text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                  <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {restoredDraftAt
                      ? `Draf lokal otomatis dipulihkan (${new Date(restoredDraftAt).toLocaleTimeString('id-ID')}).`
                      : 'Mode offline aktif — pemeriksaan disimpan ke antrean perangkat.'}
                  </span>
                </div>
                {restoredDraftAt && (
                  <button
                    type="button"
                    onClick={handleClearOpsDraft}
                    className="text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                  >
                    Bersihkan Draf
                  </button>
                )}
              </div>
            )}
            {error && (
              <div role="alert" className="glass-subtile p-3 rounded-xl border-red-300/60 dark:border-rose-400/30 bg-red-50/80 dark:bg-rose-500/10 text-xs text-red-800 dark:text-rose-200">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Fasilitas *</label>
                <select
                  required
                  disabled={Boolean(editingId)}
                  value={inspFacId}
                  onChange={(e) => setInspFacId(e.target.value)}
                  className={`${INPUT_CLS} disabled:opacity-60`}
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.inventory_code} — {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Tanggal Pemeriksaan *</label>
                <input
                  type="date"
                  required
                  value={inspDate}
                  onChange={(e) => setInspDate(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Kondisi Fisik *</label>
                <select
                  value={inspCond}
                  onChange={(e) => setInspCond(e.target.value as StandardConditionStatus)}
                  className={INPUT_CLS}
                >
                  {STANDARD_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Kondisi Teknis</label>
                <input
                  type="text"
                  value={inspTechCond}
                  onChange={(e) => setInspTechCond(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Status Operasional *</label>
                <select
                  required
                  value={inspOpStatus}
                  onChange={(e) => setInspOpStatus(e.target.value as OperationalStatus)}
                  className={INPUT_CLS}
                >
                  {STANDARD_OPERATIONAL_STATUSES.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Jenis & Tingkat Kerusakan</label>
                <input
                  type="text"
                  value={inspDmgType}
                  onChange={(e) => setInspDmgType(e.target.value)}
                  placeholder="Contoh: Lampu mati / Tiang miring"
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Rekomendasi Tindak Lanjut</label>
              <textarea
                rows={2}
                value={inspRec}
                onChange={(e) => setInspRec(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="glass-btn-secondary px-4 py-2 text-xs rounded-xl"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="glass-btn-primary px-4 py-2 text-xs rounded-xl disabled:opacity-60 flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {submitting ? 'Menyimpan...' : 'Simpan Pemeriksaan'}
              </button>
            </div>
          </form>
        )}

        {mode === 'damages' && (
          <form onSubmit={handleSubmitDamage} className="space-y-4">
            {!editingId && (isEffectivelyOffline || restoredDraftAt) && (
              <div className="glass-subtile px-3.5 py-2.5 rounded-xl border-amber-300/60 dark:border-amber-400/30 bg-amber-50/75 dark:bg-amber-500/[0.08] text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                  <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {restoredDraftAt
                      ? `Draf lokal otomatis dipulihkan (${new Date(restoredDraftAt).toLocaleTimeString('id-ID')}).`
                      : 'Mode offline aktif — laporan kerusakan disimpan ke antrean perangkat.'}
                  </span>
                </div>
                {restoredDraftAt && (
                  <button
                    type="button"
                    onClick={handleClearOpsDraft}
                    className="text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                  >
                    Bersihkan Draf
                  </button>
                )}
              </div>
            )}
            {error && (
              <div role="alert" className="glass-subtile p-3 rounded-xl border-red-300/60 dark:border-rose-400/30 bg-red-50/80 dark:bg-rose-500/10 text-xs text-red-800 dark:text-rose-200">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Fasilitas Terkait *</label>
                <select
                  required
                  disabled={Boolean(editingId)}
                  value={dmgFacId}
                  onChange={(e) => {
                    setDmgFacId(e.target.value);
                    if (!editingId) {
                      setDmgLocation(getFacilityLocation(e.target.value));
                    }
                  }}
                  className={`${INPUT_CLS} disabled:opacity-60`}
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.inventory_code} — {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Tanggal Laporan *</label>
                <input
                  type="date"
                  required
                  value={dmgDate}
                  onChange={(e) => setDmgDate(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Tingkat Prioritas *</label>
                <select
                  value={dmgPriority}
                  onChange={(e) => setDmgPriority(e.target.value as DamagePriority)}
                  className={INPUT_CLS}
                >
                  <option value="Darurat">Darurat</option>
                  <option value="Tinggi">Tinggi</option>
                  <option value="Sedang">Sedang</option>
                  <option value="Rendah">Rendah</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Lokasi Kerusakan *</label>
                <input
                  type="text"
                  required
                  value={dmgLocation}
                  onChange={(e) => setDmgLocation(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Jenis Kerusakan</label>
                <input
                  type="text"
                  value={dmgType}
                  onChange={(e) => setDmgType(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Penyebab (jika diketahui)</label>
                <input
                  type="text"
                  value={dmgCause}
                  onChange={(e) => setDmgCause(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Uraian Kerusakan *</label>
              <textarea
                rows={2}
                required
                value={dmgDesc}
                onChange={(e) => setDmgDesc(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Rekomendasi Penanganan</label>
              <textarea
                rows={2}
                value={dmgRec}
                onChange={(e) => setDmgRec(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="glass-btn-secondary px-4 py-2 text-xs rounded-xl"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="glass-btn-primary px-4 py-2 text-xs rounded-xl disabled:opacity-60 flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {submitting ? 'Menyimpan...' : 'Simpan Laporan Kerusakan'}
              </button>
            </div>
          </form>
        )}

        {mode === 'maintenance' && (
          <form onSubmit={handleSubmitMaintenance} className="space-y-4">
            {error && (
              <div role="alert" className="glass-subtile p-3 rounded-xl border-red-300/60 dark:border-rose-400/30 bg-red-50/80 dark:bg-rose-500/10 text-xs text-red-800 dark:text-rose-200">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Fasilitas Ditangani *</label>
                <select
                  required
                  disabled={Boolean(editingId)}
                  value={mFacId}
                  onChange={(e) => {
                    setMFacId(e.target.value);
                    if (!editingId) {
                      setMLocation(getFacilityLocation(e.target.value));
                    }
                  }}
                  className={`${INPUT_CLS} disabled:opacity-60`}
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.inventory_code} — {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Terkait Laporan Kerusakan</label>
                <select
                  value={mDamageId}
                  onChange={(e) => setMDamageId(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">-- Tidak terkait / Rutin --</option>
                  {damages.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.report_number} ({d.priority})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Jenis Pekerjaan *</label>
                <select
                  value={mType}
                  onChange={(e) => setMType(e.target.value as MaintenanceRecord['work_type'])}
                  className={INPUT_CLS}
                >
                  <option value="Perbaikan">Perbaikan</option>
                  <option value="Pemeliharaan Berkala">Pemeliharaan Berkala</option>
                  <option value="Pemeriksaan Rutin">Pemeriksaan Rutin</option>
                  <option value="Penggantian Komponen">Penggantian Komponen</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Lokasi Pekerjaan *</label>
                <input
                  type="text"
                  required
                  value={mLocation}
                  onChange={(e) => setMLocation(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Tanggal Mulai</label>
                <input
                  type="date"
                  value={mStartDate}
                  onChange={(e) => setMStartDate(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Target Penyelesaian</label>
                <input
                  type="date"
                  value={mTargetDate}
                  onChange={(e) => setMTargetDate(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Petugas / Teknisi</label>
                <select
                  value={mTechId}
                  onChange={(e) => setMTechId(e.target.value)}
                  className={INPUT_CLS}
                >
                  {users.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Status Pekerjaan</label>
                <select
                  value={mStatus}
                  onChange={(e) => setMStatus(e.target.value as WorkStatus)}
                  className={INPUT_CLS}
                >
                  <option value="Menunggu">Menunggu</option>
                  <option value="Dijadwalkan">Dijadwalkan</option>
                  <option value="Dalam proses">Dalam proses</option>
                  <option value="Selesai">Selesai</option>
                  <option value="Ditunda">Ditunda</option>
                  <option value="Tidak dapat dilaksanakan">Tidak dapat dilaksanakan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Biaya (Rp, opsional)</label>
                <input
                  type="number"
                  min="0"
                  value={mCost}
                  onChange={(e) => setMCost(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Kondisi Sebelum Perbaikan</label>
                <select
                  value={mCondBefore}
                  onChange={(e) => setMCondBefore(e.target.value as StandardConditionStatus)}
                  className={INPUT_CLS}
                >
                  {STANDARD_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Jenis Kerusakan</label>
                <input
                  type="text"
                  value={mDamageType}
                  onChange={(e) => setMDamageType(e.target.value)}
                  placeholder="Contoh: Lampu mati / Tiang bengkok / Kabel putus"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Kondisi Sesudah Perbaikan</label>
                <select
                  value={mCondAfter}
                  onChange={(e) => setMCondAfter(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">-- Belum selesai / Otomatis --</option>
                  {STANDARD_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Uraian Pekerjaan *</label>
                <textarea
                  rows={2}
                  required
                  value={mDesc}
                  onChange={(e) => setMDesc(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Hasil Pekerjaan</label>
                <textarea
                  rows={2}
                  value={mWorkResult}
                  onChange={(e) => setMWorkResult(e.target.value)}
                  placeholder="Ringkasan hasil teknis setelah perbaikan..."
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Foto Sebelum Perbaikan</label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setMBeforePhoto(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-amber-50 dark:file:bg-amber-400/15 file:text-amber-800 dark:file:text-amber-200"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Foto Sesudah Perbaikan</label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setMAfterPhoto(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 dark:file:bg-emerald-400/15 file:text-emerald-800 dark:file:text-emerald-200"
                />
              </div>
            </div>
            <div className="space-y-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-800 dark:text-white">Material & Komponen yang Digunakan</p>
                <button
                  type="button"
                  onClick={() =>
                    setMMaterials((prev) => [
                      ...prev,
                      {
                        material_name: '',
                        specification: null,
                        quantity: 1,
                        unit: 'Unit',
                        unit_cost: null,
                        notes: null,
                      },
                    ])
                  }
                  className="text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:text-blue-800 dark:hover:text-cyan-200 hover:underline cursor-pointer"
                >
                  + Tambah Baris Material
                </button>
              </div>
              {mMaterials.map((mat, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    placeholder="Nama material / komponen"
                    value={mat.material_name}
                    onChange={(e) =>
                      setMMaterials((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, material_name: e.target.value } : row))
                      )
                    }
                    className={`${INPUT_CLS} sm:col-span-2 !py-1.5 !text-xs`}
                  />
                  <input
                    type="number"
                    min="1"
                    value={mat.quantity}
                    onChange={(e) =>
                      setMMaterials((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, quantity: Number(e.target.value) } : row
                        )
                      )
                    }
                    className={`${INPUT_CLS} font-mono !py-1.5 !text-xs`}
                  />
                  <input
                    type="text"
                    placeholder="Satuan (Unit/Meter/Set)"
                    value={mat.unit}
                    onChange={(e) =>
                      setMMaterials((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row))
                      )
                    }
                    className={`${INPUT_CLS} !py-1.5 !text-xs`}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="glass-btn-secondary px-4 py-2 text-xs rounded-xl"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="glass-btn-primary px-4 py-2 text-xs rounded-xl disabled:opacity-60 flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {submitting ? 'Menyimpan...' : 'Simpan Pekerjaan'}
              </button>
            </div>
          </form>
        )}

        {mode === 'schedules' && (
          <form onSubmit={handleSubmitSchedule} className="space-y-4">
            {error && (
              <div role="alert" className="glass-subtile p-3 rounded-xl border-red-300/60 dark:border-rose-400/30 bg-red-50/80 dark:bg-rose-500/10 text-xs text-red-800 dark:text-rose-200">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Fasilitas *</label>
                <select
                  required
                  disabled={Boolean(editingId)}
                  value={schFacId}
                  onChange={(e) => setSchFacId(e.target.value)}
                  className={`${INPUT_CLS} disabled:opacity-60`}
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.inventory_code} — {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Jenis Jadwal *</label>
                <select
                  value={schType}
                  onChange={(e) => setSchType(e.target.value as ScheduleRecord['schedule_type'])}
                  className={INPUT_CLS}
                >
                  <option value="Pemeriksaan Rutin">Pemeriksaan Rutin</option>
                  <option value="Pemeliharaan Berkala">Pemeliharaan Berkala</option>
                  <option value="Jadwal Perbaikan">Jadwal Perbaikan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Petugas Pelaksana</label>
                <select
                  value={schAssignedTo}
                  onChange={(e) => setSchAssignedTo(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">-- Pilih Petugas --</option>
                  {users.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Tanggal Rencana *</label>
                <input
                  type="date"
                  required
                  value={schPlannedDate}
                  onChange={(e) => setSchPlannedDate(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Tenggat Penyelesaian</label>
                <input
                  type="date"
                  value={schDueDate}
                  onChange={(e) => setSchDueDate(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Catatan</label>
                <input
                  type="text"
                  value={schNotes}
                  onChange={(e) => setSchNotes(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="glass-btn-secondary px-4 py-2 text-xs rounded-xl"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="glass-btn-primary px-4 py-2 text-xs rounded-xl disabled:opacity-60 flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {submitting ? 'Menyimpan...' : 'Simpan Jadwal'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Konfirmasi Hapus Catatan"
        message={`Apakah Anda yakin ingin menghapus ${deleteTarget?.label || 'catatan ini'}? Tindakan ini tercatat pada Log Audit dan tidak dapat dibatalkan.`}
        loading={deleting}
      />

      <PrintPreviewModal
        spec={printSpec}
        onClose={() => setPrintSpec(null)}
        onAfterPrint={async (printed) => {
          try {
            await apiRequest('api/audit-logs/export-event', {
              method: 'POST',
              body: JSON.stringify({
                report_type: mode,
                summary: `Mencetak ${printed.title}`,
              }),
            });
          } catch {
            // Non-blocking audit log
          }
        }}
      />
    </div>
  );
};
