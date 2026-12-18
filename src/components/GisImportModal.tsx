import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCode2, Loader2, MapPin, Route, Upload } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { FacilityRecord, RoadSegment } from '../types';
import { parseGisFileContent, type ParsedGisResult } from '../utils/gisExchange';
import { Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

interface GisImportModalProps {
  open: boolean;
  onClose: () => void;
  roadSegments: RoadSegment[];
  facilities: FacilityRecord[];
  onRefresh: () => Promise<void>;
}

export const GisImportModal: React.FC<GisImportModalProps> = ({
  open,
  onClose,
  roadSegments,
  facilities,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedGisResult | null>(null);
  const [applyCorridors, setApplyCorridors] = useState(true);
  const [applyPoints, setApplyPoints] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roadIndex = useMemo(() => {
    const nums = new Set(roadSegments.map((r) => r.segment_number.trim().toUpperCase()));
    const names = new Set(roadSegments.map((r) => r.segment_name.trim().toUpperCase()));
    return { nums, names };
  }, [roadSegments]);

  const facIndex = useMemo(() => {
    const codes = new Set(facilities.map((f) => f.inventory_code.trim().toUpperCase()));
    const names = new Set(facilities.map((f) => f.name.trim().toUpperCase()));
    return { codes, names };
  }, [facilities]);

  const matchedCounts = useMemo(() => {
    if (!parsed) return { corridors: 0, points: 0 };
    const corridors = parsed.corridors.filter((c) => {
      const n = (c.segment_number || '').trim().toUpperCase();
      const nm = (c.segment_name || '').trim().toUpperCase();
      return (n && roadIndex.nums.has(n)) || (nm && roadIndex.names.has(nm));
    }).length;
    const points = parsed.points.filter((p) => {
      const c = (p.inventory_code || '').trim().toUpperCase();
      const nm = p.name.trim().toUpperCase();
      return (c && facIndex.codes.has(c)) || (nm && facIndex.names.has(nm));
    }).length;
    return { corridors, points };
  }, [parsed, roadIndex, facIndex]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseGisFileContent(text, file.name);
      setFileName(file.name);
      setParsed(res);
      setApplyCorridors(res.corridors.length > 0);
      setApplyPoints(res.points.length > 0);
    } catch (err) {
      setError((err as Error).message || 'Gagal membaca berkas GIS.');
    }
  };

  const handleImportSubmit = async () => {
    if (!parsed) return;
    setError(null);
    setImporting(true);
    try {
      let totalUpdated = 0;
      const summaryParts: string[] = [];

      if (applyCorridors && parsed.corridors.length > 0) {
        const resCor = await apiRequest<{ updated: number; unmatched: number }>(
          'api/road-segments/import-gis',
          {
            method: 'POST',
            body: JSON.stringify({
              file_name: fileName,
              corridors: parsed.corridors,
            }),
          }
        );
        totalUpdated += resCor.updated;
        summaryParts.push(`${resCor.updated} koridor ruas diperbarui`);
      }

      if (applyPoints && parsed.points.length > 0) {
        const resPts = await apiRequest<{ updated: number; unmatched: number }>(
          'api/facilities/import-gis-points',
          {
            method: 'POST',
            body: JSON.stringify({
              file_name: fileName,
              points: parsed.points,
            }),
          }
        );
        totalUpdated += resPts.updated;
        summaryParts.push(`${resPts.updated} koordinat fasilitas diperbarui`);
      }

      await onRefresh();
      showToast(
        totalUpdated > 0 ? 'success' : 'info',
        'Impor GIS Selesai',
        summaryParts.join(' · ') || 'Tidak ada entitas yang cocok dengan master data.'
      );
      setParsed(null);
      setFileName('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor Berkas Spasial GIS (GeoJSON / KML)"
      subtitle="Pembaruan geometri koridor ruas jalan nasional dan koordinat GPS fasilitas dari BBPJN, QGIS, atau Google Earth"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-500/15 border border-red-400/35 text-xs text-red-700 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="glass-subtile p-4 rounded-xl space-y-2.5">
          <label
            htmlFor="gis-file-input"
            className="block text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            Pilih Berkas GeoJSON (.geojson / .json) atau KML (.kml)
          </label>
          <input
            id="gis-file-input"
            type="file"
            accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml"
            onChange={handleFileChange}
            className="glass-input w-full px-3 py-2 text-xs file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-600/15 file:text-blue-700 dark:file:bg-sky-400/20 dark:file:text-cyan-200 cursor-pointer"
          />
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            Geometri <strong>LineString / MultiLineString</strong> akan dicocokkan dengan nomor ruas (<code>segment_number</code>) atau nama ruas jalan nasional, sedangkan <strong>Point</strong> dicocokkan dengan kode inventarisasi (<code>inventory_code</code>) atau nama fasilitas.
          </p>
        </div>

        {parsed && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="glass-subtile p-3.5 rounded-xl flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyCorridors}
                  disabled={parsed.corridors.length === 0}
                  onChange={(e) => setApplyCorridors(e.target.checked)}
                  className="mt-1 rounded"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <Route className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
                    <span>Koridor Ruas ({parsed.corridors.length})</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    Cocok dengan master ruas: <strong>{matchedCounts.corridors}</strong> koridor
                  </p>
                </div>
              </label>

              <label className="glass-subtile p-3.5 rounded-xl flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyPoints}
                  disabled={parsed.points.length === 0}
                  onChange={(e) => setApplyPoints(e.target.checked)}
                  className="mt-1 rounded"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                    <span>Titik Fasilitas ({parsed.points.length})</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    Cocok dengan inventarisasi: <strong>{matchedCounts.points}</strong> titik GPS
                  </p>
                </div>
              </label>
            </div>

            {parsed.warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Catatan Pembacaan Berkas ({parsed.warnings.length}):
                </p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {parsed.warnings.slice(0, 4).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <FileCode2 className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <span>
                Berkas <strong>{fileName}</strong> terbaca sebagai format{' '}
                <strong className="uppercase">{parsed.format}</strong>.
              </span>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={
              importing ||
              !parsed ||
              ((!applyCorridors || parsed.corridors.length === 0) &&
                (!applyPoints || parsed.points.length === 0))
            }
            onClick={() => void handleImportSubmit()}
            className="glass-btn-primary px-4 py-2 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {importing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {importing ? 'Menerapkan...' : 'Terapkan ke Database'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
