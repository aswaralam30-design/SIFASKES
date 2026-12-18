export interface ErbisParsedRow {
  rowIndex: number;
  segment_number: string;
  segment_name: string;
  district_name_raw: string;
  length_km: number | null;
  start_point: string | null;
  end_point: string | null;
  sta_start: string | null;
  sta_end: string | null;
  geometry_json: string | null;
  admin_notes: string | null;
  is_active: number;
  status: 'valid' | 'duplicate_existing' | 'duplicate_in_file' | 'invalid';
  errors: string[];
}

export interface ErbisParseSummary {
  rows: ErbisParsedRow[];
  validCount: number;
  duplicateExistingCount: number;
  duplicateInFileCount: number;
  invalidCount: number;
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function pickField(obj: Record<string, unknown>, candidates: string[]): string {
  const entries = Object.entries(obj);
  for (const cand of candidates) {
    for (const [k, v] of entries) {
      if (normalizeHeader(k) === cand && v !== undefined && v !== null) {
        return String(v).trim();
      }
    }
  }
  return '';
}

function parseOptionalNumber(val: string): { value: number | null; valid: boolean } {
  if (!val) return { value: null, valid: true };
  const cleaned = val.replace(',', '.');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { value: null, valid: false };
  }
  return { value: num, valid: true };
}

function validateOptionalGeometry(val: string): { json: string | null; valid: boolean } {
  if (!val) return { json: null, valid: true };
  try {
    const parsed = JSON.parse(val);
    if (typeof parsed !== 'object' || parsed === null) {
      return { json: null, valid: false };
    }
    return { json: JSON.stringify(parsed), valid: true };
  } catch {
    return { json: null, valid: false };
  }
}

/**
 * Memvalidasi baris data ruas jalan nasional BBPJN Sulawesi Selatan tanpa mengisi angka perkiraan.
 */
export function validateErbisRows(
  rawRows: Array<Record<string, unknown>>,
  existingSegmentNumbers: ReadonlySet<string>
): ErbisParseSummary {
  const seenInFile = new Set<string>();
  const rows: ErbisParsedRow[] = [];

  let validCount = 0;
  let duplicateExistingCount = 0;
  let duplicateInFileCount = 0;
  let invalidCount = 0;

  rawRows.forEach((raw, idx) => {
    const rowIndex = idx + 1;
    const segment_number = pickField(raw, [
      'nomor_ruas',
      'no_ruas',
      'segment_number',
      'kode_ruas',
      'link_id',
    ]);
    const segment_name = pickField(raw, [
      'nama_ruas',
      'nama_ruas_jalan',
      'segment_name',
      'link_name',
    ]);
    const district_name_raw = pickField(raw, [
      'kabupaten_kota',
      'kab_kota',
      'district',
      'wilayah',
    ]);
    const lengthRaw = pickField(raw, ['panjang_km', 'panjang_ruas', 'panjang', 'length_km']);
    const start_point = pickField(raw, ['titik_awal', 'start_point', 'awal']) || null;
    const end_point = pickField(raw, ['titik_akhir', 'end_point', 'akhir']) || null;
    const sta_start = pickField(raw, ['sta_awal', 'sta_start']) || null;
    const sta_end = pickField(raw, ['sta_akhir', 'sta_end']) || null;
    const geomRaw = pickField(raw, ['geometri_geojson', 'geometry_json', 'koordinat', 'geometri']);
    const admin_notes = pickField(raw, ['keterangan', 'keterangan_administratif', 'admin_notes']) || null;
    const activeRaw = pickField(raw, ['status_aktif', 'aktif', 'is_active']).toLowerCase();

    const errors: string[] = [];
    if (!segment_number) errors.push('Nomor ruas wajib diisi sesuai daftar ruas jalan nasional.');
    if (!segment_name) errors.push('Nama ruas jalan wajib diisi sesuai daftar ruas jalan nasional.');

    const parsedLength = parseOptionalNumber(lengthRaw);
    if (!parsedLength.valid) {
      errors.push('Panjang ruas harus berupa angka non-negatif atau dikosongkan jika belum tersedia.');
    }

    const parsedGeom = validateOptionalGeometry(geomRaw);
    if (!parsedGeom.valid) {
      errors.push('Format geometri/koordinat harus JSON/GeoJSON valid atau dikosongkan.');
    }

    const is_active =
      activeRaw === '0' || activeRaw === 'nonaktif' || activeRaw === 'tidak' || activeRaw === 'false'
        ? 0
        : 1;

    let status: ErbisParsedRow['status'] = 'valid';
    if (errors.length > 0) {
      status = 'invalid';
      invalidCount += 1;
    } else if (seenInFile.has(segment_number)) {
      status = 'duplicate_in_file';
      duplicateInFileCount += 1;
    } else if (existingSegmentNumbers.has(segment_number)) {
      status = 'duplicate_existing';
      duplicateExistingCount += 1;
    } else {
      validCount += 1;
    }

    if (segment_number) {
      seenInFile.add(segment_number);
    }

    rows.push({
      rowIndex,
      segment_number,
      segment_name,
      district_name_raw,
      length_km: parsedLength.value,
      start_point,
      end_point,
      sta_start,
      sta_end,
      geometry_json: parsedGeom.json,
      admin_notes,
      is_active,
      status,
      errors,
    });
  });

  return {
    rows,
    validCount,
    duplicateExistingCount,
    duplicateInFileCount,
    invalidCount,
  };
}

/**
 * Parsing CSV sederhana (mendukung pemisah koma atau titik koma dan kutip ganda).
 */
export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);

  if (lines.length < 2) return [];

  const firstLine = lines[0];
  const delimiter = firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';

  const splitCsvLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  };

  const headers = splitCsvLine(lines[0]);
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    if (cells.every((c) => c === '')) continue;
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });
    records.push(row);
  }
  return records;
}
