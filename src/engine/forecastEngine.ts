import {
  CELL_STATE,
  CorridorImpact,
  ForecastResult,
  FUEL_TYPE,
  FuelTypeId,
  SecondOrderStatus,
  SimulationMetrics,
  TacticalMarker,
  WeatherState,
} from '../types/simulation';
import { FireSimulationEngine, FUEL_PROPS } from './fireEngine';

const SHADOW_W = 96;
const SHADOW_H = 78;

interface ShadowRunOutput {
  arrivalMin: Float32Array; // Infinity = unburned, 0 = already burning/burned, >0 = minute reached
  acres1h: number;
  acres3h: number;
  wuiEtaMin: number | null;
  crownEtaMin: number | null;
}

/**
 * Downsample the live 384x312 engine onto a 96x78 shadow grid and step forward 180 simulated minutes
 * in ~8ms, accounting for terrain elevation, fuel models, upcoming weather shifts, and tactical lines.
 */
function runShadowSimulation(
  engine: FireSimulationEngine,
  currentWeather: WeatherState,
  markers: TacticalMarker[],
  includeTactics: boolean,
  autoWeatherTimeline: boolean
): ShadowRunOutput {
  const sw = SHADOW_W;
  const sh = SHADOW_H;
  const size = sw * sh;
  const scaleX = engine.width / sw;
  const scaleY = engine.height / sh;

  const fuel = new Uint8Array(size);
  const elev = new Float32Array(size);
  const fb = new Float32Array(size);
  const ret = new Float32Array(size);
  const engMoist = new Float32Array(size);
  const burnFrac = new Float32Array(size); // 0..1 (>=1 means burning/burned)
  const arrivalMin = new Float32Array(size);
  arrivalMin.fill(Infinity);

  let anyFire = false;

  // Downsample live grids (max-pooling fire & firebreaks so drawn lines never drop between cells!)
  for (let sy = 0; sy < sh; sy++) {
    const gy0 = Math.floor(sy * scaleY);
    const gy1 = Math.min(engine.height - 1, Math.floor((sy + 1) * scaleY));
    for (let sx = 0; sx < sw; sx++) {
      const gx0 = Math.floor(sx * scaleX);
      const gx1 = Math.min(engine.width - 1, Math.floor((sx + 1) * scaleX));
      const sIdx = sy * sw + sx;

      let maxFb = 0;
      let maxRet = 0;
      let maxMoist = 0;
      let hasBurning = false;
      let hasBurned = false;
      let maxProg = 0;
      let sumElev = 0;
      let count = 0;
      const centerIdx = Math.floor((gy0 + gy1) * 0.5) * engine.width + Math.floor((gx0 + gx1) * 0.5);
      fuel[sIdx] = engine.fuelType[centerIdx];

      for (let gy = gy0; gy <= gy1; gy++) {
        const row = gy * engine.width;
        for (let gx = gx0; gx <= gx1; gx++) {
          const idx = row + gx;
          sumElev += engine.elevation[idx];
          count++;
          const st = engine.state[idx];
          if (st === CELL_STATE.BURNING) hasBurning = true;
          else if (st === CELL_STATE.BURNED) hasBurned = true;
          if (engine.ignitionProgress[idx] > maxProg) maxProg = engine.ignitionProgress[idx];
          if (includeTactics) {
            if (engine.firebreak[idx] > maxFb) maxFb = engine.firebreak[idx];
            if (engine.retardant[idx] > maxRet) maxRet = engine.retardant[idx];
            if (engine.moistureBoost[idx] > maxMoist) maxMoist = engine.moistureBoost[idx];
          }
        }
      }

      elev[sIdx] = sumElev / Math.max(1, count);
      fb[sIdx] = maxFb;
      ret[sIdx] = maxRet;
      engMoist[sIdx] = maxMoist;

      if (hasBurning || hasBurned) {
        burnFrac[sIdx] = 1.0;
        arrivalMin[sIdx] = 0;
        anyFire = true;
      } else {
        burnFrac[sIdx] = maxProg * 0.85;
      }
    }
  }

  // Stamp engine crew defense halos onto shadow grid if tactics are enabled
  if (includeTactics) {
    for (const m of markers) {
      if (m.type !== 'engine') continue;
      const pt = engine.lngLatToGrid(m.lng, m.lat);
      if (!pt) continue;
      const sx = Math.round(pt.x / scaleX);
      const sy = Math.round(pt.y / scaleY);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx * dx + dy * dy > 5) continue;
          const nx = sx + dx;
          const ny = sy + dy;
          if (nx >= 0 && nx < sw && ny >= 0 && ny < sh) {
            engMoist[ny * sw + nx] = Math.max(engMoist[ny * sw + nx], 0.9);
          }
        }
      }
    }
  }

  // If no fire is lit yet, seed a preview ignition at scenario.defaultIgnition so Seer Forecast works pre-ignition!
  if (!anyFire) {
    const pt = engine.lngLatToGrid(
      engine.scenario.defaultIgnition[0],
      engine.scenario.defaultIgnition[1]
    );
    if (pt) {
      const sx = Math.max(1, Math.min(sw - 2, Math.round(pt.x / scaleX)));
      const sy = Math.max(1, Math.min(sh - 2, Math.round(pt.y / scaleY)));
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const i = (sy + dy) * sw + (sx + dx);
          if (fuel[i] !== FUEL_TYPE.WATER && fuel[i] !== FUEL_TYPE.ROCK) {
            burnFrac[i] = 1.0;
            arrivalMin[i] = 0;
          }
        }
      }
    }
  }

  const shadowCellM = ((engine.cellMetersX * scaleX) + (engine.cellMetersY * scaleY)) * 0.5;
  const shadowCellAcres = (engine.cellMetersX * scaleX * engine.cellMetersY * scaleY) / 4046.8564;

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

  const delta = new Float32Array(size);
  let w: WeatherState = { ...currentWeather };
  const startSimMin = engine.simMinutes;
  const stepMin = 5;
  const totalSteps = 36; // 180 simulated minutes (+3h)

  let wuiEtaMin: number | null = null;
  let crownEtaMin: number | null = null;

  for (let step = 1; step <= totalSteps; step++) {
    const elapsedFuture = step * stepMin;
    const absSimMin = startSimMin + elapsedFuture;

    // Apply scheduled upcoming weather shifts during shadow forecast
    if (autoWeatherTimeline && engine.scenario.weatherTimeline.length > 0) {
      for (const ev of engine.scenario.weatherTimeline) {
        if (ev.atMinutes > absSimMin - stepMin && ev.atMinutes <= absSimMin) {
          w = { ...w, ...ev.changes };
        }
      }
    }

    const fromRad = (w.windDirectionDeg * Math.PI) / 180;
    const windDx = -Math.sin(fromRad);
    const windDy = Math.cos(fromRad);

    const effMoisture = Math.min(
      35,
      w.fuelMoisturePct + w.precipitation * 18 + Math.max(0, (w.humidityPct - 50) * 0.12)
    );
    const moistureFactor = Math.max(0.06, Math.pow(Math.max(0, 1 - effMoisture / 32), 1.45) * 1.42);
    const tempFactor = 0.72 + ((w.temperatureF - 35) / 85) * 0.55;
    const windFactor = Math.pow(w.windSpeedMph / 13.5, 1.32);

    const lbRatio = 1 + Math.min(7.5, Math.pow(w.windSpeedMph / 10, 1.18) * 0.65);
    const ecc = Math.sqrt(Math.max(0, 1 - 1 / (lbRatio * lbRatio)));

    // Calibrated for 96x78 8-neighbor shadow grid to track 384x312 physics faithfully
    const simScale = (stepMin * 4.3) / shadowCellM;

    if (crownEtaMin === null && w.windSpeedMph >= 22 && w.humidityPct <= 20) {
      crownEtaMin = elapsedFuture;
    }

    delta.fill(0);

    for (let y = 1; y < sh - 1; y++) {
      const row = y * sw;
      for (let x = 1; x < sw - 1; x++) {
        const idx = row + x;
        // Only propagate from recently active perimeter cells (burning within last 55 min)
        const arr = arrivalMin[idx];
        if (!Number.isFinite(arr) || elapsedFuture - arr > 65) continue;

        const srcElev = elev[idx];
        for (let k = 0; k < 8; k++) {
          const [ox, oy, dist] = offsets[k];
          const nIdx = (y + oy) * sw + (x + ox);
          if (burnFrac[nIdx] >= 1.0) continue;

          const dstFuel = FUEL_PROPS[fuel[nIdx] as FuelTypeId];
          if (dstFuel.baseSpread <= 0) continue;

          const ux = ox / dist;
          const uy = oy / dist;
          const cosWind = ux * windDx + uy * windDy;
          const ellipseFactor = (1 - ecc * 0.82) / Math.max(0.14, 1 - ecc * 0.86 * cosWind);
          const windMult = (0.72 + windFactor * 0.44) * ellipseFactor;

          const slopeTan = (elev[nIdx] - srcElev) / (dist * shadowCellM);
          const slopeMult =
            slopeTan > 0
              ? Math.min(4.0, Math.exp(slopeTan * 3.1))
              : Math.max(0.58, 1 + slopeTan * 0.72);

          let barrierMult = 1.0;
          if (fb[nIdx] > 0.85) {
            barrierMult = windFactor > 2.8 && cosWind > 0.5 ? 0.08 : 0.0;
          } else if (fb[nIdx] > 0.5) {
            barrierMult = windFactor > 1.5 && cosWind > 0.4 ? 0.18 : 0.0;
          }

          const retMult = ret[nIdx] > 0.05 ? Math.max(0.06, 1 - ret[nIdx] * 0.92) : 1.0;
          const engMult = engMoist[nIdx] > 0.4 ? 0.08 : 1.0;

          const rate =
            dstFuel.baseSpread *
            moistureFactor *
            tempFactor *
            windMult *
            slopeMult *
            barrierMult *
            retMult *
            engMult;

          delta[nIdx] += (rate * simScale) / dist;
        }
      }
    }

    for (let i = 0; i < size; i++) {
      if (burnFrac[i] < 1.0 && delta[i] > 0) {
        burnFrac[i] += delta[i];
        if (burnFrac[i] >= 1.0) {
          burnFrac[i] = 1.0;
          arrivalMin[i] = elapsedFuture;
          if (wuiEtaMin === null && fuel[i] === FUEL_TYPE.WUI) {
            wuiEtaMin = elapsedFuture;
          }
        }
      }
    }
  }

  let cells1h = 0;
  let cells3h = 0;
  for (let i = 0; i < size; i++) {
    if (arrivalMin[i] <= 60) cells1h++;
    if (arrivalMin[i] <= 180) cells3h++;
  }

  return {
    arrivalMin,
    acres1h: Math.round(cells1h * shadowCellAcres),
    acres3h: Math.round(cells3h * shadowCellAcres),
    wuiEtaMin,
    crownEtaMin,
  };
}

