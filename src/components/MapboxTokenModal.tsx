import React, { useState } from 'react';
import { KeyRound, X, AlertCircle, Mountain } from 'lucide-react';

interface MapboxTokenModalProps {
  isOpen: boolean;
  currentToken: string;
  errorMsg: string | null;
  onSaveToken: (token: string) => void;
  onClose: () => void;
}

export const MapboxTokenModal: React.FC<MapboxTokenModalProps> = ({
  isOpen,
  currentToken,
  errorMsg,
  onSaveToken,
  onClose,
}) => {
  const [draft, setDraft] = useState(currentToken);
  const [validationErr, setValidationErr] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed && !trimmed.startsWith('pk.')) {
      setValidationErr('Mapbox public tokens must start with "pk."');
      return;
    }
    setValidationErr(null);
    onSaveToken(trimmed);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl glass-surface animate-glass-in overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-[#818cf8]/20 text-[#c4b5fd] flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-semibold text-white tracking-tight">
                Mapbox 3D Terrain
              </h3>
              <p className="text-[12px] text-white/50">
                Optional local override · auto-reads CloudCannon env var
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Mapbox Settings"
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3.5 rounded-2xl glass-subtle text-[12px] text-white/75 flex items-start gap-2.5 leading-relaxed">
            <Mountain className="w-4 h-4 text-[#64d2ff] shrink-0 mt-0.5" />
            <div>
              When deployed on <strong className="text-white">CloudCannon</strong>, set{' '}
              <code className="font-mono text-[#64d2ff] text-[11px]">VITE_MAPBOX_TOKEN</code> in
              Site Settings → Environment Variables. For local testing, you can also paste a public{' '}
              <code className="font-mono text-white/90 text-[11px]">pk.*</code> token below.
            </div>
          </div>

          {(errorMsg || validationErr) && (
            <div className="p-3 rounded-2xl bg-[#ff453a]/15 border border-[#ff453a]/30 text-[12px] text-[#ff6961] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validationErr || errorMsg}</span>
            </div>
          )}

          <div>
            <label className="block text-[12px] font-medium text-white/70 mb-1.5">
              Public Access Token
            </label>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="pk.eyJ1Ijoi..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/12 focus:border-[#818cf8] focus:outline-none font-mono text-[12px] text-white placeholder:text-white/30"
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            {currentToken ? (
              <button
                type="button"
                onClick={() => {
                  setDraft('');
                  onSaveToken('');
                  onClose();
                }}
                className="text-[12px] text-[#ff6961] hover:text-[#ff453a] font-medium cursor-pointer"
              >
                Clear Local Key
              </button>
            ) : (
              <span className="text-[11.5px] text-white/40">Satellite preview active</span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-[12px] font-medium text-white/80 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-white text-[#0a0d12] hover:bg-white/90 text-[12px] font-semibold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
