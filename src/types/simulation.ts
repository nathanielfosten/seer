export type FuelTypeId = 0 | 1 | 2 | 3 | 4 | 5;

export const FUEL_TYPE = {
  WATER: 0,
  ROCK: 1,
  GRASS: 2,
  CHAPARRAL: 3,
  TIMBER: 4,
  WUI: 5, // Wildland-Urban Interface (structures)
} as const;

export const CELL_STATE = {
  UNBURNED: 0,
  BURNING: 1,
  BURNED: 2,
  WATER: 3,
  ROCK: 4,
} as const;

export type SimulationMode = 'historical-replay' | 'test-fire';

export type TacticalTool =
  | 'pan'
  | 'ignite'
  | 'dozer'
  | 'handline'
  | 'retardant'
  | 'water'
  | 'backburn'
  | 'engine'
  | 'icp'
  | 'safety'
  | 'helibase'
  | 'staging'
  | 'evac';

export type MapStyleKey = 'satellite' | 'outdoors' | 'dark' | 'topo-free';

export interface WeatherState {
  /** Wind speed in mph (0 - 110) */
  windSpeedMph: number;
  /** Meteorological wind direction: degrees FROM which wind blows (0=N, 90=E, 180=S, 270=W) */
  windDirectionDeg: number;
  /** Air temperature in Fahrenheit (30 - 120) */
  temperatureF: number;
  /** Relative humidity percentage (3 - 95) */
  humidityPct: number;
  /** Fine dead fuel moisture percentage (2 - 30) */
  fuelMoisturePct: number;
  /** Atmospheric instability / spotting potential (1 - 6 Haines Index) */
  hainesIndex: number;
  /** Active rain precipitation in inches/hr (0 - 1.0) */
  precipitation: number;
}

export interface WeatherEvent {
  /** Minutes elapsed since T+0 */
  atMinutes: number;
  title: string;
  description: string;
  severity: 'info' | 'warning' | 'critical';
  changes: Partial<WeatherState>;
}

export interface HistoricalPerimeter {
  id: string;
  label: string;
  atMinutes: number;
  acres: number;
  color: string;
  /** Polygon ring coordinates [lng, lat][] */
  coordinates: [number, number][];
}

export interface ScenarioLandmark {
  name: string;
  type: 'town' | 'ridge' | 'canyon' | 'river' | 'road' | 'origin';
  lng: number;
  lat: number;
}

export interface EvacuationCorridor {
  id: string;
  name: string;
  coordinates: [number, number][];
}

export type CorridorStatus = 'clear' | 'at-risk' | 'severed';

export interface CorridorImpact {
  id: string;
  name: string;
  status: CorridorStatus;
  etaMinutes: number | null;
}

export interface ForecastResult {
  computedAtSimMin: number;
  acres1h: number;
  acres3h: number;
  /** Baseline +3h acres without user's drawn firebreaks/retardant */
  baselineAcres3h: number;
  acresSaved3h: number;
  /** GeoJSON polygon rings [lng, lat][] for +1h and +3h predicted arrival contours */
  contours1h: [number, number][][];
  contours3h: [number, number][][];
  /** Downwind hazardous smoke / PM2.5 polygon ring */
  smokeCone: [number, number][] | null;
  corridorImpacts: CorridorImpact[];
  projectedCrownFireEtaMin: number | null;
  projectedWuiLossEtaMin: number | null;
}

export interface SecondOrderStatus {
  crownFireActive: boolean;
  hydrantPressurePct: number;
  airOpsStatus: 'clear' | 'degraded' | 'grounded';
  airOpsReason: string;
  downwindAqi: number;
  downwindAqiLabel: 'Moderate' | 'Unhealthy' | 'Very Unhealthy' | 'Hazardous';
  corridorImpacts: CorridorImpact[];
  trappedSectorRisk: boolean;
}

export interface LiveWeatherMeta {
  fetchedAt: string;
  source: string;
  windGustMph: number;
  isLive: boolean;
}

