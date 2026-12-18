import type { FacilityRecord, RoadSegment } from '../types';
import { getFacilityApillSystem } from './apillSystem';
import { formatPhaseDurationsText, parsePhaseDurations } from './apillTiming';
import { normalizeConditionStatus, normalizeOperationalStatus } from './inventoryValidation';

export interface DriveSpreadsheetItem {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SpreadsheetTabInfo {
  sheetId: number;
  title: string;
  index: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SpreadsheetTabInfo[];
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  const cleanId = trimmed.replace(/[^a-zA-Z0-9-_]/g, '');
  return cleanId.length >= 16 ? cleanId : '';
}

export function buildSheetValuesFromTable(
  columns: string[],
  rows: Array<Array<string | number>>
): string[][] {
  const header = columns.map((c) => String(c));
  const body = rows.map((row) =>
    row.map((cell) => (cell === null || cell === undefined ? '' : String(cell)))
  );
  return [header, ...body];
}

export function buildRoadSegmentsSheetValues(roadSegments: RoadSegment[]): string[][] {
  const columns = [
    'nomor_ruas',
    'nama_ruas',
    'kabupaten_kota',
    'panjang_km',
    'titik_awal',
    'titik_akhir',
    'sta_awal',
    'sta_akhir',
    'status_aktif',
    'sumber_data',
    'status_verifikasi',
    'keterangan_administratif',
  ];
  const rows = roadSegments.map((rs) => [
    rs.segment_number,
    rs.segment_name,
    rs.district_name || rs.district_name_raw || '',
    rs.length_km !== null && rs.length_km !== undefined ? rs.length_km : '',
    rs.start_point || '',
    rs.end_point || '',
    rs.sta_start || '',
    rs.sta_end || '',
    rs.is_active ? 'Aktif' : 'Nonaktif',
    rs.source_name || 'BBPJN Sulawesi Selatan',
    rs.verification_status || 'Terverifikasi',
    rs.admin_notes || '',
  ]);
  return buildSheetValuesFromTable(columns, rows);
}

export function buildFacilitiesSheetValues(facilities: FacilityRecord[]): string[][] {
  const columns = [
    'Kode Inventarisasi',
    'Kategori',
    'Subkategori',
    'Sistem APILL',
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
  const rows = facilities.map((f) => {
    const tl = f.traffic_light || null;
    const phases = tl ? parsePhaseDurations(tl.phase_durations_json) : [];
    const phaseCount = tl?.phase_count ?? (phases.length > 0 ? phases.length : '');
    const cycleSec = tl?.cycle_time_sec ?? '';
    return [
      f.inventory_code,
      f.category_name,
      f.subcategory_name || '',
      getFacilityApillSystem(f) || '',
      phaseCount,
      cycleSec,
      tl?.timing_mode || '',
      formatPhaseDurationsText(phases),
      f.name,
      f.province || 'Sulawesi Selatan',
      f.district_name,
      f.subdistrict || '',
      f.segment_number || '',
      f.segment_name || '',
      f.road_verification_status || (f.road_segment_id ? 'Terverifikasi' : 'Belum Terverifikasi'),
      f.location_name,
      f.sta || '',
      f.latitude ?? '',
      f.longitude ?? '',
      f.procurement_year ?? '',
      f.installation_year ?? '',
      f.unit_count,
      f.unit_label || 'Unit',
      f.brand_model || '',
      f.technical_specs || '',
      normalizeConditionStatus(f.condition_status),
      normalizeOperationalStatus(f.operational_status, f.condition_status),
      f.last_inspection_date || '',
      f.surveyor_name || '',
      f.verification_status,
      f.notes || '',
    ];
  });
  return buildSheetValuesFromTable(columns, rows);
}

export function parseSheetValuesToRecords(
  values: unknown[][]
): Array<Record<string, unknown>> {
  if (!Array.isArray(values) || values.length < 2) return [];
  const rawHeaders = values[0].map((h) => String(h ?? '').trim());
  const records: Array<Record<string, unknown>> = [];

  for (let i = 1; i < values.length; i += 1) {
    const rowCells = Array.isArray(values[i]) ? values[i] : [];
    const hasContent = rowCells.some((c) => String(c ?? '').trim().length > 0);
    if (!hasContent) continue;

    const record: Record<string, unknown> = {};
    rawHeaders.forEach((header, idx) => {
      if (!header) return;
      record[header] = rowCells[idx] ?? '';
    });
    records.push(record);
  }
  return records;
}

export const parseSheetValuesToRoadRows = parseSheetValuesToRecords;

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const apiErr =
      typeof parsed === 'object' &&
      parsed !== null &&
      'error' in parsed &&
      typeof (parsed as { error?: { message?: string } }).error?.message === 'string'
        ? (parsed as { error: { message: string } }).error.message
        : `Google API mengembalikan status ${res.status}`;
    if (res.status === 401) {
      throw new Error('Sesi akses Google berakhir. Silakan masuk ulang dengan akun Google.');
    }
    throw new Error(apiErr);
  }
  return parsed as T;
}

export async function listUserSpreadsheets(accessToken: string): Promise<DriveSpreadsheetItem[]> {
  const query = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=modifiedTime%20desc&pageSize=25&fields=${fields}`;
  const data = await googleFetch<{ files?: DriveSpreadsheetItem[] }>(url, accessToken);
  return data.files || [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const fields = encodeURIComponent(
    'spreadsheetId,spreadsheetUrl,properties(title),sheets(properties(sheetId,title,index))'
  );
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=${fields}`;
  const raw = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string; index?: number } }>;
  }>(url, accessToken);

  return {
    spreadsheetId: raw.spreadsheetId,
    title: raw.properties?.title || 'Spreadsheet Tanpa Judul',
    spreadsheetUrl:
      raw.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(raw.spreadsheetId)}/edit`,
    sheets: (raw.sheets || []).map((s, idx) => ({
      sheetId: s.properties?.sheetId ?? idx,
      title: s.properties?.title || `Sheet${idx + 1}`,
      index: s.properties?.index ?? idx,
    })),
  };
}

export async function readSpreadsheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<unknown[][]> {
  const safeRange = encodeURIComponent(`'${sheetTitle.replace(/'/g, "''")}'!A1:Z2000`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${safeRange}`;
  const data = await googleFetch<{ values?: unknown[][] }>(url, accessToken);
  return data.values || [];
}

export async function createSpreadsheetWithData(
  accessToken: string,
  title: string,
  sheetTitle: string,
  values: string[][]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string }> {
  const created = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: sheetTitle } }],
    }),
  });

  const actualSheetTitle = created.sheets?.[0]?.properties?.title || sheetTitle;
  const range = encodeURIComponent(`'${actualSheetTitle.replace(/'/g, "''")}'!A1`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      created.spreadsheetId
    )}/values/${range}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `'${actualSheetTitle.replace(/'/g, "''")}'!A1`,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(created.spreadsheetId)}/edit`,
    title: created.properties?.title || title,
  };
}

export async function overwriteSpreadsheetRange(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  values: string[][]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const escapedTab = `'${sheetTitle.replace(/'/g, "''")}'`;
  const clearRange = encodeURIComponent(escapedTab);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${clearRange}:clear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );

  const writeRange = encodeURIComponent(`${escapedTab}!A1`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${writeRange}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `${escapedTab}!A1`,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`,
  };
}
