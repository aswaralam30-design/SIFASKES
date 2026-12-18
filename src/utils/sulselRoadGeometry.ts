import { DISTRICT_COORDINATE_CENTERS } from './coordinates';

export interface RoadGeometrySeedInput {
  segment_number: string;
  segment_name: string;
  length_km: number | null;
  district_code?: string | null;
}

export interface GeoJsonLineString {
  type: 'LineString';
  coordinates: Array<[number, number]>; // [lon, lat]
}

// Koordinat node jaringan jalan nasional utama Sulawesi Selatan [lat, lon]
const WAYPOINTS: Record<string, [number, number]> = {
  // Pantai Barat & Utara (Makassar -> Maros -> Pangkep -> Barru -> Parepare -> Pinrang -> Sulbar)
  SULBAR_BORDER: [-3.4835, 119.4540],
  PINRANG_NORTH: [-3.6550, 119.5850],
  PINRANG_CITY: [-3.7964, 119.6531],
  PAREPARE_NORTH: [-3.9680, 119.6310],
  PAREPARE_CITY: [-4.0135, 119.6255],
  PAREPARE_SOUTH: [-4.0810, 119.6190],
  BARRU_NORTH: [-4.2520, 119.6230],
  BARRU_CITY: [-4.4075, 119.6194],
  PAKKAE: [-4.4550, 119.6140],
  PANGKEP_BORDER: [-4.5850, 119.5890],
  PANGKEP_CITY: [-4.8397, 119.5536],
  MAROS_NORTH: [-4.9340, 119.5660],
  MAROS_CITY: [-5.0044, 119.5731],
  MAKASSAR_BORDER: [-5.0750, 119.5210],
  MAKASSAR_DAYA: [-5.1110, 119.5060],
  MAKASSAR_CITY: [-5.1476, 119.4327],
  SUNGGUMINASA: [-5.2072, 119.4572],

  // Lintas Selatan (Gowa -> Takalar -> Jeneponto -> Bantaeng -> Bulukumba -> Sinjai)
  TAKALAR_BORDER: [-5.3250, 119.4490],
  TAKALAR_CITY: [-5.4178, 119.4422],
  TAKALAR_SOUTH: [-5.5300, 119.5200],
  JENEPONTO_CITY: [-5.6761, 119.7492],
  JENEPONTO_EAST: [-5.6220, 119.8650],
  BANTAENG_CITY: [-5.5458, 119.9467],
  BANTAENG_EAST: [-5.5490, 120.0680],
  BULUKUMBA_CITY: [-5.5544, 120.1942],
  TANABERU: [-5.5880, 120.3420],
  BIRA: [-5.6120, 120.4530],
  TANETE: [-5.3760, 120.2280],
  SINJAI_BORDER: [-5.2910, 120.2440],
  TONDONG: [-5.2020, 120.2510],
  SINJAI_CITY: [-5.1244, 120.2547],

  // Lintas Timur (Sinjai -> Bone -> Wajo -> Luwu -> Palopo -> Masamba -> Malili)
  BAJO_BONE: [-5.0850, 120.2580],
  ARASOE: [-4.8120, 120.2920],
  WATAMPONE_CITY: [-4.5394, 120.3289],
  BAJOE_PORT: [-4.5450, 120.3820],
  POMPANUA: [-4.2650, 120.1980],
  ULUGALUNG: [-4.1980, 120.1120],
  SENGKANG_CITY: [-4.1292, 120.0322],
  IMPA_IMPA: [-4.0580, 120.0950],
  ANABANUA: [-3.9880, 119.9850],
  KALOLA: [-3.9420, 119.8850],
  SIDRAP_CITY: [-3.9306, 119.7964],
  BANGKAE: [-3.9520, 119.7180],
  RAPPANG: [-3.8480, 119.8120],
  TARUMPAKKAE: [-3.8350, 120.2210],
  LUWU_WAJO_BORDER: [-3.6120, 120.3120],
  BELOPA_CITY: [-3.3947, 120.3653],
  PALOPO_CITY: [-2.9922, 120.1969],
  LUWU_UTARA_BORDER: [-2.7750, 120.2550],
  MASAMBA_CITY: [-2.5514, 120.3228],
  LUWU_TIMUR_BORDER: [-2.5480, 120.6120],
  WOTU: [-2.5660, 120.8080],
  TARENGGE: [-2.5960, 120.8420],
  MALILI_CITY: [-2.6333, 121.0897],
  SULTRA_BORDER: [-2.7280, 121.3520],
  KAYULANGI: [-2.3750, 120.8180],
  SULTENG_BORDER: [-2.1420, 120.8020],

  // Lintas Tengah & Pegunungan (Palopo -> Toraja -> Enrekang -> Sidrap -> Parepare)
  PALOPO_KM348: [-2.9760, 120.0720],
  RANTEPAO_CITY: [-2.9711, 119.9014],
  TATOR_TORUT_BORDER: [-3.0380, 119.8780],
  MAKALE_CITY: [-3.1039, 119.8528],
  SESENG: [-3.0840, 119.6850],
  TATOR_SULBAR_BORDER: [-3.0680, 119.5120],
  ENREKANG_BORDER: [-3.3320, 119.8140],
  ENREKANG_CITY: [-3.5653, 119.7764],
  SIDRAP_BORDER: [-3.7620, 119.7890],

  // Lintas Maros -> Watampone via Camba / Ujung Lamuru
  MAROS_EAST: [-4.9450, 119.7980],
  BONE_WEST_BORDER: [-4.8120, 119.9920],
  UJUNG_LAMURU: [-4.6850, 120.0680],

  // Pulau Selayar
  PATORI: [-5.8150, 120.4780],
  BENTENG_CITY: [-6.1194, 120.4606],
  TONGKE_TONGKE: [-6.3520, 120.4820],
  APATANA: [-6.4480, 120.4640],
  PATUMBUKANG: [-6.3780, 120.5180],
};