export interface TerrainZone {
  type: 'ridge' | 'valley' | 'slope' | 'peak' | 'water' | 'wui' | 'grass' | 'chaparral' | 'timber' | 'rock';
  /** Normalized coordinates inside scenario bounds (0..1) */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angleDeg?: number;
  strength: number;
}

export interface WildfireScenario {
  id: string;
  name: string;
  subtitle: string;
  date: string;
  location: string;
  isHistorical: boolean;
  difficulty: 'Standard' | 'Extreme' | 'Catastrophic' | 'Sandbox';
  /** [westLng, southLat, eastLng, northLat] */
  bounds: [number, number, number, number];
  initialCenter: [number, number];
  initialZoom: number;
  initialPitch: number;
  initialBearing: number;
  /** Default incendiary / origin point [lng, lat] */
  defaultIgnition: [number, number];
  initialWeather: WeatherState;
  weatherTimeline: WeatherEvent[];
  historicalPerimeters: HistoricalPerimeter[];
  historicalSummary: {
    finalAcres: number;
    structuresDestroyed: number;
    peakWindMph: number;
    minHumidityPct: number;
    cause: string;
  };
  learningObjectives: string[];
  tacticalNotes: string;
  watchOutSituations: string[];
  landmarks: ScenarioLandmark[];
  baseElevationM: number;
  elevationRangeM: number;
  dominantFuel: FuelTypeId;
  terrainZones: TerrainZone[];
  /** Optional real-world elevation samples (row-major north->south, west->east) */
  realElevationGrid?: { cols: number; rows: number; values: number[] };
  /** Optional live weather metadata when loaded from real-world forecast */
  liveWeatherMeta?: LiveWeatherMeta;
  /** Optional major road / evacuation corridors from OSM */
  evacuationCorridors?: EvacuationCorridor[];
  /** True when dynamically generated via Anywhere Search */
  isCustomLocation?: boolean;
}

export interface TacticalLine {
  id: string;
  type: 'dozer' | 'handline' | 'retardant' | 'backburn';
  coordinates: [number, number][];
  createdAtSimMin: number;
  lengthFeet: number;
}

export interface TacticalMarker {
  id: string;
  type: 'engine' | 'icp' | 'safety' | 'helibase' | 'staging';
  lng: number;
  lat: number;
  label: string;
  createdAtSimMin: number;
  compromised?: boolean;
}

export interface EvacuationZone {
  id: string;
  label: string;
  status: 'warning' | 'order';
  coordinates: [number, number][];
  createdAtSimMin: number;
}

export interface ActiveEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  intensity: number;
}

export interface RadioAlert {
  id: string;
  simMinutes: number;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface TelemetryPoint {
  simMinutes: number;
  acresBurned: number;
  activeFrontCells: number;
  historicalAcres?: number;
}

export interface SimulationMetrics {
  simMinutes: number;
  acresBurned: number;
  activeFlameAcres: number;
  containmentPct: number;
  rateOfSpreadChHr: number;
  rateOfSpreadMph: number;
  flameLengthFt: number;
  firelineIntensityBtu: number;
  spotFiresCount: number;
  wuiCellsTotal: number;
  wuiCellsBurned: number;
  wuiStructuresAtRisk: number;
  wuiStructuresSaved: number;
  wuiStructuresLost: number;
  dozerFeetBuilt: number;
  handlineFeetBuilt: number;
  retardantDrops: number;
  waterDrops: number;
  tacticsStopsCount: number;
  activeEmbersCount: number;
  redFlagWarning: boolean;
  haulingChartLevel: 1 | 2 | 3 | 4;
  haulingChartGuidance: string;
  safetyZoneThreatened: boolean;
  evacZoneBreached: boolean;
}

export interface LayerVisibility {
  fireOverlay: boolean;
  smokePlume: boolean;
  forecastContours: boolean;
  windParticles: boolean;
  fuelMap: boolean;
  historicalPerimeters: boolean;
  tacticalPlan: boolean;
  terrain3D: boolean;
  landmarks: boolean;
}