/**
 * Extract smooth organic GeoJSON contour polygon rings around all cells with arrivalMin <= thresholdMin
 * using radial-hull / marching-squares boundary tracing + Chaikin corner-smoothing.
 */
function extractSmoothContours(
  arrivalMin: Float32Array,
  thresholdMin: number,
  bounds: [number, number, number, number]
): [number, number][][] {
  const sw = SHADOW_W;
  const sh = SHADOW_H;
  const [west, south, east, north] = bounds;

  const toLngLat = (gx: number, gy: number): [number, number] => [
    west + (gx / (sw - 1)) * (east - west),
    north - (gy / (sh - 1)) * (north - south),
  ];

  // Marching-squares iso-segment extraction at binary threshold -> chain into closed loops
  const segs: Map<string, [number, number][]> = new Map();
  const keyOf = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k1 = keyOf(x1, y1);
    const list = segs.get(k1);
    if (list) list.push([x2, y2]);
    else segs.set(k1, [[x2, y2]]);
  };

  const inside = (x: number, y: number) =>
    x >= 0 && x < sw && y >= 0 && y < sh && arrivalMin[y * sw + x] <= thresholdMin;

  for (let y = 0; y < sh - 1; y++) {
    for (let x = 0; x < sw - 1; x++) {
      const a = inside(x, y) ? 1 : 0;
      const b = inside(x + 1, y) ? 2 : 0;
      const c = inside(x + 1, y + 1) ? 4 : 0;
      const d = inside(x, y + 1) ? 8 : 0;
      const code = a | b | c | d;
      if (code === 0 || code === 15) continue;

      const top: [number, number] = [x + 0.5, y];
      const right: [number, number] = [x + 1, y + 0.5];
      const bottom: [number, number] = [x + 0.5, y + 1];
      const left: [number, number] = [x, y + 0.5];

      // Consistently oriented CCW around filled interior
      switch (code) {
        case 1: addEdge(top[0], top[1], left[0], left[1]); break;
        case 2: addEdge(right[0], right[1], top[0], top[1]); break;
        case 3: addEdge(right[0], right[1], left[0], left[1]); break;
        case 4: addEdge(bottom[0], bottom[1], right[0], right[1]); break;
        case 5:
          addEdge(top[0], top[1], left[0], left[1]);
          addEdge(bottom[0], bottom[1], right[0], right[1]);
          break;
        case 6: addEdge(bottom[0], bottom[1], top[0], top[1]); break;
        case 7: addEdge(bottom[0], bottom[1], left[0], left[1]); break;
        case 8: addEdge(left[0], left[1], bottom[0], bottom[1]); break;
        case 9: addEdge(top[0], top[1], bottom[0], bottom[1]); break;
        case 10:
          addEdge(right[0], right[1], top[0], top[1]);
          addEdge(left[0], left[1], bottom[0], bottom[1]);
          break;
        case 11: addEdge(right[0], right[1], bottom[0], bottom[1]); break;
        case 12: addEdge(left[0], left[1], right[0], right[1]); break;
        case 13: addEdge(top[0], top[1], right[0], right[1]); break;
        case 14: addEdge(left[0], left[1], top[0], top[1]); break;
      }
    }
  }

  // Chain segments into closed polygon rings
  const rawLoops: [number, number][][] = [];
  const visited = new Set<string>();

  for (const [startKey, nextPts] of segs.entries()) {
    if (visited.has(startKey) || nextPts.length === 0) continue;
    const [sx2, sy2] = startKey.split(',').map(Number);
    const loop: [number, number][] = [[sx2 / 2, sy2 / 2]];
    let currKey = startKey;

    for (let guard = 0; guard < 2000; guard++) {
      visited.add(currKey);
      const outs = segs.get(currKey);
      if (!outs || outs.length === 0) break;
      const next = outs[0];
      const nk = keyOf(next[0], next[1]);
      if (nk === startKey) {
        if (loop.length >= 6) rawLoops.push(loop);
        break;
      }
      if (visited.has(nk)) break;
      loop.push(next);
      currKey = nk;
    }
  }

  // Smooth each loop with 3 passes of Chaikin corner-cutting for Apple-clean curves
  const rings: [number, number][][] = [];
  for (const loop of rawLoops) {
    let pts = loop;
    for (let pass = 0; pass < 2; pass++) {
      const next: [number, number][] = [];
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % n];
        next.push([p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25]);
        next.push([p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75]);
      }
      pts = next;
    }
    const geoRing = pts.map(([gx, gy]) => toLngLat(gx, gy));
    geoRing.push(geoRing[0]);
    rings.push(geoRing);
  }

  return rings;
}

