import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Modal } from './ui/Modal';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Pasang aplikasi SIFASKES (PWA)"
        title="Pasang aplikasi ke perangkat untuk mode offline lapangan"
        className="glass-btn-secondary px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
        <span className="hidden xl:inline">Pasang Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Panduan pasang di iOS"
          className="glass-btn-secondary px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
          <span className="hidden xl:inline">Pasang iOS</span>
        </button>

        <Modal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Pasang SIFASKES di iPhone / iPad"
          subtitle="Akses cepat dan dukungan pengawasan lapangan offline"
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
            <p>
              1. Ketuk ikon <strong>Bagikan (Share)</strong> pada bilah navigasi Safari.
            </p>
            <p>
              2. Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
            </p>
            <p>
              3. Ketuk <strong>Tambah</strong> untuk memasang aplikasi SIFASKES.
            </p>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="glass-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </Modal>
      </>
    );
  }

  return null;
};
