import type {
  ConditionStatus,
  DamageRecord,
  District,
  FacilityCategory,
  FacilityRecord,
  MaintenanceRecord,
  OperationalStatus,
  RoadSegment,
  ScheduleRecord,
  StandardConditionStatus,
} from '../types';
import { normalizeConditionStatus, normalizeOperationalStatus } from './inventoryValidation';

export interface ConditionSummary {
  baik: number;
  rusakRingan: number;
  rusakSedang: number;
  rusakBerat: number;
  hilang: number;
  belumDisurvei: number;
  total: number;
  percentages: Record<StandardConditionStatus, number>;
}

export interface OperationalSummary {
  berfungsiNormal: number;
  berfungsiSebagian: number;
  tidakBerfungsi: number;
  dalamPerbaikan: number;
  belumDioperasikan: number;
  total: number;
  percentages: Record<OperationalStatus, number>;
}

export interface DistributionRow {
  id: number | string;
  label: string;
  sublabel?: string;
  assetCount: number;
  unitCount: number;
  baikCount: number;
  damagedCount: number;
}

export interface PriorityRecommendation {
  facilityId: number;
  inventoryCode: string;
  facilityName: string;
  districtName: string;
  categoryName: string;
  conditionStatus: ConditionStatus;
  operationalStatus: OperationalStatus;
  openDamagesCount: number;
  highestPriority: string | null;
  score: number;
  rationale: string;
}

export interface CategoryChartPoint {
  code: string;
  name: string;
  jumlah: number;
  unit: number;
  baik: number;
  rusak: number;
}

export interface StatusChartPoint {
  name: string;
  jumlah: number;
  fill: string;
}

export interface RoadDistrictChartPoint {
  district: string;
  totalKm: number;
  segmentCount: number;
  verifiedCount: number;
}

export interface DistrictConditionChartPoint {
  district: string;
  baik: number;
  rusak: number;
}

export function computeConditionSummary(facilities: FacilityRecord[]): ConditionSummary {
  const counts = {
    baik: 0,
    rusakRingan: 0,
    rusakSedang: 0,
    rusakBerat: 0,
    hilang: 0,
    belumDisurvei: 0,
  };

  for (const f of facilities) {
    const cond = normalizeConditionStatus(f.condition_status, 'Belum Disurvei');
    switch (cond) {
      case 'Baik':
        counts.baik += 1;
        break;
      case 'Rusak Ringan':
        counts.rusakRingan += 1;
        break;
      case 'Rusak Sedang':
        counts.rusakSedang += 1;
        break;
      case 'Rusak Berat':
        counts.rusakBerat += 1;
        break;
      case 'Hilang':
        counts.hilang += 1;
        break;
      case 'Belum Disurvei':
        counts.belumDisurvei += 1;
        break;
    }
  }

  const total = facilities.length;
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);

  return {
    ...counts,
    total,
    percentages: {
      Baik: pct(counts.baik),
      'Rusak Ringan': pct(counts.rusakRingan),
      'Rusak Sedang': pct(counts.rusakSedang),
      'Rusak Berat': pct(counts.rusakBerat),
      Hilang: pct(counts.hilang),
      'Belum Disurvei': pct(counts.belumDisurvei),
    },
  };
}

export function computeOperationalSummary(facilities: FacilityRecord[]): OperationalSummary {
  const counts = {
    berfungsiNormal: 0,
    berfungsiSebagian: 0,
    tidakBerfungsi: 0,
    dalamPerbaikan: 0,
    belumDioperasikan: 0,
  };

  for (const f of facilities) {
    const op = normalizeOperationalStatus(f.operational_status, f.condition_status);
    switch (op) {
      case 'Berfungsi Normal':
        counts.berfungsiNormal += 1;
        break;
      case 'Berfungsi Sebagian':
        counts.berfungsiSebagian += 1;
        break;
      case 'Tidak Berfungsi':
        counts.tidakBerfungsi += 1;
        break;
      case 'Dalam Perbaikan':
        counts.dalamPerbaikan += 1;
        break;
      case 'Belum Dioperasikan':
        counts.belumDioperasikan += 1;
        break;
    }
  }

  const total = facilities.length;
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);

  return {
    ...counts,
    total,
    percentages: {
      'Berfungsi Normal': pct(counts.berfungsiNormal),
      'Berfungsi Sebagian': pct(counts.berfungsiSebagian),
      'Tidak Berfungsi': pct(counts.tidakBerfungsi),
      'Dalam Perbaikan': pct(counts.dalamPerbaikan),
      'Belum Dioperasikan': pct(counts.belumDioperasikan),
    },
  };
}

