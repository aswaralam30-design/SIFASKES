import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkOrderPdfData, formatRupiah } from './workOrderPdf';
import type { MaintenanceRecord } from '../types';

test('formatRupiah formats Indonesian currency or returns dash', () => {
  assert.equal(formatRupiah(null), '-');
  assert.equal(formatRupiah(undefined), '-');
  assert.equal(formatRupiah(1500000), 'Rp 1.500.000');
});

test('buildWorkOrderPdfData formats metadata and material table accurately', () => {
  const sample: MaintenanceRecord = {
    id: 12,
    work_number: 'PKJ-2026-000123',
    facility_id: 5,
    facility_name: 'APILL Simpang Lima',
    inventory_code: 'SIFASKES-APILL-2026-0001',
    district_name: 'Kota Makassar',
    damage_id: 3,
    damage_report_number: 'KRK-2026-000009',
    work_location: 'Jln. Urip Sumoharjo KM 4',
    work_type: 'Perbaikan',
    start_date: '2026-11-01',
    target_date: '2026-11-03',
    completion_date: '2026-11-02',
    technician_id: 4,
    technician_name: 'Andi Baso',
    work_description: 'Penggantian modul LED merah dan pemeriksaan kabel controller',
    condition_before: 'Rusak Sedang',
    damage_type: 'Aspek lampu mati',
    condition_after: 'Baik',
    total_cost: 2750000,
    work_result: 'Seluruh aspek lampu menyala normal',
    status: 'Selesai',
    details: [
      {
        material_name: 'Modul LED 30cm Merah',
        specification: '220V IP65',
        quantity: 2,
        unit: 'Unit',
        unit_cost: 950000,
        notes: 'Garansi 1 tahun',
      },
    ],
    created_at: '2026-11-01',
    updated_at: '2026-11-02',
  };

  const payload = buildWorkOrderPdfData(sample);
  assert.equal(payload.fileName, 'SPK_BeritaAcara_PKJ-2026-000123.pdf');
  assert.equal(payload.materialRows.length, 1);
  assert.equal(payload.materialRows[0][1], 'Modul LED 30cm Merah (220V IP65)');
  assert.equal(payload.materialRows[0][2], '2 Unit');
  const condRow = payload.metaRows.find(([k]) => k === 'Kondisi Sebelum → Sesudah');
  assert.ok(condRow);
  assert.ok(condRow[1].includes('Rusak Sedang') && condRow[1].includes('Baik'));
});
