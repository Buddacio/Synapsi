import React, { useEffect, useRef, useState } from 'react';
import {
  Accessibility,
  Check,
  Eye,
  Palette,
  RotateCcw,
  Type,
  X,
} from 'lucide-react';
import { AccessibilityFont, AppSettings, TintPreset } from '../types/mindmap';

interface NeuroSettingsPopoverProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

const FONT_OPTIONS: {
  id: AccessibilityFont;
  label: string;
  desc: string;
  previewFamily: string;
}[] = [
  {
    id: 'standard',
    label: 'Standard',
    desc: 'Plus Jakarta Sans',
    previewFamily: '"Plus Jakarta Sans", sans-serif',
  },
  {
    id: 'atkinson',
    label: 'Atkinson Hyperlegible',
    desc: 'Alta leggibilità (Braille Institute)',
    previewFamily: '"Atkinson Hyperlegible", sans-serif',
  },
  {
    id: 'opendyslexic',
    label: 'OpenDyslexic',
    desc: 'Base appesantita per dislessia',
    previewFamily: '"OpenDyslexic", "Atkinson Hyperlegible", sans-serif',
  },
];

const TINT_OPTIONS: {
  id: TintPreset;
  label: string;
  swatch: string;
  border: string;
}[] = [
  { id: 'default', label: 'Chiaro', swatch: '#F8FAFC', border: '#CBD5E1' },
  { id: 'pastel', label: 'Pastello', swatch: '#EDF4F2', border: '#99C2B5' },
  { id: 'cream', label: 'Crema', swatch: '#F9F5EA', border: '#DFC99B' },
  { id: 'sepia', label: 'Seppia', swatch: '#F1E6D2', border: '#C9AE80' },
  { id: 'dark', label: 'Scuro', swatch: '#0F172A', border: '#334155' },
];

export const NeuroSettingsPopover: React.FC<NeuroSettingsPopoverProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const activeFont: AccessibilityFont = settings.accessibilityFont ?? 'standard';
  const letterSpacing = settings.letterSpacing ?? 0;
  const lineHeight = settings.lineHeight ?? 1.5;
  const focusMode = Boolean(settings.focusMode);
  const activeTint: TintPreset =
    settings.theme === 'dark'
      ? 'dark'
      : settings.tintPreset && settings.tintPreset !== 'dark'
        ? settings.tintPreset
        : 'default';

  const hasCustomActive =
    activeFont !== 'standard' ||
    letterSpacing > 0 ||
    Math.abs(lineHeight - 1.5) > 0.01 ||
    focusMode ||
    (activeTint !== 'default' && activeTint !== 'dark');

  const handleSelectTint = (tint: TintPreset) => {
    if (tint === 'dark') {
      onUpdateSettings({ tintPreset: 'dark', theme: 'dark' });
    } else {
      onUpdateSettings({ tintPreset: tint, theme: 'light' });
    }
  };

  const handleReset = () => {
    onUpdateSettings({
      accessibilityFont: 'standard',
      letterSpacing: 0,
      lineHeight: 1.5,
      focusMode: false,
      tintPreset: settings.theme === 'dark' ? 'dark' : 'default',
    });
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
          open || hasCustomActive
            ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
        title="Accessibilità & Neuro-Settings"
      >
        <Accessibility className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden xl:inline">Accessibilità</span>
      </button>

      {open && (
        <div className="fixed md:absolute right-4 md:right-0 top-14 md:top-full mt-2 w-[340px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl z-50 overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Accessibility className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Neuro-Settings
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleReset}
                className="px-2 py-1 rounded text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                title="Ripristina valori predefiniti"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-4 max-h-[78vh] overflow-y-auto">
            {/* 1. Font ad alta leggibilità */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                <Type className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Font ad alta leggibilità
              </div>
              <div className="space-y-1.5">
                {FONT_OPTIONS.map((f) => {
                  const active = activeFont === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onUpdateSettings({ accessibilityFont: f.id })}
                      className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                          style={{ fontFamily: f.previewFamily }}
                        >
                          {f.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {f.desc}
                        </div>
                      </div>
                      {active && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Sliders: Spaziatura lettere & Interlinea */}
            <div className="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Spaziatura lettere
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {letterSpacing.toFixed(2)} em
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.12}
                  step={0.01}
                  value={letterSpacing}
                  onChange={(e) =>
                    onUpdateSettings({ letterSpacing: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Interlinea testo
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {lineHeight.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={1.3}
                  max={2.0}
                  step={0.05}
                  value={lineHeight}
                  onChange={(e) => onUpdateSettings({ lineHeight: Number(e.target.value) })}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            </div>

            {/* 3. Modalità Focus */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  Modalità Focus
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Attenua tutto tranne il ramo o l&apos;elemento selezionato.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={focusMode}
                onClick={() => onUpdateSettings({ focusMode: !focusMode })}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                  focusMode ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                    focusMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* 4. Tinte rilassanti */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                <Palette className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Tinte rilassanti dello sfondo
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {TINT_OPTIONS.map((t) => {
                  const active = activeTint === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTint(t.id)}
                      className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full border flex items-center justify-center"
                        style={{ backgroundColor: t.swatch, borderColor: t.border }}
                      >
                        {active && (
                          <Check
                            className={`w-3 h-3 ${
                              t.id === 'dark' ? 'text-white' : 'text-slate-900'
                            }`}
                            strokeWidth={3}
                          />
                        )}
                      </span>
                      <span className="text-[10px] font-medium text-slate-700 dark:text-slate-300">
                        {t.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
