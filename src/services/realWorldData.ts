import {
  EvacuationCorridor,
  FUEL_TYPE,
  FuelTypeId,
  LiveWeatherMeta,
  ScenarioLandmark,
  TerrainZone,
  WeatherEvent,
  WeatherState,
  WildfireScenario,
} from '../types/simulation';
import { compassLabel } from '../utils/geo';

export interface GeoSearchResult {
  id: string;
  name: string;
  subtitle: string;
  lng: number;
  lat: number;
}

/** Curated fire-prone quick-jump presets for the Spotlight search modal */
export const QUICK_LOCATIONS: GeoSearchResult[] = [
  { id: 'big-sur', name: 'Big Sur Coast', subtitle: 'Monterey County, California', lng: -121.808, lat: 36.270 },
  { id: 'flagstaff', name: 'Flagstaff / Coconino', subtitle: 'Coconino County, Arizona', lng: -111.651, lat: 35.198 },
  { id: 'bend-or', name: 'Bend / Deschutes Forest', subtitle: 'Deschutes County, Oregon', lng: -121.315, lat: 44.058 },
  { id: 'gatlinburg', name: 'Gatlinburg / Great Smokies', subtitle: 'Sevier County, Tennessee', lng: -83.510, lat: 35.714 },
  { id: 'boulder-co', name: 'Boulder Foothills', subtitle: 'Boulder County, Colorado', lng: -105.290, lat: 40.015 },
  { id: 'blue-mtns', name: 'Blue Mountains / Katoomba', subtitle: 'New South Wales, Australia', lng: 150.312, lat: -33.715 },
];

/**
 * Search any place on Earth using Mapbox Geocoding (if token present) or free OpenStreetMap Nominatim.
 */