function interpolatePolyline(
  start: [number, number],
  end: [number, number],
  seedIndex: number
): Array<[number, number]> {
  const [lat1, lon1] = start;
  const [lat2, lon2] = end;
  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;
  const dist = Math.hypot(dLat, dLon);

  // Midpoint slight gentle highway curvature perpendicular to segment direction
  const bend = ((seedIndex % 5) - 2) * 0.04;
  const midLat = (lat1 + lat2) / 2 + (dist > 0.02 ? -dLon * bend : 0);
  const midLon = (lon1 + lon2) / 2 + (dist > 0.02 ? dLat * bend : 0);

  return [
    [Number(lon1.toFixed(6)), Number(lat1.toFixed(6))],
    [Number(midLon.toFixed(6)), Number(midLat.toFixed(6))],
    [Number(lon2.toFixed(6)), Number(lat2.toFixed(6))],
  ];
}

function buildUrbanSegmentPoints(
  center: [number, number],
  segmentNumber: string,
  lengthKm: number | null,
  idxSeed: number
): Array<[number, number]> {
  const [cLat, cLon] = center;
  const km = Math.max(0.2, Math.min(lengthKm ?? 1.5, 14));
  // 1 degree ~ 111 km; compute compact visible urban polyline around the city center
  const halfDeg = (km / 111) * 0.45;
  const angle = ((idxSeed * 47) % 180) * (Math.PI / 180);
  const ringOffset = ((idxSeed % 7) - 3) * 0.0022;
  const perpOffset = (((Math.floor(idxSeed / 3) % 5) - 2) * 0.0018);

  const baseLat = cLat + ringOffset;
  const baseLon = cLon + perpOffset;
  const dx = Math.cos(angle) * halfDeg;
  const dy = Math.sin(angle) * halfDeg;

  // Special realistic placement for Makassar arterial corridors
  const upperNum = segmentNumber.toUpperCase();
  if (upperNum === '010 12 K') {
    // Jl. Perintis Kemerdekaan Makassar
    return [
      [119.4520, -5.1340],
      [119.4860, -5.1180],
      [119.5180, -5.0840],
    ];
  }
  if (upperNum === '010 13 K') {
    // Jl. Urip Sumoharjo Makassar
    return [
      [119.4180, -5.1370],
      [119.4360, -5.1365],
      [119.4520, -5.1340],
    ];
  }
  if (upperNum === '011 14 K') {
    // Jl. A.P. Pettarani Makassar
    return [
      [119.4360, -5.1365],
      [119.4368, -5.1580],
      [119.4375, -5.1765],
    ];
  }
  if (upperNum === '011 13 K') {
    // Jl. Sultan Alauddin Makassar
    return [
      [119.4190, -5.1690],
      [119.4375, -5.1765],
      [119.4480, -5.1920],
    ];
  }

  return [
    [Number((baseLon - dx).toFixed(6)), Number((baseLat - dy).toFixed(6))],
    [Number(baseLon.toFixed(6)), Number(baseLat.toFixed(6))],
    [Number((baseLon + dx).toFixed(6)), Number((baseLat + dy).toFixed(6))],
  ];
}

