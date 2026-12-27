import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  StepForward,
  Flame,
  MousePointer2,
  Tractor,
  Pickaxe,
  Sparkles,
  Plane,
  Droplets,
  Truck,
  OctagonAlert,
  ShieldCheck,
  Flag,
  Undo2,
  Layers,
  ChevronUp,
  FlaskConical,
} from 'lucide-react';
import { SimulationMode, TacticalTool } from '../types/simulation';
import { formatSimTime } from '../utils/geo';
import { SeerOrbIcon } from './SeerOrbIcon';

interface FloatingDockProps {
  mode: SimulationMode;
  isPlaying: boolean;
  hasIgnition: boolean;
  simMinutes: number;
  replayMaxMinutes: number;
  simSpeed: number;
  activeTool: TacticalTool;
  canUndo: boolean;
  layersOpen: boolean;
  forecastActive: boolean;
  planCount: number;
  onIgniteOrigin: () => void;
  onTogglePlay: () => void;
  onScrubReplay: (minutes: number) => void;
  onSwitchToTestFire: () => void;
  onStepForward: () => void;
  onReset: () => void;
  onCycleSpeed: () => void;
  onSelectTool: (tool: TacticalTool) => void;
  onUndo: () => void;
  onToggleForecast: () => void;
  onToggleLayers: () => void;
  onMenuOpenChange?: (open: boolean) => void;
}

type GroupKey = 'contain' | 'aerial' | 'command';

interface SubToolItem {
  id: TacticalTool;
  label: string;
  shortLabel: string;
  desc: string;
  icon: React.ReactNode;
  color: string;
}

const TOOL_GROUPS: Record<GroupKey, { label: string; items: SubToolItem[] }> = {
  contain: {
    label: 'Contain',
    items: [
      {
        id: 'dozer',
        label: 'Dozer Line',
        shortLabel: 'Dozer',
        desc: 'Wide mineral-soil break',
        icon: <Tractor className="w-4 h-4" />,
        color: 'text-[#ffd60a]',
      },
      {
        id: 'handline',
        label: 'Handline',
        shortLabel: 'Handline',
        desc: 'Crew line for flanks & grass',
        icon: <Pickaxe className="w-4 h-4" />,
        color: 'text-[#ff9f0a]',
      },
      {
        id: 'backburn',
        label: 'Backburn',
        shortLabel: 'Backburn',
        desc: 'Burn out fuel ahead of front',
        icon: <Sparkles className="w-4 h-4" />,
        color: 'text-[#ff6b2b]',
      },
    ],
  },
  aerial: {
    label: 'Aerial',
    items: [
      {
        id: 'retardant',
        label: 'Air Retardant',
        shortLabel: 'Retardant',
        desc: 'Phos-Chek tanker drop line',
        icon: <Plane className="w-4 h-4" />,
        color: 'text-[#ff453a]',
      },
      {
        id: 'water',
        label: 'Water Drop',
        shortLabel: 'Water',
        desc: 'Helicopter bucket cooling',
        icon: <Droplets className="w-4 h-4" />,
        color: 'text-[#64d2ff]',
      },
    ],
  },
  command: {
    label: 'Command',
    items: [
      {
        id: 'engine',
        label: 'Engine Crew',
        shortLabel: 'Engine',
        desc: 'Active perimeter & WUI defense',
        icon: <Truck className="w-4 h-4" />,
        color: 'text-[#ff453a]',
      },
      {
        id: 'evac',
        label: 'Evac Zone',
        shortLabel: 'Evac',
        desc: 'Draw evacuation order area',
        icon: <OctagonAlert className="w-4 h-4" />,
        color: 'text-[#ff9f0a]',
      },
      {
        id: 'safety',
        label: 'Safety Zone',
        shortLabel: 'Safety',
        desc: 'Mark L.C.E.S. safe refuge',
        icon: <ShieldCheck className="w-4 h-4" />,
        color: 'text-[#30d158]',
      },
      {
        id: 'icp',
        label: 'Command Post',
        shortLabel: 'ICP',
        desc: 'Establish ICP headquarters',
        icon: <Flag className="w-4 h-4" />,
        color: 'text-[#0a84ff]',
      },
    ],
  },
};

