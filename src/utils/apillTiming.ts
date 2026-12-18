export interface ApillPhaseDuration {
  phase_no: number;
  phase_name: string;
  green_sec: number;
  yellow_sec: number;
  all_red_sec: number;
}

export const APILL_TIMING_MODES = [
  'Fixed Time',
  'Adaptif (ATCS)',
  'Multi-Program',
  'Semi Actuated',
] as const;

export type ApillTimingMode = (typeof APILL_TIMING_MODES)[number];

function toNonNegativeInt(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num));
}

export function calculatePhaseTotalSec(phase: Pick<ApillPhaseDuration, 'green_sec' | 'yellow_sec' | 'all_red_sec'>): number {
  return (
    toNonNegativeInt(phase.green_sec, 0) +
    toNonNegativeInt(phase.yellow_sec, 0) +
    toNonNegativeInt(phase.all_red_sec, 0)
  );
}

export function calculateCycleTotalFromPhases(phases: ApillPhaseDuration[]): number {
  return phases.reduce((sum, phase) => sum + calculatePhaseTotalSec(phase), 0);
}

export function createDefaultPhases(
  count: number,
  existing: ApillPhaseDuration[] = []
): ApillPhaseDuration[] {
  const safeCount = Math.min(8, Math.max(1, Math.round(Number(count) || 1)));
  const out: ApillPhaseDuration[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const prev = existing[i];
    out.push({
      phase_no: i + 1,
      phase_name: prev?.phase_name?.trim() || `Fase ${i + 1}`,
      green_sec: prev ? toNonNegativeInt(prev.green_sec, 25) : 25,
      yellow_sec: prev ? toNonNegativeInt(prev.yellow_sec, 3) : 3,
      all_red_sec: prev ? toNonNegativeInt(prev.all_red_sec, 2) : 2,
    });
  }
  return out;
}

export function parsePhaseDurations(raw: unknown): ApillPhaseDuration[] {
  if (!raw) return [];

  let candidateList: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        candidateList = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        candidateList = trimmed;
      }
    }
  }

  if (Array.isArray(candidateList)) {
    const normalized: ApillPhaseDuration[] = [];
    candidateList.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const obj = item as Record<string, unknown>;
      const green = toNonNegativeInt(obj.green_sec ?? obj.hijau ?? obj.green, 0);
      const yellow = toNonNegativeInt(obj.yellow_sec ?? obj.kuning ?? obj.yellow, 0);
      const allRed = toNonNegativeInt(obj.all_red_sec ?? obj.all_red ?? obj.merah_penuh, 0);
      const phaseNo = toNonNegativeInt(obj.phase_no ?? obj.fase, idx + 1) || idx + 1;
      const phaseName = String(obj.phase_name ?? obj.nama ?? `Fase ${phaseNo}`).trim() || `Fase ${phaseNo}`;
      normalized.push({
        phase_no: idx + 1,
        phase_name: phaseName,
        green_sec: green,
        yellow_sec: yellow,
        all_red_sec: allRed,
      });
    });
    return normalized;
  }

  if (typeof candidateList === 'string') {
    // Parse text segments like "Fase 1 (Utara): 30/3/2; Fase 2: H25/K3/AR2"
    const segments = candidateList
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedFromText: ApillPhaseDuration[] = [];
    segments.forEach((seg, idx) => {
      const labeledSlash = seg.match(
        /^(.*?)(?::\s*|\s+)H?(\d+)\s*[\/\-|,]\s*K?(\d+)\s*[\/\-|,]\s*(?:AR)?(\d+)/i
      );
      if (labeledSlash) {
        const rawLabel = labeledSlash[1].trim();
        parsedFromText.push({
          phase_no: idx + 1,
          phase_name: rawLabel || `Fase ${idx + 1}`,
          green_sec: toNonNegativeInt(labeledSlash[2], 0),
          yellow_sec: toNonNegativeInt(labeledSlash[3], 0),
          all_red_sec: toNonNegativeInt(labeledSlash[4], 0),
        });
      }
    });
    return parsedFromText;
  }

  return [];
}

export function serializePhaseDurations(phases: ApillPhaseDuration[]): string | null {
  if (!Array.isArray(phases) || phases.length === 0) return null;
  const cleaned = phases.map((p, idx) => ({
    phase_no: idx + 1,
    phase_name: String(p.phase_name || `Fase ${idx + 1}`).trim() || `Fase ${idx + 1}`,
    green_sec: toNonNegativeInt(p.green_sec, 0),
    yellow_sec: toNonNegativeInt(p.yellow_sec, 0),
    all_red_sec: toNonNegativeInt(p.all_red_sec, 0),
  }));
  return JSON.stringify(cleaned);
}

export function formatPhaseDurationsText(phases: ApillPhaseDuration[]): string {
  if (!Array.isArray(phases) || phases.length === 0) return '';
  return phases
    .map((p) => {
      const g = toNonNegativeInt(p.green_sec, 0);
      const y = toNonNegativeInt(p.yellow_sec, 0);
      const ar = toNonNegativeInt(p.all_red_sec, 0);
      const total = g + y + ar;
      return `${p.phase_name}: H${g}/K${y}/AR${ar} (${total} dtk)`;
    })
    .join('; ');
}

export function normalizeApillTimingMode(raw: unknown): ApillTimingMode | null {
  const key = String(raw ?? '').trim().toLowerCase();
  if (!key) return null;
  if (key.includes('adaptif') || key.includes('atcs')) return 'Adaptif (ATCS)';
  if (key.includes('multi')) return 'Multi-Program';
  if (key.includes('semi') || key.includes('actuated')) return 'Semi Actuated';
  if (key.includes('fixed') || key.includes('tetap')) return 'Fixed Time';
  const exact = APILL_TIMING_MODES.find((m) => m.toLowerCase() === key);
  return exact || null;
}

export function formatApillCycleSummary(
  trafficLight: Record<string, unknown> | null | undefined
): string {
  if (!trafficLight) return '-';
  const phases = parsePhaseDurations(trafficLight.phase_durations_json);
  const phaseCountRaw = Number(trafficLight.phase_count);
  const phaseCount =
    Number.isFinite(phaseCountRaw) && phaseCountRaw > 0
      ? Math.round(phaseCountRaw)
      : phases.length > 0
      ? phases.length
      : 0;

  const cycleRaw = Number(trafficLight.cycle_time_sec);
  const cycleSec =
    Number.isFinite(cycleRaw) && cycleRaw > 0
      ? Math.round(cycleRaw)
      : phases.length > 0
      ? calculateCycleTotalFromPhases(phases)
      : 0;

  const timingMode = trafficLight.timing_mode ? String(trafficLight.timing_mode).trim() : '';

  const parts: string[] = [];
  if (phaseCount > 0) parts.push(`${phaseCount} Fase`);
  if (cycleSec > 0) parts.push(`${cycleSec} dtk`);
  if (parts.length === 0 && !timingMode) return '-';
  const core = parts.join(' · ');
  if (core && timingMode) return `${core} (${timingMode})`;
  return core || timingMode || '-';
}
