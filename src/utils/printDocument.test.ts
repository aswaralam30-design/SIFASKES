import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrintableHtml, escapeHtml } from './printDocument';

test('escapeHtml neutralizes HTML injection characters', () => {
  assert.equal(escapeHtml('<script>"alert"&\'x\'</script>'), '&lt;script&gt;&quot;alert&quot;&amp;&#39;x&#39;&lt;/script&gt;');
});

test('buildPrintableHtml outputs complete official A4 print markup with Kop Surat, metadata, and extra sections', () => {
  const html = buildPrintableHtml({
    title: 'Laporan APILL Provinsi Sulawesi Selatan',
    subtitle: 'Rekapitulasi Persimpangan & Siklus Fase',
    filterSummary: 'Kabupaten/Kota: Kota Makassar',
    orientation: 'portrait',
    summaryBadge: '2 Persimpangan',
    printedBy: 'Super Admin',
    printedAt: '12 Desember 2026',
    metadataPairs: [{ label: 'Wilayah Kerja', value: 'Sulawesi Selatan' }],
    columns: ['Kode', 'Persimpangan', 'Siklus & Fase'],
    rows: [['SIFASKES-APILL-001', 'Simpang 5 Bandara <Test>', '4 Fase · 120 dtk']],
    extraSections: [
      {
        title: 'Rincian Fase Lampu',
        columns: ['Fase', 'Hijau'],
        rows: [['Fase 1', '35 dtk']],
      },
    ],
  });

  assert.ok(html.includes('size: A4 portrait;'));
  assert.ok(html.includes('Balai Pengelola Transportasi Darat (BPTD) Kelas II Sulawesi Selatan'));
  assert.ok(html.includes('Simpang 5 Bandara &lt;Test&gt;'));
  assert.ok(html.includes('4 Fase · 120 dtk'));
  assert.ok(html.includes('Rincian Fase Lampu'));
  assert.ok(html.includes('Super Admin'));
});
