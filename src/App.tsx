import { useState, useRef, useEffect, useCallback } from 'react';
import { WILDFIRE_SCENARIOS } from './data/scenarios';
import { FireSimulationEngine, computePolylineFeet } from './engine/fireEngine';
import {
  EvacuationZone,
  LayerVisibility,
  MapStyleKey,
  RadioAlert,
  SimulationMetrics,
  TacticalLine,
  TacticalMarker,
  TacticalTool,
  TelemetryPoint,
  WeatherState,
  WildfireScenario,
} from './types/simulation';
import { TacticalMap } from './components/TacticalMap';
import { FloatingTopBar } from './components/FloatingTopBar';
import { FloatingDock } from './components/FloatingDock';
import { ScenarioSheet } from './components/ScenarioSheet';
import { WeatherInspectorSheet } from './components/WeatherInspectorSheet';
import { LayersPopover } from './components/LayersPopover';
import { MapboxTokenModal } from './components/MapboxTokenModal';
import { AfterActionModal } from './components/AfterActionModal';

const TOKEN_STORAGE_KEY = 'emberline_mapbox_token';
const SPEED_STEPS = [1, 2, 5, 10] as const;

type UndoEntry =
  | { kind: 'line'; id: string }
  | { kind: 'marker'; id: string }
  | { kind: 'evac'; id: string };