export async function searchLocations(
  query: string,
  mapboxToken?: string
): Promise<GeoSearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  // Support direct "lat, lng" coordinate input (e.g., "39.75, -121.62")
  const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (lat >= -85 && lat <= 85 && lng >= -180 && lng <= 180) {
      return [
        {
          id: `coord-${lat}-${lng}`,
          name: `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`,
          subtitle: 'Custom GPS Coordinates',
          lng,
          lat,
        },
      ];
    }
  }

  // Prefer Mapbox Geocoding when a valid public token is configured
  if (mapboxToken && mapboxToken.trim().startsWith('pk.')) {
    try {
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
        q
      )}.json?access_token=${encodeURIComponent(mapboxToken.trim())}&limit=6&types=place,locality,neighborhood,region,poi,address`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.features)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return json.features.map((f: any) => {
            const parts = String(f.place_name || '').split(',');
            return {
              id: String(f.id),
              name: String(f.text || parts[0] || q),
              subtitle: parts.slice(1).join(',').trim() || 'Location',
              lng: Number(f.center[0]),
              lat: Number(f.center[1]),
            };
          });
        }
      }
    } catch {
      // Fall through to Nominatim
    }
  }

  // Free OpenStreetMap Nominatim fallback (zero API key required)
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((item: any) => {
      const parts = String(item.display_name || '').split(',');
      return {
        id: String(item.place_id),
        name: String(item.name || parts[0] || q),
        subtitle: parts.slice(1, 4).join(',').trim() || 'Location',
        lng: Number(item.lon),
        lat: Number(item.lat),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Fetch live real-world weather + next 6-hour forecast from Open-Meteo (free, no key).
 * Converts meaningful upcoming hourly wind/humidity changes into real WeatherTimeline events!
 */
export async function fetchLiveWeatherForecast(
  lng: number,
  lat: number
): Promise<{
  weather: WeatherState;
  timeline: WeatherEvent[];
  meta: LiveWeatherMeta;
} | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&hourly=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&forecast_hours=8&timezone=auto`;

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const cur = data.current;
    if (!cur) return null;

    const tempF = Math.round(Number(cur.temperature_2m ?? 72));
    const rhPct = Math.max(4, Math.min(95, Math.round(Number(cur.relative_humidity_2m ?? 30))));
    const windSpeedMph = Math.max(0, Math.min(110, Math.round(Number(cur.wind_speed_10m ?? 12))));
    const windGustMph = Math.max(windSpeedMph, Math.round(Number(cur.wind_gusts_10m ?? windSpeedMph)));
    const windDirDeg = Math.round(Number(cur.wind_direction_10m ?? 240)) % 360;
    const precip = Math.max(0, Math.min(0.8, Number(cur.precipitation ?? 0)));

    // Estimate 1-hour fine dead fuel moisture from temp, RH, and active precipitation (Simard approximation)
    const rawDfm =
      rhPct <= 10
        ? 0.03 + 0.26 * rhPct
        : rhPct <= 50
          ? 2.22 + 0.16 * rhPct - 0.015 * tempF
          : 21.0 - 0.1 * tempF + 0.12 * (rhPct - 50);
    const fuelMoisturePct = Math.max(
      2,
      Math.min(28, Math.round(rawDfm + precip * 25))
    );

    // Estimate atmospheric instability (Haines proxy from dry hot gusty conditions)
    const hainesIndex = Math.max(
      2,
      Math.min(
        6,
        Math.round(
          2 +
            (rhPct < 20 ? 2 : rhPct < 35 ? 1 : 0) +
            (tempF > 85 ? 1 : 0) +
            (windGustMph - windSpeedMph > 10 ? 1 : 0)
        )
      )
    );

    const weather: WeatherState = {
      windSpeedMph,
      windDirectionDeg: (windDirDeg + 360) % 360,
      temperatureF: Math.max(25, Math.min(118, tempF)),
      humidityPct: rhPct,
      fuelMoisturePct,
      hainesIndex,
      precipitation: Number(precip.toFixed(2)),
    };

    // Build real upcoming hourly forecast weather shifts (T+1h .. T+6h)
    const timeline: WeatherEvent[] = [];
    const h = data.hourly;
    if (h && Array.isArray(h.wind_speed_10m)) {
      let prevWind = windSpeedMph;
      let prevDir = weather.windDirectionDeg;
      let prevRh = rhPct;

      for (let hr = 1; hr <= Math.min(6, h.wind_speed_10m.length - 1); hr++) {
        const hw = Math.round(Number(h.wind_speed_10m[hr] ?? prevWind));
        const hdir = (Math.round(Number(h.wind_direction_10m[hr] ?? prevDir)) + 360) % 360;
        const hrh = Math.max(4, Math.min(95, Math.round(Number(h.relative_humidity_2m[hr] ?? prevRh))));
        const htemp = Math.max(25, Math.min(118, Math.round(Number(h.temperature_2m[hr] ?? tempF))));
        const hprec = Math.max(0, Math.min(0.8, Number(h.precipitation[hr] ?? 0)));

        const rawDiff = Math.abs(hdir - prevDir);
        const dirShift = Math.min(rawDiff, 360 - rawDiff);
        const windDelta = Math.abs(hw - prevWind);
        const rhDelta = Math.abs(hrh - prevRh);

        // Emit forecast event when weather shifts meaningfully (or at +2h / +4h checkpoints)
        if (dirShift >= 25 || windDelta >= 5 || rhDelta >= 8 || hprec > 0.05 || hr === 2 || hr === 4) {
          const isCritical = hw >= 30 || dirShift >= 60;
          const isWarn = hw >= 20 || dirShift >= 30 || hrh <= 15;
          const title =
            dirShift >= 45
              ? `FORECAST WIND SHIFT → ${compassLabel(hdir)} (${hw} MPH)`
              : hw > prevWind + 4
                ? `FORECAST WIND INCREASE (${hw} MPH ${compassLabel(hdir)})`
                : hprec > 0.05
                  ? `FORECAST PRECIPITATION (${hprec.toFixed(2)} IN/HR)`
                  : `LIVE FORECAST +${hr}H (${hw} MPH ${compassLabel(hdir)})`;

          const estMoist = Math.max(2, Math.min(28, Math.round(hrh * 0.24 + 1.5 + hprec * 20)));

          timeline.push({
            atMinutes: hr * 60,
            title,
            description: `Open-Meteo hourly forecast: ${htemp}°F, ${hrh}% RH, wind ${hw} mph from ${compassLabel(
              hdir
            )} (${hdir}°)${hprec > 0 ? `, rain ${hprec.toFixed(2)} in/hr` : ''}.`,
            severity: isCritical ? 'critical' : isWarn ? 'warning' : 'info',
            changes: {
              windSpeedMph: hw,
              windDirectionDeg: hdir,
              temperatureF: htemp,
              humidityPct: hrh,
              fuelMoisturePct: estMoist,
              precipitation: Number(hprec.toFixed(2)),
            },
          });

          prevWind = hw;
          prevDir = hdir;
          prevRh = hrh;
        }
      }
    }

    return {
      weather,
      timeline,
      meta: {
        fetchedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        source: 'Open-Meteo Live',
        windGustMph,
        isLive: true,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Fetch a real 10x10 elevation grid (100 points in 1 batch request) from Open-Meteo Elevation API.
 */
async function fetchRealElevationGrid(
  bounds: [number, number, number, number]
): Promise<{ cols: number; rows: number; values: number[]; minM: number; maxM: number } | null> {
  try {
    const [west, south, east, north] = bounds;
    const cols = 10;
    const rows = 10;
    const lats: string[] = [];
    const lngs: string[] = [];

    for (let r = 0; r < rows; r++) {
      const lat = north - (r / (rows - 1)) * (north - south);
      for (let c = 0; c < cols; c++) {
        const lng = west + (c / (cols - 1)) * (east - west);
        lats.push(lat.toFixed(4));
        lngs.push(lng.toFixed(4));
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lngs.join(',')}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    if (!Array.isArray(json.elevation) || json.elevation.length !== cols * rows) return null;

    const values = json.elevation.map((v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0));
    const minM = Math.min(...values);
    const maxM = Math.max(...values);
    return { cols, rows, values, minM, maxM };
  } catch {
    return null;
  }
}

/**
 * Fetch real local water bodies, forests, scrub/grass, WUI residential zones, named places,
 * and major evacuation road corridors from OpenStreetMap Overpass API (fast timeout, non-fatal).
 */
async function fetchOsmGeography(
  bounds: [number, number, number, number]
): Promise<{
  zones: TerrainZone[];
  landmarks: ScenarioLandmark[];
  corridors: EvacuationCorridor[];
  dominantFuel: FuelTypeId;
} | null> {
  try {
    const [west, south, east, north] = bounds;
    const bbox = `${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)}`;

    const query = `
      [out:json][timeout:6];
      (
        way["natural"="water"](${bbox});
        way["landuse"~"residential|commercial|industrial"](${bbox});
        way["landuse"~"forest|meadow|grass"](${bbox});
        way["natural"~"wood|scrub|grassland|heath|bare_rock"](${bbox});
        way["highway"~"motorway|trunk|primary|secondary"](${bbox});
        node["place"~"city|town|village|suburb|hamlet"](${bbox});
        node["natural"="peak"]["name"](${bbox});
      );
      out center geom 160;
    `;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: `data=${encodeURIComponent(query)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const json = await res.json();
    if (!Array.isArray(json.elements)) return null;

    const zones: TerrainZone[] = [];
    const landmarks: ScenarioLandmark[] = [];
    const corridors: EvacuationCorridor[] = [];
    const seenNames = new Set<string>();
    const fuelVotes: Record<FuelTypeId, number> = {
      [FUEL_TYPE.WATER]: 0,
      [FUEL_TYPE.ROCK]: 0,
      [FUEL_TYPE.GRASS]: 0,
      [FUEL_TYPE.CHAPARRAL]: 0,
      [FUEL_TYPE.TIMBER]: 0,
      [FUEL_TYPE.WUI]: 0,
    };

    const spanLng = Math.max(1e-5, east - west);
    const spanLat = Math.max(1e-5, north - south);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const el of json.elements as any[]) {
      const tags = el.tags || {};

      // Named places & peaks -> crisp non-overlapping ScenarioLandmarks
      if (el.type === 'node' && tags.name && landmarks.length < 6) {
        const name = String(tags.name);
        const lng = Number(el.lon);
        const lat = Number(el.lat);
        const tooClose = landmarks.some(
          (lm) => Math.hypot(lm.lng - lng, lm.lat - lat) < 0.018
        );
        if (!seenNames.has(name) && !tooClose) {
          seenNames.add(name);
          landmarks.push({
            name,
            type: tags.natural === 'peak' ? 'ridge' : 'town',
            lng,
            lat,
          });
        }
        continue;
      }

      // Major highways -> Evacuation Corridors
      if (el.type === 'way' && tags.highway && Array.isArray(el.geometry) && corridors.length < 18) {
        const coords: [number, number][] = el.geometry
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .map((pt: any) => [Number(pt.lon), Number(pt.lat)] as [number, number])
          .filter((pt: [number, number]) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
        if (coords.length >= 2) {
          corridors.push({
            id: `road-${el.id}`,
            name: String(tags.name || tags.ref || 'Major Route'),
            coordinates: coords,
          });
        }
        continue;
      }

      // Area landuse / natural features -> TerrainZones inside normalized [0..1] sector box
      if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 3 && zones.length < 48) {
        let minLon = Infinity;
        let maxLon = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        for (const pt of el.geometry) {
          if (pt.lon < minLon) minLon = pt.lon;
          if (pt.lon > maxLon) maxLon = pt.lon;
          if (pt.lat < minLat) minLat = pt.lat;
          if (pt.lat > maxLat) maxLat = pt.lat;
        }
        const cx = ((minLon + maxLon) * 0.5 - west) / spanLng;
        const cy = (north - (minLat + maxLat) * 0.5) / spanLat;
        const rx = Math.max(0.025, Math.min(0.32, ((maxLon - minLon) * 0.52) / spanLng));
        const ry = Math.max(0.025, Math.min(0.32, ((maxLat - minLat) * 0.52) / spanLat));

        if (cx < -0.1 || cx > 1.1 || cy < -0.1 || cy > 1.1) continue;

        let zType: TerrainZone['type'] | null = null;
        if (tags.natural === 'water') {
          zType = 'water';
          fuelVotes[FUEL_TYPE.WATER]++;
        } else if (tags.landuse === 'residential' || tags.landuse === 'commercial' || tags.landuse === 'industrial') {
          zType = 'wui';
          fuelVotes[FUEL_TYPE.WUI]++;
        } else if (tags.landuse === 'forest' || tags.natural === 'wood') {
          zType = 'timber';
          fuelVotes[FUEL_TYPE.TIMBER]++;
        } else if (tags.natural === 'scrub' || tags.natural === 'heath') {
          zType = 'chaparral';
          fuelVotes[FUEL_TYPE.CHAPARRAL]++;
        } else if (tags.natural === 'grassland' || tags.landuse === 'meadow' || tags.landuse === 'grass') {
          zType = 'grass';
          fuelVotes[FUEL_TYPE.GRASS]++;
        } else if (tags.natural === 'bare_rock') {
          zType = 'rock';
          fuelVotes[FUEL_TYPE.ROCK]++;
        }

        if (zType) {
          zones.push({ type: zType, cx, cy, rx, ry, strength: 1.0 });
        }
      }
    }

    // Pick dominant vegetation fuel based on OSM counts (default Timber/Chaparral)
    let dominantFuel: FuelTypeId = FUEL_TYPE.TIMBER;
    const vegCandidates: FuelTypeId[] = [FUEL_TYPE.TIMBER, FUEL_TYPE.CHAPARRAL, FUEL_TYPE.GRASS];
    let bestCount = -1;
    for (const f of vegCandidates) {
      if (fuelVotes[f] > bestCount) {
        bestCount = fuelVotes[f];
        dominantFuel = f;
      }
    }

    return { zones, landmarks, corridors, dominantFuel };
  } catch {
    return null;
  }
}

/**
 * Dynamically build a full playable Test Fire scenario for ANY location on Earth,
 * combining real Open-Meteo live weather + 6h forecast, real Open-Meteo elevation grid,
 * and real OpenStreetMap land-cover, landmarks, and major evacuation road corridors.
 */
export async function buildRealWorldScenario(location: {
  name: string;
  subtitle: string;
  lng: number;
  lat: number;
}): Promise<WildfireScenario> {
  // ~13 km wide x 10.4 km tall operational sector centered on target location
  const halfHeightDeg = 0.047;
  const cosLat = Math.max(0.25, Math.cos((location.lat * Math.PI) / 180));
  const halfWidthDeg = (halfHeightDeg * 1.25) / cosLat;

  const bounds: [number, number, number, number] = [
    Number((location.lng - halfWidthDeg).toFixed(5)),
    Number((location.lat - halfHeightDeg).toFixed(5)),
    Number((location.lng + halfWidthDeg).toFixed(5)),
    Number((location.lat + halfHeightDeg).toFixed(5)),
  ];

  // Fetch all 3 real-world feeds concurrently (each has its own fast timeout & safe fallback)
  const [liveWx, elevGrid, osm] = await Promise.all([
    fetchLiveWeatherForecast(location.lng, location.lat),
    fetchRealElevationGrid(bounds),
    fetchOsmGeography(bounds),
  ]);

  const initialWeather: WeatherState = liveWx?.weather ?? {
    windSpeedMph: 16,
    windDirectionDeg: 240,
    temperatureF: 82,
    humidityPct: 22,
    fuelMoisturePct: 6,
    hainesIndex: 4,
    precipitation: 0,
  };

  // Offset default ignition slightly upwind of center so the fire runs across the target area
  const fromRad = (initialWeather.windDirectionDeg * Math.PI) / 180;
  const upwindLng = location.lng + Math.sin(fromRad) * halfWidthDeg * 0.25;
  const upwindLat = location.lat - Math.cos(fromRad) * halfHeightDeg * 0.25;

  const landmarks: ScenarioLandmark[] =
    osm && osm.landmarks.length > 0
      ? osm.landmarks
      : [{ name: location.name, type: 'town', lng: location.lng, lat: location.lat }];

  const terrainZones: TerrainZone[] =
    osm && osm.zones.length > 0
      ? osm.zones
      : [
          { type: 'wui', cx: 0.5, cy: 0.5, rx: 0.11, ry: 0.1, strength: 1.0 },
          { type: 'grass', cx: 0.28, cy: 0.62, rx: 0.22, ry: 0.2, strength: 1.0 },
          { type: 'chaparral', cx: 0.68, cy: 0.36, rx: 0.24, ry: 0.22, strength: 1.0 },
        ];

  const baseElevationM = elevGrid ? Math.round(elevGrid.minM) : 450;
  const elevationRangeM = elevGrid ? Math.max(80, Math.round(elevGrid.maxM - elevGrid.minM)) : 420;

  return {
    id: `custom-${location.lat.toFixed(3)}-${location.lng.toFixed(3)}`,
    name: location.name,
    subtitle: location.subtitle || 'Live Real-World Sector',
    date: liveWx ? `Live Weather · ${liveWx.meta.fetchedAt}` : 'Custom Location',
    location: location.subtitle || `${location.lat.toFixed(3)}°, ${location.lng.toFixed(3)}°`,
    isHistorical: false,
    isCustomLocation: true,
    difficulty: 'Sandbox',
    bounds,
    initialCenter: [location.lng, location.lat],
    initialZoom: 12.1,
    initialPitch: 42,
    initialBearing: 0,
    defaultIgnition: [upwindLng, upwindLat],
    initialWeather,
    weatherTimeline: liveWx?.timeline ?? [],
    historicalPerimeters: [],
    historicalSummary: {
      finalAcres: 0,
      structuresDestroyed: 0,
      peakWindMph: liveWx?.meta.windGustMph ?? initialWeather.windSpeedMph,
      minHumidityPct: initialWeather.humidityPct,
      cause: liveWx
        ? `Live Open-Meteo forecast (${initialWeather.temperatureF}°F, ${initialWeather.humidityPct}% RH, ${initialWeather.windSpeedMph} mph ${compassLabel(
            initialWeather.windDirectionDeg
          )} gusts ${liveWx.meta.windGustMph} mph) with real elevation & OSM terrain.`
        : 'Real-world location sector — drop custom ignitions and test containment tactics.',
    },
    learningObjectives: [
      `Test wildfire spread across real ${location.name} elevation slopes under today's live weather.`,
      'Inspect upcoming hourly forecast wind shifts in the Weather sheet and pre-stage containment lines.',
      'Use real road corridors and natural water barriers to anchor firebreaks and protect WUI zones.',
    ],
    tacticalNotes: `Real-world sector centered on ${location.name}. ${
      liveWx
        ? `Current live wind is ${initialWeather.windSpeedMph} mph from ${compassLabel(
            initialWeather.windDirectionDeg
          )} (${initialWeather.humidityPct}% RH).`
        : ''
    } Drop an ignition anywhere with Spark or press Ignite to test how fire moves through this terrain.`,
    watchOutSituations: [
      'Real-world local slopes & fuel breaks strongly channel wind-driven head fires',
      'Check the Weather Timeline for forecasted wind shifts over the next 6 hours',
    ],
    landmarks,
    baseElevationM,
    elevationRangeM,
    dominantFuel: osm?.dominantFuel ?? FUEL_TYPE.TIMBER,
    terrainZones,
    realElevationGrid: elevGrid
      ? { cols: elevGrid.cols, rows: elevGrid.rows, values: elevGrid.values }
      : undefined,
    liveWeatherMeta: liveWx?.meta,
    evacuationCorridors: osm?.corridors,
  };
}