/** Build a downwind hazardous smoke / PM2.5 cone polygon extending from the active/forecast fire core */
function buildSmokeCone(
  arrivalMin: Float32Array,
  weather: WeatherState,
  bounds: [number, number, number, number]
): [number, number][] | null {
  const sw = SHADOW_W;
  const sh = SHADOW_H;
  const [west, south, east, north] = bounds;

  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (arrivalMin[y * sw + x] <= 180) {
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }
  if (count < 4 || weather.windSpeedMph < 4) return null;

  const cx = sumX / count;
  const cy = sumY / count;
  const fromRad = (weather.windDirectionDeg * Math.PI) / 180;
  const dx = -Math.sin(fromRad);
  const dy = Math.cos(fromRad);
  const px = -dy;
  const py = dx;

  const spreadRadius = Math.min(18, Math.max(4, Math.sqrt(count) * 0.45));
  const length = Math.min(46, 14 + weather.windSpeedMph * 0.55);
  const endWidth = spreadRadius * 2.1;

  const pts: [number, number][] = [
    [cx + px * spreadRadius * 0.7, cy + py * spreadRadius * 0.7],
    [cx + dx * length + px * endWidth, cy + dy * length + py * endWidth],
    [cx + dx * (length * 1.12), cy + dy * (length * 1.12)],
    [cx + dx * length - px * endWidth, cy + dy * length - py * endWidth],
    [cx - px * spreadRadius * 0.7, cy - py * spreadRadius * 0.7],
  ];

  const ring = pts.map(([gx, gy]) => [
    west + (gx / (sw - 1)) * (east - west),
    north - (gy / (sh - 1)) * (north - south),
  ] as [number, number]);
  ring.push(ring[0]);
  return ring;
}

