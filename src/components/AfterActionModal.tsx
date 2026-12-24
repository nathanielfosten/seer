import React from 'react';
import { X, Award, ShieldCheck, AlertTriangle, Flame, Home, Tractor } from 'lucide-react';
import {
  EvacuationZone,
  SimulationMetrics,
  TacticalMarker,
  WildfireScenario,
} from '../types/simulation';
import { formatFeetOrMiles, formatSimTime } from '../utils/geo';

interface AfterActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  scenario: WildfireScenario;
  metrics: SimulationMetrics;
  markers: TacticalMarker[];
  evacZones: EvacuationZone[];
}

export const AfterActionModal: React.FC<AfterActionModalProps> = ({
  isOpen,
  onClose,
  scenario,
  metrics,
  markers,
  evacZones,
}) => {
  if (!isOpen) return null;

  const hasSafetyZone = markers.some((m) => m.type === 'safety');
  const hasIcp = markers.some((m) => m.type === 'icp');
  const hasEvac = evacZones.length > 0;

  const wuiSavedPct =
    metrics.wuiStructuresAtRisk > 0
      ? Math.round((metrics.wuiStructuresSaved / metrics.wuiStructuresAtRisk) * 100)
      : 100;

  let score = 50;
  score += Math.round(metrics.containmentPct * 0.25);
  score += Math.round((wuiSavedPct / 100) * 20);
  if (hasSafetyZone && !metrics.safetyZoneThreatened) score += 10;
  if (hasIcp) score += 5;
  if (hasEvac) score += 5;
  if (metrics.safetyZoneThreatened) score -= 25;
  score = Math.max(0, Math.min(100, score));

  const grade =
    score >= 90
      ? 'Command Ready'
      : score >= 75
        ? 'Effective Tactics'
        : score >= 60
          ? 'Needs Reinforcement'
          : 'High Risk Exposure';

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl glass-surface animate-glass-in overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-[#818cf8]/20 text-[#a78bfa] flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-semibold text-white tracking-tight">
                After-Action Debrief
              </h3>
              <p className="text-[12px] text-white/50 tabular-nums">
                {scenario.name} · {formatSimTime(metrics.simMinutes)}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Debrief"
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[72vh] overflow-y-auto">
          {/* Score Banner */}
          <div className="p-5 rounded-2xl glass-subtle flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium text-white/45 uppercase tracking-wider">
                Tactical Assessment
              </div>
              <div className="text-[20px] font-semibold text-white tracking-tight mt-0.5">
                {grade}
              </div>
            </div>
            <div className="text-[34px] font-semibold bg-gradient-to-r from-[#7dd3fc] to-[#c084fc] bg-clip-text text-transparent tabular-nums tracking-tight">
              {score}
              <span className="text-[15px] text-white/35 font-normal">/100</span>
            </div>
          </div>

          {/* 3 Key Outcomes */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-3.5 rounded-2xl glass-subtle">
              <Flame className="w-4 h-4 text-[#ff7a2f] mx-auto mb-1.5" />
              <div className="text-[15px] font-semibold text-white tabular-nums">
                {metrics.acresBurned.toLocaleString()} ac
              </div>
              <div className="text-[11px] text-white/45 mt-0.5 tabular-nums">
                {scenario.isHistorical
                  ? `Hist: ${scenario.historicalSummary.finalAcres.toLocaleString()} ac`
                  : 'Burned'}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl glass-subtle">
              <Home className="w-4 h-4 text-[#30d158] mx-auto mb-1.5" />
              <div className="text-[15px] font-semibold text-[#30d158] tabular-nums">
                {wuiSavedPct}%
              </div>
              <div className="text-[11px] text-white/45 mt-0.5 tabular-nums">
                WUI Protected
              </div>
            </div>

            <div className="p-3.5 rounded-2xl glass-subtle">
              <Tractor className="w-4 h-4 text-[#ffd60a] mx-auto mb-1.5" />
              <div className="text-[15px] font-semibold text-white tabular-nums">
                {formatFeetOrMiles(metrics.dozerFeetBuilt + metrics.handlineFeetBuilt)}
              </div>
              <div className="text-[11px] text-white/45 mt-0.5 tabular-nums">
                {metrics.retardantDrops} Air Drops
              </div>
            </div>
          </div>

          {/* L.C.E.S. Checklist */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-white/45 px-0.5">
              L.C.E.S. &amp; ICS Review
            </div>
            {[
              {
                ok: hasSafetyZone && !metrics.safetyZoneThreatened,
                label: 'Safety Zone Established & Clear',
                hint: metrics.safetyZoneThreatened
                  ? 'Flames approached your Safety Zone. Relocate to pre-burned black or open clearings.'
                  : hasSafetyZone
                    ? 'Safety Zone established cleanly clear of active fire.'
                    : 'Place a Safety Zone under Command tools before committing crews.',
              },
              {
                ok: hasIcp,
                label: 'Incident Command Post (ICP)',
                hint: hasIcp
                  ? 'Command post active.'
                  : 'Place an ICP upwind and outside projected spread.',
              },
              {
                ok: hasEvac,
                label: 'Evacuation Zones Designated',
                hint: hasEvac
                  ? `${evacZones.length} evacuation area(s) mapped.`
                  : 'Draw Evacuation Zones over WUI neighborhoods early.',
              },
              {
                ok: metrics.acresBurned > 0 && metrics.containmentPct >= 50,
                label: 'Containment Line Progress',
                hint:
                  metrics.acresBurned === 0
                    ? 'Ignite and run the scenario to evaluate containment.'
                    : `Current containment: ${metrics.containmentPct}%. Combine dozer lines, retardant, and backburns on high-intensity runs.`,
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-2xl glass-subtle flex items-start gap-3 text-[12.5px]"
              >
                {item.ok ? (
                  <ShieldCheck className="w-4 h-4 text-[#30d158] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#ff9f0a] shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-medium text-white">{item.label}</div>
                  <div className="text-[11.5px] text-white/55 mt-0.5 leading-snug">
                    {item.hint}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-white/[0.08] flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-white text-[#0a0d12] hover:bg-white/90 text-[12.5px] font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
