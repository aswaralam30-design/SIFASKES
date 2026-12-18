import * as XLSX from 'xlsx';
import type {
  District,
  FacilityCategory,
  FacilitySubcategory,
  RoadSegment,
} from '../types';
import { APILL_SYSTEM_TYPES } from './apillSystem';
import { APILL_TIMING_MODES } from './apillTiming';
import { SULSEL_COORDINATE_BOUNDS } from './coordinates';
import {
  STANDARD_CONDITIONS,
  STANDARD_OPERATIONAL_STATUSES,
  type ParsedInventoryImportRow,
} from './inventoryValidation';

const COMMON_PREFIX_HEADERS = [
  'Kode Inventarisasi',
  'Kategori Perlengkapan',
  'Subkategori Perlengkapan',
  'Nama Fasilitas',
  'Provinsi',
  'Kabupaten/Kota',
  'Kecamatan',
  'Nomor Ruas',
  'Nama Ruas Jalan',
  'Lokasi Patokan',
  'STA',
  'Lintang',
  'Bujur',
  'Tahun Pengadaan',
  'Tahun Pemasangan',
  'Jumlah Unit',
  'Satuan',
  'Merek/Tipe',
];

const COMMON_SUFFIX_HEADERS = [
  'Spesifikasi Teknis',
  'Kondisi Fisik',
  'Status Operasional',
  'Tanggal Pemeriksaan Terakhir',
  'Petugas Pendata',
  'Keterangan',
];

const CATEGORY_SPECIFIC_HEADERS: Record<string, string[]> = {
  APILL: [
    'Sistem APILL',
    'Jumlah Tiang',
    'Jumlah Lampu',
    'Jumlah Fase APILL',
    'Waktu Siklus APILL (Detik)',
    'Mode Program APILL',
    'Rincian Durasi Fase APILL',
  ],
  CCTV: [
    'Nama Persimpangan APILL ATCS',
    'IP Address Kamera',
    'Nama NVR',
    'Nomor Channel',
    'Endpoint RTSP',
  ],
  ATCS: [
    'Jumlah Kaki Simpang',
    'Perangkat Utama ATCS',
  ],
  ZOSS: [
    'Nama Sekolah',
    'Nama Jalan Sekolah',
  ],
  PJU_PLN: [
    'Kode PJU',
    'ID Pelanggan PLN',
    'Daya Terpasang (VA)',
    'Jenis Lampu',
    'Daya Lampu (Watt)',
    'Jumlah Tiang',
  ],
  PJU_SOLAR: [
    'Kode PJU',
    'Jenis Panel Surya',
    'Kapasitas Panel (Wp)',
    'Jenis Baterai',
    'Kapasitas Baterai (Ah)',
    'Controller (MPPT/PWM)',
    'Daya Lampu LED (Watt)',
  ],
};

export function getTemplateHeadersForCategory(categoryCode: string): string[] {
  if (categoryCode === 'ALL') {
    return [
      ...COMMON_PREFIX_HEADERS,
      ...CATEGORY_SPECIFIC_HEADERS.APILL,
      ...COMMON_SUFFIX_HEADERS,
    ];
  }
  const extra = CATEGORY_SPECIFIC_HEADERS[categoryCode] || [];
  return [...COMMON_PREFIX_HEADERS, ...extra, ...COMMON_SUFFIX_HEADERS];
}

