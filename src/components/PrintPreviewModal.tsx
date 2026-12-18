import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Printer, RectangleHorizontal, RectangleVertical } from 'lucide-react';
import {
  buildPrintableHtml,
  exportPrintablePdf,
  printHtmlDocument,
  type PrintableDocumentSpec,
} from '../utils/printDocument';
import { Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

interface PrintPreviewModalProps {
  spec: PrintableDocumentSpec | null;
  onClose: () => void;
  onAfterPrint?: (spec: PrintableDocumentSpec) => void;
  onAfterExportPdf?: (spec: PrintableDocumentSpec, fileName: string) => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  spec,
  onClose,
  onAfterPrint,
  onAfterExportPdf,
}) => {
  const { showToast } = useToast();
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>(
    spec?.orientation === 'portrait' ? 'portrait' : 'landscape'
  );

  useEffect(() => {
    if (spec) {
      setOrientation(spec.orientation === 'portrait' ? 'portrait' : 'landscape');
    }
  }, [spec]);

  const resolvedSpec = useMemo<PrintableDocumentSpec | null>(() => {
    if (!spec) return null;
    return { ...spec, orientation };
  }, [spec, orientation]);

  const printableHtml = useMemo(() => {
    if (!resolvedSpec) return '';
    return buildPrintableHtml(resolvedSpec);
  }, [resolvedSpec]);

  const handleTriggerPrint = () => {
    if (!resolvedSpec || !printableHtml) return;
    const ok = printHtmlDocument(printableHtml);
    if (ok) {
      onAfterPrint?.(resolvedSpec);
      showToast(
        'info',
        'Dialog Cetak Dibuka',
        'Pilih printer fisik atau "Save as PDF" pada jendela cetak browser.'
      );
    } else {
      showToast(
        'error',
        'Cetak Tidak Tersedia',
        'Gunakan tombol Simpan PDF Siap Cetak sebagai alternatif.'
      );
    }
  };

  const handleDownloadPdf = () => {
    if (!resolvedSpec) return;
    try {
      const fileName = exportPrintablePdf(resolvedSpec);
      onAfterExportPdf?.(resolvedSpec, fileName);
      showToast('success', 'PDF Siap Cetak Diunduh', `Berkas ${fileName} telah dibuat.`);
    } catch (err) {
      showToast('error', 'Gagal membuat PDF', (err as Error).message);
    }
  };

  return (
    <Modal
      open={Boolean(resolvedSpec)}
      onClose={onClose}
      title="Pratinjau Cetak Dokumen Resmi"
      subtitle={
        resolvedSpec
          ? `${resolvedSpec.title} · Format A4 ${
              orientation === 'landscape' ? 'Lanskap' : 'Potret'
            }`
          : undefined
      }
      maxWidthClass="max-w-5xl"
    >
      {resolvedSpec && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 glass-subtile p-3 rounded-xl">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Orientasi Kertas:
              </span>
              <div className="inline-flex rounded-xl p-1 bg-slate-200/70 dark:bg-white/[0.06] border border-slate-300/60 dark:border-white/15">
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-white dark:bg-sky-500/30 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <RectangleHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  Lanskap
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white dark:bg-sky-500/30 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <RectangleVertical className="w-3.5 h-3.5" aria-hidden="true" />
                  Potret
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="glass-btn-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-300" aria-hidden="true" />
                Simpan PDF Siap Cetak
              </button>
              <button
                type="button"
                onClick={handleTriggerPrint}
                className="glass-btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Cetak ke Printer
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-300/80 dark:border-white/20 bg-slate-200/75 dark:bg-slate-950/60 p-3 sm:p-5 overflow-hidden">
            <div
              className={`mx-auto bg-white rounded-xl shadow-2xl overflow-hidden border border-slate-300 transition-all ${
                orientation === 'portrait' ? 'max-w-[780px]' : 'w-full'
              }`}
            >
              <iframe
                title="Pratinjau Dokumen Cetak A4"
                srcDoc={printableHtml}
                className="w-full h-[60vh] min-h-[420px] bg-white border-0"
              />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
