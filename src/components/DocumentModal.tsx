import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileText, X } from 'lucide-react';
import { Project } from '../types/mindmap';
import { convertProjectToStructuredMarkdown, downloadTextFile } from '../utils/documentExport';
import { MarkdownView } from './MarkdownView';

interface DocumentModalProps {
  open: boolean;
  project: Project;
  onClose: () => void;
}

export const DocumentModal: React.FC<DocumentModalProps> = ({ open, project, onClose }) => {
  const [tab, setTab] = useState<'preview' | 'markdown'>('preview');
  const [copied, setCopied] = useState(false);

  const markdown = useMemo(
    () => (open ? convertProjectToStructuredMarkdown(project) : ''),
    [open, project]
  );

  if (!open) return null;

  const wordCount = markdown.trim().split(/\s+/).filter(Boolean).length;
  const slug = project.title
    .toLowerCase()
    .replace(/[^a-z0-9àèéìòù]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'documento';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl h-[82vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h3
                className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Documento Strutturato (H1, H2, H3 + Note)
              </h3>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {project.title} · {wordCount} parole
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  tab === 'preview'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Anteprima
              </button>
              <button
                type="button"
                onClick={() => setTab('markdown')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  tab === 'markdown'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Markdown
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Document Body */}
        <div className="flex-1 overflow-y-auto px-8 py-6 bg-slate-50/50 dark:bg-slate-950/60">
          {tab === 'preview' ? (
            <article className="max-w-2xl mx-auto p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <MarkdownView content={markdown} />
            </article>
          ) : (
            <textarea
              readOnly
              value={markdown}
              className="w-full h-full min-h-[420px] p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none resize-none"
            />
          )}
        </div>

        {/* Footer Export Actions */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Generato direttamente dalla gerarchia e dalle note della mappa corrente.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copiato
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copia Markdown
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(`${slug}.txt`, markdown, 'text/plain')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Scarica .txt
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(`${slug}.md`, markdown, 'text/markdown')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Scarica .md
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
