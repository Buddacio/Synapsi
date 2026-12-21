import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { AppSettings, Project } from '../types/mindmap';
import {
  exportProjectAsMarkdown,
  exportProjectAsPdfA4,
  exportProjectAsPng2x,
  exportProjectAsSvg,
} from '../utils/exportEngine';

interface ExportModalProps {
  open: boolean;
  project: Project;
  settings: AppSettings;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  project,
  settings,
  onClose,
}) => {
  const [pdfOrientation, setPdfOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [includeNotesPage, setIncludeNotesPage] = useState(true);
  const [busyFormat, setBusyFormat] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const runExport = async (key: string, label: string, fn: () => Promise<void> | void) => {
    setBusyFormat(key);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ kind: 'ok', text: `Esportazione ${label} completata.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : `Errore durante esportazione ${label}.`,
      });
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Esporta «{project.title}»
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Esportazione locale istantanea che rispetta la vista attiva, la tinta sfondo e il font
            di accessibilità corrente.
          </p>

          {/* 1. PNG 2x + SVG */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={Boolean(busyFormat)}
              onClick={() =>
                runExport('png', 'PNG 2x', () => exportProjectAsPng2x(project, settings))
              }
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center justify-between mb-2">
                <FileImage className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                {busyFormat === 'png' && <Loader2 className="w-4 h-4 animate-spin text-blue-600" />}
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                PNG Alta Risoluzione (2x)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Immagine nitida Retina pronta per slide, documenti e condivisione.
              </div>
            </button>

            <button
              type="button"
              disabled={Boolean(busyFormat)}
              onClick={() =>
                runExport('svg', 'SVG', () => exportProjectAsSvg(project, settings))
              }
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-teal-500 hover:bg-teal-50/40 dark:hover:bg-teal-950/20 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center justify-between mb-2">
                <FileCode2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                {busyFormat === 'svg' && <Loader2 className="w-4 h-4 animate-spin text-teal-600" />}
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                SVG Vettoriale
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Grafica scalabile all&apos;infinito per Figma, Illustrator o stampa.
              </div>
            </button>
          </div>

          {/* 2. PDF Stampabile in A4 (Verticale / Orizzontale) */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Printer className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    PDF Stampabile in formato A4
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Impaginazione automatica centrata con intestazione e alta nitidezza.
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setPdfOrientation('landscape')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    pdfOrientation === 'landscape'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  A4 Orizzontale
                </button>
                <button
                  type="button"
                  onClick={() => setPdfOrientation('portrait')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    pdfOrientation === 'portrait'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  A4 Verticale
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeNotesPage}
                  onChange={(e) => setIncludeNotesPage(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 accent-blue-600"
                />
                Includi pagine note
              </label>
            </div>

            <button
              type="button"
              disabled={Boolean(busyFormat)}
              onClick={() =>
                runExport('pdf', `PDF A4 (${pdfOrientation === 'portrait' ? 'verticale' : 'orizzontale'})`, () =>
                  exportProjectAsPdfA4(project, settings, pdfOrientation, includeNotesPage)
                )
              }
              className="w-full py-2 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {busyFormat === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Scarica PDF A4 ({pdfOrientation === 'landscape' ? 'Orizzontale' : 'Verticale'})
            </button>
          </div>

          {/* 3. Markdown (.md) */}
          <button
            type="button"
            disabled={Boolean(busyFormat)}
            onClick={() =>
              runExport('md', 'Markdown (.md)', () => exportProjectAsMarkdown(project))
            }
            className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-violet-500 hover:bg-violet-50/40 dark:hover:bg-violet-950/20 flex items-center justify-between gap-3 transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-3 text-left">
              <FileText className="w-5 h-5 text-violet-600 dark:text-violet-400 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Documento Markdown (.md)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Esporta gerarchia H1/H2/H3, elenchi puntati, checklist e note complete.
                </div>
              </div>
            </div>
            <span className="text-xs font-medium text-violet-700 dark:text-violet-300 shrink-0">
              Scarica .md
            </span>
          </button>

          {/* Feedback */}
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center gap-2 ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
              }`}
            >
              {feedback.kind === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
