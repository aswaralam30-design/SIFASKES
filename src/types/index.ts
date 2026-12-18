export type UserRole = 'super_admin' | 'admin' | 'teknisi';

export type StandardConditionStatus =
  | 'Baik'
  | 'Rusak Ringan'
  | 'Rusak Sedang'
  | 'Rusak Berat'
  | 'Hilang'
  | 'Belum Disurvei';

export type ConditionStatus =
  | StandardConditionStatus
  | 'Rusak ringan'
  | 'Rusak sedang'
  | 'Rusak berat'
  | 'Tidak berfungsi'
  | 'Belum diperiksa';

export type OperationalStatus =
  | 'Berfungsi Normal'
  | 'Berfungsi Sebagian'
  | 'Tidak Berfungsi'
  | 'Dalam Perbaikan'
  | 'Belum Dioperasikan';

export type RoadVerificationStatus = 'Terverifikasi' | 'Belum Terverifikasi';

export type DamagePriority = 'Darurat' | 'Tinggi' | 'Sedang' | 'Rendah';

export type WorkStatus =
  | 'Menunggu'
  | 'Dijadwalkan'
  | 'Dalam proses'
  | 'Selesai'
  | 'Ditunda'
  | 'Tidak dapat dilaksanakan';

export type AssetControlStatus =
  | 'Aset Milik BPTD'
  | 'Aset Milik BBPJN'
  | 'Aset Milik Pemerintah Daerah'
  | 'Aset Milik Instansi Lain'
  | 'Hanya Dipantau / Diinventarisasi BPTD';

export type BptdAuthorityStatus =
  | 'Kewenangan Penuh BPTD'
  | 'Kewenangan Bersama'
  | 'Bukan Kewenangan BPTD / Pemantauan';

export type VerificationStatus =
  | 'Terverifikasi'
  | 'Belum Diverifikasi'
  | 'Perlu Verifikasi'
  | 'Perlu Perbaikan Data';

export interface UserAccount {
  id: number;
  username: string;
  full_name: string;
  nip: string | null;
  email: string | null;
  phone: string | null;
  photo_path?: string | null;
  role: UserRole;
  role_name?: string;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
}

export interface District {
  id: number;
  code: string;
  name: string;
  type: 'Kabupaten' | 'Kota';
  capital: string | null;
}

export interface Institution {
  id: number;
  code: string;
  name: string;
  category: 'BPTD' | 'BBPJN' | 'Pemerintah Daerah' | 'Instansi Lain';
  notes: string | null;
}

export interface FacilityCategory {
  id: number;
  code: string;
  name: string;
  module_key: string;
}

export interface FacilitySubcategory {
  id: number;
  category_id: number;
  category_code?: string;
  code: string;
  name: string;
}

