import React, { useEffect, useRef } from 'react';
import {
  CheckSquare,
  ExternalLink,
  FileText,
  GitBranchPlus,
  HelpCircle,
  Loader2,
  Plus,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';

export type AiNodeActionType =
  | 'subbranches'
  | 'critical_questions'
  | 'pros_cons'
  | 'explain_notes';

interface AiNodeContextMenuProps {
  nodeId: string;
  nodeText: string;
  isRoot: boolean;
  hasLinkedTask?: boolean;
  position: { x: number; y: number };
  busy: boolean;
  onRunAiAction: (nodeId: string, action: AiNodeActionType) => void;
  onConvertToTask?: (nodeId: string) => void;
  onOpenLinkedTask?: (nodeId: string) => void;
  onAddChild: (nodeId: string) => void;
  onAddSibling: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onClose: () => void;
}

export const AiNodeContextMenu: React.FC<AiNodeContextMenuProps> = ({
  nodeId,
  nodeText,
  isRoot,
  hasLinkedTask = false,
  position,
  busy,
  onRunAiAction,
  onConvertToTask,
  onOpenLinkedTask,
  onAddChild,
  onAddSibling,
  onDeleteNode,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Keep menu inside viewport bounds
  const clampedX = Math.min(Math.max(12, position.x), window.innerWidth - 272);
  const clampedY = Math.min(Math.max(12, position.y), window.innerHeight - 340);

  return (
    <div
      ref={menuRef}
      style={{ left: clampedX, top: clampedY }}
      className="fixed z-50 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden py-1.5"
    >
      {/* Header */}
      <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {nodeText}
          </span>
        </div>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />}
      </div>

      {/* AI Actions Section */}
      <div className="py-1">
        <div className="px-3 py-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
          AI Mind Mapping
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onRunAiAction(nodeId, 'subbranches');
            onClose();
          }}
          className="w-full px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-700 dark:hover:text-blue-300 flex items-start gap-2.5 transition-colors disabled:opacity-50"
        >
          <GitBranchPlus className="w-4 h-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <div className="font-medium">Genera Sotto-rami</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Crea 5-8 rami figli pertinenti
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onRunAiAction(nodeId, 'critical_questions');
            onClose();
          }}
          className="w-full px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-700 dark:hover:text-blue-300 flex items-start gap-2.5 transition-colors disabled:opacity-50"
        >
          <HelpCircle className="w-4 h-4 mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <div>
            <div className="font-medium">Domande Critiche</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Aggiunge rami di analisi critica
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onRunAiAction(nodeId, 'pros_cons');
            onClose();
          }}
          className="w-full px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-700 dark:hover:text-blue-300 flex items-start gap-2.5 transition-colors disabled:opacity-50"
        >
          <Scale className="w-4 h-4 mt-0.5 text-teal-600 dark:text-teal-400 shrink-0" />
          <div>
            <div className="font-medium">Pro / Contro</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Struttura vantaggi e rischi
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onRunAiAction(nodeId, 'explain_notes');
            onClose();
          }}
          className="w-full px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-blue-700 dark:hover:text-blue-300 flex items-start gap-2.5 transition-colors disabled:opacity-50"
        >
          <FileText className="w-4 h-4 mt-0.5 text-violet-600 dark:text-violet-400 shrink-0" />
          <div>
            <div className="font-medium">Spiega nelle Note</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Compila le note Markdown del nodo
            </div>
          </div>
        </button>
      </div>

      {/* Project Management: Converti in Task */}
      {(onConvertToTask || onOpenLinkedTask) && (
        <div className="border-t border-slate-100 dark:border-slate-800 py-1">
          {hasLinkedTask && onOpenLinkedTask ? (
            <button
              type="button"
              onClick={() => {
                onOpenLinkedTask(nodeId);
                onClose();
              }}
              className="w-full px-3 py-1.5 text-left text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-2"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Apri Task collegato
            </button>
          ) : (
            onConvertToTask && (
              <button
                type="button"
                onClick={() => {
                  onConvertToTask(nodeId);
                  onClose();
                }}
                className="w-full px-3 py-1.5 text-left text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center gap-2"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Converti in Task
              </button>
            )
          )}
        </div>
      )}

      {/* Standard Structural Actions */}
      <div className="border-t border-slate-100 dark:border-slate-800 pt-1">
        <button
          type="button"
          onClick={() => {
            onAddChild(nodeId);
            onClose();
          }}
          className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
        >
          <Plus className="w-3.5 h-3.5" />
          Aggiungi figlio
        </button>

        {!isRoot && (
          <>
            <button
              type="button"
              onClick={() => {
                onAddSibling(nodeId);
                onClose();
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Plus className="w-3.5 h-3.5" />
              Aggiungi fratello
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteNode(nodeId);
                onClose();
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Elimina nodo
            </button>
          </>
        )}
      </div>
    </div>
  );
};
