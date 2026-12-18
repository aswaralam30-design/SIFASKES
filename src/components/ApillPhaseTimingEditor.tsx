import React from 'react';
import { Clock, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  APILL_TIMING_MODES,
  calculateCycleTotalFromPhases,
  calculatePhaseTotalSec,
  createDefaultPhases,
  type ApillPhaseDuration,
} from '../utils/apillTiming';

interface ApillPhaseTimingEditorProps {
  idPrefix: string;
  phaseCount: string;
  cycleTimeSec: string;
  timingMode: string;
  phases: ApillPhaseDuration[];
  onPhaseCountChange: (value: string) => void;
  onCycleTimeSecChange: (value: string) => void;
  onTimingModeChange: (value: string) => void;
  onPhasesChange: (nextPhases: ApillPhaseDuration[]) => void;
}

const INPUT_CLS = 'glass-input w-full px-3 py-2 text-sm';

export const ApillPhaseTimingEditor: React.FC<ApillPhaseTimingEditorProps> = ({
  idPrefix,
  phaseCount,
  cycleTimeSec,
  timingMode,
  phases,
  onPhaseCountChange,
  onCycleTimeSecChange,
  onTimingModeChange,
  onPhasesChange,
}) => {
  const computedTotal = calculateCycleTotalFromPhases(phases);

  const handlePhaseCountInput = (raw: string) => {
    onPhaseCountChange(raw);
    const num = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(num) && num >= 1 && num <= 8) {
      const resized = createDefaultPhases(num, phases);
      onPhasesChange(resized);
      if (!cycleTimeSec.trim() || Number(cycleTimeSec) === computedTotal) {
        onCycleTimeSecChange(String(calculateCycleTotalFromPhases(resized)));
      }
    }
  };

  const handleAddPhase = () => {
    const nextCount = Math.min(8, phases.length + 1);
    const next = createDefaultPhases(nextCount, phases);
    onPhasesChange(next);
    onPhaseCountChange(String(next.length));
    onCycleTimeSecChange(String(calculateCycleTotalFromPhases(next)));
  };

  const handleRemovePhase = (index: number) => {
    const next = phases
      .filter((_, idx) => idx !== index)
      .map((p, idx) => ({ ...p, phase_no: idx + 1 }));
    onPhasesChange(next);
    onPhaseCountChange(next.length > 0 ? String(next.length) : '');
    onCycleTimeSecChange(next.length > 0 ? String(calculateCycleTotalFromPhases(next)) : '');
  };

  const handlePhaseFieldChange = (
    index: number,
    field: keyof ApillPhaseDuration,
    value: string
  ) => {
    const next = phases.map((p, idx) => {
      if (idx !== index) return p;
      if (field === 'phase_name') {
        return { ...p, phase_name: value };
      }
      const num = value.trim() === '' ? 0 : Math.max(0, Math.round(Number(value) || 0));
      return { ...p, [field]: num };
    });
    const prevSum = computedTotal;
    const nextSum = calculateCycleTotalFromPhases(next);
    onPhasesChange(next);
    if (!cycleTimeSec.trim() || Number(cycleTimeSec) === prevSum) {
      onCycleTimeSecChange(String(nextSum));
    }
  };

  return (
    <div className="glass-subtile p-3.5 rounded-xl border border-sky-300/40 dark:border-sky-400/20 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
          <p className="text-xs font-bold text-slate-900 dark:text-white">
            Siklus Fase & Durasi Isyarat APILL
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {phases.length > 0 && Number(cycleTimeSec) !== computedTotal && (
            <button
              type="button"
              onClick={() => onCycleTimeSecChange(String(computedTotal))}
              className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3 text-cyan-500" aria-hidden="true" />
              Gunakan Total Fase ({computedTotal} dtk)
            </button>
          )}
          <button
            type="button"
            disabled={phases.length >= 8}
            onClick={handleAddPhase}
            className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
            Tambah Fase
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label
            htmlFor={`${idPrefix}-timing-mode`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Mode Program Siklus
          </label>
          <select
            id={`${idPrefix}-timing-mode`}
            value={timingMode}
            onChange={(e) => onTimingModeChange(e.target.value)}
            className={INPUT_CLS}
          >
            <option value="">-- Pilih Mode Program --</option>
            {APILL_TIMING_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-phases`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Jumlah Fase (1–8)
          </label>
          <input
            id={`${idPrefix}-phases`}
            type="number"
            min="1"
            max="8"
            value={phaseCount}
            onChange={(e) => handlePhaseCountInput(e.target.value)}
            placeholder="Contoh: 4"
            className={`${INPUT_CLS} font-mono`}
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-cycle`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Total Durasi Siklus (Detik)
          </label>
          <input
            id={`${idPrefix}-cycle`}
            type="number"
            min="1"
            value={cycleTimeSec}
            onChange={(e) => onCycleTimeSecChange(e.target.value)}
            placeholder="Contoh: 120"
            className={`${INPUT_CLS} font-mono`}
          />
        </div>
      </div>

      {phases.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="space-y-2">
            {phases.map((phase, idx) => {
              const phaseTotal = calculatePhaseTotalSec(phase);
              return (
                <div
                  key={`${phase.phase_no}-${idx}`}
                  className="grid grid-cols-12 gap-2 items-end p-2.5 rounded-xl bg-white/55 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/10"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <label
                      htmlFor={`${idPrefix}-phase-name-${idx}`}
                      className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Fase {idx + 1} · Nama / Pergerakan
                    </label>
                    <input
                      id={`${idPrefix}-phase-name-${idx}`}
                      type="text"
                      value={phase.phase_name}
                      onChange={(e) => handlePhaseFieldChange(idx, 'phase_name', e.target.value)}
                      placeholder={`Fase ${idx + 1}`}
                      className="glass-input w-full px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label
                      htmlFor={`${idPrefix}-phase-green-${idx}`}
                      className="block text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 mb-1"
                    >
                      Hijau (dtk)
                    </label>
                    <input
                      id={`${idPrefix}-phase-green-${idx}`}
                      type="number"
                      min="0"
                      value={phase.green_sec}
                      onChange={(e) => handlePhaseFieldChange(idx, 'green_sec', e.target.value)}
                      className="glass-input w-full px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label
                      htmlFor={`${idPrefix}-phase-yellow-${idx}`}
                      className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300 mb-1"
                    >
                      Kuning (dtk)
                    </label>
                    <input
                      id={`${idPrefix}-phase-yellow-${idx}`}
                      type="number"
                      min="0"
                      value={phase.yellow_sec}
                      onChange={(e) => handlePhaseFieldChange(idx, 'yellow_sec', e.target.value)}
                      className="glass-input w-full px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label
                      htmlFor={`${idPrefix}-phase-allred-${idx}`}
                      className="block text-[10px] font-semibold text-rose-700 dark:text-rose-300 mb-1"
                    >
                      All-Red (dtk)
                    </label>
                    <input
                      id={`${idPrefix}-phase-allred-${idx}`}
                      type="number"
                      min="0"
                      value={phase.all_red_sec}
                      onChange={(e) => handlePhaseFieldChange(idx, 'all_red_sec', e.target.value)}
                      className="glass-input w-full px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-2 flex items-center justify-between sm:justify-end gap-2 pt-1">
                    <span className="font-mono text-xs font-bold text-slate-800 dark:text-cyan-200 whitespace-nowrap">
                      {phaseTotal} dtk
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemovePhase(idx)}
                      aria-label={`Hapus Fase ${idx + 1}`}
                      title={`Hapus Fase ${idx + 1}`}
                      className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {computedTotal > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                <span>Proporsi Total Siklus dari Rincian Fase</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {phases.length} Fase · {computedTotal} detik
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10">
                {phases.map((p, idx) => (
                  <React.Fragment key={`bar-${idx}`}>
                    {p.green_sec > 0 && (
                      <div
                        style={{ width: `${(p.green_sec / computedTotal) * 100}%` }}
                        className="bg-emerald-500 border-r border-white/20"
                        title={`${p.phase_name}: Hijau ${p.green_sec} dtk`}
                      />
                    )}
                    {p.yellow_sec > 0 && (
                      <div
                        style={{ width: `${(p.yellow_sec / computedTotal) * 100}%` }}
                        className="bg-amber-400 border-r border-white/20"
                        title={`${p.phase_name}: Kuning ${p.yellow_sec} dtk`}
                      />
                    )}
                    {p.all_red_sec > 0 && (
                      <div
                        style={{ width: `${(p.all_red_sec / computedTotal) * 100}%` }}
                        className="bg-rose-500 border-r border-white/30"
                        title={`${p.phase_name}: All-Red ${p.all_red_sec} dtk`}
                      />
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
