import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  FileText,
  FileUp,
  Loader2,
  Paperclip,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MapViewMode, Project } from '../types/mindmap';
import { AiGeneratedTree, buildProjectFromAiTree } from '../utils/documentExport';

interface AiMapPromptModalProps {
  open: boolean;
  defaultView: MapViewMode;
  onClose: () => void;
  onProjectGenerated: (project: Project) => void;
}

interface AttachedDocument {
  name: string;
  size: number;
  mimeType: string;
  dataBase64: string;
}

const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ACCEPTED_DOC_EXTENSIONS = /\.(pdf|docx|txt|md|markdown|csv|json|png|jpe?g|webp)$/i;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Impossibile leggere il file selezionato.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Errore durante la lettura del file.'));
    reader.readAsDataURL(file);
  });
}

const PROMPT_SUGGESTIONS = [
  'Piano di lancio per una caffetteria artigianale locale',
  'Mappa di studio completa su Intelligenza Artificiale e Reti Neurali',
  'Organizzazione viaggio di 10 giorni in Giappone',
  'Strategia gestione del tempo e produttività personale',
];

export const AiMapPromptModal: React.FC<AiMapPromptModalProps> = ({
  open,
  defaultView,
  onClose,
  onProjectGenerated,
}) => {
  const docInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState('');
  const [attachment, setAttachment] = useState<AttachedDocument | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [depth, setDepth] = useState<'standard' | 'detailed'>('standard');
  const [initialView, setInitialView] = useState<MapViewMode>(
    defaultView === 'whiteboard' || defaultView === 'kanban' ? 'organic' : defaultView
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAttachFile = async (file: File) => {
    setError(null);
    if (!ACCEPTED_DOC_EXTENSIONS.test(file.name)) {
      setError(
        'Formato non supportato. Puoi allegare PDF, Word (.docx), TXT, Markdown (.md), CSV, JSON oppure immagini (PNG, JPG, WEBP).'
      );
      return;
    }
    if (file.size === 0) {
      setError('Il file selezionato è vuoto.');
      return;
    }
    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setError(
        `Il file supera il limite massimo di 10 MB (${formatFileSize(file.size)}). Riduci la dimensione o dividi il documento.`
      );
      return;
    }

    try {
      const dataBase64 = await readFileAsBase64(file);
      setAttachment({
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        dataBase64,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile leggere il documento.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if ((!clean && !attachment) || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/generate-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          depth,
          attachment: attachment
            ? {
                name: attachment.name,
                mimeType: attachment.mimeType,
                dataBase64: attachment.dataBase64,
              }
            : undefined,
        }),
      });
      const data = (await res.json()) as { tree?: AiGeneratedTree; error?: string };
      if (!res.ok || !data.tree) {
        throw new Error(data.error || 'Impossibile generare la mappa mentale.');
      }

      const description = attachment
        ? clean
          ? `Generata da "${attachment.name}" · ${clean.slice(0, 90)}`
          : `Generata dal documento: ${attachment.name}`
        : `Generata da prompt: ${clean.slice(0, 120)}`;

      const project = buildProjectFromAiTree(data.tree, {
        initialView,
        description,
      });
      setPrompt('');
      setAttachment(null);
      onProjectGenerated(project);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore durante la generazione AI.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Crea Mappa da Prompt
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

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Argomento o istruzioni per la mappa{attachment ? ' (opzionale)' : ''}
            </label>
            <textarea
              rows={3}
              autoFocus
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                attachment
                  ? 'Es. "Riassumi per l’esame orale concentrandoti sui concetti chiave e sulle date"... (oppure lascia vuoto per strutturare l’intero documento)'
                  : 'Descrivi un argomento, un progetto, un esame o un problema da strutturare...'
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-none"
            />
            {!attachment && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PROMPT_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPrompt(s)}
                    className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200 transition-colors text-left"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional Reference Document Attachment */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5" />
                Documento di riferimento (opzionale)
              </label>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                PDF, DOCX, TXT, MD, CSV, PNG/JPG · max 10 MB
              </span>
            </div>

            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv,application/json,image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAttachFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />

            {attachment ? (
              <div className="px-3.5 py-2.5 rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/30 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-md bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {attachment.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatFileSize(attachment.size)} · Pronto come fonte per l’AI
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    className="px-2 py-1 text-[11px] font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
                  >
                    Cambia
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachment(null);
                      setError(null);
                    }}
                    title="Rimuovi documento allegato"
                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleAttachFile(file);
                }}
                onClick={() => docInputRef.current?.click()}
                className={`px-4 py-3 rounded-lg border border-dashed transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                  dragOver
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Upload className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      Allega un documento come base informativa
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Trascina qui un file o clicca per sfogliare (appunti, dispense, PDF, Word)
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 shrink-0">
                  Allega file
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Livello di dettaglio
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'standard', label: 'Bilanciata' },
                    { id: 'detailed', label: 'Approfondita' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDepth(d.id)}
                    className={`py-2 px-2.5 text-xs font-medium rounded-md border transition-colors ${
                      depth === d.id
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Vista iniziale
              </label>
              <select
                value={initialView}
                onChange={(e) => setInitialView(e.target.value as MapViewMode)}
                className="w-full px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="organic">Mappa Organica</option>
                <option value="speed">Speed Map</option>
                <option value="radial">Mappa Radiale</option>
                <option value="capture">Capture Map</option>
              </select>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={loading || (!prompt.trim() && !attachment)}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {attachment ? 'Analisi documento e creazione mappa...' : 'Generazione mappa AI...'}
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Genera Mappa
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

// --- DOCUMENT IMPORTER MODAL (.txt / .md / long text -> Mind Map) ---

interface DocumentImportModalProps {
  open: boolean;
  defaultView: MapViewMode;
  onClose: () => void;
  onProjectImported: (project: Project) => void;
}

export const DocumentImportModal: React.FC<DocumentImportModalProps> = ({
  open,
  defaultView,
  onClose,
  onProjectImported,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFile = async (file: File) => {
    setError(null);
    if (!/\.(txt|md|markdown)$/i.test(file.name) && !file.type.startsWith('text/')) {
      setError('Seleziona un file di testo (.txt) o Markdown (.md).');
      return;
    }
    try {
      const text = await file.text();
      setContent(text);
      setFileName(file.name);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(txt|md|markdown)$/i, ''));
      }
    } catch {
      setError('Impossibile leggere il file selezionato.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (content.trim().length < 10 || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/import-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim() || undefined, content }),
      });
      const data = (await res.json()) as { tree?: AiGeneratedTree; error?: string };
      if (!res.ok || !data.tree) {
        throw new Error(data.error || 'Errore nella conversione del documento.');
      }

      const project = buildProjectFromAiTree(data.tree, {
        initialView:
          defaultView === 'whiteboard' || defaultView === 'kanban' ? 'organic' : defaultView,
        description: fileName ? `Importato da ${fileName}` : 'Importato da documento testuale',
      });
      setTitle('');
      setContent('');
      setFileName(null);
      onProjectImported(project);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore durante l’importazione.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Importa Documento in Mappa Mentale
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

        <div className="p-6 space-y-4">
          {/* File Drop / Picker */}
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.markdown,text/plain,text/markdown"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            onClick={() => fileRef.current?.click()}
            className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 transition-colors cursor-pointer flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <Upload className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {fileName ? `File caricato: ${fileName}` : 'Carica un file .txt o .md dal PC'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Trascina qui il file oppure clicca per sfogliare · Oppure incolla il testo qui sotto
                </div>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0">
              Scegli file
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Titolo progetto (opzionale)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Lascia vuoto per farlo dedurre automaticamente dall'AI"
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Testo del documento (.txt, .md, appunti, verbali, articoli)
              </label>
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {content.length.toLocaleString('it-IT')} caratteri
              </span>
            </div>
            <textarea
              rows={8}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Incolla qui un testo lungo, appunti di studio, un documento Markdown o un verbale di riunione..."
              className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-y"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={loading || content.trim().length < 10}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Analisi documento con AI...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Trasforma in Mappa Mentale
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
