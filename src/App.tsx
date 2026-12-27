import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { WILDFIRE_SCENARIOS } from './data/scenarios';
import { FireSimulationEngine, computePolylineFeet } from './engine/fireEngine';
import {
  EvacuationZone,
  ForecastResult,
  LayerVisibility,
  MapStyleKey,
  RadioAlert,
  SimulationMetrics,
  SimulationMode,
  TacticalLine,
  TacticalMarker,
  TacticalTool,
  TelemetryPoint,
  WeatherState,
  WildfireScenario,
} from './types/simulation';
import { computeSecondOrderStatus, runSeerForecast } from './engine/forecastEngine';
import { TacticalMap } from './components/TacticalMap';
import { FloatingTopBar } from './components/FloatingTopBar';
import { FloatingDock } from './components/FloatingDock';
import { ScenarioSheet } from './components/ScenarioSheet';
import { WeatherInspectorSheet } from './components/WeatherInspectorSheet';
import { LayersPopover } from './components/LayersPopover';
import { MapboxTokenModal } from './components/MapboxTokenModal';
import { AfterActionModal } from './components/AfterActionModal';
import { LocationSearchModal } from './components/LocationSearchModal';
import { buildRealWorldScenario, fetchLiveWeatherForecast } from './services/realWorldData';

const TOKEN_STORAGE_KEY = 'seer_mapbox_token';
const SPEED_STEPS = [1, 2, 5, 10] as const;

// Boot into an interactive Test Fire basin by default so tools are immediately live
const DEFAULT_SCENARIO =
  WILDFIRE_SCENARIOS.find((s) => !s.isHistorical) ?? WILDFIRE_SCENARIOS[0];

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

/** Compute exact historical weather state at any minute along a historical replay timeline */
function computeHistoricalWeatherAt(sc: WildfireScenario, minutes: number): {
  weather: WeatherState;
  triggered: Set<number>;
  latestEventIndex: number;
} {
  let w: WeatherState = { ...sc.initialWeather };
  const triggered = new Set<number>();
  let latestEventIndex = -1;
  sc.weatherTimeline.forEach((ev, idx) => {
    if (minutes >= ev.atMinutes) {
      w = { ...w, ...ev.changes };
      triggered.add(idx);
      latestEventIndex = idx;
    }
  });
  return { weather: w, triggered, latestEventIndex };
}

/** Interpolate historical acres burned for smooth Historical Replay scrubber */
function computeHistoricalAcresAt(sc: WildfireScenario, minutes: number): number {
  if (minutes <= 0 || sc.historicalPerimeters.length === 0) return 0;
  const pts = [
    { atMinutes: 0, acres: 0 },
    ...sc.historicalPerimeters.map((p) => ({ atMinutes: p.atMinutes, acres: p.acres })),
  ].sort((a, b) => a.atMinutes - b.atMinutes);

  if (minutes >= pts[pts.length - 1].atMinutes) return pts[pts.length - 1].acres;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (minutes >= a.atMinutes && minutes <= b.atMinutes) {
      const t = (minutes - a.atMinutes) / Math.max(1, b.atMinutes - a.atMinutes);
      return Math.round(a.acres + (b.acres - a.acres) * t);
    }
  }
  return 0;
}

