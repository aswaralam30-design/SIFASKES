import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Crosshair,
  HardDrive,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import type { RoadSegment } from '../types';
import {
  formatCoordinateValue,
  formatGeolocationErrorMessage,
  parseCoordinatePair,
  resolveMapInitialCenter,
} from '../utils/coordinates';
import {
  DEFAULT_OSM_TILE_URL,
  getConfiguredLocalTileUrl,
  getDefaultMapSourceFromEnv,
  getTileUnreachableMessage,
  type MapTileSource,
  type MapTileStatus,
} from '../utils/mapTiles';
import { OfflineGridTileLayer } from '../utils/mapTileLayer';
import { useOffline } from './OfflineContext';
import { Modal } from './ui/Modal';

interface CoordinatePickerModalProps {
  open: boolean;
  onClose: () => void;
  initialLat: string;
  initialLon: string;
  districtCode?: string | null;
  districtName?: string | null;
  roadSegments?: RoadSegment[];
  onApply: (lat: string, lon: string) => void;
}

function createPickerPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'sifaskes-picker-pin',
    html: '<div style="width:26px;height:26px;border-radius:9999px;background:linear-gradient(135deg,#2563EB,#38BDF8);border:3px solid #ffffff;box-shadow:0 4px 14px rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;"><div style="width:7px;height:7px;border-radius:9999px;background:#fff;"></div></div>',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export const CoordinatePickerModal: React.FC<CoordinatePickerModalProps> = ({
  open,
  onClose,
  initialLat,
  initialLon,
  districtCode,
  districtName,
  roadSegments = [],
  onApply,
}) => {
  const { isEffectivelyOffline } = useOffline();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const baseUnderlayRef = useRef<L.Layer | null>(null);
  const tileLayerRef = useRef<L.Layer | null>(null);
  const corridorsRef = useRef<L.LayerGroup | null>(null);

  const localTileUrl = useMemo(() => getConfiguredLocalTileUrl(), []);
  const initialResolved = useMemo(
    () =>
      resolveMapInitialCenter({
        latText: initialLat,
        lonText: initialLon,
        districtCode,
      }),
    [initialLat, initialLon, districtCode]
  );

  const [pickedLat, setPickedLat] = useState<string>(
    initialResolved.hasPin ? formatCoordinateValue(initialResolved.lat) : ''
  );
  const [pickedLon, setPickedLon] = useState<string>(
    initialResolved.hasPin ? formatCoordinateValue(initialResolved.lon) : ''
  );
  const [mapSource, setMapSource] = useState<MapTileSource>(() =>
    getDefaultMapSourceFromEnv(!isEffectivelyOffline)
  );
  const [tileStatus, setTileStatus] = useState<MapTileStatus>('loading');
  const [tileReloadKey, setTileReloadKey] = useState(0);
  const [mapInitError, setMapInitError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setGpsError(null);
    setMapInitError(null);
    setPickedLat(initialResolved.hasPin ? formatCoordinateValue(initialResolved.lat) : '');
    setPickedLon(initialResolved.hasPin ? formatCoordinateValue(initialResolved.lon) : '');
  }, [open, initialResolved]);

  const placeOrMoveMarker = (lat: number, lon: number, pan = false) => {
    const map = mapRef.current;
    if (!map) return;
    if (!markerRef.current) {
      const marker = L.marker([lat, lon], {
        draggable: true,
        icon: createPickerPinIcon(),
      }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setPickedLat(formatCoordinateValue(pos.lat));
        setPickedLon(formatCoordinateValue(pos.lng));
        setGpsError(null);
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([lat, lon]);
    }
    setPickedLat(formatCoordinateValue(lat));
    setPickedLon(formatCoordinateValue(lon));
    setGpsError(null);
    if (pan) {
      map.setView([lat, lon], Math.max(map.getZoom(), 15), { animate: true });
    }
  };

  useEffect(() => {
    if (!open || !containerRef.current) return;

    try {
      const map = L.map(containerRef.current, {
        center: [initialResolved.lat, initialResolved.lon],
        zoom: initialResolved.zoom,
      });
      map.attributionControl.setPrefix(false);
      mapRef.current = map;

      const corridorGroup = L.layerGroup().addTo(map);
      corridorsRef.current = corridorGroup;
      for (const rs of roadSegments) {
        if (!rs.geometry_json) continue;
        try {
          const geo = JSON.parse(rs.geometry_json);
          L.geoJSON(geo, {
            style: { color: '#38bdf8', weight: 3, opacity: 0.7 },
          }).addTo(corridorGroup);
        } catch {
          // Ignore invalid geometry
        }
      }

      if (initialResolved.hasPin) {
        placeOrMoveMarker(initialResolved.lat, initialResolved.lon, false);
      }

      map.on('click', (ev: L.LeafletMouseEvent) => {
        placeOrMoveMarker(ev.latlng.lat, ev.latlng.lng, false);
      });

      const resizeTimer = window.setTimeout(() => {
        map.invalidateSize();
      }, 120);

      return () => {
        window.clearTimeout(resizeTimer);
        map.remove();
        mapRef.current = null;
        markerRef.current = null;
        baseUnderlayRef.current = null;
        tileLayerRef.current = null;
        corridorsRef.current = null;
      };
    } catch (err) {
      setMapInitError(
        (err as Error).message || 'Peta pemilih koordinat tidak dapat dimuat. Isi koordinat atau gunakan GPS.'
      );
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const map = mapRef.current;
    if (!open || !map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    if (baseUnderlayRef.current) {
      map.removeLayer(baseUnderlayRef.current);
      baseUnderlayRef.current = null;
    }

    const gridUnderlay = new OfflineGridTileLayer('#0f2544', { zIndex: 1 });
    gridUnderlay.addTo(map);
    baseUnderlayRef.current = gridUnderlay;

    if (mapSource === 'grid') {
      setTileStatus('ready');
      return;
    }

    if (mapSource === 'osm' && isEffectivelyOffline) {
      setTileStatus('unreachable');
      return;
    }

    setTileStatus('loading');
    const templateUrl = mapSource === 'local' ? localTileUrl : DEFAULT_OSM_TILE_URL;
    let errors = 0;
    let loaded = 0;

    const tileLayer = L.tileLayer(templateUrl, {
      attribution:
        mapSource === 'local'
          ? 'Tile Peta Lokal BPTD Sulsel'
          : '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      zIndex: 2,
    });
    tileLayer.on('tileload', () => {
      loaded += 1;
      setTileStatus('ready');
    });
    tileLayer.on('tileerror', () => {
      errors += 1;
      if (loaded === 0 && errors >= 3) {
        setTileStatus('unreachable');
      }
    });
    tileLayer.addTo(map);
    tileLayerRef.current = tileLayer;
  }, [open, mapSource, localTileUrl, isEffectivelyOffline, tileReloadKey]);

  const handleUseGpsInModal = () => {
    if (!navigator.geolocation) {
      setGpsError(formatGeolocationErrorMessage(undefined));
      return;
    }
    setLocatingGps(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        placeOrMoveMarker(pos.coords.latitude, pos.coords.longitude, true);
      },
      (err) => {
        setLocatingGps(false);
        setGpsError(formatGeolocationErrorMessage(err.code));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleManualSyncPin = () => {
    const pair = parseCoordinatePair(pickedLat, pickedLon);
    if (!pair) {
      setGpsError('Masukkan koordinat wilayah Indonesia yang valid (Lintang -11 s/d 6, Bujur 95 s/d 141).');
      return;
    }
    placeOrMoveMarker(pair.lat, pair.lon, true);
  };

  const handleApply = () => {
    const pair = parseCoordinatePair(pickedLat, pickedLon);
    if (!pair) {
      setGpsError('Klik titik di peta atau ambil posisi GPS terlebih dahulu.');
      return;
    }
    onApply(formatCoordinateValue(pair.lat), formatCoordinateValue(pair.lon));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pilih Titik Koordinat Fasilitas di Peta"
      subtitle={
        districtName
          ? `Klik lokasi pada peta (${districtName}) atau gunakan GPS perangkat untuk mengisi koordinat Lintang & Bujur.`
          : 'Klik lokasi pada peta atau gunakan GPS perangkat untuk mengisi koordinat Lintang & Bujur.'
      }
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseGpsInModal}
              disabled={locatingGps}
              className="glass-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 text-blue-700 dark:text-cyan-200 cursor-pointer disabled:opacity-60"
            >
              {locatingGps ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {locatingGps ? 'Mencari GPS...' : 'Ambil Lokasi GPS Perangkat'}
            </button>

            <div
              role="group"
              aria-label="Pilih sumber peta"
              className="inline-flex items-center p-0.5 rounded-xl bg-slate-100/85 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/15 gap-0.5"
            >
              <button
                type="button"
                onClick={() => setMapSource('local')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  mapSource === 'local'
                    ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <HardDrive className="w-3 h-3" aria-hidden="true" />
                Tile Lokal
              </button>
              <button
                type="button"
                onClick={() => setMapSource('osm')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  mapSource === 'osm'
                    ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Layers className="w-3 h-3" aria-hidden="true" />
                OSM
              </button>
              <button
                type="button"
                onClick={() => setMapSource('grid')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  mapSource === 'grid'
                    ? 'bg-white dark:bg-sky-400/20 text-[#0A2458] dark:text-cyan-200 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <WifiOff className="w-3 h-3" aria-hidden="true" />
                Grid
              </button>
            </div>
          </div>

          <span className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1">
            <Crosshair className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
            Klik peta atau seret pin untuk menyesuaikan posisi
          </span>
        </div>

        {tileStatus === 'unreachable' && mapSource !== 'grid' && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-amber-50/95 dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-400/30 text-xs text-amber-950 dark:text-amber-100 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              <span>{getTileUnreachableMessage(mapSource, localTileUrl)}</span>
            </span>
            <button
              type="button"
              onClick={() => setTileReloadKey((k) => k + 1)}
              className="glass-btn-secondary px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              Muat Ulang
            </button>
          </div>
        )}

        {gpsError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-400/30 text-xs text-amber-900 dark:text-amber-200"
          >
            {gpsError}
          </div>
        )}

        {mapInitError ? (
          <div
            role="alert"
            className="w-full h-[260px] rounded-2xl border border-amber-300/60 dark:border-amber-400/30 bg-slate-100/80 dark:bg-slate-900/60 flex flex-col items-center justify-center p-5 text-center space-y-2"
          >
            <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-300" aria-hidden="true" />
            <p className="text-xs font-semibold text-slate-900 dark:text-white">{mapInitError}</p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Gunakan tombol &ldquo;Ambil Lokasi GPS Perangkat&rdquo; atau isi Lintang/Bujur langsung di bawah ini.
            </p>
          </div>
        ) : (
          <div
            ref={containerRef}
            data-testid="coordinate-picker-map"
            className="w-full h-[320px] sm:h-[360px] rounded-2xl overflow-hidden border border-slate-200/80 dark:border-white/20 bg-slate-900/60"
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="picker-lat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Lintang (Latitude)
            </label>
            <input
              id="picker-lat"
              type="text"
              value={pickedLat}
              onChange={(e) => setPickedLat(e.target.value)}
              placeholder="-5.147665"
              className="glass-input w-full px-3 py-2 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="picker-lon" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Bujur (Longitude)
            </label>
            <input
              id="picker-lon"
              type="text"
              value={pickedLon}
              onChange={(e) => setPickedLon(e.target.value)}
              placeholder="119.432732"
              className="glass-input w-full px-3 py-2 text-xs font-mono tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={handleManualSyncPin}
            className="glass-btn-secondary px-3 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-300" aria-hidden="true" />
            Pindahkan Pin ke Koordinat
          </button>
        </div>

        <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="glass-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!pickedLat || !pickedLon}
            className="glass-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            Gunakan Titik Koordinat Ini
          </button>
        </div>
      </div>
    </Modal>
  );
};
