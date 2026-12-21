import React, { useState } from 'react';
import { AlertCircle, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';

export type AiImageStyle =
  | 'Icona minimal'
  | 'Illustrazione didattica pulita'
  | 'Schizzo su sfondo bianco'
  | 'Vettoriale piatto';

const STYLES: AiImageStyle[] = [
  'Icona minimal',
  'Illustrazione didattica pulita',
  'Schizzo su sfondo bianco',
  'Vettoriale piatto',
];

interface AiImagePanelProps {
  open: boolean;
  onClose: () => void;
  onInsertImage: (payload: {
    imageDataUrl: string;
    prompt: string;
    style: AiImageStyle;
  }) => void;
}

export const AiImagePanel: React.FC<AiImagePanelProps> = ({
  open,
  onClose,
  onInsertImage,
}) => {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<AiImageStyle>('Illustrazione didattica pulita');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState('');

  if (!open) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: clean, style }),
      });
      const data = (await res.json()) as {
        imageDataUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.imageDataUrl) {
        throw new Error(data.error || 'Impossibile generare l’immagine.');
      }
      setPreviewUrl(data.imageDataUrl);
      setLastPrompt(clean);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Errore di rete durante la generazione.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleInsert = () => {
    if (!previewUrl) return;
    onInsertImage({
      imageDataUrl: previewUrl,
      prompt: lastPrompt || prompt.trim(),
      style,
    });
    onClose();
  };

  return (
    <div className="absolute top-16 right-4 z-30 w-[348px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white/98 dark:bg-slate-900/98 shadow-xl backdrop-blur-xs overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <span
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Genera Immagine AI
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          title="Chiudi pannello"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <form onSubmit={handleGenerate} className="p-4 space-y-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Descrivi cosa vuoi visualizzare
          </label>
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Es. Lampadina con ingranaggi creativi, ciclo dell'acqua, razzo..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Stile grafico per mappe
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {STYLES.map((s) => {
              const active = style === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStyle(s)}
                  className={`px-2.5 py-2 text-[11px] font-medium rounded-lg border text-left leading-tight transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:pointer-events-none transition-colors flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Generazione immagine AI...
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              Genera
            </>
          )}
        </button>

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {previewUrl && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2 flex items-center justify-center h-48 overflow-hidden">
              <img
                src={previewUrl}
                alt={lastPrompt || 'Immagine generata AI'}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <button
              type="button"
              onClick={handleInsert}
              className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-4 h-4" />
              Inserisci nella lavagna
            </button>
          </div>
        )}
      </form>
    </div>
  );
};
