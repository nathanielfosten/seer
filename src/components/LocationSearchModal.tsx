import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  MapPin,
  Crosshair,
  Loader2,
  X,
  Globe,
  Sparkles,
} from 'lucide-react';
import {
  GeoSearchResult,
  QUICK_LOCATIONS,
  searchLocations,
} from '../services/realWorldData';

interface LocationSearchModalProps {
  isOpen: boolean;
  mapboxToken: string;
  currentMapCenter: [number, number];
  isLoadingLocation: boolean;
  loadingLabel: string | null;
  onSelectLocation: (loc: { name: string; subtitle: string; lng: number; lat: number }) => void;
  onClose: () => void;
}

export const LocationSearchModal: React.FC<LocationSearchModalProps> = ({
  isOpen,
  mapboxToken,
  currentMapCenter,
  isLoadingLocation,
  loadingLabel,
  onSelectLocation,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  // Debounced geocoding lookup
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const hits = await searchLocations(trimmed, mapboxToken);
      if (!cancelled) {
        setResults(hits);
        setSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, isOpen, mapboxToken]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoadingLocation) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isLoadingLocation, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isLoadingLocation) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-3xl glass-surface animate-glass-in overflow-hidden shadow-2xl">
        {/* Spotlight Search Input Row */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
          {searching || isLoadingLocation ? (
            <Loader2 className="w-4.5 h-4.5 text-[#7dd3fc] animate-spin shrink-0" />
          ) : (
            <Search className="w-4.5 h-4.5 text-[#a5b4fc] shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            disabled={isLoadingLocation}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any town, forest, station, or lat, lng..."
            className="flex-1 bg-transparent text-[14.5px] text-white placeholder:text-white/35 focus:outline-none"
          />
          {query && !isLoadingLocation && (
            <button
              onClick={() => setQuery('')}
              className="p-1 rounded-full hover:bg-white/10 text-white/45 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            disabled={isLoadingLocation}
            aria-label="Close Search"
            className="px-2 py-0.5 rounded-md bg-white/[0.08] text-[10.5px] font-medium text-white/55 hover:text-white cursor-pointer"
          >
            ESC
          </button>
        </div>

        {/* Loading Overlay Banner */}
        {isLoadingLocation ? (
          <div className="p-7 text-center space-y-3">
            <div className="w-10 h-10 mx-auto rounded-2xl bg-[#818cf8]/20 text-[#7dd3fc] flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
            <div>
              <div className="text-[14px] font-semibold text-white">
                Building Live Sector — {loadingLabel}
              </div>
              <p className="text-[12px] text-white/50 mt-1">
                Fetching real Open-Meteo hourly weather, terrain elevation &amp; OpenStreetMap features...
              </p>
            </div>
          </div>
        ) : (
          <div className="max-h-[58vh] overflow-y-auto p-3 space-y-3">
            {/* Search Results */}
            {query.trim().length >= 2 ? (
              results.length > 0 ? (
                <div className="space-y-1">
                  <div className="px-2 text-[10.5px] font-semibold uppercase tracking-wider text-white/40">
                    Search Results
                  </div>
                  {results.map((hit) => (
                    <button
                      key={hit.id}
                      onClick={() => onSelectLocation(hit)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-white/[0.09] text-left transition-colors cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-[#38bdf8]/15 text-[#7dd3fc] flex items-center justify-center shrink-0 group-hover:bg-[#38bdf8]/25">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-white truncate">
                          {hit.name}
                        </div>
                        <div className="text-[11.5px] text-white/50 truncate">
                          {hit.subtitle}
                        </div>
                      </div>
                      <span className="text-[10.5px] text-white/35 tabular-nums shrink-0">
                        {hit.lat.toFixed(2)}°, {hit.lng.toFixed(2)}°
                      </span>
                    </button>
                  ))}
                </div>
              ) : !searching ? (
                <div className="py-6 text-center text-[12.5px] text-white/45">
                  No places found for &ldquo;{query}&rdquo;. Try a city name or GPS coordinates like <span className="text-white/75 font-mono">39.76, -121.62</span>.
                </div>
              ) : null
            ) : (
              <>
                {/* One-Tap: Use Current Map Viewport */}
                <button
                  onClick={() =>
                    onSelectLocation({
                      name: `Sector ${currentMapCenter[1].toFixed(2)}°N`,
                      subtitle: `${currentMapCenter[1].toFixed(4)}°, ${currentMapCenter[0].toFixed(4)}°`,
                      lng: currentMapCenter[0],
                      lat: currentMapCenter[1],
                    })
                  }
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl bg-gradient-to-r from-[#38bdf8]/14 to-[#a855f7]/16 border border-[#a5b4fc]/25 hover:border-[#a5b4fc]/45 text-left transition-all cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/10 text-[#bae6fd] flex items-center justify-center shrink-0">
                    <Crosshair className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-white">
                      Train at Current Map Center
                    </div>
                    <div className="text-[11.5px] text-white/55 tabular-nums">
                      Load live weather, real elevation &amp; roads at {currentMapCenter[1].toFixed(3)}°,{' '}
                      {currentMapCenter[0].toFixed(3)}°
                    </div>
                  </div>
                  <Sparkles className="w-4 h-4 text-[#c4b5fd] shrink-0" />
                </button>

                {/* Quick-Jump Real-World Fire Regions */}
                <div className="space-y-1.5">
                  <div className="px-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-white/40">
                    <Globe className="w-3 h-3 text-[#7dd3fc]" />
                    Real-World Quick Jump (Live Weather + Elevation)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {QUICK_LOCATIONS.map((loc) => (
                      <button
                        key={loc.id}
                        onClick={() => onSelectLocation(loc)}
                        className="p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.06] hover:border-white/15 text-left transition-all cursor-pointer"
                      >
                        <div className="text-[12.5px] font-semibold text-white truncate">
                          {loc.name}
                        </div>
                        <div className="text-[11px] text-white/45 truncate mt-0.5">
                          {loc.subtitle}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Footer note */}
        <div className="px-4 py-2.5 border-t border-white/[0.07] flex items-center justify-between text-[11px] text-white/40">
          <span>Live weather via Open-Meteo · Terrain &amp; roads via OSM / Mapbox DEM</span>
          <span className="font-mono text-white/35">⌘K</span>
        </div>
      </div>
    </div>
  );
};
