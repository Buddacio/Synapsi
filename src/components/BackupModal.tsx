import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, AlertCircle, Upload, X } from 'lucide-react';
import { AppSettings, Project } from '../types/mindmap';
import { exportBackupJson, importBackupJson } from '../db/storage';

interface BackupModalProps {
  open: boolean;
  projectCount: number;
  onClose: () => void;
  onImported: (projects: Project[], settings: AppSettings) => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  open,
  projectCount,
  onClose,
  onImported,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleExport = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await exportBackupJson();
      setStatus({
        kind: 'success',
        message: 'File di backup JSON scaricato sul tuo computer.',
      });
    } catch {
      setStatus({
        kind: 'error',
        message: 'Errore durante la creazione del file di backup.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const text = await file.text();
      const res = await importBackupJson(text, importMode);
      onImported(res.projects, res.settings);
      setStatus({
        kind: 'success',
        message: `Importati ${res.importedCount} progetti con successo (${
          importMode === 'replace' ? 'archivio sostituito' : 'uniti ai progetti esistenti'
        }).`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        message: err instanceof Error ? err.message : 'File JSON non valido.',
      });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Esporta / Importa Backup JSON
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tutti i dati sono salvati in locale nel tuo browser (IndexedDB).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Export */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Esporta archivio completo
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Scarica un file <span className="font-mono">.json</span> contenente tutti i{' '}
                <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
                  {projectCount}
                </span>{' '}
                progetti, nodi, immagini, tratti penna e impostazioni.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleExport}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors flex items-center gap-2 shrink-0 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Esporta JSON
            </button>
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Import */}
          <div className="space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Importa da file JSON
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Ripristina un backup precedente scegliendo se unire i progetti o sostituire
                l&apos;intero archivio locale.
              </p>
            </div>

            <div className="flex items-center gap-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  importMode === 'merge'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Unisci ai progetti esistenti
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  importMode === 'replace'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Sostituisci archivio
              </button>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="w-full py-2.5 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              Seleziona file Backup JSON...
            </button>
          </div>

          {status && (
            <div
              className={`p-3 rounded-lg text-xs flex items-start gap-2 border ${
                status.kind === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
              }`}
            >
              {status.kind === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{status.message}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
