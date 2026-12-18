import type { FacilityRecord, RoadSegment } from '../types';
import { isValidIndonesiaCoordinate } from './coordinates';

export interface GeoJsonGeometry {
  type: 'Point' | 'LineString' | 'MultiLineString' | 'Polygon';
  coordinates: unknown;
}

export interface GeoJsonFeature {
  type: 'Feature';
  properties: Record<string, unknown>;
  geometry: GeoJsonGeometry;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  name: string;
  features: GeoJsonFeature[];
}

export interface ParsedGisCorridor {
  segment_number: string | null;
  segment_name: string | null;
  geometry_json: string;
  point_count: number;
}

export interface ParsedGisPoint {
  inventory_code: string | null;
  name: string;
  category_code: string | null;
  latitude: number;
  longitude: number;
  notes: string | null;
}

export interface ParsedGisResult {
  format: 'geojson' | 'kml';
  corridors: ParsedGisCorridor[];
  points: ParsedGisPoint[];
  warnings: string[];
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .trim();
}

export function buildGeoJsonFeatureCollection(params: {
  roadSegments: RoadSegment[];
  facilities: FacilityRecord[];
  includeCorridors?: boolean;
  includeFacilities?: boolean;
}): GeoJsonFeatureCollection {
  const {
    roadSegments,
    facilities,
    includeCorridors = true,
    includeFacilities = true,
  } = params;
  const features: GeoJsonFeature[] = [];

  if (includeCorridors) {
    for (const rs of roadSegments) {
      if (!rs.geometry_json) continue;
      try {
        const geo = JSON.parse(rs.geometry_json) as GeoJsonGeometry | GeoJsonFeature;
        const geometry =
          geo && geo.type === 'Feature'
            ? (geo as GeoJsonFeature).geometry
            : (geo as GeoJsonGeometry);
        if (!geometry || !geometry.type || !geometry.coordinates) continue;
        features.push({
          type: 'Feature',
          properties: {
            kind: 'road_corridor',
            segment_number: rs.segment_number,
            segment_name: rs.segment_name,
            district_name: rs.district_name || rs.district_name_raw || 'Lintas Wilayah',
            length_km: rs.length_km,
            verification_status: rs.verification_status,
            source_name: rs.source_name,
          },
          geometry,
        });
      } catch {
        // skip invalid json
      }
    }
  }

  if (includeFacilities) {
    for (const f of facilities) {
      if (f.latitude === null || f.longitude === null) continue;
      if (!isValidIndonesiaCoordinate(f.latitude, f.longitude)) continue;
      features.push({
        type: 'Feature',
        properties: {
          kind: 'facility',
          inventory_code: f.inventory_code,
          name: f.name,
          category_code: f.category_code,
          category_name: f.category_name,
          subcategory_name: f.subcategory_name || null,
          district_name: f.district_name,
          segment_number: f.segment_number || null,
          segment_name: f.segment_name || null,
          location_name: f.location_name,
          condition_status: f.condition_status,
          operational_status: f.operational_status,
          bptd_authority_status: f.bptd_authority_status,
        },
        geometry: {
          type: 'Point',
          coordinates: [f.longitude, f.latitude],
        },
      });
    }
  }

  return {
    type: 'FeatureCollection',
    name: 'SIFASKES_BPTD_Kelas_II_Sulsel',
    features,
  };
}

function extractLineCoordsList(geometry: GeoJsonGeometry): Array<Array<[number, number]>> {
  if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
    return [geometry.coordinates as Array<[number, number]>];
  }
  if (geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates as Array<Array<[number, number]>>;
  }
  return [];
}

