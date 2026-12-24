import React from 'react';
import {
  Flame,
  ChevronDown,
  Wind,
  SlidersHorizontal,
  X,
  AlertTriangle,
  Radio,
  Award,
} from 'lucide-react';
import {
  RadioAlert,
  SimulationMetrics,
  WeatherState,
  WildfireScenario,
} from '../types/simulation';
import { compassLabel, formatSimTime } from '../utils/geo';

interface FloatingTopBarProps {
  scenario: WildfireScenario;
  weather: WeatherState;
  metrics: SimulationMetrics;
  scenarioOpen: boolean;
  inspectorOpen: boolean;
  onToggleScenario: () => void;
  onToggleInspector: () => void;
  onOpenDebrief: () => void;
  activeAlert: RadioAlert | null;
  onDismissAlert: () => void;
}

export const FloatingTopBar: React.FC<FloatingTopBarProps> = ({
  scenario,
  weather,
  metrics,
  scenarioOpen,
  inspectorOpen,
  onToggleScenario,
  onToggleInspector,
  onOpenDebrief,
  activeAlert,
  onDismissAlert,
}) => {
  const showCriticalBanner = metrics.safetyZoneThreatened || metrics.evacZoneBreached;

  return (
    <div className="pointer-events-none fixed top-4 inset-x-4 z-30 flex items-start justify-between gap-3">
      {/* Left Capsule: Brand + Scenario Switcher */}
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          onClick={onToggleScenario}
          className={`glass-pill h-11 pl-2 pr-3.5 rounded-full flex items-center gap-2.5 transition-all cursor-pointer hover:bg-white/[0.09] ${
            scenarioOpen ? 'ring-1 ring-white/25 bg-white/[0.11]' : ''
          }`}
        >
          <div className="w-7 h-7 rounded-full bg-gradient-to-b from-[#ff7a2f] to-[#ff3b30] flex items-center justify-center shadow-inner">
            <Flame className="w-3.5 h-3.5 text-white fill-white/20" />
          </div>
          <div className="flex items-center gap-2 text-left">
            <span className="text-[13.5px] font-semibold tracking-tight text-white/95 lowercase">
              seer
            </span>
            <span className="w-px h-3.5 bg-white/15" />
            <span className="text-[13px] font-medium text-white/75 max-w-[170px] truncate">
              {scenario.name}
            </span>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-white/50 transition-transform duration-200 ${
              scenarioOpen ? 'rotate-180 text-white/90' : ''
            }`}
          />
        </button>

        {/* Subtle Debrief pill once fire has progressed */}
        {metrics.acresBurned > 0 && (
          <button
            onClick={onOpenDebrief}
            title="After-Action Debrief"
            className="glass-pill h-11 px-3.5 rounded-full hidden lg:inline-flex items-center gap-1.5 text-[12px] font-medium text-white/80 hover:text-white hover:bg-white/[0.09] transition-all cursor-pointer"
          >
            <Award className="w-3.5 h-3.5 text-[#64d2ff]" />
            <span>Debrief</span>
          </button>
        )}
      </div>

      {/* Center Dynamic Island Notification Pill (only when an alert or safety warning is active) */}
      <div className="pointer-events-auto flex-1 flex justify-center min-w-0 max-w-md mx-auto">
        {showCriticalBanner ? (
          <div className="glass-pill px-4 py-2 rounded-full flex items-center gap-2.5 border-[#ff453a]/50 bg-[#2a0c0c]/85 animate-glass-in max-w-full">
            <AlertTriangle className="w-3.5 h-3.5 text-[#ff453a] shrink-0 animate-pulse" />
            <span className="text-[12px] font-medium text-white/95 truncate">
              {metrics.safetyZoneThreatened
                ? 'Safety Zone threatened — relocate crews immediately'
                : 'Fire front has entered an Evacuation Zone'}
            </span>
          </div>
        ) : activeAlert ? (
          <div className="glass-pill pl-3.5 pr-2 py-2 rounded-full flex items-center gap-2.5 animate-glass-in max-w-full">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                activeAlert.severity === 'critical'
                  ? 'bg-[#ff453a] animate-pulse'
                  : activeAlert.severity === 'warning'
                    ? 'bg-[#ff9f0a]'
                    : 'bg-[#64d2ff]'
              }`}
            />
            <Radio className="w-3.5 h-3.5 text-white/45 shrink-0 hidden sm:block" />
            <div className="text-[12px] text-white/90 truncate">
              <span className="font-semibold text-white">
                {formatSimTime(activeAlert.simMinutes)}
              </span>
              <span className="mx-1.5 text-white/30">·</span>
              <span className="text-white/80">{activeAlert.title}</span>
            </div>
            <button
              onClick={onDismissAlert}
              aria-label="Dismiss notification"
              className="p-1 rounded-full hover:bg-white/10 text-white/45 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Right Capsule: Calm Glanceable Telemetry + Inspector Toggle */}
      <div className="pointer-events-auto flex items-center">
        <button
          onClick={onToggleInspector}
          title="Open Weather & Fire Behavior Inspector"
          className={`glass-pill h-11 px-3.5 rounded-full flex items-center gap-3 transition-all cursor-pointer hover:bg-white/[0.09] ${
            inspectorOpen ? 'ring-1 ring-white/25 bg-white/[0.11]' : ''
          }`}
        >
          {/* Acres */}
          <div className="flex items-baseline gap-1 tabular-nums">
            <span className="text-[13px] font-semibold text-white">
              {metrics.acresBurned.toLocaleString()}
            </span>
            <span className="text-[11px] text-white/45">ac</span>
          </div>

          <span className="w-px h-3.5 bg-white/12 hidden sm:block" />

          {/* Containment */}
          <div className="hidden sm:flex items-baseline gap-1 tabular-nums">
            <span
              className={`text-[13px] font-semibold ${
                metrics.containmentPct >= 50 ? 'text-[#30d158]' : 'text-white/90'
              }`}
            >
              {metrics.containmentPct}%
            </span>
            <span className="text-[11px] text-white/45">held</span>
          </div>

          <span className="w-px h-3.5 bg-white/12" />

          {/* Wind */}
          <div className="flex items-center gap-1.5 tabular-nums">
            {metrics.redFlagWarning ? (
              <span
                title="Red Flag Warning (High Wind & Low RH)"
                className="w-2 h-2 rounded-full bg-[#ff453a] animate-pulse"
              />
            ) : (
              <Wind className="w-3.5 h-3.5 text-[#64d2ff]" />
            )}
            <span className="text-[13px] font-semibold text-white">
              {weather.windSpeedMph}
            </span>
            <span className="text-[11px] text-white/50">
              mph {compassLabel(weather.windDirectionDeg)}
            </span>
          </div>

          <span className="w-px h-3.5 bg-white/12" />

          <SlidersHorizontal
            className={`w-3.5 h-3.5 transition-colors ${
              inspectorOpen ? 'text-[#64d2ff]' : 'text-white/60'
            }`}
          />
        </button>
      </div>
    </div>
  );
};