/** Check each evacuation corridor against live fire & shadow arrival grid to compute exact cutoff ETAs */
export function evaluateCorridors(
  engine: FireSimulationEngine,
  arrivalMin?: Float32Array
): CorridorImpact[] {
  const corridors = engine.scenario.evacuationCorridors ?? [];
  const [west, south, east, north] = engine.scenario.bounds;

  return corridors.map((cor) => {
    let severedNow = false;
    let bestEta: number | null = null;

    for (let i = 0; i < cor.coordinates.length - 1 && !severedNow; i++) {
      const [lng1, lat1] = cor.coordinates[i];
      const [lng2, lat2] = cor.coordinates[i + 1];
      const samples = 10;
      for (let s = 0; s <= samples; s++) {
        const t = s / samples;
        const lng = lng1 + (lng2 - lng1) * t;
        const lat = lat1 + (lat2 - lat1) * t;

        // Live check on full 384x312 engine
        const pt = engine.lngLatToGrid(lng, lat);
        if (pt) {
          for (let dy = -2; dy <= 2 && !severedNow; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const gx = pt.x + dx;
              const gy = pt.y + dy;
              if (gx >= 0 && gx < engine.width && gy >= 0 && gy < engine.height) {
                const st = engine.state[gy * engine.width + gx];
                if (st === CELL_STATE.BURNING || st === CELL_STATE.BURNED) {
                  severedNow = true;
                  break;
                }
              }
            }
          }
        }

        // Forecast ETA check on 96x78 shadow grid
        if (!severedNow && arrivalMin && lng >= west && lng <= east && lat >= south && lat <= north) {
          const sx = Math.max(0, Math.min(SHADOW_W - 1, Math.round(((lng - west) / (east - west)) * (SHADOW_W - 1))));
          const sy = Math.max(0, Math.min(SHADOW_H - 1, Math.round(((north - lat) / (north - south)) * (SHADOW_H - 1))));
          const eta = arrivalMin[sy * SHADOW_W + sx];
          if (Number.isFinite(eta) && eta > 0 && eta <= 180) {
            if (bestEta === null || eta < bestEta) bestEta = Math.round(eta);
          }
        }
      }
    }

    if (severedNow) {
      return { id: cor.id, name: cor.name, status: 'severed', etaMinutes: 0 };
    }
    if (bestEta !== null) {
      return { id: cor.id, name: cor.name, status: 'at-risk', etaMinutes: bestEta };
    }
    return { id: cor.id, name: cor.name, status: 'clear', etaMinutes: null };
  });
}

