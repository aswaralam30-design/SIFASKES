import type { ApillSystemType } from '../src/utils/apillSystem';

export interface OfficialApillSeedItem {
  inventory_code: string;
  district_code: string;
  intersection_name: string;
  intersection_type: 'Bersinyal';
  apill_system: ApillSystemType;
  procurement_year: number;
  intersection_legs: number | null;
  subcategory_code: 'APILL_3_KAKI' | 'APILL_4_KAKI' | 'APILL_MULTI_KAKI';
  incomplete_name?: boolean;
  notes?: string;
}

const RAW_PDF_APILL_ROWS: ReadonlyArray<{
  district_code: string;
  intersection_name: string;
  apill_system: ApillSystemType;
  procurement_year: number;
  incomplete_name?: boolean;
  notes?: string;
}> = [
  // 1. MAKASSAR (20)
  { district_code: '7371', intersection_name: 'SIMPANG 5 BANDARA', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 3 GOA RIA', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 BADOKA', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 DAYA', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 BTP', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 3 TELLO', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 BAWAKARAENG', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 G. LATIMOJONG', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 KARTINI', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 KERUNG-KERUNG', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 SADDANG', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 LANDAK', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 3 ALAUDDIN', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 MALENGKERI', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 MESJID RAYA', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 ANDALAS', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 5 FLY OVER', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 4 BOULVARD', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 3 PENGAYOMAN', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7371', intersection_name: 'SIMPANG 3 HERTASNING', apill_system: 'OTONOM', procurement_year: 2022 },

  // 2. MAROS (3)
  { district_code: '7308', intersection_name: 'SIMPANG 3 BRI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7308', intersection_name: 'SIMPANG 3 PTB', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7308', intersection_name: 'SIMPANG 4 POLRES', apill_system: 'ATCS', procurement_year: 2022 },

  // 3. PANGKEP (3)
  { district_code: '7309', intersection_name: 'SIMPANG 4 TAMAN SAFIR', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7309', intersection_name: 'SIMPANG 4 LABBAKKANG', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7309', intersection_name: 'SIMPANG 4 SIBERI', apill_system: 'ATCS', procurement_year: 2022 },

  // 4. BARRU (3)
  { district_code: '7310', intersection_name: 'SIMPANG 4 PEKKAE', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7310', intersection_name: 'SIMPANG 4 RS BARRU', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7310', intersection_name: 'SIMPANG 4 TUGU PAYUNG', apill_system: 'ATCS', procurement_year: 2022 },

  // 5. PARE-PARE (5)
  { district_code: '7372', intersection_name: 'SIMPANG 3 TERMINAL', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7372', intersection_name: 'SIMPANG 4 POLSEK LAPPADE', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7372', intersection_name: 'SIMPANG 4 SPBU UJUNG BULU', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7372', intersection_name: 'SIMPANG 3 JENDERAL AHMAD YANI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7372', intersection_name: 'SIMPANG 4 ANDI MAKASSAU', apill_system: 'OTONOM', procurement_year: 2022 },

  // 6. PINRANG (4)
  { district_code: '7315', intersection_name: 'SIMPANG 4 MASJID JAMI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7315', intersection_name: 'SIMPANG 5 TUGU PINRANG', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7315', intersection_name: 'SIMPANG 4 PINRANG-ENREKANG', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7315', intersection_name: 'SIMPANG 4 MALL PINRANG', apill_system: 'SEMI ATCS', procurement_year: 2022 },

  // 7. ENREKANG (1)
  { district_code: '7316', intersection_name: 'SIMPANG 4 BRI', apill_system: 'OTONOM', procurement_year: 2022 },

  // 8. TORAJA UTARA (1)
  { district_code: '7326', intersection_name: 'SIMPANG 4 KANDEAN', apill_system: 'OTONOM', procurement_year: 2022 },

  // 9. PALOPO (8)
  { district_code: '7373', intersection_name: 'SIMPANG 4 WALIKOTA', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 4 JAMI', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 4 BINTORU', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 4 MASJID AGUNG', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 4 MCD', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 4 RUJAB WALIKOTA', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 5 SAM RATULANGI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7373', intersection_name: 'SIMPANG 4 TAMAN BACAN', apill_system: 'OTONOM', procurement_year: 2022 },

  // 10. LUWU UTARA (3)
  { district_code: '7322', intersection_name: 'SIMPANG 4 RUJAB', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7322', intersection_name: 'SIMPANG 4 TAMAN', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7322', intersection_name: 'SIMPANG 4 KANTOR BUPATI', apill_system: 'OTONOM', procurement_year: 2022 },

  // 11. LUWU TIMUR (2 - incomplete names in source PDF)
  {
    district_code: '7324',
    intersection_name: 'SIMPANG 4 (Luwu Timur - Titik 1)',
    apill_system: 'OTONOM',
    procurement_year: 2022,
    incomplete_name: true,
    notes: 'Nama simpang pada dokumen sumber tertulis "SIMPANG 4......"; perlu survei verifikasi nama simpang lapangan.',
  },
  {
    district_code: '7324',
    intersection_name: 'SIMPANG 4 (Luwu Timur - Titik 2)',
    apill_system: 'OTONOM',
    procurement_year: 2022,
    incomplete_name: true,
    notes: 'Nama simpang pada dokumen sumber tertulis "SIMPNAG 4...."; perlu survei verifikasi nama simpang lapangan.',
  },

  // 12. LUWU (5)
  { district_code: '7317', intersection_name: 'SIMPANG 4 BUA', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7317', intersection_name: 'SIMPANG 4 RS BATARA GURU', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7317', intersection_name: 'SIMPANG 4 LAP. RISAJU', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7317', intersection_name: 'SIMPANG 4 POLRES', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7317', intersection_name: 'SIMPANG 4 LAPANGAN', apill_system: 'OTONOM', procurement_year: 2022 },

  // 13. TAKALAR (1)
  { district_code: '7305', intersection_name: 'SIMPANG 3 TUGU', apill_system: 'OTONOM', procurement_year: 2022 },

  // 14. WAJO (5)
  { district_code: '7313', intersection_name: 'SIMPANG 4 SPBU AMESSANGENG', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7313', intersection_name: 'SIMPANG 3 TAMAN TUGU JUANG', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7313', intersection_name: 'SIMPANG 4 MESJID AGUNG', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7313', intersection_name: 'SIMPANG 4 TUGU PAHLAWAN', apill_system: 'OTONOM', procurement_year: 2022 },
  {
    district_code: '7313',
    intersection_name: 'SIMPANG 4 TUGU PAHLAWAN (Titik 2)',
    apill_system: 'OTONOM',
    procurement_year: 2022,
    notes: 'Tercatat baris ganda pada dokumen sumber untuk Simpang 4 Tugu Pahlawan (Kab. Wajo); harap verifikasi lapangan.',
  },

  // 15. BONE (7)
  { district_code: '7311', intersection_name: 'SIMPANG 4 MESJID AGUNG MARIF', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7311', intersection_name: 'SIMPANG 4 TAMAN KOTA (SEMI ATCS)', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7311', intersection_name: 'SIMPANG 4 JEND. AHMADYANI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7311', intersection_name: 'SIMPANG 4 DINKES', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7311', intersection_name: 'SIMPANG 4 TAMAN KOTA (OTONOM)', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7311', intersection_name: 'SIMPANG 4 RUJAB', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7311', intersection_name: 'SIMPANG 4 TK IDHATA 2', apill_system: 'OTONOM', procurement_year: 2022 },

  // 16. SINJAI (3)
  { district_code: '7307', intersection_name: 'SIMPANG 4 A.P. PETTARANI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7307', intersection_name: 'SIMPANG 4 BANK MANDIRI', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7307', intersection_name: 'SIMPANG 4 TAMAN KARAMPUANG', apill_system: 'SEMI ATCS', procurement_year: 2022 },

  // 17. BULUKUMBA (3)
  { district_code: '7302', intersection_name: 'SIMPANG 4 LANTO-PETTARANI', apill_system: 'SEMI ATCS', procurement_year: 2022 },
  { district_code: '7302', intersection_name: 'SIMPANG 4 WISMA LIMA TUJUH', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7302', intersection_name: 'SIMPANG 3 SAM-PAHLAWAN', apill_system: 'OTONOM', procurement_year: 2022 },

  // 18. GOWA (5)
  { district_code: '7306', intersection_name: 'SIMPANG 3 KODAM', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7306', intersection_name: 'SIMPANG 4 KOMPLEKS SDN', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7306', intersection_name: 'SIMPANG 4 BALLA LOMPOA', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7306', intersection_name: 'SIMPANG 4 MALINO', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7306', intersection_name: 'SIMPANG KALEGOWA', apill_system: 'OTONOM', procurement_year: 2022 },

  // 19. JENEPONTO (8)
  { district_code: '7304', intersection_name: 'SIMPANG 3 PENDIDIKAN LENTU', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7304', intersection_name: 'SIMPANG 4 LAP. BONTOTANGNGA', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7304', intersection_name: 'SIMPANG 4 KODIM', apill_system: 'OTONOM', procurement_year: 2022, notes: 'Pada dokumen sumber tertulis "SIMPANAG 4 KODIM".' },
  { district_code: '7304', intersection_name: 'SIMPANG 3 INSTITUT TURATEA', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7304', intersection_name: 'SIMPANG 5 TAMAN TURATEA', apill_system: 'ATCS', procurement_year: 2022 },
  { district_code: '7304', intersection_name: 'SIMPANG 4 POLRES', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7304', intersection_name: 'SIMPANG 4 PLN GI', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7304', intersection_name: 'SIMPANG 4 MESJID HIDAYATULLAH', apill_system: 'OTONOM', procurement_year: 2022 },

  // 20. BANTAENG (4)
  { district_code: '7303', intersection_name: 'SIMPANG 4 DAMKAR', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7303', intersection_name: 'SIMPANG 4 POS LALU LINTAS', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7303', intersection_name: 'SIMPANG 4 MONUMEN PATUNG', apill_system: 'OTONOM', procurement_year: 2022 },
  { district_code: '7303', intersection_name: 'SIMPANG 4 KLINIK UTAMA', apill_system: 'OTONOM', procurement_year: 2022 },

  // 21. KEP. SELAYAR (1)
  { district_code: '7301', intersection_name: 'SIMPANG 4 MR DIY', apill_system: 'OTONOM', procurement_year: 2022 },
];

function inferLegsAndSubcategory(name: string): {
  legs: number | null;
  subcategory: 'APILL_3_KAKI' | 'APILL_4_KAKI' | 'APILL_MULTI_KAKI';
} {
  if (/\bSIMPANG\s+3\b/i.test(name)) {
    return { legs: 3, subcategory: 'APILL_3_KAKI' };
  }
  if (/\bSIMPANG\s+5\b/i.test(name)) {
    return { legs: 5, subcategory: 'APILL_MULTI_KAKI' };
  }
  return { legs: 4, subcategory: 'APILL_4_KAKI' };
}

export const SULSEL_OFFICIAL_APILL: ReadonlyArray<OfficialApillSeedItem> =
  RAW_PDF_APILL_ROWS.map((row, idx) => {
    const { legs, subcategory } = inferLegsAndSubcategory(row.intersection_name);
    const seq = String(idx + 1).padStart(4, '0');
    return {
      inventory_code: `SIFASKES-APILL-2022-${seq}`,
      district_code: row.district_code,
      intersection_name: row.intersection_name,
      intersection_type: 'Bersinyal',
      apill_system: row.apill_system,
      procurement_year: row.procurement_year,
      intersection_legs: row.incomplete_name ? null : legs,
      subcategory_code: subcategory,
      incomplete_name: row.incomplete_name,
      notes:
        row.notes ||
        'Sumber: Daftar Data Traffic Light Provinsi Sulawesi Selatan (Tahun Pengadaan 2022).',
    };
  });
