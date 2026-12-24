import {
  ActiveEmber,
  CELL_STATE,
  EvacuationZone,
  FUEL_TYPE,
  FuelTypeId,
  SimulationMetrics,
  TacticalLine,
  TacticalMarker,
  WeatherState,
  WildfireScenario,
} from '../types/simulation';

export const GRID_W = 220;
export const GRID_H = 180;

interface FuelProperties {
  name: string;
  baseSpread: number;
  burnoutRate: number;
  baseIntensity: number;
  emberFactor: number;
  color: [number, number, number];
}

export const FUEL_PROPS: Record<FuelTypeId, FuelProperties> = {
  [FUEL_TYPE.WATER]: {
    name: 'Water Barrier',
    baseSpread: 0,
    burnoutRate: 0,
    baseIntensity: 0,
    emberFactor: 0,
    color: [30, 88, 158],
  },
  [FUEL_TYPE.ROCK]: {
    name: 'Bare Rock / Granite',
    baseSpread: 0,
    burnoutRate: 0,
    baseIntensity: 0,
    emberFactor: 0,
    color: [110, 118, 128],
  },
  [FUEL_TYPE.GRASS]: {
    name: 'Fine Cured Grass',
    baseSpread: 1.85,
    burnoutRate: 0.22,
    baseIntensity: 0.52,
    emberFactor: 0.28,
    color: [204, 178, 72],
  },
  [FUEL_TYPE.CHAPARRAL]: {
    name: 'Dense Chaparral / Brush',
    baseSpread: 1.32,
    burnoutRate: 0.105,
    baseIntensity: 1.0,
    emberFactor: 0.85,
    color: [148, 116, 62],
  },
  [FUEL_TYPE.TIMBER]: {
    name: 'Conifer Timber Litter',
    baseSpread: 0.92,
    burnoutRate: 0.062,
    baseIntensity: 0.88,
    emberFactor: 1.0,
    color: [44, 118, 68],
  },
  [FUEL_TYPE.WUI]: {
    name: 'WUI (Structures / Town)',
    baseSpread: 1.08,
    burnoutRate: 0.048,
    baseIntensity: 0.96,
    emberFactor: 1.1,
    color: [216, 108, 172],
  },
};

// Simple deterministic pseudo-random generator for reproducible terrain
function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * valueNoise2d(x * freq, y * freq, seed + i * 19.3);
    freq *= 2.02;
    amp *= 0.5;
  }
  return v;
}

