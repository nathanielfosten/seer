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

// High-definition tactical simulation grid (~3x sharper detail than 220x180)
export const GRID_W = 384;
export const GRID_H = 312;

interface FuelProperties {
  name: string;
  baseSpread: number;
  burnoutRate: number;
  baseIntensity: number;
  emberFactor: number;
  smokeFactor: number;
  color: [number, number, number];
}

export const FUEL_PROPS: Record<FuelTypeId, FuelProperties> = {
  [FUEL_TYPE.WATER]: {
    name: 'Water Barrier',
    baseSpread: 0,
    burnoutRate: 0,
    baseIntensity: 0,
    emberFactor: 0,
    smokeFactor: 0,
    color: [30, 88, 158],
  },
  [FUEL_TYPE.ROCK]: {
    name: 'Bare Rock / Granite',
    baseSpread: 0,
    burnoutRate: 0,
    baseIntensity: 0,
    emberFactor: 0,
    smokeFactor: 0,
    color: [110, 118, 128],
  },
  [FUEL_TYPE.GRASS]: {
    name: 'Fine Cured Grass',
    baseSpread: 1.95,
    burnoutRate: 0.24,
    baseIntensity: 0.54,
    emberFactor: 0.25,
    smokeFactor: 0.55,
    color: [204, 178, 72],
  },
  [FUEL_TYPE.CHAPARRAL]: {
    name: 'Dense Chaparral / Brush',
    baseSpread: 1.38,
    burnoutRate: 0.105,
    baseIntensity: 1.0,
    emberFactor: 0.88,
    smokeFactor: 0.95,
    color: [148, 116, 62],
  },
  [FUEL_TYPE.TIMBER]: {
    name: 'Conifer Timber Litter',
    baseSpread: 0.94,
    burnoutRate: 0.058,
    baseIntensity: 0.92,
    emberFactor: 1.05,
    smokeFactor: 1.15,
    color: [44, 118, 68],
  },
  [FUEL_TYPE.WUI]: {
    name: 'WUI (Structures / Town)',
    baseSpread: 1.1,
    burnoutRate: 0.045,
    baseIntensity: 0.98,
    emberFactor: 1.15,
    smokeFactor: 1.25,
    color: [216, 108, 172],
  },
};

interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  age: number;
  maxAge: number;
  density: number;
  warmth: number; // orange-grey convective glow near flame base
}

// Smooth 256-step blackbody thermal LUT for natural continuous wildfire rendering
// Index 0..255 maps from deep cooling smoldering ember -> crimson -> vivid orange -> incandescent gold-white
const FLAME_LUT_R = new Uint8Array(256);
const FLAME_LUT_G = new Uint8Array(256);
const FLAME_LUT_B = new Uint8Array(256);
const FLAME_LUT_A = new Uint8Array(256);

(function buildFlameLUT() {
  const stops: [number, number, number, number, number][] = [
    // [t, r, g, b, a]
    [0.0, 26, 20, 22, 165],
    [0.14, 92, 18, 12, 195],
    [0.32, 188, 36, 10, 222],
    [0.54, 242, 92, 12, 238],
    [0.74, 255, 168, 28, 246],
    [0.9, 255, 228, 105, 252],
    [1.0, 255, 250, 215, 255],
  ];
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const f = s1[0] > s0[0] ? (t - s0[0]) / (s1[0] - s0[0]) : 0;
    FLAME_LUT_R[i] = Math.round(s0[1] + (s1[1] - s0[1]) * f);
    FLAME_LUT_G[i] = Math.round(s0[2] + (s1[2] - s0[2]) * f);
    FLAME_LUT_B[i] = Math.round(s0[3] + (s1[3] - s0[3]) * f);
    FLAME_LUT_A[i] = Math.round(s0[4] + (s1[4] - s0[4]) * f);
  }
})();

// Deterministic hash & fractal value noise for realistic organic micro-fuels & fingering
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

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * valueNoise2d(x * freq, y * freq, seed + i * 19.3);
    freq *= 2.04;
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

// 16-direction isotropic neighborhood (8 immediate + 8 knight-step outer ring)
// Eliminates octagonal/square grid artifacts and creates crisp organic elliptical fire fronts!
const SPREAD_OFFSETS: [number, number, number, number][] = [
  // [dx, dy, dist, weight]
  [-1, 0, 1.0, 1.0],
  [1, 0, 1.0, 1.0],
  [0, -1, 1.0, 1.0],
  [0, 1, 1.0, 1.0],
  [-1, -1, 1.4142, 0.92],
  [1, -1, 1.4142, 0.92],
  [-1, 1, 1.4142, 0.92],
  [1, 1, 1.4142, 0.92],
  // Subtle knight-move ring (only transfers across open unblocked fuel for smooth curvature)
  [-2, -1, 2.2361, 0.24],
  [-2, 1, 2.2361, 0.24],
  [2, -1, 2.2361, 0.24],
  [2, 1, 2.2361, 0.24],
  [-1, -2, 2.2361, 0.24],
  [1, -2, 2.2361, 0.24],
  [-1, 2, 2.2361, 0.24],
  [1, 2, 2.2361, 0.24],
];

