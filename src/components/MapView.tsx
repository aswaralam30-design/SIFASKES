import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  WifiOff,
  MapPin,
  Layers,
  Compass,
  Maximize2,
  Route,
  Download,
  Upload,
  Search,
  ChevronDown,
  HardDrive,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import type { FacilityRecord, RoadSegment, UserAccount } from '../types';
import { buildGeoJsonFeatureCollection, buildKmlDocument } from '../utils/gisExchange';
import {
  DEFAULT_OSM_TILE_URL,
  getConfiguredLocalTileUrl,
  getDefaultMapSourceFromEnv,
  getTileUnreachableMessage,
  type MapTileSource,
  type MapTileStatus,
} from '../utils/mapTiles';
import { OfflineGridTileLayer } from '../utils/mapTileLayer';
import { hasPermission } from '../utils/rbac';
import { GisImportModal } from './GisImportModal';
import { useOffline } from './OfflineContext';
import { useToast } from './ui/ToastProvider';

interface MapViewProps {
  facilities: FacilityRecord[];
  roadSegments: RoadSegment[];
  user?: UserAccount;
  onRefresh?: () => Promise<void>;
}

const CATEGORY_COLORS: Record<string, { color: string; short: string }> = {
  RAMBU: { color: '#16a34a', short: 'RB' },
  MARKA: { color: '#0f766e', short: 'MK' },
  APILL: { color: '#dc2626', short: 'AP' },
  PJU_PLN: { color: '#0284c7', short: 'PJ' },
  PJU_SOLAR: { color: '#d97706', short: 'PS' },
  WARNING_LIGHT_PLN: { color: '#eab308', short: 'WP' },
  WARNING_LIGHT_SOLAR: { color: '#f59e0b', short: 'WS' },
  GUARDRAIL: { color: '#475569', short: 'PG' },
  ZOSS: { color: '#ea580c', short: 'ZS' },
  CCTV: { color: '#4f46e5', short: 'CC' },
  LRK: { color: '#be123c', short: 'LR' },
  LAINNYA: { color: '#64748b', short: 'LN' },
};