function pointInPolygon(lng: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export class FireSimulationEngine {
  readonly width = GRID_W;
  readonly height = GRID_H;
  readonly size = GRID_W * GRID_H;

  scenario: WildfireScenario;
  /** Meters per grid cell X and Y */
  cellMetersX = 60;
  cellMetersY = 60;
  cellAcres = 0.88;

  // Core simulation grids
  state: Uint8Array;
  fuelType: Uint8Array;
  elevation: Float32Array;
  ignitionProgress: Float32Array;
  fuelRemaining: Float32Array;
  intensity: Float32Array;
  firebreak: Float32Array; // 0..1 (handline ~0.68, dozer ~0.94)
  retardant: Float32Array; // 0..1 crimson aerial retardant
  moistureBoost: Float32Array; // 0..1 water drops & engine crews
  isBackburn: Uint8Array;
  /** Scratch array for synchronous step updates */
  private deltaIgnition: Float32Array;

  activeEmbers: ActiveEmber[] = [];
  simMinutes = 0;
  spotFiresCount = 0;
  wuiCellsTotal = 0;
  retardantDrops = 0;
  waterDrops = 0;
  dozerFeetBuilt = 0;
  handlineFeetBuilt = 0;
  tacticsStopsCount = 0;

  // Rendering buffers
  private fireImageData: ImageData | null = null;

  constructor(scenario: WildfireScenario) {
    this.scenario = scenario;
    this.state = new Uint8Array(this.size);
    this.fuelType = new Uint8Array(this.size);
    this.elevation = new Float32Array(this.size);
    this.ignitionProgress = new Float32Array(this.size);
    this.fuelRemaining = new Float32Array(this.size);
    this.intensity = new Float32Array(this.size);
    this.firebreak = new Float32Array(this.size);
    this.retardant = new Float32Array(this.size);
    this.moistureBoost = new Float32Array(this.size);
    this.isBackburn = new Uint8Array(this.size);
    this.deltaIgnition = new Float32Array(this.size);

    this.loadScenario(scenario);
  }

  loadScenario(scenario: WildfireScenario): void {
    this.scenario = scenario;
    this.computeGeoMetrics();
    this.resetGrid();
  }

  private computeGeoMetrics(): void {
    const [west, south, east, north] = this.scenario.bounds;
    const midLat = (south + north) / 2;
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((midLat * Math.PI) / 180);
    const totalWidthM = Math.abs(east - west) * metersPerDegLng;
    const totalHeightM = Math.abs(north - south) * metersPerDegLat;
    this.cellMetersX = totalWidthM / this.width;
    this.cellMetersY = totalHeightM / this.height;
    // 1 acre = 4046.8564 m^2
    this.cellAcres = (this.cellMetersX * this.cellMetersY) / 4046.8564;
  }

  resetGrid(): void {
    this.simMinutes = 0;
    this.spotFiresCount = 0;
    this.retardantDrops = 0;
    this.waterDrops = 0;
    this.dozerFeetBuilt = 0;
    this.handlineFeetBuilt = 0;
    this.tacticsStopsCount = 0;
    this.activeEmbers = [];

    this.state.fill(CELL_STATE.UNBURNED);
    this.ignitionProgress.fill(0);
    this.fuelRemaining.fill(1);
    this.intensity.fill(0);
    this.firebreak.fill(0);
    this.retardant.fill(0);
    this.moistureBoost.fill(0);
    this.isBackburn.fill(0);

    // Deterministic seed from scenario id
    let seed = 17;
    for (let i = 0; i < this.scenario.id.length; i++) {
      seed = (seed * 31 + this.scenario.id.charCodeAt(i)) % 9973;
    }

    let wuiTotal = 0;

    for (let y = 0; y < this.height; y++) {
      const ny = y / (this.height - 1); // 0 = north, 1 = south
      for (let x = 0; x < this.width; x++) {
        const nx = x / (this.width - 1); // 0 = west, 1 = east
        const idx = y * this.width + x;

        const n = fbm(nx * 5.2, ny * 5.2, seed);
        const micro = fbm(nx * 14, ny * 14, seed + 53);

        // Base elevation from fbm + terrain zones
        let elevNorm = 0.25 + n * 0.4 + micro * 0.08;
        let fuel: FuelTypeId = this.scenario.dominantFuel;

        // Subtle organic fuel variation
        if (fuel === FUEL_TYPE.TIMBER && micro > 0.68) fuel = FUEL_TYPE.CHAPARRAL;
        if (fuel === FUEL_TYPE.CHAPARRAL && micro < 0.28) fuel = FUEL_TYPE.GRASS;

        for (const z of this.scenario.terrainZones) {
          const dx = nx - z.cx;
          const dy = ny - z.cy;
          const rad = ((z.angleDeg ?? 0) * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const rx = (dx * cos - dy * sin) / z.rx;
          const ry = (dx * sin + dy * cos) / z.ry;
          const dist2 = rx * rx + ry * ry;

          if (z.type === 'ridge' || z.type === 'peak' || z.type === 'valley' || z.type === 'slope') {
            const falloff = Math.exp(-dist2 * 1.4);
            elevNorm += z.strength * falloff * 0.65;
          } else {
            // Organic edge jitter for fuel/water zones
            const edgeNoise = (micro - 0.5) * 0.36;
            if (dist2 + edgeNoise < 1.0) {
              if (z.type === 'water') fuel = FUEL_TYPE.WATER;
              else if (z.type === 'rock') fuel = FUEL_TYPE.ROCK;
              else if (z.type === 'grass') fuel = FUEL_TYPE.GRASS;
              else if (z.type === 'chaparral') fuel = FUEL_TYPE.CHAPARRAL;
              else if (z.type === 'timber') fuel = FUEL_TYPE.TIMBER;
              else if (z.type === 'wui') fuel = FUEL_TYPE.WUI;
            }
          }
        }

        const elevM = Math.max(
          0,
          this.scenario.baseElevationM + elevNorm * this.scenario.elevationRangeM
        );
        this.elevation[idx] = elevM;
        this.fuelType[idx] = fuel;

        if (fuel === FUEL_TYPE.WATER) {
          this.state[idx] = CELL_STATE.WATER;
          this.fuelRemaining[idx] = 0;
        } else if (fuel === FUEL_TYPE.ROCK) {
          this.state[idx] = CELL_STATE.ROCK;
          this.fuelRemaining[idx] = 0;
        } else {
          this.state[idx] = CELL_STATE.UNBURNED;
          // Natural fuel density variance
          this.fuelRemaining[idx] = 0.85 + micro * 0.3;
          if (fuel === FUEL_TYPE.WUI) wuiTotal++;
        }
      }
    }

    this.wuiCellsTotal = wuiTotal;
  }

  /**
   * Optional real Mapbox DEM terrain elevation injection when Mapbox 3D terrain is ready.
   */
  applyElevationSampler(sampler: (lng: number, lat: number) => number | null): void {
    const [west, south, east, north] = this.scenario.bounds;
    // Sample every 4th cell and bilinearly interpolate for instant performance
    const step = 4;
    const sw = Math.ceil(this.width / step) + 1;
    const sh = Math.ceil(this.height / step) + 1;
    const samples = new Float32Array(sw * sh);
    let validCount = 0;

    for (let sy = 0; sy < sh; sy++) {
      const gy = Math.min(this.height - 1, sy * step);
      const lat = north - (gy / (this.height - 1)) * (north - south);
      for (let sx = 0; sx < sw; sx++) {
        const gx = Math.min(this.width - 1, sx * step);
        const lng = west + (gx / (this.width - 1)) * (east - west);
        const val = sampler(lng, lat);
        if (val !== null && Number.isFinite(val)) {
          samples[sy * sw + sx] = val;
          validCount++;
        } else {
          samples[sy * sw + sx] = this.elevation[gy * this.width + gx];
        }
      }
    }

    if (validCount < sw * sh * 0.25) return;

    for (let y = 0; y < this.height; y++) {
      const fy = y / step;
      const y0 = Math.min(sh - 2, Math.floor(fy));
      const ty = fy - y0;
      for (let x = 0; x < this.width; x++) {
        const fx = x / step;
        const x0 = Math.min(sw - 2, Math.floor(fx));
        const tx = fx - x0;
        const v00 = samples[y0 * sw + x0];
        const v10 = samples[y0 * sw + x0 + 1];
        const v01 = samples[(y0 + 1) * sw + x0];
        const v11 = samples[(y0 + 1) * sw + x0 + 1];
        const v0 = v00 + (v10 - v00) * tx;
        const v1 = v01 + (v11 - v01) * tx;
        this.elevation[y * this.width + x] = v0 + (v1 - v0) * ty;
      }
    }
  }

  lngLatToGrid(lng: number, lat: number): { x: number; y: number } | null {
    const [west, south, east, north] = this.scenario.bounds;
    if (lng < west || lng > east || lat < south || lat > north) return null;
    const x = Math.floor(((lng - west) / (east - west)) * (this.width - 1));
    const y = Math.floor(((north - lat) / (north - south)) * (this.height - 1));
    return {
      x: Math.max(0, Math.min(this.width - 1, x)),
      y: Math.max(0, Math.min(this.height - 1, y)),
    };
  }

  gridToLngLat(x: number, y: number): [number, number] {
    const [west, south, east, north] = this.scenario.bounds;
    const lng = west + (x / (this.width - 1)) * (east - west);
    const lat = north - (y / (this.height - 1)) * (north - south);
    return [lng, lat];
  }

  /** Ignite an incendiary point (or backburn cell) at [lng, lat] */
  igniteAt(lng: number, lat: number, radiusCells = 2, isBackburn = false): boolean {
    const pt = this.lngLatToGrid(lng, lat);
    if (!pt) return false;
    let ignited = false;

    for (let dy = -radiusCells; dy <= radiusCells; dy++) {
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        if (dx * dx + dy * dy > radiusCells * radiusCells + 0.5) continue;
        const gx = pt.x + dx;
        const gy = pt.y + dy;
        if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
        const idx = gy * this.width + gx;
        if (this.state[idx] === CELL_STATE.UNBURNED && this.fuelRemaining[idx] > 0.05) {
          this.state[idx] = CELL_STATE.BURNING;
          this.ignitionProgress[idx] = 1.0;
          this.intensity[idx] = isBackburn ? 0.45 : 0.78;
          this.moistureBoost[idx] = 0;
          if (isBackburn) this.isBackburn[idx] = 1;
          ignited = true;
        }
      }
    }
    return ignited;
  }

  /** Apply a helicopter water bucket drop at [lng, lat] */
  applyWaterDrop(lng: number, lat: number, radiusCells = 5.2): boolean {
    const pt = this.lngLatToGrid(lng, lat);
    if (!pt) return false;
    this.waterDrops++;

    const r = Math.ceil(radiusCells);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > radiusCells * radiusCells) continue;
        const gx = pt.x + dx;
        const gy = pt.y + dy;
        if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
        const idx = gy * this.width + gx;
        const falloff = 1 - Math.sqrt(d2) / (radiusCells + 0.5);
        this.moistureBoost[idx] = Math.min(1.0, this.moistureBoost[idx] + 0.95 * falloff + 0.25);

        if (this.state[idx] === CELL_STATE.BURNING) {
          // Immediately knock down / extinguish active flames inside bucket drop
          if (falloff > 0.2 || this.intensity[idx] < 0.95) {
            this.state[idx] = this.fuelRemaining[idx] < 0.45 ? CELL_STATE.BURNED : CELL_STATE.UNBURNED;
            this.intensity[idx] = 0;
            this.ignitionProgress[idx] = 0;
            this.tacticsStopsCount++;
          } else {
            this.intensity[idx] *= 0.28;
          }
        } else if (this.state[idx] === CELL_STATE.UNBURNED) {
          this.ignitionProgress[idx] *= 0.2;
        }
      }
    }
    return true;
  }

  /** Rasterize a drawn tactical line (dozer, handline, retardant, backburn) onto the simulation grid */
  applyTacticalLine(line: TacticalLine): void {
    const coords = line.coordinates;
    if (coords.length < 2) return;

    if (line.type === 'dozer') this.dozerFeetBuilt += line.lengthFeet;
    if (line.type === 'handline') this.handlineFeetBuilt += line.lengthFeet;
    if (line.type === 'retardant') this.retardantDrops++;

    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = this.lngLatToGrid(coords[i][0], coords[i][1]);
      const p1 = this.lngLatToGrid(coords[i + 1][0], coords[i + 1][1]);
      if (!p0 || !p1) continue;

      const steps = Math.max(Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y), 1) * 2;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const cx = Math.round(p0.x + (p1.x - p0.x) * t);
        const cy = Math.round(p0.y + (p1.y - p0.y) * t);

        if (line.type === 'dozer') {
          // Wide mineral-soil break (2.4 cells eliminates diagonal leaks cleanly)
          this.stampBrush(cx, cy, 2.4, (idx) => {
            if (this.state[idx] === CELL_STATE.UNBURNED || this.state[idx] === CELL_STATE.BURNING) {
              this.firebreak[idx] = Math.max(this.firebreak[idx], 0.98);
              this.fuelRemaining[idx] = 0;
              this.ignitionProgress[idx] = 0;
              if (this.state[idx] === CELL_STATE.BURNING && this.intensity[idx] < 1.05) {
                this.state[idx] = CELL_STATE.BURNED;
                this.intensity[idx] = 0;
              }
            }
          });
        } else if (line.type === 'handline') {
          this.stampBrush(cx, cy, 1.6, (idx) => {
            if (this.state[idx] === CELL_STATE.UNBURNED) {
              this.firebreak[idx] = Math.max(this.firebreak[idx], 0.78);
              this.fuelRemaining[idx] = Math.min(this.fuelRemaining[idx], 0.08);
              this.ignitionProgress[idx] = 0;
            }
          });
        } else if (line.type === 'retardant') {
          this.stampBrush(cx, cy, 2.8, (idx) => {
            if (this.state[idx] !== CELL_STATE.WATER && this.state[idx] !== CELL_STATE.ROCK) {
              this.retardant[idx] = 1.0;
              if (this.state[idx] === CELL_STATE.BURNING) {
                this.intensity[idx] *= 0.35;
              } else {
                this.ignitionProgress[idx] *= 0.25;
              }
            }
          });
        } else if (line.type === 'backburn') {
          this.stampBrush(cx, cy, 1.4, (idx) => {
            if (this.state[idx] === CELL_STATE.UNBURNED && this.firebreak[idx] < 0.5 && this.fuelRemaining[idx] > 0.1) {
              this.state[idx] = CELL_STATE.BURNING;
              this.ignitionProgress[idx] = 1.0;
              this.intensity[idx] = 0.48;
              this.isBackburn[idx] = 1;
            }
          });
        }
      }
    }
  }

  /** Re-apply all tactical lines from scratch (e.g. after undo or reset) */
  rebuildTacticalLines(lines: TacticalLine[]): void {
    this.firebreak.fill(0);
    this.retardant.fill(0);
    this.dozerFeetBuilt = 0;
    this.handlineFeetBuilt = 0;
    this.retardantDrops = 0;
    for (const line of lines) {
      if (line.type !== 'backburn') {
        this.applyTacticalLine(line);
      }
    }
  }

  private stampBrush(cx: number, cy: number, radius: number, fn: (idx: number) => void): void {
    const r = Math.ceil(radius);
    const r2 = radius * radius;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const gx = cx + dx;
        const gy = cy + dy;
        if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
        fn(gy * this.width + gx);
      }
    }
  }

  /**
   * Advance the wildfire simulation by dtMinutes (simulation time).
   */
  step(
    dtMinutes: number,
    weather: WeatherState,
    markers: TacticalMarker[]
  ): void {
    this.simMinutes += dtMinutes;

    // 1. Apply active Engine Crew suppression defense around each engine marker
    for (const m of markers) {
      if (m.type !== 'engine') continue;
      const pt = this.lngLatToGrid(m.lng, m.lat);
      if (!pt) continue;
      this.stampBrush(pt.x, pt.y, 5.6, (idx) => {
        this.moistureBoost[idx] = Math.min(1.0, this.moistureBoost[idx] + 0.28 * dtMinutes);
        if (this.state[idx] === CELL_STATE.BURNING && this.intensity[idx] < 1.18) {
          this.intensity[idx] -= 0.48 * dtMinutes;
          if (this.intensity[idx] <= 0.12) {
            this.state[idx] = this.fuelRemaining[idx] < 0.45 ? CELL_STATE.BURNED : CELL_STATE.UNBURNED;
            this.intensity[idx] = 0;
            this.ignitionProgress[idx] = 0;
            this.tacticsStopsCount++;
          }
        } else if (this.state[idx] === CELL_STATE.UNBURNED && this.ignitionProgress[idx] > 0) {
          this.ignitionProgress[idx] = Math.max(0, this.ignitionProgress[idx] - 0.35 * dtMinutes);
        }
      });
    }

    // 2. Meteorological wind vector -> downwind unit vector in grid coordinates
    // Meteorological direction is FROM where wind blows.
    // 0° = from North (blows South => dy = +1 in grid since y increases South).
    // 90° = from East (blows West => dx = -1).
    const fromRad = (weather.windDirectionDeg * Math.PI) / 180;
    const windDx = -Math.sin(fromRad);
    const windDy = Math.cos(fromRad);

    // Effective dead fuel moisture factor
    const effMoisture = Math.min(
      35,
      weather.fuelMoisturePct + weather.precipitation * 18 + Math.max(0, (weather.humidityPct - 50) * 0.12)
    );
    // Moisture damping (Rothermel-inspired: high at 2-5%, drops steeply > 18%)
    const moistureFactor = Math.max(0.06, Math.pow(Math.max(0, 1 - effMoisture / 32), 1.45) * 1.42);
    // Temperature preheating factor
    const tempFactor = 0.72 + ((weather.temperatureF - 35) / 85) * 0.55;
    // Wind speed factor (non-linear acceleration for 40-100 mph firestorms)
    const windFactor = Math.pow(weather.windSpeedMph / 14, 1.32);

    this.deltaIgnition.fill(0);

    // 8-connected neighbor offsets
    const offsets: [number, number, number][] = [
      [-1, 0, 1],
      [1, 0, 1],
      [0, -1, 1],
      [0, 1, 1],
      [-1, -1, 1.4142],
      [1, -1, 1.4142],
      [-1, 1, 1.4142],
      [1, 1, 1.4142],
    ];

    const avgCellM = (this.cellMetersX + this.cellMetersY) * 0.5;
    // Calibrated so 1 sim hour matches realistic historical fire progression (~400-700 ac at 16 mph, ~1800-3500 ac at 50 mph)
    const simScale = (dtMinutes * 3.6) / avgCellM;

    // 3. Propagate heat from burning cells to neighbors
    for (let y = 1; y < this.height - 1; y++) {
      const rowOffset = y * this.width;
      for (let x = 1; x < this.width - 1; x++) {
        const idx = rowOffset + x;
        if (this.state[idx] !== CELL_STATE.BURNING) continue;

        const srcFuel = FUEL_PROPS[this.fuelType[idx] as FuelTypeId];
        const srcElev = this.elevation[idx];
        const isBack = this.isBackburn[idx] === 1;
        const srcIntensity = Math.max(0.25, this.intensity[idx]);

        // Spread to 8 neighbors
        for (let k = 0; k < 8; k++) {
          const [ox, oy, dist] = offsets[k];
          const nx = x + ox;
          const ny = y + oy;
          const nIdx = ny * this.width + nx;

          if (this.state[nIdx] !== CELL_STATE.UNBURNED) continue;

          const dstFuelId = this.fuelType[nIdx] as FuelTypeId;
          const dstFuel = FUEL_PROPS[dstFuelId];
          if (dstFuel.baseSpread <= 0) continue;

          // Unit direction vector from source to neighbor
          const ux = ox / dist;
          const uy = oy / dist;

          // Wind alignment cosine (-1 = backing into wind, +1 = heading with wind)
          const cosWind = ux * windDx + uy * windDy;
          let windMult: number;
          if (cosWind >= 0) {
            windMult = 1 + windFactor * Math.pow(cosWind, 1.45) * (isBack ? 0.55 : 1.0);
          } else {
            // Backing fire spreads slower against strong winds
            windMult = Math.max(0.22, 1 / (1 + windFactor * Math.abs(cosWind) * 0.85));
          }

          // Topographic slope effect (uphill accelerates strongly!)
          const dElev = this.elevation[nIdx] - srcElev;
          const slopeTan = dElev / (dist * avgCellM);
          let slopeMult = 1.0;
          if (slopeTan > 0) {
            slopeMult = Math.min(3.6, Math.exp(slopeTan * 3.1));
          } else {
            slopeMult = Math.max(0.62, 1 + slopeTan * 0.75);
          }

          // Firebreak resistance (dozer vs handline) — clearly holds surface fronts!
          let barrierMult = 1.0;
          const fb = this.firebreak[nIdx];
          if (fb > 0.05) {
            const breachPressure = srcIntensity * (1 + windFactor * Math.max(0, cosWind) * 0.32);
            if (fb > 0.85) {
              // Mineral-soil Dozer line stops surface fire cleanly (extreme >3.0 crown runs can slowly creep)
              if (breachPressure > 3.0) {
                barrierMult = 0.06;
              } else {
                barrierMult = 0.0;
                this.tacticsStopsCount++;
              }
            } else {
              // Handline holds grass, flanks & backing fire; heavy head fires (>1.75) can push through
              if (breachPressure > 1.75) {
                barrierMult = 0.14;
              } else {
                barrierMult = 0.0;
                this.tacticsStopsCount++;
              }
            }
          }

          // Retardant damping (Phos-Chek cuts spread ~94%, holds flanks & slows head fronts visibly)
          const ret = this.retardant[nIdx];
          const retardantMult = ret > 0.05 ? Math.max(0.05, 1 - ret * 0.94) : 1.0;
          if (ret > 0.05) {
            this.retardant[nIdx] = Math.max(0, ret - 0.008 * srcIntensity * dtMinutes);
          }

          // Water drop / engine moisture damping
          const moist = this.moistureBoost[nIdx];
          const waterMult = moist > 0.05 ? Math.max(0.02, 1 - moist * 0.97) : 1.0;

          // Combine Rothermel-inspired rate of spread
          const rate =
            dstFuel.baseSpread *
            moistureFactor *
            tempFactor *
            windMult *
            slopeMult *
            barrierMult *
            retardantMult *
            waterMult *
            (0.65 + 0.45 * srcIntensity);

          // Tiny stochastic flicker so perimeter stays natural and organic
          const jitter = 0.88 + 0.24 * Math.random();
          const inc = (rate * simScale * jitter) / dist;
          this.deltaIgnition[nIdx] += inc;
        }

        // 4. Ember Spotting Generation (Wind + Intensity + Haines Instability + Fuel)
        if (
          !isBack &&
          weather.windSpeedMph >= 15 &&
          weather.precipitation < 0.15 &&
          this.activeEmbers.length < 180
        ) {
          const spotChance =
            srcFuel.emberFactor *
            srcIntensity *
            Math.max(0, (weather.windSpeedMph - 12) / 55) *
            (weather.hainesIndex / 5) *
            moistureFactor *
            0.0022 *
            dtMinutes;

          if (Math.random() < spotChance) {
            const speedCells = (weather.windSpeedMph / 18) * (0.7 + Math.random() * 0.75);
            const spreadAngle = (Math.random() - 0.5) * 0.34;
            const cosA = Math.cos(spreadAngle);
            const sinA = Math.sin(spreadAngle);
            const evx = (windDx * cosA - windDy * sinA) * speedCells;
            const evy = (windDx * sinA + windDy * cosA) * speedCells;
            const maxLife = 6 + Math.random() * (weather.windSpeedMph * 0.28 + weather.hainesIndex * 2.2);

            this.activeEmbers.push({
              x,
              y,
              vx: evx,
              vy: evy,
              life: 0,
              maxLife,
              intensity: srcIntensity,
            });
          }
        }

        // 5. Fuel consumption & burnout for active cell (calibrated to realistic residence times)
        const burnout =
          srcFuel.burnoutRate *
          0.35 *
          dtMinutes *
          (0.75 + 0.5 * moistureFactor) *
          (1 + weather.precipitation * 3.5);
        this.fuelRemaining[idx] -= burnout;

        // Rain / heavy moisture can extinguish weak burning cells
        if (weather.precipitation > 0.25 && this.intensity[idx] < 0.65 && Math.random() < weather.precipitation * 0.35 * dtMinutes) {
          this.state[idx] = this.fuelRemaining[idx] < 0.5 ? CELL_STATE.BURNED : CELL_STATE.UNBURNED;
          this.intensity[idx] = 0;
          continue;
        }

        if (this.fuelRemaining[idx] <= 0) {
          this.fuelRemaining[idx] = 0;
          this.state[idx] = CELL_STATE.BURNED;
          this.intensity[idx] = 0;
        } else {
          // Live intensity reflects fuel remaining + weather severity
          const targetInt = Math.min(
            1.25,
            srcFuel.baseIntensity *
              Math.min(1, this.fuelRemaining[idx] * 2.2) *
              (0.55 + Math.min(0.85, windFactor * 0.28)) *
              moistureFactor *
              (isBack ? 0.55 : 1.0)
          );
          this.intensity[idx] = this.intensity[idx] * 0.75 + targetInt * 0.25;
        }
      }
    }

    // 6. Apply accumulated ignition progress & evaporate temporary moisture boosts
    const evapRate = (0.015 + (weather.temperatureF - 40) * 0.0004) * dtMinutes;
    for (let i = 0; i < this.size; i++) {
      if (this.moistureBoost[i] > 0) {
        this.moistureBoost[i] = Math.max(0, this.moistureBoost[i] - evapRate);
      }
      if (this.state[i] === CELL_STATE.UNBURNED && this.deltaIgnition[i] > 0) {
        this.ignitionProgress[i] += this.deltaIgnition[i];
        if (this.ignitionProgress[i] >= 1.0) {
          this.state[i] = CELL_STATE.BURNING;
          this.ignitionProgress[i] = 1.0;
          const fuelP = FUEL_PROPS[this.fuelType[i] as FuelTypeId];
          this.intensity[i] = Math.min(1.2, fuelP.baseIntensity * (0.65 + windFactor * 0.22) * moistureFactor);
        }
      }
    }

    // 7. Advance flying glowing embers & trigger downwind spot fires!
    const nextEmbers: ActiveEmber[] = [];
    for (const e of this.activeEmbers) {
      e.x += e.vx * dtMinutes * 0.9;
      e.y += e.vy * dtMinutes * 0.9;
      e.life += dtMinutes * 1.4;

      const gx = Math.round(e.x);
      const gy = Math.round(e.y);
      if (gx < 1 || gx >= this.width - 1 || gy < 1 || gy >= this.height - 1) {
        continue;
      }

      if (e.life >= e.maxLife) {
        // Ember lands — check if it ignites a Spot Fire!
        const idx = gy * this.width + gx;
        if (this.state[idx] === CELL_STATE.UNBURNED && this.firebreak[idx] < 0.5) {
          const retPenalty = 1 - this.retardant[idx] * 0.92;
          const wetPenalty = 1 - this.moistureBoost[idx] * 0.95;
          const igniteProb = 0.28 * moistureFactor * retPenalty * wetPenalty;
          if (Math.random() < igniteProb) {
            this.state[idx] = CELL_STATE.BURNING;
            this.ignitionProgress[idx] = 1.0;
            this.intensity[idx] = 0.62;
            this.spotFiresCount++;
          }
        }
      } else {
        nextEmbers.push(e);
      }
    }
    this.activeEmbers = nextEmbers;
  }

  /**
   * Compute rich firefighter telemetry metrics (acres, containment %, ROS, flame length, Hauling Chart, WUI status)
   */
  computeMetrics(
    weather: WeatherState,
    markers: TacticalMarker[],
    evacZones: EvacuationZone[]
  ): SimulationMetrics {
    let burningCells = 0;
    let burnedCells = 0;
    let wuiBurned = 0;
    let maxIntensity = 0;
    let activeEdgeCells = 0;
    let containedEdgeCells = 0;

    for (let y = 1; y < this.height - 1; y++) {
      const row = y * this.width;
      for (let x = 1; x < this.width - 1; x++) {
        const idx = row + x;
        const st = this.state[idx];
        const isWui = this.fuelType[idx] === FUEL_TYPE.WUI;

        if (st === CELL_STATE.BURNING) {
          burningCells++;
          if (isWui) wuiBurned++;
          if (this.intensity[idx] > maxIntensity) maxIntensity = this.intensity[idx];

          // Check if adjacent to unburned fuel (and whether that edge is held by tactics/natural barriers)
          const nIndices = [idx - 1, idx + 1, idx - this.width, idx + this.width];
          let touchesOpenFuel = false;
          let touchesHeldBarrier = false;
          for (const ni of nIndices) {
            const nst = this.state[ni];
            if (nst === CELL_STATE.UNBURNED) {
              if (this.firebreak[ni] > 0.5 || this.retardant[ni] > 0.35 || this.moistureBoost[ni] > 0.45) {
                touchesHeldBarrier = true;
              } else {
                touchesOpenFuel = true;
              }
            } else if (nst === CELL_STATE.WATER || nst === CELL_STATE.ROCK) {
              touchesHeldBarrier = true;
            }
          }
          if (touchesOpenFuel) activeEdgeCells++;
          else if (touchesHeldBarrier) containedEdgeCells++;
        } else if (st === CELL_STATE.BURNED) {
          burnedCells++;
          if (isWui) wuiBurned++;

          // Perimeter edge of burned scar that is cold / held against unburned fuel
          const touchesUnburned =
            this.state[idx - 1] === CELL_STATE.UNBURNED ||
            this.state[idx + 1] === CELL_STATE.UNBURNED ||
            this.state[idx - this.width] === CELL_STATE.UNBURNED ||
            this.state[idx + this.width] === CELL_STATE.UNBURNED;
          if (touchesUnburned) containedEdgeCells++;
        }
      }
    }

    const totalAffectedCells = burningCells + burnedCells;
    const acresBurned = totalAffectedCells * this.cellAcres;
    const activeFlameAcres = burningCells * this.cellAcres;

    const totalPerimeterEdge = activeEdgeCells + containedEdgeCells;
    const containmentPct =
      totalAffectedCells === 0
        ? 0
        : burningCells === 0
          ? 100
          : totalPerimeterEdge > 0
            ? Math.round((containedEdgeCells / totalPerimeterEdge) * 100)
            : 0;

    // Theoretical head-fire Rate of Spread & Byram Fireline Intensity (NWCG S-190 Hauling Chart)
    const domFuel = FUEL_PROPS[this.scenario.dominantFuel];
    const effMoisture = Math.min(35, weather.fuelMoisturePct + weather.precipitation * 18);
    const moistF = Math.max(0.05, Math.pow(Math.max(0, 1 - effMoisture / 32), 1.45) * 1.4);
    const windF = Math.pow(weather.windSpeedMph / 12, 1.38);

    // Rate of spread in chains/hr (1 chain = 66 ft; 80 chains = 1 mile)
    const rosChHr =
      burningCells === 0 && totalAffectedCells === 0
        ? 0
        : Number((domFuel.baseSpread * (4 + windF * 18) * moistF).toFixed(1));
    const rosMph = Number((rosChHr / 80).toFixed(2));

    // Estimated flame length (ft) & Byram fireline intensity (BTU/ft/sec)
    const effectiveInt = Math.max(maxIntensity, burningCells > 0 ? 0.35 : 0);
    const flameLengthFt =
      burningCells === 0
        ? 0
        : Number(
            Math.min(
              45,
              effectiveInt * (3.2 + Math.pow(weather.windSpeedMph / 15, 1.15) * 4.8) * moistF
            ).toFixed(1)
          );

    // Byram relation: L = 0.45 * I^0.46 => I = (L / 0.45)^(1 / 0.46)
    const firelineIntensityBtu =
      flameLengthFt <= 0 ? 0 : Math.round(Math.pow(flameLengthFt / 0.45, 2.17));

    // NWCG Hauling Chart tactical thresholds
    let haulingChartLevel: 1 | 2 | 3 | 4 = 1;
    let haulingChartGuidance =
      'Direct attack at head/flanks with hand crews and hand tools is effective.';
    if (flameLengthFt >= 11) {
      haulingChartLevel = 4;
      haulingChartGuidance =
        'EXTREME: Crowning, spotting & major runs. Direct attack at head is UNSAFE — use indirect attack, wide blacklines & prioritize evacuations.';
    } else if (flameLengthFt >= 8) {
      haulingChartLevel = 3;
      haulingChartGuidance =
        'SERIOUS CONTROL PROBLEMS: Torching & spotting likely. Direct attack at head ineffective; anchor flanks with dozers, retardant & backburns.';
    } else if (flameLengthFt >= 4) {
      haulingChartLevel = 2;
      haulingChartGuidance =
        'Too intense for hand crews alone at the head. Deploy dozers, engines, and aerial retardant/water drops.';
    }

    // Structures scaling (realistic rural/suburban density per WUI cell)
    const structPerCell = this.scenario.id === 'camp-fire-2018' ? 8 : this.scenario.id === 'yarnell-hill-2013' ? 1 : 3;
    const wuiStructuresAtRisk = this.wuiCellsTotal * structPerCell;
    const wuiStructuresLost = wuiBurned * structPerCell;
    const wuiStructuresSaved = Math.max(0, wuiStructuresAtRisk - wuiStructuresLost);

    // Check if any Safety Zone or ICP marker is threatened by nearby flames
    let safetyZoneThreatened = false;
    for (const m of markers) {
      if (m.type !== 'safety' && m.type !== 'icp') continue;
      const pt = this.lngLatToGrid(m.lng, m.lat);
      if (!pt) continue;
      let danger = false;
      for (let dy = -3; dy <= 3 && !danger; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const gx = pt.x + dx;
          const gy = pt.y + dy;
          if (gx >= 0 && gx < this.width && gy >= 0 && gy < this.height) {
            if (this.state[gy * this.width + gx] === CELL_STATE.BURNING) {
              danger = true;
              break;
            }
          }
        }
      }
      m.compromised = danger;
      if (danger) safetyZoneThreatened = true;
    }

    // Check if fire has entered any Evacuation Zone
    let evacZoneBreached = false;
    if (evacZones.length > 0 && burningCells > 0) {
      // Sample every 4th cell for speed
      for (let y = 0; y < this.height && !evacZoneBreached; y += 4) {
        for (let x = 0; x < this.width && !evacZoneBreached; x += 4) {
          if (this.state[y * this.width + x] !== CELL_STATE.BURNING) continue;
          const [lng, lat] = this.gridToLngLat(x, y);
          for (const z of evacZones) {
            if (z.coordinates.length >= 3 && pointInPolygon(lng, lat, z.coordinates)) {
              evacZoneBreached = true;
              break;
            }
          }
        }
      }
    }

    const redFlagWarning = weather.humidityPct <= 15 && weather.windSpeedMph >= 25;

    return {
      simMinutes: this.simMinutes,
      acresBurned: Math.round(acresBurned),
      activeFlameAcres: Math.round(activeFlameAcres),
      containmentPct,
      rateOfSpreadChHr: rosChHr,
      rateOfSpreadMph: rosMph,
      flameLengthFt,
      firelineIntensityBtu,
      spotFiresCount: this.spotFiresCount,
      wuiCellsTotal: this.wuiCellsTotal,
      wuiCellsBurned: wuiBurned,
      wuiStructuresAtRisk,
      wuiStructuresSaved,
      wuiStructuresLost,
      dozerFeetBuilt: Math.round(this.dozerFeetBuilt),
      handlineFeetBuilt: Math.round(this.handlineFeetBuilt),
      retardantDrops: this.retardantDrops,
      waterDrops: this.waterDrops,
      tacticsStopsCount: this.tacticsStopsCount,
      activeEmbersCount: this.activeEmbers.length,
      redFlagWarning,
      haulingChartLevel,
      haulingChartGuidance,
      safetyZoneThreatened,
      evacZoneBreached,
    };
  }

  /**
   * Render simulation state (fuel overlay, retardant, firebreaks, water, active flame front,
   * burn scar, and glowing flying embers) into the offscreen geo-referenced canvas.
   */
  renderToCanvas(
    canvas: HTMLCanvasElement,
    options: { showFire: boolean; showFuelMap: boolean; timeSec: number }
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (canvas.width !== this.width || canvas.height !== this.height) {
      canvas.width = this.width;
      canvas.height = this.height;
      this.fireImageData = ctx.createImageData(this.width, this.height);
    }
    if (!this.fireImageData) {
      this.fireImageData = ctx.createImageData(this.width, this.height);
    }

    const data = this.fireImageData.data;
    const flicker = Math.sin(options.timeSec * 11.5) * 0.08;

    for (let i = 0; i < this.size; i++) {
      const p = i * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      // Optional semi-transparent Fuel Model layer
      if (options.showFuelMap) {
        const fuel = FUEL_PROPS[this.fuelType[i] as FuelTypeId];
        r = fuel.color[0];
        g = fuel.color[1];
        b = fuel.color[2];
        a = this.fuelType[i] === FUEL_TYPE.WATER ? 95 : 105;
      }

      // Aerial Phos-Chek crimson retardant coating
      const ret = this.retardant[i];
      if (ret > 0.05) {
        r = 225;
        g = 36;
        b = 64;
        a = Math.max(a, Math.round(ret * 195));
      }

      // Moisture / water drop cooling sheen
      const moist = this.moistureBoost[i];
      if (moist > 0.08 && this.state[i] !== CELL_STATE.BURNING) {
        r = 56;
        g = 189;
        b = 248;
        a = Math.max(a, Math.round(moist * 145));
      }

      // Mineral soil firebreak strip
      const fb = this.firebreak[i];
      if (fb > 0.45 && this.state[i] === CELL_STATE.UNBURNED) {
        r = fb > 0.85 ? 214 : 186;
        g = fb > 0.85 ? 168 : 148;
        b = fb > 0.85 ? 92 : 96;
        a = Math.max(a, 185);
      }

      if (options.showFire) {
        const st = this.state[i];
        if (st === CELL_STATE.BURNED) {
          // Charred black burn scar with subtle ash tone
          r = 18;
          g = 17;
          b = 20;
          a = 188;
        } else if (st === CELL_STATE.BURNING) {
          const intens = Math.max(0.15, Math.min(1.25, this.intensity[i] + flicker));
          const rem = this.fuelRemaining[i];
          const isBack = this.isBackburn[i] === 1;

          if (isBack && intens < 0.65) {
            // Controlled backburn glow (distinct deep amber-gold)
            r = 250;
            g = Math.round(145 + intens * 95);
            b = 35;
            a = 225;
          } else if (intens > 1.05 && rem > 0.55) {
            // Crisp yellow-white incandescent leading flame edge
            r = 255;
            g = 236;
            b = Math.round(125 + Math.min(90, (intens - 1.05) * 320));
            a = 242;
          } else if (intens > 0.65 && rem > 0.30) {
            // Vivid fiery orange-gold active flame zone
            const t = Math.min(1, (intens - 0.65) / 0.40);
            r = 255;
            g = Math.round(92 + t * 125);
            b = Math.round(12 + t * 55);
            a = 232;
          } else {
            // Deep ember-red glowing coals behind the front
            const t = Math.min(1, intens / 0.65);
            r = Math.round(165 + t * 85);
            g = Math.round(24 + t * 64);
            b = 10;
            a = 212;
          }
        } else if (this.ignitionProgress[i] > 0.25) {
          // Radiant pre-heating glow just ahead of active front
          const heat = this.ignitionProgress[i];
          r = 249;
          g = 115;
          b = 22;
          a = Math.max(a, Math.round(heat * 135));
        }
      }

      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }

    ctx.putImageData(this.fireImageData, 0, 0);

    // Draw glowing downwind flying embers directly onto the geo-canvas
    if (options.showFire && this.activeEmbers.length > 0) {
      for (const e of this.activeEmbers) {
        const lifeFrac = 1 - e.life / e.maxLife;
        ctx.fillStyle = `rgba(255, 224, 110, ${Math.max(0.25, lifeFrac).toFixed(2)})`;
        ctx.fillRect(Math.round(e.x), Math.round(e.y), 1.6, 1.6);
      }
    }
  }
}

/** Great-circle polyline length in feet */
export function computePolylineFeet(coords: [number, number][]): number {
  let meters = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const [lng1, lat1] = coords[i];
    const [lng2, lat2] = coords[i + 1];
    const R = 6371000;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    meters += R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  return meters * 3.28084;
}