export class FireSimulationEngine {
  readonly width = GRID_W;
  readonly height = GRID_H;
  readonly size = GRID_W * GRID_H;

  scenario: WildfireScenario;
  cellMetersX = 35;
  cellMetersY = 35;
  cellAcres = 0.3;

  // Core simulation grids
  state: Uint8Array;
  fuelType: Uint8Array;
  elevation: Float32Array;
  /** Per-cell organic fuel load & combustibility variance (0.45..1.55) for natural fingering & unburned pockets */
  fuelHeterogeneity: Float32Array;
  /** Static high-frequency noise (0..1) for zero-overhead flame texture & glowing ember coals */
  microNoise: Float32Array;
  ignitionProgress: Float32Array;
  fuelRemaining: Float32Array;
  /** Tracks residual thermal glow after burnout (1.0 -> 0.0) for realistic cooling coals */
  coalHeat: Float32Array;
  intensity: Float32Array;
  firebreak: Float32Array;
  retardant: Float32Array;
  moistureBoost: Float32Array;
  isBackburn: Uint8Array;
  private deltaIgnition: Float32Array;

  // Dynamic active bounding box for blazing-fast high-res stepping
  private activeMinX = GRID_W;
  private activeMaxX = 0;
  private activeMinY = GRID_H;
  private activeMaxY = 0;

  activeEmbers: ActiveEmber[] = [];
  smokePuffs: SmokePuff[] = [];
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
  private smokeCanvas: HTMLCanvasElement | null = null;

  constructor(scenario: WildfireScenario) {
    this.scenario = scenario;
    this.state = new Uint8Array(this.size);
    this.fuelType = new Uint8Array(this.size);
    this.elevation = new Float32Array(this.size);
    this.fuelHeterogeneity = new Float32Array(this.size);
    this.microNoise = new Float32Array(this.size);
    this.ignitionProgress = new Float32Array(this.size);
    this.fuelRemaining = new Float32Array(this.size);
    this.coalHeat = new Float32Array(this.size);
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
    this.cellAcres = (this.cellMetersX * this.cellMetersY) / 4046.8564;
  }

  private expandActiveBox(x: number, y: number, pad = 4): void {
    if (x - pad < this.activeMinX) this.activeMinX = Math.max(2, x - pad);
    if (x + pad > this.activeMaxX) this.activeMaxX = Math.min(this.width - 3, x + pad);
    if (y - pad < this.activeMinY) this.activeMinY = Math.max(2, y - pad);
    if (y + pad > this.activeMaxY) this.activeMaxY = Math.min(this.height - 3, y + pad);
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
    this.smokePuffs = [];
    this.activeMinX = this.width;
    this.activeMaxX = 0;
    this.activeMinY = this.height;
    this.activeMaxY = 0;

    this.state.fill(CELL_STATE.UNBURNED);
    this.ignitionProgress.fill(0);
    this.fuelRemaining.fill(1);
    this.coalHeat.fill(0);
    this.intensity.fill(0);
    this.firebreak.fill(0);
    this.retardant.fill(0);
    this.moistureBoost.fill(0);
    this.isBackburn.fill(0);

    let seed = 17;
    for (let i = 0; i < this.scenario.id.length; i++) {
      seed = (seed * 31 + this.scenario.id.charCodeAt(i)) % 9973;
    }

    let wuiTotal = 0;

    for (let y = 0; y < this.height; y++) {
      const ny = y / (this.height - 1);
      for (let x = 0; x < this.width; x++) {
        const nx = x / (this.width - 1);
        const idx = y * this.width + x;

        const macro = fbm(nx * 5.2, ny * 5.2, seed, 4);
        const mid = fbm(nx * 14.5, ny * 14.5, seed + 53, 3);
        const fine = fbm(nx * 36.0, ny * 36.0, seed + 131, 2);
        this.microNoise[idx] = fine;

        // Multi-scale organic fuel heterogeneity creates realistic fingering, bays & occasional unburned pockets
        const patchiness = 0.52 + mid * 0.72 + (fine - 0.5) * 0.42;
        this.fuelHeterogeneity[idx] = Math.max(0.32, Math.min(1.62, patchiness));

        let elevNorm = 0.25 + macro * 0.42 + mid * 0.09 + fine * 0.03;
        let fuel: FuelTypeId = this.scenario.dominantFuel;

        if (fuel === FUEL_TYPE.TIMBER && mid > 0.67) fuel = FUEL_TYPE.CHAPARRAL;
        if (fuel === FUEL_TYPE.CHAPARRAL && mid < 0.28) fuel = FUEL_TYPE.GRASS;

        // Natural rocky micro-outcrops on very high peaks / steep ridges
        if (macro > 0.78 && fine > 0.74 && fuel !== FUEL_TYPE.WUI) {
          fuel = FUEL_TYPE.ROCK;
        }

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
            const edgeNoise = (mid - 0.5) * 0.34 + (fine - 0.5) * 0.14;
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
          this.fuelRemaining[idx] = 0.78 + mid * 0.36 + (fine - 0.5) * 0.16;
          if (fuel === FUEL_TYPE.WUI) wuiTotal++;
        }
      }
    }

