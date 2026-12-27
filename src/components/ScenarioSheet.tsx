import React, { useState } from 'react';
import {
  Wind,
  Flame,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
  Award,
  History,
  FlaskConical,
  Play,
  Search,
} from 'lucide-react';
import { SimulationMode, WildfireScenario } from '../types/simulation';
import { formatSimTime } from '../utils/geo';

interface ScenarioSheetProps {
  isOpen: boolean;
  scenarios: WildfireScenario[];
  activeScenario: WildfireScenario;
  mode: SimulationMode;
  simMinutes: number;
  triggeredEventIndices: Set<number>;
  onSelectScenario: (sc: WildfireScenario, targetMode: SimulationMode) => void;
  onOpenSearch: () => void;
  onOpenDebrief: () => void;
  onClose: () => void;
}

export const ScenarioSheet: React.FC<ScenarioSheetProps> = ({
  isOpen,
  scenarios,
  activeScenario,
  mode,
  simMinutes,
  triggeredEventIndices,
  onSelectScenario,
  onOpenSearch,
  onOpenDebrief,
  onClose,
}) => {
  const [tab, setTab] = useState<'test' | 'historical' | 'brief'>(
    mode === 'historical-replay' ? 'historical' : 'test'
  );

  if (!isOpen) return null;

  const historicalScenarios = scenarios.filter((s) => s.isHistorical);
  const testScenarios = scenarios.filter((s) => !s.isHistorical);

  return (
    <div className="pointer-events-auto fixed top-18 left-4 bottom-22 w-[340px] max-w-[calc(100vw-32px)] z-30 flex flex-col rounded-2xl glass-surface animate-glass-in overflow-hidden">
      {/* 3-Way Apple Segmented Control: Test Fires | Historical | Brief */}
      <div className="p-3 pb-2.5 flex items-center gap-2 border-b border-white/[0.07] shrink-0">
        <div className="flex-1 p-0.5 rounded-xl bg-white/[0.06] grid grid-cols-3">
          <button
            onClick={() => setTab('test')}
            className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all cursor-pointer ${
              tab === 'test'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Test Fires
          </button>
          <button
            onClick={() => setTab('historical')}
            className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all cursor-pointer ${
              tab === 'historical'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Historical
          </button>
          <button
            onClick={() => setTab('brief')}
            className={`py-1.5 rounded-lg text-[11.5px] font-medium transition-all cursor-pointer ${
              tab === 'brief'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Brief
          </button>
        </div>

        <button
          onClick={onClose}
          aria-label="Close Scenarios"
          className="w-7 h-7 rounded-full hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {tab === 'test' && (
          <>
            <div className="px-1 pb-0.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#7dd3fc]">
                <FlaskConical className="w-3.5 h-3.5" />
                Interactive Test Fires
              </div>
              <p className="text-[11.5px] text-white/55 leading-relaxed">
                Search any location on Earth for live weather &amp; real terrain, or pick a pre-built basin below.
              </p>
            </div>

            {/* Train Anywhere on Earth Quick Trigger */}
            <button
              onClick={() => {
                onClose();
                onOpenSearch();
              }}
              className="w-full p-3 rounded-2xl bg-gradient-to-r from-[#38bdf8]/14 to-[#a855f7]/16 border border-[#a5b4fc]/30 hover:border-[#a5b4fc]/55 flex items-center gap-2.5 text-left transition-all cursor-pointer"
            >
              <div className="w-8 h-8 rounded-xl bg-white/10 text-[#bae6fd] flex items-center justify-center shrink-0">
                <Search className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-white">
                  Search Any Location on Earth
                </div>
                <div className="text-[11px] text-white/55 truncate">
                  Live Open-Meteo weather + real elevation &amp; roads
                </div>
              </div>
            </button>

            {testScenarios.map((sc) => {
              const selected = sc.id === activeScenario.id && mode === 'test-fire';
              return (
                <button
                  key={sc.id}
                  onClick={() => {
                    onSelectScenario(sc, 'test-fire');
                    onClose();
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#38bdf8]/12 border-[#7dd3fc]/45 shadow-sm'
                      : 'bg-white/[0.035] border-white/[0.06] hover:bg-white/[0.075] hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[13.5px] font-semibold text-white tracking-tight">
                      {sc.name}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#38bdf8]/18 text-[#7dd3fc]">
                      Interactive
                    </span>
                  </div>
                  <p className="text-[11.5px] text-white/55 mb-2.5">{sc.subtitle}</p>
                  <div className="flex items-center gap-3 text-[11px] text-white/70 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Wind className="w-3 h-3 text-[#64d2ff]" />
                      {sc.initialWeather.windSpeedMph} mph
                    </span>
                    <span className="text-white/45">
                      RH {sc.initialWeather.humidityPct}% · Live Tools Active
                    </span>
                  </div>
                </button>
              );
            })}

            {/* What-If Historical Terrains Quick Launch */}
            <div className="pt-2 space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40 px-1">
                Or Run a What-If Test on Historical Terrain
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {historicalScenarios.map((sc) => {
                  const selected = sc.id === activeScenario.id && mode === 'test-fire';
                  return (
                    <button
                      key={sc.id}
                      onClick={() => {
                        onSelectScenario(sc, 'test-fire');
                        onClose();
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#38bdf8]/12 border-[#7dd3fc]/45'
                          : 'bg-white/[0.035] border-white/[0.06] hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="text-[11.5px] font-semibold text-white truncate">
                        {sc.name.replace(/\s*\(\d{4}\)/, '')}
                      </div>
                      <div className="text-[10px] text-white/45 mt-0.5">
                        Test Tactics · {sc.initialWeather.windSpeedMph} mph
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {tab === 'historical' && (
          <>
            <div className="px-1 pb-0.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#d896ff]">
                <History className="w-3.5 h-3.5" />
                Historical Wildfires (What Happened)
              </div>
              <p className="text-[11.5px] text-white/55 leading-relaxed">
                Replay actual historical progression perimeters and weather shifts, or launch a live What-If Test Fire to try stopping it yourself.
              </p>
            </div>

            {historicalScenarios.map((sc) => {
              const isReplayActive = sc.id === activeScenario.id && mode === 'historical-replay';
              const isTestActive = sc.id === activeScenario.id && mode === 'test-fire';
              return (
                <div
                  key={sc.id}
                  className={`p-3.5 rounded-2xl border transition-all ${
                    isReplayActive
                      ? 'bg-[#a855f7]/14 border-[#c084fc]/45'
                      : isTestActive
                        ? 'bg-[#38bdf8]/12 border-[#7dd3fc]/40'
                        : 'bg-white/[0.035] border-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[13.5px] font-semibold text-white tracking-tight">
                      {sc.name}
                    </span>
                    <span className="text-[10px] font-medium text-white/45 tabular-nums">
                      {sc.date.split(',')[1]?.trim() || sc.date}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-white/55 mb-2">{sc.subtitle}</p>
                  <div className="flex items-center gap-3 text-[11px] text-white/70 tabular-nums mb-3">
                    <span className="inline-flex items-center gap-1">
                      <Wind className="w-3 h-3 text-[#64d2ff]" />
                      {sc.historicalSummary.peakWindMph} mph
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Flame className="w-3 h-3 text-[#ff7a2f]" />
                      {sc.historicalSummary.finalAcres.toLocaleString()} ac
                    </span>
                    <span className="text-white/45">
                      {sc.historicalSummary.structuresDestroyed.toLocaleString()} lost
                    </span>
                  </div>

                  {/* Two crystal-clear actions: Replay History vs Test Tactics */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => {
                        onSelectScenario(sc, 'historical-replay');
                        onClose();
                      }}
                      className={`py-1.5 px-2.5 rounded-xl text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isReplayActive
                          ? 'bg-[#a855f7] text-white'
                          : 'bg-white/[0.08] hover:bg-white/[0.14] text-white/90'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Replay History
                    </button>
                    <button
                      onClick={() => {
                        onSelectScenario(sc, 'test-fire');
                        onClose();
                      }}
                      className={`py-1.5 px-2.5 rounded-xl text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isTestActive
                          ? 'seer-brand-btn text-white'
                          : 'bg-[#38bdf8]/16 hover:bg-[#38bdf8]/28 text-[#bae6fd]'
                      }`}
                    >
                      <FlaskConical className="w-3 h-3" />
                      Test Tactics
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        )}

        {tab === 'brief' && (
          <div className="space-y-3.5 px-0.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold text-white tracking-tight">
                  {activeScenario.name}
                </span>
              </div>
              <div className="text-[11.5px] text-white/50 mt-0.5">
                {activeScenario.date} · {activeScenario.location}
              </div>
              <p className="text-[12px] text-white/75 mt-2.5 leading-relaxed">
                {activeScenario.historicalSummary.cause}
              </p>
            </div>

            <div className="p-3 rounded-xl glass-subtle space-y-1">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#ff9f0a]">
                Tactical Approach
              </div>
              <p className="text-[12px] text-white/80 leading-relaxed">
                {activeScenario.tacticalNotes}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                Objectives
              </div>
              {activeScenario.learningObjectives.map((obj, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2.5 text-[12px] text-white/80 leading-snug"
                >
                  <span className="w-4 h-4 rounded-full bg-white/10 text-white/75 text-[10px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span>{obj}</span>
                </div>
              ))}
            </div>

            {activeScenario.weatherTimeline.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                  <Clock className="w-3 h-3 text-[#64d2ff]" />
                  Weather Timeline
                </div>
                {activeScenario.weatherTimeline.map((ev, idx) => {
                  const active = triggeredEventIndices.has(idx) || simMinutes >= ev.atMinutes;
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border text-[11.5px] transition-colors ${
                        active
                          ? 'bg-white/[0.08] border-white/20'
                          : 'bg-white/[0.03] border-white/[0.06] opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-semibold text-[#64d2ff] tabular-nums">
                          {formatSimTime(ev.atMinutes)}
                        </span>
                        {active && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#30d158]">
                            <CheckCircle2 className="w-3 h-3" /> Active
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-white text-[12px] mb-0.5">
                        {ev.title}
                      </div>
                      <p className="text-white/65 leading-snug">{ev.description}</p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#ff6961] flex items-center gap-1.5">
                <AlertTriangle className="w-3 h-3" />
                Watch Out Situations
              </div>
              {activeScenario.watchOutSituations.map((w, i) => (
                <div
                  key={i}
                  className="px-3 py-2 rounded-xl bg-[#ff453a]/10 border border-[#ff453a]/20 text-[11.5px] text-white/85"
                >
                  {w}
                </div>
              ))}
            </div>

            {activeScenario.historicalPerimeters.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                  Historical Perimeters
                </div>
                {activeScenario.historicalPerimeters.map((hp) => (
                  <div
                    key={hp.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl glass-subtle text-[11.5px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: hp.color }}
                      />
                      <span className="text-white/85 truncate">{hp.label}</span>
                    </div>
                    <span className="text-white/50 tabular-nums shrink-0 ml-2">
                      {hp.acres.toLocaleString()} ac
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Action */}
      <div className="p-2.5 border-t border-white/[0.07] shrink-0">
        {mode === 'historical-replay' ? (
          <button
            onClick={() => {
              onSelectScenario(activeScenario, 'test-fire');
              onClose();
            }}
            className="w-full py-2 rounded-xl seer-brand-btn text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Launch Live Test Fire on This Terrain
          </button>
        ) : (
          <button
            onClick={() => {
              onClose();
              onOpenDebrief();
            }}
            className="w-full py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Award className="w-3.5 h-3.5 text-[#a78bfa]" />
            Open After-Action Debrief
          </button>
        )}
      </div>
    </div>
  );
};
