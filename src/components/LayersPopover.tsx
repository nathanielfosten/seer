import React from 'react';
import { Trash2, Download, KeyRound, X } from 'lucide-react';
import {
  EvacuationZone,
  FUEL_TYPE,
  LayerVisibility,
  MapStyleKey,
  TacticalLine,
  TacticalMarker,
} from '../types/simulation';
import { FUEL_PROPS } from '../engine/fireEngine';
import { formatFeetOrMiles } from '../utils/geo';

interface LayersPopoverProps {
  isOpen: boolean;
  mapStyle: MapStyleKey;
  onChangeMapStyle: (style: MapStyleKey) => void;
  layers: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  hasMapboxToken: boolean;
  tacticalLines: TacticalLine[];
  markers: TacticalMarker[];
  evacZones: EvacuationZone[];
  onRemoveLine: (id: string) => void;
  onRemoveMarker: (id: string) => void;
  onRemoveEvacZone: (id: string) => void;
  onClearTactics: () => void;
  onExportPlan: () => void;
  onOpenTokenModal: () => void;
  onClose: () => void;
}

export const LayersPopover: React.FC<LayersPopoverProps> = ({
  isOpen,
  mapStyle,
  onChangeMapStyle,
  layers,
  onToggleLayer,
  hasMapboxToken,
  tacticalLines,
  markers,
  evacZones,
  onRemoveLine,
  onRemoveMarker,
  onRemoveEvacZone,
  onClearTactics,
  onExportPlan,
  onOpenTokenModal,
  onClose,
}) => {
  if (!isOpen) return null;

  const totalItems = tacticalLines.length + markers.length + evacZones.length;

  return (
    <div className="pointer-events-auto fixed bottom-20 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-4 w-[310px] max-w-[calc(100vw-32px)] max-h-[calc(100vh-150px)] z-40 flex flex-col rounded-2xl glass-surface animate-glass-in overflow-hidden">
      <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between shrink-0">
        <span className="text-[13px] font-semibold text-white">Layers &amp; Plan</span>
        <button
          onClick={onClose}
          aria-label="Close Layers"
          className="w-6 h-6 rounded-full hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Map Imagery Style */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40 px-0.5">
            Map Style
          </div>
          <div className="p-0.5 rounded-xl bg-white/[0.06] grid grid-cols-3">
            {(
              [
                { id: 'satellite', label: 'Satellite' },
                { id: 'outdoors', label: 'Topo' },
                { id: 'dark', label: 'Dark' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                onClick={() => onChangeMapStyle(st.id)}
                className={`py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
                  mapStyle === st.id
                    ? 'bg-white/16 text-white shadow-sm'
                    : 'text-white/55 hover:text-white/85'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Clean iOS Switches */}
        <div className="space-y-1">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40 px-0.5 mb-1.5">
            Overlays
          </div>
          {(
            [
              { key: 'fireOverlay', label: 'Fire & Embers' },
              { key: 'smokePlume', label: 'Smoke Plume' },
              { key: 'forecastContours', label: 'Seer Forecast (+1h / +3h)' },
              { key: 'windParticles', label: 'Wind Streamlines' },
              { key: 'historicalPerimeters', label: 'Historical Perimeters' },
              { key: 'fuelMap', label: 'Fuel Model Map' },
              { key: 'tacticalPlan', label: 'Tactical Plan' },
              { key: 'landmarks', label: 'Place Labels' },
              { key: 'terrain3D', label: '3D Terrain', disabled: !hasMapboxToken },
            ] as Array<{ key: keyof LayerVisibility; label: string; disabled?: boolean }>
          ).map((item) => (
            <div
              key={item.key}
              className={`flex items-center justify-between py-1.5 px-1 ${
                item.disabled ? 'opacity-40' : ''
              }`}
            >
              <span className="text-[12.5px] text-white/85">{item.label}</span>
              <button
                type="button"
                role="switch"
                disabled={item.disabled}
                aria-checked={layers[item.key]}
                onClick={() => onToggleLayer(item.key)}
                className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                  item.disabled ? 'cursor-not-allowed' : 'cursor-pointer'
                } ${layers[item.key] && !item.disabled ? 'bg-[#30d158]' : 'bg-white/15'}`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                    layers[item.key] && !item.disabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          ))}
        </div>

        {/* Fuel Legend if enabled */}
        {layers.fuelMap && (
          <div className="p-2.5 rounded-xl glass-subtle grid grid-cols-2 gap-1.5 text-[11px] text-white/75">
            {[
              FUEL_TYPE.GRASS,
              FUEL_TYPE.CHAPARRAL,
              FUEL_TYPE.TIMBER,
              FUEL_TYPE.WUI,
              FUEL_TYPE.WATER,
              FUEL_TYPE.ROCK,
            ].map((fid) => {
              const fp = FUEL_PROPS[fid];
              return (
                <div key={fid} className="flex items-center gap-1.5 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: `rgb(${fp.color.join(',')})` }}
                  />
                  <span className="truncate">{fp.name.split(' ')[0]}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Tactical Plan */}
        {totalItems > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40">
                Active Plan ({totalItems})
              </span>
              <button
                onClick={onClearTactics}
                className="text-[11px] text-[#ff6961] hover:text-[#ff453a] font-medium cursor-pointer"
              >
                Clear All
              </button>
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {tacticalLines.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-xl glass-subtle text-[12px]"
                >
                  <span className="capitalize text-white/85">
                    {l.type}{' '}
                    <span className="text-white/45 tabular-nums">
                      · {formatFeetOrMiles(l.lengthFeet)}
                    </span>
                  </span>
                  <button
                    onClick={() => onRemoveLine(l.id)}
                    className="text-white/35 hover:text-[#ff6961] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {markers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-xl glass-subtle text-[12px]"
                >
                  <span className="text-white/85">{m.label}</span>
                  <button
                    onClick={() => onRemoveMarker(m.id)}
                    className="text-white/35 hover:text-[#ff6961] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {evacZones.map((z) => (
                <div
                  key={z.id}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-xl glass-subtle text-[12px]"
                >
                  <span className="text-white/85">{z.label}</span>
                  <button
                    onClick={() => onRemoveEvacZone(z.id)}
                    className="text-white/35 hover:text-[#ff6961] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Clean Footer: Export Plan + Subtle Mapbox Key Settings */}
      <div className="p-2.5 border-t border-white/[0.07] flex items-center gap-1.5 shrink-0">
        <button
          onClick={onExportPlan}
          className="flex-1 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-white/85 text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export Plan
        </button>
        <button
          onClick={() => {
            onClose();
            onOpenTokenModal();
          }}
          title="Configure Mapbox Token (auto-loaded from VITE_MAPBOX_TOKEN on CloudCannon)"
          className="py-2 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-white/75 hover:text-white text-[11.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <KeyRound className={`w-3.5 h-3.5 ${hasMapboxToken ? 'text-[#30d158]' : 'text-white/50'}`} />
          <span>{hasMapboxToken ? '3D On' : 'Mapbox'}</span>
        </button>
      </div>
    </div>
  );
};
