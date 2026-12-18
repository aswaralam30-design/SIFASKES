import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, Search, X } from 'lucide-react';
import type { RoadSegment } from '../types';

interface RoadSegmentComboboxProps {
  roadSegments: RoadSegment[];
  value: string;
  onChange: (roadSegmentId: string) => void;
  districtId?: string;
  inputId?: string;
  label?: string;
  placeholder?: string;
}

export const RoadSegmentCombobox: React.FC<RoadSegmentComboboxProps> = ({
  roadSegments,
  value,
  onChange,
  districtId,
  inputId = 'road-segment-search',
  label = 'Ruas Jalan Nasional (Master Sulawesi Selatan)',
  placeholder = 'Cari nomor atau nama ruas jalan Sulsel (misal: 010 / Pettarani / Maros)...',
}) => {
  const selectedRoad = useMemo(
    () => roadSegments.find((r) => String(r.id) === String(value)) || null,
    [roadSegments, value]
  );

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredRoads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = roadSegments.filter((r) => {
      if (!q) return true;
      const haystack = `${r.segment_number} ${r.segment_name} ${r.district_name || ''} ${r.district_name_raw || ''}`.toLowerCase();
      return haystack.includes(q);
    });

    if (districtId) {
      const distNum = Number(districtId);
      list.sort((a, b) => {
        const aMatch = a.district_id === distNum ? 0 : 1;
        const bMatch = b.district_id === distNum ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return a.segment_number.localeCompare(b.segment_number);
      });
    }
    return list;
  }, [roadSegments, query, districtId]);

  const displayedRoads = filteredRoads.slice(0, 45);

  return (
    <div ref={containerRef} className="relative">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <label htmlFor={inputId} className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
          {label}
        </label>
        {selectedRoad ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            {selectedRoad.verification_status === 'Terverifikasi'
              ? 'Terverifikasi Master Sulsel'
              : selectedRoad.verification_status}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
            <Clock className="w-3 h-3" aria-hidden="true" />
            Belum Terverifikasi (Opsional)
          </span>
        )}
      </div>

      {selectedRoad && !open ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm bg-sky-50/80 dark:bg-sky-400/15 border border-sky-300 dark:border-sky-300/35 rounded-xl text-slate-900 dark:text-white transition-all">
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(true);
            }}
            className="text-left flex-1 min-w-0 cursor-pointer"
          >
            <span className="font-mono font-bold text-[#0A2458] dark:text-cyan-300 mr-2">{selectedRoad.segment_number}</span>
            <span className="font-medium truncate">{selectedRoad.segment_name}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onChange('');
              setQuery('');
            }}
            aria-label="Hapus pilihan ruas jalan"
            className="p-1 rounded-lg hover:bg-sky-100 dark:hover:bg-white/10 text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 dark:text-cyan-300/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id={inputId}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={placeholder}
            className="glass-input w-full pl-9 pr-8 py-2 text-sm"
          />
          {(query || selectedRoad) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                if (selectedRoad) setOpen(false);
              }}
              aria-label="Tutup atau bersihkan pencarian ruas"
              className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-400 dark:text-slate-300 hover:text-slate-700 dark:hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {open && (
        <div
          role="listbox"
          aria-label="Pilihan ruas jalan nasional Sulawesi Selatan"
          className="glass-dropdown absolute z-40 mt-1.5 w-full rounded-2xl max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/10"
        >
          <button
            type="button"
            onClick={() => {
              onChange('');
              setQuery('');
              setOpen(false);
            }}
            className="w-full px-3 py-2 text-left text-xs text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-400/10 hover:bg-amber-100/70 dark:hover:bg-amber-400/20 font-medium cursor-pointer transition-colors"
          >
            -- Tidak Terhubung / Belum Terverifikasi --
          </button>
          {displayedRoads.length === 0 ? (
            <div className="px-3 py-3 text-xs text-slate-500 dark:text-slate-300">
              Tidak ditemukan ruas jalan Sulawesi Selatan yang cocok dengan &ldquo;{query}&rdquo;. Biarkan kosong untuk status Belum Terverifikasi.
            </div>
          ) : (
            displayedRoads.map((rs) => {
              const isSelected = String(rs.id) === String(value);
              return (
                <button
                  key={rs.id}
                  type="button"
                  onClick={() => {
                    onChange(String(rs.id));
                    setQuery('');
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs hover:bg-blue-50/80 dark:hover:bg-sky-400/15 transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                    isSelected ? 'bg-blue-50/90 dark:bg-sky-400/20 font-semibold' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-[#0A2458] dark:text-cyan-300 mr-2">
                      {rs.segment_number}
                    </span>
                    <span className="text-slate-800 dark:text-slate-100">{rs.segment_name}</span>
                  </div>
                  {(rs.district_name || rs.district_name_raw) && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {rs.district_name || rs.district_name_raw}
                    </span>
                  )}
                </button>
              );
            })
          )}
          {filteredRoads.length > displayedRoads.length && (
            <div className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-300 bg-slate-100/70 dark:bg-white/[0.04] text-center">
              Menampilkan {displayedRoads.length} dari {filteredRoads.length} ruas cocok. Ketik lebih spesifik untuk mempersempit.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
