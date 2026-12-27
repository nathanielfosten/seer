import React, { useState, useRef } from 'react';
import {
  Wind,
  RotateCw,
  Zap,
  CloudRain,
  X,
  Home,
  Flame,
  RefreshCw,
  Route,
  Plane,
  Droplets,
  AlertTriangle,
} from 'lucide-react';
import {
  ForecastResult,
  SecondOrderStatus,
  SimulationMetrics,
  TelemetryPoint,
  WeatherState,
  WildfireScenario,
} from '../types/simulation';
import { compassLabel } from '../utils/geo';
import { SeerOrbIcon } from './SeerOrbIcon';

interface WeatherInspectorSheetProps {
  isOpen: boolean;
  weather: WeatherState;
  onChangeWeather: (patch: Partial<WeatherState>) => void;
  autoWeatherTimeline: boolean;
  onToggleAutoWeather: () => void;
  metrics: SimulationMetrics;
  history: TelemetryPoint[];
  scenario: WildfireScenario;
  forecast: ForecastResult | null;
  forecastActive: boolean;
  onToggleForecast: () => void;
  secondOrder: SecondOrderStatus;
  isSyncingWeather: boolean;
  onSyncLiveWeather: () => void;
  onClose: () => void;
}

/** Minimal Apple-style interactive Wind Compass */
const WindDial: React.FC<{
  directionDeg: number;
  windSpeedMph: number;
  onChange: (deg: number) => void;
}> = ({ directionDeg, windSpeedMph, onChange }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromClient = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let deg = (Math.atan2(clientX - cx, -(clientY - cy)) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    onChange(Math.round(deg) % 360);
  };

  const downwindDeg = (directionDeg + 180) % 360;

  return (
    <div className="flex items-center gap-3.5 p-2.5 rounded-2xl glass-subtle">
      <svg
        ref={svgRef}
        viewBox="0 0 100 100"
        className="w-16 h-16 shrink-0 cursor-pointer select-none"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) updateFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
      >
        <circle cx="50" cy="50" r="44" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
        <circle cx="50" cy="50" r="30" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        <text x="50" y="15" textAnchor="middle" fill="rgba(255,255,255,0.55)" fontSize="8.5" fontWeight="600">N</text>
        <text x="87" y="53" textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="8" fontWeight="500">E</text>
        <text x="50" y="92" textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="8" fontWeight="500">S</text>
        <text x="13" y="53" textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="8" fontWeight="500">W</text>

        <g transform={`rotate(${directionDeg} 50 50)`}>
          <circle cx="50" cy="17" r="4" fill="#64d2ff" />
        </g>
        <g transform={`rotate(${downwindDeg} 50 50)`}>
          <line x1="50" y1="67" x2="50" y2="25" stroke="#ff7a2f" strokeWidth="2.5" strokeLinecap="round" />
          <polygon points="50,18 45,28 55,28" fill="#ff7a2f" />
        </g>
        <circle cx="50" cy="50" r="2.8" fill="#ffffff" />
      </svg>

      <div className="min-w-0 space-y-1">
        <div className="text-[11px] text-white/45">Drag dial to rotate wind</div>
        <div className="text-[15px] font-semibold text-white tabular-nums tracking-tight">
          From {compassLabel(directionDeg)} · {directionDeg}°
        </div>
        <div className="text-[12px] text-[#ff8a50] font-medium">
          Spreading toward {compassLabel(downwindDeg)}
        </div>
        <div className="text-[11px] text-white/50 tabular-nums">
          {windSpeedMph >= 45
            ? 'Extreme firestorm gusts'
            : windSpeedMph >= 25
              ? 'High wind advisory'
              : windSpeedMph >= 12
                ? 'Moderate breeze'
                : 'Calm winds'}
        </div>
      </div>
    </div>
  );
};