const INTERURBAN_ROUTE_MAP: Record<string, [[number, number], [number, number]]> = {
  '001': [WAYPOINTS.SULBAR_BORDER, WAYPOINTS.PINRANG_NORTH],
  '002': [WAYPOINTS.PINRANG_CITY, WAYPOINTS.PAREPARE_NORTH],
  '003': [WAYPOINTS.PAREPARE_NORTH, WAYPOINTS.PAREPARE_SOUTH],
  '004': [WAYPOINTS.PAREPARE_SOUTH, WAYPOINTS.BARRU_NORTH],
  '005': [WAYPOINTS.BARRU_CITY, WAYPOINTS.PAKKAE],
  '006': [WAYPOINTS.PAKKAE, WAYPOINTS.PANGKEP_BORDER],
  '007': [WAYPOINTS.PANGKEP_BORDER, WAYPOINTS.PANGKEP_CITY],
  '008': [WAYPOINTS.PANGKEP_CITY, WAYPOINTS.MAROS_NORTH],
  '009': [WAYPOINTS.MAROS_NORTH, WAYPOINTS.MAROS_CITY],
  '010': [WAYPOINTS.MAROS_CITY, WAYPOINTS.MAKASSAR_BORDER],
  '012': [WAYPOINTS.SUNGGUMINASA, WAYPOINTS.TAKALAR_BORDER],
  '014': [WAYPOINTS.TAKALAR_BORDER, WAYPOINTS.TAKALAR_CITY],
  '015 1': [WAYPOINTS.TAKALAR_CITY, WAYPOINTS.TAKALAR_SOUTH],
  '015 2': [WAYPOINTS.TAKALAR_SOUTH, WAYPOINTS.JENEPONTO_CITY],
  '016 1': [WAYPOINTS.JENEPONTO_CITY, WAYPOINTS.JENEPONTO_EAST],
  '016 2': [WAYPOINTS.JENEPONTO_EAST, WAYPOINTS.BANTAENG_CITY],
  '017 1': [WAYPOINTS.BANTAENG_CITY, WAYPOINTS.BANTAENG_EAST],
  '017 2': [WAYPOINTS.BANTAENG_EAST, WAYPOINTS.BULUKUMBA_CITY],
  '018 1': [WAYPOINTS.BULUKUMBA_CITY, WAYPOINTS.TANETE],
  '018 2': [WAYPOINTS.TANETE, WAYPOINTS.SINJAI_BORDER],
  '019': [WAYPOINTS.SINJAI_BORDER, WAYPOINTS.TONDONG],
  '020': [WAYPOINTS.TONDONG, WAYPOINTS.SINJAI_CITY],
  '021': [WAYPOINTS.SINJAI_CITY, WAYPOINTS.BAJO_BONE],
  '022': [WAYPOINTS.BAJO_BONE, WAYPOINTS.ARASOE],
  '023': [WAYPOINTS.ARASOE, WAYPOINTS.WATAMPONE_CITY],
  '024': [WAYPOINTS.WATAMPONE_CITY, WAYPOINTS.BAJOE_PORT],
  '025': [WAYPOINTS.WATAMPONE_CITY, WAYPOINTS.POMPANUA],
  '026 1': [WAYPOINTS.POMPANUA, WAYPOINTS.ULUGALUNG],
  '026 2': [WAYPOINTS.ULUGALUNG, WAYPOINTS.SENGKANG_CITY],
  '027': [WAYPOINTS.ULUGALUNG, WAYPOINTS.SENGKANG_CITY],
  '028': [WAYPOINTS.SENGKANG_CITY, WAYPOINTS.IMPA_IMPA],
  '029': [WAYPOINTS.IMPA_IMPA, WAYPOINTS.TARUMPAKKAE],
  '030': [WAYPOINTS.TARUMPAKKAE, WAYPOINTS.LUWU_WAJO_BORDER],
  '031': [WAYPOINTS.LUWU_WAJO_BORDER, WAYPOINTS.BELOPA_CITY],
  '032': [WAYPOINTS.BELOPA_CITY, WAYPOINTS.PALOPO_CITY],
  '033': [WAYPOINTS.PALOPO_CITY, WAYPOINTS.LUWU_UTARA_BORDER],
  '034': [WAYPOINTS.LUWU_UTARA_BORDER, WAYPOINTS.MASAMBA_CITY],
  '035': [WAYPOINTS.MASAMBA_CITY, WAYPOINTS.LUWU_TIMUR_BORDER],
  '036': [WAYPOINTS.LUWU_TIMUR_BORDER, WAYPOINTS.WOTU],
  '037': [WAYPOINTS.WOTU, WAYPOINTS.TARENGGE],
  '038': [WAYPOINTS.TARENGGE, WAYPOINTS.MALILI_CITY],
  '039': [WAYPOINTS.MALILI_CITY, WAYPOINTS.SULTRA_BORDER],
  '040': [WAYPOINTS.KAYULANGI, WAYPOINTS.SULTENG_BORDER],
  '041': [WAYPOINTS.KAYULANGI, WAYPOINTS.TARENGGE],
  '042': [WAYPOINTS.PALOPO_CITY, WAYPOINTS.PALOPO_KM348],
  '043 1': [WAYPOINTS.PALOPO_KM348, WAYPOINTS.PALOPO_CITY],
  '043 2': [WAYPOINTS.PALOPO_KM348, WAYPOINTS.RANTEPAO_CITY],
  '043 6': [WAYPOINTS.RANTEPAO_CITY, WAYPOINTS.TATOR_TORUT_BORDER],
  '043 7': [WAYPOINTS.TATOR_TORUT_BORDER, WAYPOINTS.MAKALE_CITY],
  '044': [WAYPOINTS.SESENG, WAYPOINTS.TATOR_SULBAR_BORDER],
  '045': [WAYPOINTS.MAKALE_CITY, WAYPOINTS.SESENG],
  '046': [WAYPOINTS.MAKALE_CITY, WAYPOINTS.ENREKANG_BORDER],
  '047': [WAYPOINTS.ENREKANG_BORDER, WAYPOINTS.ENREKANG_CITY],
  '048': [WAYPOINTS.ENREKANG_CITY, WAYPOINTS.SIDRAP_BORDER],
  '049': [WAYPOINTS.SIDRAP_BORDER, WAYPOINTS.RAPPANG],
  '050': [WAYPOINTS.RAPPANG, WAYPOINTS.BANGKAE],
  '051': [WAYPOINTS.BANGKAE, WAYPOINTS.PAREPARE_CITY],
  '052': [WAYPOINTS.BANGKAE, WAYPOINTS.SIDRAP_CITY],
  '053': [WAYPOINTS.SIDRAP_CITY, WAYPOINTS.KALOLA],
  '054': [WAYPOINTS.KALOLA, WAYPOINTS.ANABANUA],
  '055': [WAYPOINTS.ANABANUA, WAYPOINTS.TARUMPAKKAE],
  '056': [WAYPOINTS.MAROS_CITY, WAYPOINTS.MAROS_EAST],
  '057': [WAYPOINTS.MAROS_EAST, WAYPOINTS.UJUNG_LAMURU],
  '058': [WAYPOINTS.UJUNG_LAMURU, WAYPOINTS.WATAMPONE_CITY],
  '059 1': [WAYPOINTS.BULUKUMBA_CITY, WAYPOINTS.TANABERU],
  '059 2': [WAYPOINTS.TANABERU, WAYPOINTS.BIRA],
  '060': [WAYPOINTS.PATORI, WAYPOINTS.BENTENG_CITY],
  '061 1': [WAYPOINTS.BENTENG_CITY, WAYPOINTS.TONGKE_TONGKE],
  '061 2': [WAYPOINTS.TONGKE_TONGKE, WAYPOINTS.APATANA],
  '062': [WAYPOINTS.TONGKE_TONGKE, WAYPOINTS.PATUMBUKANG],
};