    this.wuiCellsTotal = wuiTotal;
  }

  /** Optional real Mapbox DEM terrain elevation injection when Mapbox 3D terrain is ready. */
  applyElevationSampler(sampler: (lng: number, lat: number) => number | null): void {
    const [west, south, east, north] = this.scenario.bounds;
    const step = 6;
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
  igniteAt(lng: number, lat: number, radiusCells = 3, isBackburn = false): boolean {
    const pt = this.lngLatToGrid(lng, lat);
    if (!pt) return false;
    let ignited = false;

    for (let dy = -radiusCells; dy <= radiusCells; dy++) {
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        if (dx * dx + dy * dy > radiusCells * radiusCells + 0.5) continue;
        const gx = pt.x + dx;
        const gy = pt.y + dy;
        if (gx < 2 || gx >= this.width - 2 || gy < 2 || gy >= this.height - 2) continue;
        const idx = gy * this.width + gx;
        if (this.state[idx] === CELL_STATE.UNBURNED && this.fuelRemaining[idx] > 0.05) {
          this.state[idx] = CELL_STATE.BURNING;
          this.ignitionProgress[idx] = 1.0;
          this.intensity[idx] = isBackburn ? 0.48 : 0.82;
          this.moistureBoost[idx] = 0;
          if (isBackburn) this.isBackburn[idx] = 1;
          this.expandActiveBox(gx, gy, 6);
          ignited = true;
        }
      }
    }
    return ignited;
  }

  /** Apply a helicopter water bucket drop at [lng, lat] */
  applyWaterDrop(lng: number, lat: number, radiusCells = 8.5): boolean {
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
        // Organic water splash edge via microNoise
        const falloff =
          1 - Math.sqrt(d2) / (radiusCells + 0.5) + (this.microNoise[idx] - 0.5) * 0.18;
        if (falloff <= 0.05) continue;

        this.moistureBoost[idx] = Math.min(1.0, this.moistureBoost[idx] + 0.95 * falloff + 0.22);

        if (this.state[idx] === CELL_STATE.BURNING) {
          if (falloff > 0.22 || this.intensity[idx] < 0.95) {
            this.state[idx] = this.fuelRemaining[idx] < 0.45 ? CELL_STATE.BURNED : CELL_STATE.UNBURNED;
            this.intensity[idx] = 0;
            this.coalHeat[idx] *= 0.15;
            this.ignitionProgress[idx] = 0;
            this.tacticsStopsCount++;
          } else {
            this.intensity[idx] *= 0.28;
          }
        } else if (this.state[idx] === CELL_STATE.UNBURNED) {
          this.ignitionProgress[idx] *= 0.18;
        }
      }
    }
    return true;
  }

  /** Rasterize a drawn tactical line (dozer, handline, retardant, backburn) onto the high-res grid */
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
          // Wide watertight mineral-soil break (~4 cells at 384x312 prevents diagonal & knight-step leaks)
          this.stampBrush(cx, cy, 3.8, (idx) => {
            if (this.state[idx] === CELL_STATE.UNBURNED || this.state[idx] === CELL_STATE.BURNING) {
              this.firebreak[idx] = Math.max(this.firebreak[idx], 0.98);
              this.fuelRemaining[idx] = 0;
              this.ignitionProgress[idx] = 0;
              if (this.state[idx] === CELL_STATE.BURNING && this.intensity[idx] < 1.05) {
                this.state[idx] = CELL_STATE.BURNED;
                this.intensity[idx] = 0;
                this.coalHeat[idx] = 0.2;
              }
            }
          });
        } else if (line.type === 'handline') {
          this.stampBrush(cx, cy, 2.5, (idx) => {
            if (this.state[idx] === CELL_STATE.UNBURNED) {
              this.firebreak[idx] = Math.max(this.firebreak[idx], 0.78);
              this.fuelRemaining[idx] = Math.min(this.fuelRemaining[idx], 0.08);
              this.ignitionProgress[idx] = 0;
            }
          });
        } else if (line.type === 'retardant') {
          this.stampBrush(cx, cy, 4.6, (idx) => {
            if (this.state[idx] !== CELL_STATE.WATER && this.state[idx] !== CELL_STATE.ROCK) {
              this.retardant[idx] = 1.0;
              if (this.state[idx] === CELL_STATE.BURNING) {
                this.intensity[idx] *= 0.35;
              } else {
                this.ignitionProgress[idx] *= 0.22;
              }
            }
          });
        } else if (line.type === 'backburn') {
          this.stampBrush(cx, cy, 2.2, (idx, gx, gy) => {
            if (
              this.state[idx] === CELL_STATE.UNBURNED &&
              this.firebreak[idx] < 0.5 &&
              this.fuelRemaining[idx] > 0.1
            ) {
              this.state[idx] = CELL_STATE.BURNING;
              this.ignitionProgress[idx] = 1.0;
              this.intensity[idx] = 0.48;
              this.isBackburn[idx] = 1;
              this.expandActiveBox(gx, gy, 5);
            }
          });
        }
      }
    }
  }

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

  private stampBrush(
    cx: number,
    cy: number,
    radius: number,
    fn: (idx: number, gx: number, gy: number) => void
  ): void {
    const r = Math.ceil(radius);
    const r2 = radius * radius;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const gx = cx + dx;
        const gy = cy + dy;
        if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
        fn(gy * this.width + gx, gx, gy);
      }
    }
  }

  /**
   * Advance the wildfire simulation by dtMinutes using Rothermel elliptical wind/slope alignment,
   * 16-direction isotropic propagation, dynamic wind gust turbulence, ember spotting & convective smoke plumes.
   */
  step(dtMinutes: number, weather: WeatherState, markers: TacticalMarker[]): void {
    this.simMinutes += dtMinutes;

    // 1. Active Engine Crew defense halos
    for (const m of markers) {
      if (m.type !== 'engine') continue;
      const pt = this.lngLatToGrid(m.lng, m.lat);
      if (!pt) continue;
      this.stampBrush(pt.x, pt.y, 9.2, (idx) => {
        this.moistureBoost[idx] = Math.min(1.0, this.moistureBoost[idx] + 0.3 * dtMinutes);
        if (this.state[idx] === CELL_STATE.BURNING && this.intensity[idx] < 1.18) {
          this.intensity[idx] -= 0.52 * dtMinutes;
          if (this.intensity[idx] <= 0.12) {
            this.state[idx] = this.fuelRemaining[idx] < 0.45 ? CELL_STATE.BURNED : CELL_STATE.UNBURNED;
            this.intensity[idx] = 0;
            this.coalHeat[idx] *= 0.25;
            this.ignitionProgress[idx] = 0;
            this.tacticsStopsCount++;
          }
        } else if (this.state[idx] === CELL_STATE.UNBURNED && this.ignitionProgress[idx] > 0) {
          this.ignitionProgress[idx] = Math.max(0, this.ignitionProgress[idx] - 0.38 * dtMinutes);
        }
      });
    }

    // 2. Dynamic atmospheric wind gust turbulence (natural pulsing & meandering)
    const gustWave = Math.sin(this.simMinutes * 0.42) * 0.1 + Math.sin(this.simMinutes * 1.17) * 0.05;
    const effectiveWindMph = Math.max(0, weather.windSpeedMph * (1 + gustWave));
    const dirJitterDeg = Math.sin(this.simMinutes * 0.28) * 6.5 + Math.cos(this.simMinutes * 0.71) * 3.2;

    const fromRad = ((weather.windDirectionDeg + dirJitterDeg) * Math.PI) / 180;
    const windDx = -Math.sin(fromRad);
    const windDy = Math.cos(fromRad);

    // Rothermel-Alexander fire ellipse eccentricity from wind speed
    const effMoisture = Math.min(
      35,
      weather.fuelMoisturePct + weather.precipitation * 18 + Math.max(0, (weather.humidityPct - 50) * 0.12)
    );
    const moistureFactor = Math.max(0.06, Math.pow(Math.max(0, 1 - effMoisture / 32), 1.45) * 1.42);
    const tempFactor = 0.72 + ((weather.temperatureF - 35) / 85) * 0.55;
    const windFactor = Math.pow(effectiveWindMph / 13.5, 1.32);

    // Length-to-breadth ellipse eccentricity (0 = circular in calm wind, -> 0.88 in extreme gales)
    const lbRatio = 1 + Math.min(7.5, Math.pow(effectiveWindMph / 10, 1.18) * 0.65);
    const ecc = Math.sqrt(Math.max(0, 1 - 1 / (lbRatio * lbRatio)));

    const avgCellM = (this.cellMetersX + this.cellMetersY) * 0.5;
    // Calibrated for 384x312 high-res 16-neighbor kernel so acreage matches historical benchmarks
    const simScale = (dtMinutes * 3.35) / avgCellM;

    const hasActiveBox = this.activeMinX <= this.activeMaxX && this.activeMinY <= this.activeMaxY;
    if (hasActiveBox) {
      const minY = Math.max(2, this.activeMinY);
      const maxY = Math.min(this.height - 3, this.activeMaxY);
      const minX = Math.max(2, this.activeMinX);
      const maxX = Math.min(this.width - 3, this.activeMaxX);

      // Clear only the active region of scratch deltaIgnition
      for (let y = minY - 2; y <= maxY + 2; y++) {
        this.deltaIgnition.fill(0, y * this.width + (minX - 2), y * this.width + (maxX + 3));
      }

      // 3. Propagate thermal energy across 16-direction isotropic neighborhood
      for (let y = minY; y <= maxY; y++) {
        const rowOffset = y * this.width;
        for (let x = minX; x <= maxX; x++) {
          const idx = rowOffset + x;
          if (this.state[idx] !== CELL_STATE.BURNING) continue;

          const srcFuel = FUEL_PROPS[this.fuelType[idx] as FuelTypeId];
          const srcElev = this.elevation[idx];
          const isBack = this.isBackburn[idx] === 1;
          const srcIntensity = Math.max(0.24, this.intensity[idx]);

          // Subtle convective smoke puff emission from active high-energy head cells
          if (
            this.smokePuffs.length < 115 &&
            srcFuel.smokeFactor > 0 &&
            srcIntensity > 0.42 &&
            Math.random() < 0.0042 * srcFuel.smokeFactor * dtMinutes
          ) {
            const driftSpeed = (0.38 + effectiveWindMph / 24) * (0.78 + Math.random() * 0.44);
            this.smokePuffs.push({
              x,
              y,
              vx: windDx * driftSpeed + (Math.random() - 0.5) * 0.14,
              vy: windDy * driftSpeed + (Math.random() - 0.5) * 0.14,
              radius: 3.5 + Math.random() * 2.5,
              maxRadius: 16 + Math.random() * 20 + effectiveWindMph * 0.2,
              age: 0,
              maxAge: 20 + Math.random() * 22,
              density: Math.min(0.46, (0.18 + srcIntensity * 0.18) * srcFuel.smokeFactor),
              warmth: srcIntensity > 0.78 ? 0.55 : 0.25,
            });
          }

          for (let k = 0; k < SPREAD_OFFSETS.length; k++) {
            const [ox, oy, dist, kernelW] = SPREAD_OFFSETS[k];
            const nx = x + ox;
            const ny = y + oy;
            const nIdx = ny * this.width + nx;

            if (this.state[nIdx] !== CELL_STATE.UNBURNED) continue;

            // For knight-move outer neighbors (k >= 8), ensure midpoint is NOT a firebreak/water/rock barrier!
            if (k >= 8) {
              const midIdx = (y + Math.round(oy * 0.5)) * this.width + (x + Math.round(ox * 0.5));
              if (
                this.state[midIdx] === CELL_STATE.WATER ||
                this.state[midIdx] === CELL_STATE.ROCK ||
                this.firebreak[midIdx] > 0.45
              ) {
                continue;
              }
            }

            const dstFuelId = this.fuelType[nIdx] as FuelTypeId;
            const dstFuel = FUEL_PROPS[dstFuelId];
            if (dstFuel.baseSpread <= 0) continue;

            const ux = ox / dist;
            const uy = oy / dist;

            // True Rothermel polar ellipse wind velocity profile: R(theta) = (1 - e) / (1 - e * cos(theta))
            const cosWind = ux * windDx + uy * windDy;
            const ellipseFactor = (1 - ecc * 0.82) / Math.max(0.14, 1 - ecc * 0.86 * cosWind);
            const windMult = isBack
              ? 0.58 + 0.42 * ellipseFactor
              : (0.72 + windFactor * 0.44) * ellipseFactor;

            // Topographic slope effect + Wind-Slope Alignment ("chimney/chute" amplification!)
            const dElev = this.elevation[nIdx] - srcElev;
            const slopeTan = dElev / (dist * avgCellM);
            let slopeMult = 1.0;
            if (slopeTan > 0) {
              // Upslope preheating + convective alignment boost when wind blows uphill
              const alignBoost = cosWind > 0.2 ? 1 + cosWind * Math.min(0.85, slopeTan * 1.4) : 1.0;
              slopeMult = Math.min(4.2, Math.exp(slopeTan * 3.25) * alignBoost);
            } else {
              slopeMult = Math.max(0.58, 1 + slopeTan * 0.72);
            }

            // Firebreak resistance
            let barrierMult = 1.0;
            const fb = this.firebreak[nIdx];
            if (fb > 0.05) {
              const breachPressure = srcIntensity * (1 + windFactor * Math.max(0, cosWind) * 0.32);
              if (fb > 0.85) {
                if (breachPressure > 3.1) {
                  barrierMult = 0.05;
                } else {
                  barrierMult = 0.0;
                  this.tacticsStopsCount++;
                }
              } else {
                if (breachPressure > 1.75) {
                  barrierMult = 0.14;
                } else {
                  barrierMult = 0.0;
                  this.tacticsStopsCount++;
                }
              }
            }

            const ret = this.retardant[nIdx];
            const retardantMult = ret > 0.05 ? Math.max(0.05, 1 - ret * 0.94) : 1.0;
            if (ret > 0.05) {
              this.retardant[nIdx] = Math.max(0, ret - 0.007 * srcIntensity * dtMinutes);
            }

            const moist = this.moistureBoost[nIdx];
            const waterMult = moist > 0.05 ? Math.max(0.02, 1 - moist * 0.97) : 1.0;

            // Natural fuel patchiness creates organic fingering & small unburned pockets!
            const hetero = this.fuelHeterogeneity[nIdx];

            const rate =
              dstFuel.baseSpread *
              hetero *
              moistureFactor *
              tempFactor *
              windMult *
              slopeMult *
              barrierMult *
              retardantMult *
              waterMult *
              (0.62 + 0.46 * srcIntensity);

            const jitter = 0.86 + 0.28 * Math.random();
            this.deltaIgnition[nIdx] += (rate * simScale * kernelW * jitter) / dist;
          }

          // 4. Ember Spotting Generation (firebrands lofted by convective plume)
          if (
            !isBack &&
            effectiveWindMph >= 15 &&
            weather.precipitation < 0.15 &&
            this.activeEmbers.length < 220
          ) {
            const spotChance =
              srcFuel.emberFactor *
              srcIntensity *
              Math.max(0, (effectiveWindMph - 12) / 55) *
              (weather.hainesIndex / 5) *
              moistureFactor *
              0.0014 *
              dtMinutes;

            if (Math.random() < spotChance) {
              const speedCells = (effectiveWindMph / 12.5) * (0.72 + Math.random() * 0.72);
              const spreadAngle = (Math.random() - 0.5) * 0.32;
              const cosA = Math.cos(spreadAngle);
              const sinA = Math.sin(spreadAngle);
              const evx = (windDx * cosA - windDy * sinA) * speedCells;
              const evy = (windDx * sinA + windDy * cosA) * speedCells;
              const maxLife = 8 + Math.random() * (effectiveWindMph * 0.34 + weather.hainesIndex * 2.8);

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

          // 5. Fuel consumption & transition to cooling smoldering coals
          const burnout =
            srcFuel.burnoutRate *
            0.36 *
            dtMinutes *
            (0.75 + 0.5 * moistureFactor) *
            (1 + weather.precipitation * 3.5);
          this.fuelRemaining[idx] -= burnout;

          if (
            weather.precipitation > 0.25 &&
            this.intensity[idx] < 0.65 &&
            Math.random() < weather.precipitation * 0.35 * dtMinutes
          ) {
            this.state[idx] = this.fuelRemaining[idx] < 0.5 ? CELL_STATE.BURNED : CELL_STATE.UNBURNED;
            this.intensity[idx] = 0;
            this.coalHeat[idx] = 0.25;
            continue;
          }

          if (this.fuelRemaining[idx] <= 0) {
            this.fuelRemaining[idx] = 0;
            this.state[idx] = CELL_STATE.BURNED;
            this.intensity[idx] = 0;
            this.coalHeat[idx] = 0.92; // Starts hot and glows as embers before cooling to ash!
          } else {
            const targetInt = Math.min(
              1.28,
              srcFuel.baseIntensity *
                (0.75 + 0.45 * this.fuelHeterogeneity[idx]) *
                Math.min(1, this.fuelRemaining[idx] * 2.1) *
                (0.54 + Math.min(0.88, windFactor * 0.28)) *
                moistureFactor *
                (isBack ? 0.52 : 1.0)
            );
            this.intensity[idx] = this.intensity[idx] * 0.74 + targetInt * 0.26;
          }
        }
      }

      // 6. Commit ignitions inside expanded active box
      const cMinY = Math.max(2, minY - 2);
      const cMaxY = Math.min(this.height - 3, maxY + 2);
      const cMinX = Math.max(2, minX - 2);
      const cMaxX = Math.min(this.width - 3, maxX + 2);
      for (let y = cMinY; y <= cMaxY; y++) {
        const row = y * this.width;
        for (let x = cMinX; x <= cMaxX; x++) {
          const i = row + x;
          if (this.state[i] === CELL_STATE.UNBURNED && this.deltaIgnition[i] > 0) {
            this.ignitionProgress[i] += this.deltaIgnition[i];
            if (this.ignitionProgress[i] >= 1.0) {
              this.state[i] = CELL_STATE.BURNING;
              this.ignitionProgress[i] = 1.0;
              const fuelP = FUEL_PROPS[this.fuelType[i] as FuelTypeId];
              this.intensity[i] = Math.min(
                1.22,
                fuelP.baseIntensity * (0.68 + windFactor * 0.22) * moistureFactor
              );
              this.expandActiveBox(x, y, 4);
            }
          }
        }
      }
    }

    // 7. Cool smoldering coals & evaporate temporary moisture boosts across grid
    const evapRate = (0.015 + (weather.temperatureF - 40) * 0.0004) * dtMinutes;
    const coalCoolRate = (0.032 + weather.precipitation * 0.25) * dtMinutes;
    for (let i = 0; i < this.size; i++) {
      if (this.moistureBoost[i] > 0) {
        this.moistureBoost[i] = Math.max(0, this.moistureBoost[i] - evapRate);
      }
      if (this.coalHeat[i] > 0) {
        this.coalHeat[i] = Math.max(0, this.coalHeat[i] - coalCoolRate);
      }
    }

    // 8. Advance glowing flying embers & trigger downwind spot fires
    const nextEmbers: ActiveEmber[] = [];
    for (const e of this.activeEmbers) {
      e.x += e.vx * dtMinutes * 1.1;
      e.y += e.vy * dtMinutes * 1.1;
      e.life += dtMinutes * 1.35;

      const gx = Math.round(e.x);
      const gy = Math.round(e.y);
      if (gx < 2 || gx >= this.width - 2 || gy < 2 || gy >= this.height - 2) continue;

      if (e.life >= e.maxLife) {
        const idx = gy * this.width + gx;
        if (this.state[idx] === CELL_STATE.UNBURNED && this.firebreak[idx] < 0.5) {
          const retPenalty = 1 - this.retardant[idx] * 0.92;
          const wetPenalty = 1 - this.moistureBoost[idx] * 0.95;
          const igniteProb = 0.26 * moistureFactor * retPenalty * wetPenalty;
          if (Math.random() < igniteProb) {
            this.state[idx] = CELL_STATE.BURNING;
            this.ignitionProgress[idx] = 1.0;
            this.intensity[idx] = 0.65;
            this.expandActiveBox(gx, gy, 5);
            this.spotFiresCount++;
          }
        }
      } else {
        nextEmbers.push(e);
      }
    }
    this.activeEmbers = nextEmbers;

    // 9. Advance drifting convective smoke puffs downwind
    const nextSmoke: SmokePuff[] = [];
    for (const sp of this.smokePuffs) {
      sp.x += sp.vx * dtMinutes * 1.4;
      sp.y += sp.vy * dtMinutes * 1.4;
      sp.age += dtMinutes * 0.9;
      const frac = Math.min(1, sp.age / sp.maxAge);
      sp.radius = 3.5 + (sp.maxRadius - 3.5) * Math.pow(frac, 0.72);
      if (
        sp.age < sp.maxAge &&
        sp.x > -40 &&
        sp.x < this.width + 40 &&
        sp.y > -40 &&
        sp.y < this.height + 40
      ) {
        nextSmoke.push(sp);
      }
    }
    this.smokePuffs = nextSmoke;
  }

  /** Compute live firefighter telemetry metrics */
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

    const domFuel = FUEL_PROPS[this.scenario.dominantFuel];
    const effMoisture = Math.min(35, weather.fuelMoisturePct + weather.precipitation * 18);
    const moistF = Math.max(0.05, Math.pow(Math.max(0, 1 - effMoisture / 32), 1.45) * 1.4);
    const windF = Math.pow(weather.windSpeedMph / 12, 1.38);

    const rosChHr =
      burningCells === 0 && totalAffectedCells === 0
        ? 0
        : Number((domFuel.baseSpread * (4 + windF * 18) * moistF).toFixed(1));
    const rosMph = Number((rosChHr / 80).toFixed(2));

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

    const firelineIntensityBtu =
      flameLengthFt <= 0 ? 0 : Math.round(Math.pow(flameLengthFt / 0.45, 2.17));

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

    // Scale WUI structure density proportionally to finer 384x312 cell size (~1/3 area of 220x180)
    const structPerCell =
      this.scenario.id === 'camp-fire-2018' ? 2.6 : this.scenario.id === 'yarnell-hill-2013' ? 0.35 : 1.0;
    const wuiStructuresAtRisk = Math.round(this.wuiCellsTotal * structPerCell);
    const wuiStructuresLost = Math.round(wuiBurned * structPerCell);
    const wuiStructuresSaved = Math.max(0, wuiStructuresAtRisk - wuiStructuresLost);

    let safetyZoneThreatened = false;
    for (const m of markers) {
      if (m.type !== 'safety' && m.type !== 'icp') continue;
      const pt = this.lngLatToGrid(m.lng, m.lat);
      if (!pt) continue;
      let danger = false;
      for (let dy = -5; dy <= 5 && !danger; dy++) {
        for (let dx = -5; dx <= 5; dx++) {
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

    let evacZoneBreached = false;
    if (evacZones.length > 0 && burningCells > 0) {
      for (let y = 0; y < this.height && !evacZoneBreached; y += 6) {
        for (let x = 0; x < this.width && !evacZoneBreached; x += 6) {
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
   * Render high-definition wildfire visuals with smooth continuous blackbody thermal ramp,
   * translucent ash burn scar, twinkling residual coals, glowing ember streaks & drifting smoke plumes.
   */
  renderToCanvas(
    canvas: HTMLCanvasElement,
    options: { showFire: boolean; showSmoke: boolean; showFuelMap: boolean; timeSec: number }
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
    const tWave1 = Math.sin(options.timeSec * 9.5);
    const tWave2 = Math.cos(options.timeSec * 15.2);

    for (let i = 0; i < this.size; i++) {
      const p = i * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (options.showFuelMap) {
        const fuel = FUEL_PROPS[this.fuelType[i] as FuelTypeId];
        r = fuel.color[0];
        g = fuel.color[1];
        b = fuel.color[2];
        a = this.fuelType[i] === FUEL_TYPE.WATER ? 90 : 98;
      }

      const ret = this.retardant[i];
      if (ret > 0.05) {
        r = 220;
        g = 34;
        b = 62;
        a = Math.max(a, Math.round(ret * 185));
      }

      const moist = this.moistureBoost[i];
      if (moist > 0.08 && this.state[i] !== CELL_STATE.BURNING) {
        r = 56;
        g = 189;
        b = 248;
        a = Math.max(a, Math.round(moist * 130));
      }

      const fb = this.firebreak[i];
      if (fb > 0.45 && this.state[i] === CELL_STATE.UNBURNED) {
        r = fb > 0.85 ? 214 : 186;
        g = fb > 0.85 ? 168 : 148;
        b = fb > 0.85 ? 92 : 96;
        a = Math.max(a, 165);
      }

      if (options.showFire) {
        const st = this.state[i];
        const noise = this.microNoise[i];

        if (st === CELL_STATE.BURNED) {
          const coal = this.coalHeat[i];
          if (coal > 0.06 && noise > 0.56) {
            // Twinkling cooling ember hot-spots scattered through charred scar
            const twinkle = Math.max(0, coal * (0.75 + 0.25 * tWave1) * ((noise - 0.56) / 0.44));
            const lutIdx = Math.min(135, Math.floor(twinkle * 155));
            r = FLAME_LUT_R[lutIdx];
            g = FLAME_LUT_G[lutIdx];
            b = FLAME_LUT_B[lutIdx];
            a = Math.max(158, Math.round(160 + twinkle * 72));
          } else {
            // Translucent charred charcoal burn scar (lets satellite terrain relief subtly show through!)
            const ashVar = Math.round((noise - 0.5) * 14);
            r = 16 + ashVar;
            g = 14 + ashVar;
            b = 17 + ashVar;
            a = 156 + Math.round(noise * 24);
          }
        } else if (st === CELL_STATE.BURNING) {
          const rem = this.fuelRemaining[i];
          const isBack = this.isBackburn[i] === 1;
          const flicker = (noise > 0.5 ? tWave1 : tWave2) * 0.09 + (noise - 0.5) * 0.24;

          // Leading edge (high fuelRemaining) burns hottest & brightest; interior tapers smoothly into deep coals
          const edgeBoost = rem > 0.62 ? 0.22 : rem > 0.3 ? 0.05 : -0.18;
          const thermal = Math.max(
            0.05,
            Math.min(1.0, this.intensity[i] * 0.72 + edgeBoost + flicker)
          );

          if (isBack && thermal < 0.72) {
            // Controlled drip-torch backburn glow
            const lutIdx = Math.max(40, Math.min(195, Math.floor(thermal * 215)));
            r = FLAME_LUT_R[lutIdx];
            g = Math.min(255, FLAME_LUT_G[lutIdx] + 18);
            b = Math.min(255, FLAME_LUT_B[lutIdx] + 12);
            a = 228;
          } else {
            const lutIdx = Math.max(0, Math.min(255, Math.floor(thermal * 255)));
            r = FLAME_LUT_R[lutIdx];
            g = FLAME_LUT_G[lutIdx];
            b = FLAME_LUT_B[lutIdx];
            a = FLAME_LUT_A[lutIdx];
          }
        } else if (this.ignitionProgress[i] > 0.12) {
          // Soft radiant preheating shimmer immediately ahead of active flames
          const heat = this.ignitionProgress[i];
          const lutIdx = Math.min(165, Math.floor(heat * 165));
          r = FLAME_LUT_R[lutIdx];
          g = FLAME_LUT_G[lutIdx];
          b = FLAME_LUT_B[lutIdx];
          a = Math.max(a, Math.round(heat * heat * 185));
        }
      }

      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }

    ctx.putImageData(this.fireImageData, 0, 0);

    // Subtle downwind convective smoke plume (drawn smoothly over burn scar & downwind)
    if (options.showFire && options.showSmoke && this.smokePuffs.length > 0) {
      if (!this.smokeCanvas && typeof document !== 'undefined') {
        this.smokeCanvas = document.createElement('canvas');
        this.smokeCanvas.width = this.width;
        this.smokeCanvas.height = this.height;
      }
      ctx.save();
      for (const sp of this.smokePuffs) {
        const lifeFrac = sp.age / sp.maxAge;
        // Fade in quickly, dissipate softly downwind
        const alpha =
          sp.density *
          (lifeFrac < 0.15 ? lifeFrac / 0.15 : Math.pow(1 - lifeFrac, 1.25));
        if (alpha <= 0.015) continue;

        const grad = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, sp.radius);
        // Near flame base: subtle warm amber-charcoal tint; downwind: cool pale smoke grey
        const warmMix = Math.max(0, sp.warmth * (1 - lifeFrac * 1.8));
        const sr = Math.round(135 + warmMix * 95);
        const sg = Math.round(138 + warmMix * 32);
        const sb = Math.round(148 - warmMix * 45);
        grad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${sr}, ${sg}, ${sb}, ${(alpha * 0.45).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${sr}, ${sg}, ${sb}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Glowing flying firebrand ember streaks
    if (options.showFire && this.activeEmbers.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const e of this.activeEmbers) {
        const lifeFrac = Math.max(0.2, 1 - e.life / e.maxLife);
        ctx.strokeStyle = `rgba(255, 224, 120, ${lifeFrac.toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x - e.vx * 1.4, e.y - e.vy * 1.4);
        ctx.stroke();
      }
      ctx.restore();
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