export const FloatingDock: React.FC<FloatingDockProps> = ({
  mode,
  isPlaying,
  hasIgnition,
  simMinutes,
  replayMaxMinutes,
  simSpeed,
  activeTool,
  canUndo,
  layersOpen,
  forecastActive,
  planCount,
  onIgniteOrigin,
  onTogglePlay,
  onScrubReplay,
  onSwitchToTestFire,
  onStepForward,
  onReset,
  onCycleSpeed,
  onSelectTool,
  onUndo,
  onToggleForecast,
  onToggleLayers,
  onMenuOpenChange,
}) => {
  const [openMenu, setOpenMenu] = useState<GroupKey | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onMenuOpenChange?.(openMenu !== null);
  }, [openMenu, onMenuOpenChange]);

  // Close tool popover on outside click
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openMenu]);

  const activeGroupForTool = (tool: TacticalTool): GroupKey | null => {
    for (const key of Object.keys(TOOL_GROUPS) as GroupKey[]) {
      if (TOOL_GROUPS[key].items.some((item) => item.id === tool)) return key;
    }
    return null;
  };

  const currentGroup = activeGroupForTool(activeTool);

  const renderGroupButton = (groupKey: GroupKey) => {
    const group = TOOL_GROUPS[groupKey];
    const isGroupActive = currentGroup === groupKey;
    const isOpen = openMenu === groupKey;
    const activeItem =
      group.items.find((i) => i.id === activeTool) ?? group.items[0];

    return (
      <div key={groupKey} className="relative">
        {isOpen && (
          <div className="absolute bottom-13 left-1/2 -translate-x-1/2 w-56 p-1.5 rounded-2xl glass-surface animate-glass-in z-40">
            <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/40">
              {group.label} Tools
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const selected = activeTool === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectTool(item.id);
                      setOpenMenu(null);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-white/14 text-white'
                        : 'text-white/80 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className={`shrink-0 ${item.color}`}>{item.icon}</span>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium leading-tight">
                        {item.label}
                      </div>
                      <div className="text-[10.5px] text-white/45 truncate">
                        {item.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <button
          onClick={() => setOpenMenu((prev) => (prev === groupKey ? null : groupKey))}
          title={`${group.label} tools`}
          className={`h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
            isGroupActive
              ? 'bg-white/16 text-white shadow-inner'
              : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <span className={isGroupActive ? activeItem.color : ''}>
            {activeItem.icon}
          </span>
          <span className="hidden sm:inline">
            {isGroupActive ? activeItem.shortLabel : group.label}
          </span>
          <ChevronUp
            className={`w-3 h-3 text-white/40 transition-transform ${
              isOpen ? 'rotate-180 text-white/80' : ''
            }`}
          />
        </button>
      </div>
    );
  };

  // Historical Replay Mode: calm Apple timeline scrubber + "Test Tactics" launch button
  if (mode === 'historical-replay') {
    return (
      <div
        ref={dockRef}
        className="pointer-events-auto fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[94vw]"
      >
        <div className="glass-pill px-2.5 py-1.5 rounded-2xl flex items-center gap-2.5">
          <button
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause historical replay' : 'Play historical replay'}
            className="w-9 h-9 rounded-xl bg-white hover:bg-white/90 text-[#0a0d12] flex items-center justify-center shadow-sm transition-all cursor-pointer shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
            )}
          </button>

          <div className="text-[12px] font-semibold text-white/90 tabular-nums shrink-0 w-14 text-center">
            {formatSimTime(simMinutes)}
          </div>

          <input
            type="range"
            min={0}
            max={replayMaxMinutes}
            step={5}
            value={Math.min(replayMaxMinutes, Math.round(simMinutes))}
            onChange={(e) => onScrubReplay(Number(e.target.value))}
            aria-label="Historical replay timeline"
            className="w-36 sm:w-56"
          />

          <div className="text-[11px] text-white/45 tabular-nums shrink-0 hidden sm:block">
            {formatSimTime(replayMaxMinutes)}
          </div>

          <button
            onClick={onReset}
            title="Restart historical replay"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-white/60 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-white/12 shrink-0" />

          <button
            onClick={onSwitchToTestFire}
            className="h-9 px-3.5 rounded-xl seer-brand-btn text-white text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shrink-0"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Test Tactics</span>
          </button>

          <button
            onClick={() => {
              setOpenMenu(null);
              onToggleLayers();
            }}
            title="Map Layers & Settings"
            className={`h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12px] font-medium transition-all cursor-pointer shrink-0 ${
              layersOpen
                ? 'bg-white/16 text-white'
                : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={dockRef}
      className="pointer-events-auto fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[96vw]"
    >
      <div className="glass-pill px-2 py-1.5 rounded-2xl flex items-center gap-1">
        {/* Playback Cluster */}
        {!hasIgnition ? (
          <button
            onClick={onIgniteOrigin}
            className="h-9 px-3.5 rounded-xl seer-brand-btn text-white text-[12.5px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <Flame className="w-3.5 h-3.5 fill-white/25" />
            <span>Ignite</span>
          </button>
        ) : (
          <button
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
            className="w-9 h-9 rounded-xl bg-white hover:bg-white/90 text-[#0a0d12] flex items-center justify-center shadow-sm transition-all cursor-pointer shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
            )}
          </button>
        )}

        <div className="px-2 text-[12px] font-medium text-white/85 tabular-nums shrink-0">
          {formatSimTime(simMinutes)}
        </div>

        <button
          onClick={onCycleSpeed}
          title="Click to cycle simulation speed (1x / 2x / 5x / 10x)"
          className="h-8 px-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-semibold text-white/85 tabular-nums transition-colors cursor-pointer shrink-0"
        >
          {simSpeed}x
        </button>

        <button
          onClick={onStepForward}
          title="Step forward +5 min"
          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-white/60 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <StepForward className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onReset}
          title="Reset fire simulation"
          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-white/60 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-white/12 mx-1 shrink-0" />

        {/* 5 Calm Primary Tool Controls */}
        <button
          onClick={() => {
            onSelectTool('pan');
            setOpenMenu(null);
          }}
          title="Pan & Inspect Map"
          aria-label="Inspect"
          className={`h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12px] font-medium transition-all cursor-pointer ${
            activeTool === 'pan'
              ? 'bg-white/16 text-white'
              : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <MousePointer2 className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => {
            onSelectTool('ignite');
            setOpenMenu(null);
          }}
          title="Drop Custom Incendiary Point"
          aria-label="Drop Ignition Point"
          className={`h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12px] font-medium transition-all cursor-pointer ${
            activeTool === 'ignite'
              ? 'bg-[#ff6b2b]/25 text-[#ff8a50] ring-1 ring-[#ff6b2b]/45'
              : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <Flame className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Spark</span>
        </button>

        {renderGroupButton('contain')}
        {renderGroupButton('aerial')}
        {renderGroupButton('command')}

        <div className="w-px h-5 bg-white/12 mx-1 shrink-0" />

        {/* Seer Forecast (+1h / +3h) Toggle, Undo & Layers */}
        <button
          onClick={() => {
            setOpenMenu(null);
            onToggleForecast();
          }}
          title="Toggle Seer +1h / +3h Predictive Spread Forecast"
          className={`h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
            forecastActive
              ? 'bg-gradient-to-r from-[#38bdf8]/24 to-[#a855f7]/28 text-[#bae6fd] ring-1 ring-[#a5b4fc]/50'
              : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <SeerOrbIcon className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Forecast</span>
        </button>

        <button
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo last tactical drawing"
          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-white/65 hover:text-white disabled:opacity-25 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => {
            setOpenMenu(null);
            onToggleLayers();
          }}
          title="Map Layers, Plan & Settings"
          className={`relative h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[12px] font-medium transition-all cursor-pointer shrink-0 ${
            layersOpen
              ? 'bg-white/16 text-white'
              : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          {planCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-gradient-to-r from-[#38bdf8] to-[#a855f7] text-white text-[10px] font-semibold tabular-nums">
              {planCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