/**
 * Run full Seer +1h / +3h Predictive Forecast + Plan Impact comparison (~14ms total).
 */
export function runSeerForecast(
  engine: FireSimulationEngine,
  weather: WeatherState,
  markers: TacticalMarker[],
  hasTactics: boolean,
  autoWeatherTimeline: boolean
): ForecastResult {
  const withPlan = runShadowSimulation(engine, weather, markers, true, autoWeatherTimeline);

  let baselineAcres3h = withPlan.acres3h;
  if (hasTactics) {
    const baseline = runShadowSimulation(engine, weather, [], false, autoWeatherTimeline);
    baselineAcres3h = Math.max(withPlan.acres3h, baseline.acres3h);
  }

  const contours1h = extractSmoothContours(withPlan.arrivalMin, 60, engine.scenario.bounds);
  const contours3h = extractSmoothContours(withPlan.arrivalMin, 180, engine.scenario.bounds);
  const smokeCone = buildSmokeCone(withPlan.arrivalMin, weather, engine.scenario.bounds);
  const corridorImpacts = evaluateCorridors(engine, withPlan.arrivalMin);

  return {
    computedAtSimMin: engine.simMinutes,
    acres1h: withPlan.acres1h,
    acres3h: withPlan.acres3h,
    baselineAcres3h,
    acresSaved3h: Math.max(0, baselineAcres3h - withPlan.acres3h),
    contours1h,
    contours3h,
    smokeCone,
    corridorImpacts,
    projectedCrownFireEtaMin: withPlan.crownEtaMin,
    projectedWuiLossEtaMin: withPlan.wuiEtaMin,
  };
}