export function buildKmlDocument(params: {
  roadSegments: RoadSegment[];
  facilities: FacilityRecord[];
  includeCorridors?: boolean;
  includeFacilities?: boolean;
}): string {
  const fc = buildGeoJsonFeatureCollection(params);
  const corridorPlacemarks: string[] = [];
  const facilityPlacemarks: string[] = [];

  for (const feat of fc.features) {
    const props = feat.properties || {};
    if (props.kind === 'road_corridor') {
      const lines = extractLineCoordsList(feat.geometry);
      if (lines.length === 0) continue;
      const firstLine = lines[0]
        .map((c) => `${Number(c[0])},${Number(c[1])},0`)
        .join(' ');
      const segNum = String(props.segment_number || '');
      const segName = String(props.segment_name || '');
      corridorPlacemarks.push(`      <Placemark>
        <name>${escapeXml(`${segNum} — ${segName}`)}</name>
        <styleUrl>#koridorJalanNasional</styleUrl>
        <description>${escapeXml(
          `Nomor Ruas: ${segNum} | Wilayah: ${props.district_name || '-'} | Panjang: ${
            props.length_km ?? '-'
          } km`
        )}</description>
        <ExtendedData>
          <Data name="kind"><value>road_corridor</value></Data>
          <Data name="segment_number"><value>${escapeXml(segNum)}</value></Data>
          <Data name="segment_name"><value>${escapeXml(segName)}</value></Data>
          <Data name="length_km"><value>${escapeXml(props.length_km ?? '')}</value></Data>
        </ExtendedData>
        <LineString>
          <tessellate>1</tessellate>
          <coordinates>${firstLine}</coordinates>
        </LineString>
      </Placemark>`);
    } else if (feat.geometry.type === 'Point' && Array.isArray(feat.geometry.coordinates)) {
      const [lon, lat] = feat.geometry.coordinates as [number, number];
      const invCode = String(props.inventory_code || '');
      const facName = String(props.name || '');
      facilityPlacemarks.push(`      <Placemark>
        <name>${escapeXml(`${invCode} · ${facName}`)}</name>
        <styleUrl>#titikFasilitas</styleUrl>
        <description>${escapeXml(
          `Kategori: ${props.category_name || '-'} | Wilayah: ${
            props.district_name || '-'
          } | Kondisi: ${props.condition_status || '-'} (${props.operational_status || '-'})`
        )}</description>
        <ExtendedData>
          <Data name="kind"><value>facility</value></Data>
          <Data name="inventory_code"><value>${escapeXml(invCode)}</value></Data>
          <Data name="name"><value>${escapeXml(facName)}</value></Data>
          <Data name="category_code"><value>${escapeXml(props.category_code || '')}</value></Data>
        </ExtendedData>
        <Point>
          <coordinates>${Number(lon)},${Number(lat)},0</coordinates>
        </Point>
      </Placemark>`);
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>SIFASKES BPTD Kelas II Sulawesi Selatan</name>
    <description>Ekspor Spasial Jaringan Jalan Nasional dan Fasilitas Keselamatan Jalan</description>
    <Style id="koridorJalanNasional">
      <LineStyle>
        <color>fff8bd38</color>
        <width>4</width>
      </LineStyle>
    </Style>
    <Style id="titikFasilitas">
      <IconStyle>
        <color>ffeb6325</color>
        <scale>1.1</scale>
      </IconStyle>
    </Style>
    <Folder>
      <name>Koridor Ruas Jalan Nasional (${corridorPlacemarks.length})</name>
${corridorPlacemarks.join('\n')}
    </Folder>
    <Folder>
      <name>Fasilitas Keselamatan Jalan (${facilityPlacemarks.length})</name>
${facilityPlacemarks.join('\n')}
    </Folder>
  </Document>
</kml>`;
}

function normalizePropSegmentNumber(props: Record<string, unknown>, fallbackName?: string): string | null {
  const direct =
    props.segment_number ??
    props.no_ruas ??
    props.nomor_ruas ??
    props.kode_ruas ??
    props.LINK_ID ??
    props.RUAS_ID;
  if (direct !== undefined && direct !== null && String(direct).trim()) {
    return String(direct).trim();
  }
  if (fallbackName) {
    const m = fallbackName.match(/^([0-9]{3}(?:\s+[0-9A-Z]+(?:\s+K)?)?)\s*[—\-:]/i);
    if (m) return m[1].trim();
  }
  return null;
}

function normalizePropInventoryCode(props: Record<string, unknown>, fallbackName?: string): string | null {
  const direct = props.inventory_code ?? props.kode_inventarisasi ?? props.kode_aset ?? props.code;
  if (direct !== undefined && direct !== null && String(direct).trim()) {
    return String(direct).trim();
  }
  if (fallbackName) {
    const m = fallbackName.match(/(SIFASKES-[A-Z0-9_-]+-\d{4}-\d+)/i);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

function sanitizeLineCoords(rawCoords: unknown): Array<[number, number]> {
  if (!Array.isArray(rawCoords)) return [];
  const valid: Array<[number, number]> = [];
  for (const pt of rawCoords) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (isValidIndonesiaCoordinate(lat, lon)) {
      valid.push([Number(lon.toFixed(6)), Number(lat.toFixed(6))]);
    }
  }
  return valid;
}

function parseKmlCoordinatesText(coordText: string): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  const tokens = coordText.trim().split(/\s+/);
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (isValidIndonesiaCoordinate(lat, lon)) {
      result.push([Number(lon.toFixed(6)), Number(lat.toFixed(6))]);
    }
  }
  return result;
}

function extractExtendedDataMap(placemarkXml: string): Record<string, string> {
  const map: Record<string, string> = {};
  const dataRegex = /<Data\s+name=["']([^"']+)["'][^>]*>[\s\S]*?<value>([\s\S]*?)<\/value>[\s\S]*?<\/Data>/gi;
  let m: RegExpExecArray | null;
  while ((m = dataRegex.exec(placemarkXml)) !== null) {
    map[m[1]] = unescapeXml(m[2]);
  }
  const simpleRegex = /<SimpleData\s+name=["']([^"']+)["'][^>]*>([\s\S]*?)<\/SimpleData>/gi;
  while ((m = simpleRegex.exec(placemarkXml)) !== null) {
    map[m[1]] = unescapeXml(m[2]);
  }
  return map;
}

export function parseGisFileContent(rawText: string, fileName = ''): ParsedGisResult {
  const trimmed = rawText.trim();
  const warnings: string[] = [];
  const corridors: ParsedGisCorridor[] = [];
  const points: ParsedGisPoint[] = [];

  if (!trimmed) {
    return {
      format: fileName.toLowerCase().endsWith('.kml') ? 'kml' : 'geojson',
      corridors,
      points,
      warnings: ['Berkas GIS kosong dan tidak memiliki fitur spasial.'],
    };
  }

  const looksLikeXml =
    trimmed.startsWith('<') ||
    fileName.toLowerCase().endsWith('.kml') ||
    /<kml[\s>]/i.test(trimmed);

  if (looksLikeXml) {
    const placemarkRegex = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
    let pmMatch: RegExpExecArray | null;
    while ((pmMatch = placemarkRegex.exec(trimmed)) !== null) {
      const pmBody = pmMatch[1];
      const nameMatch = pmBody.match(/<name>([\s\S]*?)<\/name>/i);
      const pmName = nameMatch ? unescapeXml(nameMatch[1]) : '';
      const descMatch = pmBody.match(/<description>([\s\S]*?)<\/description>/i);
      const pmDesc = descMatch ? unescapeXml(descMatch[1]) : null;
      const extData = extractExtendedDataMap(pmBody);

      const lineMatch = pmBody.match(/<LineString[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/LineString>/i);
      if (lineMatch) {
        const coords = parseKmlCoordinatesText(lineMatch[1]);
        if (coords.length >= 2) {
          corridors.push({
            segment_number: normalizePropSegmentNumber(extData, pmName),
            segment_name: extData.segment_name || pmName || null,
            geometry_json: JSON.stringify({ type: 'LineString', coordinates: coords }),
            point_count: coords.length,
          });
        } else {
          warnings.push(`Koridor "${pmName || 'tanpa nama'}" diabaikan karena kurang dari 2 koordinat valid Indonesia.`);
        }
        continue;
      }

      const pointMatch = pmBody.match(/<Point[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>[\s\S]*?<\/Point>/i);
      if (pointMatch) {
        const coords = parseKmlCoordinatesText(pointMatch[1]);
        if (coords.length >= 1) {
          const [lon, lat] = coords[0];
          const invCode = normalizePropInventoryCode(extData, pmName);
          const cleanName = extData.name || pmName.replace(/^SIFASKES-[A-Z0-9_-]+-\d{4}-\d+\s*[·\-]\s*/i, '').trim() || 'Titik GIS';
          points.push({
            inventory_code: invCode,
            name: cleanName,
            category_code: extData.category_code || null,
            latitude: lat,
            longitude: lon,
            notes: pmDesc,
          });
        } else {
          warnings.push(`Titik "${pmName || 'tanpa nama'}" memiliki koordinat di luar cakupan wilayah Indonesia.`);
        }
      }
    }

    if (corridors.length === 0 && points.length === 0 && warnings.length === 0) {
      warnings.push('Tidak ditemukan elemen <Placemark> berisi LineString atau Point di dalam berkas KML.');
    }

    return { format: 'kml', corridors, points, warnings };
  }

  // Parse GeoJSON
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      format: 'geojson',
      corridors,
      points,
      warnings: ['Format berkas bukan GeoJSON maupun KML yang valid.'],
    };
  }

  const featureList: Array<{ properties: Record<string, unknown>; geometry: GeoJsonGeometry | null }> = [];
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
      for (const f of obj.features) {
        if (f && typeof f === 'object') {
          const feat = f as Record<string, unknown>;
          featureList.push({
            properties: (feat.properties as Record<string, unknown>) || {},
            geometry: (feat.geometry as GeoJsonGeometry) || null,
          });
        }
      }
    } else if (obj.type === 'Feature') {
      featureList.push({
        properties: (obj.properties as Record<string, unknown>) || {},
        geometry: (obj.geometry as GeoJsonGeometry) || null,
      });
    } else if (obj.type && obj.coordinates) {
      featureList.push({
        properties: {},
        geometry: obj as unknown as GeoJsonGeometry,
      });
    }
  }

  for (const feat of featureList) {
    if (!feat.geometry) continue;
    const props = feat.properties || {};
    const titleFallback = String(props.name || props.segment_name || props.title || '');

    if (feat.geometry.type === 'LineString') {
      const coords = sanitizeLineCoords(feat.geometry.coordinates);
      if (coords.length >= 2) {
        corridors.push({
          segment_number: normalizePropSegmentNumber(props, titleFallback),
          segment_name: props.segment_name ? String(props.segment_name) : titleFallback || null,
          geometry_json: JSON.stringify({ type: 'LineString', coordinates: coords }),
          point_count: coords.length,
        });
      } else {
        warnings.push(`Geometri LineString "${titleFallback || 'tanpa nama'}" diabaikan (koordinat < 2 atau di luar Indonesia).`);
      }
    } else if (feat.geometry.type === 'MultiLineString' && Array.isArray(feat.geometry.coordinates)) {
      const validLines = (feat.geometry.coordinates as unknown[])
        .map((line) => sanitizeLineCoords(line))
        .filter((line) => line.length >= 2);
      if (validLines.length > 0) {
        const totalPts = validLines.reduce((acc, l) => acc + l.length, 0);
        const geoJson =
          validLines.length === 1
            ? { type: 'LineString', coordinates: validLines[0] }
            : { type: 'MultiLineString', coordinates: validLines };
        corridors.push({
          segment_number: normalizePropSegmentNumber(props, titleFallback),
          segment_name: props.segment_name ? String(props.segment_name) : titleFallback || null,
          geometry_json: JSON.stringify(geoJson),
          point_count: totalPts,
        });
      }
    } else if (feat.geometry.type === 'Point' && Array.isArray(feat.geometry.coordinates)) {
      const lon = Number((feat.geometry.coordinates as unknown[])[0]);
      const lat = Number((feat.geometry.coordinates as unknown[])[1]);
      if (isValidIndonesiaCoordinate(lat, lon)) {
        const invCode = normalizePropInventoryCode(props, titleFallback);
        points.push({
          inventory_code: invCode,
          name: titleFallback || invCode || 'Titik GIS',
          category_code: props.category_code ? String(props.category_code) : null,
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lon.toFixed(6)),
          notes: props.notes ? String(props.notes) : null,
        });
      } else {
        warnings.push(`Titik Point "${titleFallback || 'tanpa nama'}" di luar batas koordinat Indonesia.`);
      }
    }
  }

  return { format: 'geojson', corridors, points, warnings };
}