export function buildDistrictDistribution(
  facilities: FacilityRecord[],
  districts: District[]
): DistributionRow[] {
  const map = new Map<number, DistributionRow>();
  for (const d of districts) {
    map.set(d.id, {
      id: d.id,
      label: d.name,
      sublabel: d.type,
      assetCount: 0,
      unitCount: 0,
      baikCount: 0,
      damagedCount: 0,
    });
  }

  for (const f of facilities) {
    const existing = map.get(f.district_id) ?? {
      id: f.district_id,
      label: f.district_name || `Kabupaten #${f.district_id}`,
      assetCount: 0,
      unitCount: 0,
      baikCount: 0,
      damagedCount: 0,
    };
    existing.assetCount += 1;
    existing.unitCount += Number(f.unit_count || 1);
    const cond = normalizeConditionStatus(f.condition_status, 'Belum Disurvei');
    if (cond === 'Baik') existing.baikCount += 1;
    else if (cond !== 'Belum Disurvei') existing.damagedCount += 1;
    map.set(f.district_id, existing);
  }

  return Array.from(map.values())
    .filter((r) => r.assetCount > 0)
    .sort((a, b) => b.assetCount - a.assetCount);
}

export function buildRoadDistribution(
  facilities: FacilityRecord[],
  roadSegments: RoadSegment[]
): DistributionRow[] {
  const roadById = new Map(roadSegments.map((r) => [r.id, r]));
  const map = new Map<string, DistributionRow>();

  for (const f of facilities) {
    const key = f.road_segment_id ? `road:${f.road_segment_id}` : 'unverified';
    const road = f.road_segment_id ? roadById.get(f.road_segment_id) : undefined;
    const label = road
      ? road.segment_name
      : f.segment_name || 'Ruas Belum Terverifikasi';
    const sublabel = road
      ? `No. Ruas ${road.segment_number}`
      : f.segment_number
      ? `No. ${f.segment_number}`
      : 'Belum Terhubung Master Ruas';

    const row = map.get(key) ?? {
      id: key,
      label,
      sublabel,
      assetCount: 0,
      unitCount: 0,
      baikCount: 0,
      damagedCount: 0,
    };
    row.assetCount += 1;
    row.unitCount += Number(f.unit_count || 1);
    const cond = normalizeConditionStatus(f.condition_status, 'Belum Disurvei');
    if (cond === 'Baik') row.baikCount += 1;
    else if (cond !== 'Belum Disurvei') row.damagedCount += 1;
    map.set(key, row);
  }

  return Array.from(map.values()).sort((a, b) => b.assetCount - a.assetCount);
}

