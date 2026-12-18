import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Plus,
  Eye,
  Trash2,
  CheckCircle2,
  Camera,
  Info,
  Pencil,
  Search,
  Loader2,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Upload,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  History,
  Wrench,
  Sheet,
  TrafficCone,
  Cpu,
  Radio,
  Video,
  MapPin,
  Navigation,
  Printer,
  CloudOff,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile, getAuthToken, resolveAppPath } from '../api/client';
import { AuthorizedImage } from './ui/AuthorizedImage';
import type {
  ConditionStatus,
  District,
  FacilityCategory,
  FacilityRecord,
  FacilitySubcategory,
  InspectionRecord,
  Institution,
  MaintenanceRecord,
  OperationalStatus,
  PhotoRecord,
  RoadSegment,
  StandardConditionStatus,
  UserAccount,
} from '../types';
import {
  APILL_SYSTEM_META,
  APILL_SYSTEM_TYPES,
  getAtcsCapableIntersections,
  getFacilityApillSystem,
  getFacilityLinkedApillId,
  summarizeApillSystems,
  summarizeCctvByAtcsIntersections,
  type ApillSystemType,
} from '../utils/apillSystem';
import {
  calculateCycleTotalFromPhases,
  calculatePhaseTotalSec,
  formatApillCycleSummary,
  formatPhaseDurationsText,
  parsePhaseDurations,
  serializePhaseDurations,
  type ApillPhaseDuration,
} from '../utils/apillTiming';
import {
  STANDARD_CONDITIONS,
  STANDARD_OPERATIONAL_STATUSES,
  normalizeConditionStatus,
  normalizeOperationalStatus,
  parseInventoryImportRows,
  type ParsedInventoryImportRow,
} from '../utils/inventoryValidation';
import { getFacilityVerificationEligibility } from '../utils/dataQuality';
import {
  buildCategoryImportTemplateWorkbook,
  buildFailedImportRowsWorkbook,
} from '../utils/excelTemplates';
import { hasPermission } from '../utils/rbac';
import { buildFacilitiesSheetValues } from '../utils/googleSheets';
import { formatCoordinateValue, formatGeolocationErrorMessage } from '../utils/coordinates';
import type { PrintableDocumentSpec, PrintableExtraSection } from '../utils/printDocument';
import { ApillPhaseTimingEditor } from './ApillPhaseTimingEditor';
import { CoordinatePickerModal } from './CoordinatePickerModal';
import { GoogleSheetsModal } from './GoogleSheetsModal';
import { PrintPreviewModal } from './PrintPreviewModal';
import { RoadSegmentCombobox } from './RoadSegmentCombobox';
import { ConfirmDialog, Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';
import { useOffline } from './OfflineContext';
import { isGoogleSheetsAvailable } from '../utils/googleAuth';
import { isLikelyOfflineOrNetworkError } from '../utils/offlineQueue';

interface FacilitiesViewProps {
  mode:
    | 'all'
    | 'apill'
    | 'cctv'
    | 'zoss'
    | 'pju_conventional'
    | 'pju_solar';
  user: UserAccount;
  facilities: FacilityRecord[];
  districts: District[];
  institutions: Institution[];
  categories: FacilityCategory[];
  subcategories: FacilitySubcategory[];
  roadSegments: RoadSegment[];
  photos: PhotoRecord[];
  inspections?: InspectionRecord[];
  maintenance?: MaintenanceRecord[];
  onRefresh: () => Promise<void>;
}

interface IntegrityIssue {
  facility_id: number;
  inventory_code: string;
  name: string;
  district_name: string;
  issue_type: 'duplicate' | 'unverified_road' | 'missing_coordinates' | 'missing_subcategory' | 'incomplete_metadata';
  severity: 'Tinggi' | 'Sedang' | 'Rendah';
  description: string;
}

interface IntegrityReport {
  summary: {
    total_assets: number;
    total_issues: number;
    duplicates: number;
    unverified_roads: number;
    missing_coordinates: number;
    missing_subcategories: number;
    incomplete_metadata: number;
  };
  issues: IntegrityIssue[];
}

const MODE_TITLES: Record<FacilitiesViewProps['mode'], { title: string; subtitle: string }> = {
  all: {
    title: 'Inventarisasi Perlengkapan Keselamatan Jalan',
    subtitle:
      'Pendataan terstandar seluruh kategori dan subkategori perlengkapan keselamatan jalan terhubung ke master ruas jalan nasional Sulawesi Selatan.',
  },
  apill: {
    title: 'Modul APILL (Alat Pemberi Isyarat Lalu Lintas)',
    subtitle:
      'Pendataan simpang, kaki simpang, tiang, lampu, controller, kelistrikan, jaringan, dan status operasional APILL.',
  },
  cctv: {
    title: 'Modul CCTV Lalu Lintas',
    subtitle:
      'Pendataan kamera CCTV lalu lintas berdasarkan persimpangan APILL yang sudah bersistem ATCS dan SEMI ATCS di Sulawesi Selatan.',
  },
  zoss: {
    title: 'Modul Zona Selamat Sekolah (ZoSS)',
    subtitle:
      'Pendataan lokasi sekolah pada ruas jalan serta inventarisasi rambu, marka, zebra cross, rumble strip, speed hump, dan pengaman pejalan kaki.',
  },
  pju_conventional: {
    title: 'Modul PJU Konvensional (PLN)',
    subtitle:
      'Pendataan penerangan jalan umum bersumber listrik PLN: tiang, panel MCB/grounding, lampu, dan status operasional.',
  },
  pju_solar: {
    title: 'Modul PJU Tenaga Surya (PJUTS)',
    subtitle:
      'Pendataan PJU energi matahari: panel surya, baterai, solar charge controller (MPPT/PWM), dan lampu LED sesuai data aktual.',
  },
};

const INPUT_CLS = 'glass-input w-full px-3 py-2 text-sm';

const FILTER_SELECT_CLS = 'glass-input w-full px-3 py-2 text-xs sm:text-sm';

function conditionBadgeClass(cond: string): string {
  const norm = normalizeConditionStatus(cond, 'Belum Disurvei');
  if (norm === 'Baik') return 'bg-emerald-50/90 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-400/30';
  if (norm === 'Rusak Ringan') return 'bg-amber-50/90 dark:bg-amber-400/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-400/30';
  if (norm === 'Rusak Sedang') return 'bg-orange-50/90 dark:bg-orange-400/15 text-orange-800 dark:text-orange-300 border-orange-200 dark:border-orange-400/30';
  if (norm === 'Rusak Berat') return 'bg-red-50/90 dark:bg-rose-400/15 text-red-800 dark:text-rose-300 border-red-200 dark:border-rose-400/30';
  if (norm === 'Belum Disurvei') return 'bg-slate-100/90 dark:bg-white/[0.08] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/15';
  return 'bg-rose-100/90 dark:bg-rose-500/20 text-rose-900 dark:text-rose-200 border-rose-300 dark:border-rose-400/35';
}

function operationalBadgeClass(op: string, condHint?: string): string {
  const norm = normalizeOperationalStatus(op, condHint);
  if (norm === 'Berfungsi Normal') return 'bg-emerald-50/90 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-400/30';
  if (norm === 'Berfungsi Sebagian') return 'bg-amber-50/90 dark:bg-amber-400/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-400/30';
  if (norm === 'Dalam Perbaikan') return 'bg-blue-50/90 dark:bg-sky-400/15 text-blue-800 dark:text-sky-300 border-blue-200 dark:border-sky-400/30';
  if (norm === 'Belum Dioperasikan') return 'bg-slate-100/90 dark:bg-white/[0.08] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/15';
  return 'bg-red-50/90 dark:bg-rose-400/15 text-red-800 dark:text-rose-300 border-red-200 dark:border-rose-400/30';
}

export const FacilitiesView: React.FC<FacilitiesViewProps> = ({
  mode,
  user,
  facilities,
  districts,
  institutions,
  categories,
  subcategories,
  roadSegments,
  photos,
  inspections = [],
  maintenance = [],
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { isEffectivelyOffline, enqueueSubmission, saveDraft, getDraft, clearDraft } = useOffline();
  const googleSheetsVisible = isGoogleSheetsAvailable(isEffectivelyOffline);
  const [restoredDraftAt, setRestoredDraftAt] = useState<string | null>(null);

  // Multi-filters
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterDistrict, setFilterDistrict] = useState('all');
  const [filterRoad, setFilterRoad] = useState('all');
  const [filterCondition, setFilterCondition] = useState('all');
  const [filterOperational, setFilterOperational] = useState('all');
  const [filterYear, setFilterYear] = useState('all');
  const [filterAuthority, setFilterAuthority] = useState('all');
  const [filterApillSystem, setFilterApillSystem] = useState<'all' | ApillSystemType>('all');
  const [filterCctvSys, setFilterCctvSys] = useState<'all' | 'ATCS' | 'SEMI ATCS'>('all');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedFacility, setSelectedFacility] = useState<FacilityRecord | null>(null);
  const [editingFacility, setEditingFacility] = useState<FacilityRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FacilityRecord | null>(null);
  const [showIntegrityModal, setShowIntegrityModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  const [sheetsModalMode, setSheetsModalMode] = useState<'export' | 'import_facilities'>('export');
  const [coordPickerTarget, setCoordPickerTarget] = useState<'create' | 'edit' | null>(null);
  const [locatingGpsFor, setLocatingGpsFor] = useState<'create' | 'edit' | null>(null);
  const [printSpec, setPrintSpec] = useState<PrintableDocumentSpec | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<PhotoRecord | null>(null);

  const [deleting, setDeleting] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateMatches, setDuplicateMatches] = useState<Array<{ inventory_code: string; name: string; reason: string }>>([]);

  // Integrity check state
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);

  // Excel & Google Sheets import state
  const [importRows, setImportRows] = useState<ParsedInventoryImportRow[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importSource, setImportSource] = useState<'excel' | 'google_sheets'>('excel');
  const [skipImportDuplicates, setSkipImportDuplicates] = useState(true);
  const [importingBatch, setImportingBatch] = useState(false);
  const [templateCategoryCode, setTemplateCategoryCode] = useState<string>('ALL');
  const [importServerErrors, setImportServerErrors] = useState<string[]>([]);

  useEffect(() => {
    if (mode === 'apill') setTemplateCategoryCode('APILL');
    else if (mode === 'cctv') setTemplateCategoryCode('CCTV');
    else if (mode === 'zoss') setTemplateCategoryCode('ZOSS');
    else if (mode === 'pju_conventional') setTemplateCategoryCode('PJU_PLN');
    else if (mode === 'pju_solar') setTemplateCategoryCode('PJU_SOLAR');
    else setTemplateCategoryCode('ALL');
  }, [mode]);

  // Create form standardized 24 fields
  const defaultCategoryId = useMemo(() => {
    if (mode === 'apill') return String(categories.find((c) => c.code === 'APILL')?.id || '');
    if (mode === 'cctv') return String(categories.find((c) => c.code === 'CCTV')?.id || '');
    if (mode === 'zoss') return String(categories.find((c) => c.code === 'ZOSS')?.id || '');
    if (mode === 'pju_conventional') return String(categories.find((c) => c.code === 'PJU_PLN')?.id || '');
    if (mode === 'pju_solar') return String(categories.find((c) => c.code === 'PJU_SOLAR')?.id || '');
    return String(categories.find((c) => c.code === 'RAMBU')?.id || categories[0]?.id || '');
  }, [mode, categories]);

  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [subcategoryId, setSubcategoryId] = useState('');
  const [inventoryCode, setInventoryCode] = useState('');
  const [name, setName] = useState('');
  const [province, setProvince] = useState('Sulawesi Selatan');
  const [districtId, setDistrictId] = useState(String(districts[0]?.id || ''));
  const [subdistrict, setSubdistrict] = useState('');
  const [roadSegmentId, setRoadSegmentId] = useState('');
  const [locationName, setLocationName] = useState('');
  const [sta, setSta] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [procurementYear, setProcurementYear] = useState('');
  const [installationYear, setInstallationYear] = useState('');
  const [unitCount, setUnitCount] = useState('1');
  const [unitLabel, setUnitLabel] = useState('Unit');
  const [brandModel, setBrandModel] = useState('');
  const [technicalSpecs, setTechnicalSpecs] = useState('');
  const [conditionStatus, setConditionStatus] = useState<StandardConditionStatus>('Baik');
  const [operationalStatus, setOperationalStatus] = useState<OperationalStatus>('Berfungsi Normal');
  const [lastInspectionDate, setLastInspectionDate] = useState(new Date().toISOString().slice(0, 10));
  const [surveyorName, setSurveyorName] = useState(user.full_name);
  const [assetOwnerId, setAssetOwnerId] = useState('1');
  const [managingInstitutionId, setManagingInstitutionId] = useState('1');
  const [maintenanceInstitutionId, setMaintenanceInstitutionId] = useState('1');
  const [authorityStatus, setAuthorityStatus] = useState('Kewenangan Penuh BPTD');
  const [assetControlStatus, setAssetControlStatus] = useState('Aset Milik BPTD');
  const [budgetSource, setBudgetSource] = useState('APBN');
  const [notes, setNotes] = useState('');
  const [createPhotoFile, setCreatePhotoFile] = useState<File | null>(null);

  // Edit facility modal states (all fields editable)
  const [editCatId, setEditCatId] = useState('');
  const [editSubcatId, setEditSubcatId] = useState('');
  const [editName, setEditName] = useState('');
  const [editProvince, setEditProvince] = useState('Sulawesi Selatan');
  const [editDistrictId, setEditDistrictId] = useState('');
  const [editSubdistrict, setEditSubdistrict] = useState('');
  const [editRoadId, setEditRoadId] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editSta, setEditSta] = useState('');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');
  const [editProcYear, setEditProcYear] = useState('');
  const [editInstYear, setEditInstYear] = useState('');
  const [editUnits, setEditUnits] = useState('1');
  const [editUnitLabel, setEditUnitLabel] = useState('Unit');
  const [editBrandModel, setEditBrandModel] = useState('');
  const [editTechSpecs, setEditTechSpecs] = useState('');
  const [editCondition, setEditCondition] = useState<StandardConditionStatus>('Baik');
  const [editOperational, setEditOperational] = useState<OperationalStatus>('Berfungsi Normal');
  const [editLastInsp, setEditLastInsp] = useState('');
  const [editSurveyor, setEditSurveyor] = useState('');
  const [editOwnerId, setEditOwnerId] = useState('1');
  const [editMgrId, setEditMgrId] = useState('1');
  const [editMaintId, setEditMaintId] = useState('1');
  const [editAuthority, setEditAuthority] = useState('Kewenangan Penuh BPTD');
  const [editControl, setEditControl] = useState('Aset Milik BPTD');
  const [editBudget, setEditBudget] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Edit technical submodule states
  const [eApillLegs, setEApillLegs] = useState('');
  const [eApillPoles, setEApillPoles] = useState('');
  const [eApillLamps, setEApillLamps] = useState('');
  const [eApillCtrlType, setEApillCtrlType] = useState('ATCS');
  const [eApillIntersectionType, setEApillIntersectionType] = useState('Bersinyal');
  const [eApillCtrlModel, setEApillCtrlModel] = useState('');
  const [eApillPhaseCount, setEApillPhaseCount] = useState('');
  const [eApillCycleTimeSec, setEApillCycleTimeSec] = useState('');
  const [eApillTimingMode, setEApillTimingMode] = useState('');
  const [eApillPhases, setEApillPhases] = useState<ApillPhaseDuration[]>([]);
  const [eCamApillFacilityId, setECamApillFacilityId] = useState('');
  const [eCamIp, setECamIp] = useState('');
  const [eCamNvr, setECamNvr] = useState('');
  const [eCamChannel, setECamChannel] = useState('');
  const [eCamRtsp, setECamRtsp] = useState('');
  const [eCamConn, setECamConn] = useState('Belum Terhubung / Offline');
  const [eZossSchool, setEZossSchool] = useState('');
  const [eZossRoad, setEZossRoad] = useState('');
  const [eCpjuCode, setECpjuCode] = useState('');
  const [eCpjuPoles, setECpjuPoles] = useState('');
  const [eCpjuPlnId, setECpjuPlnId] = useState('');
  const [eCpjuPowerVa, setECpjuPowerVa] = useState('');
  const [eCpjuLampType, setECpjuLampType] = useState('');
  const [eCpjuLampWatt, setECpjuLampWatt] = useState('');
  const [eSpjuCode, setESpjuCode] = useState('');
  const [eSpjuPanelType, setESpjuPanelType] = useState('');
  const [eSpjuPanelWp, setESpjuPanelWp] = useState('');
  const [eSpjuBatType, setESpjuBatType] = useState('');
  const [eSpjuBatAh, setESpjuBatAh] = useState('');
  const [eSpjuCtrlType, setESpjuCtrlType] = useState('');
  const [eSpjuLampWatt, setESpjuLampWatt] = useState('');

  // Specialized APILL states
  const [apillLegs, setApillLegs] = useState('');
  const [apillPoles, setApillPoles] = useState('');
  const [apillLamps, setApillLamps] = useState('');
  const [apillCtrlType, setApillCtrlType] = useState('ATCS');
  const [apillIntersectionType, setApillIntersectionType] = useState('Bersinyal');
  const [apillCtrlModel, setApillCtrlModel] = useState('');
  const [apillPhaseCount, setApillPhaseCount] = useState('');
  const [apillCycleTimeSec, setApillCycleTimeSec] = useState('');
  const [apillTimingMode, setApillTimingMode] = useState('');
  const [apillPhases, setApillPhases] = useState<ApillPhaseDuration[]>([]);

  // Specialized CCTV (ATCS / SEMI ATCS intersection) states
  const [camApillFacilityId, setCamApillFacilityId] = useState('');
  const [camIp, setCamIp] = useState('');
  const [camNvr, setCamNvr] = useState('');
  const [camChannel, setCamChannel] = useState('');
  const [camRtsp, setCamRtsp] = useState('');

  // Specialized ZoSS states
  const [zossSchool, setZossSchool] = useState('');
  const [zossRoadName, setZossRoadName] = useState('');

  // Specialized PJU Konvensional states
  const [cpjuCode, setCpjuCode] = useState('');
  const [cpjuPoles, setCpjuPoles] = useState('');
  const [cpjuPlnId, setCpjuPlnId] = useState('');
  const [cpjuPowerVa, setCpjuPowerVa] = useState('');
  const [cpjuPhase, setCpjuPhase] = useState('Belum Tersedia');
  const [cpjuMcb, setCpjuMcb] = useState('');
  const [cpjuControl, setCpjuControl] = useState('Belum Tersedia');
  const [cpjuLampType, setCpjuLampType] = useState('Belum Tersedia');
  const [cpjuLampWatt, setCpjuLampWatt] = useState('');
  const [cpjuLampStatus, setCpjuLampStatus] = useState('Belum Diperiksa');

  // Specialized PJU Tenaga Surya states
  const [spjuCode, setSpjuCode] = useState('');
  const [spjuPanelType, setSpjuPanelType] = useState('');
  const [spjuPanelWp, setSpjuPanelWp] = useState('');
  const [spjuBatType, setSpjuBatType] = useState('Belum Tersedia');
  const [spjuBatAh, setSpjuBatAh] = useState('');
  const [spjuCtrlType, setSpjuCtrlType] = useState('Belum Tersedia');
  const [spjuLampWatt, setSpjuLampWatt] = useState('');
  const [spjuLampStatus, setSpjuLampStatus] = useState('Belum Diperiksa');

  // Detail modal inline sub-items & photo upload
  const [newZossItemType, setNewZossItemType] = useState('Rambu Kawasan Sekolah');
  const [newZossQty, setNewZossQty] = useState('1');
  const [addingZoss, setAddingZoss] = useState(false);
  const [detailPhotoFile, setDetailPhotoFile] = useState<File | null>(null);
  const [uploadingDetailPhoto, setUploadingDetailPhoto] = useState(false);

  const canManage = hasPermission(user.role, 'manage_facilities');
  const canVerify = hasPermission(user.role, 'verify_data');
  const canDelete = user.role === 'super_admin' || user.role === 'admin';

  const activeCategory = useMemo(
    () => categories.find((c) => String(c.id) === categoryId),
    [categories, categoryId]
  );

  const createSubcategories = useMemo(
    () => subcategories.filter((s) => String(s.category_id) === String(categoryId)),
    [subcategories, categoryId]
  );

  const editSubcategories = useMemo(
    () => subcategories.filter((s) => String(s.category_id) === String(editCatId)),
    [subcategories, editCatId]
  );

  const editActiveCategory = useMemo(
    () => categories.find((c) => String(c.id) === String(editCatId)),
    [categories, editCatId]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    facilities.forEach((f) => {
      if (f.procurement_year) years.add(String(f.procurement_year));
    });
    return Array.from(years).sort().reverse();
  }, [facilities]);

  const apillSummary = useMemo(
    () =>
      summarizeApillSystems(
        facilities.filter((f) => f.category_code === 'APILL' || f.module_key === 'apill'),
        districts
      ),
    [facilities, districts]
  );

  const atcsCapableIntersections = useMemo(
    () => getAtcsCapableIntersections(facilities),
    [facilities]
  );

  const cctvSummary = useMemo(
    () => summarizeCctvByAtcsIntersections(facilities),
    [facilities]
  );

  const filteredCctvIntersections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cctvSummary.intersections.filter((entry) => {
      if (filterCctvSys !== 'all' && entry.systemType !== filterCctvSys) return false;
      if (filterDistrict !== 'all' && String(entry.apillFacility.district_id) !== filterDistrict) {
        return false;
      }
      if (q) {
        const hit =
          entry.apillFacility.name.toLowerCase().includes(q) ||
          entry.apillFacility.inventory_code.toLowerCase().includes(q) ||
          entry.apillFacility.location_name.toLowerCase().includes(q) ||
          entry.apillFacility.district_name.toLowerCase().includes(q) ||
          entry.systemType.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [cctvSummary, filterCctvSys, filterDistrict, search]);

  const visibleFacilities = useMemo(() => {
    return facilities.filter((f) => {
      if (mode === 'cctv') {
        if (f.module_key !== 'cctv' && f.category_code !== 'CCTV') return false;
        if (filterCctvSys !== 'all') {
          const cam = (f.cctv_cameras || [])[0] as Record<string, unknown> | undefined;
          const sys = String(cam?.apill_system_type || '').toUpperCase();
          if (sys !== filterCctvSys) return false;
        }
      } else if (mode !== 'all' && f.module_key !== mode) {
        return false;
      }
      if (filterCategory !== 'all' && f.category_code !== filterCategory) return false;
      if (filterDistrict !== 'all' && String(f.district_id) !== filterDistrict) return false;
      if (filterRoad !== 'all' && String(f.road_segment_id || '') !== filterRoad) return false;
      if (filterCondition !== 'all' && normalizeConditionStatus(f.condition_status) !== filterCondition) {
        return false;
      }
      if (
        filterOperational !== 'all' &&
        normalizeOperationalStatus(f.operational_status, f.condition_status) !== filterOperational
      ) {
        return false;
      }
      if (filterYear !== 'all' && String(f.procurement_year || '') !== filterYear) return false;
      if (filterAuthority !== 'all' && f.asset_control_status !== filterAuthority) return false;
      if (filterApillSystem !== 'all' && getFacilityApillSystem(f) !== filterApillSystem) {
        return false;
      }

      const q = search.trim().toLowerCase();
      if (q) {
        const apillSys = (getFacilityApillSystem(f) || '').toLowerCase();
        const cam = (f.cctv_cameras || [])[0] as Record<string, unknown> | undefined;
        const linkedIntersection = String(cam?.apill_intersection_name || '').toLowerCase();
        const hit =
          f.inventory_code.toLowerCase().includes(q) ||
          f.name.toLowerCase().includes(q) ||
          f.location_name.toLowerCase().includes(q) ||
          (f.segment_name || '').toLowerCase().includes(q) ||
          (f.segment_number || '').toLowerCase().includes(q) ||
          (f.subcategory_name || '').toLowerCase().includes(q) ||
          (f.brand_model || '').toLowerCase().includes(q) ||
          linkedIntersection.includes(q) ||
          apillSys.includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    facilities,
    mode,
    filterCctvSys,
    filterCategory,
    filterDistrict,
    filterRoad,
    filterCondition,
    filterOperational,
    filterYear,
    filterAuthority,
    filterApillSystem,
    search,
  ]);

  const uploadFacilityPhoto = async (entityType: string, entityId: number, file: File, photoCategory: string) => {
    const fd = new FormData();
    fd.append('upload_kind', 'photo');
    fd.append('entity_type', entityType);
    fd.append('entity_id', String(entityId));
    fd.append('photo_category', photoCategory);
    fd.append('file', file);
    await apiRequest('api/media/upload', {
      method: 'POST',
      body: fd,
    });
  };

  const resetFilters = () => {
    setSearch('');
    setFilterCategory('all');
    setFilterDistrict('all');
    setFilterRoad('all');
    setFilterCondition('all');
    setFilterOperational('all');
    setFilterYear('all');
    setFilterAuthority('all');
    setFilterApillSystem('all');
    setFilterCctvSys('all');
  };

  const openCreateModal = () => {
    setCategoryId(defaultCategoryId);
    setSubcategoryId('');
    if (!districtId && districts[0]) setDistrictId(String(districts[0].id));
    setApillCtrlType('ATCS');
    setApillIntersectionType('Bersinyal');
    setApillPhaseCount('');
    setApillCycleTimeSec('');
    setApillTimingMode('');
    setApillPhases([]);
    setCamApillFacilityId('');
    setCamIp('');
    setCamNvr('');
    setCamChannel('');
    setCamRtsp('');
    setFormError(null);
    setDuplicateMatches([]);
    setCreatePhotoFile(null);
    setRestoredDraftAt(null);
    setShowCreateModal(true);

    void getDraft('facility_create').then((draft) => {
      if (!draft?.data) return;
      const d = draft.data;
      if (typeof d.categoryId === 'string' && d.categoryId) setCategoryId(d.categoryId);
      if (typeof d.subcategoryId === 'string') setSubcategoryId(d.subcategoryId);
      if (typeof d.inventoryCode === 'string') setInventoryCode(d.inventoryCode);
      if (typeof d.name === 'string') setName(d.name);
      if (typeof d.province === 'string' && d.province) setProvince(d.province);
      if (typeof d.districtId === 'string' && d.districtId) setDistrictId(d.districtId);
      if (typeof d.subdistrict === 'string') setSubdistrict(d.subdistrict);
      if (typeof d.roadSegmentId === 'string') setRoadSegmentId(d.roadSegmentId);
      if (typeof d.locationName === 'string') setLocationName(d.locationName);
      if (typeof d.sta === 'string') setSta(d.sta);
      if (typeof d.latitude === 'string') setLatitude(d.latitude);
      if (typeof d.longitude === 'string') setLongitude(d.longitude);
      if (typeof d.procurementYear === 'string') setProcurementYear(d.procurementYear);
      if (typeof d.installationYear === 'string') setInstallationYear(d.installationYear);
      if (typeof d.unitCount === 'string' && d.unitCount) setUnitCount(d.unitCount);
      if (typeof d.unitLabel === 'string' && d.unitLabel) setUnitLabel(d.unitLabel);
      if (typeof d.brandModel === 'string') setBrandModel(d.brandModel);
      if (typeof d.technicalSpecs === 'string') setTechnicalSpecs(d.technicalSpecs);
      if (typeof d.conditionStatus === 'string') {
        setConditionStatus(normalizeConditionStatus(d.conditionStatus));
      }
      if (typeof d.operationalStatus === 'string') {
        setOperationalStatus(normalizeOperationalStatus(d.operationalStatus));
      }
      if (typeof d.notes === 'string') setNotes(d.notes);
      setRestoredDraftAt(draft.updatedAt);
    });
  };

  useEffect(() => {
    if (!showCreateModal || !canManage) return;
    const hasContent = Boolean(
      name.trim() ||
        locationName.trim() ||
        inventoryCode.trim() ||
        brandModel.trim() ||
        technicalSpecs.trim() ||
        notes.trim() ||
        sta.trim()
    );
    if (!hasContent) return;
    const timer = window.setTimeout(() => {
      void saveDraft('facility_create', `Draf Fasilitas: ${name.trim() || locationName.trim() || 'Baru'}`, {
        categoryId,
        subcategoryId,
        inventoryCode,
        name,
        province,
        districtId,
        subdistrict,
        roadSegmentId,
        locationName,
        sta,
        latitude,
        longitude,
        procurementYear,
        installationYear,
        unitCount,
        unitLabel,
        brandModel,
        technicalSpecs,
        conditionStatus,
        operationalStatus,
        notes,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    showCreateModal,
    canManage,
    saveDraft,
    categoryId,
    subcategoryId,
    inventoryCode,
    name,
    province,
    districtId,
    subdistrict,
    roadSegmentId,
    locationName,
    sta,
    latitude,
    longitude,
    procurementYear,
    installationYear,
    unitCount,
    unitLabel,
    brandModel,
    technicalSpecs,
    conditionStatus,
    operationalStatus,
    notes,
  ]);

  const handleClearCreateDraft = () => {
    setInventoryCode('');
    setName('');
    setSubcategoryId('');
    setSubdistrict('');
    setRoadSegmentId('');
    setLocationName('');
    setLatitude('');
    setLongitude('');
    setSta('');
    setProcurementYear('');
    setInstallationYear('');
    setBrandModel('');
    setTechnicalSpecs('');
    setNotes('');
    setRestoredDraftAt(null);
    void clearDraft('facility_create');
  };

  const openCreateCctvForIntersection = (apillFac: FacilityRecord) => {
    const cctvCatId = String(categories.find((c) => c.code === 'CCTV')?.id || defaultCategoryId);
    setCategoryId(cctvCatId);
    setSubcategoryId('');
    setCamApillFacilityId(String(apillFac.id));
    setName(`CCTV ${apillFac.name}`);
    setDistrictId(String(apillFac.district_id));
    setSubdistrict(apillFac.subdistrict || '');
    setRoadSegmentId(apillFac.road_segment_id ? String(apillFac.road_segment_id) : '');
    setLocationName(apillFac.location_name || apillFac.name);
    setSta(apillFac.sta || '');
    setLatitude(apillFac.latitude !== null ? String(apillFac.latitude) : '');
    setLongitude(apillFac.longitude !== null ? String(apillFac.longitude) : '');
    setCamIp('');
    setCamNvr('');
    setCamChannel('');
    setCamRtsp('');
    setFormError(null);
    setDuplicateMatches([]);
    setCreatePhotoFile(null);
    setRestoredDraftAt(null);
    setShowCreateModal(true);
  };

  const openEditModal = (fac: FacilityRecord) => {
    setEditingFacility(fac);
    setEditCatId(String(fac.category_id));
    setEditSubcatId(fac.subcategory_id ? String(fac.subcategory_id) : '');
    setEditName(fac.name);
    setEditProvince(fac.province || 'Sulawesi Selatan');
    setEditDistrictId(String(fac.district_id));
    setEditSubdistrict(fac.subdistrict || '');
    setEditRoadId(fac.road_segment_id ? String(fac.road_segment_id) : '');
    setEditLocation(fac.location_name);
    setEditSta(fac.sta || '');
    setEditLat(fac.latitude !== null ? String(fac.latitude) : '');
    setEditLng(fac.longitude !== null ? String(fac.longitude) : '');
    setEditProcYear(fac.procurement_year !== null ? String(fac.procurement_year) : '');
    setEditInstYear(fac.installation_year !== null && fac.installation_year !== undefined ? String(fac.installation_year) : '');
    setEditUnits(String(fac.unit_count || 1));
    setEditUnitLabel(fac.unit_label || 'Unit');
    setEditBrandModel(fac.brand_model || '');
    setEditTechSpecs(fac.technical_specs || '');
    setEditCondition(normalizeConditionStatus(fac.condition_status));
    setEditOperational(normalizeOperationalStatus(fac.operational_status, fac.condition_status));
    setEditLastInsp(fac.last_inspection_date || '');
    setEditSurveyor(fac.surveyor_name || user.full_name);
    setEditOwnerId(String(fac.asset_owner_id));
    setEditMgrId(String(fac.managing_institution_id));
    setEditMaintId(String(fac.maintenance_institution_id));
    setEditAuthority(fac.bptd_authority_status);
    setEditControl(fac.asset_control_status);
    setEditBudget(fac.budget_source || '');
    setEditNotes(fac.notes || '');
    setEditPhotoFile(null);
    setEditError(null);

    const tl = (fac.traffic_light || {}) as Record<string, unknown>;
    const parsedPhases = parsePhaseDurations(tl.phase_durations_json);
    setEApillLegs(tl.intersection_legs ? String(tl.intersection_legs) : '');
    setEApillPoles(tl.pole_count ? String(tl.pole_count) : '');
    setEApillLamps(tl.lamp_count ? String(tl.lamp_count) : '');
    setEApillCtrlType(tl.controller_type ? String(tl.controller_type) : 'ATCS');
    setEApillIntersectionType(tl.intersection_type ? String(tl.intersection_type) : 'Bersinyal');
    setEApillCtrlModel(tl.controller_brand_model ? String(tl.controller_brand_model) : '');
    setEApillPhaseCount(
      tl.phase_count ? String(tl.phase_count) : parsedPhases.length > 0 ? String(parsedPhases.length) : ''
    );
    setEApillCycleTimeSec(
      tl.cycle_time_sec
        ? String(tl.cycle_time_sec)
        : parsedPhases.length > 0
        ? String(calculateCycleTotalFromPhases(parsedPhases))
        : ''
    );
    setEApillTimingMode(tl.timing_mode ? String(tl.timing_mode) : '');
    setEApillPhases(parsedPhases);

    const cam = ((fac.cctv_cameras || [])[0] || {}) as Record<string, unknown>;
    const linkedApillId = getFacilityLinkedApillId(fac);
    setECamApillFacilityId(linkedApillId ? String(linkedApillId) : '');
    setECamIp(cam.ip_address ? String(cam.ip_address) : '');
    setECamNvr(cam.nvr_name ? String(cam.nvr_name) : '');
    setECamChannel(cam.channel_number ? String(cam.channel_number) : '');
    setECamRtsp(cam.rtsp_endpoint ? String(cam.rtsp_endpoint) : '');
    setECamConn(cam.connection_status ? String(cam.connection_status) : 'Belum Terhubung / Offline');

    const zoss = (fac.zoss_location || {}) as Record<string, unknown>;
    setEZossSchool(zoss.school_name ? String(zoss.school_name) : '');
    setEZossRoad(zoss.road_name ? String(zoss.road_name) : '');

    const cp = (fac.conventional_pju || {}) as Record<string, unknown>;
    const cpPnl = (fac.conventional_pju_panel || {}) as Record<string, unknown>;
    const cpLmp = (fac.conventional_pju_lamp || {}) as Record<string, unknown>;
    setECpjuCode(cp.pju_code ? String(cp.pju_code) : '');
    setECpjuPoles(cp.pole_count ? String(cp.pole_count) : '');
    setECpjuPlnId(cpPnl.pln_customer_id ? String(cpPnl.pln_customer_id) : '');
    setECpjuPowerVa(cpPnl.installed_power_va ? String(cpPnl.installed_power_va) : '');
    setECpjuLampType(cpLmp.lamp_type ? String(cpLmp.lamp_type) : '');
    setECpjuLampWatt(cpLmp.lamp_power_watt ? String(cpLmp.lamp_power_watt) : '');

    const sp = (fac.solar_pju || {}) as Record<string, unknown>;
    const spPnl = (fac.solar_pju_panel || {}) as Record<string, unknown>;
    const spBat = (fac.solar_pju_battery || {}) as Record<string, unknown>;
    const spCtrl = (fac.solar_pju_controller || {}) as Record<string, unknown>;
    const spLmp = (fac.solar_pju_lamp || {}) as Record<string, unknown>;
    setESpjuCode(sp.pju_code ? String(sp.pju_code) : '');
    setESpjuPanelType(spPnl.panel_type ? String(spPnl.panel_type) : '');
    setESpjuPanelWp(spPnl.capacity_wp ? String(spPnl.capacity_wp) : '');
    setESpjuBatType(spBat.battery_type ? String(spBat.battery_type) : '');
    setESpjuBatAh(spBat.capacity_ah ? String(spBat.capacity_ah) : '');
    setESpjuCtrlType(spCtrl.controller_type ? String(spCtrl.controller_type) : '');
    setESpjuLampWatt(spLmp.lamp_power_watt ? String(spLmp.lamp_power_watt) : '');
  };

  const submitFacility = async (allowDuplicate = false) => {
    setFormError(null);
    if (!allowDuplicate) setDuplicateMatches([]);
    setSubmitting(true);

    try {
      const modKey = activeCategory?.module_key || 'general';
      const payload: Record<string, unknown> = {
        inventory_code: inventoryCode.trim() || null,
        name: name.trim(),
        category_id: Number(categoryId),
        subcategory_id: subcategoryId ? Number(subcategoryId) : null,
        province: province.trim() || 'Sulawesi Selatan',
        district_id: Number(districtId),
        subdistrict: subdistrict.trim() || null,
        road_segment_id: roadSegmentId ? Number(roadSegmentId) : null,
        location_name: locationName.trim(),
        sta: sta.trim() || null,
        latitude: latitude.trim() ? Number(latitude) : null,
        longitude: longitude.trim() ? Number(longitude) : null,
        procurement_year: procurementYear.trim() ? Number(procurementYear) : null,
        installation_year: installationYear.trim() ? Number(installationYear) : null,
        unit_count: Number(unitCount || 1),
        unit_label: unitLabel.trim() || 'Unit',
        brand_model: brandModel.trim() || null,
        technical_specs: technicalSpecs.trim() || null,
        condition_status: conditionStatus,
        operational_status: operationalStatus,
        last_inspection_date: lastInspectionDate || null,
        surveyor_name: surveyorName.trim() || user.full_name,
        asset_owner_id: Number(assetOwnerId),
        managing_institution_id: Number(managingInstitutionId),
        maintenance_institution_id: Number(maintenanceInstitutionId),
        bptd_authority_status: authorityStatus,
        asset_control_status: assetControlStatus,
        budget_source: budgetSource.trim() || null,
        notes: notes.trim() || null,
        allow_duplicate: allowDuplicate,
      };

      if (modKey === 'apill') {
        const computedPhaseCount = apillPhaseCount
          ? Number(apillPhaseCount)
          : apillPhases.length > 0
          ? apillPhases.length
          : null;
        const computedCycleSec = apillCycleTimeSec
          ? Number(apillCycleTimeSec)
          : apillPhases.length > 0
          ? calculateCycleTotalFromPhases(apillPhases)
          : null;
        payload.traffic_light = {
          intersection_name: locationName.trim(),
          intersection_type: apillIntersectionType || 'Bersinyal',
          intersection_legs: apillLegs ? Number(apillLegs) : null,
          pole_count: apillPoles ? Number(apillPoles) : null,
          lamp_count: apillLamps ? Number(apillLamps) : null,
          controller_type: apillCtrlType || 'ATCS',
          controller_brand_model: apillCtrlModel || null,
          phase_count: computedPhaseCount,
          cycle_time_sec: computedCycleSec,
          timing_mode: apillTimingMode || null,
          phase_durations_json: serializePhaseDurations(apillPhases),
          operational_status: operationalStatus,
        };
      } else if (modKey === 'cctv' || activeCategory?.code === 'CCTV') {
        if (!camApillFacilityId) {
          setFormError('Persimpangan APILL yang sudah bersistem ATCS atau SEMI ATCS wajib dipilih.');
          setSubmitting(false);
          return;
        }
        payload.cctv_camera = {
          apill_facility_id: Number(camApillFacilityId),
          camera_name: name.trim(),
          ip_address: camIp.trim() || null,
          nvr_name: camNvr.trim() || null,
          channel_number: camChannel.trim() || null,
          rtsp_endpoint: camRtsp.trim() || null,
          connection_status: 'Belum Terhubung / Offline',
          camera_condition: conditionStatus,
        };
      } else if (modKey === 'zoss') {
        payload.zoss_location = {
          school_name: zossSchool.trim() || name.trim(),
          road_name: zossRoadName.trim() || locationName.trim(),
          construction_year: installationYear ? Number(installationYear) : procurementYear ? Number(procurementYear) : null,
        };
      } else if (modKey === 'pju_conventional') {
        payload.conventional_pju = {
          pju_code: cpjuCode.trim() || null,
          pole_count: cpjuPoles ? Number(cpjuPoles) : null,
          operational_status: operationalStatus,
        };
        payload.conventional_pju_panel = {
          pln_customer_id: cpjuPlnId.trim() || null,
          installed_power_va: cpjuPowerVa ? Number(cpjuPowerVa) : null,
          phase_system: cpjuPhase,
          mcb_type_capacity: cpjuMcb.trim() || null,
          control_system: cpjuControl,
        };
        payload.conventional_pju_lamp = {
          lamp_type: cpjuLampType,
          lamp_power_watt: cpjuLampWatt ? Number(cpjuLampWatt) : null,
          lighting_status: cpjuLampStatus,
        };
      } else if (modKey === 'pju_solar') {
        payload.solar_pju = {
          pju_code: spjuCode.trim() || null,
          unit_count: Number(unitCount || 1),
          operational_status: operationalStatus,
        };
        payload.solar_pju_panel = {
          panel_type: spjuPanelType.trim() || null,
          capacity_wp: spjuPanelWp ? Number(spjuPanelWp) : null,
        };
        payload.solar_pju_battery = {
          battery_type: spjuBatType,
          capacity_ah: spjuBatAh ? Number(spjuBatAh) : null,
        };
        payload.solar_pju_controller = {
          controller_type: spjuCtrlType,
        };
        payload.solar_pju_lamp = {
          lamp_power_watt: spjuLampWatt ? Number(spjuLampWatt) : null,
          lighting_status: spjuLampStatus,
        };
      }

      const resetAndCloseCreate = () => {
        setShowCreateModal(false);
        setInventoryCode('');
        setName('');
        setSubcategoryId('');
        setSubdistrict('');
        setLocationName('');
        setLatitude('');
        setLongitude('');
        setSta('');
        setBrandModel('');
        setTechnicalSpecs('');
        setNotes('');
        setCamApillFacilityId('');
        setCamIp('');
        setCamNvr('');
        setCamChannel('');
        setCamRtsp('');
        setCreatePhotoFile(null);
        setDuplicateMatches([]);
        setRestoredDraftAt(null);
      };

      const enqueueFacilityOffline = async () => {
        const hadPhoto = Boolean(createPhotoFile);
        await enqueueSubmission({
          entityType: 'facility',
          endpoint: 'api/facilities',
          title: name.trim(),
          subtitle: `${activeCategory?.name || 'Fasilitas'} · ${locationName.trim()}`,
          payload,
        });
        await clearDraft('facility_create');
        resetAndCloseCreate();
        showToast(
          'info',
          'Tersimpan di Antrean Offline',
          hadPhoto
            ? 'Data fasilitas disimpan di perangkat dan akan disinkronkan saat koneksi kembali aktif (foto perlu diunggah ulang saat online).'
            : 'Data fasilitas disimpan di perangkat dan akan otomatis disinkronkan saat koneksi kembali aktif.'
        );
      };

      if (isEffectivelyOffline) {
        await enqueueFacilityOffline();
        return;
      }

      const token = getAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      let rawRes: Response;
      try {
        rawRes = await fetch(resolveAppPath('api/facilities'), {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
      } catch (networkErr) {
        if (isLikelyOfflineOrNetworkError(networkErr)) {
          await enqueueFacilityOffline();
          return;
        }
        throw networkErr;
      }
      const data = await rawRes.json();

      if (!rawRes.ok) {
        if (rawRes.status === 409 && data.duplicate_warning) {
          setDuplicateMatches(data.matches || []);
          setFormError(data.error || 'Terindikasi potensi data duplikat.');
          return;
        }
        throw new Error(data.error || 'Gagal menyimpan data fasilitas.');
      }

      if (createPhotoFile && data.id) {
        try {
          await uploadFacilityPhoto('facility', Number(data.id), createPhotoFile, 'Kondisi Lapangan');
        } catch (photoErr) {
          showToast('error', 'Foto gagal diunggah', (photoErr as Error).message);
        }
      }

      const savedName = name.trim();
      await clearDraft('facility_create');
      resetAndCloseCreate();
      await onRefresh();
      showToast(
        'success',
        'Fasilitas Berhasil Disimpan',
        `${data.inventory_code} — ${savedName} (${data.road_verification_status}).`
      );
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitFacility(false);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFacility) return;
    setEditError(null);
    setSavingEdit(true);
    try {
      const editModKey = editActiveCategory?.module_key || editingFacility.module_key;
      const editBody: Record<string, unknown> = {
        name: editName.trim(),
        category_id: Number(editCatId),
        subcategory_id: editSubcatId ? Number(editSubcatId) : null,
        province: editProvince.trim() || 'Sulawesi Selatan',
        district_id: Number(editDistrictId),
        subdistrict: editSubdistrict.trim() || null,
        road_segment_id: editRoadId ? Number(editRoadId) : null,
        location_name: editLocation.trim(),
        sta: editSta.trim() || null,
        latitude: editLat.trim() ? Number(editLat) : null,
        longitude: editLng.trim() ? Number(editLng) : null,
        procurement_year: editProcYear.trim() ? Number(editProcYear) : null,
        installation_year: editInstYear.trim() ? Number(editInstYear) : null,
        unit_count: Number(editUnits || 1),
        unit_label: editUnitLabel.trim() || 'Unit',
        brand_model: editBrandModel.trim() || null,
        technical_specs: editTechSpecs.trim() || null,
        condition_status: editCondition,
        operational_status: editOperational,
        last_inspection_date: editLastInsp || null,
        surveyor_name: editSurveyor.trim() || null,
        asset_owner_id: Number(editOwnerId),
        managing_institution_id: Number(editMgrId),
        maintenance_institution_id: Number(editMaintId),
        bptd_authority_status: editAuthority,
        asset_control_status: editControl,
        budget_source: editBudget.trim() || null,
        notes: editNotes.trim() || null,
      };

      if (editModKey === 'apill') {
        const computedPhaseCount = eApillPhaseCount
          ? Number(eApillPhaseCount)
          : eApillPhases.length > 0
          ? eApillPhases.length
          : null;
        const computedCycleSec = eApillCycleTimeSec
          ? Number(eApillCycleTimeSec)
          : eApillPhases.length > 0
          ? calculateCycleTotalFromPhases(eApillPhases)
          : null;
        editBody.traffic_light = {
          intersection_name: editLocation.trim(),
          intersection_type: eApillIntersectionType || 'Bersinyal',
          intersection_legs: eApillLegs ? Number(eApillLegs) : null,
          pole_count: eApillPoles ? Number(eApillPoles) : null,
          lamp_count: eApillLamps ? Number(eApillLamps) : null,
          controller_type: eApillCtrlType.trim() || null,
          controller_brand_model: eApillCtrlModel.trim() || null,
          phase_count: computedPhaseCount,
          cycle_time_sec: computedCycleSec,
          timing_mode: eApillTimingMode || null,
          phase_durations_json: serializePhaseDurations(eApillPhases),
          physical_condition: editCondition,
          operational_status: editOperational,
        };
      } else if (editModKey === 'cctv' || editActiveCategory?.code === 'CCTV') {
        if (!eCamApillFacilityId) {
          setEditError('Persimpangan APILL bersistem ATCS atau SEMI ATCS wajib dipilih.');
          setSavingEdit(false);
          return;
        }
        editBody.cctv_camera = {
          apill_facility_id: Number(eCamApillFacilityId),
          camera_name: editName.trim(),
          ip_address: eCamIp.trim() || null,
          nvr_name: eCamNvr.trim() || null,
          channel_number: eCamChannel.trim() || null,
          rtsp_endpoint: eCamRtsp.trim() || null,
          connection_status: eCamConn,
          camera_condition: editCondition,
        };
      } else if (editModKey === 'zoss') {
        editBody.zoss_location = {
          school_name: eZossSchool.trim() || editName.trim(),
          road_name: eZossRoad.trim() || editLocation.trim(),
          construction_year: editInstYear.trim() ? Number(editInstYear) : null,
        };
      } else if (editModKey === 'pju_conventional') {
        editBody.conventional_pju = {
          pju_code: eCpjuCode.trim() || null,
          pole_count: eCpjuPoles ? Number(eCpjuPoles) : null,
          operational_status: editOperational,
        };
        editBody.conventional_pju_panel = {
          pln_customer_id: eCpjuPlnId.trim() || null,
          installed_power_va: eCpjuPowerVa ? Number(eCpjuPowerVa) : null,
        };
        editBody.conventional_pju_lamp = {
          lamp_type: eCpjuLampType.trim() || null,
          lamp_power_watt: eCpjuLampWatt ? Number(eCpjuLampWatt) : null,
          lighting_status: editOperational,
        };
      } else if (editModKey === 'pju_solar') {
        editBody.solar_pju = {
          pju_code: eSpjuCode.trim() || null,
          unit_count: Number(editUnits || 1),
          operational_status: editOperational,
        };
        editBody.solar_pju_panel = {
          panel_type: eSpjuPanelType.trim() || null,
          capacity_wp: eSpjuPanelWp ? Number(eSpjuPanelWp) : null,
        };
        editBody.solar_pju_battery = {
          battery_type: eSpjuBatType.trim() || null,
          capacity_ah: eSpjuBatAh ? Number(eSpjuBatAh) : null,
        };
        editBody.solar_pju_controller = {
          controller_type: eSpjuCtrlType.trim() || null,
        };
        editBody.solar_pju_lamp = {
          lamp_power_watt: eSpjuLampWatt ? Number(eSpjuLampWatt) : null,
          lighting_status: editOperational,
        };
      }

      await apiRequest(`api/facilities/${editingFacility.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editBody),
      });

      if (editPhotoFile) {
        try {
          await uploadFacilityPhoto('facility', editingFacility.id, editPhotoFile, 'Kondisi Lapangan');
        } catch (photoErr) {
          showToast('error', 'Foto baru gagal diunggah', (photoErr as Error).message);
        }
      }

      const code = editingFacility.inventory_code;
      setEditingFacility(null);
      setEditPhotoFile(null);
      await onRefresh();
      showToast('success', 'Data Fasilitas Diperbarui', `Perubahan pada ${code} telah disimpan.`);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleVerifyFacility = async (fac: FacilityRecord) => {
    const eligibility = getFacilityVerificationEligibility(fac);
    if (!eligibility.eligible) {
      showToast(
        'error',
        'Belum Memenuhi Syarat Terverifikasi',
        `${fac.inventory_code} belum dapat diverifikasi. Lengkapi terlebih dahulu: ${eligibility.missingFields.join(', ')}.`
      );
      return;
    }

    setVerifyingId(fac.id);
    try {
      await apiRequest(`api/facilities/${fac.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ verification_status: 'Terverifikasi' }),
      });
      await onRefresh();
      showToast('success', 'Fasilitas Terverifikasi', `${fac.inventory_code} ditandai terverifikasi.`);
    } catch (err) {
      showToast('error', 'Gagal memverifikasi fasilitas', (err as Error).message);
    } finally {
      setVerifyingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const code = deleteTarget.inventory_code;
      await apiRequest(`api/facilities/${deleteTarget.id}`, { method: 'DELETE' });
      if (selectedFacility?.id === deleteTarget.id) setSelectedFacility(null);
      setDeleteTarget(null);
      await onRefresh();
      showToast('success', 'Fasilitas Dihapus', `Data ${code} telah dihapus dari inventaris.`);
    } catch (err) {
      showToast('error', 'Gagal menghapus fasilitas', (err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const handleCheckIntegrity = async () => {
    setCheckingIntegrity(true);
    setShowIntegrityModal(true);
    try {
      const rep = await apiRequest<IntegrityReport>('api/facilities/integrity-check');
      setIntegrityReport(rep);
    } catch (err) {
      showToast('error', 'Gagal memeriksa integritas data', (err as Error).message);
    } finally {
      setCheckingIntegrity(false);
    }
  };

  const handleDownloadImportTemplate = () => {
    const { workbook, fileName, categoryLabel } = buildCategoryImportTemplateWorkbook(
      templateCategoryCode,
      { categories, subcategories, districts, roadSegments }
    );
    XLSX.writeFile(workbook, fileName);
    showToast(
      'success',
      `Template ${categoryLabel} Diunduh`,
      'Isi sheet Template Inventarisasi sesuai Daftar Pilihan dan batas koordinat Sulawesi Selatan.'
    );
  };

  const handleDownloadFailedImportReport = () => {
    const failedCount = importRows.filter((r) => r.status !== 'valid').length;
    if (failedCount === 0) return;
    const wb = buildFailedImportRowsWorkbook(importRows);
    XLSX.writeFile(wb, `laporan_baris_gagal_impor_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('info', 'Laporan Baris Gagal Diunduh', `${failedCount} baris bermasalah diekspor untuk diperbaiki.`);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportSource('excel');
    setImportFileName(file.name);
    setImportServerErrors([]);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      const parsed = parseInventoryImportRows(
        rawJson,
        { categories, subcategories, districts, roadSegments },
        facilities
      );
      setImportRows(parsed);
    } catch (err) {
      showToast('error', 'Gagal membaca file Excel/CSV', (err as Error).message);
    }
  };

  const handleImportedFromGoogleSheets = (
    rawRows: Array<Record<string, unknown>>,
    sourceLabel: string
  ) => {
    const parsed = parseInventoryImportRows(
      rawRows,
      { categories, subcategories, districts, roadSegments },
      facilities
    );
    setImportSource('google_sheets');
    setImportFileName(`Google Sheets: ${sourceLabel}`);
    setImportServerErrors([]);
    setImportRows(parsed);
    setShowSheetsModal(false);
    setShowImportModal(true);
  };

  const handleUseDeviceGps = (target: 'create' | 'edit') => {
    if (!navigator.geolocation) {
      showToast('error', 'GPS Tidak Tersedia', formatGeolocationErrorMessage(undefined));
      return;
    }
    setLocatingGpsFor(target);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGpsFor(null);
        const latStr = formatCoordinateValue(pos.coords.latitude);
        const lonStr = formatCoordinateValue(pos.coords.longitude);
        if (target === 'edit') {
          setEditLat(latStr);
          setEditLng(lonStr);
        } else {
          setLatitude(latStr);
          setLongitude(lonStr);
        }
        showToast('success', 'Koordinat GPS Diperoleh', `Lintang ${latStr}, Bujur ${lonStr}`);
      },
      (err) => {
        setLocatingGpsFor(null);
        showToast('error', 'Gagal Mengambil Lokasi GPS', formatGeolocationErrorMessage(err.code));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleExecuteImport = async () => {
    const candidates = importRows.filter((r) =>
      skipImportDuplicates ? r.status === 'valid' : r.status !== 'invalid'
    );
    if (candidates.length === 0) {
      showToast('error', 'Tidak ada baris valid untuk diimpor', 'Perbaiki baris yang tidak valid terlebih dahulu.');
      return;
    }
    setImportingBatch(true);
    setImportServerErrors([]);
    try {
      const res = await apiRequest<{
        inserted: number;
        skipped: number;
        flagged_duplicates: number;
        errors?: string[];
      }>('api/facilities/import', {
        method: 'POST',
        body: JSON.stringify({
          rows: candidates,
          skip_duplicates: skipImportDuplicates,
          import_source: importSource,
        }),
      });
      await onRefresh();
      if (res.errors && res.errors.length > 0) {
        setImportServerErrors(res.errors);
        showToast(
          'warning',
          'Impor Selesai dengan Catatan',
          `${res.inserted} ditambahkan, ${res.skipped} dilewati, ${res.errors.length} baris ditolak oleh server.`
        );
      } else {
        setShowImportModal(false);
        setImportRows([]);
        setImportFileName('');
        setImportSource('excel');
        showToast(
          'success',
          'Impor Inventarisasi Selesai',
          `${res.inserted} fasilitas ditambahkan, ${res.skipped} dilewati.`
        );
      }
    } catch (err) {
      showToast('error', 'Gagal mengimpor data', (err as Error).message);
    } finally {
      setImportingBatch(false);
    }
  };

  const handleExportExcel = async () => {
    const headers = [
      'Kode Inventarisasi',
      'Kategori',
      'Subkategori',
      'Sistem Kontrol APILL',
      'Jumlah Fase APILL',
      'Waktu Siklus APILL (Detik)',
      'Mode Program APILL',
      'Rincian Durasi Fase APILL',
      'Nama Fasilitas',
      'Provinsi',
      'Kabupaten/Kota',
      'Kecamatan',
      'Nomor Ruas',
      'Nama Ruas Jalan',
      'Status Ruas',
      'Lokasi Patokan',
      'STA',
      'Lintang',
      'Bujur',
      'Tahun Pengadaan',
      'Tahun Pemasangan',
      'Jumlah Unit',
      'Satuan',
      'Merek/Tipe',
      'Spesifikasi Teknis',
      'Kondisi Fisik',
      'Status Operasional',
      'Pemeriksaan Terakhir',
      'Petugas Pendata',
      'Verifikasi Data',
      'Keterangan',
    ];
    const body = visibleFacilities.map((f) => {
      const tl = f.traffic_light || null;
      const phases = tl ? parsePhaseDurations(tl.phase_durations_json) : [];
      return [
        f.inventory_code,
        f.category_name,
        f.subcategory_name || '-',
        getFacilityApillSystem(f) || '-',
        tl?.phase_count ?? (phases.length > 0 ? phases.length : '-'),
        tl?.cycle_time_sec ?? '-',
        tl?.timing_mode || '-',
        formatPhaseDurationsText(phases) || '-',
        f.name,
        f.province || 'Sulawesi Selatan',
        f.district_name,
        f.subdistrict || '-',
        f.segment_number || '-',
        f.segment_name || '-',
        f.road_verification_status || (f.road_segment_id ? 'Terverifikasi' : 'Belum Terverifikasi'),
        f.location_name,
        f.sta || '-',
        f.latitude ?? '-',
        f.longitude ?? '-',
        f.procurement_year ?? '-',
        f.installation_year ?? '-',
        f.unit_count,
        f.unit_label || 'Unit',
        f.brand_model || '-',
        f.technical_specs || '-',
        normalizeConditionStatus(f.condition_status),
        normalizeOperationalStatus(f.operational_status, f.condition_status),
        f.last_inspection_date || '-',
        f.surveyor_name || '-',
        f.verification_status,
        f.notes || '-',
      ];
    });
    const ws = XLSX.utils.aoa_to_sheet([headers, ...body]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Inventarisasi');
    XLSX.writeFile(wb, `sifaskes_inventarisasi_${new Date().toISOString().slice(0, 10)}.xlsx`);
    try {
      await apiRequest('api/audit-logs/export-event', {
        method: 'POST',
        body: JSON.stringify({
          report_type: 'inventarisasi',
          summary: `Ekspor Excel inventarisasi (${visibleFacilities.length} baris)`,
        }),
      });
    } catch {
      // non-blocking
    }
    showToast('success', 'Ekspor Excel Selesai', `${visibleFacilities.length} data inventarisasi diunduh.`);
  };

  const handleExportPdf = async () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(12);
    doc.text('KEMENTERIAN PERHUBUNGAN - DITJEN PERHUBUNGAN DARAT', 14, 14);
    doc.setFontSize(10);
    doc.text('SIFASKES — BPTD KELAS II SULAWESI SELATAN', 14, 20);
    doc.setFontSize(11);
    doc.text(`Rekapitulasi Inventarisasi Perlengkapan Keselamatan Jalan (${visibleFacilities.length} Aset)`, 14, 27);

    autoTable(doc, {
      startY: 32,
      head: [
        [
          'Kode',
          'Kategori / Subkategori',
          'Nama Fasilitas',
          'Kab/Kota & Ruas',
          'Jml',
          'Kondisi Fisik',
          'Status Operasional',
        ],
      ],
      body: visibleFacilities.map((f) => [
        f.inventory_code,
        `${f.category_name}${f.subcategory_name ? ` / ${f.subcategory_name}` : ''}`,
        `${f.name}\n${f.location_name}`,
        `${f.district_name}\n${f.segment_number ? `${f.segment_number} - ${f.segment_name}` : 'Belum Terverifikasi'}`,
        `${f.unit_count} ${f.unit_label || 'Unit'}`,
        normalizeConditionStatus(f.condition_status),
        normalizeOperationalStatus(f.operational_status, f.condition_status),
      ]),
      styles: { fontSize: 7.5 },
    });

    doc.save(`sifaskes_inventarisasi_${new Date().toISOString().slice(0, 10)}.pdf`);
    showToast('success', 'Ekspor PDF Selesai', `${visibleFacilities.length} data inventarisasi diunduh.`);
  };

  const handleAddZossItem = async (zossLocationId: number) => {
    setAddingZoss(true);
    try {
      await apiRequest(`api/zoss/${zossLocationId}/items`, {
        method: 'POST',
        body: JSON.stringify({
          item_type: newZossItemType,
          quantity: Number(newZossQty || 1),
          unit: 'Unit',
        }),
      });
      await onRefresh();
      showToast('success', 'Komponen ZoSS Ditambahkan', `${newZossItemType} (${newZossQty} Unit) disimpan.`);
    } catch (err) {
      showToast('error', 'Gagal menambah komponen ZoSS', (err as Error).message);
    } finally {
      setAddingZoss(false);
    }
  };

  const handleUploadDetailPhoto = async () => {
    if (!activeDetailFacility || !detailPhotoFile) return;
    setUploadingDetailPhoto(true);
    try {
      await uploadFacilityPhoto('facility', activeDetailFacility.id, detailPhotoFile, 'Kondisi Lapangan');
      setDetailPhotoFile(null);
      await onRefresh();
      showToast('success', 'Foto Berhasil Diunggah', 'Dokumentasi lapangan telah ditambahkan.');
    } catch (err) {
      showToast('error', 'Gagal mengunggah foto', (err as Error).message);
    } finally {
      setUploadingDetailPhoto(false);
    }
  };

  const meta = MODE_TITLES[mode];

  const activeDetailFacility = useMemo(() => {
    if (!selectedFacility) return null;
    return facilities.find((f) => f.id === selectedFacility.id) || selectedFacility;
  }, [facilities, selectedFacility]);

  const selectedPhotos = useMemo(() => {
    if (!activeDetailFacility) return [];
    return photos.filter(
      (p) => p.entity_type === 'facility' && p.entity_id === activeDetailFacility.id
    );
  }, [photos, activeDetailFacility]);

  const facilityInspections = useMemo(() => {
    if (!activeDetailFacility) return [];
    return inspections.filter((i) => i.facility_id === activeDetailFacility.id);
  }, [inspections, activeDetailFacility]);

  const facilityMaintenance = useMemo(() => {
    if (!activeDetailFacility) return [];
    return maintenance.filter((m) => m.facility_id === activeDetailFacility.id);
  }, [maintenance, activeDetailFacility]);

  const maintPhotosMap = useMemo(() => {
    const map = new Map<number, PhotoRecord[]>();
    for (const p of photos) {
      if (p.entity_type === 'maintenance') {
        const list = map.get(p.entity_id) ?? [];
        list.push(p);
        map.set(p.entity_id, list);
      }
    }
    return map;
  }, [photos]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3.5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">{meta.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{meta.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCheckIntegrity}
            className="glass-btn-secondary px-3.5 py-2 text-xs rounded-xl flex items-center gap-1.5"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
            Cek Integritas & Duplikasi
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="glass-btn-secondary px-3.5 py-2 text-xs rounded-xl flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-700 dark:text-sky-300" aria-hidden="true" />
              {googleSheetsVisible ? 'Impor Excel / Sheets' : 'Impor Excel / CSV'}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2 text-xs font-semibold bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            Ekspor Excel
          </button>
          {googleSheetsVisible && (
            <button
              type="button"
              onClick={() => {
                setSheetsModalMode('export');
                setShowSheetsModal(true);
              }}
              className="glass-btn-secondary px-3.5 py-2 text-xs border-emerald-400/40 dark:border-emerald-400/30 bg-emerald-50/75 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-200 rounded-xl flex items-center gap-1.5"
            >
              <Sheet className="w-3.5 h-3.5" aria-hidden="true" />
              Google Sheets
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const filterParts: string[] = [];
              if (filterDistrict !== 'all') {
                const d = districts.find((item) => String(item.id) === filterDistrict);
                if (d) filterParts.push(`Wilayah: ${d.name}`);
              }
              if (filterCategory !== 'all') filterParts.push(`Kategori: ${filterCategory}`);
              if (filterApillSystem !== 'all') filterParts.push(`Sistem APILL: ${filterApillSystem}`);
              if (filterCondition !== 'all') filterParts.push(`Kondisi: ${filterCondition}`);
              if (filterOperational !== 'all') filterParts.push(`Operasional: ${filterOperational}`);
              if (search.trim()) filterParts.push(`Pencarian: "${search.trim()}"`);

              const columns =
                mode === 'apill'
                  ? [
                      'Kode',
                      'Nama Persimpangan',
                      'Kab/Kota & Ruas',
                      'Sistem Kontrol',
                      'Siklus & Fase',
                      'Kondisi Fisik',
                      'Status Operasional',
                    ]
                  : [
                      'Kode',
                      'Kategori / Subkategori',
                      'Nama Fasilitas & Lokasi',
                      'Kab/Kota & Ruas',
                      'Jml',
                      'Kondisi Fisik',
                      'Status Operasional',
                    ];

              const rows =
                mode === 'apill'
                  ? visibleFacilities.map((f) => [
                      f.inventory_code,
                      `${f.name} (${f.location_name})`,
                      `${f.district_name}${f.segment_number ? ` · ${f.segment_number} - ${f.segment_name}` : ''}`,
                      getFacilityApillSystem(f) || '-',
                      formatApillCycleSummary(f.traffic_light),
                      normalizeConditionStatus(f.condition_status),
                      normalizeOperationalStatus(f.operational_status, f.condition_status),
                    ])
                  : visibleFacilities.map((f) => [
                      f.inventory_code,
                      `${f.category_name}${f.subcategory_name ? ` / ${f.subcategory_name}` : ''}`,
                      `${f.name} (${f.location_name})`,
                      `${f.district_name}${f.segment_number ? ` · ${f.segment_number} - ${f.segment_name}` : ''}`,
                      `${f.unit_count} ${f.unit_label || 'Unit'}`,
                      normalizeConditionStatus(f.condition_status),
                      normalizeOperationalStatus(f.operational_status, f.condition_status),
                    ]);

              setPrintSpec({
                title: meta.title,
                subtitle: meta.subtitle,
                filterSummary: filterParts.join(' · ') || 'Seluruh data modul aktif',
                orientation: 'landscape',
                printedBy: user.full_name,
                summaryBadge: `${visibleFacilities.length} Aset`,
                fileNamePrefix: `sifaskes_${mode}`,
                columns,
                rows,
              });
            }}
            className="glass-btn-secondary px-3.5 py-2 text-xs rounded-xl flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="glass-btn-secondary px-3.5 py-2 text-xs rounded-xl flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-red-700 dark:text-rose-300" aria-hidden="true" />
            Ekspor PDF
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="glass-btn-primary px-4 py-2 text-xs sm:text-sm rounded-xl flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Tambah Data Fasilitas
            </button>
          )}
        </div>
      </div>

      {mode === 'apill' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                key: 'all' as const,
                label: 'Total Simpang APILL',
                value: apillSummary.total,
                sub: 'Seluruh Kab/Kota',
                icon: TrafficCone,
                accent: 'text-slate-900 dark:text-white',
              },
              {
                key: 'ATCS' as const,
                label: 'Sistem ATCS',
                value: apillSummary.atcs,
                sub: 'Kendali Terpusat',
                icon: Radio,
                accent: 'text-cyan-700 dark:text-cyan-300',
              },
              {
                key: 'OTONOM' as const,
                label: 'Sistem Otonom',
                value: apillSummary.otonom,
                sub: 'Mandiri Lokal',
                icon: Cpu,
                accent: 'text-indigo-700 dark:text-indigo-300',
              },
              {
                key: 'SEMI ATCS' as const,
                label: 'Semi ATCS',
                value: apillSummary.semiAtcs,
                sub: 'Koordinasi Sebagian',
                icon: Radio,
                accent: 'text-teal-700 dark:text-teal-300',
              },
            ].map((card) => {
              const Icon = card.icon;
              const isSelected = filterApillSystem === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setFilterApillSystem(card.key)}
                  className={`glass-stat-card p-4 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-sky-400/70 dark:ring-cyan-300/70 bg-blue-50/70 dark:bg-sky-400/15'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{card.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{card.sub}</p>
                    </div>
                    <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} aria-hidden="true" />
                  </div>
                  <p className={`text-2xl font-bold font-mono mt-2 tabular-nums ${card.accent}`}>
                    {card.value}
                  </p>
                </button>
              );
            })}
          </div>
          <div className="glass-subtile px-4 py-2.5 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/75 dark:bg-sky-400/[0.07] text-xs text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-x-5 gap-y-1">
            <span>
              <strong className="text-cyan-700 dark:text-cyan-300">ATCS:</strong> Terkoneksi ke ruang kendali lalu lintas pusat (pengaturan siklus terpusat).
            </span>
            <span>
              <strong className="text-indigo-700 dark:text-indigo-300">OTONOM:</strong> Bekerja mandiri secara lokal di titik persimpangan (stand-alone).
            </span>
          </div>
        </div>
      )}

      {mode === 'cctv' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                key: 'all' as const,
                label: 'Simpang ATCS & SEMI ATCS',
                value: cctvSummary.eligibleTotal,
                sub: 'Basis Lokasi CCTV',
                icon: Radio,
                accent: 'text-slate-900 dark:text-white',
                clickable: true,
              },
              {
                key: 'ATCS' as const,
                label: 'Simpang Bersistem ATCS',
                value: cctvSummary.atcsIntersections,
                sub: 'Kendali Terpusat',
                icon: Radio,
                accent: 'text-cyan-700 dark:text-cyan-300',
                clickable: true,
              },
              {
                key: 'SEMI ATCS' as const,
                label: 'Simpang SEMI ATCS',
                value: cctvSummary.semiAtcsIntersections,
                sub: 'Koordinasi Sebagian',
                icon: Radio,
                accent: 'text-teal-700 dark:text-teal-300',
                clickable: true,
              },
              {
                key: 'cameras' as const,
                label: 'Kamera CCTV Terdata',
                value: cctvSummary.cctvTotal,
                sub: `${cctvSummary.coveredIntersections} simpang terpasang`,
                icon: Video,
                accent: 'text-indigo-700 dark:text-sky-300',
                clickable: false,
              },
            ].map((card) => {
              const Icon = card.icon;
              const isSelected = card.clickable && filterCctvSys === card.key;
              return card.clickable ? (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setFilterCctvSys(card.key as 'all' | 'ATCS' | 'SEMI ATCS')}
                  className={`glass-stat-card p-4 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-sky-400/70 dark:ring-cyan-300/70 bg-blue-50/70 dark:bg-sky-400/15'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{card.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{card.sub}</p>
                    </div>
                    <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} aria-hidden="true" />
                  </div>
                  <p className={`text-2xl font-bold font-mono mt-2 tabular-nums ${card.accent}`}>
                    {card.value}
                  </p>
                </button>
              ) : (
                <div key={card.key} className="glass-stat-card p-4 text-left">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{card.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{card.sub}</p>
                    </div>
                    <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} aria-hidden="true" />
                  </div>
                  <p className={`text-2xl font-bold font-mono mt-2 tabular-nums ${card.accent}`}>
                    {card.value}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="glass-subtile p-3.5 rounded-2xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/75 dark:bg-sky-400/[0.08] text-xs text-slate-700 dark:text-slate-200 flex items-start gap-3">
            <Info className="w-4 h-4 text-blue-700 dark:text-cyan-300 mt-0.5 shrink-0" aria-hidden="true" />
            <span className="leading-relaxed">
              Pendataan CCTV Lalu Lintas difokuskan hanya pada persimpangan APILL yang sudah bersistem <strong>ATCS</strong> dan <strong>SEMI ATCS</strong>. Streaming video tidak menampilkan simulasi dan hanya aktif bila perangkat terhubung nyata melalui RTSP/API lokal.
            </span>
          </div>

          <div className="glass-panel p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Persimpangan Bersistem ATCS & SEMI ATCS (Basis Lokasi CCTV)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Menampilkan {filteredCctvIntersections.length} dari {cctvSummary.eligibleTotal} persimpangan siap CCTV (sistem OTONOM dikecualikan)
                </p>
              </div>
              {filterCctvSys !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilterCctvSys('all')}
                  className="text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:underline cursor-pointer"
                >
                  Tampilkan Semua ATCS & SEMI ATCS
                </button>
              )}
            </div>

            {filteredCctvIntersections.length === 0 ? (
              <div className="glass-subtile py-6 px-4 text-center rounded-xl text-xs text-slate-500 dark:text-slate-300">
                Tidak ada persimpangan ATCS / SEMI ATCS yang cocok dengan filter wilayah atau pencarian.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-white/15">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100/95 dark:bg-[#0c213e]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                    <tr>
                      <th className="py-2.5 px-3">Kode APILL</th>
                      <th className="py-2.5 px-3">Nama Persimpangan</th>
                      <th className="py-2.5 px-3">Kabupaten / Kota</th>
                      <th className="py-2.5 px-3">Sistem Kontrol</th>
                      <th className="py-2.5 px-3">Status CCTV</th>
                      {canManage && <th className="py-2.5 px-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                    {filteredCctvIntersections.map((entry) => {
                      const sysMeta = APILL_SYSTEM_META[entry.systemType];
                      const camCount = entry.cctvFacilities.length;
                      return (
                        <tr
                          key={entry.apillFacility.id}
                          className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {entry.apillFacility.inventory_code}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                            {entry.apillFacility.name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                            {entry.apillFacility.district_name}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wide ${sysMeta.badgeClass}`}
                            >
                              {sysMeta.shortLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {camCount > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-400/35 bg-emerald-50/90 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold">
                                {camCount} Kamera Terdata
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-slate-100/80 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 text-[11px]">
                                Belum Ada CCTV
                              </span>
                            )}
                          </td>
                          {canManage && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openCreateCctvForIntersection(entry.apillFacility)}
                                className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 text-blue-700 dark:text-cyan-200"
                              >
                                <Plus className="w-3 h-3" aria-hidden="true" />
                                Tambah CCTV
                              </button>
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
        </div>
      )}

      {/* Multi-Filter Bar */}
      <div className="glass-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700 dark:text-cyan-200">Filter Inventarisasi Multi-Kriteria</span>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:text-blue-900 dark:hover:text-cyan-200 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Reset Filter
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Cari kode, nama fasilitas, merek, atau lokasi"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode / nama / ruas / merek..."
              className="glass-input w-full pl-9 pr-3 py-2 text-xs sm:text-sm"
            />
          </div>

          <select
            aria-label="Filter kategori perlengkapan"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua {categories.length} Kategori Perlengkapan</option>
            {categories.map((c) => (
              <option key={c.id} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter kabupaten atau kota"
            value={filterDistrict}
            onChange={(e) => setFilterDistrict(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua 24 Kabupaten/Kota</option>
            {districts.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter ruas jalan"
            value={filterRoad}
            onChange={(e) => setFilterRoad(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua Ruas Jalan Sulsel</option>
            {roadSegments.map((rs) => (
              <option key={rs.id} value={String(rs.id)}>
                {rs.segment_number} - {rs.segment_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter kondisi fisik"
            value={filterCondition}
            onChange={(e) => setFilterCondition(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua Kondisi Fisik</option>
            {STANDARD_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter status operasional"
            value={filterOperational}
            onChange={(e) => setFilterOperational(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua Status Operasional</option>
            {STANDARD_OPERATIONAL_STATUSES.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter tahun pengadaan"
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua Tahun Pengadaan</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter status penguasaan aset"
            value={filterAuthority}
            onChange={(e) => setFilterAuthority(e.target.value)}
            className={FILTER_SELECT_CLS}
          >
            <option value="all">Semua Kepemilikan Aset</option>
            <option value="Aset Milik BPTD">Aset Milik BPTD</option>
            <option value="Aset Milik BBPJN">Aset Milik BBPJN</option>
            <option value="Aset Milik Pemerintah Daerah">Aset Milik Pemerintah Daerah</option>
            <option value="Aset Milik Instansi Lain">Aset Milik Instansi Lain</option>
            <option value="Hanya Dipantau / Diinventarisasi BPTD">
              Hanya Dipantau / Diinventarisasi BPTD
            </option>
          </select>

          {(mode === 'apill' || filterCategory === 'APILL') && (
            <select
              aria-label="Filter sistem APILL"
              value={filterApillSystem}
              onChange={(e) => setFilterApillSystem(e.target.value as 'all' | ApillSystemType)}
              className={FILTER_SELECT_CLS}
            >
              <option value="all">Semua Sistem Kontrol APILL</option>
              {APILL_SYSTEM_TYPES.map((sys) => (
                <option key={sys} value={sys}>
                  {APILL_SYSTEM_META[sys].label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Verification Compliance Notice */}
      {(() => {
        const invalidVerified = visibleFacilities.filter(
          (fac) => fac.verification_status === 'Terverifikasi' && !getFacilityVerificationEligibility(fac).eligible
        );
        if (invalidVerified.length === 0) return null;
        return (
          <div
            role="status"
            className="glass-panel px-4 py-3 border-rose-300/60 dark:border-rose-400/35 bg-rose-50/75 dark:bg-rose-500/10 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900 dark:text-rose-200"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-300 shrink-0" aria-hidden="true" />
              <span>
                Terdapat <strong>{invalidVerified.length} fasilitas</strong> berstatus &ldquo;Terverifikasi&rdquo; pada tampilan ini yang koordinat, ruas jalan, atau kondisi surveinya masih kosong. Gunakan halaman <strong>Kualitas Data</strong> untuk meninjau atau mengembalikannya ke &ldquo;Perlu Verifikasi&rdquo;.
              </span>
            </span>
          </div>
        );
      })()}

      {/* Facilities Table */}
      <div className="glass-panel p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Data Inventarisasi ({visibleFacilities.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Menampilkan kondisi fisik dan status operasional secara terpisah
          </p>
        </div>

        {visibleFacilities.length === 0 ? (
          <div className="glass-subtile py-12 px-4 text-center rounded-xl border border-dashed border-slate-300/80 dark:border-white/15">
            <p className="text-sm font-semibold text-slate-800 dark:text-white">
              Belum ada data fasilitas yang sesuai filter pada modul ini
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 max-w-md mx-auto">
              Gunakan tombol &ldquo;Tambah Data Fasilitas&rdquo; atau &ldquo;Impor Excel&rdquo; untuk mencatat inventarisasi lapangan resmi.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-white/15">
            <table className="w-full text-sm">
              <thead className="bg-slate-100/80 dark:bg-white/[0.06] border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                <tr>
                  <th className="py-3 px-4">Kode Inventaris</th>
                  <th className="py-3 px-4">Fasilitas & Kategori</th>
                  <th className="py-3 px-4">Wilayah & Ruas Jalan</th>
                  <th className="py-3 px-4">Kondisi Fisik</th>
                  <th className="py-3 px-4">Status Operasional</th>
                  <th className="py-3 px-4">Verifikasi</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                {visibleFacilities.map((f) => {
                  const normCond = normalizeConditionStatus(f.condition_status);
                  const normOp = normalizeOperationalStatus(f.operational_status, f.condition_status);
                  const roadVerified =
                    f.road_verification_status === 'Terverifikasi' || Boolean(f.road_segment_id);
                  return (
                    <tr
                      key={f.id}
                      className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors"
                    >
                      <td className="py-3 px-4 align-top">
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {f.inventory_code}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 whitespace-nowrap">
                          {f.unit_count} {f.unit_label || 'Unit'}
                          {f.procurement_year ? ` · ${f.procurement_year}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-900 dark:text-white">{f.name}</p>
                          {(() => {
                            const apillSys = getFacilityApillSystem(f);
                            if (apillSys) {
                              const sysMeta = APILL_SYSTEM_META[apillSys];
                              return (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wide ${sysMeta.badgeClass}`}
                                >
                                  {sysMeta.shortLabel}
                                </span>
                              );
                            }
                            const cam = (f.cctv_cameras || [])[0] as Record<string, unknown> | undefined;
                            const camSysRaw = String(cam?.apill_system_type || '').toUpperCase();
                            if (camSysRaw === 'ATCS' || camSysRaw === 'SEMI ATCS') {
                              const sysMeta = APILL_SYSTEM_META[camSysRaw];
                              return (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wide ${sysMeta.badgeClass}`}
                                >
                                  Simpang {sysMeta.shortLabel}
                                </span>
                              );
                            }
                            return null;
                          })()}
                          {f.module_key === 'apill' && (() => {
                            const cycleSummary = formatApillCycleSummary(f.traffic_light);
                            if (cycleSummary === '-') return null;
                            return (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-sky-300/60 dark:border-cyan-400/30 bg-sky-50/80 dark:bg-cyan-400/10 text-[10px] font-semibold text-sky-900 dark:text-cyan-200 font-mono">
                                <Clock className="w-2.5 h-2.5" aria-hidden="true" />
                                {cycleSummary}
                              </span>
                            );
                          })()}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-200 mt-0.5">
                          {f.category_name}
                          {f.subcategory_name ? ` · ${f.subcategory_name}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {f.location_name} {f.sta ? `(STA ${f.sta})` : ''}
                          {(() => {
                            const cam = (f.cctv_cameras || [])[0] as Record<string, unknown> | undefined;
                            return cam?.apill_intersection_name
                              ? ` · Simpang ${String(cam.apill_intersection_name)}`
                              : '';
                          })()}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs align-top">
                        <p className="font-medium text-slate-800 dark:text-white">
                          {f.district_name}
                          {f.subdistrict ? `, Kec. ${f.subdistrict}` : ''}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                          {f.segment_number
                            ? `${f.segment_number} — ${f.segment_name}`
                            : 'Ruas belum terhubung'}
                        </p>
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                            roadVerified
                              ? 'bg-emerald-50/90 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-400/30'
                              : 'bg-amber-50/90 dark:bg-amber-400/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-400/30'
                          }`}
                        >
                          {roadVerified ? 'Ruas Terverifikasi' : 'Belum Terverifikasi'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap align-top">
                        <span
                          className={`inline-flex items-center px-2 py-1 rounded-md border text-[11px] font-semibold ${conditionBadgeClass(
                            normCond
                          )}`}
                        >
                          {normCond}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap align-top">
                        <span
                          className={`inline-flex items-center px-2 py-1 rounded-md border text-[11px] font-semibold ${operationalBadgeClass(
                            normOp,
                            normCond
                          )}`}
                        >
                          {normOp}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap align-top">
                        {(() => {
                          const elig = getFacilityVerificationEligibility(f);
                          const invalidVerified = f.verification_status === 'Terverifikasi' && !elig.eligible;
                          return (
                            <div>
                              <span
                                className={`inline-flex items-center gap-1.5 font-semibold ${
                                  invalidVerified
                                    ? 'text-rose-700 dark:text-rose-300'
                                    : f.verification_status === 'Terverifikasi'
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : 'text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {f.verification_status === 'Terverifikasi' && !invalidVerified ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                )}
                                {f.verification_status}
                              </span>
                              {invalidVerified && (
                                <p className="text-[10px] text-rose-700 dark:text-rose-300 mt-0.5 max-w-[170px] whitespace-normal">
                                  Kurang: {elig.missingFields.join(', ')}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedFacility(f)}
                            aria-label={`Lihat detail ${f.inventory_code}`}
                            className="glass-btn-secondary p-1.5 rounded-lg"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEditModal(f)}
                              aria-label={`Edit ${f.inventory_code}`}
                              className="glass-btn-secondary p-1.5 rounded-lg"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {canVerify && f.verification_status !== 'Terverifikasi' && (
                            <button
                              type="button"
                              disabled={verifyingId === f.id}
                              onClick={() => handleVerifyFacility(f)}
                              aria-label={`Verifikasi ${f.inventory_code}`}
                              className="p-1.5 rounded-lg border border-emerald-200 dark:border-emerald-400/30 bg-emerald-50/90 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-400/25 transition-colors disabled:opacity-60 cursor-pointer"
                            >
                              {verifyingId === f.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(f)}
                              aria-label={`Hapus ${f.inventory_code}`}
                              className="p-1.5 rounded-lg border border-red-200 dark:border-rose-400/30 bg-red-50/90 dark:bg-rose-400/15 text-red-700 dark:text-rose-300 hover:bg-red-100 dark:hover:bg-rose-400/25 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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
        )}
      </div>

      {/* Create Facility Modal (24 Standardized Fields) */}
      <Modal
        open={showCreateModal && canManage}
        onClose={() => setShowCreateModal(false)}
        title="Formulir Inventarisasi Perlengkapan Keselamatan Jalan"
        subtitle="Lengkapi identitas perlengkapan, lokasi ruas jalan nasional Sulawesi Selatan, spesifikasi teknis, kondisi fisik, dan status operasional."
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {(isEffectivelyOffline || restoredDraftAt) && (
            <div className="glass-subtile px-3.5 py-2.5 rounded-xl border-amber-300/60 dark:border-amber-400/30 bg-amber-50/75 dark:bg-amber-500/[0.08] text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {restoredDraftAt
                    ? `Draf lokal otomatis dipulihkan (${new Date(restoredDraftAt).toLocaleTimeString('id-ID')}).`
                    : 'Mode pengawasan offline aktif — penyimpanan akan masuk ke antrean perangkat.'}
                </span>
              </div>
              {restoredDraftAt && (
                <button
                  type="button"
                  onClick={handleClearCreateDraft}
                  className="text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                >
                  Bersihkan Draf
                </button>
              )}
            </div>
          )}

          {formError && (
            <div role="alert" className="glass-subtile p-3.5 rounded-xl border-red-300/60 dark:border-rose-400/30 bg-red-50/80 dark:bg-rose-500/10 text-red-800 dark:text-rose-200 text-xs space-y-2">
              <p className="font-semibold">{formError}</p>
              {duplicateMatches.length > 0 && (
                <div className="space-y-2 pt-1">
                  <ul className="list-disc pl-4 space-y-0.5">
                    {duplicateMatches.map((m, idx) => (
                      <li key={idx}>
                        <span className="font-mono font-semibold">{m.inventory_code}</span> — {m.name} ({m.reason})
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitFacility(true)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs cursor-pointer"
                  >
                    Tetap Simpan dengan Penanda Duplikat
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Section 1: Identitas Perlengkapan */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="fac-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                1. Kode Inventarisasi (Otomatis jika kosong)
              </label>
              <input
                id="fac-code"
                type="text"
                value={inventoryCode}
                onChange={(e) => setInventoryCode(e.target.value)}
                placeholder={`Otomatis: SIFASKES-${activeCategory?.code || 'CAT'}-${new Date().getFullYear()}-0001`}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                2. Kategori Perlengkapan *
              </label>
              <select
                id="fac-cat"
                required
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setSubcategoryId('');
                }}
                className={INPUT_CLS}
              >
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fac-subcat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                3. Subkategori Perlengkapan
              </label>
              <select
                id="fac-subcat"
                value={subcategoryId}
                onChange={(e) => setSubcategoryId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">-- Pilih Subkategori ({createSubcategories.length}) --</option>
                {createSubcategories.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="fac-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                4. Nama Fasilitas *
              </label>
              <input
                id="fac-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Rambu Peringatan Tikungan Tajam / APILL Simpang Pettarani"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="fac-prov" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                5. Provinsi
              </label>
              <input
                id="fac-prov"
                type="text"
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="fac-dist" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                6. Kabupaten / Kota *
              </label>
              <select
                id="fac-dist"
                required
                value={districtId}
                onChange={(e) => setDistrictId(e.target.value)}
                className={INPUT_CLS}
              >
                {districts.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fac-subdist" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                7. Kecamatan
              </label>
              <input
                id="fac-subdist"
                type="text"
                value={subdistrict}
                onChange={(e) => setSubdistrict(e.target.value)}
                placeholder="Nama kecamatan lokasi aset"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="fac-loc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                10. Lokasi Patokan *
              </label>
              <input
                id="fac-loc"
                type="text"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Patokan titik (Simpang / KM / Depan Fasilitas Umum)"
                className={INPUT_CLS}
              />
            </div>

            <div className="sm:col-span-3">
              <RoadSegmentCombobox
                roadSegments={roadSegments}
                value={roadSegmentId}
                onChange={setRoadSegmentId}
                districtId={districtId}
                inputId="fac-road-search"
                label="8 & 9. Nama dan Nomor Ruas Jalan Nasional (Sulawesi Selatan)"
              />
            </div>

            <div>
              <label htmlFor="fac-sta" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                STA / Patok KM
              </label>
              <input
                id="fac-sta"
                type="text"
                value={sta}
                onChange={(e) => setSta(e.target.value)}
                placeholder="Contoh: KM 12+400"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-lat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                11. Titik Koordinat Lintang (Latitude)
              </label>
              <input
                id="fac-lat"
                type="number"
                step="0.000001"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="-5.147665"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-lng" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                11. Titik Koordinat Bujur (Longitude)
              </label>
              <input
                id="fac-lng"
                type="number"
                step="0.000001"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="119.432732"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>

            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/15">
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-800 dark:text-white">Penentuan Koordinat Otomatis:</span>{' '}
                Ambil langsung dari GPS perangkat atau klik titik pada peta interaktif.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleUseDeviceGps('create')}
                  disabled={locatingGpsFor === 'create'}
                  className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 text-blue-700 dark:text-cyan-200 cursor-pointer disabled:opacity-60"
                >
                  {locatingGpsFor === 'create' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {locatingGpsFor === 'create' ? 'Mencari GPS...' : 'Gunakan GPS Perangkat'}
                </button>
                <button
                  type="button"
                  onClick={() => setCoordPickerTarget('create')}
                  className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 text-indigo-700 dark:text-sky-200 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  Pilih Titik di Peta
                </button>
              </div>
            </div>
          </div>

          {/* Section 2: Teknis, Tahun, Kondisi & Operasional */}
          <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="fac-year" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                12. Tahun Pengadaan
              </label>
              <input
                id="fac-year"
                type="number"
                min="1970"
                max={new Date().getFullYear() + 1}
                value={procurementYear}
                onChange={(e) => setProcurementYear(e.target.value)}
                placeholder="2024"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-inst-year" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                13. Tahun Pemasangan
              </label>
              <input
                id="fac-inst-year"
                type="number"
                min="1970"
                max={new Date().getFullYear() + 1}
                value={installationYear}
                onChange={(e) => setInstallationYear(e.target.value)}
                placeholder="2024"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-units" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                14. Jumlah Unit *
              </label>
              <input
                id="fac-units"
                type="number"
                min="1"
                required
                value={unitCount}
                onChange={(e) => setUnitCount(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-unit-label" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                15. Satuan *
              </label>
              <select
                id="fac-unit-label"
                value={unitLabel}
                onChange={(e) => setUnitLabel(e.target.value)}
                className={INPUT_CLS}
              >
                {['Unit', 'Titik', 'Batang', 'Meter', 'm2', 'Set', 'Lokasi', 'Simpang', 'Zona'].map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="fac-brand" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                16. Merek atau Tipe
              </label>
              <input
                id="fac-brand"
                type="text"
                value={brandModel}
                onChange={(e) => setBrandModel(e.target.value)}
                placeholder="Contoh: 3M HIP / Philips BRP / Hikvision"
                className={INPUT_CLS}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="fac-specs" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                17. Spesifikasi Teknis
              </label>
              <input
                id="fac-specs"
                type="text"
                value={technicalSpecs}
                onChange={(e) => setTechnicalSpecs(e.target.value)}
                placeholder="Dimensi, daya watt, tinggi tiang, jenis material..."
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="fac-cond" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                18. Kondisi Fisik *
              </label>
              <select
                id="fac-cond"
                value={conditionStatus}
                onChange={(e) => setConditionStatus(e.target.value as StandardConditionStatus)}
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
              <label htmlFor="fac-op" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                19. Status Operasional *
              </label>
              <select
                id="fac-op"
                value={operationalStatus}
                onChange={(e) => setOperationalStatus(e.target.value as OperationalStatus)}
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
              <label htmlFor="fac-last-insp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                20. Tanggal Pemeriksaan Terakhir
              </label>
              <input
                id="fac-last-insp"
                type="date"
                value={lastInspectionDate}
                onChange={(e) => setLastInspectionDate(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="fac-surveyor" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                23. Nama Petugas Pendata
              </label>
              <input
                id="fac-surveyor"
                type="text"
                value={surveyorName}
                onChange={(e) => setSurveyorName(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
          </div>

          {/* Section 3: Kepemilikan & Kewenangan */}
          <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Kepemilikan Aset & Kewenangan Pemeliharaan
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="fac-owner" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Pemilik Aset
                </label>
                <select
                  id="fac-owner"
                  value={assetOwnerId}
                  onChange={(e) => setAssetOwnerId(e.target.value)}
                  className={INPUT_CLS}
                >
                  {institutions.map((i) => (
                    <option key={i.id} value={String(i.id)}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="fac-mgr" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Instansi Pengelola
                </label>
                <select
                  id="fac-mgr"
                  value={managingInstitutionId}
                  onChange={(e) => setManagingInstitutionId(e.target.value)}
                  className={INPUT_CLS}
                >
                  {institutions.map((i) => (
                    <option key={i.id} value={String(i.id)}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="fac-maintinst" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Penanggung Jawab Pemeliharaan
                </label>
                <select
                  id="fac-maintinst"
                  value={maintenanceInstitutionId}
                  onChange={(e) => setMaintenanceInstitutionId(e.target.value)}
                  className={INPUT_CLS}
                >
                  {institutions.map((i) => (
                    <option key={i.id} value={String(i.id)}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="fac-auth" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Status Kewenangan BPTD
                </label>
                <select
                  id="fac-auth"
                  value={authorityStatus}
                  onChange={(e) => setAuthorityStatus(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="Kewenangan Penuh BPTD">Kewenangan Penuh BPTD</option>
                  <option value="Kewenangan Bersama">Kewenangan Bersama</option>
                  <option value="Bukan Kewenangan BPTD / Pemantauan">
                    Bukan Kewenangan BPTD / Pemantauan
                  </option>
                </select>
              </div>
              <div>
                <label htmlFor="fac-ctrl" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Status Penguasaan Aset
                </label>
                <select
                  id="fac-ctrl"
                  value={assetControlStatus}
                  onChange={(e) => setAssetControlStatus(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="Aset Milik BPTD">Aset Milik BPTD</option>
                  <option value="Aset Milik BBPJN">Aset Milik BBPJN</option>
                  <option value="Aset Milik Pemerintah Daerah">Aset Milik Pemerintah Daerah</option>
                  <option value="Aset Milik Instansi Lain">Aset Milik Instansi Lain</option>
                  <option value="Hanya Dipantau / Diinventarisasi BPTD">
                    Hanya Dipantau / Diinventarisasi BPTD
                  </option>
                </select>
              </div>
              <div>
                <label htmlFor="fac-budget" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Sumber Anggaran (Opsional)
                </label>
                <input
                  id="fac-budget"
                  type="text"
                  value={budgetSource}
                  onChange={(e) => setBudgetSource(e.target.value)}
                  placeholder="APBN / APBD / Hibah"
                  className={INPUT_CLS}
                />
              </div>
            </div>
          </div>

          {/* Dynamic Category-Specific Subforms */}
          {activeCategory?.module_key === 'apill' && (
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3">
              <p className="text-xs font-bold text-slate-800 dark:text-cyan-200">
                Sistem Kontrol & Spesifikasi Simpang APILL
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label htmlFor="fac-apill-sys" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Sistem Kontrol APILL *
                  </label>
                  <select
                    id="fac-apill-sys"
                    value={apillCtrlType}
                    onChange={(e) => setApillCtrlType(e.target.value)}
                    className={INPUT_CLS}
                  >
                    {APILL_SYSTEM_TYPES.map((sys) => (
                      <option key={sys} value={sys}>
                        {APILL_SYSTEM_META[sys].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="fac-apill-inttype" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Jenis Persimpangan
                  </label>
                  <select
                    id="fac-apill-inttype"
                    value={apillIntersectionType}
                    onChange={(e) => setApillIntersectionType(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="Bersinyal">Bersinyal</option>
                    <option value="Tidak Bersinyal">Tidak Bersinyal</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="fac-apill-legs" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Jumlah Kaki Simpang</label>
                  <input id="fac-apill-legs" type="number" min="2" value={apillLegs} onChange={(e) => setApillLegs(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="fac-apill-poles" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Jumlah Tiang</label>
                  <input id="fac-apill-poles" type="number" min="1" value={apillPoles} onChange={(e) => setApillPoles(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="fac-apill-lamps" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Jumlah Lampu</label>
                  <input id="fac-apill-lamps" type="number" min="1" value={apillLamps} onChange={(e) => setApillLamps(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="fac-apill-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Merek & Tipe Controller</label>
                  <input id="fac-apill-model" type="text" value={apillCtrlModel} onChange={(e) => setApillCtrlModel(e.target.value)} className={INPUT_CLS} />
                </div>
              </div>
              <ApillPhaseTimingEditor
                idPrefix="fac-apill"
                phaseCount={apillPhaseCount}
                cycleTimeSec={apillCycleTimeSec}
                timingMode={apillTimingMode}
                phases={apillPhases}
                onPhaseCountChange={setApillPhaseCount}
                onCycleTimeSecChange={setApillCycleTimeSec}
                onTimingModeChange={setApillTimingMode}
                onPhasesChange={setApillPhases}
              />
            </div>
          )}

          {(activeCategory?.module_key === 'cctv' || activeCategory?.code === 'CCTV') && (
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3.5">
              <p className="text-xs font-bold text-slate-800 dark:text-cyan-200">
                Integrasi Persimpangan APILL (ATCS / SEMI ATCS) & Data Kamera CCTV
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label htmlFor="fac-cctv-apill" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Persimpangan APILL Bersistem ATCS / SEMI ATCS *
                  </label>
                  <select
                    id="fac-cctv-apill"
                    required
                    value={camApillFacilityId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCamApillFacilityId(val);
                      const picked = atcsCapableIntersections.find((a) => String(a.id) === val);
                      if (picked) {
                        setDistrictId(String(picked.district_id));
                        if (picked.road_segment_id) setRoadSegmentId(String(picked.road_segment_id));
                        if (!locationName.trim()) setLocationName(picked.location_name || picked.name);
                        if (!name.trim()) setName(`CCTV ${picked.name}`);
                      }
                    }}
                    className={INPUT_CLS}
                  >
                    <option value="">-- Pilih Persimpangan ATCS / SEMI ATCS ({atcsCapableIntersections.length} tersedia) --</option>
                    {atcsCapableIntersections.map((apill) => {
                      const sys = getFacilityApillSystem(apill) || 'ATCS';
                      return (
                        <option key={apill.id} value={String(apill.id)}>
                          [{sys}] {apill.name} — {apill.district_name} ({apill.inventory_code})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label htmlFor="fac-cam-ip" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">IP Kamera (Opsional)</label>
                  <input id="fac-cam-ip" type="text" value={camIp} onChange={(e) => setCamIp(e.target.value)} placeholder="192.168.x.x" className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="fac-cam-nvr" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">NVR / Server (Opsional)</label>
                  <input id="fac-cam-nvr" type="text" value={camNvr} onChange={(e) => setCamNvr(e.target.value)} className={INPUT_CLS} />
                </div>
                <div>
                  <label htmlFor="fac-cam-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Nomor Channel</label>
                  <input id="fac-cam-ch" type="text" value={camChannel} onChange={(e) => setCamChannel(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="fac-cam-rtsp" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Endpoint RTSP (Opsional)</label>
                  <input id="fac-cam-rtsp" type="text" value={camRtsp} onChange={(e) => setCamRtsp(e.target.value)} placeholder="rtsp://..." className={`${INPUT_CLS} font-mono`} />
                </div>
              </div>
            </div>
          )}

          {activeCategory?.module_key === 'zoss' && (
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Nama Sekolah *</label>
                <input type="text" value={zossSchool} onChange={(e) => setZossSchool(e.target.value)} placeholder="Contoh: SDN / SMPN / SMAN" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Nama Jalan Sekolah</label>
                <input type="text" value={zossRoadName} onChange={(e) => setZossRoadName(e.target.value)} className={INPUT_CLS} />
              </div>
            </div>
          )}

          {activeCategory?.module_key === 'pju_conventional' && (
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Data Teknis PJU Konvensional (PLN)</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">ID PJU</label>
                  <input type="text" value={cpjuCode} onChange={(e) => setCpjuCode(e.target.value)} placeholder="Otomatis jika kosong" className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Jumlah Tiang</label>
                  <input type="number" min="1" value={cpjuPoles} onChange={(e) => setCpjuPoles(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">ID Pelanggan PLN</label>
                  <input type="text" value={cpjuPlnId} onChange={(e) => setCpjuPlnId(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Daya Terpasang (VA)</label>
                  <input type="number" min="0" value={cpjuPowerVa} onChange={(e) => setCpjuPowerVa(e.target.value)} placeholder="Kosongkan jika belum ada" className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Sistem Fasa</label>
                  <select value={cpjuPhase} onChange={(e) => setCpjuPhase(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Tersedia">Belum Tersedia</option>
                    <option value="1 Fasa">1 Fasa</option>
                    <option value="3 Fasa">3 Fasa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Jenis & Kapasitas MCB</label>
                  <input type="text" value={cpjuMcb} onChange={(e) => setCpjuMcb(e.target.value)} className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Sistem Kontrol</label>
                  <select value={cpjuControl} onChange={(e) => setCpjuControl(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Tersedia">Belum Tersedia</option>
                    <option value="Timer">Timer</option>
                    <option value="Photocell">Photocell</option>
                    <option value="Manual">Manual</option>
                    <option value="Otomatis">Otomatis</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Jenis Lampu</label>
                  <select value={cpjuLampType} onChange={(e) => setCpjuLampType(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Tersedia">Belum Tersedia</option>
                    <option value="LED">LED</option>
                    <option value="SON-T">SON-T</option>
                    <option value="Mercury">Mercury</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Daya Lampu (Watt)</label>
                  <input type="number" min="0" value={cpjuLampWatt} onChange={(e) => setCpjuLampWatt(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Status Lampu</label>
                  <select value={cpjuLampStatus} onChange={(e) => setCpjuLampStatus(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Diperiksa">Belum Diperiksa</option>
                    <option value="Menyala">Menyala</option>
                    <option value="Mati">Mati</option>
                    <option value="Berkedip / Redup">Berkedip / Redup</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {activeCategory?.module_key === 'pju_solar' && (
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Data Teknis PJU Tenaga Surya (Kosongkan nilai teknis yang belum diketahui)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">ID PJUTS</label>
                  <input type="text" value={spjuCode} onChange={(e) => setSpjuCode(e.target.value)} placeholder="Otomatis jika kosong" className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Jenis Panel Surya</label>
                  <input type="text" value={spjuPanelType} onChange={(e) => setSpjuPanelType(e.target.value)} placeholder="Monocrystalline / Polycrystalline" className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Kapasitas Panel (Wp)</label>
                  <input type="number" min="0" value={spjuPanelWp} onChange={(e) => setSpjuPanelWp(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Jenis Baterai</label>
                  <select value={spjuBatType} onChange={(e) => setSpjuBatType(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Tersedia">Belum Tersedia</option>
                    <option value="Lithium">Lithium</option>
                    <option value="LiFePO4">LiFePO4</option>
                    <option value="VRLA">VRLA</option>
                    <option value="GEL">GEL</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Kapasitas Baterai (Ah)</label>
                  <input type="number" min="0" value={spjuBatAh} onChange={(e) => setSpjuBatAh(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Solar Charge Controller</label>
                  <select value={spjuCtrlType} onChange={(e) => setSpjuCtrlType(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Tersedia">Belum Tersedia</option>
                    <option value="MPPT">MPPT</option>
                    <option value="PWM">PWM</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Daya Lampu LED (Watt)</label>
                  <input type="number" min="0" value={spjuLampWatt} onChange={(e) => setSpjuLampWatt(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Status Lampu</label>
                  <select value={spjuLampStatus} onChange={(e) => setSpjuLampStatus(e.target.value)} className={INPUT_CLS}>
                    <option value="Belum Diperiksa">Belum Diperiksa</option>
                    <option value="Menyala">Menyala</option>
                    <option value="Mati">Mati</option>
                    <option value="Redup">Redup</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Section 4: Foto Dokumentasi & Keterangan */}
          <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="fac-photo" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                22. Foto Dokumentasi Lapangan (JPG/PNG/WEBP, Maks 10MB)
              </label>
              <input
                id="fac-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setCreatePhotoFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 dark:file:bg-blue-950/60 file:text-blue-700 dark:file:text-blue-300 hover:file:bg-blue-100 dark:hover:file:bg-blue-900/60"
              />
              {createPhotoFile && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">Siap diunggah: {createPhotoFile.name}</p>
              )}
            </div>
            <div>
              <label htmlFor="fac-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                21. Keterangan Tambahan
              </label>
              <textarea
                id="fac-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan lapangan, akses lokasi, atau kendala..."
                className={INPUT_CLS}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-semibold bg-[#0A2458] hover:bg-[#0F3174] text-white rounded-xl shadow-sm active:scale-[0.98] transition-all disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {submitting ? 'Menyimpan...' : 'Simpan Fasilitas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Full Non-Destructive Edit Modal */}
      <Modal
        open={Boolean(editingFacility) && canManage}
        onClose={() => setEditingFacility(null)}
        title={`Edit Fasilitas ${editingFacility?.inventory_code || ''}`}
        subtitle="Perbarui seluruh atribut inventarisasi secara non-destruktif; setiap perubahan tercatat di riwayat aset."
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300 text-xs">
              {editError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="efac-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kategori Perlengkapan *
              </label>
              <select
                id="efac-cat"
                value={editCatId}
                onChange={(e) => {
                  setEditCatId(e.target.value);
                  setEditSubcatId('');
                }}
                className={INPUT_CLS}
              >
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="efac-subcat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Subkategori Perlengkapan
              </label>
              <select
                id="efac-subcat"
                value={editSubcatId}
                onChange={(e) => setEditSubcatId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">-- Pilih Subkategori ({editSubcategories.length}) --</option>
                {editSubcategories.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="efac-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Nama Fasilitas *
              </label>
              <input
                id="efac-name"
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="efac-prov" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Provinsi
              </label>
              <input
                id="efac-prov"
                type="text"
                value={editProvince}
                onChange={(e) => setEditProvince(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="efac-dist" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kabupaten / Kota *
              </label>
              <select
                id="efac-dist"
                value={editDistrictId}
                onChange={(e) => setEditDistrictId(e.target.value)}
                className={INPUT_CLS}
              >
                {districts.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="efac-subdist" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kecamatan
              </label>
              <input
                id="efac-subdist"
                type="text"
                value={editSubdistrict}
                onChange={(e) => setEditSubdistrict(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div className="sm:col-span-3">
              <RoadSegmentCombobox
                roadSegments={roadSegments}
                value={editRoadId}
                onChange={setEditRoadId}
                districtId={editDistrictId}
                inputId="efac-road-search"
                label="Ruas Jalan Nasional (Master Sulawesi Selatan)"
              />
            </div>

            <div>
              <label htmlFor="efac-loc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Lokasi Patokan *
              </label>
              <input
                id="efac-loc"
                type="text"
                required
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="efac-sta" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                STA
              </label>
              <input
                id="efac-sta"
                type="text"
                value={editSta}
                onChange={(e) => setEditSta(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="efac-lat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Lintang
                  </label>
                  <input
                    id="efac-lat"
                    type="number"
                    step="0.000001"
                    value={editLat}
                    onChange={(e) => setEditLat(e.target.value)}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="efac-lng" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Bujur
                  </label>
                  <input
                    id="efac-lng"
                    type="number"
                    step="0.000001"
                    value={editLng}
                    onChange={(e) => setEditLng(e.target.value)}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleUseDeviceGps('edit')}
                  disabled={locatingGpsFor === 'edit'}
                  className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 text-blue-700 dark:text-cyan-200 cursor-pointer disabled:opacity-60"
                >
                  {locatingGpsFor === 'edit' ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Navigation className="w-3 h-3" aria-hidden="true" />
                  )}
                  GPS Perangkat
                </button>
                <button
                  type="button"
                  onClick={() => setCoordPickerTarget('edit')}
                  className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 text-indigo-700 dark:text-sky-200 cursor-pointer"
                >
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  Pilih di Peta
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="efac-cond" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kondisi Fisik *
              </label>
              <select
                id="efac-cond"
                value={editCondition}
                onChange={(e) => setEditCondition(e.target.value as StandardConditionStatus)}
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
              <label htmlFor="efac-op" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Status Operasional *
              </label>
              <select
                id="efac-op"
                value={editOperational}
                onChange={(e) => setEditOperational(e.target.value as OperationalStatus)}
                className={INPUT_CLS}
              >
                {STANDARD_OPERATIONAL_STATUSES.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="efac-units" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Jumlah
                </label>
                <input
                  id="efac-units"
                  type="number"
                  min="1"
                  value={editUnits}
                  onChange={(e) => setEditUnits(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label htmlFor="efac-unit-lbl" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Satuan
                </label>
                <input
                  id="efac-unit-lbl"
                  type="text"
                  value={editUnitLabel}
                  onChange={(e) => setEditUnitLabel(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div>
              <label htmlFor="efac-proc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Tahun Pengadaan
              </label>
              <input
                id="efac-proc"
                type="number"
                value={editProcYear}
                onChange={(e) => setEditProcYear(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="efac-inst" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Tahun Pemasangan
              </label>
              <input
                id="efac-inst"
                type="number"
                value={editInstYear}
                onChange={(e) => setEditInstYear(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="efac-lastinsp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Pemeriksaan Terakhir
              </label>
              <input
                id="efac-lastinsp"
                type="date"
                value={editLastInsp}
                onChange={(e) => setEditLastInsp(e.target.value)}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="efac-brand" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Merek / Tipe
              </label>
              <input
                id="efac-brand"
                type="text"
                value={editBrandModel}
                onChange={(e) => setEditBrandModel(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="efac-specs" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Spesifikasi Teknis
              </label>
              <input
                id="efac-specs"
                type="text"
                value={editTechSpecs}
                onChange={(e) => setEditTechSpecs(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="efac-surveyor" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Petugas Pendata
              </label>
              <input
                id="efac-surveyor"
                type="text"
                value={editSurveyor}
                onChange={(e) => setEditSurveyor(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="efac-owner" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Pemilik Aset
              </label>
              <select
                id="efac-owner"
                value={editOwnerId}
                onChange={(e) => setEditOwnerId(e.target.value)}
                className={INPUT_CLS}
              >
                {institutions.map((i) => (
                  <option key={i.id} value={String(i.id)}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="efac-mgr" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Instansi Pengelola
              </label>
              <select
                id="efac-mgr"
                value={editMgrId}
                onChange={(e) => setEditMgrId(e.target.value)}
                className={INPUT_CLS}
              >
                {institutions.map((i) => (
                  <option key={i.id} value={String(i.id)}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="efac-maint" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Penanggung Jawab Pemeliharaan
              </label>
              <select
                id="efac-maint"
                value={editMaintId}
                onChange={(e) => setEditMaintId(e.target.value)}
                className={INPUT_CLS}
              >
                {institutions.map((i) => (
                  <option key={i.id} value={String(i.id)}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="efac-auth" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Status Kewenangan BPTD
              </label>
              <select
                id="efac-auth"
                value={editAuthority}
                onChange={(e) => setEditAuthority(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="Kewenangan Penuh BPTD">Kewenangan Penuh BPTD</option>
                <option value="Kewenangan Bersama">Kewenangan Bersama</option>
                <option value="Bukan Kewenangan BPTD / Pemantauan">
                  Bukan Kewenangan BPTD / Pemantauan
                </option>
              </select>
            </div>
            <div>
              <label htmlFor="efac-ctrl" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Status Penguasaan Aset
              </label>
              <select
                id="efac-ctrl"
                value={editControl}
                onChange={(e) => setEditControl(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="Aset Milik BPTD">Aset Milik BPTD</option>
                <option value="Aset Milik BBPJN">Aset Milik BBPJN</option>
                <option value="Aset Milik Pemerintah Daerah">Aset Milik Pemerintah Daerah</option>
                <option value="Aset Milik Instansi Lain">Aset Milik Instansi Lain</option>
                <option value="Hanya Dipantau / Diinventarisasi BPTD">
                  Hanya Dipantau / Diinventarisasi BPTD
                </option>
              </select>
            </div>
            <div>
              <label htmlFor="efac-budget" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Sumber Anggaran
              </label>
              <input
                id="efac-budget"
                type="text"
                value={editBudget}
                onChange={(e) => setEditBudget(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="efac-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Keterangan Tambahan
              </label>
              <textarea
                id="efac-notes"
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="efac-photo" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Tambah Foto Dokumentasi
              </label>
              <input
                id="efac-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setEditPhotoFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 dark:file:bg-sky-400/20 file:text-blue-700 dark:file:text-cyan-200"
              />
            </div>
          </div>

          {/* Dynamic Technical Submodule Edit Section */}
          {editActiveCategory?.module_key === 'apill' && (
            <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Sistem Kontrol & Data Teknis Modul APILL</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="efac-apill-ctrl" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Sistem Kontrol APILL *
                  </label>
                  <select
                    id="efac-apill-ctrl"
                    value={eApillCtrlType}
                    onChange={(e) => setEApillCtrlType(e.target.value)}
                    className={INPUT_CLS}
                  >
                    {APILL_SYSTEM_TYPES.map((sys) => (
                      <option key={sys} value={sys}>
                        {APILL_SYSTEM_META[sys].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="efac-apill-inttype" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jenis Persimpangan
                  </label>
                  <select
                    id="efac-apill-inttype"
                    value={eApillIntersectionType}
                    onChange={(e) => setEApillIntersectionType(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="Bersinyal">Bersinyal</option>
                    <option value="Tidak Bersinyal">Tidak Bersinyal</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="efac-apill-legs" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Kaki Simpang</label>
                  <input id="efac-apill-legs" type="number" min="2" max="8" value={eApillLegs} onChange={(e) => setEApillLegs(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="efac-apill-poles" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Jumlah Tiang</label>
                  <input id="efac-apill-poles" type="number" min="1" value={eApillPoles} onChange={(e) => setEApillPoles(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="efac-apill-lamps" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Jumlah Lampu</label>
                  <input id="efac-apill-lamps" type="number" min="1" value={eApillLamps} onChange={(e) => setEApillLamps(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label htmlFor="efac-apill-model" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Merek Kontroler</label>
                  <input id="efac-apill-model" type="text" value={eApillCtrlModel} onChange={(e) => setEApillCtrlModel(e.target.value)} className={INPUT_CLS} />
                </div>
              </div>
              <ApillPhaseTimingEditor
                idPrefix="efac-apill"
                phaseCount={eApillPhaseCount}
                cycleTimeSec={eApillCycleTimeSec}
                timingMode={eApillTimingMode}
                phases={eApillPhases}
                onPhaseCountChange={setEApillPhaseCount}
                onCycleTimeSecChange={setEApillCycleTimeSec}
                onTimingModeChange={setEApillTimingMode}
                onPhasesChange={setEApillPhases}
              />
            </div>
          )}

          {(editActiveCategory?.module_key === 'cctv' || editActiveCategory?.code === 'CCTV') && (
            <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Integrasi Persimpangan ATCS / SEMI ATCS & Data Teknis CCTV
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <div className="sm:col-span-5">
                  <label htmlFor="efac-cctv-apill" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Persimpangan APILL Bersistem ATCS / SEMI ATCS *
                  </label>
                  <select
                    id="efac-cctv-apill"
                    required
                    value={eCamApillFacilityId}
                    onChange={(e) => setECamApillFacilityId(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="">-- Pilih Persimpangan ATCS / SEMI ATCS ({atcsCapableIntersections.length} tersedia) --</option>
                    {atcsCapableIntersections.map((apill) => {
                      const sys = getFacilityApillSystem(apill) || 'ATCS';
                      return (
                        <option key={apill.id} value={String(apill.id)}>
                          [{sys}] {apill.name} — {apill.district_name} ({apill.inventory_code})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">IP Address Kamera</label>
                  <input type="text" value={eCamIp} onChange={(e) => setECamIp(e.target.value)} placeholder="192.168.x.x" className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">NVR / Server</label>
                  <input type="text" value={eCamNvr} onChange={(e) => setECamNvr(e.target.value)} className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Channel</label>
                  <input type="text" value={eCamChannel} onChange={(e) => setECamChannel(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Endpoint RTSP</label>
                  <input type="text" value={eCamRtsp} onChange={(e) => setECamRtsp(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Status Koneksi</label>
                  <select value={eCamConn} onChange={(e) => setECamConn(e.target.value)} className={INPUT_CLS}>
                    <option value="Terhubung / Online">Terhubung / Online</option>
                    <option value="Belum Terhubung / Offline">Belum Terhubung / Offline</option>
                    <option value="Gangguan Jaringan">Gangguan Jaringan</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {editActiveCategory?.module_key === 'zoss' && (
            <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Data Teknis Lokasi ZoSS</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Sekolah</label>
                  <input type="text" value={eZossSchool} onChange={(e) => setEZossSchool(e.target.value)} className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Ruas / Lokasi Sekolah</label>
                  <input type="text" value={eZossRoad} onChange={(e) => setEZossRoad(e.target.value)} className={INPUT_CLS} />
                </div>
              </div>
            </div>
          )}

          {editActiveCategory?.module_key === 'pju_conventional' && (
            <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Data Teknis PJU Konvensional (PLN)</p>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Kode PJU</label>
                  <input type="text" value={eCpjuCode} onChange={(e) => setECpjuCode(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Jml Tiang</label>
                  <input type="number" min="1" value={eCpjuPoles} onChange={(e) => setECpjuPoles(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">ID Pelanggan PLN</label>
                  <input type="text" value={eCpjuPlnId} onChange={(e) => setECpjuPlnId(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Daya (VA)</label>
                  <input type="number" min="0" value={eCpjuPowerVa} onChange={(e) => setECpjuPowerVa(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Jenis Lampu</label>
                  <input type="text" value={eCpjuLampType} onChange={(e) => setECpjuLampType(e.target.value)} placeholder="LED / SON-T" className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Daya Lampu (W)</label>
                  <input type="number" min="0" value={eCpjuLampWatt} onChange={(e) => setECpjuLampWatt(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
              </div>
            </div>
          )}

          {editActiveCategory?.module_key === 'pju_solar' && (
            <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">Data Teknis PJU Tenaga Surya</p>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Kode PJUTS</label>
                  <input type="text" value={eSpjuCode} onChange={(e) => setESpjuCode(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Tipe Panel</label>
                  <input type="text" value={eSpjuPanelType} onChange={(e) => setESpjuPanelType(e.target.value)} className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Panel (Wp)</label>
                  <input type="number" min="0" value={eSpjuPanelWp} onChange={(e) => setESpjuPanelWp(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Jenis Baterai</label>
                  <input type="text" value={eSpjuBatType} onChange={(e) => setESpjuBatType(e.target.value)} placeholder="LiFePO4 / VRLA" className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Kapasitas (Ah)</label>
                  <input type="number" min="0" value={eSpjuBatAh} onChange={(e) => setESpjuBatAh(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">Lampu (Watt)</label>
                  <input type="number" min="0" value={eSpjuLampWatt} onChange={(e) => setESpjuLampWatt(e.target.value)} className={`${INPUT_CLS} font-mono`} />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
            <button
              type="button"
              onClick={() => setEditingFacility(null)}
              className="glass-btn-secondary px-4 py-2 text-xs rounded-xl"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="glass-btn-primary px-5 py-2 text-xs rounded-xl disabled:opacity-60 flex items-center gap-1.5"
            >
              {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Facility Detail Modal */}
      <Modal
        open={Boolean(activeDetailFacility)}
        onClose={() => setSelectedFacility(null)}
        title={activeDetailFacility ? activeDetailFacility.name : 'Detail Fasilitas'}
        subtitle={
          activeDetailFacility
            ? `${activeDetailFacility.inventory_code} · ${activeDetailFacility.category_name}${
                activeDetailFacility.subcategory_name ? ` (${activeDetailFacility.subcategory_name})` : ''
              } · ${activeDetailFacility.district_name}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {activeDetailFacility && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-white/10">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-mono font-bold text-slate-900 dark:text-cyan-200">
                  {activeDetailFacility.inventory_code}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeDetailFacility.verification_status}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const fac = activeDetailFacility;
                  const extraSections: PrintableExtraSection[] = [];
                  if (fac.traffic_light) {
                    const tl = fac.traffic_light;
                    const phases = parsePhaseDurations(tl.phase_durations_json);
                    if (phases.length > 0) {
                      extraSections.push({
                        title: `Siklus Fase & Durasi APILL — ${formatApillCycleSummary(tl)}`,
                        columns: ['Fase', 'Nama / Pergerakan', 'Hijau (dtk)', 'Kuning (dtk)', 'All-Red (dtk)', 'Total Fase (dtk)'],
                        rows: phases.map((p) => [
                          `Fase ${p.phase_no}`,
                          p.phase_name,
                          String(p.green_sec),
                          String(p.yellow_sec),
                          String(p.all_red_sec),
                          String(calculatePhaseTotalSec(p)),
                        ]),
                      });
                    }
                  }
                  setPrintSpec({
                    title: `Kartu Inventarisasi Aset — ${fac.name}`,
                    subtitle: `${fac.inventory_code} · ${fac.category_name}${fac.subcategory_name ? ` (${fac.subcategory_name})` : ''}`,
                    orientation: 'portrait',
                    printedBy: user.full_name,
                    summaryBadge: normalizeConditionStatus(fac.condition_status),
                    fileNamePrefix: `kartu_aset_${fac.inventory_code}`,
                    metadataPairs: [
                      { label: 'Kode Inventarisasi', value: fac.inventory_code },
                      { label: 'Kabupaten / Kota', value: fac.district_name },
                      { label: 'Ruas Jalan Nasional', value: fac.segment_number ? `${fac.segment_number} — ${fac.segment_name}` : 'Belum terhubung' },
                      { label: 'Lokasi Patokan & STA', value: `${fac.location_name}${fac.sta ? ` (STA ${fac.sta})` : ''}` },
                      { label: 'Koordinat GPS', value: fac.latitude !== null && fac.longitude !== null ? `${fac.latitude}, ${fac.longitude}` : '-' },
                      { label: 'Status Operasional', value: normalizeOperationalStatus(fac.operational_status, fac.condition_status) },
                      { label: 'Tahun Pengadaan / Pasang', value: `${fac.procurement_year || '-'} / ${fac.installation_year || '-'}` },
                      { label: 'Pengelola & Kewenangan', value: `${fac.managing_institution_name || '-'} (${fac.bptd_authority_status})` },
                      ...(fac.traffic_light
                        ? [{ label: 'Siklus & Fase APILL', value: formatApillCycleSummary(fac.traffic_light) }]
                        : []),
                    ],
                    columns: ['Atribut Teknis', 'Keterangan'],
                    rows: [
                      ['Jumlah & Satuan', `${fac.unit_count} ${fac.unit_label || 'Unit'}`],
                      ['Merek / Tipe', fac.brand_model || '-'],
                      ['Spesifikasi Teknis', fac.technical_specs || '-'],
                      ['Pemeriksaan Terakhir', `${fac.last_inspection_date || '-'} (${fac.surveyor_name || '-'})`],
                      ['Catatan Lapangan', fac.notes || '-'],
                    ],
                    extraSections,
                  });
                }}
                className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
                Cetak Kartu Aset
              </button>
            </div>

            {activeDetailFacility.duplicate_flag_note && (
              <div className="glass-subtile p-3 rounded-xl border-amber-300/60 dark:border-amber-400/30 bg-amber-50/75 dark:bg-amber-500/[0.08] text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" aria-hidden="true" />
                <span>{activeDetailFacility.duplicate_flag_note}</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 text-xs pb-4 border-b border-slate-200/70 dark:border-white/10">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Provinsi / Kab-Kota / Kec.</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.province || 'Sulawesi Selatan'} · {activeDetailFacility.district_name}
                  {activeDetailFacility.subdistrict ? ` · Kec. ${activeDetailFacility.subdistrict}` : ''}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Ruas Jalan Nasional</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.segment_number
                    ? `${activeDetailFacility.segment_number} — ${activeDetailFacility.segment_name}`
                    : 'Belum terhubung master ruas'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Status Ruas: {activeDetailFacility.road_verification_status || (activeDetailFacility.road_segment_id ? 'Terverifikasi' : 'Belum Terverifikasi')}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Lokasi Patokan & STA</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.location_name} {activeDetailFacility.sta ? `(STA ${activeDetailFacility.sta})` : ''}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Kondisi Fisik</p>
                <p className="mt-1">
                  <span
                    className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${conditionBadgeClass(
                      activeDetailFacility.condition_status
                    )}`}
                  >
                    {normalizeConditionStatus(activeDetailFacility.condition_status)}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Status Operasional</p>
                <p className="mt-1">
                  <span
                    className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${operationalBadgeClass(
                      activeDetailFacility.operational_status || '',
                      activeDetailFacility.condition_status
                    )}`}
                  >
                    {normalizeOperationalStatus(
                      activeDetailFacility.operational_status,
                      activeDetailFacility.condition_status
                    )}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Koordinat Lintang / Bujur</p>
                <p className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.latitude !== null && activeDetailFacility.longitude !== null
                    ? `${activeDetailFacility.latitude}, ${activeDetailFacility.longitude}`
                    : 'Belum tersedia'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Tahun Pengadaan / Pemasangan</p>
                <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.procurement_year || '-'} / {activeDetailFacility.installation_year || '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Jumlah & Satuan</p>
                <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.unit_count} {activeDetailFacility.unit_label || 'Unit'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Merek / Tipe</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.brand_model || '-'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-500 dark:text-slate-400">Spesifikasi Teknis</p>
                <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                  {activeDetailFacility.technical_specs || '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Pemeriksaan Terakhir & Petugas</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.last_inspection_date || '-'} · {activeDetailFacility.surveyor_name || '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Pemilik Aset</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.asset_owner_name || '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Penanggung Jawab Pemeliharaan</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.maintenance_institution_name || '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Kewenangan BPTD / Verifikasi</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeDetailFacility.bptd_authority_status} ({activeDetailFacility.verification_status})
                </p>
              </div>
              {activeDetailFacility.notes && (
                <div className="col-span-2 sm:col-span-3">
                  <p className="text-slate-500 dark:text-slate-400">Keterangan</p>
                  <p className="text-slate-800 dark:text-slate-200 mt-0.5">{activeDetailFacility.notes}</p>
                </div>
              )}
            </div>

            {activeDetailFacility.traffic_light && (() => {
              const tl = activeDetailFacility.traffic_light as Record<string, unknown>;
              const apillSys = getFacilityApillSystem(activeDetailFacility);
              const sysMeta = apillSys ? APILL_SYSTEM_META[apillSys] : null;
              return (
                <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Sistem Kontrol APILL & Data Simpang
                    </h3>
                    {sysMeta && (
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-md border text-[11px] font-bold ${sysMeta.badgeClass}`}
                      >
                        {sysMeta.label}
                      </span>
                    )}
                  </div>
                  {sysMeta && (
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                      {sysMeta.description}
                    </p>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Jenis Persimpangan</p>
                      <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {String(tl.intersection_type || 'Bersinyal')}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Jumlah Kaki Simpang</p>
                      <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                        {tl.intersection_legs ? `${String(tl.intersection_legs)} Kaki` : '-'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Jumlah Tiang</p>
                      <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                        {tl.pole_count ? `${String(tl.pole_count)} Tiang` : '-'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Jumlah Lampu</p>
                      <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                        {tl.lamp_count ? `${String(tl.lamp_count)} Lampu` : '-'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Merek Kontroler</p>
                      <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {tl.controller_brand_model ? String(tl.controller_brand_model) : '-'}
                      </p>
                    </div>
                  </div>
                  {(() => {
                    const phases = parsePhaseDurations(tl.phase_durations_json);
                    const totalFromPhases = calculateCycleTotalFromPhases(phases);
                    const displayCycleSec = Number(tl.cycle_time_sec) || totalFromPhases;
                    const displayPhaseCount = Number(tl.phase_count) || phases.length;
                    const hasCycleInfo = Boolean(
                      displayPhaseCount > 0 || displayCycleSec > 0 || tl.timing_mode || phases.length > 0
                    );
                    if (!hasCycleInfo) return null;
                    return (
                      <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-900 dark:text-cyan-200 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
                            Siklus Fase & Durasi Lampu
                          </h4>
                          <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-white">
                            {formatApillCycleSummary(tl)}
                          </span>
                        </div>
                        {phases.length > 0 && (
                          <>
                            {totalFromPhases > 0 && (
                              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10">
                                {phases.map((p, idx) => (
                                  <React.Fragment key={`det-bar-${idx}`}>
                                    {p.green_sec > 0 && (
                                      <div
                                        style={{ width: `${(p.green_sec / totalFromPhases) * 100}%` }}
                                        className="bg-emerald-500 border-r border-white/20"
                                        title={`${p.phase_name}: Hijau ${p.green_sec} dtk`}
                                      />
                                    )}
                                    {p.yellow_sec > 0 && (
                                      <div
                                        style={{ width: `${(p.yellow_sec / totalFromPhases) * 100}%` }}
                                        className="bg-amber-400 border-r border-white/20"
                                        title={`${p.phase_name}: Kuning ${p.yellow_sec} dtk`}
                                      />
                                    )}
                                    {p.all_red_sec > 0 && (
                                      <div
                                        style={{ width: `${(p.all_red_sec / totalFromPhases) * 100}%` }}
                                        className="bg-rose-500 border-r border-white/30"
                                        title={`${p.phase_name}: All-Red ${p.all_red_sec} dtk`}
                                      />
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            )}
                            <div className="overflow-x-auto rounded-lg border border-slate-200/70 dark:border-white/10">
                              <table className="w-full text-[11px]">
                                <thead className="bg-slate-100/80 dark:bg-white/[0.06] text-slate-600 dark:text-cyan-200">
                                  <tr>
                                    <th className="py-1.5 px-2.5 text-left">Fase</th>
                                    <th className="py-1.5 px-2.5 text-left">Pergerakan</th>
                                    <th className="py-1.5 px-2.5 text-right text-emerald-700 dark:text-emerald-300">Hijau</th>
                                    <th className="py-1.5 px-2.5 text-right text-amber-700 dark:text-amber-300">Kuning</th>
                                    <th className="py-1.5 px-2.5 text-right text-rose-700 dark:text-rose-300">All-Red</th>
                                    <th className="py-1.5 px-2.5 text-right">Total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                                  {phases.map((p) => (
                                    <tr key={p.phase_no}>
                                      <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-800 dark:text-white">
                                        Fase {p.phase_no}
                                      </td>
                                      <td className="py-1.5 px-2.5 text-slate-700 dark:text-slate-200">{p.phase_name}</td>
                                      <td className="py-1.5 px-2.5 text-right font-mono text-emerald-700 dark:text-emerald-300">
                                        {p.green_sec} dtk
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right font-mono text-amber-700 dark:text-amber-300">
                                        {p.yellow_sec} dtk
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right font-mono text-rose-700 dark:text-rose-300">
                                        {p.all_red_sec} dtk
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900 dark:text-white">
                                        {calculatePhaseTotalSec(p)} dtk
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}

            {(activeDetailFacility.cctv_cameras || []).length > 0 && (() => {
              const cams = activeDetailFacility.cctv_cameras || [];
              return (
                <div className="glass-subtile p-4 rounded-xl border-sky-300/60 dark:border-sky-400/25 bg-blue-50/50 dark:bg-sky-400/[0.06] space-y-3 text-xs">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Integrasi Persimpangan ATCS / SEMI ATCS & Kamera CCTV
                  </h3>
                  <div className="space-y-3">
                    {cams.map((cam, idx) => {
                      const c = cam as Record<string, unknown>;
                      const sysType = String(c.apill_system_type || '').toUpperCase();
                      const sysMeta =
                        sysType === 'ATCS' || sysType === 'SEMI ATCS'
                          ? APILL_SYSTEM_META[sysType]
                          : null;
                      return (
                        <div key={idx} className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 border-t first:border-t-0 border-slate-200/60 dark:border-white/10">
                          <div className="col-span-2">
                            <p className="text-slate-500 dark:text-slate-400">Persimpangan APILL Terhubung</p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {c.apill_intersection_name
                                  ? `${String(c.apill_intersection_name)}${c.apill_district_name ? ` (${String(c.apill_district_name)})` : ''}`
                                  : 'Belum ditautkan'}
                              </span>
                              {sysMeta && (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${sysMeta.badgeClass}`}
                                >
                                  {sysMeta.shortLabel}
                                </span>
                              )}
                            </div>
                            {Boolean(c.apill_inventory_code) && (
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Kode Simpang: {String(c.apill_inventory_code)}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="text-slate-500 dark:text-slate-400">IP Kamera / Channel</p>
                            <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                              {c.ip_address ? String(c.ip_address) : '-'} {c.channel_number ? `· Ch ${String(c.channel_number)}` : ''}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500 dark:text-slate-400">NVR & Status Koneksi</p>
                            <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                              {c.nvr_name ? `${String(c.nvr_name)} · ` : ''}{String(c.connection_status || 'Belum Terhubung / Offline')}
                            </p>
                          </div>
                          {Boolean(c.rtsp_endpoint) && (
                            <div className="col-span-2 sm:col-span-4">
                              <p className="text-slate-500 dark:text-slate-400">Endpoint RTSP</p>
                              <p className="font-mono text-slate-800 dark:text-slate-200 mt-0.5 break-all">
                                {String(c.rtsp_endpoint)}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {activeDetailFacility.zoss_location && (
              <div className="space-y-3 pb-4 border-b border-slate-200/70 dark:border-white/10">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Komponen Fasilitas ZoSS ({String(activeDetailFacility.zoss_location.school_name)})
                </h3>
                <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                  {(activeDetailFacility.zoss_items || []).length === 0 ? (
                    <p className="text-slate-500 dark:text-slate-400 py-1">Belum ada komponen ZoSS tercatat.</p>
                  ) : (
                    (activeDetailFacility.zoss_items || []).map((it, i) => (
                      <div key={i} className="py-2 flex justify-between gap-3">
                        <span className="text-slate-800 dark:text-slate-200">{String(it.item_type)}</span>
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {String(it.quantity ?? '-')} {String(it.unit || 'Unit')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
                {canManage && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <select
                      value={newZossItemType}
                      onChange={(e) => setNewZossItemType(e.target.value)}
                      className="glass-input !w-auto px-3 py-1.5 text-xs"
                    >
                      {[
                        'Rambu Kawasan Sekolah',
                        'Rambu Batas Kecepatan',
                        'Rambu Peringatan',
                        'Rambu Larangan',
                        'Marka Jalan',
                        'Zebra Cross',
                        'Rumble Strip',
                        'Speed Hump',
                        'Warning Light',
                        'PJU',
                        'Pagar Pengaman Pejalan Kaki',
                      ].map((zi) => (
                        <option key={zi} value={zi}>
                          {zi}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      value={newZossQty}
                      onChange={(e) => setNewZossQty(e.target.value)}
                      className="glass-input !w-20 px-3 py-1.5 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={addingZoss}
                      onClick={() =>
                        handleAddZossItem(Number(activeDetailFacility.zoss_location!.id))
                      }
                      className="glass-btn-primary px-3.5 py-1.5 text-xs rounded-lg flex items-center gap-1.5"
                    >
                      {addingZoss && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                      Tambah Komponen ZoSS
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Foto Dokumentasi Lapangan + Inline Quick Upload */}
            <div className="pb-4 border-b border-slate-200/70 dark:border-white/10 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                  <Camera className="w-4 h-4 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
                  <span>Foto Dokumentasi Aset ({selectedPhotos.length})</span>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      aria-label="Unggah foto dokumentasi aset"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => setDetailPhotoFile(e.target.files?.[0] || null)}
                      className="text-[11px] text-slate-600 dark:text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 dark:file:bg-sky-400/20 file:text-blue-700 dark:file:text-cyan-200"
                    />
                    {detailPhotoFile && (
                      <button
                        type="button"
                        disabled={uploadingDetailPhoto}
                        onClick={handleUploadDetailPhoto}
                        className="glass-btn-primary px-3 py-1 text-xs rounded-lg disabled:opacity-60"
                      >
                        {uploadingDetailPhoto ? 'Mengunggah...' : 'Unggah'}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {selectedPhotos.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Belum ada foto lapangan untuk aset ini.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {selectedPhotos.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPreviewPhoto(p)}
                      className="glass-subtile group overflow-hidden hover:border-sky-400/50 transition-colors text-left cursor-pointer"
                    >
                      <AuthorizedImage
                        srcPath={p.file_path}
                        alt={p.caption || p.file_name}
                        className="w-full h-24 object-cover"
                        fallback={
                          <div className="w-full h-24 bg-slate-100 dark:bg-white/5 flex items-center justify-center text-[11px] text-slate-400">
                            Memuat foto...
                          </div>
                        }
                      />
                      <div className="p-2 text-[11px]">
                        <p className="font-semibold text-slate-800 dark:text-white truncate">{p.photo_category}</p>
                        <p className="text-slate-500 dark:text-slate-400 truncate">{p.file_name}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Riwayat Pemeriksaan & Pemeliharaan Aset */}
            <div className="pb-4 border-b border-slate-200/70 dark:border-white/10 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                <Wrench className="w-4 h-4 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
                <span>
                  Riwayat Pemeriksaan & Pemeliharaan Aset ({facilityInspections.length + facilityMaintenance.length})
                </span>
              </div>
              {facilityInspections.length === 0 && facilityMaintenance.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada catatan inspeksi atau perbaikan pada aset ini.</p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {facilityMaintenance.map((m) => {
                    const mPhotos = maintPhotosMap.get(m.id) || [];
                    return (
                      <div key={`m-${m.id}`} className="glass-subtile p-3 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#0A2458] dark:text-cyan-300">
                            {m.work_number} · {m.work_type}
                          </span>
                          <span className="font-semibold text-slate-700 dark:text-slate-200">{m.status}</span>
                        </div>
                        <p className="text-slate-800 dark:text-white">{m.work_description}</p>
                        <p className="text-slate-600 dark:text-slate-300">
                          Kondisi: {m.condition_before || '-'} → {m.condition_after || 'Menunggu'}
                          {m.damage_type ? ` · Kerusakan: ${m.damage_type}` : ''}
                          {m.technician_name ? ` · Teknisi: ${m.technician_name}` : ''}
                        </p>
                        {m.work_result && <p className="text-emerald-800 dark:text-emerald-300 font-medium">Hasil: {m.work_result}</p>}
                        {mPhotos.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {mPhotos.map((mp) => (
                              <button
                                key={mp.id}
                                type="button"
                                onClick={() => setPreviewPhoto(mp)}
                                className="glass-btn-secondary inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium text-blue-700 dark:text-cyan-300 hover:underline cursor-pointer"
                              >
                                <Camera className="w-3 h-3" aria-hidden="true" />
                                {mp.photo_category}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {facilityInspections.map((ins) => (
                    <div key={`i-${ins.id}`} className="glass-subtile p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {ins.inspection_code} · Pemeriksaan
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">{ins.inspection_date}</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-200">
                        Fisik: <strong>{ins.physical_condition}</strong> · Operasional:{' '}
                        <strong>{ins.operational_status}</strong> · Petugas: {ins.inspector_name}
                      </p>
                      {ins.follow_up_recommendation && (
                        <p className="text-slate-600 dark:text-slate-300">Rekomendasi: {ins.follow_up_recommendation}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Riwayat Perubahan Data */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                <History className="w-4 h-4 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
                <span>Riwayat Perubahan Data ({(activeDetailFacility.history || []).length})</span>
              </div>
              {(activeDetailFacility.history || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada log perubahan tercatat.</p>
              ) : (
                <div className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs max-h-48 overflow-y-auto">
                  {(activeDetailFacility.history || []).map((h) => (
                    <div key={h.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-white mr-1.5">[{h.event_type}]</span>
                        <span className="text-slate-700 dark:text-slate-200">{h.summary}</span>
                        {h.changed_by_name && (
                          <span className="text-slate-400 dark:text-slate-400 ml-1.5">oleh {h.changed_by_name}</span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-400">{h.created_at}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Integrity & Duplicate Check Modal */}
      <Modal
        open={showIntegrityModal}
        onClose={() => setShowIntegrityModal(false)}
        title="Audit Integritas & Deteksi Duplikasi Data Inventarisasi"
        subtitle="Memeriksa potensi aset duplikat, ruas jalan belum terverifikasi, koordinat kosong, subkategori kosong, dan kelengkapan metadata."
        maxWidthClass="max-w-4xl"
      >
        {checkingIntegrity ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Loader2 className="w-6 h-6 animate-spin text-blue-700 dark:text-cyan-300" aria-hidden="true" />
            <span>Menganalisis seluruh data inventarisasi...</span>
          </div>
        ) : integrityReport ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="glass-subtile p-3">
                <p className="text-slate-500 dark:text-slate-300">Total Aset</p>
                <p className="text-lg font-bold font-mono text-slate-900 dark:text-white">{integrityReport.summary.total_assets}</p>
              </div>
              <div className="glass-subtile p-3 border-red-300/60 dark:border-rose-400/30 bg-red-50/80 dark:bg-rose-500/10">
                <p className="text-red-700 dark:text-rose-200">Potensi Duplikat</p>
                <p className="text-lg font-bold font-mono text-red-900 dark:text-rose-100">{integrityReport.summary.duplicates}</p>
              </div>
              <div className="glass-subtile p-3 border-amber-300/60 dark:border-amber-400/30 bg-amber-50/80 dark:bg-amber-500/10">
                <p className="text-amber-800 dark:text-amber-200">Ruas Belum Verifikasi</p>
                <p className="text-lg font-bold font-mono text-amber-900 dark:text-amber-100">{integrityReport.summary.unverified_roads}</p>
              </div>
              <div className="glass-subtile p-3 border-orange-300/60 dark:border-orange-400/30 bg-orange-50/80 dark:bg-orange-500/10">
                <p className="text-orange-800 dark:text-orange-200">Koordinat Kosong</p>
                <p className="text-lg font-bold font-mono text-orange-900 dark:text-orange-100">{integrityReport.summary.missing_coordinates}</p>
              </div>
              <div className="glass-subtile p-3 border-sky-300/60 dark:border-sky-400/30 bg-blue-50/80 dark:bg-sky-400/10">
                <p className="text-blue-800 dark:text-cyan-200">Metadata Kurang</p>
                <p className="text-lg font-bold font-mono text-blue-900 dark:text-white">
                  {integrityReport.summary.missing_subcategories + integrityReport.summary.incomplete_metadata}
                </p>
              </div>
            </div>

            {integrityReport.issues.length === 0 ? (
              <div className="glass-subtile p-6 text-center border-emerald-300/60 dark:border-emerald-400/30 bg-emerald-50/80 dark:bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-200 font-semibold">
                Seluruh data inventarisasi lolos pemeriksaan integritas dan tidak ditemukan potensi duplikasi.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-white/15 divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {integrityReport.issues.map((iss, idx) => (
                  <div key={idx} className="p-3 flex items-center justify-between gap-3 hover:bg-blue-50/40 dark:hover:bg-sky-400/[0.08]">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        <span className="font-mono text-blue-700 dark:text-cyan-300 mr-2">{iss.inventory_code}</span>
                        {iss.name} · {iss.district_name}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5">{iss.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          iss.severity === 'Tinggi'
                            ? 'bg-red-100 dark:bg-rose-400/20 text-red-800 dark:text-rose-200'
                            : iss.severity === 'Sedang'
                            ? 'bg-amber-100 dark:bg-amber-400/20 text-amber-800 dark:text-amber-200'
                            : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {iss.severity}
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => {
                            const found = facilities.find((f) => f.id === iss.facility_id);
                            if (found) {
                              setShowIntegrityModal(false);
                              openEditModal(found);
                            }
                          }}
                          className="glass-btn-secondary px-2.5 py-1 rounded-lg text-xs"
                        >
                          Perbaiki
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Excel & Google Sheets Import Modal */}
      <Modal
        open={showImportModal && canManage}
        onClose={() => setShowImportModal(false)}
        title={
          googleSheetsVisible
            ? 'Impor Data Inventarisasi (Excel / CSV / Google Sheets)'
            : 'Impor Data Inventarisasi (Excel / CSV)'
        }
        subtitle="Penambahan data baru dengan template khusus per kategori, validasi koordinat wilayah Sulawesi Selatan, dan laporan baris gagal."
        maxWidthClass="max-w-5xl"
      >
        <div className="space-y-4">
          <div className="glass-subtile flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5">
            <div className="text-xs text-slate-700 dark:text-slate-200">
              <p className="font-semibold text-slate-900 dark:text-white">
                Langkah 1: Unduh Template Excel per Kategori atau Ambil Data
              </p>
              <p className="mt-0.5">
                {googleSheetsVisible
                  ? 'Pilih kategori template Excel/CSV atau impor dari Google Spreadsheet. Kondisi kosong otomatis tercatat Belum Disurvei.'
                  : 'Pilih kategori template Excel/CSV secara lokal. Koordinat wajib di wilayah Sulawesi Selatan dan kondisi kosong otomatis tercatat Belum Disurvei.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {googleSheetsVisible && (
                <button
                  type="button"
                  onClick={() => {
                    setShowImportModal(false);
                    setSheetsModalMode('import_facilities');
                    setShowSheetsModal(true);
                  }}
                  className="glass-btn-secondary px-3 py-2 text-xs rounded-xl flex items-center gap-1.5 border-emerald-400/40 dark:border-emerald-400/30 bg-emerald-50/75 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-200"
                >
                  <Sheet className="w-3.5 h-3.5" aria-hidden="true" />
                  Ambil dari Google Sheets
                </button>
              )}
              <select
                aria-label="Pilih kategori template Excel"
                value={templateCategoryCode}
                onChange={(e) => setTemplateCategoryCode(e.target.value)}
                className="glass-input px-2.5 py-2 text-xs"
              >
                <option value="ALL">Template Umum (Semua Kategori)</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.code}>
                    Template: {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleDownloadImportTemplate}
                className="glass-btn-secondary px-3.5 py-2 text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                Unduh Template (.xlsx)
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="excel-import-file" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              {googleSheetsVisible
                ? 'Langkah 2: Unggah File Excel / CSV (atau gunakan tombol Google Sheets di atas)'
                : 'Langkah 2: Unggah File Excel / CSV'}
            </label>
            <input
              id="excel-import-file"
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleImportFileChange}
              className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#0A2458] dark:file:bg-sky-500 file:text-white hover:file:bg-[#0F3174] dark:hover:file:bg-sky-400"
            />
            {importFileName && (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Sumber terbaca: <strong className="text-slate-900 dark:text-white">{importFileName}</strong> ({importRows.length} baris)
              </p>
            )}
          </div>

          {importServerErrors.length > 0 && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-400/40 bg-rose-50/85 dark:bg-rose-500/10 text-xs text-rose-900 dark:text-rose-200 space-y-1.5"
            >
              <p className="font-bold">Laporan Penolakan Server ({importServerErrors.length} baris):</p>
              <ul className="list-disc list-inside space-y-0.5 max-h-32 overflow-y-auto">
                {importServerErrors.map((errMsg, idx) => (
                  <li key={idx}>{errMsg}</li>
                ))}
              </ul>
            </div>
          )}

          {importRows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    Siap Impor: {importRows.filter((r) => r.status === 'valid').length}
                  </span>
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    Potensi Duplikat: {importRows.filter((r) => r.status === 'duplicate').length}
                  </span>
                  <span className="font-semibold text-red-700 dark:text-rose-300">
                    Tidak Valid: {importRows.filter((r) => r.status === 'invalid').length}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {importRows.some((r) => r.status !== 'valid') && (
                    <button
                      type="button"
                      onClick={handleDownloadFailedImportReport}
                      className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold rounded-lg flex items-center gap-1.5 text-rose-700 dark:text-rose-300 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                      Unduh Laporan Baris Gagal (.xlsx)
                    </button>
                  )}
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipImportDuplicates}
                      onChange={(e) => setSkipImportDuplicates(e.target.checked)}
                      className="rounded border-slate-300 dark:border-white/25"
                    />
                    Lewati baris yang terdeteksi potensi duplikat
                  </label>
                </div>
              </div>

              {importRows.some((r) => r.status === 'invalid') && (
                <div className="p-3 rounded-xl border border-rose-300/75 dark:border-rose-400/35 bg-rose-50/75 dark:bg-rose-500/10 text-xs">
                  <p className="font-bold text-rose-900 dark:text-rose-200 mb-1">
                    Rincian Baris Tidak Valid ({importRows.filter((r) => r.status === 'invalid').length} baris tidak akan diimpor):
                  </p>
                  <ul className="space-y-1 max-h-28 overflow-y-auto text-rose-800 dark:text-rose-200">
                    {importRows
                      .filter((r) => r.status === 'invalid')
                      .slice(0, 25)
                      .map((r) => (
                        <li key={`err-${r.rowIndex}`}>
                          <strong>Baris {r.rowIndex}</strong> ({r.name || 'Tanpa Nama'}): {r.messages.join(' | ')}
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              <div className="max-h-64 overflow-auto rounded-xl border border-slate-200/80 dark:border-white/15">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100/95 dark:bg-[#0c213e]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/15 text-left text-[11px] font-semibold text-slate-600 dark:text-cyan-200">
                    <tr>
                      <th className="py-2 px-3">Baris</th>
                      <th className="py-2 px-3">Fasilitas</th>
                      <th className="py-2 px-3">Kategori / Kab-Kota</th>
                      <th className="py-2 px-3">Kondisi & Ruas</th>
                      <th className="py-2 px-3">Status Validasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-white/10">
                    {importRows.slice(0, 100).map((r) => (
                      <tr key={r.rowIndex} className="even:bg-slate-50/45 dark:even:bg-white/[0.025] hover:bg-blue-50/50 dark:hover:bg-sky-400/[0.09] transition-colors">
                        <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-200">{r.rowIndex}</td>
                        <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">{r.name || '-'}</td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                          {r.category_name || '-'} · {r.district_name || '-'}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                          <span className="font-medium">{r.condition_status}</span> ·{' '}
                          {r.road_segment_id
                            ? `${r.segment_number} (${r.road_verification_status})`
                            : r.road_verification_status}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-semibold ${
                              r.status === 'valid'
                                ? 'bg-emerald-50 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300'
                                : r.status === 'duplicate'
                                ? 'bg-amber-50 dark:bg-amber-400/15 text-amber-800 dark:text-amber-300'
                                : 'bg-red-50 dark:bg-rose-400/15 text-red-700 dark:text-rose-300'
                            }`}
                          >
                            {r.status === 'valid'
                              ? 'Siap Impor'
                              : r.status === 'duplicate'
                              ? 'Potensi Duplikat'
                              : 'Tidak Valid'}
                          </span>
                          {r.messages.length > 0 && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{r.messages.join(' | ')}</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200/70 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="glass-btn-secondary px-4 py-2 text-xs rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={importingBatch}
                  onClick={handleExecuteImport}
                  className="glass-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-1.5 disabled:opacity-60"
                >
                  {importingBatch && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {importingBatch ? 'Mengimpor...' : 'Jalankan Impor Data'}
                </button>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Konfirmasi Penghapusan Fasilitas"
        message={
          deleteTarget
            ? `Apakah Anda yakin ingin menghapus data fasilitas ${deleteTarget.inventory_code} (${deleteTarget.name})? Tindakan ini tidak dapat dibatalkan dan akan tercatat di log audit.`
            : ''
        }
        confirmLabel="Hapus Fasilitas"
        loading={deleting}
      />

      {googleSheetsVisible && (
        <GoogleSheetsModal
          open={showSheetsModal}
          onClose={() => setShowSheetsModal(false)}
          mode={sheetsModalMode}
          title="Sinkronisasi Inventarisasi ke Google Sheets"
          defaultTabName="Inventarisasi"
          defaultTitle={`SIFASKES — Inventarisasi Fasilitas (${new Date().toISOString().slice(0, 10)})`}
          exportValues={buildFacilitiesSheetValues(visibleFacilities)}
          onImportFacilityRows={canManage ? handleImportedFromGoogleSheets : undefined}
          onExportComplete={async (info) => {
            try {
              await apiRequest('api/audit-logs/export-event', {
                method: 'POST',
                body: JSON.stringify({
                  report_type: 'google_sheets_inventarisasi',
                  summary: `Sinkronisasi Google Sheets inventarisasi (${info.rows} baris -> ${info.spreadsheetUrl})`,
                }),
              });
            } catch {
              // Non-blocking audit log
            }
          }}
        />
      )}

      <CoordinatePickerModal
        open={Boolean(coordPickerTarget)}
        onClose={() => setCoordPickerTarget(null)}
        initialLat={coordPickerTarget === 'edit' ? editLat : latitude}
        initialLon={coordPickerTarget === 'edit' ? editLng : longitude}
        districtCode={
          districts.find((d) => String(d.id) === (coordPickerTarget === 'edit' ? editDistrictId : districtId))?.code || null
        }
        districtName={
          districts.find((d) => String(d.id) === (coordPickerTarget === 'edit' ? editDistrictId : districtId))?.name || null
        }
        roadSegments={roadSegments}
        onApply={(latStr, lonStr) => {
          if (coordPickerTarget === 'edit') {
            setEditLat(latStr);
            setEditLng(lonStr);
          } else {
            setLatitude(latStr);
            setLongitude(lonStr);
          }
          showToast('success', 'Titik Koordinat Dipilih', `Lintang ${latStr}, Bujur ${lonStr}`);
        }}
      />

      <PrintPreviewModal
        spec={printSpec}
        onClose={() => setPrintSpec(null)}
        onAfterPrint={async (printed) => {
          try {
            await apiRequest('api/audit-logs/export-event', {
              method: 'POST',
              body: JSON.stringify({
                report_type: `cetak_${mode}`,
                summary: `Mencetak ${printed.title}`,
              }),
            });
          } catch {
            // non-blocking
          }
        }}
      />

      <Modal
        open={Boolean(previewPhoto)}
        onClose={() => setPreviewPhoto(null)}
        title={previewPhoto?.photo_category || 'Pratinjau Foto Lapangan'}
        subtitle={previewPhoto?.caption || previewPhoto?.file_name || ''}
        maxWidthClass="max-w-3xl"
      >
        {previewPhoto && (
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden bg-slate-900/80 border border-slate-200/30 dark:border-white/15 flex items-center justify-center max-h-[65vh]">
              <AuthorizedImage
                srcPath={previewPhoto.file_path}
                alt={previewPhoto.caption || previewPhoto.file_name}
                className="max-w-full max-h-[65vh] object-contain"
                fallback={
                  <div className="py-16 px-6 text-xs text-slate-300">
                    Memuat berkas foto terproteksi...
                  </div>
                }
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Berkas: <span className="font-mono font-semibold">{previewPhoto.file_name}</span> · Diunggah{' '}
                {previewPhoto.taken_date || '-'}
              </span>
              <button
                type="button"
                onClick={() => {
                  void downloadAuthorizedFile(previewPhoto.file_path, previewPhoto.file_name).catch((err) =>
                    showToast('error', 'Gagal mengunduh foto', (err as Error).message)
                  );
                }}
                className="glass-btn-primary px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Unduh Foto
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
