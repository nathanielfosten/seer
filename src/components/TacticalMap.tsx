import React, { useEffect, useRef, useState, useCallback } from 'react';
import mapboxgl from 'mapbox-gl';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  CELL_STATE,
  CorridorImpact,
  EvacuationZone,
  ForecastResult,
  FuelTypeId,
  LayerVisibility,
  MapStyleKey,
  SimulationMode,
  TacticalLine,
  TacticalMarker,
  TacticalTool,
  WeatherState,
  WildfireScenario,
} from '../types/simulation';
import { FireSimulationEngine, FUEL_PROPS, RENDER_H, RENDER_W } from '../engine/fireEngine';
import { getFallbackStyle, getMapboxStyleUrl, makeCircleRing } from '../utils/geo';
import { Check, X, Plus, Minus, Compass } from 'lucide-react';

// Ensure MapLibre always resolves its worker cleanly in Vite dev & production builds
maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface TacticalMapProps {
  scenario: WildfireScenario;
  mode: SimulationMode;
  replayMinutes: number;
  engine: FireSimulationEngine;
  mapboxToken: string;
  mapStyle: MapStyleKey;
  activeTool: TacticalTool;
  weather: WeatherState;
  layers: LayerVisibility;
  tacticalLines: TacticalLine[];
  markers: TacticalMarker[];
  evacZones: EvacuationZone[];
  ignitionPoints: [number, number][];
  forecast: ForecastResult | null;
  corridorImpacts: CorridorImpact[];
  renderTick: number;
  rightPanelOpen: boolean;
  hideDrawingHint?: boolean;
  onIgnite: (lng: number, lat: number) => void;
  onWaterDrop: (lng: number, lat: number) => void;
  onAddLine: (type: TacticalLine['type'], coords: [number, number][]) => void;
  onAddMarker: (type: TacticalMarker['type'], lng: number, lat: number) => void;
  onAddEvacZone: (coords: [number, number][]) => void;
  onMapboxError?: (msg: string) => void;
  onViewportCenterChange?: (center: [number, number]) => void;
}

interface CellHoverInfo {
  lng: number;
  lat: number;
  fuelName: string;
  elevationFt: number;
  status: string;
  insideBounds: boolean;
}

// Shared subset of Mapbox GL JS & MapLibre GL JS Map APIs
interface UnifiedMap {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getSource: (id: string) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addSource: (id: string, source: any) => unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addLayer: (layer: any) => unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on: (type: string, listener: (e: any) => void) => unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  flyTo: (options: any) => unknown;
  getBearing: () => number;
  triggerRepaint: () => void;
  remove: () => void;
  doubleClickZoom: { enable: () => void; disable: () => void };
  zoomIn: () => void;
  zoomOut: () => void;
  resetNorthPitch: () => void;
  getCenter: () => { lng: number; lat: number };
}

const DRAW_LINE_TOOLS: TacticalTool[] = ['dozer', 'handline', 'retardant', 'backburn'];
const MARKER_TOOLS: TacticalTool[] = ['engine', 'icp', 'safety', 'helibase', 'staging'];

