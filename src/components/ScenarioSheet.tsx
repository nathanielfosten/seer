import React, { useState } from 'react';
import {
  Wind,
  Flame,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
  Award,
} from 'lucide-react';
import { WildfireScenario } from '../types/simulation';
import { formatSimTime } from '../utils/geo';

interface ScenarioSheetProps {
  isOpen: boolean;
  scenarios: WildfireScenario[];
  activeScenario: WildfireScenario;
  simMinutes: number;
  triggeredEventIndices: Set<number>;
  onSelectScenario: (sc: WildfireScenario) => void;
  onOpenDebrief: () => void;
  onClose: () => void;
}

export const ScenarioSheet: React.FC<ScenarioSheetProps> = ({
  isOpen,
  scenarios,
  activeScenario,
  simMinutes,
  triggeredEventIndices,
  onSelectScenario,
  onOpenDebrief,
  onClose,
}) => {
  const [tab, setTab] = useState<'scenarios' | 'brief'>('scenarios');

  if (!isOpen) return null;

  return (
    <div className="pointer-events-auto fixed top-18 left-4 bottom-22 w-[328px] max-w-[calc(100vw-32px)] z-30 flex flex-col rounded-2xl glass-surface animate-glass-in overflow-hidden">
      {/* Segmented Header */}
      <div className="p-3 pb-2.5 flex items-center gap-2 border-b border-white/[0.07] shrink-0">
        <div className="flex-1 p-0.5 rounded-xl bg-white/[0.06] flex items-center">
          <button
            onClick={() => setTab('scenarios')}
            className={`flex-1 py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              tab === 'scenarios'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Scenarios
          </button>
          <button
            onClick={() => setTab('brief')}
            className={`flex-1 py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              tab === 'brief'
                ? 'bg-white/14 text-white shadow-sm'
                : 'text-white/55 hover:text-white/85'
            }`}
          >
            Incident Brief
          </button>
        </div>

        <button
          onClick={onClose}
          aria-label="Close Scenarios"
          className="w-7 h-7 rounded-full hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {tab === 'scenarios' ? (
          <>
            <p className="text-[11.5px] text-white/50 px-1 pb-0.5 leading-relaxed">
              Choose a historical wildfire case study with real weather shifts and progression perimeters, or practice in the open sandbox.
            </p>
            {scenarios.map((sc) => {
              const selected = sc.id === activeScenario.id;
              return (
                <button
                  key={sc.id}
                  onClick={() => {
                    onSelectScenario(sc);
                    onClose();
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    selected
                      ? 'bg-white/[0.11] border-white/25 shadow-sm'
                      : 'bg-white/[0.035] border-white/[0.06] hover:bg-white/[0.075] hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[13.5px] font-semibold text-white tracking-tight">
                      {sc.name}
                    </span>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                        sc.difficulty === 'Catastrophic'
                          ? 'bg-[#ff453a]/20 text-[#ff6961]'
                          : sc.difficulty === 'Extreme'
                            ? 'bg-[#ff9f0a]/20 text-[#ffb340]'
                            : 'bg-[#64d2ff]/18 text-[#64d2ff]'
                      }`}
                    >
                      {sc.difficulty}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-white/55 mb-2.5">{sc.subtitle}</p>
                  <div className="flex items-center gap-3 text-[11px] text-white/70 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Wind className="w-3 h-3 text-[#64d2ff]" />
                      {sc.historicalSummary.peakWindMph} mph
                    </span>
                    {sc.isHistorical ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <Flame className="w-3 h-3 text-[#ff7a2f]" />
                          {sc.historicalSummary.finalAcres.toLocaleString()} ac
                        </span>
                        <span className="text-white/45">
                          {sc.historicalSummary.structuresDestroyed.toLocaleString()} structs
                        </span>
                      </>
                    ) : (
                      <span className="text-[#64d2ff]">Custom ignitions &amp; weather</span>
                    )}
                  </div>
                </button>
              );
            })}
          </>
        ) : (
          <div className="space-y-3.5 px-0.5">
            <div>
              <div className="text-[15px] font-semibold text-white tracking-tight">
                {activeScenario.name}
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

            {/* Learning Objectives */}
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

            {/* Historical Weather Timeline */}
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

            {/* Watch Out Situations */}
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

            {/* Historical Perimeters Legend */}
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

      {/* Footer Debrief Action */}
      <div className="p-2.5 border-t border-white/[0.07] shrink-0">
        <button
          onClick={() => {
            onClose();
            onOpenDebrief();
          }}
          className="w-full py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <Award className="w-3.5 h-3.5 text-[#64d2ff]" />
          Open After-Action Debrief
        </button>
      </div>
    </div>
  );
};
