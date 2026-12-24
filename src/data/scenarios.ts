import { FUEL_TYPE, WildfireScenario } from '../types/simulation';

/**
 * Helper to generate realistic irregular organic polygons around a center & ellipse
 * for historical progression comparison overlays.
 */
function makeOrganicPerimeter(
  centerLng: number,
  centerLat: number,
  rxLng: number,
  ryLat: number,
  bearingDeg: number,
  seed: number,
  points = 28
): [number, number][] {
  const rad = (bearingDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ring: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const theta = (i / points) * Math.PI * 2;
    const wobble =
      1 +
      0.14 * Math.sin(theta * 3 + seed) +
      0.08 * Math.cos(theta * 5 - seed * 1.7) +
      0.05 * Math.sin(theta * 7 + seed * 0.5);
    // Elongate slightly more on the head-fire side (cos > 0)
    const headStretch = Math.cos(theta) > 0 ? 1.18 : 0.82;
    const lx = Math.cos(theta) * rxLng * wobble * headStretch;
    const ly = Math.sin(theta) * ryLat * wobble;
    const rx = lx * cos - ly * sin;
    const ry = lx * sin + ly * cos;
    ring.push([Number((centerLng + rx).toFixed(5)), Number((centerLat + ry).toFixed(5))]);
  }
  ring.push(ring[0]);
  return ring;
}