/**
 * Compute live Second-Order Effects (Crown Fire, WUI Hydrant Pressure, Air Ops Visibility/Grounding,
 * Downwind AQI, and Escape Route Trapped-Sector Risk).
 */
export function computeSecondOrderStatus(
  engine: FireSimulationEngine,
  weather: WeatherState,
  metrics: SimulationMetrics,
  markers: TacticalMarker[],
  forecast: ForecastResult | null
): SecondOrderStatus {
  const crownFireActive =
    metrics.activeFlameAcres > 15 &&
    metrics.flameLengthFt >= 10 &&
    weather.windSpeedMph >= 22 &&
    weather.humidityPct <= 20;

  // Municipal WUI Hydrant Pressure drops realistically when heavy WUI structures burn
  const wuiLossFrac =
    metrics.wuiStructuresAtRisk > 0
      ? metrics.wuiStructuresLost / metrics.wuiStructuresAtRisk
      : 0;
  const hydrantPressurePct =
    wuiLossFrac <= 0.08
      ? 100
      : Math.max(32, Math.round(100 - (wuiLossFrac - 0.08) * 145));

  // Air Ops Visibility & Turbulence Grounding Risk
  const hasHelibase = markers.some((m) => m.type === 'helibase');
  let airOpsStatus: 'clear' | 'degraded' | 'grounded' = 'clear';
  let airOpsReason = 'Clear air corridors for tankers & helicopters.';

  if (weather.windSpeedMph >= 55) {
    airOpsStatus = 'grounded';
    airOpsReason = `Extreme ${weather.windSpeedMph} mph ridge turbulence — fixed-wing tankers grounded.`;
  } else if (metrics.activeFlameAcres >= 2800 && weather.windSpeedMph >= 32) {
    airOpsStatus = 'degraded';
    airOpsReason = 'Dense convective smoke plume reducing canyon visibility for air drops.';
  } else if (weather.windSpeedMph >= 38) {
    airOpsStatus = 'degraded';
    airOpsReason = `${weather.windSpeedMph} mph crosswinds degrading drop accuracy.`;
  } else if (hasHelibase && metrics.activeFlameAcres >= 1200) {
    airOpsStatus = 'degraded';
    airOpsReason = 'Smoke drift approaching helibase dip pattern.';
  }

  // Downwind PM2.5 / AQI estimate from active burning acres & weather
  const aqiRaw =
    metrics.activeFlameAcres <= 1
      ? 42
      : Math.round(
          65 +
            Math.sqrt(metrics.activeFlameAcres) * 7.5 * (crownFireActive ? 1.35 : 1.0) *
              (weather.precipitation > 0.2 ? 0.55 : 1.0)
        );
  const downwindAqi = Math.min(500, aqiRaw);
  const downwindAqiLabel =
    downwindAqi >= 301
      ? 'Hazardous'
      : downwindAqi >= 201
        ? 'Very Unhealthy'
        : downwindAqi >= 151
          ? 'Unhealthy'
          : 'Moderate';

  const corridorImpacts = forecast
    ? forecast.corridorImpacts
    : evaluateCorridors(engine);

  const compromisedCount = corridorImpacts.filter(
    (c) => c.status === 'severed' || (c.status === 'at-risk' && (c.etaMinutes ?? 999) <= 60)
  ).length;
  const trappedSectorRisk =
    corridorImpacts.length > 0 && compromisedCount >= Math.ceil(corridorImpacts.length * 0.65);

  return {
    crownFireActive,
    hydrantPressurePct,
    airOpsStatus,
    airOpsReason,
    downwindAqi,
    downwindAqiLabel,
    corridorImpacts,
    trappedSectorRisk,
  };
}