export function buildPriorityRecommendations(
  facilities: FacilityRecord[],
  damages: DamageRecord[]
): PriorityRecommendation[] {
  if (facilities.length === 0) return [];

  const openDamagesByFacility = new Map<number, DamageRecord[]>();
  for (const d of damages) {
    if (d.follow_up_status !== 'Selesai' && d.follow_up_status !== 'Tidak dapat dilaksanakan') {
      const list = openDamagesByFacility.get(d.facility_id) ?? [];
      list.push(d);
      openDamagesByFacility.set(d.facility_id, list);
    }
  }

  const priorityWeight: Record<string, number> = {
    Darurat: 50,
    Tinggi: 35,
    Sedang: 20,
    Rendah: 10,
  };

  const conditionWeight: Record<StandardConditionStatus, number> = {
    Hilang: 50,
    'Rusak Berat': 40,
    'Rusak Sedang': 22,
    'Rusak Ringan': 10,
    Baik: 0,
    'Belum Disurvei': 0,
  };

  const recommendations: PriorityRecommendation[] = [];

  for (const f of facilities) {
    const openDmg = openDamagesByFacility.get(f.id) ?? [];
    const normCond = normalizeConditionStatus(f.condition_status, 'Belum Disurvei');
    const normOp = normalizeOperationalStatus(f.operational_status, normCond);
    const condScore =
      (conditionWeight[normCond] ?? 0) + (normOp === 'Tidak Berfungsi' ? 10 : normOp === 'Berfungsi Sebagian' ? 5 : 0);

    let highestPriority: string | null = null;
    let dmgScore = 0;
    for (const d of openDmg) {
      const w = priorityWeight[d.priority] ?? 0;
      if (w > dmgScore) {
        dmgScore = w;
        highestPriority = d.priority;
      }
    }

    const totalScore = condScore + dmgScore + Math.min(openDmg.length * 5, 15);
    if (totalScore <= 5 && openDmg.length === 0) continue;

    const reasons: string[] = [];
    if (normCond !== 'Baik' && normCond !== 'Belum Disurvei') {
      reasons.push(`Kondisi fisik: ${normCond}`);
    }
    if (normOp !== 'Berfungsi Normal' && normOp !== 'Belum Dioperasikan') {
      reasons.push(`Operasional: ${normOp}`);
    }
    if (openDmg.length > 0) {
      reasons.push(`${openDmg.length} laporan kerusakan belum selesai (prioritas tertinggi: ${highestPriority})`);
    }
    if (f.bptd_authority_status !== 'Kewenangan Penuh BPTD') {
      reasons.push(`Catatan kewenangan: ${f.bptd_authority_status}`);
    }

    recommendations.push({
      facilityId: f.id,
      inventoryCode: f.inventory_code,
      facilityName: f.name,
      districtName: f.district_name,
      categoryName: f.category_name,
      conditionStatus: normCond,
      operationalStatus: normOp,
      openDamagesCount: openDmg.length,
      highestPriority,
      score: totalScore,
      rationale: reasons.join('; '),
    });
  }

  return recommendations.sort((a, b) => b.score - a.score);
}

export function findApproachingSchedules(
  schedules: ScheduleRecord[],
  referenceDateIso: string,
  windowDays = 7
): ScheduleRecord[] {
  const refTime = Date.parse(referenceDateIso);
  if (Number.isNaN(refTime)) return [];
  const maxTime = refTime + windowDays * 24 * 60 * 60 * 1000;

  return schedules.filter((s) => {
    if (s.status === 'Selesai' || s.status === 'Dibatalkan') return false;
    const targetIso = s.due_date || s.planned_date;
    const t = Date.parse(targetIso);
    if (Number.isNaN(t)) return false;
    return t <= maxTime;
  });
}

export function summarizeMaintenanceStatus(activities: MaintenanceRecord[]) {
  let menunggu = 0;
  let dijadwalkan = 0;
  let dalamProses = 0;
  let selesai = 0;
  let ditunda = 0;
  let tidakDapatDilaksanakan = 0;

  for (const m of activities) {
    if (m.status === 'Menunggu') menunggu += 1;
    else if (m.status === 'Dijadwalkan') dijadwalkan += 1;
    else if (m.status === 'Dalam proses') dalamProses += 1;
    else if (m.status === 'Selesai') selesai += 1;
    else if (m.status === 'Ditunda') ditunda += 1;
    else if (m.status === 'Tidak dapat dilaksanakan') tidakDapatDilaksanakan += 1;
  }

  return {
    total: activities.length,
    menunggu,
    dijadwalkan,
    dalamProses,
    selesai,
    ditunda,
    tidakDapatDilaksanakan,
  };
}

const SHORT_CATEGORY_LABELS: Record<string, string> = {
  RAMBU: 'Rambu',
  MARKA: 'Marka',
  APILL: 'APILL',
  PJU_PLN: 'PJU PLN',
  PJU_SOLAR: 'PJU Surya',
  WARNING_LIGHT_PLN: 'WL PLN',
  WARNING_LIGHT_SOLAR: 'WL Surya',
  GUARDRAIL: 'Pengaman',
  ZOSS: 'ZoSS',
  ATCS: 'ATCS',
  CCTV: 'CCTV',
  LRK: 'LRK',
  LAINNYA: 'Lainnya',
};

