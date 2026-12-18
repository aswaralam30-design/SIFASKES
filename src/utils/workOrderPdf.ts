import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { MaintenanceRecord } from '../types';

export interface WorkOrderPdfPayload {
  fileName: string;
  title: string;
  subtitle: string;
  metaRows: Array<[string, string]>;
  materialRows: Array<[string, string, string, string]>;
  workDescription: string;
  workResult: string;
  technicianName: string;
}

export function formatRupiah(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '-';
  return `Rp ${Number(amount).toLocaleString('id-ID')}`;
}

export function buildWorkOrderPdfData(record: MaintenanceRecord): WorkOrderPdfPayload {
  const safeWorkNo = String(record.work_number || `PKJ-${record.id}`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const facLabel = [record.inventory_code, record.facility_name].filter(Boolean).join(' — ') || `Fasilitas #${record.facility_id}`;
  const dateRange = [
    record.start_date ? `Mulai: ${record.start_date}` : null,
    record.target_date ? `Target: ${record.target_date}` : null,
    record.completion_date ? `Selesai: ${record.completion_date}` : null,
  ]
    .filter(Boolean)
    .join(' | ') || '-';

  const metaRows: Array<[string, string]> = [
    ['Nomor Pekerjaan / SPK', record.work_number],
    ['Jenis Pekerjaan', record.work_type],
    ['Status Pekerjaan', record.status],
    ['Fasilitas Keselamatan Jalan', facLabel],
    ['Kabupaten / Kota', record.district_name || '-'],
    ['Lokasi Pekerjaan', record.work_location || '-'],
    ['Terkait Laporan Kerusakan', record.damage_report_number || '-'],
    ['Petugas / Teknisi Pelaksana', record.technician_name || '-'],
    ['Jadwal Pelaksanaan', dateRange],
    ['Jenis Kerusakan', record.damage_type || '-'],
    [
      'Kondisi Sebelum → Sesudah',
      `${record.condition_before || '-'}  →  ${record.condition_after || 'Belum ditentukan'}`,
    ],
    ['Realisasi / Estimasi Biaya', formatRupiah(record.total_cost)],
  ];

  const details = Array.isArray(record.details) ? record.details : [];
  const materialRows: Array<[string, string, string, string]> =
    details.length > 0
      ? details.map((d, idx) => [
          String(idx + 1),
          d.material_name + (d.specification ? ` (${d.specification})` : ''),
          `${d.quantity} ${d.unit || 'Unit'}`,
          d.notes || (d.unit_cost ? formatRupiah(d.unit_cost) : '-'),
        ])
      : [['-', 'Tidak ada komponen/material tercatat', '-', '-']];

  return {
    fileName: `SPK_BeritaAcara_${safeWorkNo}.pdf`,
    title: 'SURAT PERINTAH KERJA (SPK) & BERITA ACARA PEMELIHARAAN',
    subtitle: 'FASILITAS KESELAMATAN JALAN — WILAYAH KERJA PROVINSI SULAWESI SELATAN',
    metaRows,
    materialRows,
    workDescription: record.work_description || '-',
    workResult: record.work_result || 'Belum ada catatan hasil akhir pekerjaan.',
    technicianName: record.technician_name || 'Teknisi Pelaksana',
  };
}

export function exportWorkOrderPdf(record: MaintenanceRecord): string {
  const data = buildWorkOrderPdfData(record);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(10, 36, 88);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text('KEMENTERIAN PERHUBUNGAN REPUBLIK INDONESIA', 14, 10);
  doc.setFontSize(9);
  doc.text('DIREKTORAT JENDERAL PERHUBUNGAN DARAT — BPTD KELAS II SULAWESI SELATAN', 14, 16);
  doc.setFontSize(8);
  doc.text('SIFASKES — Sistem Informasi Fasilitas Keselamatan Jalan', 14, 21);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text(data.title, 14, 33);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(data.subtitle, 14, 38);

  autoTable(doc, {
    startY: 43,
    head: [['Atribut Pekerjaan', 'Keterangan']],
    body: data.metaRows,
    theme: 'grid',
    headStyles: { fillColor: [10, 36, 88], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: {
      0: { cellWidth: 56, fontStyle: 'bold', textColor: [30, 41, 59] },
      1: { cellWidth: 126 },
    },
  });

  const afterMetaY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 135;

  autoTable(doc, {
    startY: afterMetaY + 5,
    head: [['Uraian Pekerjaan', 'Hasil Pekerjaan / Tindak Lanjut Teknis']],
    body: [[data.workDescription, data.workResult]],
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
  });

  const afterDescY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;

  autoTable(doc, {
    startY: afterDescY + 5,
    head: [['No', 'Material / Komponen Digunakan', 'Volume', 'Catatan / Harga Satuan']],
    body: data.materialRows,
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 32 },
    },
  });

  const finalY = Math.min(
    248,
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 215) + 12
  );
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Mengetahui,', 25, finalY);
  doc.text('Admin / Penanggung Jawab Teknis BPTD', 25, finalY + 5);
  doc.text('( ___________________________ )', 25, finalY + 24);

  doc.text(`Makassar, ${new Date().toISOString().slice(0, 10)}`, 132, finalY);
  doc.text('Teknisi Pelaksana,', 132, finalY + 5);
  doc.text(`( ${data.technicianName} )`, 132, finalY + 24);

  doc.save(data.fileName);
  return data.fileName;
}