function inferCityWaypointFromName(road: RoadGeometrySeedInput): [number, number] {
  if (road.district_code && DISTRICT_COORDINATE_CENTERS[road.district_code]) {
    const dc = DISTRICT_COORDINATE_CENTERS[road.district_code];
    return [dc.lat, dc.lon];
  }
  const upper = road.segment_name.toUpperCase();
  if (upper.includes('MAKASSAR')) return WAYPOINTS.MAKASSAR_CITY;
  if (upper.includes('SUNGGUMINASA') || upper.includes('GOWA')) return WAYPOINTS.SUNGGUMINASA;
  if (upper.includes('MAROS')) return WAYPOINTS.MAROS_CITY;
  if (upper.includes('PANGKAJENE') || upper.includes('PANGKEP')) return WAYPOINTS.PANGKEP_CITY;
  if (upper.includes('BARRU')) return WAYPOINTS.BARRU_CITY;
  if (upper.includes('PARE-PARE') || upper.includes('PARE PARE')) return WAYPOINTS.PAREPARE_CITY;
  if (upper.includes('PINRANG')) return WAYPOINTS.PINRANG_CITY;
  if (upper.includes('TAKALAR')) return WAYPOINTS.TAKALAR_CITY;
  if (upper.includes('JENEPONTO')) return WAYPOINTS.JENEPONTO_CITY;
  if (upper.includes('BANTAENG')) return WAYPOINTS.BANTAENG_CITY;
  if (upper.includes('BULUKUMBA')) return WAYPOINTS.BULUKUMBA_CITY;
  if (upper.includes('SINJAI')) return WAYPOINTS.SINJAI_CITY;
  if (upper.includes('WATAMPONE') || upper.includes('BONE')) return WAYPOINTS.WATAMPONE_CITY;
  if (upper.includes('SENGKANG') || upper.includes('WAJO')) return WAYPOINTS.SENGKANG_CITY;
  if (upper.includes('SIDENRENG') || upper.includes('SIDRAP')) return WAYPOINTS.SIDRAP_CITY;
  if (upper.includes('ENREKANG')) return WAYPOINTS.ENREKANG_CITY;
  if (upper.includes('BELOPA') || upper.includes('LUWU UTARA')) return WAYPOINTS.MASAMBA_CITY;
  if (upper.includes('LUWU TIMUR') || upper.includes('MALILI')) return WAYPOINTS.MALILI_CITY;
  if (upper.includes('LUWU')) return WAYPOINTS.BELOPA_CITY;
  if (upper.includes('PALOPO')) return WAYPOINTS.PALOPO_CITY;
  if (upper.includes('RANTEPAO')) return WAYPOINTS.RANTEPAO_CITY;
  if (upper.includes('MAKALE') || upper.includes('TATOR')) return WAYPOINTS.MAKALE_CITY;
  if (upper.includes('BENTENG') || upper.includes('SELAYAR')) return WAYPOINTS.BENTENG_CITY;
  return WAYPOINTS.MAKASSAR_CITY;
}

export function generateSulselRoadLineString(
  road: RoadGeometrySeedInput,
  indexSeed = 0
): GeoJsonLineString {
  const key = road.segment_number.trim();
  const mappedPair = INTERURBAN_ROUTE_MAP[key];
  if (mappedPair) {
    return {
      type: 'LineString',
      coordinates: interpolatePolyline(mappedPair[0], mappedPair[1], indexSeed),
    };
  }

  const cityCenter = inferCityWaypointFromName(road);
  return {
    type: 'LineString',
    coordinates: buildUrbanSegmentPoints(cityCenter, key, road.length_km, indexSeed),
  };
}

export function generateSulselRoadGeometryJson(
  road: RoadGeometrySeedInput,
  indexSeed = 0
): string {
  return JSON.stringify(generateSulselRoadLineString(road, indexSeed));
}