function createCategoryIcon(categoryCode: string) {
  const cfg = CATEGORY_COLORS[categoryCode] || { color: '#334155', short: 'FS' };
  return L.divIcon({
    className: 'faskesjal-marker-icon',
    html: `<div style="width:28px;height:28px;border-radius:8px;background:${cfg.color};color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,0.35);font-family:monospace;">${cfg.short}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function downloadBlobFile(content: string, mimeType: string, fileName: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const MapView: React.FC<MapViewProps> = ({
  facilities,
  roadSegments,
  user,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { isEffectivelyOffline } = useOffline();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const baseUnderlayRef = useRef<L.Layer | null>(null);
  const tileLayerRef = useRef<L.Layer | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const localTileUrl = useMemo(() => getConfiguredLocalTileUrl(), []);
  const [mapSource, setMapSource] = useState<MapTileSource>(() =>
    getDefaultMapSourceFromEnv(!isEffectivelyOffline)
  );
  const [tileStatus, setTileStatus] = useState<MapTileStatus>('loading');
  const [tileErrorCount, setTileErrorCount] = useState(0);
  const [tileReloadKey, setTileReloadKey] = useState(0);
  const [mapInitError, setMapInitError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [roadSearch, setRoadSearch] = useState('');
  const [showCorridors, setShowCorridors] = useState(true);
  const [activeFacility, setActiveFacility] = useState<FacilityRecord | null>(null);
  const [activeRoad, setActiveRoad] = useState<RoadSegment | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [showGisImport, setShowGisImport] = useState(false);

  const canImportGis = user ? hasPermission(user.role, 'manage_facilities') : false;

  const filteredCorridors = useMemo(() => {
    const q = roadSearch.trim().toLowerCase();
    return roadSegments.filter((rs) => {
      if (!rs.geometry_json) return false;
      if (!q) return true;
      return (
        rs.segment_number.toLowerCase().includes(q) ||
        rs.segment_name.toLowerCase().includes(q) ||
        (rs.district_name || rs.district_name_raw || '').toLowerCase().includes(q)
      );
    });
  }, [roadSegments, roadSearch]);

  const corridorCount = useMemo(
    () => roadSegments.filter((rs) => Boolean(rs.geometry_json)).length,
    [roadSegments]
  );

  const mappedFacilities = useMemo(
    () =>
      facilities.filter((f) => {
        if (f.latitude === null || f.longitude === null) return false;
        if (selectedCategory !== 'all' && f.category_code !== selectedCategory) return false;
        return true;
      }),
    [facilities, selectedCategory]
  );

  const unmappedFacilities = useMemo(
    () => facilities.filter((f) => f.latitude === null || f.longitude === null),
    [facilities]
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    try {
      const map = L.map(mapContainerRef.current, {
        center: [-4.55, 119.95],
        zoom: 8,
      });
      map.attributionControl.setPrefix(false);
      mapRef.current = map;

      const layers = L.layerGroup().addTo(map);
      layerGroupRef.current = layers;
      setMapInitError(null);

      return () => {
        map.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
        baseUnderlayRef.current = null;
        tileLayerRef.current = null;
      };
    } catch (err) {
      setMapInitError(
        (err as Error).message || 'Kanvas peta gagal dimuat oleh peramban pada perangkat ini.'
      );
      return;
    }
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    if (baseUnderlayRef.current) {
      map.removeLayer(baseUnderlayRef.current);
      baseUnderlayRef.current = null;
    }

    // Lapisan dasar grid koordinat selalu disiapkan agar peta tidak pernah kosong saat tile gagal/memuat
    const gridUnderlay = new OfflineGridTileLayer('#0b1f3a', { zIndex: 1 });
    gridUnderlay.addTo(map);
    baseUnderlayRef.current = gridUnderlay;

    if (mapSource === 'grid') {
      setTileErrorCount(0);
      setTileStatus('ready');
      return;
    }

    if (mapSource === 'osm' && isEffectivelyOffline) {
      setTileErrorCount(3);
      setTileStatus('unreachable');
      return;
    }

    setTileErrorCount(0);
    setTileStatus('loading');

    const templateUrl = mapSource === 'local' ? localTileUrl : DEFAULT_OSM_TILE_URL;
    const attribution =
      mapSource === 'local'
        ? 'Tile Peta Lokal BPTD Sulsel'
        : '&copy; OpenStreetMap contributors';

    let failedTiles = 0;
    let loadedTiles = 0;
    const activeLayer = L.tileLayer(templateUrl, {
      attribution,
      maxZoom: 19,
      zIndex: 2,
    });

    activeLayer.on('tileload', () => {
      loadedTiles += 1;
      setTileErrorCount(0);
      setTileStatus('ready');
    });

    activeLayer.on('tileerror', () => {
      failedTiles += 1;
      setTileErrorCount(failedTiles);
      if (loadedTiles === 0 && failedTiles >= 3) {
        setTileStatus('unreachable');
      }
    });

    activeLayer.addTo(map);
    tileLayerRef.current = activeLayer;
  }, [mapSource, localTileUrl, isEffectivelyOffline, tileReloadKey]);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layerGroupRef.current;
    if (!map || !layers) return;

    layers.clearLayers();

    if (showCorridors) {
      for (const rs of filteredCorridors) {
        if (!rs.geometry_json) continue;
        try {
          const geo = JSON.parse(rs.geometry_json);
          const isJkp = (rs.admin_notes || '').includes('JKP-1');
          const isSelected = activeRoad?.id === rs.id;
          const baseColor = isSelected ? '#f59e0b' : isJkp ? '#818cf8' : '#38bdf8';
          const geoLayer = L.geoJSON(geo, {
            style: {
              color: baseColor,
              weight: isSelected ? 6 : 4,
              opacity: isSelected ? 0.98 : 0.82,
            },
          });
          geoLayer.on('click', () => {
            setActiveRoad(rs);
            setActiveFacility(null);
          });
          geoLayer.bindPopup(
            `<div style="min-width:190px;font-size:12px;">
              <strong>Ruas ${rs.segment_number}</strong><br/>
              ${rs.segment_name}<br/>
              <span style="color:#475569;">Wilayah: ${
                rs.district_name || rs.district_name_raw || 'Lintas Wilayah'
              } · Panjang: ${rs.length_km ?? '-'} km</span>
            </div>`
          );
          geoLayer.bindTooltip(`${rs.segment_number} — ${rs.segment_name}`);
          geoLayer.addTo(layers);
        } catch {
          // Ignore invalid geometry
        }
      }
    }

    for (const f of mappedFacilities) {
      if (f.latitude === null || f.longitude === null) continue;
      const marker = L.marker([f.latitude, f.longitude], {
        icon: createCategoryIcon(f.category_code),
      });
      marker.on('click', () => {
        setActiveFacility(f);
        setActiveRoad(null);
      });
      marker.bindTooltip(`${f.inventory_code} · ${f.name}`);
      marker.addTo(layers);
    }
  }, [mappedFacilities, filteredCorridors, showCorridors, activeRoad]);

  const handleResetSulselView = () => {
    mapRef.current?.setView([-4.55, 119.95], 8, { animate: true });
  };

  const handleFitAllBounds = () => {
    const map = mapRef.current;
    const layers = layerGroupRef.current;
    if (!map || !layers) return;
    const group = L.featureGroup(layers.getLayers());
    const bounds = group.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    } else {
      handleResetSulselView();
    }
  };

  const handleExportGeoJson = () => {
    const fc = buildGeoJsonFeatureCollection({
      roadSegments: filteredCorridors,
      facilities: mappedFacilities,
      includeCorridors: true,
      includeFacilities: true,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `sifaskes_sulsel_${stamp}.geojson`;
    downloadBlobFile(JSON.stringify(fc, null, 2), 'application/geo+json', fileName);
    setExportMenuOpen(false);
    showToast(
      'success',
      'Ekspor GeoJSON Berhasil',
      `${filteredCorridors.length} koridor ruas & ${mappedFacilities.length} titik aset diunduh (${fileName}).`
    );
  };

  const handleExportKml = () => {
    const kml = buildKmlDocument({
      roadSegments: filteredCorridors,
      facilities: mappedFacilities,
      includeCorridors: true,
      includeFacilities: true,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `sifaskes_sulsel_${stamp}.kml`;
    downloadBlobFile(kml, 'application/vnd.google-earth.kml+xml', fileName);
    setExportMenuOpen(false);
    showToast(
      'success',
      'Ekspor KML Berhasil',
      `${filteredCorridors.length} koridor ruas & ${mappedFacilities.length} titik aset diunduh (${fileName}).`
    );
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Peta Digital Fasilitas & Jaringan Ruas Nasional
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Visualisasi geospasial {corridorCount} koridor ruas jalan nasional dan lokasi fasilitas keselamatan jalan. Mendukung pertukaran data GeoJSON / KML dan grid offline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 dark:text-sky-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Cari koridor ruas jalan di peta"
              value={roadSearch}
              onChange={(e) => setRoadSearch(e.target.value)}
              placeholder="Filter ruas / kabupaten..."
              className="glass-input pl-8 pr-3 py-2 text-xs w-48"
            />
          </div>

          <select
            aria-label="Filter kategori fasilitas di peta"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="glass-input !w-auto px-3 py-2 text-xs font-medium whitespace-nowrap"
          >
            <option value="all">Semua Kategori ({facilities.filter((f) => f.latitude !== null).length})</option>
            <option value="RAMBU">Rambu Lalu Lintas</option>
            <option value="MARKA">Marka Jalan</option>
            <option value="APILL">APILL</option>
            <option value="PJU_PLN">PJU Konvensional</option>
            <option value="PJU_SOLAR">PJU Tenaga Surya</option>
            <option value="WARNING_LIGHT_PLN">Warning Light Konvensional</option>
            <option value="WARNING_LIGHT_SOLAR">Warning Light Tenaga Surya</option>
            <option value="GUARDRAIL">Alat Pengaman Pengguna Jalan</option>
            <option value="ZOSS">ZoSS</option>
            <option value="CCTV">CCTV Lalu Lintas</option>
            <option value="LRK">Lokasi Rawan Kecelakaan (LRK)</option>
            <option value="LAINNYA">Fasilitas Pendukung Lainnya</option>
          </select>

          <button
            type="button"
            onClick={() => setShowCorridors((v) => !v)}
            className={`px-3 py-2 text-xs font-semibold border rounded-xl active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              showCorridors
                ? 'border-blue-300 dark:border-sky-300/40 bg-blue-50/90 dark:bg-sky-400/20 text-blue-800 dark:text-cyan-200 hover:bg-blue-100 dark:hover:bg-sky-400/30 shadow-[0_0_16px_rgba(56,189,248,0.18)]'
                : 'glass-btn-secondary'
            }`}
          >
            <Route className="w-3.5 h-3.5" aria-hidden="true" />
            Koridor Ruas ({filteredCorridors.length})
          </button>

          <button
            type="button"
            onClick={handleFitAllBounds}
            className="glass-btn-secondary px-3 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
            Fit Semua Titik
          </button>

          <button
            type="button"
            onClick={handleResetSulselView}
            className="glass-btn-secondary px-3 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5 text-slate-600 dark:text-cyan-300" aria-hidden="true" />
            Pusatkan ke Sulsel
          </button>

          {/* Ekspor GIS (GeoJSON / KML) */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              aria-expanded={exportMenuOpen}
              className="glass-btn-secondary px-3 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
              Ekspor GIS
              <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
            </button>
            {exportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-48 glass-dropdown overflow-hidden z-40 animate-dropdown-enter p-1 space-y-0.5">
                <button
                  type="button"
                  onClick={handleExportGeoJson}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-blue-50/70 dark:hover:bg-sky-400/15 rounded-lg transition-colors cursor-pointer"
                >
                  Unduh GeoJSON (.geojson)
                </button>
                <button
                  type="button"
                  onClick={handleExportKml}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-blue-50/70 dark:hover:bg-sky-400/15 rounded-lg transition-colors cursor-pointer"
                >
                  Unduh KML (.kml)
                </button>
              </div>
            )}
          </div>

          {canImportGis && (
            <button
              type="button"
              onClick={() => setShowGisImport(true)}
              className="glass-btn-primary px-3 py-2 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Impor GIS
            </button>
          )}

          <div
            role="group"
            aria-label="Pilih sumber lapisan peta dasar"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100/85 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/15 gap-1"
          >
            <button
              type="button"
              onClick={() => setMapSource('local')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                mapSource === 'local'
                  ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              Tile Lokal
            </button>
            <button
              type="button"
              onClick={() => setMapSource('osm')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                mapSource === 'osm'
                  ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              Peta OSM
            </button>
            <button
              type="button"
              onClick={() => setMapSource('grid')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                mapSource === 'grid'
                  ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 border border-transparent dark:border-sky-300/30 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              Grid Offline
            </button>
          </div>
        </div>
      </div>

      {tileStatus === 'unreachable' && mapSource !== 'grid' && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-amber-50/95 dark:bg-amber-500/15 border border-amber-300/80 dark:border-amber-400/35 text-xs text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <div>
              <p className="font-bold">Server Peta Dasar Tidak Terjangkau</p>
              <p className="mt-0.5 leading-relaxed">
                {getTileUnreachableMessage(mapSource, localTileUrl)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTileReloadKey((k) => k + 1)}
              className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Muat Ulang Peta
            </button>
            {mapSource === 'osm' && (
              <button
                type="button"
                onClick={() => setMapSource('local')}
                className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                Gunakan Tile Lokal
              </button>
            )}
            <button
              type="button"
              onClick={() => setMapSource('grid')}
              className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              Tetap di Grid Offline
            </button>
          </div>
        </div>
      )}

      {mapSource === 'grid' && (
        <div className="p-3.5 rounded-2xl bg-sky-50/90 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-400/30 text-xs text-sky-950 dark:text-sky-100 flex items-center gap-2.5">
          <WifiOff className="w-4 h-4 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />
          <span>
            Mode Grid Koordinat Offline aktif. Koordinat {mappedFacilities.length} titik fasilitas dan geometri {corridorCount} koridor ruas jalan nasional tetap tampil penuh tanpa server peta eksternal.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 glass-panel overflow-hidden">
          {mapInitError ? (
            <div
              role="alert"
              className="w-full h-[540px] flex flex-col items-center justify-center p-6 text-center bg-slate-100/70 dark:bg-[#071426]/80 space-y-3"
            >
              <AlertTriangle className="w-8 h-8 text-amber-600 dark:text-amber-300" aria-hidden="true" />
              <div className="max-w-md space-y-1">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Komponen Peta Tidak Dapat Dimuat
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {mapInitError}. Anda tetap dapat meninjau daftar koordinat fasilitas di panel sebelah kanan.
                </p>
              </div>
            </div>
          ) : (
            <div
              ref={mapContainerRef}
              data-testid="leaflet-map-container"
              className="w-full h-[540px] z-0"
            />
          )}
        </div>

        <div className="lg:col-span-4 space-y-4">
          {activeFacility ? (
            <div className="glass-panel p-5 space-y-2.5">
              <p className="text-xs font-mono font-semibold text-blue-700 dark:text-cyan-300">{activeFacility.inventory_code}</p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{activeFacility.name}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-300">
                {activeFacility.category_name} · {activeFacility.district_name}
              </p>
              <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-1.5 text-xs">
                <p className="text-slate-700 dark:text-slate-300">Lokasi: {activeFacility.location_name}</p>
                <p className="font-mono text-slate-600 dark:text-slate-300">
                  Koordinat: {activeFacility.latitude}, {activeFacility.longitude}
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  Kondisi Fisik: <strong className="text-slate-900 dark:text-white">{activeFacility.condition_status}</strong>
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  Operasional: <strong className="text-slate-900 dark:text-white">{activeFacility.operational_status || 'Berfungsi Normal'}</strong>
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  Pengelola: {activeFacility.managing_institution_name}
                </p>
              </div>
            </div>
          ) : activeRoad ? (
            <div className="glass-panel p-5 space-y-2.5">
              <p className="text-xs font-mono font-semibold text-sky-700 dark:text-cyan-300">
                RUAS {activeRoad.segment_number}
              </p>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{activeRoad.segment_name}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-300">
                {activeRoad.district_name || activeRoad.district_name_raw || 'Lintas Wilayah Kab./Kota'}
              </p>
              <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-1.5 text-xs">
                <p className="text-slate-700 dark:text-slate-300">
                  Panjang Ruas: <strong className="font-mono text-slate-900 dark:text-white">{activeRoad.length_km ?? '-'} km</strong>
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  Catatan Fungsi: <strong className="text-slate-900 dark:text-white">{activeRoad.admin_notes || '-'}</strong>
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  Sumber: {activeRoad.source_name} ({activeRoad.verification_status})
                </p>
              </div>
            </div>
          ) : (
            <div className="glass-panel p-5 text-xs text-slate-600 dark:text-slate-300 space-y-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <MapPin className="w-4 h-4 text-blue-700 dark:text-cyan-300" aria-hidden="true" />
                <span>Informasi Titik & Koridor Peta</span>
              </div>
              <p className="leading-relaxed">
                Klik garis koridor ruas jalan nasional atau penanda fasilitas pada peta untuk melihat detail kode, panjang ruas, kondisi, dan lokasi.
              </p>
              <div className="pt-2 border-t border-slate-200/60 dark:border-white/10 flex flex-wrap gap-3 text-[11px]">
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-1 rounded-full bg-sky-400 inline-block" /> Koridor JAP
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-1 rounded-full bg-indigo-400 inline-block" /> Koridor JKP-1
                </span>
              </div>
            </div>
          )}

          <div className="glass-panel p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Legenda Kategori</h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {Object.entries(CATEGORY_COLORS).map(([code, cfg]) => (
                <div key={code} className="flex items-center gap-2">
                  <span
                    className="w-5 h-5 rounded-md text-[10px] font-mono font-bold text-white flex items-center justify-center shrink-0 shadow-xs"
                    style={{ backgroundColor: cfg.color }}
                  >
                    {cfg.short}
                  </span>
                  <span className="truncate text-slate-700 dark:text-slate-200">{code.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Belum Memiliki Koordinat ({unmappedFacilities.length})
            </h3>
            {unmappedFacilities.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-300 leading-relaxed">
                Seluruh fasilitas tercatat sudah memiliki koordinat geografis.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
                {unmappedFacilities.map((u) => (
                  <div key={u.id} className="py-2">
                    <p className="font-mono font-semibold text-slate-800 dark:text-cyan-200">{u.inventory_code}</p>
                    <p className="text-slate-600 dark:text-slate-300 truncate">
                      {u.name} · {u.district_name}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {onRefresh && (
        <GisImportModal
          open={showGisImport}
          onClose={() => setShowGisImport(false)}
          roadSegments={roadSegments}
          facilities={facilities}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
};
