import { useCallback, useEffect, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { apiRequest, setAuthToken } from './api/client';
import { AuthView } from './components/AuthView';
import { Sidebar, type NavSectionKey } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { ToastProvider, useToast } from './components/ui/ToastProvider';
import { ThemeProvider } from './components/ui/ThemeProvider';
import { WorkspaceSkeleton } from './components/ui/Skeleton';
import { DashboardMain } from './components/DashboardMain';
import { MasterDataView } from './components/MasterDataView';
import { FacilitiesView } from './components/FacilitiesView';
import { OperationsView } from './components/OperationsView';
import { MapView } from './components/MapView';
import { AnalysisView } from './components/AnalysisView';
import { DataQualityView } from './components/DataQualityView';
import { ReportsView } from './components/ReportsView';
import { AdminView } from './components/AdminView';
import { OfflineProvider, useOffline } from './components/OfflineContext';
import { OfflineQueueModal } from './components/OfflineQueueModal';
import { signOutGoogleForSheets } from './utils/googleAuth';
import {
  isLikelyOfflineOrNetworkError,
  loadWorkspaceOfflineSnapshot,
  saveWorkspaceOfflineSnapshot,
} from './utils/offlineQueue';
import type {
  AuditLogRecord,
  DamageRecord,
  District,
  DocumentRecord,
  FacilityCategory,
  FacilityRecord,
  FacilitySubcategory,
  InspectionRecord,
  Institution,
  MaintenanceRecord,
  PhotoRecord,
  RoadSegment,
  ScheduleRecord,
  UserAccount,
} from './types';
import { hasPermission } from './utils/rbac';

interface WorkspaceShellProps {
  user: UserAccount;
  activeSection: NavSectionKey;
  setActiveSection: (section: NavSectionKey) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  loadingData: boolean;
  loadError: string | null;
  offlineSnapshotSavedAt: string | null;
  districts: District[];
  institutions: Institution[];
  categories: FacilityCategory[];
  subcategories: FacilitySubcategory[];
  roadSegments: RoadSegment[];
  roadImports: Array<Record<string, unknown>>;
  roadHistory: Array<Record<string, unknown>>;
  facilities: FacilityRecord[];
  inspections: InspectionRecord[];
  damages: DamageRecord[];
  damageHistory: Array<Record<string, unknown>>;
  maintenance: MaintenanceRecord[];
  schedules: ScheduleRecord[];
  photos: PhotoRecord[];
  documents: DocumentRecord[];
  users: UserAccount[];
  auditLogs: AuditLogRecord[];
  backups: Array<Record<string, unknown>>;
  onLogout: () => void;
  refreshAll: () => Promise<void>;
}

const AuthenticatedWorkspaceShell: React.FC<WorkspaceShellProps> = ({
  user,
  activeSection,
  setActiveSection,
  mobileOpen,
  setMobileOpen,
  sidebarCollapsed,
  setSidebarCollapsed,
  loadingData,
  loadError,
  offlineSnapshotSavedAt,
  districts,
  institutions,
  categories,
  subcategories,
  roadSegments,
  roadImports,
  roadHistory,
  facilities,
  inspections,
  damages,
  damageHistory,
  maintenance,
  schedules,
  photos,
  documents,
  users,
  auditLogs,
  backups,
  onLogout,
  refreshAll,
}) => {
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const { isEffectivelyOffline, queueItems, syncing, syncNow } = useOffline();

  return (
    <div className="min-h-screen relative flex text-slate-900 dark:text-slate-100 transition-colors duration-250">
      {/* Ambient soft blue/cyan light orbs behind frosted glass surfaces */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 hidden dark:block no-print"
        style={{
          background:
            'radial-gradient(circle at 12% 8%, rgba(56, 189, 248, 0.22) 0%, transparent 32%), radial-gradient(circle at 88% 18%, rgba(37, 99, 235, 0.26) 0%, transparent 36%), radial-gradient(circle at 35% 65%, rgba(56, 189, 248, 0.14) 0%, transparent 40%), radial-gradient(circle at 78% 92%, rgba(37, 99, 235, 0.20) 0%, transparent 42%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 dark:hidden no-print"
        style={{
          background:
            'radial-gradient(circle at 14% 10%, rgba(56, 189, 248, 0.16) 0%, transparent 35%), radial-gradient(circle at 86% 24%, rgba(37, 99, 235, 0.14) 0%, transparent 38%)',
        }}
      />

      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        user={user}
        onLogout={onLogout}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        <Topbar
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          user={user}
          onLogout={onLogout}
          onOpenMobile={() => setMobileOpen(true)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          schedules={schedules}
          damages={damages}
          facilities={facilities}
          roadSegments={roadSegments}
          onOpenOfflineQueue={() => setOfflineModalOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loadError && (
            <div
              role="alert"
              className="mb-5 p-4 glass-panel !border-red-400/40 bg-red-500/10 text-sm text-red-700 dark:text-red-200"
            >
              {loadError}
            </div>
          )}

          {offlineSnapshotSavedAt && isEffectivelyOffline && (
            <div
              role="status"
              className="mb-4 px-4 py-2.5 glass-subtile rounded-xl border-amber-400/45 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 no-print"
            >
              <span>
                Menampilkan data cadangan perangkat (disimpan{' '}
                {new Date(offlineSnapshotSavedAt).toLocaleString('id-ID')}). Perubahan baru akan masuk ke antrean sinkronisasi.
              </span>
              <button
                type="button"
                onClick={() => setOfflineModalOpen(true)}
                className="font-semibold underline cursor-pointer"
              >
                Lihat Antrean ({queueItems.length})
              </button>
            </div>
          )}

          {loadingData && facilities.length === 0 && roadSegments.length === 0 ? (
            <WorkspaceSkeleton />
          ) : (
            <div key={activeSection} className="animate-page-enter">
              {activeSection === 'dashboard_main' && (
                <DashboardMain
                  roadSegments={roadSegments}
                  facilities={facilities}
                  maintenance={maintenance}
                  districts={districts}
                  categories={categories}
                  onNavigate={(s) => setActiveSection(s)}
                />
              )}

              {activeSection === 'road_segments' && (
                <MasterDataView
                  viewMode="road_segments"
                  user={user}
                  districts={districts}
                  institutions={institutions}
                  roadSegments={roadSegments}
                  imports={roadImports}
                  history={roadHistory}
                  onRefresh={refreshAll}
                />
              )}

              {activeSection === 'master_reference' && (
                <MasterDataView
                  viewMode="master_reference"
                  user={user}
                  districts={districts}
                  institutions={institutions}
                  roadSegments={roadSegments}
                  imports={roadImports}
                  history={roadHistory}
                  onRefresh={refreshAll}
                />
              )}

              {activeSection === 'facilities_all' && (
                <FacilitiesView
                  mode="all"
                  user={user}
                  facilities={facilities}
                  districts={districts}
                  institutions={institutions}
                  categories={categories}
                  subcategories={subcategories}
                  roadSegments={roadSegments}
                  photos={photos}
                  inspections={inspections}
                  maintenance={maintenance}
                  onRefresh={refreshAll}
                />
              )}
              {activeSection === 'facilities_apill' && (
                <FacilitiesView
                  mode="apill"
                  user={user}
                  facilities={facilities}
                  districts={districts}
                  institutions={institutions}
                  categories={categories}
                  subcategories={subcategories}
                  roadSegments={roadSegments}
                  photos={photos}
                  inspections={inspections}
                  maintenance={maintenance}
                  onRefresh={refreshAll}
                />
              )}
              {activeSection === 'facilities_cctv' && (
                <FacilitiesView
                  mode="cctv"
                  user={user}
                  facilities={facilities}
                  districts={districts}
                  institutions={institutions}
                  categories={categories}
                  subcategories={subcategories}
                  roadSegments={roadSegments}
                  photos={photos}
                  inspections={inspections}
                  maintenance={maintenance}
                  onRefresh={refreshAll}
                />
              )}
              {activeSection === 'facilities_zoss' && (
                <FacilitiesView
                  mode="zoss"
                  user={user}
                  facilities={facilities}
                  districts={districts}
                  institutions={institutions}
                  categories={categories}
                  subcategories={subcategories}
                  roadSegments={roadSegments}
                  photos={photos}
                  inspections={inspections}
                  maintenance={maintenance}
                  onRefresh={refreshAll}
                />
              )}
              {activeSection === 'facilities_pju_pln' && (
                <FacilitiesView
                  mode="pju_conventional"
                  user={user}
                  facilities={facilities}
                  districts={districts}
                  institutions={institutions}
                  categories={categories}
                  subcategories={subcategories}
                  roadSegments={roadSegments}
                  photos={photos}
                  inspections={inspections}
                  maintenance={maintenance}
                  onRefresh={refreshAll}
                />
              )}
              {activeSection === 'facilities_pju_solar' && (
                <FacilitiesView
                  mode="pju_solar"
                  user={user}
                  facilities={facilities}
                  districts={districts}
                  institutions={institutions}
                  categories={categories}
                  subcategories={subcategories}
                  roadSegments={roadSegments}
                  photos={photos}
                  inspections={inspections}
                  maintenance={maintenance}
                  onRefresh={refreshAll}
                />
              )}

              {(activeSection === 'inspections' ||
                activeSection === 'damages' ||
                activeSection === 'maintenance' ||
                activeSection === 'schedules') && (
                <OperationsView
                  mode={activeSection}
                  user={user}
                  users={users}
                  facilities={facilities}
                  inspections={inspections}
                  damages={damages}
                  damageHistory={damageHistory}
                  maintenance={maintenance}
                  schedules={schedules}
                  onRefresh={refreshAll}
                />
              )}

              {activeSection === 'map' && (
                <MapView
                  facilities={facilities}
                  roadSegments={roadSegments}
                  user={user}
                  onRefresh={refreshAll}
                />
              )}

              {activeSection === 'analysis' && (
                <AnalysisView
                  facilities={facilities}
                  damages={damages}
                  maintenance={maintenance}
                />
              )}

              {activeSection === 'data_quality' && (
                <DataQualityView
                  user={user}
                  facilities={facilities}
                  categories={categories}
                  districts={districts}
                  onRefresh={refreshAll}
                  onNavigateToFacilities={() => setActiveSection('facilities_all')}
                />
              )}

              {activeSection === 'reports' && (
                <ReportsView
                  facilities={facilities}
                  inspections={inspections}
                  damages={damages}
                  maintenance={maintenance}
                  districts={districts}
                  roadSegments={roadSegments}
                  categories={categories}
                />
              )}

              {(activeSection === 'media' ||
                activeSection === 'admin_users' ||
                activeSection === 'admin_audit' ||
                activeSection === 'admin_backup') && (
                <AdminView
                  mode={activeSection}
                  currentUser={user}
                  users={users}
                  facilities={facilities}
                  photos={photos}
                  documents={documents}
                  auditLogs={auditLogs}
                  backups={backups}
                  onRefresh={refreshAll}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Non-intrusive offline / pending field queue bar */}
      {(isEffectivelyOffline || queueItems.length > 0) && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 z-40 no-print glass-panel px-3.5 py-2.5 border-amber-400/45 bg-amber-50/95 dark:bg-[#0b1f3b]/95 shadow-xl flex items-center gap-3 text-xs"
        >
          <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-bold text-slate-900 dark:text-white leading-tight">
              {isEffectivelyOffline ? 'Mode Pengawasan Offline Aktif' : 'Antrean Lapangan Siap Sinkron'}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {queueItems.length > 0
                ? `${queueItems.length} pengisian formulir tersimpan di perangkat`
                : 'Draf otomatis disimpan di perangkat'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!isEffectivelyOffline && queueItems.length > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void syncNow()}
                className="glass-btn-primary px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Sinkronkan
              </button>
            )}
            <button
              type="button"
              onClick={() => setOfflineModalOpen(true)}
              className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
            >
              Kelola
            </button>
          </div>
        </div>
      )}

      <OfflineQueueModal open={offlineModalOpen} onClose={() => setOfflineModalOpen(false)} />
    </div>
  );
};

function AppContent() {
  const { showToast } = useToast();
  const [authChecked, setAuthChecked] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [bootstrapConfigured, setBootstrapConfigured] = useState(true);
  const [user, setUser] = useState<UserAccount | null>(null);

  const [activeSection, setActiveSection] = useState<NavSectionKey>('dashboard_main');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offlineSnapshotSavedAt, setOfflineSnapshotSavedAt] = useState<string | null>(null);

  // Domain state fetched from SQL database via REST API
  const [districts, setDistricts] = useState<District[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [categories, setCategories] = useState<FacilityCategory[]>([]);
  const [subcategories, setSubcategories] = useState<FacilitySubcategory[]>([]);
  const [roadSegments, setRoadSegments] = useState<RoadSegment[]>([]);
  const [roadImports, setRoadImports] = useState<Array<Record<string, unknown>>>([]);
  const [roadHistory, setRoadHistory] = useState<Array<Record<string, unknown>>>([]);
  const [facilities, setFacilities] = useState<FacilityRecord[]>([]);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [damages, setDamages] = useState<DamageRecord[]>([]);
  const [damageHistory, setDamageHistory] = useState<Array<Record<string, unknown>>>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [backups, setBackups] = useState<Array<Record<string, unknown>>>([]);

  const checkStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{
        needsBootstrap: boolean;
        bootstrapConfigured?: boolean;
        user: UserAccount | null;
      }>('api/auth/status');
      setNeedsBootstrap(status.needsBootstrap);
      setBootstrapConfigured(status.bootstrapConfigured !== false);
      setUser(status.user);
    } catch {
      setNeedsBootstrap(false);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const loadWorkspaceData = useCallback(
    async (activeUser: UserAccount) => {
      setLoadingData(true);
      setLoadError(null);
      try {
        const [refRes, roadRes, facRes, inspRes, dmgRes, maintRes, schedRes, mediaRes, usersRes] =
          await Promise.all([
            apiRequest<{
              districts: District[];
              institutions: Institution[];
              categories: FacilityCategory[];
              subcategories: FacilitySubcategory[];
            }>('api/reference'),
            apiRequest<{
              road_segments: RoadSegment[];
              imports: Array<Record<string, unknown>>;
              history: Array<Record<string, unknown>>;
            }>('api/road-segments'),
            apiRequest<{ facilities: FacilityRecord[] }>('api/facilities'),
            apiRequest<{ inspections: InspectionRecord[] }>('api/inspections'),
            apiRequest<{ damages: DamageRecord[]; history: Array<Record<string, unknown>> }>(
              'api/damages'
            ),
            apiRequest<{ maintenance: MaintenanceRecord[] }>('api/maintenance'),
            apiRequest<{ schedules: ScheduleRecord[] }>('api/schedules'),
            apiRequest<{ photos: PhotoRecord[]; documents: DocumentRecord[] }>('api/media'),
            apiRequest<{ users: UserAccount[] }>('api/users'),
          ]);

        setDistricts(refRes.districts);
        setInstitutions(refRes.institutions);
        setCategories(refRes.categories);
        setSubcategories(refRes.subcategories || []);
        setRoadSegments(roadRes.road_segments);
        setRoadImports(roadRes.imports);
        setRoadHistory(roadRes.history);
        setFacilities(facRes.facilities);
        setInspections(inspRes.inspections);
        setDamages(dmgRes.damages);
        setDamageHistory(dmgRes.history);
        setMaintenance(maintRes.maintenance);
        setSchedules(schedRes.schedules);
        setPhotos(mediaRes.photos);
        setDocuments(mediaRes.documents);
        setUsers(usersRes.users);
        setOfflineSnapshotSavedAt(null);

        void saveWorkspaceOfflineSnapshot(activeUser.id, {
          districts: refRes.districts,
          institutions: refRes.institutions,
          categories: refRes.categories,
          subcategories: refRes.subcategories || [],
          roadSegments: roadRes.road_segments,
          roadImports: roadRes.imports,
          roadHistory: roadRes.history,
          facilities: facRes.facilities,
          inspections: inspRes.inspections,
          damages: dmgRes.damages,
          damageHistory: dmgRes.history,
          maintenance: maintRes.maintenance,
          schedules: schedRes.schedules,
          photos: mediaRes.photos,
          documents: mediaRes.documents,
          users: usersRes.users,
        });

        if (hasPermission(activeUser.role, 'view_audit_logs')) {
          const auditRes = await apiRequest<{ audit_logs: AuditLogRecord[] }>('api/audit-logs');
          setAuditLogs(auditRes.audit_logs);
        }
        if (hasPermission(activeUser.role, 'manage_config_backup')) {
          const bkpRes = await apiRequest<{ backups: Array<Record<string, unknown>> }>('api/backups');
          setBackups(bkpRes.backups);
        }
      } catch (err) {
        if (isLikelyOfflineOrNetworkError(err)) {
          const cached = await loadWorkspaceOfflineSnapshot(activeUser.id);
          if (cached?.snapshot) {
            const snap = cached.snapshot as Record<string, unknown>;
            if (Array.isArray(snap.districts)) setDistricts(snap.districts as District[]);
            if (Array.isArray(snap.institutions)) setInstitutions(snap.institutions as Institution[]);
            if (Array.isArray(snap.categories)) setCategories(snap.categories as FacilityCategory[]);
            if (Array.isArray(snap.subcategories)) {
              setSubcategories(snap.subcategories as FacilitySubcategory[]);
            }
            if (Array.isArray(snap.roadSegments)) setRoadSegments(snap.roadSegments as RoadSegment[]);
            if (Array.isArray(snap.roadImports)) {
              setRoadImports(snap.roadImports as Array<Record<string, unknown>>);
            }
            if (Array.isArray(snap.roadHistory)) {
              setRoadHistory(snap.roadHistory as Array<Record<string, unknown>>);
            }
            if (Array.isArray(snap.facilities)) setFacilities(snap.facilities as FacilityRecord[]);
            if (Array.isArray(snap.inspections)) {
              setInspections(snap.inspections as InspectionRecord[]);
            }
            if (Array.isArray(snap.damages)) setDamages(snap.damages as DamageRecord[]);
            if (Array.isArray(snap.damageHistory)) {
              setDamageHistory(snap.damageHistory as Array<Record<string, unknown>>);
            }
            if (Array.isArray(snap.maintenance)) {
              setMaintenance(snap.maintenance as MaintenanceRecord[]);
            }
            if (Array.isArray(snap.schedules)) setSchedules(snap.schedules as ScheduleRecord[]);
            if (Array.isArray(snap.photos)) setPhotos(snap.photos as PhotoRecord[]);
            if (Array.isArray(snap.documents)) setDocuments(snap.documents as DocumentRecord[]);
            if (Array.isArray(snap.users)) setUsers(snap.users as UserAccount[]);
            setOfflineSnapshotSavedAt(cached.savedAt);
            setLoadError(null);
            showToast(
              'info',
              'Mode Offline: Data Cadangan Dimuat',
              'Koneksi server terputus. Data terakhir dari perangkat ditampilkan.'
            );
            return;
          }
        }
        setLoadError((err as Error).message);
      } finally {
        setLoadingData(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (user) {
      void loadWorkspaceData(user);
    }
  }, [user, loadWorkspaceData]);

  const handleAuthenticated = (authedUser: UserAccount) => {
    setNeedsBootstrap(false);
    setUser(authedUser);
    setActiveSection(authedUser.role === 'teknisi' ? 'maintenance' : 'dashboard_main');
  };

  const handleLogout = async () => {
    try {
      await apiRequest('api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    void signOutGoogleForSheets();
    setAuthToken(null);
    setUser(null);
    await checkStatus();
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen relative flex flex-col items-center justify-center gap-3 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 hidden dark:block"
          style={{
            background:
              'radial-gradient(circle at 14% 16%, rgba(56, 189, 248, 0.22) 0%, transparent 42%), radial-gradient(circle at 86% 24%, rgba(37, 99, 235, 0.24) 0%, transparent 45%), radial-gradient(circle at 52% 92%, rgba(56, 189, 248, 0.14) 0%, transparent 48%)',
          }}
        />
        <div className="relative z-10 glass-panel px-8 py-6 flex flex-col items-center gap-3">
          <img
            src="./assets/aistudio/Logo_SIFASKES_Keselamatan_Jalan_17efa066.png"
            alt="Logo SIFASKES"
            referrerPolicy="no-referrer"
            className="h-20 w-auto object-contain drop-shadow-[0_4px_12px_rgba(15,23,42,0.12)] dark:[filter:drop-shadow(0_0_1.2px_rgba(255,255,255,0.95))_drop-shadow(0_6px_18px_rgba(56,189,248,0.38))]"
          />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Memuat sistem SIFASKES...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        needsBootstrap={needsBootstrap}
        bootstrapConfigured={bootstrapConfigured}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const refreshAll = async () => {
    await Promise.all([loadWorkspaceData(user), checkStatus()]);
  };

  return (
    <OfflineProvider userId={user.id} onSyncCompleted={refreshAll}>
      <AuthenticatedWorkspaceShell
        user={user}
        activeSection={activeSection}
        setActiveSection={setActiveSection}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        sidebarCollapsed={sidebarCollapsed}
        setSidebarCollapsed={setSidebarCollapsed}
        loadingData={loadingData}
        loadError={loadError}
        offlineSnapshotSavedAt={offlineSnapshotSavedAt}
        districts={districts}
        institutions={institutions}
        categories={categories}
        subcategories={subcategories}
        roadSegments={roadSegments}
        roadImports={roadImports}
        roadHistory={roadHistory}
        facilities={facilities}
        inspections={inspections}
        damages={damages}
        damageHistory={damageHistory}
        maintenance={maintenance}
        schedules={schedules}
        photos={photos}
        documents={documents}
        users={users}
        auditLogs={auditLogs}
        backups={backups}
        onLogout={handleLogout}
        refreshAll={refreshAll}
      />
    </OfflineProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </ThemeProvider>
  );
}
