import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCycleTotalFromPhases,
  calculatePhaseTotalSec,
  createDefaultPhases,
  formatApillCycleSummary,
  formatPhaseDurationsText,
  normalizeApillTimingMode,
  parsePhaseDurations,
  serializePhaseDurations,
} from './apillTiming';

test('calculates single-phase and full-cycle durations accurately', () => {
  const phase = {
    phase_no: 1,
    phase_name: 'Fase 1 (Utara-Selatan)',
    green_sec: 35,
    yellow_sec: 3,
    all_red_sec: 2,
  };
  assert.equal(calculatePhaseTotalSec(phase), 40);

  const phases = [
    phase,
    { phase_no: 2, phase_name: 'Fase 2 (Timur-Barat)', green_sec: 25, yellow_sec: 3, all_red_sec: 2 },
  ];
  assert.equal(calculateCycleTotalFromPhases(phases), 70);
});

test('creates and resizes default phases preserving existing durations', () => {
  const initial = createDefaultPhases(2);
  assert.equal(initial.length, 2);
  initial[0].green_sec = 42;
  const expanded = createDefaultPhases(4, initial);
  assert.equal(expanded.length, 4);
  assert.equal(expanded[0].green_sec, 42);
  assert.equal(expanded[3].phase_name, 'Fase 4');
});

test('parses JSON and text-formatted phase durations cleanly', () => {
  const fromJson = parsePhaseDurations(
    JSON.stringify([
      { phase_no: 1, phase_name: 'Utara', green_sec: 30, yellow_sec: 3, all_red_sec: 2 },
      { phase_no: 2, phase_name: 'Selatan', green_sec: 25, yellow_sec: 3, all_red_sec: 2 },
    ])
  );
  assert.equal(fromJson.length, 2);
  assert.equal(calculateCycleTotalFromPhases(fromJson), 65);

  const fromText = parsePhaseDurations('Fase 1 (Arah Kota): H30/K3/AR2; Fase 2 (Arah Bandara): 40/3/2');
  assert.equal(fromText.length, 2);
  assert.equal(fromText[0].phase_name, 'Fase 1 (Arah Kota)');
  assert.equal(fromText[1].green_sec, 40);
  assert.equal(calculateCycleTotalFromPhases(fromText), 80);

  const serialized = serializePhaseDurations(fromJson);
  assert.ok(serialized);
  assert.equal(formatPhaseDurationsText(fromJson), 'Utara: H30/K3/AR2 (35 dtk); Selatan: H25/K3/AR2 (30 dtk)');
});

test('formats APILL cycle summary and normalizes timing modes', () => {
  assert.equal(normalizeApillTimingMode('atcs adaptif'), 'Adaptif (ATCS)');
  assert.equal(normalizeApillTimingMode('fixed time'), 'Fixed Time');

  assert.equal(
    formatApillCycleSummary({
      phase_count: 4,
      cycle_time_sec: 120,
      timing_mode: 'Fixed Time',
    }),
    '4 Fase · 120 dtk (Fixed Time)'
  );
  assert.equal(formatApillCycleSummary({}), '-');
});
