import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface PrintableMetadataPair {
  label: string;
  value: string;
}

export interface PrintableExtraSection {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface PrintableDocumentSpec {
  title: string;
  subtitle?: string;
  filterSummary?: string;
  orientation?: 'portrait' | 'landscape';
  metadataPairs?: PrintableMetadataPair[];
  columns: string[];
  rows: string[][];
  extraSections?: PrintableExtraSection[];
  summaryBadge?: string;
  printedBy?: string;
  printedAt?: string;
  fileNamePrefix?: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintableHtml(spec: PrintableDocumentSpec): string {
  const orientation = spec.orientation === 'portrait' ? 'portrait' : 'landscape';
  const printedAt = spec.printedAt || new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const printedBy = spec.printedBy || 'Petugas BPTD Kelas II Sulsel';

  const metadataHtml =
    spec.metadataPairs && spec.metadataPairs.length > 0
      ? `<div class="meta-grid">${spec.metadataPairs
          .map(
            (m) => `<div class="meta-item"><span class="meta-label">${escapeHtml(
              m.label
            )}</span><span class="meta-value">${escapeHtml(m.value || '-')}</span></div>`
          )
          .join('')}</div>`
      : '';

  const tableRowsHtml =
    spec.rows.length > 0
      ? spec.rows
          .map(
            (row, rowIdx) =>
              `<tr class="${rowIdx % 2 === 1 ? 'alt' : ''}">${row
                .map((cell) => `<td>${escapeHtml(cell)}</td>`)
                .join('')}</tr>`
          )
          .join('')
      : `<tr><td colspan="${Math.max(1, spec.columns.length)}" class="empty-cell">Tidak ada data yang tersedia untuk dicetak.</td></tr>`;

  const extraSectionsHtml = (spec.extraSections || [])
    .map((sec) => {
      const secRows =
        sec.rows.length > 0
          ? sec.rows
              .map(
                (r, idx) =>
                  `<tr class="${idx % 2 === 1 ? 'alt' : ''}">${r
                    .map((c) => `<td>${escapeHtml(c)}</td>`)
                    .join('')}</tr>`
              )
              .join('')
          : `<tr><td colspan="${Math.max(1, sec.columns.length)}" class="empty-cell">Tidak ada rincian.</td></tr>`;
      return `
        <div class="section-block">
          <h3 class="section-title">${escapeHtml(sec.title)}</h3>
          <table>
            <thead>
              <tr>${sec.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>
            </thead>
            <tbody>${secRows}</tbody>
          </table>
        </div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(spec.title)} — SIFASKES BPTD Kelas II Sulawesi Selatan</title>
  <style>
    @page {
      size: A4 ${orientation};
      margin: 12mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 10.5px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc-wrap {
      width: 100%;
      padding: 24px 28px;
    }
    @media print {
      .doc-wrap {
        padding: 0;
      }
    }
    .kop-header {
      border-bottom: 2.5px solid #0a2458;
      padding-bottom: 10px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .kop-inst {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #1e3a8a;
      margin: 0;
    }
    .kop-unit {
      font-size: 13px;
      font-weight: 700;
      color: #0a2458;
      margin: 2px 0 0;
    }
    .kop-app {
      font-size: 9.5px;
      color: #475569;
      margin: 2px 0 0;
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      font-size: 9.5px;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
    }
    .doc-title-box {
      margin-bottom: 10px;
    }
    .doc-title {
      font-size: 14px;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }
    .doc-sub {
      font-size: 10px;
      color: #475569;
      margin: 3px 0 0;
    }
    .filter-bar {
      margin-top: 6px;
      padding: 6px 10px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 9.5px;
      color: #334155;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px 14px;
      padding: 10px 12px;
      margin-bottom: 12px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #f8fafc;
    }
    .meta-item {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .meta-label {
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #64748b;
    }
    .meta-value {
      font-size: 10px;
      font-weight: 600;
      color: #0f172a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 4px;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      background: #0a2458;
      color: #ffffff;
      text-align: left;
      font-size: 9px;
      font-weight: 700;
      padding: 6px 8px;
      border: 1px solid #0a2458;
    }
    td {
      padding: 5px 8px;
      border: 1px solid #cbd5e1;
      font-size: 9.5px;
      color: #0f172a;
      vertical-align: top;
      word-break: break-word;
    }
    tr.alt td {
      background: #f8fafc;
    }
    .empty-cell {
      text-align: center;
      color: #64748b;
      padding: 16px;
    }
    .section-block {
      margin-top: 14px;
      break-inside: avoid;
    }
    .section-title {
      font-size: 11px;
      font-weight: 700;
      color: #0a2458;
      margin: 0 0 6px;
    }
    .sig-footer {
      margin-top: 22px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      break-inside: avoid;
    }
    .sig-box {
      width: 240px;
      font-size: 9.5px;
      color: #334155;
    }
    .sig-space {
      height: 46px;
    }
    .sig-name {
      font-weight: 700;
      color: #0f172a;
      border-top: 1px solid #64748b;
      padding-top: 3px;
    }
  </style>
</head>
<body>
  <div class="doc-wrap">
    <div class="kop-header">
      <div>
        <p class="kop-inst">Kementerian Perhubungan Republik Indonesia · Ditjen Perhubungan Darat</p>
        <p class="kop-unit">Balai Pengelola Transportasi Darat (BPTD) Kelas II Sulawesi Selatan</p>
        <p class="kop-app">SIFASKES — Sistem Informasi Fasilitas Keselamatan Jalan</p>
      </div>
      <div class="badge">${escapeHtml(spec.summaryBadge || `${spec.rows.length} Baris Data`)}</div>
    </div>

    <div class="doc-title-box">
      <h1 class="doc-title">${escapeHtml(spec.title)}</h1>
      ${spec.subtitle ? `<p class="doc-sub">${escapeHtml(spec.subtitle)}</p>` : ''}
      ${spec.filterSummary ? `<div class="filter-bar">Filter Aktif: ${escapeHtml(spec.filterSummary)}</div>` : ''}
    </div>

    ${metadataHtml}

    <table>
      <thead>
        <tr>${spec.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>
      </thead>
      <tbody>${tableRowsHtml}</tbody>
    </table>

    ${extraSectionsHtml}

    <div class="sig-footer">
      <div class="sig-box">
        <div>Mengetahui,</div>
        <div>Penanggung Jawab Teknis Perlengkapan Jalan</div>
        <div class="sig-space"></div>
        <div class="sig-name">BPTD Kelas II Sulawesi Selatan</div>
      </div>
      <div class="sig-box">
        <div>Makassar, ${escapeHtml(printedAt)}</div>
        <div>Dicetak oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(printedBy)}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function printHtmlDocument(html: string): boolean {
  if (typeof document === 'undefined') return false;

  const existing = document.getElementById('sifaskes-print-frame');
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'sifaskes-print-frame';
  iframe.title = 'Dokumen Cetak SIFASKES';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  let triggered = false;
  const triggerPrint = () => {
    if (triggered) return;
    triggered = true;
    try {
      const win = iframe.contentWindow;
      if (win) {
        win.focus();
        win.print();
      } else {
        window.print();
      }
    } catch {
      window.print();
    }
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 3000);
  };

  iframe.onload = () => {
    window.setTimeout(triggerPrint, 60);
  };

  document.body.appendChild(iframe);
  iframe.srcdoc = html;

  // Fallback in case srcdoc load doesn't fire synchronously in some embedded environments
  window.setTimeout(triggerPrint, 450);
  return true;
}

export function exportPrintablePdf(spec: PrintableDocumentSpec): string {
  const orientation = spec.orientation === 'portrait' ? 'portrait' : 'landscape';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = orientation === 'landscape' ? 297 : 210;

  doc.setFillColor(10, 36, 88);
  doc.rect(0, 0, pageWidth, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10.5);
  doc.text('KEMENTERIAN PERHUBUNGAN - DITJEN PERHUBUNGAN DARAT', 14, 9);
  doc.setFontSize(9);
  doc.text('BPTD KELAS II SULAWESI SELATAN — SIFASKES', 14, 15);
  doc.setFontSize(8);
  doc.text(spec.summaryBadge || `${spec.rows.length} Baris Data`, pageWidth - 14, 15, {
    align: 'right',
  });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11.5);
  doc.text(spec.title, 14, 30);
  let cursorY = 35;

  if (spec.subtitle) {
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(spec.subtitle, 14, cursorY);
    cursorY += 5;
  }
  if (spec.filterSummary) {
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(`Filter: ${spec.filterSummary}`, 14, cursorY);
    cursorY += 5;
  }

  if (spec.metadataPairs && spec.metadataPairs.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      head: [['Atribut', 'Nilai']],
      body: spec.metadataPairs.map((m) => [m.label, m.value || '-']),
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2 },
      columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold' } },
    });
    cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 5;
  }

  autoTable(doc, {
    startY: cursorY,
    head: [spec.columns],
    body: spec.rows,
    theme: 'striped',
    headStyles: { fillColor: [10, 36, 88], textColor: 255, fontSize: 8 },
    styles: { fontSize: 7.8, cellPadding: 2 },
  });
  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 6;

  for (const sec of spec.extraSections || []) {
    doc.setFontSize(9.5);
    doc.setTextColor(10, 36, 88);
    doc.text(sec.title, 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      head: [sec.columns],
      body: sec.rows,
      theme: 'grid',
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 2 },
    });
    cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 6;
  }

  const safePrefix = (spec.fileNamePrefix || 'sifaskes_cetak')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_');
  const fileName = `${safePrefix}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(fileName);
  return fileName;
}