/** Clean Apple Health-style growth curve */
const GrowthChart: React.FC<{
  history: TelemetryPoint[];
  scenario: WildfireScenario;
}> = ({ history, scenario }) => {
  if (history.length < 2) {
    return (
      <div className="h-20 rounded-2xl glass-subtle flex items-center justify-center text-[11.5px] text-white/40">
        Ignite fire to track growth curve
      </div>
    );
  }

  const maxMinutes = Math.max(60, history[history.length - 1].simMinutes);
  const maxHistAcres = scenario.historicalPerimeters.reduce(
    (acc, hp) => (hp.atMinutes <= maxMinutes * 1.15 ? Math.max(acc, hp.acres) : acc),
    0
  );
  const maxSimAcres = history.reduce((acc, p) => Math.max(acc, p.acresBurned), 50);
  const maxY = Math.max(maxSimAcres, maxHistAcres, 100) * 1.15;

  const w = 260;
  const h = 68;
  const simPath = history
    .map((pt, i) => {
      const x = (pt.simMinutes / maxMinutes) * w;
      const y = h - (pt.acresBurned / maxY) * (h - 10) - 5;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const histPoints = [
    { atMinutes: 0, acres: 0 },
    ...scenario.historicalPerimeters.filter((hp) => hp.atMinutes <= maxMinutes * 1.15),
  ];
  const histPath =
    histPoints.length >= 2
      ? histPoints
          .map((pt, i) => {
            const x = Math.min(w, (pt.atMinutes / maxMinutes) * w);
            const y = h - (pt.acres / maxY) * (h - 10) - 5;
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div className="p-3 rounded-2xl glass-subtle">
      <div className="flex items-center justify-between text-[11px] text-white/50 mb-1.5">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#ff7a2f]" /> Simulated
        </span>
        {histPath && (
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#bf5af2]" /> Historical
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-16 overflow-visible">
        <line x1="0" y1={h - 5} x2={w} y2={h - 5} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
        {histPath && (
          <path d={histPath} fill="none" stroke="#bf5af2" strokeWidth="1.7" strokeDasharray="3 3" />
        )}
        <path d={simPath} fill="none" stroke="#ff7a2f" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </div>
  );
};

export const WeatherInspectorSheet: React.FC<WeatherInspectorSheetProps> = ({
  isOpen,
  weather,
  onChangeWeather,
  autoWeatherTimeline,
  onToggleAutoWeather,
  metrics,
  history,
  scenario,
  forecast,
  forecastActive,
  onToggleForecast,
  secondOrder,
  isSyncingWeather,
  onSyncLiveWeather,
  onClose,
}) => {
  const [tab, setTab] = useState<'weather' | 'behavior' | 'impacts'>('weather');

  if (!isOpen) return null;

  return (
    <div className="pointer-events-auto fixed top-18 right-4 bottom-22 w-[322px] max-w-[calc(100vw-32px)] z-30 flex flex-col rounded-2xl glass-surface animate-glass-in overflow-hidden">
      {/* 3-Way Segmented Header: Weather | Fire | Impacts */}
      <div className="p-3 pb-2.5 flex items-center gap-2 border-b border-white/[0.07] shrink-0">
        <div className="flex-1 p-0.5 rounded-xl bg-white/[0.06] grid grid-cols-3">
          <button
            onClick={() => setTab('weather')}
            className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all cursor-pointer ${
              tab === 'weather'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Weather
          </button>
          <button
            onClick={() => setTab('behavior')}
            className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all cursor-pointer ${
              tab === 'behavior'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Fire
          </button>
          <button
            onClick={() => setTab('impacts')}
            className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all cursor-pointer flex items-center justify-center gap-1 ${
              tab === 'impacts'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            <span>Impacts</span>
            {(secondOrder.trappedSectorRisk || secondOrder.crownFireActive || secondOrder.airOpsStatus === 'grounded') && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#ff453a]" />
            )}
          </button>
        </div>
        <button
          onClick={onClose}
          aria-label="Close Inspector"
          className="w-7 h-7 rounded-full hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {tab === 'weather' ? (
          <>
            {/* Live Weather Sync Pill */}
            <div className="flex items-center justify-between px-3 py-1.5 rounded-xl glass-subtle text-[11px]">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    scenario.liveWeatherMeta?.isLive ? 'bg-[#30d158]' : 'bg-white/30'
                  }`}
                />
                <span className="text-white/80 truncate">
                  {scenario.liveWeatherMeta?.isLive
                    ? `Live · ${scenario.liveWeatherMeta.fetchedAt} · Gust ${scenario.liveWeatherMeta.windGustMph} mph`
                    : 'Scenario Weather'}
                </span>
              </div>
              <button
                onClick={onSyncLiveWeather}
                disabled={isSyncingWeather}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7dd3fc] hover:text-[#bae6fd] disabled:opacity-50 cursor-pointer shrink-0 ml-2"
              >
                <RefreshCw className={`w-3 h-3 ${isSyncingWeather ? 'animate-spin' : ''}`} />
                {isSyncingWeather ? 'Syncing' : 'Sync Live'}
              </button>
            </div>

            <WindDial
              directionDeg={weather.windDirectionDeg}
              windSpeedMph={weather.windSpeedMph}
              onChange={(deg) => onChangeWeather({ windDirectionDeg: deg })}
            />

            {/* Sliders */}
            <div className="space-y-1.5 px-0.5">
              {[
                {
                  label: 'Wind Speed',
                  value: `${weather.windSpeedMph} mph`,
                  min: 0,
                  max: 110,
                  step: 1,
                  val: weather.windSpeedMph,
                  onChange: (v: number) => onChangeWeather({ windSpeedMph: v }),
                },
                {
                  label: 'Temperature',
                  value: `${weather.temperatureF}°F`,
                  min: 25,
                  max: 118,
                  step: 1,
                  val: weather.temperatureF,
                  onChange: (v: number) => onChangeWeather({ temperatureF: v }),
                },
                {
                  label: 'Relative Humidity',
                  value: `${weather.humidityPct}%`,
                  min: 4,
                  max: 95,
                  step: 1,
                  val: weather.humidityPct,
                  accent: weather.humidityPct <= 15 ? 'text-[#ff6961]' : 'text-white',
                  onChange: (v: number) => {
                    const estMoist = Math.max(2, Math.min(26, Math.round(v * 0.25 + 1.5)));
                    onChangeWeather({ humidityPct: v, fuelMoisturePct: estMoist });
                  },
                },
                {
                  label: 'Fuel Moisture',
                  value: `${weather.fuelMoisturePct}%`,
                  min: 2,
                  max: 28,
                  step: 1,
                  val: weather.fuelMoisturePct,
                  onChange: (v: number) => onChangeWeather({ fuelMoisturePct: v }),
                },
                {
                  label: 'Instability (Spotting)',
                  value: `Haines ${weather.hainesIndex}/6`,
                  min: 1,
                  max: 6,
                  step: 1,
                  val: weather.hainesIndex,
                  onChange: (v: number) => onChangeWeather({ hainesIndex: v }),
                },
                {
                  label: 'Precipitation',
                  value: `${weather.precipitation.toFixed(2)} in/hr`,
                  min: 0,
                  max: 0.8,
                  step: 0.05,
                  val: weather.precipitation,
                  onChange: (v: number) => onChangeWeather({ precipitation: v }),
                },
              ].map((s) => (
                <div key={s.label}>
                  <div className="flex items-center justify-between text-[11.5px] mb-0.5">
                    <span className="text-white/65">{s.label}</span>
                    <span className={`font-semibold tabular-nums ${s.accent ?? 'text-white'}`}>
                      {s.value}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={s.val}
                    onChange={(e) => s.onChange(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
              ))}
            </div>

            {/* Historical / Live Forecast Weather Timeline Switch */}
            {scenario.weatherTimeline.length > 0 && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded-xl glass-subtle">
                <div className="flex items-center gap-2 text-[11.5px] text-white/85">
                  <Wind className="w-3.5 h-3.5 text-[#64d2ff]" />
                  <span>
                    {scenario.liveWeatherMeta?.isLive
                      ? 'Live Forecast Shifts'
                      : 'Historical Weather Shifts'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoWeatherTimeline}
                  onClick={onToggleAutoWeather}
                  className={`w-10 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                    autoWeatherTimeline ? 'bg-[#30d158]' : 'bg-white/15'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                      autoWeatherTimeline ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Quick Drills */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40 px-0.5">
                Quick Weather Drills
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() =>
                    onChangeWeather({
                      windDirectionDeg: (weather.windDirectionDeg + 180) % 360,
                      windSpeedMph: Math.min(110, Math.max(32, weather.windSpeedMph + 12)),
                    })
                  }
                  className="py-2 px-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-white/85 flex flex-col items-center gap-1 transition-colors cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[#ff6961]" />
                  180° Shift
                </button>
                <button
                  onClick={() =>
                    onChangeWeather({
                      windSpeedMph: Math.min(110, weather.windSpeedMph + 25),
                      humidityPct: Math.max(6, weather.humidityPct - 8),
                      fuelMoisturePct: Math.max(2, weather.fuelMoisturePct - 2),
                    })
                  }
                  className="py-2 px-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-white/85 flex flex-col items-center gap-1 transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-[#ff9f0a]" />
                  Gust +25
                </button>
                <button
                  onClick={() =>
                    onChangeWeather({
                      precipitation: weather.precipitation > 0 ? 0 : 0.45,
                      humidityPct: weather.precipitation > 0 ? 18 : 76,
                      fuelMoisturePct: weather.precipitation > 0 ? 5 : 18,
                    })
                  }
                  className="py-2 px-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-white/85 flex flex-col items-center gap-1 transition-colors cursor-pointer"
                >
                  <CloudRain className="w-3.5 h-3.5 text-[#64d2ff]" />
                  {weather.precipitation > 0 ? 'Dry Out' : 'Rain'}
                </button>
              </div>
            </div>
          </>
        ) : tab === 'behavior' ? (
          <>
            {/* Clean 2x2 Metrics */}
            <div className="grid grid-cols-2 gap-2">
              <div className="p-3 rounded-2xl glass-subtle">
                <div className="text-[11px] text-white/45">Acres Burned</div>
                <div className="text-[20px] font-semibold text-white tabular-nums tracking-tight mt-0.5">
                  {metrics.acresBurned.toLocaleString()}
                </div>
                <div className="text-[11px] text-white/45 tabular-nums">
                  {metrics.activeFlameAcres.toLocaleString()} active
                </div>
              </div>

              <div className="p-3 rounded-2xl glass-subtle">
                <div className="text-[11px] text-white/45">Containment</div>
                <div className="text-[20px] font-semibold text-[#30d158] tabular-nums tracking-tight mt-0.5">
                  {metrics.containmentPct}%
                </div>
                <div className="w-full h-1 rounded-full bg-white/10 mt-1.5 overflow-hidden">
                  <div
                    className="h-full bg-[#30d158] rounded-full transition-all duration-300"
                    style={{ width: `${metrics.containmentPct}%` }}
                  />
                </div>
                {metrics.tacticsStopsCount > 0 && (
                  <div className="text-[10.5px] text-[#30d158]/85 mt-1 tabular-nums">
                    Line holding flames
                  </div>
                )}
              </div>

              <div className="p-3 rounded-2xl glass-subtle">
                <div className="text-[11px] text-white/45">Rate of Spread</div>
                <div className="text-[16px] font-semibold text-white tabular-nums mt-0.5">
                  {metrics.rateOfSpreadChHr} ch/hr
                </div>
                <div className="text-[11px] text-white/45 tabular-nums">
                  {metrics.rateOfSpreadMph} mph
                </div>
              </div>

              <div className="p-3 rounded-2xl glass-subtle">
                <div className="text-[11px] text-white/45">Flame Length</div>
                <div className="text-[16px] font-semibold text-[#ff9f0a] tabular-nums mt-0.5">
                  {metrics.flameLengthFt} ft
                </div>
                <div className="text-[11px] text-white/45 tabular-nums">
                  {metrics.spotFiresCount} spot fires
                </div>
              </div>
            </div>

            <GrowthChart history={history} scenario={scenario} />

            {/* NWCG Hauling Chart Card */}
            <div className="p-3.5 rounded-2xl glass-subtle space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="flex items-center gap-1.5 text-white/85">
                  <Flame
                    className={`w-3.5 h-3.5 ${
                      metrics.haulingChartLevel >= 4
                        ? 'text-[#ff453a]'
                        : metrics.haulingChartLevel === 3
                          ? 'text-[#ff7a2f]'
                          : 'text-[#ff9f0a]'
                    }`}
                  />
                  Hauling Chart · Level {metrics.haulingChartLevel}
                </span>
                <span className="text-white/45 tabular-nums">
                  {metrics.firelineIntensityBtu.toLocaleString()} BTU
                </span>
              </div>
              <p className="text-[12px] text-white/70 leading-relaxed">
                {metrics.haulingChartGuidance}
              </p>
            </div>

            {/* WUI Structures */}
            {metrics.wuiStructuresAtRisk > 0 && (
              <div className="p-3.5 rounded-2xl glass-subtle space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-white/80 flex items-center gap-1.5 font-medium">
                    <Home className="w-3.5 h-3.5 text-[#ff6b9e]" />
                    Structures Protected
                  </span>
                  <span className="font-semibold text-[#30d158] tabular-nums">
                    {Math.round(
                      (metrics.wuiStructuresSaved / Math.max(1, metrics.wuiStructuresAtRisk)) * 100
                    )}
                    %
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#30d158] rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (metrics.wuiStructuresSaved / Math.max(1, metrics.wuiStructuresAtRisk)) * 100
                      )}%`,
                    }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-white/45 tabular-nums">
                  <span>{metrics.wuiStructuresSaved.toLocaleString()} safe</span>
                  <span>{metrics.wuiStructuresLost.toLocaleString()} lost</span>
                </div>
              </div>
            )}
          </>
        ) : (
          /* SEER PREDICTIVE FORECAST & SECOND-ORDER IMPACTS TAB */
          <div className="space-y-3">
            {/* Seer Forecast Card */}
            <div className="p-3 rounded-2xl bg-gradient-to-br from-[#38bdf8]/12 to-[#a855f7]/14 border border-[#a5b4fc]/25 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-white">
                  <SeerOrbIcon className="w-4 h-4 text-[#a5b4fc]" />
                  <span>Seer Forecast</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={forecastActive}
                  onClick={onToggleForecast}
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                    forecastActive ? 'bg-[#818cf8]' : 'bg-white/15'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                      forecastActive ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {forecast ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2 rounded-xl bg-black/25">
                      <div className="flex items-center gap-1.5 text-[10.5px] text-[#7dd3fc]">
                        <span className="w-2 h-2 rounded-full bg-[#38bdf8]" /> +1 Hour
                      </div>
                      <div className="text-[15px] font-semibold text-white tabular-nums mt-0.5">
                        {forecast.acres1h.toLocaleString()} ac
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-black/25">
                      <div className="flex items-center gap-1.5 text-[10.5px] text-[#d8b4fe]">
                        <span className="w-2 h-2 rounded-full bg-[#a855f7]" /> +3 Hours
                      </div>
                      <div className="text-[15px] font-semibold text-white tabular-nums mt-0.5">
                        {forecast.acres3h.toLocaleString()} ac
                      </div>
                    </div>
                  </div>
                  {forecast.acresSaved3h > 25 && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-[#30d158]/16 border border-[#30d158]/30 text-[11px] font-medium text-[#6ee7a0] tabular-nums">
                      Your tactical plan saves ~{forecast.acresSaved3h.toLocaleString()} ac over 3h
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[11.5px] text-white/55">
                  Toggle Forecast to project +1h / +3h arrival contours and plan impact.
                </p>
              )}
            </div>

            {/* Trapped Sector Critical Warning */}
            {secondOrder.trappedSectorRisk && (
              <div className="p-3 rounded-2xl bg-[#ff453a]/16 border border-[#ff453a]/40 flex items-start gap-2 text-[11.5px] text-[#ffb4af]">
                <AlertTriangle className="w-4 h-4 text-[#ff453a] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-white">Evacuation Bottleneck Risk</div>
                  <p className="mt-0.5 leading-snug">
                    Most major exit routes are severed or threatened within 60 min. Issue immediate evacuation orders.
                  </p>
                </div>
              </div>
            )}

            {/* Evacuation Corridors Status */}
            {secondOrder.corridorImpacts.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45 flex items-center gap-1.5 px-0.5">
                  <Route className="w-3 h-3 text-[#7dd3fc]" />
                  Evacuation Corridors
                </div>
                <div className="space-y-1.5">
                  {secondOrder.corridorImpacts.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl glass-subtle text-[11.5px] gap-2"
                    >
                      <span className="text-white/85 truncate">{c.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0 ${
                          c.status === 'severed'
                            ? 'bg-[#ff453a]/25 text-[#ff6961]'
                            : c.status === 'at-risk'
                              ? 'bg-[#ff9f0a]/22 text-[#ffb340]'
                              : 'bg-[#30d158]/18 text-[#30d158]'
                        }`}
                      >
                        {c.status === 'severed'
                          ? 'Severed'
                          : c.status === 'at-risk'
                            ? `ETA ~${c.etaMinutes}m`
                            : 'Clear'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Cascading Second-Order Systems */}
            <div className="space-y-2">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45 px-0.5">
                Cascading Second-Order Effects
              </div>

              {/* Crown Fire Transition */}
              <div className="p-2.5 rounded-xl glass-subtle flex items-center justify-between text-[11.5px]">
                <span className="text-white/75 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#ff7a2f]" />
                  Canopy Behavior
                </span>
                <span
                  className={`font-semibold ${
                    secondOrder.crownFireActive ? 'text-[#ff6961]' : 'text-white/85'
                  }`}
                >
                  {secondOrder.crownFireActive
                    ? 'Active Crown (+65% spots)'
                    : forecast?.projectedCrownFireEtaMin
                      ? `Risk in ~${forecast.projectedCrownFireEtaMin}m`
                      : 'Surface Fire'}
                </span>
              </div>

              {/* Air Ops Visibility & Downwind AQI */}
              <div className="p-2.5 rounded-xl glass-subtle space-y-1 text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-white/75 flex items-center gap-1.5">
                    <Plane className="w-3.5 h-3.5 text-[#7dd3fc]" />
                    Air Ops &amp; Smoke
                  </span>
                  <span
                    className={`font-semibold capitalize ${
                      secondOrder.airOpsStatus === 'grounded'
                        ? 'text-[#ff6961]'
                        : secondOrder.airOpsStatus === 'degraded'
                          ? 'text-[#ffb340]'
                          : 'text-[#30d158]'
                    }`}
                  >
                    {secondOrder.airOpsStatus === 'grounded' ? 'Grounded Risk' : secondOrder.airOpsStatus}
                  </span>
                </div>
                <p className="text-[11px] text-white/50 leading-snug">{secondOrder.airOpsReason}</p>
                <div className="flex items-center justify-between pt-1 text-[10.5px] text-white/55 tabular-nums">
                  <span>Downwind Smoke AQI</span>
                  <span
                    className={
                      secondOrder.downwindAqi >= 301
                        ? 'text-[#ff6961] font-semibold'
                        : secondOrder.downwindAqi >= 151
                          ? 'text-[#ffb340] font-semibold'
                          : 'text-white/80'
                    }
                  >
                    {secondOrder.downwindAqi} · {secondOrder.downwindAqiLabel}
                  </span>
                </div>
              </div>

              {/* WUI Municipal Hydrant Pressure */}
              <div className="p-2.5 rounded-xl glass-subtle space-y-1.5 text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-white/75 flex items-center gap-1.5">
                    <Droplets className="w-3.5 h-3.5 text-[#38bdf8]" />
                    WUI Hydrant Pressure
                  </span>
                  <span
                    className={`font-semibold tabular-nums ${
                      secondOrder.hydrantPressurePct < 60
                        ? 'text-[#ff6961]'
                        : secondOrder.hydrantPressurePct < 90
                          ? 'text-[#ffb340]'
                          : 'text-[#30d158]'
                    }`}
                  >
                    {secondOrder.hydrantPressurePct}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      secondOrder.hydrantPressurePct < 60
                        ? 'bg-[#ff453a]'
                        : secondOrder.hydrantPressurePct < 90
                          ? 'bg-[#ff9f0a]'
                          : 'bg-[#30d158]'
                    }`}
                    style={{ width: `${secondOrder.hydrantPressurePct}%` }}
                  />
                </div>
                {secondOrder.hydrantPressurePct < 95 && (
                  <p className="text-[10.5px] text-white/50">
                    Heavy WUI draw reducing ground engine suppression power.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