export interface RoadSegment {
  id: number;
  segment_number: string;
  segment_name: string;
  district_id: number | null;
  district_name?: string | null;
  district_name_raw: string | null;
  length_km: number | null;
  start_point: string | null;
  end_point: string | null;
  sta_start: string | null;
  sta_end: string | null;
  geometry_json: string | null;
  admin_notes: string | null;
  is_active: number;
  source_id: number;
  import_id: number | null;
  source_name: string;
  source_document_number: string | null;
  data_year: number | null;
  retrieval_date: string | null;
  verification_status: 'Terverifikasi' | 'Menunggu Verifikasi' | 'Perlu Pembaruan';
  updated_by: number | null;
  updated_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FacilityHistoryRecord {
  id: number;
  facility_id: number;
  event_type: string;
  summary: string;
  previous_data_json: string | null;
  new_data_json: string | null;
  changed_by: number | null;
  changed_by_name: string | null;
  created_at: string;
}

export interface TrafficLightSpec extends Record<string, unknown> {
  id?: number;
  facility_id?: number;
  intersection_name?: string | null;
  intersection_type?: string | null;
  intersection_legs?: number | null;
  pole_count?: number | null;
  lamp_count?: number | null;
  controller_type?: string | null;
  controller_brand_model?: string | null;
  phase_count?: number | null;
  cycle_time_sec?: number | null;
  phase_durations_json?: string | null;
  timing_mode?: string | null;
  installation_year?: number | null;
  physical_condition?: string | null;
  electrical_condition?: string | null;
  network_condition?: string | null;
  operational_status?: string | null;
}

export interface FacilityRecord {
  id: number;
  inventory_code: string;
  name: string;
  category_id: number;
  category_code: string;
  category_name: string;
  subcategory_id?: number | null;
  subcategory_code?: string | null;
  subcategory_name?: string | null;
  module_key: string;
  location_id: number;
  location_name: string;
  province?: string;
  district_id: number;
  district_name: string;
  subdistrict?: string | null;
  road_segment_id: number | null;
  segment_number: string | null;
  segment_name: string | null;
  road_verification_status?: RoadVerificationStatus;
  sta: string | null;
  latitude: number | null;
  longitude: number | null;
  procurement_year: number | null;
  installation_year?: number | null;
  unit_count: number;
  unit_label: string;
  brand_model?: string | null;
  technical_specs?: string | null;
  condition_status: ConditionStatus;
  operational_status?: OperationalStatus;
  last_inspection_date?: string | null;
  surveyor_name?: string | null;
  duplicate_flag_note?: string | null;
  asset_owner_id: number;
  asset_owner_name?: string;
  managing_institution_id: number;
  managing_institution_name?: string;
  maintenance_institution_id: number;
  maintenance_institution_name?: string;
  bptd_authority_status: BptdAuthorityStatus;
  budget_source: string | null;
  asset_control_status: AssetControlStatus;
  inventory_status: 'Terdata' | 'Dalam Pemutakhiran' | 'Belum Lengkap';
  verification_status: VerificationStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
  // Optional history & module-specific payloads
  history?: FacilityHistoryRecord[];
  traffic_light?: TrafficLightSpec | null;
  cctv_cameras?: Array<Record<string, unknown>>;
  zoss_location?: Record<string, unknown> | null;
  zoss_items?: Array<Record<string, unknown>>;
  conventional_pju?: Record<string, unknown> | null;
  conventional_pju_panel?: Record<string, unknown> | null;
  conventional_pju_lamp?: Record<string, unknown> | null;
  solar_pju?: Record<string, unknown> | null;
  solar_pju_panel?: Record<string, unknown> | null;
  solar_pju_battery?: Record<string, unknown> | null;
  solar_pju_controller?: Record<string, unknown> | null;
  solar_pju_lamp?: Record<string, unknown> | null;
}

export interface InspectionRecord {
  id: number;
  inspection_code: string;
  facility_id: number;
  facility_name?: string;
  inventory_code?: string;
  category_name?: string;
  district_name?: string;
  road_segment_name?: string;
  inspection_date: string;
  inspector_id: number | null;
  inspector_name: string;
  physical_condition: ConditionStatus;
  technical_condition: string | null;
  operational_status: string;
  damage_type: string | null;
  damage_level: string | null;
  follow_up_recommendation: string | null;
  notes: string | null;
  created_at: string;
}

export interface DamageRecord {
  id: number;
  report_number: string;
  report_date: string;
  facility_id: number;
  facility_name?: string;
  inventory_code?: string;
  category_code?: string;
  category_name?: string;
  district_id?: number;
  district_name?: string;
  road_segment_id?: number | null;
  segment_name?: string | null;
  damage_location: string;
  damage_type: string | null;
  description: string;
  cause: string | null;
  priority: DamagePriority;
  handling_recommendation: string | null;
  follow_up_status: WorkStatus;
  reported_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaintenanceDetail {
  id?: number;
  material_name: string;
  specification: string | null;
  quantity: number;
  unit: string;
  unit_cost: number | null;
  notes: string | null;
}

export interface MaintenanceRecord {
  id: number;
  work_number: string;
  facility_id: number;
  facility_name?: string;
  inventory_code?: string;
  category_code?: string;
  category_name?: string;
  district_name?: string;
  damage_id: number | null;
  damage_report_number?: string | null;
  work_location: string;
  work_type: 'Pemeriksaan Rutin' | 'Pemeliharaan Berkala' | 'Perbaikan' | 'Penggantian Komponen';
  start_date: string | null;
  target_date: string | null;
  completion_date: string | null;
  technician_id: number | null;
  technician_name: string | null;
  work_description: string;
  condition_before?: string | null;
  damage_type?: string | null;
  condition_after?: string | null;
  total_cost: number | null;
  work_result: string | null;
  status: WorkStatus;
  details?: MaintenanceDetail[];
  created_at: string;
  updated_at: string;
}

export interface ScheduleRecord {
  id: number;
  schedule_code: string;
  facility_id: number;
  facility_name?: string;
  inventory_code?: string;
  district_name?: string;
  schedule_type: 'Pemeriksaan Rutin' | 'Pemeliharaan Berkala' | 'Jadwal Perbaikan';
  planned_date: string;
  due_date: string | null;
  assigned_to: number | null;
  assigned_name?: string | null;
  status: 'Terjadwal' | 'Dalam proses' | 'Selesai' | 'Terlewati' | 'Dibatalkan';
  notes: string | null;
  created_at: string;
}

export interface PhotoRecord {
  id: number;
  entity_type: string;
  entity_id: number;
  photo_category: 'Kondisi Lapangan' | 'Pemeriksaan' | 'Kerusakan' | 'Sebelum Perbaikan' | 'Sesudah Perbaikan';
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  caption: string | null;
  taken_date: string | null;
  uploader_name: string | null;
  created_at: string;
}

export interface DocumentRecord {
  id: number;
  entity_type: string;
  entity_id: number;
  title: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  document_date: string | null;
  uploader_name: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: number;
  user_id: number | null;
  username: string | null;
  activity_type: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string;
  ip_address: string | null;
  created_at: string;
}
