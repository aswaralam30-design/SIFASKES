import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvText, validateErbisRows } from './erbisParser';

test('parseCsvText parses semicolon and comma delimited road segment headers', () => {
  const csv = [
    'Nomor Ruas;Nama Ruas;Kabupaten/Kota;Panjang (km);STA Awal;STA Akhir',
    '001;Bts. Kota Makassar - Maros;Kabupaten Maros;18.45;0+000;18+450',
  ].join('\n');

  const rows = parseCsvText(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]['Nomor Ruas'], '001');
  assert.equal(rows[0]['Panjang (km)'], '18.45');
});

test('validateErbisRows detects missing fields, invalid numbers, in-file duplicates, and existing duplicates without inventing missing values', () => {
  const existing = new Set(['001']);
  const summary = validateErbisRows(
    [
      { nomor_ruas: '002', nama_ruas: 'Maros - Pangkep', kabupaten_kota: 'Kabupaten Pangkajene dan Kepulauan', panjang_km: '' },
      { nomor_ruas: '001', nama_ruas: 'Sudah Ada', kabupaten_kota: 'Kota Makassar' },
      { nomor_ruas: '002', nama_ruas: 'Duplikat File', kabupaten_kota: 'Kabupaten Maros' },
      { nomor_ruas: '', nama_ruas: 'Tanpa Nomor', panjang_km: '-5' },
    ],
    existing
  );

  assert.equal(summary.validCount, 1);
  assert.equal(summary.duplicateExistingCount, 1);
  assert.equal(summary.duplicateInFileCount, 1);
  assert.equal(summary.invalidCount, 1);
  assert.equal(summary.rows[0].length_km, null);
  assert.equal(summary.rows[0].status, 'valid');
  assert.equal(summary.rows[1].status, 'duplicate_existing');
  assert.equal(summary.rows[2].status, 'duplicate_in_file');
  assert.equal(summary.rows[3].status, 'invalid');
});