export function buildCategoryChartData(
  facilities: FacilityRecord[],
  categories: FacilityCategory[],
  includeEmpty = false
): CategoryChartPoint[] {
  const points: CategoryChartPoint[] = categories.map((c) => {
    const items = facilities.filter((f) => f.category_code === c.code);
    let unit = 0;
    let baik = 0;
    let rusak = 0;
    for (const item of items) {
      unit += Number(item.unit_count || 1);
      const itemCond = normalizeConditionStatus(item.condition_status, 'Belum Disurvei');
      if (itemCond === 'Baik') {
        baik += 1;
      } else if (itemCond !== 'Belum Disurvei') {
        rusak += 1;
      }
    }
    return {
      code: c.code,
      name: SHORT_CATEGORY_LABELS[c.code] || c.code.replace(/_/g, ' '),
      jumlah: items.length,
      unit,
      baik,
      rusak,
    };
  });

  const filtered = includeEmpty ? points : points.filter((p) => p.jumlah > 0);
  return filtered.sort((a, b) => b.jumlah - a.jumlah);
}

export function buildOperationalChartData(summary: OperationalSummary): StatusChartPoint[] {
  return [
    { name: 'Normal', jumlah: summary.berfungsiNormal, fill: '#16a34a' },
    { name: 'Sebagian', jumlah: summary.berfungsiSebagian, fill: '#d97706' },
    { name: 'Tdk Berfungsi', jumlah: summary.tidakBerfungsi, fill: '#dc2626' },
    { name: 'Perbaikan', jumlah: summary.dalamPerbaikan, fill: '#2563eb' },
    { name: 'Blm Operasi', jumlah: summary.belumDioperasikan, fill: '#64748b' },
  ];
}

export function buildMaintenanceChartData(
  summary: ReturnType<typeof summarizeMaintenanceStatus>
): StatusChartPoint[] {
  return [
    { name: 'Menunggu', jumlah: summary.menunggu, fill: '#f59e0b' },
    { name: 'Dijadwalkan', jumlah: summary.dijadwalkan, fill: '#0ea5e9' },
    { name: 'Proses', jumlah: summary.dalamProses, fill: '#2563eb' },
    { name: 'Selesai', jumlah: summary.selesai, fill: '#16a34a' },
    { name: 'Ditunda', jumlah: summary.ditunda, fill: '#ea580c' },
    { name: 'Tdk Terlaksana', jumlah: summary.tidakDapatDilaksanakan, fill: '#64748b' },
  ];
}

export function buildRoadDistrictChartData(
  roadSegments: RoadSegment[],
  districts: District[],
  limit = 12
): RoadDistrictChartPoint[] {
  const districtById = new Map(districts.map((d) => [d.id, d.name]));
  const map = new Map<string, RoadDistrictChartPoint>();

  for (const rs of roadSegments) {
    const rawName =
      (rs.district_id ? districtById.get(rs.district_id) : undefined) ||
      rs.district_name ||
      rs.district_name_raw ||
      'Lintas Wilayah / Lainnya';
    const shortName = rawName.replace(/^Kabupaten\s+/i, 'Kab. ').replace(/^Kota\s+/i, 'Kota ');
    const current = map.get(shortName) ?? {
      district: shortName,
      totalKm: 0,
      segmentCount: 0,
      verifiedCount: 0,
    };
    current.segmentCount += 1;
    current.totalKm = Math.round((current.totalKm + Number(rs.length_km || 0)) * 100) / 100;
    if (rs.verification_status === 'Terverifikasi') {
      current.verifiedCount += 1;
    }
    map.set(shortName, current);
  }

  return Array.from(map.values())
    .sort((a, b) => b.totalKm - a.totalKm || b.segmentCount - a.segmentCount)
    .slice(0, limit);
}

export function buildDistrictConditionChartData(
  districtDistribution: DistributionRow[],
  limit = 10
): DistrictConditionChartPoint[] {
  return districtDistribution.slice(0, limit).map((row) => ({
    district: row.label.replace(/^Kabupaten\s+/i, 'Kab. ').replace(/^Kota\s+/i, 'Kota '),
    baik: row.baikCount,
    rusak: row.damagedCount,
  }));
}