function markerBadgeHtml(m: TacticalMarker): string {
  const configs: Record<
    TacticalMarker['type'],
    { short: string; bg: string; ring: string }
  > = {
    engine: { short: 'ENG', bg: '#ff453a', ring: 'rgba(255,69,58,0.32)' },
    icp: { short: 'ICP', bg: '#0a84ff', ring: 'rgba(10,132,255,0.32)' },
    safety: { short: 'SZ', bg: '#30d158', ring: 'rgba(48,209,88,0.32)' },
    helibase: { short: 'H', bg: '#64d2ff', ring: 'rgba(100,210,255,0.32)' },
    staging: { short: 'STG', bg: '#ff9f0a', ring: 'rgba(255,159,10,0.32)' },
  };
  const cfg = configs[m.type];
  const alertStyle = m.compromised
    ? 'animation: pulse-alert 1.2s infinite; background:#ff453a; box-shadow:0 0 0 4px rgba(255,69,58,0.45);'
    : `background:${cfg.bg}; box-shadow:0 4px 14px rgba(0,0,0,0.48), 0 0 0 3px ${cfg.ring};`;

  return `
    <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:pointer;">
      <div style="
        ${alertStyle}
        color:#ffffff;
        font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,sans-serif;
        font-size:10px;
        font-weight:700;
        padding:3px 8px;
        border-radius:999px;
        border:1px solid rgba(255,255,255,0.32);
        white-space:nowrap;
        letter-spacing:0.03em;
      ">
        ${cfg.short}${m.compromised ? ' !' : ''}
      </div>
      <div style="
        margin-top:3px;
        background:rgba(16,19,25,0.78);
        backdrop-filter:blur(12px);
        color:rgba(255,255,255,0.92);
        font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,sans-serif;
        font-size:10px;
        font-weight:500;
        padding:1.5px 7px;
        border-radius:999px;
        border:1px solid rgba(255,255,255,0.12);
        white-space:nowrap;
        box-shadow:0 4px 12px rgba(0,0,0,0.38);
      ">${m.label}</div>
    </div>
  `;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  scenario,
  mode,
  replayMinutes,
  engine,
  mapboxToken,
  mapStyle,
  activeTool,
  weather,
  layers,
  tacticalLines,
  markers,
  evacZones,
  ignitionPoints,
  forecast,
  corridorImpacts,
  renderTick,
  rightPanelOpen,
  hideDrawingHint,
  onIgnite,
  onWaterDrop,
  onAddLine,
  onAddMarker,
  onAddEvacZone,
  onMapboxError,
  onViewportCenterChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const windCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<UnifiedMap | null>(null);
  const domMarkersRef = useRef<Array<{ remove: () => void }>>([]);
  const mapReadyRef = useRef(false);
  const [mapReadyVersion, setMapReadyVersion] = useState(0);

  // Live drawing state
  const [draftPoints, setDraftPoints] = useState<[number, number][]>([]);
  const [cursorLngLat, setCursorLngLat] = useState<[number, number] | null>(null);
  const [hoverInfo, setHoverInfo] = useState<CellHoverInfo | null>(null);

  // Latest prop refs for map event handlers
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const draftPointsRef = useRef(draftPoints);
  draftPointsRef.current = draftPoints;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const weatherRef = useRef(weather);
  weatherRef.current = weather;
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;
  const engineRef = useRef(engine);
  engineRef.current = engine;

  const callbacksRef = useRef({
    onIgnite,
    onWaterDrop,
    onAddLine,
    onAddMarker,
    onAddEvacZone,
    onMapboxError,
    onViewportCenterChange,
  });
  callbacksRef.current = {
    onIgnite,
    onWaterDrop,
    onAddLine,
    onAddMarker,
    onAddEvacZone,
    onMapboxError,
    onViewportCenterChange,
  };

  const useMapbox = Boolean(mapboxToken && mapboxToken.trim().startsWith('pk.'));

  // Commit draft drawing (line or evacuation polygon)
  const commitDraft = useCallback(() => {
    const pts = draftPointsRef.current;
    const tool = activeToolRef.current;
    if (DRAW_LINE_TOOLS.includes(tool) && pts.length >= 2) {
      callbacksRef.current.onAddLine(tool as TacticalLine['type'], pts);
    } else if (tool === 'evac' && pts.length >= 3) {
      callbacksRef.current.onAddEvacZone([...pts, pts[0]]);
    }
    setDraftPoints([]);
  }, []);

  const cancelDraft = useCallback(() => {
    setDraftPoints([]);
  }, []);

  // Clear draft when switching tools or scenarios, and reset stale hover readout on scenario change
  useEffect(() => {
    setDraftPoints([]);
    const map = mapRef.current;
    if (map) {
      if (DRAW_LINE_TOOLS.includes(activeTool) || activeTool === 'evac') {
        map.doubleClickZoom.disable();
      } else {
        map.doubleClickZoom.enable();
      }
    }
  }, [activeTool, scenario.id]);

  useEffect(() => {
    setHoverInfo(null);
  }, [scenario.id]);

  // Keyboard shortcuts for drawing (Enter to finish, Esc to cancel)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelDraft();
      } else if (e.key === 'Enter' && draftPointsRef.current.length >= 2) {
        commitDraft();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelDraft, commitDraft]);

  // Helper to register all custom sources and layers after map style loads
  const setupMapLayers = useCallback(
    (map: UnifiedMap, isMapboxInstance: boolean) => {
      const sc = scenarioRef.current;
      const [west, south, east, north] = sc.bounds;
      const simCanvas = simCanvasRef.current!;

      // Initial render into offscreen 1280x1024 GPU shader canvas so source is never blank
      engineRef.current.renderToCanvas(simCanvas, {
        showFire: layersRef.current.fireOverlay,
        showSmoke: layersRef.current.smokePlume,
        showFuelMap: layersRef.current.fuelMap,
        weather: weatherRef.current,
        timeSec: performance.now() / 1000,
      });

      // 3D Terrain DEM when using Mapbox token
      if (isMapboxInstance) {
        const mbMap = map as mapboxgl.Map;
        if (!mbMap.getSource('mapbox-dem')) {
          mbMap.addSource('mapbox-dem', {
            type: 'raster-dem',
            url: 'mapbox://mapbox.mapbox-terrain-dem-v1',
            tileSize: 512,
            maxzoom: 14,
          });
        }
        if (layersRef.current.terrain3D) {
          mbMap.setTerrain({ source: 'mapbox-dem', exaggeration: 1.35 });
          // Sample real DEM elevation once tiles settle
          setTimeout(() => {
            if (!mapRef.current) return;
            try {
              engineRef.current.applyElevationSampler((lng, lat) => {
                const v = (mapRef.current as mapboxgl.Map).queryTerrainElevation([lng, lat]);
                return typeof v === 'number' ? v : null;
              });
            } catch {
              // Keep procedural scenario elevation if DEM not ready
            }
          }, 1600);
        } else {
          mbMap.setTerrain(null);
        }
      }

      // 1. Operational sector boundary box
      if (!map.getSource('sector-bounds')) {
        map.addSource('sector-bounds', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [west, north],
                  [east, north],
                  [east, south],
                  [west, south],
                  [west, north],
                ],
              ],
            },
          },
        });
        map.addLayer({
          id: 'sector-bounds-line',
          type: 'line',
          source: 'sector-bounds',
          paint: {
            'line-color': '#38bdf8',
            'line-width': 1.5,
            'line-opacity': 0.55,
            'line-dasharray': [4, 4],
          },
        });
      }

      // 1b. Major Evacuation Road Corridors (color-coded live: Clear -> At Risk -> Severed!)
      if (!map.getSource('evac-corridors')) {
        map.addSource('evac-corridors', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'evac-corridors-casing',
          type: 'line',
          source: 'evac-corridors',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#07090d',
            'line-width': ['match', ['get', 'status'], 'severed', 6.5, 'at-risk', 5.5, 4.2],
            'line-opacity': 0.55,
          },
        });
        map.addLayer({
          id: 'evac-corridors-line',
          type: 'line',
          source: 'evac-corridors',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': [
              'match',
              ['get', 'status'],
              'severed',
              '#ff453a',
              'at-risk',
              '#ff9f0a',
              '#7dd3fc',
            ],
            'line-width': ['match', ['get', 'status'], 'severed', 3.4, 'at-risk', 2.8, 2.0],
            'line-opacity': ['match', ['get', 'status'], 'severed', 0.95, 'at-risk', 0.88, 0.55],
          },
        });
      }

      // 1c. Seer Predictive Forecast (+1h Sky-Blue, +3h Mystical Violet, Downwind Smoke Cone)
      if (!map.getSource('seer-forecast')) {
        map.addSource('seer-forecast', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'seer-forecast-fill',
          type: 'fill',
          source: 'seer-forecast',
          paint: {
            'fill-color': [
              'match',
              ['get', 'kind'],
              '1h',
              '#38bdf8',
              '3h',
              '#a855f7',
              '#94a3b8',
            ],
            'fill-opacity': [
              'match',
              ['get', 'kind'],
              '1h',
              0.13,
              '3h',
              0.1,
              0.1,
            ],
          },
        });
        map.addLayer({
          id: 'seer-forecast-outline',
          type: 'line',
          source: 'seer-forecast',
          paint: {
            'line-color': [
              'match',
              ['get', 'kind'],
              '1h',
              '#7dd3fc',
              '3h',
              '#c084fc',
              '#cbd5e1',
            ],
            'line-width': ['match', ['get', 'kind'], '1h', 2.4, '3h', 2.2, 1.4],
            'line-dasharray': ['match', ['get', 'kind'], 'smoke-cone', ['literal', [4, 4]], ['literal', [3, 2]]],
            'line-opacity': ['match', ['get', 'kind'], 'smoke-cone', 0.45, 0.92],
          },
        });
      }

      // 2. Geo-referenced live wildfire simulation canvas source
      if (!map.getSource('fire-sim-canvas')) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (map as any).addSource('fire-sim-canvas', {
          type: 'canvas',
          canvas: simCanvas,
          coordinates: [
            [west, north],
            [east, north],
            [east, south],
            [west, south],
          ],
          animate: true,
        });
        map.addLayer({
          id: 'fire-sim-layer',
          type: 'raster',
          source: 'fire-sim-canvas',
          paint: {
            'raster-opacity': 0.92,
            'raster-resampling': 'linear',
            'raster-fade-duration': 0,
          },
        });
      }

      // 3. Historical Fire Progression Perimeters (interactive opacity for Historical Replay vs subtle reference in Test Fire)
      if (!map.getSource('historical-perimeters')) {
        map.addSource('historical-perimeters', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'historical-perimeters-fill',
          type: 'fill',
          source: 'historical-perimeters',
          paint: {
            'fill-color': ['get', 'color'],
            'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.08],
          },
        });
        map.addLayer({
          id: 'historical-perimeters-outline',
          type: 'line',
          source: 'historical-perimeters',
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['coalesce', ['get', 'lineWidth'], 2.2],
            'line-dasharray': [3, 2],
            'line-opacity': ['coalesce', ['get', 'lineOpacity'], 0.85],
          },
        });
      }

      // 4. Evacuation Zones
      if (!map.getSource('evac-zones')) {
        map.addSource('evac-zones', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'evac-zones-fill',
          type: 'fill',
          source: 'evac-zones',
          paint: {
            'fill-color': ['match', ['get', 'status'], 'order', '#ef4444', '#f59e0b'],
            'fill-opacity': 0.2,
          },
        });
        map.addLayer({
          id: 'evac-zones-outline',
          type: 'line',
          source: 'evac-zones',
          paint: {
            'line-color': ['match', ['get', 'status'], 'order', '#f87171', '#fbbf24'],
            'line-width': 2.4,
            'line-dasharray': [5, 3],
          },
        });
      }

      // 5. Engine suppression coverage rings
      if (!map.getSource('engine-rings')) {
        map.addSource('engine-rings', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'engine-rings-fill',
          type: 'fill',
          source: 'engine-rings',
          paint: {
            'fill-color': '#06b6d4',
            'fill-opacity': 0.16,
          },
        });
        map.addLayer({
          id: 'engine-rings-casing',
          type: 'line',
          source: 'engine-rings',
          paint: {
            'line-color': '#090d13',
            'line-width': 3.5,
            'line-opacity': 0.65,
          },
        });
        map.addLayer({
          id: 'engine-rings-line',
          type: 'line',
          source: 'engine-rings',
          paint: {
            'line-color': '#22d3ee',
            'line-width': 2.0,
            'line-dasharray': [3, 2],
            'line-opacity': 0.95,
          },
        });
      }

      // 6. Tactical Suppression Lines (Dozer, Handline, Retardant, Backburn)
      if (!map.getSource('tactical-lines')) {
        map.addSource('tactical-lines', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        // Dark casing for readability over bright satellite/topo maps
        map.addLayer({
          id: 'tactical-lines-casing',
          type: 'line',
          source: 'tactical-lines',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#090d13',
            'line-width': [
              'match',
              ['get', 'type'],
              'retardant',
              11,
              'dozer',
              7.5,
              'backburn',
              6.5,
              5.5,
            ],
            'line-opacity': 0.7,
          },
        });
        map.addLayer({
          id: 'tactical-lines-core',
          type: 'line',
          source: 'tactical-lines',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': [
              'match',
              ['get', 'type'],
              'dozer',
              '#facc15',
              'handline',
              '#d97706',
              'retardant',
              '#ef4444',
              'backburn',
              '#fb923c',
              '#ffffff',
            ],
            'line-width': [
              'match',
              ['get', 'type'],
              'retardant',
              7,
              'dozer',
              4.2,
              'backburn',
              3.5,
              2.8,
            ],
            'line-dasharray': [
              'match',
              ['get', 'type'],
              'dozer',
              ['literal', [2.5, 1.2]],
              'handline',
              ['literal', [1.2, 1.5]],
              'backburn',
              ['literal', [0.8, 1.2]],
              ['literal', [1, 0]],
            ],
            'line-opacity': 0.95,
          },
        });
      }

      // 7. Active Drawing Draft Preview
      if (!map.getSource('draft-preview')) {
        map.addSource('draft-preview', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'draft-preview-fill',
          type: 'fill',
          source: 'draft-preview',
          filter: ['==', '$type', 'Polygon'],
          paint: {
            'fill-color': '#f59e0b',
            'fill-opacity': 0.22,
          },
        });
        map.addLayer({
          id: 'draft-preview-line',
          type: 'line',
          source: 'draft-preview',
          paint: {
            'line-color': '#38bdf8',
            'line-width': 3,
            'line-dasharray': [2, 2],
          },
        });
        map.addLayer({
          id: 'draft-preview-pts',
          type: 'circle',
          source: 'draft-preview',
          filter: ['==', '$type', 'Point'],
          paint: {
            'circle-radius': 4.5,
            'circle-color': '#38bdf8',
            'circle-stroke-color': '#090d13',
            'circle-stroke-width': 1.5,
          },
        });
      }

      mapReadyRef.current = true;
      setMapReadyVersion((v) => v + 1);
    },
    []
  );

  // Initialize or recreate map when engine mode (Mapbox vs MapLibre) or style changes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    mapReadyRef.current = false;

    let map: UnifiedMap;
    const sc = scenarioRef.current;

    if (useMapbox) {
      mapboxgl.accessToken = mapboxToken.trim();
      const mbMap = new mapboxgl.Map({
        container,
        style: getMapboxStyleUrl(mapStyle),
        center: sc.initialCenter,
        zoom: sc.initialZoom,
        pitch: layersRef.current.terrain3D ? sc.initialPitch : 0,
        bearing: sc.initialBearing,
        antialias: true,
        attributionControl: false,
      });
      mbMap.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
      mbMap.addControl(new mapboxgl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
      mbMap.on('error', (ev) => {
        const msg = ev?.error?.message || '';
        if (msg.toLowerCase().includes('access token') || msg.toLowerCase().includes('unauthorized') || msg.includes('401')) {
          callbacksRef.current.onMapboxError?.('Mapbox rejected the access token (401 Unauthorized). Check your public pk.* token.');
        }
      });
      mbMap.on('style.load', () => setupMapLayers(mbMap, true));
      map = mbMap;
    } else {
      const mlMap = new maplibregl.Map({
        container,
        style: getFallbackStyle(mapStyle),
        center: sc.initialCenter,
        zoom: sc.initialZoom,
        pitch: 0,
        bearing: sc.initialBearing,
        attributionControl: false,
      });
      mlMap.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      mlMap.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
      mlMap.on('load', () => setupMapLayers(mlMap, false));
      map = mlMap;
    }

    // Disable double-click zoom when drawing lines/polygons
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleClick = (e: any) => {
      const lng = e.lngLat.lng as number;
      const lat = e.lngLat.lat as number;
      const tool = activeToolRef.current;

      if (tool === 'pan') return;

      if (tool === 'ignite') {
        callbacksRef.current.onIgnite(lng, lat);
      } else if (tool === 'water') {
        callbacksRef.current.onWaterDrop(lng, lat);
      } else if (MARKER_TOOLS.includes(tool)) {
        callbacksRef.current.onAddMarker(tool as TacticalMarker['type'], lng, lat);
      } else if (DRAW_LINE_TOOLS.includes(tool) || tool === 'evac') {
        setDraftPoints((prev) => [...prev, [lng, lat]]);
      }
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleDblClick = (e: any) => {
      const tool = activeToolRef.current;
      if (DRAW_LINE_TOOLS.includes(tool) || tool === 'evac') {
        e.preventDefault();
        commitDraft();
      }
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleMouseMove = (e: any) => {
      const lng = e.lngLat.lng as number;
      const lat = e.lngLat.lat as number;
      setCursorLngLat([lng, lat]);

      const eng = engineRef.current;
      const pt = eng.lngLatToGrid(lng, lat);
      if (pt) {
        const idx = pt.y * eng.width + pt.x;
        const fuelId = eng.fuelType[idx] as FuelTypeId;
        const st = eng.state[idx];
        const statusLabel =
          st === CELL_STATE.BURNING
            ? 'ACTIVE FLAME'
            : st === CELL_STATE.BURNED
              ? 'BURNED SCAR'
              : eng.retardant[idx] > 0.1
                ? 'RETARDANT COATED'
                : eng.firebreak[idx] > 0.5
                  ? 'FIREBREAK LINE'
                  : 'UNBURNED';
        setHoverInfo({
          lng,
          lat,
          fuelName: FUEL_PROPS[fuelId].name,
          elevationFt: Math.round(eng.elevation[idx] * 3.28084),
          status: statusLabel,
          insideBounds: true,
        });
      } else {
        setHoverInfo({
          lng,
          lat,
          fuelName: 'Outside Sector',
          elevationFt: 0,
          status: 'OUT OF BOUNDS',
          insideBounds: false,
        });
      }
    };

    map.on('click', handleClick);
    map.on('dblclick', handleDblClick);
    map.on('mousemove', handleMouseMove);
    map.on('moveend', () => {
      const c = map.getCenter();
      callbacksRef.current.onViewportCenterChange?.([c.lng, c.lat]);
    });

    mapRef.current = map;

    return () => {
      domMarkersRef.current.forEach((m) => m.remove());
      domMarkersRef.current = [];
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [useMapbox, mapboxToken, mapStyle, setupMapLayers, commitDraft]);

  // Fly to new scenario bounds & update canvas source coordinates when scenario changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const [west, south, east, north] = scenario.bounds;

    // Update sector bounds GeoJSON
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const boundsSrc = map.getSource('sector-bounds') as any;
    if (boundsSrc && boundsSrc.setData) {
      boundsSrc.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [west, north],
              [east, north],
              [east, south],
              [west, south],
              [west, north],
            ],
          ],
        },
      });
    }

    // Update geo-referenced canvas coordinates
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const canvasSrc = map.getSource('fire-sim-canvas') as any;
    if (canvasSrc && canvasSrc.setCoordinates) {
      canvasSrc.setCoordinates([
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ]);
    }

    map.flyTo({
      center: scenario.initialCenter,
      zoom: scenario.initialZoom,
      pitch: useMapbox && layers.terrain3D ? scenario.initialPitch : 0,
      bearing: scenario.initialBearing,
      duration: 1100,
    });

    // Re-sample Mapbox DEM elevation on new scenario
    if (useMapbox && layers.terrain3D) {
      setTimeout(() => {
        if (!mapRef.current) return;
        try {
          engineRef.current.applyElevationSampler((lng, lat) => {
            const v = (mapRef.current as mapboxgl.Map).queryTerrainElevation([lng, lat]);
            return typeof v === 'number' ? v : null;
          });
        } catch {
          // ignore
        }
      }, 1700);
    }
  }, [scenario, useMapbox, layers.terrain3D, mapReadyVersion]);

  // Toggle 3D Terrain on Mapbox live
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || !useMapbox) return;
    const mbMap = map as mapboxgl.Map;
    if (layers.terrain3D) {
      if (mbMap.getSource('mapbox-dem')) {
        mbMap.setTerrain({ source: 'mapbox-dem', exaggeration: 1.35 });
      }
      mbMap.easeTo({ pitch: Math.max(mbMap.getPitch(), 40), duration: 600 });
    } else {
      mbMap.setTerrain(null);
      mbMap.easeTo({ pitch: 0, duration: 600 });
    }
  }, [layers.terrain3D, useMapbox, mapReadyVersion]);

  // Render simulation grid via 1280x1024 WebGL wildfire shader
  useEffect(() => {
    const simCanvas = simCanvasRef.current;
    if (!simCanvas) return;
    engine.renderToCanvas(simCanvas, {
      showFire: mode === 'test-fire' && layers.fireOverlay,
      showSmoke: mode === 'test-fire' && layers.smokePlume,
      showFuelMap: layers.fuelMap,
      weather,
      timeSec: performance.now() / 1000,
    });
    mapRef.current?.triggerRepaint();
  }, [engine, mode, renderTick, weather, layers.fireOverlay, layers.smokePlume, layers.fuelMap, mapReadyVersion]);

  // Sync Historical Perimeters, Tactical Lines, Evacuation Zones & Engine Rings to GeoJSON layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    // Evacuation Road Corridors with live Clear / At-Risk / Severed color coding
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const roadSrc = map.getSource('evac-corridors') as any;
    if (roadSrc?.setData) {
      const statusMap = new Map(corridorImpacts.map((ci) => [ci.id, ci.status]));
      roadSrc.setData({
        type: 'FeatureCollection',
        features:
          scenario.evacuationCorridors && scenario.evacuationCorridors.length > 0
            ? scenario.evacuationCorridors.map((c) => ({
                type: 'Feature',
                properties: {
                  id: c.id,
                  name: c.name,
                  status: statusMap.get(c.id) ?? 'clear',
                },
                geometry: { type: 'LineString', coordinates: c.coordinates },
              }))
            : [],
      });
    }

    // Seer Predictive Forecast (+1h, +3h, and Downwind Hazardous Smoke Cone)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fcSrc = map.getSource('seer-forecast') as any;
    if (fcSrc?.setData) {
      const features: unknown[] = [];
      if (mode === 'test-fire' && layers.forecastContours && forecast) {
        if (forecast.smokeCone) {
          features.push({
            type: 'Feature',
            properties: { kind: 'smoke-cone' },
            geometry: { type: 'Polygon', coordinates: [forecast.smokeCone] },
          });
        }
        for (const ring of forecast.contours3h) {
          features.push({
            type: 'Feature',
            properties: { kind: '3h' },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        }
        for (const ring of forecast.contours1h) {
          features.push({
            type: 'Feature',
            properties: { kind: '1h' },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        }
      }
      fcSrc.setData({ type: 'FeatureCollection', features });
    }

    // Historical Perimeters — animated progression fill in Historical Replay, clean reference outline in Test Fire
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const histSrc = map.getSource('historical-perimeters') as any;
    if (histSrc?.setData) {
      const showHist = mode === 'historical-replay' || layers.historicalPerimeters;
      histSrc.setData({
        type: 'FeatureCollection',
        features: showHist
          ? scenario.historicalPerimeters.map((hp) => {
              if (mode === 'historical-replay') {
                const reached = replayMinutes >= hp.atMinutes;
                const progress = Math.max(0, Math.min(1, replayMinutes / Math.max(1, hp.atMinutes)));
                return {
                  type: 'Feature',
                  properties: {
                    id: hp.id,
                    label: hp.label,
                    color: hp.color,
                    fillOpacity: reached ? 0.28 : progress > 0.35 ? 0.08 : 0.02,
                    lineOpacity: reached ? 0.96 : 0.32,
                    lineWidth: reached ? 2.8 : 1.5,
                  },
                  geometry: { type: 'Polygon', coordinates: [hp.coordinates] },
                };
              }
              return {
                type: 'Feature',
                properties: {
                  id: hp.id,
                  label: hp.label,
                  color: hp.color,
                  fillOpacity: 0.06,
                  lineOpacity: 0.72,
                  lineWidth: 2.0,
                },
                geometry: { type: 'Polygon', coordinates: [hp.coordinates] },
              };
            })
          : [],
      });
    }

    // Tactical Lines (only in Test Fire mode)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const linesSrc = map.getSource('tactical-lines') as any;
    if (linesSrc?.setData) {
      linesSrc.setData({
        type: 'FeatureCollection',
        features:
          mode === 'test-fire' && layers.tacticalPlan
            ? tacticalLines.map((l) => ({
                type: 'Feature',
                properties: { id: l.id, type: l.type },
                geometry: { type: 'LineString', coordinates: l.coordinates },
              }))
            : [],
      });
    }

    // Evacuation Zones (only in Test Fire mode)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const evacSrc = map.getSource('evac-zones') as any;
    if (evacSrc?.setData) {
      evacSrc.setData({
        type: 'FeatureCollection',
        features:
          mode === 'test-fire' && layers.tacticalPlan
            ? evacZones.map((z) => ({
                type: 'Feature',
                properties: { id: z.id, label: z.label, status: z.status },
                geometry: { type: 'Polygon', coordinates: [z.coordinates] },
              }))
            : [],
      });
    }

    // Engine Crew defense radius rings (only in Test Fire mode)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const engSrc = map.getSource('engine-rings') as any;
    if (engSrc?.setData) {
      const avgCellM = (engine.cellMetersX + engine.cellMetersY) * 0.5;
      const ringRadiusM = avgCellM * 9.2;
      engSrc.setData({
        type: 'FeatureCollection',
        features:
          mode === 'test-fire' && layers.tacticalPlan
            ? markers
                .filter((m) => m.type === 'engine')
                .map((m) => ({
                  type: 'Feature',
                  properties: { id: m.id },
                  geometry: { type: 'Polygon', coordinates: [makeCircleRing(m.lng, m.lat, ringRadiusM)] },
                }))
            : [],
      });
    }
  }, [
    scenario,
    mode,
    replayMinutes,
    tacticalLines,
    evacZones,
    markers,
    forecast,
    corridorImpacts,
    layers.historicalPerimeters,
    layers.forecastContours,
    layers.tacticalPlan,
    engine,
    mapReadyVersion,
  ]);

  // Sync Draft Drawing Preview
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const draftSrc = map.getSource('draft-preview') as any;
    if (!draftSrc?.setData) return;

    if (draftPoints.length === 0) {
      draftSrc.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const previewCoords = cursorLngLat ? [...draftPoints, cursorLngLat] : draftPoints;
    const features: unknown[] = draftPoints.map((pt) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: pt },
    }));

    if (activeTool === 'evac' && previewCoords.length >= 3) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [[...previewCoords, previewCoords[0]]] },
      });
    } else if (previewCoords.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: previewCoords },
      });
    }

    draftSrc.setData({ type: 'FeatureCollection', features });
  }, [draftPoints, cursorLngLat, activeTool, mapReadyVersion]);

  const markerAlertKey = markers.map((m) => `${m.id}:${m.compromised ? 1 : 0}`).join('|');

  // Sync DOM Markers (ICS Markers, Ignition Origin Pins, Scenario Landmarks) — never tears down on simulation ticks!
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    domMarkersRef.current.forEach((m) => m.remove());
    domMarkersRef.current = [];

    const createMarker = (el: HTMLElement, lng: number, lat: number) => {
      if (useMapbox) {
        const m = new mapboxgl.Marker({ element: el, anchor: 'center' })
          .setLngLat([lng, lat])
          .addTo(map as mapboxgl.Map);
        domMarkersRef.current.push(m);
      } else {
        const m = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([lng, lat])
          .addTo(map as maplibregl.Map);
        domMarkersRef.current.push(m);
      }
    };

    // Scenario Landmarks
    if (layers.landmarks) {
      for (const lm of scenario.landmarks) {
        const el = document.createElement('div');
        const dotColor =
          lm.type === 'town'
            ? '#ff6b9e'
            : lm.type === 'origin'
              ? '#ff7a2f'
              : lm.type === 'river'
                ? '#64d2ff'
                : 'rgba(255,255,255,0.65)';
        el.innerHTML = `
          <div style="display:flex;align-items:center;gap:5px;background:rgba(16,19,25,0.72);border:1px solid rgba(255,255,255,0.12);padding:2.5px 8px;border-radius:999px;pointer-events:none;backdrop-filter:blur(12px);box-shadow:0 4px 12px rgba(0,0,0,0.32);">
            <span style="width:5.5px;height:5.5px;border-radius:50%;background:${dotColor};display:inline-block;flex-shrink:0;"></span>
            <span style="color:rgba(255,255,255,0.9);font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,sans-serif;font-size:10.5px;font-weight:500;white-space:nowrap;">${lm.name}</span>
          </div>
        `;
        createMarker(el, lm.lng, lm.lat);
      }
    }

    // Ignition Origin Markers (Test Fire mode only)
    if (mode === 'test-fire') {
      for (let i = 0; i < ignitionPoints.length; i++) {
        const [lng, lat] = ignitionPoints[i];
        const el = document.createElement('div');
        el.innerHTML = `
          <div style="display:flex;align-items:center;gap:4px;background:rgba(255,107,43,0.92);border:1px solid rgba(255,255,255,0.4);padding:2.5px 8px;border-radius:999px;pointer-events:none;box-shadow:0 0 18px rgba(255,107,43,0.72);">
            <span style="width:6px;height:6px;border-radius:50%;background:#fff;display:inline-block;"></span>
            <span style="color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,sans-serif;font-size:9.5px;font-weight:700;letter-spacing:0.03em;white-space:nowrap;">ORIGIN ${i + 1}</span>
          </div>
        `;
        createMarker(el, lng, lat);
      }
    }

    // Tactical ICS Markers (Test Fire mode only)
    if (mode === 'test-fire' && layers.tacticalPlan) {
      for (const m of markers) {
        const el = document.createElement('div');
        el.innerHTML = markerBadgeHtml(m);
        createMarker(el, m.lng, m.lat);
      }
    }
  }, [
    scenario.landmarks,
    mode,
    ignitionPoints,
    markers,
    markerAlertKey,
    layers.landmarks,
    layers.tacticalPlan,
    useMapbox,
    mapReadyVersion,
  ]);

  // Animated translucent Wind Flow Streamlines Overlay
  useEffect(() => {
    const canvas = windCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const particleCount = 68;
    const particles = Array.from({ length: particleCount }, () => ({
      x: Math.random() * 1400,
      y: Math.random() * 900,
      len: 18 + Math.random() * 28,
      alpha: 0.14 + Math.random() * 0.25,
      speedMult: 0.75 + Math.random() * 0.55,
    }));

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      canvas.width = parent.clientWidth;
      canvas.height = parent.clientHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (layersRef.current.windParticles && weatherRef.current.windSpeedMph > 1) {
        const bearing = mapRef.current ? mapRef.current.getBearing() : 0;
        const relFromDeg = weatherRef.current.windDirectionDeg - bearing;
        const rad = (relFromDeg * Math.PI) / 180;
        // Downwind direction on screen (y increases downward)
        const dx = -Math.sin(rad);
        const dy = Math.cos(rad);
        const baseSpeed = 0.65 + (weatherRef.current.windSpeedMph / 18) * 1.4;
        const streakScale = 0.6 + Math.min(2.4, weatherRef.current.windSpeedMph / 25);

        ctx.lineCap = 'round';
        for (const p of particles) {
          p.x += dx * baseSpeed * p.speedMult;
          p.y += dy * baseSpeed * p.speedMult;

          if (p.x < -60) p.x = canvas.width + 40;
          if (p.x > canvas.width + 60) p.x = -40;
          if (p.y < -60) p.y = canvas.height + 40;
          if (p.y > canvas.height + 60) p.y = -40;

          const tailX = p.x - dx * p.len * streakScale;
          const tailY = p.y - dy * p.len * streakScale;

          const grad = ctx.createLinearGradient(tailX, tailY, p.x, p.y);
          const isExtreme = weatherRef.current.windSpeedMph >= 40;
          const rgb = isExtreme ? '251, 191, 36' : '148, 210, 255';
          grad.addColorStop(0, `rgba(${rgb}, 0)`);
          grad.addColorStop(1, `rgba(${rgb}, ${p.alpha.toFixed(2)})`);

          ctx.strokeStyle = grad;
          ctx.lineWidth = isExtreme ? 1.8 : 1.3;
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
      }
      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const isDrawingMode = DRAW_LINE_TOOLS.includes(activeTool) || activeTool === 'evac';
  const cursorClass =
    activeTool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : 'cursor-crosshair';

  const toolInstruction: Record<TacticalTool, string> = {
    pan: '',
    ignite: 'Click map to place an ignition point',
    dozer: 'Click points to draw Dozer Line · Double-click to finish',
    handline: 'Click points to draw Handline · Double-click to finish',
    retardant: 'Click flight path for Air Retardant · Double-click to drop',
    water: 'Click active flames for Water Drop',
    backburn: 'Click points to fire a Backburn line · Double-click to ignite',
    engine: 'Click map to deploy an Engine Crew',
    icp: 'Click map to place Incident Command Post',
    safety: 'Click map to place a Safety Zone',
    helibase: 'Click map to place a Helibase',
    staging: 'Click map to place a Staging Area',
    evac: 'Click corners for Evacuation Zone · Double-click to close',
  };

  return (
    <div className={`relative w-full h-full overflow-hidden bg-[#07090d] ${cursorClass}`}>
      {/* Hidden DOM-attached 1280x1024 GPU shader canvas used as geo-referenced WebGL CanvasSource */}
      <canvas
        ref={simCanvasRef}
        width={RENDER_W}
        height={RENDER_H}
        className="hidden"
      />

      <div ref={containerRef} className="w-full h-full" />

      {/* Non-interactive Wind Particle Overlay */}
      <canvas
        ref={windCanvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full z-10"
      />

      {/* Contextual Floating Drawing Capsule (hidden while dock popover menu is open) */}
      {activeTool !== 'pan' && !hideDrawingHint && (
        <div className="pointer-events-auto absolute bottom-20 left-1/2 -translate-x-1/2 max-w-[90vw] z-20 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full glass-pill animate-glass-in">
          <span className="w-2 h-2 rounded-full bg-gradient-to-r from-[#7dd3fc] to-[#a855f7] shrink-0" />
          <span className="text-[12px] font-medium text-white/90 truncate">
            {toolInstruction[activeTool]}
          </span>
          {isDrawingMode && draftPoints.length >= (activeTool === 'evac' ? 3 : 2) && (
            <button
              onClick={commitDraft}
              className="ml-0.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#30d158] hover:bg-[#34d95e] text-[#051a0a] text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
            >
              <Check className="w-3 h-3 stroke-[2.5]" />
              Done ({draftPoints.length})
            </button>
          )}
          {isDrawingMode && draftPoints.length > 0 && (
            <button
              onClick={cancelDraft}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-white/80 text-[11px] font-medium transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Whisper-Subtle Hover Terrain Pill (positioned cleanly above dock & scale bar) */}
      {hoverInfo && hoverInfo.insideBounds && (
        <div className="pointer-events-none absolute bottom-16 left-3 z-20 hidden md:flex items-center gap-2 px-3 py-1 rounded-full glass-pill text-[11px] text-white/75 tabular-nums">
          <span className="text-white/95 font-medium">{hoverInfo.fuelName}</span>
          <span className="text-white/25">·</span>
          <span>{hoverInfo.elevationFt.toLocaleString()} ft</span>
          {hoverInfo.status !== 'UNBURNED' && (
            <>
              <span className="text-white/25">·</span>
              <span
                className={
                  hoverInfo.status === 'ACTIVE FLAME'
                    ? 'text-[#ff7a2f] font-semibold'
                    : hoverInfo.status === 'RETARDANT COATED'
                      ? 'text-[#ff453a] font-medium'
                      : 'text-white/60'
                }
              >
                {hoverInfo.status.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
              </span>
            </>
          )}
        </div>
      )}

      {/* Apple-Style Floating Zoom & Compass Pill — aligns on same bottom baseline as sheets & glides left smoothly */}
      <div
        className={`pointer-events-auto fixed bottom-22 z-20 flex flex-col rounded-2xl glass-pill overflow-hidden transition-all duration-300 ease-out ${
          rightPanelOpen ? 'right-[344px]' : 'right-4'
        }`}
      >
        <button
          onClick={() => mapRef.current?.zoomIn()}
          title="Zoom in"
          aria-label="Zoom in"
          className="w-9 h-9 flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-b border-white/[0.08]"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          onClick={() => mapRef.current?.zoomOut()}
          title="Zoom out"
          aria-label="Zoom out"
          className="w-9 h-9 flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-b border-white/[0.08]"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          onClick={() => mapRef.current?.resetNorthPitch()}
          title="Reset north & pitch"
          aria-label="Reset north"
          className="w-9 h-9 flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <Compass className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
