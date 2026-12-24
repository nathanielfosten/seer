import type { StyleSpecification } from 'maplibre-gl';

export function compassLabel(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 22.5) % 16];
}

export function formatSimTime(totalMinutes: number): string {
  const mins = Math.floor(totalMinutes);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `T+${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatFeetOrMiles(feet: number): string {
  if (feet >= 5280) {
    return `${(feet / 5280).toFixed(2)} mi`;
  }
  return `${Math.round(feet).toLocaleString()} ft`;
}

/** Generate a GeoJSON polygon circle around a point (meters radius) for engine suppression rings */
export function makeCircleRing(lng: number, lat: number, radiusMeters: number, steps = 28): [number, number][] {
  const ring: [number, number][] = [];
  const dLat = radiusMeters / 111320;
  const dLng = radiusMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([lng + Math.cos(a) * dLng, lat + Math.sin(a) * dLat]);
  }
  return ring;
}

/** Build clean, watermark-free raster styles (Esri World Imagery / Topo / Dark Gray) for MapLibre fallback */
export function getFallbackStyle(styleKey: 'satellite' | 'topo-free' | 'dark' | 'outdoors'): StyleSpecification {
  if (styleKey === 'outdoors' || styleKey === 'topo-free') {
    return {
      version: 8,
      sources: {
        'esri-topo': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          attribution: 'Tiles © Esri — World Topo Map',
        },
      },
      layers: [
        {
          id: 'topo-base',
          type: 'raster',
          source: 'esri-topo',
          paint: {
            'raster-brightness-max': 0.88,
            'raster-contrast': 0.08,
          },
        },
      ],
    };
  }

  if (styleKey === 'dark') {
    return {
      version: 8,
      sources: {
        'esri-dark': {
          type: 'raster',
          tiles: [
            'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          attribution: 'Tiles © Esri — Dark Gray Canvas',
        },
        'esri-dark-ref': {
          type: 'raster',
          tiles: [
            'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
        },
      },
      layers: [
        {
          id: 'dark-base',
          type: 'raster',
          source: 'esri-dark',
        },
        {
          id: 'dark-ref',
          type: 'raster',
          source: 'esri-dark-ref',
          paint: { 'raster-opacity': 0.85 },
        },
      ],
    };
  }

  // Default: Esri World Imagery Satellite + Esri World Boundaries & Places labels (zero watermarks)
  return {
    version: 8,
    sources: {
      'esri-sat': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution: 'Tiles © Esri — Maxar, Earthstar Geographics',
      },
      'esri-labels': {
        type: 'raster',
        tiles: [
          'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
      },
    },
    layers: [
      {
        id: 'esri-sat-layer',
        type: 'raster',
        source: 'esri-sat',
        paint: {
          'raster-brightness-max': 0.92,
          'raster-saturation': -0.05,
        },
      },
      {
        id: 'esri-labels-layer',
        type: 'raster',
        source: 'esri-labels',
        paint: {
          'raster-opacity': 0.78,
        },
      },
    ],
  };
}

export function getMapboxStyleUrl(styleKey: 'satellite' | 'outdoors' | 'dark' | 'topo-free'): string {
  switch (styleKey) {
    case 'outdoors':
    case 'topo-free':
      return 'mapbox://styles/mapbox/outdoors-v12';
    case 'dark':
      return 'mapbox://styles/mapbox/dark-v11';
    case 'satellite':
    default:
      return 'mapbox://styles/mapbox/satellite-streets-v12';
  }
}