export function App() {
  const [scenario, setScenario] = useState<WildfireScenario>(DEFAULT_SCENARIO);
  const [mode, setMode] = useState<SimulationMode>('test-fire');
  const [replayMinutes, setReplayMinutes] = useState(0);

  const engineRef = useRef<FireSimulationEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new FireSimulationEngine(DEFAULT_SCENARIO);
  }
  const engine = engineRef.current;

  const [mapboxToken, setMapboxToken] = useState<string>(getInitialToken);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [mapboxError, setMapboxError] = useState<string | null>(null);
  const [debriefOpen, setDebriefOpen] = useState(false);

  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [dockMenuOpen, setDockMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isLoadingLocation, setIsLoadingLocation] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [isSyncingWeather, setIsSyncingWeather] = useState(false);
  const [viewportCenter, setViewportCenter] = useState<[number, number]>(
    DEFAULT_SCENARIO.initialCenter
  );

  const [mapStyle, setMapStyle] = useState<MapStyleKey>('satellite');
  const [activeTool, setActiveTool] = useState<TacticalTool>('pan');
  const [weather, setWeather] = useState<WeatherState>({ ...DEFAULT_SCENARIO.initialWeather });
  const [autoWeatherTimeline, setAutoWeatherTimeline] = useState(true);
  const [triggeredEvents, setTriggeredEvents] = useState<Set<number>>(new Set());

  const [layers, setLayers] = useState<LayerVisibility>({
    fireOverlay: true,
    smokePlume: true,
    forecastContours: false,
    windParticles: true,
    fuelMap: false,
    historicalPerimeters: true,
    tacticalPlan: true,
    terrain3D: true,
    landmarks: true,
  });

  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const lastForecastMinRef = useRef(-99);
  const hydrantPressureRef = useRef(100);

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
    engine.computeMetrics(DEFAULT_SCENARIO.initialWeather, [], [])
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
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const autoWeatherRef = useRef(autoWeatherTimeline);
  autoWeatherRef.current = autoWeatherTimeline;
  const triggeredEventsRef = useRef(triggeredEvents);
  triggeredEventsRef.current = triggeredEvents;
  const simSpeedRef = useRef(simSpeed);
  simSpeedRef.current = simSpeed;
  const lastHistoryMinRef = useRef(-10);
  const lastReplayEventRef = useRef(-1);

  const replayMaxMinutes = useMemo(() => {
    if (scenario.historicalPerimeters.length === 0) return 360;
    return Math.max(
      240,
      ...scenario.historicalPerimeters.map((p) => p.atMinutes)
    );
  }, [scenario]);

  const secondOrder = useMemo(
    () => computeSecondOrderStatus(engine, weather, metrics, markers, forecast),
    [engine, weather, metrics, markers, forecast]
  );
  hydrantPressureRef.current = secondOrder.hydrantPressurePct;

  const recomputeForecast = useCallback(() => {
    if (modeRef.current !== 'test-fire') {
      setForecast(null);
      return;
    }
    const hasTactics =
      engine.dozerFeetBuilt > 0 ||
      engine.handlineFeetBuilt > 0 ||
      engine.retardantDrops > 0 ||
      markersRef.current.some((m) => m.type === 'engine');
    const res = runSeerForecast(
      engine,
      weatherRef.current,
      markersRef.current,
      hasTactics,
      autoWeatherRef.current
    );
    lastForecastMinRef.current = engine.simMinutes;
    setForecast(res);
  }, [engine]);

  // Automatically refresh Seer Forecast whenever toggled on, tactics/weather/scenario change, or inspector opens
  useEffect(() => {
    if (mode === 'test-fire' && (layers.forecastContours || inspectorOpen)) {
      recomputeForecast();
    }
  }, [
    mode,
    layers.forecastContours,
    inspectorOpen,
    scenario,
    weather,
    tacticalLines,
    markers,
    ignitionPoints.length,
    autoWeatherTimeline,
    recomputeForecast,
  ]);

  const replayAcres = useMemo(
    () => (mode === 'historical-replay' ? computeHistoricalAcresAt(scenario, replayMinutes) : 0),
    [mode, scenario, replayMinutes]
  );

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

  // Auto-fade non-critical toast notifications after 5.5s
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

  // Scrub Historical Replay Timeline
  const applyReplayTime = useCallback(
    (targetMinutes: number) => {
      const clamped = Math.max(0, Math.min(replayMaxMinutes, targetMinutes));
      setReplayMinutes(clamped);
      const { weather: histW, triggered, latestEventIndex } = computeHistoricalWeatherAt(
        scenarioRef.current,
        clamped
      );
      setWeather(histW);
      weatherRef.current = histW;
      setTriggeredEvents(triggered);
      triggeredEventsRef.current = triggered;

      if (latestEventIndex !== lastReplayEventRef.current && latestEventIndex >= 0) {
        lastReplayEventRef.current = latestEventIndex;
        const ev = scenarioRef.current.weatherTimeline[latestEventIndex];
        pushAlert(ev.title, ev.description, ev.severity, ev.atMinutes);
      } else if (latestEventIndex < 0) {
        lastReplayEventRef.current = -1;
      }
    },
    [replayMaxMinutes, pushAlert]
  );

  // Main Animation Loop (handles BOTH Historical Replay and Live Test Fire)
  useEffect(() => {
    if (!isPlaying) return;

    let animId = 0;
    let lastFrameTime = performance.now();
    let uiAccum = 0;

    if (mode === 'historical-replay') {
      let currentReplay = replayMinutes;
      const tickReplay = (now: number) => {
        const dtSec = Math.min(0.1, (now - lastFrameTime) / 1000);
        lastFrameTime = now;
        currentReplay += dtSec * 18; // ~20 seconds for full 6-hour historical replay
        if (currentReplay >= replayMaxMinutes) {
          applyReplayTime(replayMaxMinutes);
          setIsPlaying(false);
          return;
        }
        applyReplayTime(currentReplay);
        animId = requestAnimationFrame(tickReplay);
      };
      animId = requestAnimationFrame(tickReplay);
      return () => cancelAnimationFrame(animId);
    }

    const tickSim = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      const dtSimMinutes = dtSec * 1.5 * simSpeedRef.current;
      const substeps = simSpeedRef.current >= 5 ? 3 : 1;
      const subDt = dtSimMinutes / substeps;
      for (let s = 0; s < substeps; s++) {
        engine.step(subDt, weatherRef.current, markersRef.current, hydrantPressureRef.current);
      }

      processWeatherTimeline(engine.simMinutes);

      uiAccum += dtSec;
      if (uiAccum >= 0.12) {
        uiAccum = 0;
        refreshMetricsAndCanvas(false);
        if (
          (layers.forecastContours || inspectorOpen) &&
          engine.simMinutes - lastForecastMinRef.current >= 14
        ) {
          recomputeForecast();
        }
      } else {
        setRenderTick((t) => t + 1);
      }

      animId = requestAnimationFrame(tickSim);
    };

    animId = requestAnimationFrame(tickSim);
    return () => cancelAnimationFrame(animId);
  }, [
    isPlaying,
    mode,
    engine,
    replayMaxMinutes,
    layers.forecastContours,
    inspectorOpen,
    applyReplayTime,
    processWeatherTimeline,
    refreshMetricsAndCanvas,
    recomputeForecast,
  ]);

  const handleSelectScenario = useCallback(
    (sc: WildfireScenario, targetMode: SimulationMode) => {
      const resolvedMode: SimulationMode = sc.isHistorical ? targetMode : 'test-fire';
      setIsPlaying(false);
      setScenario(sc);
      setMode(resolvedMode);
      modeRef.current = resolvedMode;
      engine.loadScenario(sc);

      const initW = { ...sc.initialWeather };
      setWeather(initW);
      weatherRef.current = initW;

      setReplayMinutes(0);
      lastReplayEventRef.current = -1;
      setIgnitionPoints([]);
      setTacticalLines([]);
      setMarkers([]);
      setEvacZones([]);
      setUndoStack([]);
      setTriggeredEvents(new Set());
      triggeredEventsRef.current = new Set();
      setHistory([]);
      lastHistoryMinRef.current = -10;
      setActiveTool('pan');
      setMetrics(engine.computeMetrics(initW, [], []));
      setRenderTick((t) => t + 1);

      if (resolvedMode === 'historical-replay') {
        pushAlert(
          `${sc.name} Replay`,
          'Press Play or scrub the timeline to review historical fire progression.',
          'info',
          0
        );
      } else {
        pushAlert(
          `${sc.name} — Test Fire`,
          'Place containment tools or press Ignite to run an interactive fire.',
          'info',
          0
        );
      }
    },
    [engine, pushAlert]
  );

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    if (modeRef.current === 'historical-replay') {
      applyReplayTime(0);
      setActiveAlert(null);
      return;
    }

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
      'Test Fire Reset',
      tacticalLines.length > 0 ? 'Drawn containment plan preserved for re-testing.' : 'Restored to T+00:00.',
      'info',
      0
    );
    refreshMetricsAndCanvas(true);
  }, [engine, tacticalLines, scenario, applyReplayTime, pushAlert, refreshMetricsAndCanvas]);

  const handleIgnite = useCallback(
    (lng: number, lat: number) => {
      if (modeRef.current !== 'test-fire') return;
      const ok = engine.igniteAt(lng, lat, 3, false);
      if (!ok) {
        pushAlert('Outside Burnable Fuel', 'Click inside the dashed sector on vegetation or WUI.', 'warning');
        return;
      }
      setIgnitionPoints((prev) => [...prev, [lng, lat]]);
      pushAlert('Test Fire Ignited', `${lat.toFixed(3)}°N, ${Math.abs(lng).toFixed(3)}°W`, 'warning');
      setIsPlaying(true);
      refreshMetricsAndCanvas(true);
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleIgniteOrigin = useCallback(() => {
    if (modeRef.current !== 'test-fire') return;
    const [lng, lat] = scenario.defaultIgnition;
    engine.igniteAt(lng, lat, 3, false);
    setIgnitionPoints((prev) => [...prev, [lng, lat]]);
    pushAlert(`${scenario.name} Ignited`, 'Deploy containment lines, aerial drops, or crews to stop spread.', 'warning');
    setIsPlaying(true);
    refreshMetricsAndCanvas(true);
  }, [engine, scenario, pushAlert, refreshMetricsAndCanvas]);

  const handleWaterDrop = useCallback(
    (lng: number, lat: number) => {
      if (modeRef.current !== 'test-fire') return;
      const ok = engine.applyWaterDrop(lng, lat, 8.5);
      if (ok) {
        pushAlert('Water Drop Delivered', 'Active flames cooled and local fuel moistened.', 'info');
        refreshMetricsAndCanvas(false);
      }
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleAddLine = useCallback(
    (type: TacticalLine['type'], coords: [number, number][]) => {
      if (modeRef.current !== 'test-fire') return;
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
      if (modeRef.current !== 'test-fire') return;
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
      pushAlert(`${labels[type]} Deployed`, 'Actively responding on tactical map.', 'info');
      refreshMetricsAndCanvas(false);
    },
    [engine, pushAlert, refreshMetricsAndCanvas]
  );

  const handleAddEvacZone = useCallback(
    (coords: [number, number][]) => {
      if (modeRef.current !== 'test-fire') return;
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
      engine.step(1.0, weatherRef.current, markersRef.current, hydrantPressureRef.current);
    }
    processWeatherTimeline(engine.simMinutes);
    refreshMetricsAndCanvas(true);
    if (layers.forecastContours || inspectorOpen) recomputeForecast();
  }, [engine, layers.forecastContours, inspectorOpen, processWeatherTimeline, refreshMetricsAndCanvas, recomputeForecast]);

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
      app: 'seer — Wildfire Simulation & Tactical Command',
      exportedAt: new Date().toISOString(),
      mode,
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
    a.download = `seer-plan-${scenario.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushAlert('Plan Exported', `seer-plan-${scenario.id}.json`, 'info');
  }, [mode, scenario, engine.simMinutes, weather, ignitionPoints, tacticalLines, markers, evacZones, metrics, pushAlert]);

  const handleMapboxError = useCallback((msg: string) => {
    setMapboxError(msg);
    setTokenModalOpen(true);
  }, []);

  // Load any real-world location on Earth with live Open-Meteo weather + elevation + OSM roads/landcover
  const handleSelectRealLocation = useCallback(
    async (loc: { name: string; subtitle: string; lng: number; lat: number }) => {
      setIsLoadingLocation(true);
      setLoadingLabel(loc.name);
      try {
        const dynamicScenario = await buildRealWorldScenario(loc);
        handleSelectScenario(dynamicScenario, 'test-fire');
        setSearchOpen(false);
        pushAlert(
          `${dynamicScenario.name} Ready`,
          dynamicScenario.liveWeatherMeta
            ? `Live Open-Meteo weather (${dynamicScenario.initialWeather.windSpeedMph} mph, ${dynamicScenario.initialWeather.humidityPct}% RH) & real terrain loaded.`
            : 'Real-world sector loaded. Press Ignite or drop a Spark anywhere.',
          'info',
          0
        );
      } finally {
        setIsLoadingLocation(false);
        setLoadingLabel(null);
      }
    },
    [handleSelectScenario, pushAlert]
  );

  // Sync live real-world Open-Meteo weather onto the active scenario coordinates
  const handleSyncLiveWeather = useCallback(async () => {
    setIsSyncingWeather(true);
    try {
      const [lng, lat] = scenarioRef.current.initialCenter;
      const live = await fetchLiveWeatherForecast(lng, lat);
      if (!live) {
        pushAlert('Weather Sync Failed', 'Could not reach Open-Meteo right now.', 'warning');
        return;
      }
      setWeather(live.weather);
      weatherRef.current = live.weather;
      setScenario((prev) => ({
        ...prev,
        initialWeather: live.weather,
        weatherTimeline: prev.isHistorical ? prev.weatherTimeline : live.timeline,
        liveWeatherMeta: live.meta,
      }));
      pushAlert(
        'Live Weather Synced',
        `${live.weather.temperatureF}°F · ${live.weather.humidityPct}% RH · ${live.weather.windSpeedMph} mph (gusts ${live.meta.windGustMph} mph)`,
        'info'
      );
      refreshMetricsAndCanvas(false);
    } finally {
      setIsSyncingWeather(false);
    }
  }, [pushAlert, refreshMetricsAndCanvas]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && (modeRef.current === 'historical-replay' || ignitionPoints.length > 0)) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ignitionPoints.length]);

  const hasMapboxToken = Boolean(mapboxToken && mapboxToken.trim().startsWith('pk.'));
  const planCount = tacticalLines.length + markers.length + evacZones.length;
  const activeSimMinutes = mode === 'historical-replay' ? replayMinutes : metrics.simMinutes;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090d] text-white">
      {/* Full-Bleed Edge-to-Edge Spatial Map */}
      <div className="fixed inset-0 z-0">
        <TacticalMap
          scenario={scenario}
          mode={mode}
          replayMinutes={replayMinutes}
          engine={engine}
          mapboxToken={mapboxToken}
          mapStyle={mapStyle}
          activeTool={mode === 'historical-replay' ? 'pan' : activeTool}
          weather={weather}
          layers={layers}
          tacticalLines={tacticalLines}
          markers={markers}
          evacZones={evacZones}
          ignitionPoints={ignitionPoints}
          forecast={forecast}
          corridorImpacts={secondOrder.corridorImpacts}
          renderTick={renderTick}
          rightPanelOpen={inspectorOpen || layersOpen}
          hideDrawingHint={dockMenuOpen}
          onIgnite={handleIgnite}
          onWaterDrop={handleWaterDrop}
          onAddLine={handleAddLine}
          onAddMarker={handleAddMarker}
          onAddEvacZone={handleAddEvacZone}
          onMapboxError={handleMapboxError}
          onViewportCenterChange={setViewportCenter}
        />
      </div>

      {/* Minimal Floating Top Glass Capsules */}
      <FloatingTopBar
        scenario={scenario}
        mode={mode}
        replayAcres={replayAcres}
        weather={weather}
        metrics={metrics}
        scenarioOpen={scenarioOpen}
        inspectorOpen={inspectorOpen}
        onToggleScenario={() => setScenarioOpen((v) => !v)}
        onToggleInspector={() => {
          setLayersOpen(false);
          setInspectorOpen((v) => !v);
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenDebrief={() => setDebriefOpen(true)}
        activeAlert={activeAlert}
        onDismissAlert={() => setActiveAlert(null)}
      />

      {/* On-Demand Floating Glass Sheets */}
      <ScenarioSheet
        isOpen={scenarioOpen}
        scenarios={WILDFIRE_SCENARIOS}
        activeScenario={scenario}
        mode={mode}
        simMinutes={activeSimMinutes}
        triggeredEventIndices={triggeredEvents}
        onSelectScenario={handleSelectScenario}
        onOpenSearch={() => setSearchOpen(true)}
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
        forecast={forecast}
        forecastActive={layers.forecastContours}
        onToggleForecast={() =>
          setLayers((prev) => ({ ...prev, forecastContours: !prev.forecastContours }))
        }
        secondOrder={secondOrder}
        isSyncingWeather={isSyncingWeather}
        onSyncLiveWeather={handleSyncLiveWeather}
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

      {/* Apple-Style Floating Bottom Dock (adapts cleanly to Historical Replay vs Live Test Fire) */}
      <FloatingDock
        mode={mode}
        isPlaying={isPlaying}
        hasIgnition={ignitionPoints.length > 0}
        simMinutes={activeSimMinutes}
        replayMaxMinutes={replayMaxMinutes}
        simSpeed={simSpeed}
        activeTool={activeTool}
        canUndo={undoStack.length > 0}
        layersOpen={layersOpen}
        forecastActive={layers.forecastContours}
        planCount={planCount}
        onIgniteOrigin={handleIgniteOrigin}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onScrubReplay={(mins) => {
          setIsPlaying(false);
          applyReplayTime(mins);
        }}
        onSwitchToTestFire={() => handleSelectScenario(scenario, 'test-fire')}
        onStepForward={handleStepForward}
        onReset={handleReset}
        onCycleSpeed={handleCycleSpeed}
        onSelectTool={setActiveTool}
        onUndo={handleUndo}
        onToggleForecast={() =>
          setLayers((prev) => ({ ...prev, forecastContours: !prev.forecastContours }))
        }
        onToggleLayers={() => {
          setInspectorOpen(false);
          setLayersOpen((v) => !v);
        }}
        onMenuOpenChange={setDockMenuOpen}
      />

      {/* Modals */}
      <LocationSearchModal
        isOpen={searchOpen}
        mapboxToken={mapboxToken}
        currentMapCenter={viewportCenter}
        isLoadingLocation={isLoadingLocation}
        loadingLabel={loadingLabel}
        onSelectLocation={handleSelectRealLocation}
        onClose={() => setSearchOpen(false)}
      />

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