function getInitialToken(): string {
  const envToken = (import.meta.env.VITE_MAPBOX_TOKEN as string | undefined) || '';
  if (envToken.trim().startsWith('pk.')) return envToken.trim();
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function App() {
  const [scenario, setScenario] = useState<WildfireScenario>(WILDFIRE_SCENARIOS[0]);
  const engineRef = useRef<FireSimulationEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new FireSimulationEngine(WILDFIRE_SCENARIOS[0]);
  }
  const engine = engineRef.current;

  const [mapboxToken, setMapboxToken] = useState<string>(getInitialToken);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [mapboxError, setMapboxError] = useState<string | null>(null);
  const [debriefOpen, setDebriefOpen] = useState(false);

  // Calm progressive-disclosure floating sheets (all collapsed on initial load!)
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [dockMenuOpen, setDockMenuOpen] = useState(false);

  const [mapStyle, setMapStyle] = useState<MapStyleKey>('satellite');
  const [activeTool, setActiveTool] = useState<TacticalTool>('pan');
  const [weather, setWeather] = useState<WeatherState>({ ...WILDFIRE_SCENARIOS[0].initialWeather });
  const [autoWeatherTimeline, setAutoWeatherTimeline] = useState(true);
  const [triggeredEvents, setTriggeredEvents] = useState<Set<number>>(new Set());

  const [layers, setLayers] = useState<LayerVisibility>({
    fireOverlay: true,
    windParticles: true,
    fuelMap: false,
    historicalPerimeters: true,
    tacticalPlan: true,
    terrain3D: true,
    landmarks: true,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [simSpeed, setSimSpeed] = useState<number>(2);
  const [renderTick, setRenderTick] = useState(0);

  const [ignitionPoints, setIgnitionPoints] = useState<[number, number][]>([]);
  const [tacticalLines, setTacticalLines] = useState<TacticalLine[]>([]);
  const [markers, setMarkers] = useState<TacticalMarker[]>([]);
  const [evacZones, setEvacZones] = useState<EvacuationZone[]>([]);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [activeAlert, setActiveAlert] = useState<RadioAlert | null>(null);
  const [history, setHistory] = useState<TelemetryPoint[]>([]);

  const [metrics, setMetrics] = useState<SimulationMetrics>(() =>
    engine.computeMetrics(WILDFIRE_SCENARIOS[0].initialWeather, [], [])
  );

  // Latest refs for animation loop
  const weatherRef = useRef(weather);
  weatherRef.current = weather;
  const markersRef = useRef(markers);
  markersRef.current = markers;
  const evacZonesRef = useRef(evacZones);
  evacZonesRef.current = evacZones;
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;
  const autoWeatherRef = useRef(autoWeatherTimeline);
  autoWeatherRef.current = autoWeatherTimeline;
  const triggeredEventsRef = useRef(triggeredEvents);
  triggeredEventsRef.current = triggeredEvents;
  const simSpeedRef = useRef(simSpeed);
  simSpeedRef.current = simSpeed;
  const lastHistoryMinRef = useRef(-10);

  const pushAlert = useCallback(
    (title: string, message: string, severity: RadioAlert['severity'], simMin?: number) => {
      setActiveAlert({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        simMinutes: simMin ?? engine.simMinutes,
        title,
        message,
        severity,
      });
    },
    [engine]
  );

  // Auto-fade non-critical toast notifications after 5.5s so the map stays serene
  useEffect(() => {
    if (!activeAlert || activeAlert.severity === 'critical') return;
    const timer = setTimeout(() => {
      setActiveAlert((curr) => (curr?.id === activeAlert.id ? null : curr));
    }, 5500);
    return () => clearTimeout(timer);
  }, [activeAlert]);

  const refreshMetricsAndCanvas = useCallback(
    (forceHistory = false) => {
      const m = engine.computeMetrics(weatherRef.current, markersRef.current, evacZonesRef.current);
      setMetrics(m);
      setRenderTick((t) => t + 1);

      if (forceHistory || engine.simMinutes - lastHistoryMinRef.current >= 4) {
        lastHistoryMinRef.current = engine.simMinutes;
        setHistory((prev) => [
          ...prev,
          {
            simMinutes: engine.simMinutes,
            acresBurned: m.acresBurned,
            activeFrontCells: m.activeFlameAcres,
          },
        ]);
      }
    },
    [engine]
  );

  const processWeatherTimeline = useCallback(
    (currentMinutes: number) => {
      if (!autoWeatherRef.current) return;
      const sc = scenarioRef.current;
      let changed = false;
      const nextTriggered = new Set(triggeredEventsRef.current);

      sc.weatherTimeline.forEach((ev, idx) => {
        if (!nextTriggered.has(idx) && currentMinutes >= ev.atMinutes) {
          nextTriggered.add(idx);
          changed = true;
          setWeather((prev) => {
            const updated = { ...prev, ...ev.changes };
            weatherRef.current = updated;
            return updated;
          });
          pushAlert(ev.title, ev.description, ev.severity, ev.atMinutes);
        }
      });

      if (changed) {
        triggeredEventsRef.current = nextTriggered;
        setTriggeredEvents(nextTriggered);
      }
    },
    [pushAlert]
  );

  // Main simulation loop
  useEffect(() => {
    if (!isPlaying) return;

    let animId = 0;
    let lastFrameTime = performance.now();
    let uiAccum = 0;

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      const dtSimMinutes = dtSec * 1.5 * simSpeedRef.current;
      const substeps = simSpeedRef.current >= 5 ? 3 : 1;
      const subDt = dtSimMinutes / substeps;
      for (let s = 0; s < substeps; s++) {
        engine.step(subDt, weatherRef.current, markersRef.current);
      }

      processWeatherTimeline(engine.simMinutes);

      uiAccum += dtSec;
      if (uiAccum >= 0.12) {
        uiAccum = 0;
        refreshMetricsAndCanvas(false);
      } else {
        setRenderTick((t) => t + 1);
      }

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, engine, processWeatherTimeline, refreshMetricsAndCanvas]);

  const handleSelectScenario = useCallback(
    (sc: WildfireScenario) => {
      setIsPlaying(false);
      setScenario(sc);
      engine.loadScenario(sc);

      const initW = { ...sc.initialWeather };
      setWeather(initW);
      weatherRef.current = initW;

      setIgnitionPoints([]);
      setTacticalLines([]);
      setMarkers([]);
      setEvacZones([]);
      setUndoStack([]);
      setTriggeredEvents(new Set());
      triggeredEventsRef.current = new Set();
      setHistory([]);
      lastHistoryMinRef.current = -10;
      setActiveAlert(null);
      setActiveTool('pan');
      setMetrics(engine.computeMetrics(initW, [], []));
      setRenderTick((t) => t + 1);
    },
    [engine]
  );

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    engine.resetGrid();
    engine.rebuildTacticalLines(tacticalLines);

    const initW = { ...scenario.initialWeather };
    setWeather(initW);
    weatherRef.current = initW;
    setIgnitionPoints([]);
    setTriggeredEvents(new Set());
    triggeredEventsRef.current = new Set();
    setHistory([]);
    lastHistoryMinRef.current = -10;
    pushAlert(
      'Simulation Reset',
      tacticalLines.length > 0 ? 'Drawn containment plan preserved for re-testing.' : 'Restored to T+00:00.',
      'info',
      0
    );
    refreshMetricsAndCanvas(true);
  }, [engine, tacticalLines, scenario, pushAlert, refreshMetricsAndCanvas]);

  const handleIgnite = useCallback(
    (lng: number, lat: number) => {
      const ok = engine.igniteAt(lng, lat, 2, false);
      if (!ok) {
        pushAlert('Outside Burnable Fuel', 'Click inside the dashed sector on vegetation or WUI.', 'warning');
        return;
      }
      setIgnitionPoints((prev) => [...prev, [lng, lat]]);
      pushAlert('Ignition Point Active', `${lat.toFixed(3)}°N, ${Math.abs(lng).toFixed(3)}°W`, 'warning');
      refreshMetricsAndCanvas(true);
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleIgniteOrigin = useCallback(() => {
    const [lng, lat] = scenario.defaultIgnition;
    engine.igniteAt(lng, lat, 2, false);
    setIgnitionPoints((prev) => [...prev, [lng, lat]]);
    pushAlert(`${scenario.name} Ignited`, 'Monitor wind direction and deploy containment lines.', 'warning');
    setIsPlaying(true);
    refreshMetricsAndCanvas(true);
  }, [engine, scenario, pushAlert, refreshMetricsAndCanvas]);

  const handleWaterDrop = useCallback(
    (lng: number, lat: number) => {
      const ok = engine.applyWaterDrop(lng, lat, 4);
      if (ok) {
        pushAlert('Water Drop Delivered', 'Flames cooled and local moisture increased.', 'info');
        refreshMetricsAndCanvas(false);
      }
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleAddLine = useCallback(
    (type: TacticalLine['type'], coords: [number, number][]) => {
      const lengthFeet = computePolylineFeet(coords);
      const newLine: TacticalLine = {
        id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        coordinates: coords,
        createdAtSimMin: engine.simMinutes,
        lengthFeet,
      };
      engine.applyTacticalLine(newLine);
      setTacticalLines((prev) => [...prev, newLine]);
      setUndoStack((prev) => [...prev, { kind: 'line', id: newLine.id }]);

      const titles: Record<TacticalLine['type'], string> = {
        dozer: 'Dozer Line Built',
        handline: 'Handline Cut',
        retardant: 'Air Retardant Dropped',
        backburn: 'Backburn Lit',
      };
      pushAlert(titles[type], `${Math.round(lengthFeet).toLocaleString()} ft`, 'info');
      refreshMetricsAndCanvas(false);
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleAddMarker = useCallback(
    (type: TacticalMarker['type'], lng: number, lat: number) => {
      const count = markersRef.current.filter((m) => m.type === type).length + 1;
      const labels: Record<TacticalMarker['type'], string> = {
        engine: `Engine ${count}`,
        icp: `ICP ${count}`,
        safety: `Safety Zone ${count}`,
        helibase: `Helibase ${count}`,
        staging: `Staging ${count}`,
      };
      const newMarker: TacticalMarker = {
        id: `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        lng,
        lat,
        label: labels[type],
        createdAtSimMin: engine.simMinutes,
      };
      setMarkers((prev) => [...prev, newMarker]);
      setUndoStack((prev) => [...prev, { kind: 'marker', id: newMarker.id }]);
      pushAlert(`${labels[type]} Deployed`, 'Active on tactical map.', 'info');
      refreshMetricsAndCanvas(false);
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleAddEvacZone = useCallback(
    (coords: [number, number][]) => {
      const count = evacZonesRef.current.length + 1;
      const zone: EvacuationZone = {
        id: `evac-${Date.now()}`,
        label: `Evac Zone ${count}`,
        status: 'order',
        coordinates: coords,
        createdAtSimMin: engine.simMinutes,
      };
      setEvacZones((prev) => [...prev, zone]);
      setUndoStack((prev) => [...prev, { kind: 'evac', id: zone.id }]);
      pushAlert('Evacuation Zone Set', zone.label, 'warning');
      refreshMetricsAndCanvas(false);
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleStepForward = useCallback(() => {
    for (let i = 0; i < 5; i++) {
      engine.step(1.0, weatherRef.current, markersRef.current);
    }
    processWeatherTimeline(engine.simMinutes);
    refreshMetricsAndCanvas(true);
  }, [engine, processWeatherTimeline, refreshMetricsAndCanvas]);

  const handleRemoveLine = useCallback(
    (id: string) => {
      setTacticalLines((prev) => {
        const next = prev.filter((l) => l.id !== id);
        engine.rebuildTacticalLines(next);
        return next;
      });
      refreshMetricsAndCanvas(false);
    },
    [engine, refreshMetricsAndCanvas]
  );

  const handleRemoveMarker = useCallback(
    (id: string) => {
      setMarkers((prev) => prev.filter((m) => m.id !== id));
      refreshMetricsAndCanvas(false);
    },
    [refreshMetricsAndCanvas]
  );

  const handleRemoveEvacZone = useCallback(
    (id: string) => {
      setEvacZones((prev) => prev.filter((z) => z.id !== id));
      refreshMetricsAndCanvas(false);
    },
    [refreshMetricsAndCanvas]
  );

  const handleUndo = useCallback(() => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));
    if (last.kind === 'line') handleRemoveLine(last.id);
    else if (last.kind === 'marker') handleRemoveMarker(last.id);
    else if (last.kind === 'evac') handleRemoveEvacZone(last.id);
  }, [undoStack, handleRemoveLine, handleRemoveMarker, handleRemoveEvacZone]);

  const handleClearTactics = useCallback(() => {
    setTacticalLines([]);
    setMarkers([]);
    setEvacZones([]);
    setUndoStack([]);
    engine.rebuildTacticalLines([]);
    refreshMetricsAndCanvas(false);
  }, [engine, refreshMetricsAndCanvas]);

  const handleChangeWeather = useCallback((patch: Partial<WeatherState>) => {
    setWeather((prev) => {
      const next = { ...prev, ...patch };
      weatherRef.current = next;
      return next;
    });
  }, []);

  const handleCycleSpeed = useCallback(() => {
    setSimSpeed((curr) => {
      const idx = SPEED_STEPS.indexOf(curr as (typeof SPEED_STEPS)[number]);
      return SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    });
  }, []);

  const handleSaveToken = useCallback((token: string) => {
    setMapboxError(null);
    setMapboxToken(token);
    try {
      if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
      else localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleExportPlan = useCallback(() => {
    const payload = {
      app: 'Emberline Wildfire Simulation & Tactical Command',
      exportedAt: new Date().toISOString(),
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      simMinutes: engine.simMinutes,
      weather,
      ignitionPoints,
      tacticalLines,
      markers,
      evacZones,
      metrics,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `emberline-plan-${scenario.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushAlert('Plan Exported', `emberline-plan-${scenario.id}.json`, 'info');
  }, [scenario, engine.simMinutes, weather, ignitionPoints, tacticalLines, markers, evacZones, metrics, pushAlert]);

  const handleMapboxError = useCallback((msg: string) => {
    setMapboxError(msg);
    setTokenModalOpen(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && ignitionPoints.length > 0) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ignitionPoints.length]);

  const hasMapboxToken = Boolean(mapboxToken && mapboxToken.trim().startsWith('pk.'));
  const planCount = tacticalLines.length + markers.length + evacZones.length;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090d] text-white">
      {/* Full-Bleed Edge-to-Edge Spatial Map */}
      <div className="fixed inset-0 z-0">
        <TacticalMap
          scenario={scenario}
          engine={engine}
          mapboxToken={mapboxToken}
          mapStyle={mapStyle}
          activeTool={activeTool}
          weather={weather}
          layers={layers}
          tacticalLines={tacticalLines}
          markers={markers}
          evacZones={evacZones}
          ignitionPoints={ignitionPoints}
          renderTick={renderTick}
          rightPanelOpen={inspectorOpen || layersOpen}
          hideDrawingHint={dockMenuOpen}
          onIgnite={handleIgnite}
          onWaterDrop={handleWaterDrop}
          onAddLine={handleAddLine}
          onAddMarker={handleAddMarker}
          onAddEvacZone={handleAddEvacZone}
          onMapboxError={handleMapboxError}
        />
      </div>

      {/* Minimal Floating Top Glass Capsules */}
      <FloatingTopBar
        scenario={scenario}
        weather={weather}
        metrics={metrics}
        scenarioOpen={scenarioOpen}
        inspectorOpen={inspectorOpen}
        onToggleScenario={() => setScenarioOpen((v) => !v)}
        onToggleInspector={() => {
          setLayersOpen(false);
          setInspectorOpen((v) => !v);
        }}
        onOpenDebrief={() => setDebriefOpen(true)}
        activeAlert={activeAlert}
        onDismissAlert={() => setActiveAlert(null)}
      />

      {/* On-Demand Floating Glass Sheets */}
      <ScenarioSheet
        isOpen={scenarioOpen}
        scenarios={WILDFIRE_SCENARIOS}
        activeScenario={scenario}
        simMinutes={metrics.simMinutes}
        triggeredEventIndices={triggeredEvents}
        onSelectScenario={handleSelectScenario}
        onOpenDebrief={() => setDebriefOpen(true)}
        onClose={() => setScenarioOpen(false)}
      />

      <WeatherInspectorSheet
        isOpen={inspectorOpen}
        weather={weather}
        onChangeWeather={handleChangeWeather}
        autoWeatherTimeline={autoWeatherTimeline}
        onToggleAutoWeather={() => setAutoWeatherTimeline((v) => !v)}
        metrics={metrics}
        history={history}
        scenario={scenario}
        onClose={() => setInspectorOpen(false)}
      />

      <LayersPopover
        isOpen={layersOpen}
        mapStyle={mapStyle}
        onChangeMapStyle={setMapStyle}
        layers={layers}
        onToggleLayer={(key) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
        hasMapboxToken={hasMapboxToken}
        tacticalLines={tacticalLines}
        markers={markers}
        evacZones={evacZones}
        onRemoveLine={handleRemoveLine}
        onRemoveMarker={handleRemoveMarker}
        onRemoveEvacZone={handleRemoveEvacZone}
        onClearTactics={handleClearTactics}
        onExportPlan={handleExportPlan}
        onOpenTokenModal={() => setTokenModalOpen(true)}
        onClose={() => setLayersOpen(false)}
      />

      {/* Apple-Style Floating Bottom Dock */}
      <FloatingDock
        isPlaying={isPlaying}
        hasIgnition={ignitionPoints.length > 0}
        simMinutes={metrics.simMinutes}
        simSpeed={simSpeed}
        activeTool={activeTool}
        canUndo={undoStack.length > 0}
        layersOpen={layersOpen}
        planCount={planCount}
        onIgniteOrigin={handleIgniteOrigin}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onStepForward={handleStepForward}
        onReset={handleReset}
        onCycleSpeed={handleCycleSpeed}
        onSelectTool={setActiveTool}
        onUndo={handleUndo}
        onToggleLayers={() => {
          setInspectorOpen(false);
          setLayersOpen((v) => !v);
        }}
        onMenuOpenChange={setDockMenuOpen}
      />

      {/* Modals */}
      <MapboxTokenModal
        isOpen={tokenModalOpen}
        currentToken={mapboxToken}
        errorMsg={mapboxError}
        onSaveToken={handleSaveToken}
        onClose={() => setTokenModalOpen(false)}
      />

      <AfterActionModal
        isOpen={debriefOpen}
        onClose={() => setDebriefOpen(false)}
        scenario={scenario}
        metrics={metrics}
        markers={markers}
        evacZones={evacZones}
      />
    </div>
  );
}

export default App;