export const WILDFIRE_SCENARIOS: WildfireScenario[] = [
  {
    id: 'camp-fire-2018',
    name: 'Camp Fire (2018)',
    subtitle: 'Feather River Canyon → Paradise, CA',
    date: 'November 8, 2018',
    location: 'Butte County, California',
    isHistorical: true,
    difficulty: 'Catastrophic',
    bounds: [-121.70, 39.70, -121.41, 39.85],
    initialCenter: [-121.565, 39.775],
    initialZoom: 11.4,
    initialPitch: 42,
    initialBearing: -18,
    defaultIgnition: [-121.454, 39.814], // Pulga / Camp Creek Rd
    initialWeather: {
      windSpeedMph: 48,
      windDirectionDeg: 52, // Jarbo Gap NE Diablo wind blowing SW toward Concow & Paradise
      temperatureF: 61,
      humidityPct: 12,
      fuelMoisturePct: 4,
      hainesIndex: 5,
      precipitation: 0,
    },
    weatherTimeline: [
      {
        atMinutes: 45,
        title: 'JARBO GAP WIND SURGE',
        description:
          'Katabatic NE Diablo winds accelerating down Feather River Canyon to 55 mph. Heavy ember spotting up to 1 mile ahead of the flame front toward Concow.',
        severity: 'critical',
        changes: { windSpeedMph: 55, humidityPct: 10, fuelMoisturePct: 3 },
      },
      {
        atMinutes: 120,
        title: 'SPOTTING INTO PARADISE WUI',
        description:
          'Long-range embers ignite multiple spot fires on the eastern ridge of Paradise ahead of the main canyon head fire. Evacuation corridors Skyway & Pentz Rd under threat.',
        severity: 'critical',
        changes: { windSpeedMph: 52, windDirectionDeg: 58, temperatureF: 67, humidityPct: 9 },
      },
      {
        atMinutes: 240,
        title: 'AFTERNOON WIND MODERATION',
        description:
          'Peak ridge gusts ease slightly to 36 mph as fire burns into heavy timber & dense WUI fuels across Paradise ridge.',
        severity: 'warning',
        changes: { windSpeedMph: 36, windDirectionDeg: 65, humidityPct: 14 },
      },
    ],
    historicalPerimeters: [
      {
        id: 'camp-1h',
        label: 'T+1h (07:30 — Concow Run)',
        atMinutes: 60,
        acres: 1800,
        color: '#38bdf8',
        coordinates: makeOrganicPerimeter(-121.482, 39.798, 0.036, 0.015, 222, 1.1),
      },
      {
        id: 'camp-3h',
        label: 'T+3h (09:30 — Paradise Breached)',
        atMinutes: 180,
        acres: 11500,
        color: '#a855f7',
        coordinates: makeOrganicPerimeter(-121.535, 39.776, 0.088, 0.034, 218, 2.4),
      },
      {
        id: 'camp-6h',
        label: 'T+6h (12:30 — Ridge Conflagration)',
        atMinutes: 360,
        acres: 28000,
        color: '#f43f5e',
        coordinates: makeOrganicPerimeter(-121.575, 39.762, 0.125, 0.052, 214, 3.8),
      },
    ],
    historicalSummary: {
      finalAcres: 153336,
      structuresDestroyed: 18804,
      peakWindMph: 55,
      minHumidityPct: 9,
      cause: 'PG&E transmission line failure in extreme Diablo winds after 213 dry days',
    },
    learningObjectives: [
      'Observe how 50+ mph wind-aligned canyon topography launches long-range ember spotting across direct firelines.',
      'Practice early WUI Evacuation Zone planning and indirect containment / backburning along ridge buffers.',
      'Use Hauling Chart fireline intensity guidance (>11 ft flames) to recognize when direct frontal attack is unsafe.',
    ],
    tacticalNotes:
      'Direct frontal attack near Pulga is untenable under 50 mph Diablo winds. Prioritize early evacuation zones around Paradise & Concow, flank anchoring with air tankers/dozers, and structure defense engines at WUI margins.',
    watchOutSituations: [
      '#14: Weather becoming hotter and drier',
      '#15: Wind increases and/or changes direction',
      '#16: Getting frequent spot fires across line',
    ],
    landmarks: [
      { name: 'Pulga / Origin', type: 'origin', lng: -121.454, lat: 39.814 },
      { name: 'Concow', type: 'town', lng: -121.518, lat: 39.786 },
      { name: 'Paradise (WUI)', type: 'town', lng: -121.621, lat: 39.759 },
      { name: 'Magalia', type: 'town', lng: -121.578, lat: 39.812 },
      { name: 'Feather River Canyon', type: 'canyon', lng: -121.468, lat: 39.792 },
    ],
    baseElevationM: 420,
    elevationRangeM: 760,
    dominantFuel: FUEL_TYPE.TIMBER,
    terrainZones: [
      // Feather River Canyon cutting NE-SW on the east
      { type: 'valley', cx: 0.80, cy: 0.35, rx: 0.14, ry: 0.42, angleDeg: 32, strength: -0.7 },
      { type: 'water', cx: 0.82, cy: 0.32, rx: 0.02, ry: 0.38, angleDeg: 34, strength: 1.0 },
      // Concow Reservoir
      { type: 'water', cx: 0.62, cy: 0.44, rx: 0.032, ry: 0.025, strength: 1.0 },
      // Paradise Ridge (elevated plateau)
      { type: 'ridge', cx: 0.34, cy: 0.56, rx: 0.28, ry: 0.22, angleDeg: 25, strength: 0.55 },
      // Steep chaparral canyon walls
      { type: 'chaparral', cx: 0.72, cy: 0.42, rx: 0.18, ry: 0.25, strength: 1.0 },
      { type: 'chaparral', cx: 0.58, cy: 0.62, rx: 0.16, ry: 0.18, strength: 1.0 },
      // Dense timber north & Magalia
      { type: 'timber', cx: 0.44, cy: 0.24, rx: 0.30, ry: 0.20, strength: 1.0 },
      // WUI Zones: Concow, Paradise, Magalia
      { type: 'wui', cx: 0.62, cy: 0.46, rx: 0.07, ry: 0.06, strength: 1.0 },
      { type: 'wui', cx: 0.28, cy: 0.60, rx: 0.14, ry: 0.11, strength: 1.0 },
      { type: 'wui', cx: 0.42, cy: 0.26, rx: 0.08, ry: 0.06, strength: 1.0 },
      // West foothills grass
      { type: 'grass', cx: 0.12, cy: 0.72, rx: 0.14, ry: 0.22, strength: 1.0 },
    ],
  },

  {
    id: 'yarnell-hill-2013',
    name: 'Yarnell Hill Fire (2013)',
    subtitle: 'Weaver Mountains & Monsoon Wind Reversal, AZ',
    date: 'June 30, 2013',
    location: 'Yavapai County, Arizona',
    isHistorical: true,
    difficulty: 'Extreme',
    bounds: [-112.825, 34.180, -112.695, 34.275],
    initialCenter: [-112.758, 34.225],
    initialZoom: 12.6,
    initialPitch: 45,
    initialBearing: 12,
    defaultIgnition: [-112.783, 34.236], // Weaver Mountains ridge west of Yarnell
    initialWeather: {
      windSpeedMph: 16,
      windDirectionDeg: 225, // Initial SW wind pushing fire NE, away from Yarnell
      temperatureF: 101,
      humidityPct: 11,
      fuelMoisturePct: 3,
      hainesIndex: 6,
      precipitation: 0,
    },
    weatherTimeline: [
      {
        atMinutes: 65,
        title: 'MONSOON CELL DEVELOPING NORTH',
        description:
          'Cumulonimbus thunderstorm building 12 miles NNE. Outflow boundary expected within 30 minutes — L.C.E.S. ALERT: Verify escape routes and safety zones now!',
        severity: 'warning',
        changes: { windSpeedMph: 22, windDirectionDeg: 245, hainesIndex: 6 },
      },
      {
        atMinutes: 95,
        title: 'CRITICAL: 180° THUNDERSTORM OUTFLOW WIND SHIFT',
        description:
          'Collapsing thunderstorm drives 45 mph NNE outflow winds! The quiet southern flank instantly becomes an explosive chaparral head fire racing straight into Yarnell and the box canyon.',
        severity: 'critical',
        changes: { windSpeedMph: 46, windDirectionDeg: 22, temperatureF: 94, humidityPct: 14 },
      },
      {
        atMinutes: 180,
        title: 'OUTFLOW SUBSIDES — HOT DRY AIR RETURNS',
        description:
          'Outflow gusts ease to 24 mph from ENE while fire continues consuming 40-year-old decadent chaparral around Yarnell.',
        severity: 'warning',
        changes: { windSpeedMph: 24, windDirectionDeg: 55, humidityPct: 12 },
      },
    ],
    historicalPerimeters: [
      {
        id: 'yarnell-1h',
        label: 'T+1h (Pre-Shift NE Run)',
        atMinutes: 60,
        acres: 450,
        color: '#38bdf8',
        coordinates: makeOrganicPerimeter(-112.774, 34.242, 0.015, 0.009, 42, 4.1),
      },
      {
        id: 'yarnell-2h',
        label: 'T+2.5h (Post-Shift SE Surge)',
        atMinutes: 150,
        acres: 2800,
        color: '#a855f7',
        coordinates: makeOrganicPerimeter(-112.762, 34.226, 0.028, 0.022, 195, 5.2),
      },
      {
        id: 'yarnell-final',
        label: 'T+6h (Yarnell Impact Perimeter)',
        atMinutes: 360,
        acres: 8400,
        color: '#f43f5e',
        coordinates: makeOrganicPerimeter(-112.754, 34.218, 0.044, 0.032, 188, 6.3),
      },
    ],
    historicalSummary: {
      finalAcres: 8400,
      structuresDestroyed: 127,
      peakWindMph: 48,
      minHumidityPct: 8,
      cause: 'Dry lightning strike in unburned 40-year-old chaparral fuels',
    },
    learningObjectives: [
      'Experience how a sudden 180° monsoon outflow wind shift turns a calm flank into an uncontainable head fire in seconds.',
      'Practice establishing L.C.E.S. Safety Zones in pre-burned black or clear ranch areas rather than unburned chaparral box canyons.',
      'Anchor containment lines and backburns on the southern/eastern margin BEFORE the outflow hits.',
    ],
    tacticalNotes:
      'Watch the weather timeline closely! For the first 90 minutes the fire moves NE away from Yarnell. Use that window to establish Safety Zones, protect Yarnell WUI with dozer/retardant lines on the north/west side, and evacuate ahead of the T+95m outflow reversal.',
    watchOutSituations: [
      '#13: On a hillside where rolling material can ignite fuel below',
      '#15: Wind increases and/or changes direction',
      '#17: Terrain and fuels make escape to safety zones difficult',
    ],
    landmarks: [
      { name: 'Lightning Origin Ridge', type: 'origin', lng: -112.783, lat: 34.236 },
      { name: 'Yarnell (Town WUI)', type: 'town', lng: -112.747, lat: 34.222 },
      { name: 'Boulder Springs Ranch', type: 'town', lng: -112.764, lat: 34.212 },
      { name: 'Weaver Mountains Crest', type: 'ridge', lng: -112.785, lat: 34.248 },
      { name: 'Box Canyon', type: 'canyon', lng: -112.768, lat: 34.224 },
    ],
    baseElevationM: 1280,
    elevationRangeM: 490,
    dominantFuel: FUEL_TYPE.CHAPARRAL,
    terrainZones: [
      // Weaver Mountains high granite ridges NW
      { type: 'ridge', cx: 0.25, cy: 0.28, rx: 0.26, ry: 0.22, angleDeg: -25, strength: 0.85 },
      { type: 'rock', cx: 0.20, cy: 0.20, rx: 0.08, ry: 0.06, strength: 1.0 },
      { type: 'rock', cx: 0.42, cy: 0.36, rx: 0.05, ry: 0.04, strength: 1.0 },
      // Box canyon depression
      { type: 'valley', cx: 0.45, cy: 0.54, rx: 0.14, ry: 0.18, angleDeg: 15, strength: -0.55 },
      // Yarnell town bowl (east-center)
      { type: 'valley', cx: 0.62, cy: 0.56, rx: 0.16, ry: 0.15, strength: -0.35 },
      // Thick unburned chaparral throughout ridges & canyons
      { type: 'chaparral', cx: 0.42, cy: 0.48, rx: 0.34, ry: 0.32, strength: 1.0 },
      // Grass flats near ranch & Hwy 89
      { type: 'grass', cx: 0.68, cy: 0.72, rx: 0.16, ry: 0.14, strength: 1.0 },
      { type: 'grass', cx: 0.48, cy: 0.76, rx: 0.12, ry: 0.10, strength: 1.0 },
      // WUI Yarnell & Glen Ilah
      { type: 'wui', cx: 0.60, cy: 0.56, rx: 0.10, ry: 0.09, strength: 1.0 },
      { type: 'wui', cx: 0.50, cy: 0.66, rx: 0.06, ry: 0.05, strength: 1.0 },
    ],
  },

  {
    id: 'marshall-fire-2021',
    name: 'Marshall Fire (2021)',
    subtitle: 'Chinook Windstorm → Superior & Louisville, CO',
    date: 'December 30, 2021',
    location: 'Boulder County, Colorado',
    isHistorical: true,
    difficulty: 'Catastrophic',
    bounds: [-105.265, 39.915, -105.090, 40.010],
    initialCenter: [-105.178, 39.962],
    initialZoom: 12.1,
    initialPitch: 36,
    initialBearing: 0,
    defaultIgnition: [-105.231, 39.956], // Marshall Mesa / Hwy 93 & 170
    initialWeather: {
      windSpeedMph: 85,
      windDirectionDeg: 272, // Hurricane-force W Chinook downslope windstorm
      temperatureF: 43,
      humidityPct: 18,
      fuelMoisturePct: 5,
      hainesIndex: 5,
      precipitation: 0,
    },
    weatherTimeline: [
      {
        atMinutes: 40,
        title: 'CHINOOK MOUNTAIN-WAVE GUSTS 105 MPH',
        description:
          'Extreme downslope gusts exceed 100 mph across cured tallgrass prairie. Flame lengths hit 20 ft; fire leaps Highway 36 into Superior & Louisville subdivisions.',
        severity: 'critical',
        changes: { windSpeedMph: 102, windDirectionDeg: 268, humidityPct: 15, fuelMoisturePct: 4 },
      },
      {
        atMinutes: 150,
        title: 'WUI STRUCTURE-TO-STRUCTURE CONFLAGRATION',
        description:
          'Dense wind-driven ember showers ignite subdivisions faster than engines can suppress. Air tankers grounded by extreme mountain turbulence.',
        severity: 'critical',
        changes: { windSpeedMph: 78, windDirectionDeg: 276, humidityPct: 20 },
      },
      {
        atMinutes: 270,
        title: 'COLD FRONT & SNOW SQUALL ARRIVAL',
        description:
          'Arctic cold front drops temperatures below freezing with light snow/precipitation, finally knocking down active grass runs.',
        severity: 'info',
        changes: { windSpeedMph: 22, windDirectionDeg: 350, temperatureF: 28, humidityPct: 72, precipitation: 0.35 },
      },
    ],
    historicalPerimeters: [
      {
        id: 'marshall-1h',
        label: 'T+1h (Superior Breached)',
        atMinutes: 60,
        acres: 1600,
        color: '#38bdf8',
        coordinates: makeOrganicPerimeter(-105.194, 39.956, 0.042, 0.015, 2, 7.2),
      },
      {
        id: 'marshall-3h',
        label: 'T+3h (Louisville & Hwy 36 Jump)',
        atMinutes: 180,
        acres: 4800,
        color: '#a855f7',
        coordinates: makeOrganicPerimeter(-105.166, 39.961, 0.068, 0.025, 5, 8.5),
      },
      {
        id: 'marshall-final',
        label: 'Final Perimeter (6,026 ac)',
        atMinutes: 360,
        acres: 6026,
        color: '#f43f5e',
        coordinates: makeOrganicPerimeter(-105.158, 39.963, 0.076, 0.030, 4, 9.1),
      },
    ],
    historicalSummary: {
      finalAcres: 6026,
      structuresDestroyed: 1084,
      peakWindMph: 115,
      minHumidityPct: 15,
      cause: 'Extreme Chinook windstorm over drought-cured winter grassland',
    },
    learningObjectives: [
      'Understand why fine cured grass fuels combined with 85+ mph winds create faster Rates of Spread than forest fires.',
      'Observe how a mid-winter cold front and precipitation rapidly change fuel moisture and fire behavior.',
      'Practice rapid WUI Evacuation Orders and wide dozer/engine point-defense triage along suburban edges.',
    ],
    tacticalNotes:
      'Winter grass firestorms move at blistering speed (3+ mph!). Traditional narrow hand lines cannot stop 100 mph wind-driven spotting. Focus on immediate Evacuation Zones for Superior & Louisville, wide dozer breaks along open space edges, and engine point protection.',
    watchOutSituations: [
      '#10: Attempting frontal assault on fire',
      '#15: Wind increases and/or changes direction',
      '#16: Getting frequent spot fires across line',
    ],
    landmarks: [
      { name: 'Marshall Mesa Origin', type: 'origin', lng: -105.231, lat: 39.956 },
      { name: 'Superior (WUI)', type: 'town', lng: -105.168, lat: 39.952 },
      { name: 'Louisville (WUI)', type: 'town', lng: -105.134, lat: 39.977 },
      { name: 'Marshall Lake', type: 'river', lng: -105.215, lat: 39.955 },
      { name: 'US-36 Corridor', type: 'road', lng: -105.158, lat: 39.958 },
    ],
    baseElevationM: 1620,
    elevationRangeM: 280,
    dominantFuel: FUEL_TYPE.GRASS,
    terrainZones: [
      // Foothills slope descending West -> East
      { type: 'ridge', cx: 0.08, cy: 0.50, rx: 0.16, ry: 0.55, strength: 0.9 },
      // Coal Creek drainage
      { type: 'valley', cx: 0.52, cy: 0.55, rx: 0.35, ry: 0.08, angleDeg: -10, strength: -0.25 },
      // Marshall Lake & Harper Lake
      { type: 'water', cx: 0.28, cy: 0.58, rx: 0.032, ry: 0.028, strength: 1.0 },
      { type: 'water', cx: 0.62, cy: 0.32, rx: 0.025, ry: 0.020, strength: 1.0 },
      // Tall cured prairie grass across western mesa
      { type: 'grass', cx: 0.32, cy: 0.50, rx: 0.35, ry: 0.45, strength: 1.0 },
      // WUI Superior & Louisville
      { type: 'wui', cx: 0.56, cy: 0.58, rx: 0.13, ry: 0.11, strength: 1.0 },
      { type: 'wui', cx: 0.74, cy: 0.36, rx: 0.15, ry: 0.14, strength: 1.0 },
      { type: 'wui', cx: 0.80, cy: 0.62, rx: 0.10, ry: 0.09, strength: 1.0 },
    ],
  },

  {
    id: 'lahaina-2023',
    name: 'Lahaina Fire (2023)',
    subtitle: 'West Maui Downslope Winds → Lahaina Coast, HI',
    date: 'August 8, 2023',
    location: 'Maui County, Hawaii',
    isHistorical: true,
    difficulty: 'Catastrophic',
    bounds: [-156.710, 20.840, -156.625, 20.910],
    initialCenter: [-156.670, 20.876],
    initialZoom: 12.8,
    initialPitch: 44,
    initialBearing: 28,
    defaultIgnition: [-156.664, 20.880], // Lahainaluna Rd above town
    initialWeather: {
      windSpeedMph: 62,
      windDirectionDeg: 58, // Hurricane Dora-enhanced NE downslope trade winds
      temperatureF: 85,
      humidityPct: 24,
      fuelMoisturePct: 5,
      hainesIndex: 5,
      precipitation: 0,
    },
    weatherTimeline: [
      {
        atMinutes: 35,
        title: 'DOWNSLOPE TRADE WIND ACCELERATION (70 MPH)',
        description:
          'Pressure gradient from Hurricane Dora accelerates dry NE winds down West Maui slopes through invasive guinea grass directly into Lahaina.',
        severity: 'critical',
        changes: { windSpeedMph: 70, windDirectionDeg: 62, humidityPct: 20, fuelMoisturePct: 4 },
      },
      {
        atMinutes: 110,
        title: 'WATER PRESSURE LOSS & SINGLE-ROAD BOTTLENECK',
        description:
          'Rapid WUI ignition along Front Street and Honoapiilani Highway compresses evacuation routes against the ocean shoreline.',
        severity: 'critical',
        changes: { windSpeedMph: 64, windDirectionDeg: 68, humidityPct: 22 },
      },
    ],
    historicalPerimeters: [
      {
        id: 'lahaina-1h',
        label: 'T+1h (Lahainaluna → Bypass)',
        atMinutes: 60,
        acres: 420,
        color: '#38bdf8',
        coordinates: makeOrganicPerimeter(-156.672, 20.877, 0.012, 0.008, 215, 11.2),
      },
      {
        id: 'lahaina-final',
        label: 'Final Perimeter (2,170 ac)',
        atMinutes: 240,
        acres: 2170,
        color: '#f43f5e',
        coordinates: makeOrganicPerimeter(-156.676, 20.873, 0.022, 0.017, 218, 12.4),
      },
    ],
    historicalSummary: {
      finalAcres: 2170,
      structuresDestroyed: 2207,
      peakWindMph: 75,
      minHumidityPct: 19,
      cause: 'Re-ignition / downed power lines in non-native guinea grass under extreme downslope winds',
    },
    learningObjectives: [
      'Recognize how non-native dry grasslands adjacent to dense historic coastal WUI behave like flash fuel.',
      'Practice pre-cutting fuel breaks along the Lahaina Bypass buffer before flames reach dense timber-frame structures.',
      'Evaluate coastal evacuation constraints where the ocean blocks retreat on the downwind side.',
    ],
    tacticalNotes:
      'The Pacific Ocean sits immediately downwind to the SW, leaving zero retreat path if WUI ignites before evacuation. Cut wide dozer/retardant lines along the upper Lahaina Bypass immediately and stage engines along the urban edge.',
    watchOutSituations: [
      '#11: Unburned fuel between you and fire',
      '#15: Wind increases and/or changes direction',
      '#17: Terrain and fuels make escape to safety zones difficult',
    ],
    landmarks: [
      { name: 'Lahainaluna Rd Origin', type: 'origin', lng: -156.664, lat: 20.880 },
      { name: 'Historic Lahaina (WUI)', type: 'town', lng: -156.681, lat: 20.874 },
      { name: 'West Maui Foothills', type: 'ridge', lng: -156.642, lat: 20.888 },
      { name: 'Pacific Coastline', type: 'river', lng: -156.693, lat: 20.870 },
    ],
    baseElevationM: 0,
    elevationRangeM: 880,
    dominantFuel: FUEL_TYPE.GRASS,
    terrainZones: [
      // Pacific Ocean covering southwest shoreline
      { type: 'water', cx: 0.16, cy: 0.68, rx: 0.28, ry: 0.56, angleDeg: -32, strength: 1.0 },
      { type: 'water', cx: 0.08, cy: 0.30, rx: 0.18, ry: 0.42, angleDeg: -22, strength: 1.0 },
      // Steep West Maui Mountains rising to the NE
      { type: 'ridge', cx: 0.85, cy: 0.28, rx: 0.32, ry: 0.44, angleDeg: -25, strength: 0.95 },
      { type: 'chaparral', cx: 0.72, cy: 0.34, rx: 0.24, ry: 0.32, strength: 1.0 },
      // Fallow guinea grass slopes
      { type: 'grass', cx: 0.54, cy: 0.48, rx: 0.22, ry: 0.34, strength: 1.0 },
      // Dense coastal WUI Lahaina
      { type: 'wui', cx: 0.36, cy: 0.54, rx: 0.12, ry: 0.19, angleDeg: -28, strength: 1.0 },
    ],
  },

  {
    id: 'sierra-sandbox',
    name: 'Sierra Tactical Sandbox',
    subtitle: 'Free-Play Training Basin — Yosemite Foothills, CA',
    date: 'Custom Training Exercise',
    location: 'Mariposa County, California',
    isHistorical: false,
    difficulty: 'Sandbox',
    bounds: [-119.95, 37.58, -119.75, 37.72],
    initialCenter: [-119.85, 37.65],
    initialZoom: 11.9,
    initialPitch: 40,
    initialBearing: 0,
    defaultIgnition: [-119.875, 37.638],
    initialWeather: {
      windSpeedMph: 18,
      windDirectionDeg: 240,
      temperatureF: 88,
      humidityPct: 18,
      fuelMoisturePct: 6,
      hainesIndex: 4,
      precipitation: 0,
    },
    weatherTimeline: [],
    historicalPerimeters: [],
    historicalSummary: {
      finalAcres: 0,
      structuresDestroyed: 0,
      peakWindMph: 18,
      minHumidityPct: 18,
      cause: 'Open instructor/trainee sandbox — set custom ignitions, weather shifts, and suppression plans',
    },
    learningObjectives: [
      'Drop one or multiple incendiary points anywhere in mixed grass, chaparral, timber, and river terrain.',
      'Compare direct attack (handlines, water drops) vs. indirect attack (dozer lines + backburning blacklines).',
      'Experiment with weather sliders: test how doubling wind speed or dropping humidity transforms containment difficulty.',
    ],
    tacticalNotes:
      'Use this basin to test fire behavior fundamentals! Try igniting at the bottom of a ridge vs. the top, or build a dozer line and ignite a controlled backburn along its inside edge to create a wide blackline.',
    watchOutSituations: [
      'Practice L.C.E.S.: Lookouts, Communications, Escape Routes, Safety Zones',
      'Test Alignment of Forces: Fuel + Weather + Topography',
    ],
    landmarks: [
      { name: 'Merced River Gorge', type: 'river', lng: -119.845, lat: 37.665 },
      { name: 'Pine Ridge Lookout', type: 'ridge', lng: -119.812, lat: 37.678 },
      { name: 'Timber Creek Village', type: 'town', lng: -119.795, lat: 37.648 },
      { name: 'Granite Dome', type: 'ridge', lng: -119.895, lat: 37.685 },
    ],
    baseElevationM: 640,
    elevationRangeM: 920,
    dominantFuel: FUEL_TYPE.TIMBER,
    terrainZones: [
      // Merced River cutting diagonally
      { type: 'valley', cx: 0.52, cy: 0.40, rx: 0.45, ry: 0.08, angleDeg: -18, strength: -0.75 },
      { type: 'water', cx: 0.52, cy: 0.40, rx: 0.46, ry: 0.022, angleDeg: -18, strength: 1.0 },
      // Pine Ridge high ground NE
      { type: 'ridge', cx: 0.72, cy: 0.28, rx: 0.24, ry: 0.20, angleDeg: 20, strength: 0.85 },
      // Granite Dome rocky peak NW
      { type: 'peak', cx: 0.26, cy: 0.24, rx: 0.14, ry: 0.14, strength: 0.9 },
      { type: 'rock', cx: 0.26, cy: 0.24, rx: 0.07, ry: 0.06, strength: 1.0 },
      // Mixed fuels
      { type: 'grass', cx: 0.25, cy: 0.72, rx: 0.24, ry: 0.22, strength: 1.0 },
      { type: 'chaparral', cx: 0.48, cy: 0.62, rx: 0.22, ry: 0.20, strength: 1.0 },
      { type: 'timber', cx: 0.72, cy: 0.28, rx: 0.26, ry: 0.24, strength: 1.0 },
      // Village WUI
      { type: 'wui', cx: 0.78, cy: 0.52, rx: 0.09, ry: 0.08, strength: 1.0 },
    ],
  },
];