export function buildCategoryImportTemplateWorkbook(
  categoryCode: string,
  refs: {
    categories: FacilityCategory[];
    subcategories: FacilitySubcategory[];
    districts: District[];
    roadSegments: RoadSegment[];
  }
): { workbook: XLSX.WorkBook; fileName: string; categoryLabel: string } {
  const selectedCategory =
    categoryCode === 'ALL'
      ? null
      : refs.categories.find((c) => c.code === categoryCode) || null;
  const headers = getTemplateHeadersForCategory(selectedCategory?.code || 'ALL');
  const scopedSubcategories = selectedCategory
    ? refs.subcategories.filter((s) => s.category_id === selectedCategory.id)
    : refs.subcategories;

  const formatGuideRow = headers.map((col) => {
    if (col === 'Kode Inventarisasi') return '(Opsional - otomatis jika kosong)';
    if (col === 'Kategori Perlengkapan') {
      return selectedCategory ? selectedCategory.name : '(Isi sesuai Daftar Pilihan)';
    }
    if (col === 'Subkategori Perlengkapan') {
      return scopedSubcategories[0]?.name || '(Lihat sheet Daftar Pilihan)';
    }
    if (col === 'Provinsi') return 'Sulawesi Selatan';
    if (col === 'Kabupaten/Kota') return '(Lihat 24 Kab/Kota di Daftar Pilihan)';
    if (col === 'Lintang') {
      return `${SULSEL_COORDINATE_BOUNDS.minLat} s/d ${SULSEL_COORDINATE_BOUNDS.maxLat} (desimal, contoh format: -5.xxxxxx)`;
    }
    if (col === 'Bujur') {
      return `${SULSEL_COORDINATE_BOUNDS.minLon} s/d ${SULSEL_COORDINATE_BOUNDS.maxLon} (desimal, contoh format: 119.xxxxxx)`;
    }
    if (col === 'Tahun Pengadaan' || col === 'Tahun Pemasangan') return 'YYYY (misal: 2024)';
    if (col === 'Jumlah Unit') return 'Bilangan bulat >= 1';
    if (col === 'Kondisi Fisik') return 'Kosong -> Belum Disurvei (JANGAN isi otomatis Baik)';
    if (col === 'Status Operasional') return 'Kosong + Kondisi Belum Disurvei -> Belum Dioperasikan';
    if (col === 'Tanggal Pemeriksaan Terakhir') return 'YYYY-MM-DD';
    if (col === 'Sistem APILL') return APILL_SYSTEM_TYPES.join(' | ');
    if (col === 'Mode Program APILL') return APILL_TIMING_MODES.join(' | ');
    if (col === 'Rincian Durasi Fase APILL') return 'Format: F1:30|F2:25|F3:25';
    return 'Isi sesuai data lapangan aktual';
  });

  const wb = XLSX.utils.book_new();
  // Sheet 1: Template siap isi (baris 1 header wajib; jangan menaruh data fiktif)
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([headers]),
    'Template Inventarisasi'
  );

  // Sheet 2: Panduan format per kolom & aturan validasi
  const formatSheetRows = [
    ['Kolom Template', 'Aturan Pengisian & Format'],
    ...headers.map((h, i) => [h, formatGuideRow[i]]),
    [
      'Validasi Koordinat Sulsel',
      `Lintang wajib di rentang ${SULSEL_COORDINATE_BOUNDS.minLat} s/d ${SULSEL_COORDINATE_BOUNDS.maxLat} dan Bujur di rentang ${SULSEL_COORDINATE_BOUNDS.minLon} s/d ${SULSEL_COORDINATE_BOUNDS.maxLon}. Baris di luar wilayah Sulawesi Selatan akan ditolak saat impor.`,
    ],
    [
      'Aturan Status Kondisi Kosong',
      'Jika kolom Kondisi Fisik dikosongkan, sistem otomatis mengisi status "Belum Disurvei" dan Status Operasional "Belum Dioperasikan" (tidak lagi diisi otomatis "Baik").',
    ],
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(formatSheetRows),
    'Panduan Pengisian'
  );

  // Sheet 3: Daftar pilihan dropdown resmi untuk salin/validasi di Excel
  const maxChoices = Math.max(
    refs.categories.length,
    scopedSubcategories.length,
    refs.districts.length,
    STANDARD_CONDITIONS.length,
    STANDARD_OPERATIONAL_STATUSES.length,
    APILL_SYSTEM_TYPES.length
  );
  const dropdownRows: Array<Array<string>> = [
    [
      'Kategori Perlengkapan',
      'Subkategori Perlengkapan',
      'Kabupaten/Kota Sulsel',
      'Kondisi Fisik',
      'Status Operasional',
      'Sistem APILL',
    ],
  ];
  for (let i = 0; i < maxChoices; i += 1) {
    dropdownRows.push([
      refs.categories[i]?.name || '',
      scopedSubcategories[i]?.name || '',
      refs.districts[i]?.name || '',
      STANDARD_CONDITIONS[i] || '',
      STANDARD_OPERATIONAL_STATUSES[i] || '',
      APILL_SYSTEM_TYPES[i] || '',
    ]);
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(dropdownRows),
    'Daftar Pilihan'
  );

  // Sheet 4: Referensi Master Ruas Jalan Nasional Sulawesi Selatan
  const roadRefRows = [
    ['Nomor Ruas', 'Nama Ruas Jalan Nasional', 'Kabupaten / Kota', 'Status Verifikasi'],
    ...refs.roadSegments.map((rs) => [
      rs.segment_number,
      rs.segment_name,
      rs.district_name || rs.district_name_raw || '-',
      rs.verification_status,
    ]),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(roadRefRows),
    'Referensi Ruas Sulsel'
  );

  const safeCode = (selectedCategory?.code || 'UMUM').toLowerCase();
  return {
    workbook: wb,
    fileName: `template_impor_${safeCode}_sifaskes.xlsx`,
    categoryLabel: selectedCategory ? selectedCategory.name : 'Semua Kategori (Umum)',
  };
}

export function buildFailedImportRowsWorkbook(
  rows: ParsedInventoryImportRow[]
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const failed = rows.filter((r) => r.status !== 'valid');
  const aoa = [
    [
      'Baris Excel',
      'Status Validasi',
      'Nama Fasilitas',
      'Kategori',
      'Kabupaten/Kota',
      'Lintang',
      'Bujur',
      'Alasan Gagal / Peringatan',
    ],
    ...failed.map((r) => [
      r.rowIndex,
      r.status === 'invalid' ? 'Tidak Valid (Ditolak)' : 'Potensi Duplikat',
      r.name || '-',
      r.category_name || '-',
      r.district_name || '-',
      r.latitude !== null ? String(r.latitude) : '-',
      r.longitude !== null ? String(r.longitude) : '-',
      r.messages.join('; ') || '-',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Laporan Baris Gagal');
  return wb;
}
