import React, { useEffect, useMemo, useState } from 'react';
import { CheckSquare, FolderKanban, Link2, Plus, X } from 'lucide-react';
import {
  MindNode,
  PlannerBucket,
  Project,
  TaskPriority,
} from '../types/mindmap';
import {
  addDaysIso,
  ensureTaskBoardData,
  getTodayIso,
  PRIORITY_META,
} from '../utils/taskBoardHelpers';

interface ConvertNodeToTaskModalProps {
  open: boolean;
  node: MindNode | null;
  sourceProjectTitle: string;
  taskBoardProjects: Project[];
  onClose: () => void;
  onConfirm: (payload: {
    targetBoardId: string | 'NEW_BOARD';
    newBoardTitle?: string;
    categoryId?: string;
    priority: TaskPriority;
    startDate: string;
    dueDate: string;
    plannerBucket: PlannerBucket;
  }) => void;
}

export const ConvertNodeToTaskModal: React.FC<ConvertNodeToTaskModalProps> = ({
  open,
  node,
  sourceProjectTitle,
  taskBoardProjects,
  onClose,
  onConfirm,
}) => {
  const [targetBoardId, setTargetBoardId] = useState<string>('NEW_BOARD');
  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [plannerBucket, setPlannerBucket] = useState<PlannerBucket>('now');
  const [startDate, setStartDate] = useState(getTodayIso());
  const [dueDate, setDueDate] = useState(addDaysIso(getTodayIso(), 4));

  useEffect(() => {
    if (!open) return;
    const today = getTodayIso();
    setStartDate(today);
    setDueDate(addDaysIso(today, 4));
    setPriority('medium');
    setPlannerBucket('now');
    setNewBoardTitle(`Task Board · ${sourceProjectTitle}`);
    if (taskBoardProjects.length > 0) {
      const first = taskBoardProjects[0];
      setTargetBoardId(first.id);
      const tb = ensureTaskBoardData(first);
      const firstCat = [...tb.categories].sort((a, b) => a.order - b.order)[0];
      setCategoryId(firstCat?.id ?? '');
    } else {
      setTargetBoardId('NEW_BOARD');
      setCategoryId('');
    }
  }, [open, taskBoardProjects, sourceProjectTitle]);

  const selectedBoardCategories = useMemo(() => {
    if (targetBoardId === 'NEW_BOARD') return [];
    const proj = taskBoardProjects.find((p) => p.id === targetBoardId);
    if (!proj) return [];
    return [...ensureTaskBoardData(proj).categories].sort((a, b) => a.order - b.order);
  }, [targetBoardId, taskBoardProjects]);

  useEffect(() => {
    if (selectedBoardCategories.length > 0) {
      if (!selectedBoardCategories.some((c) => c.id === categoryId)) {
        setCategoryId(selectedBoardCategories[0].id);
      }
    }
  }, [selectedBoardCategories, categoryId]);

  if (!open || !node) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({
      targetBoardId,
      newBoardTitle:
        targetBoardId === 'NEW_BOARD'
          ? newBoardTitle.trim() || `Task Board · ${sourceProjectTitle}`
          : undefined,
      categoryId: targetBoardId === 'NEW_BOARD' ? undefined : categoryId,
      priority,
      startDate,
      dueDate,
      plannerBucket,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Converti nodo in Task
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
        <div className="p-6 space-y-5">
          {/* Source Node Summary */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {node.icon ? `${node.icon} ` : ''}
                {node.text}
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {node.progress}%
              </span>
            </div>
            <div className="text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              Titolo, note Markdown e avanzamento resteranno sincronizzati tra Mappa e Task Board.
            </div>
          </div>

          {/* Target Task Board */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Task Board di destinazione
            </label>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {taskBoardProjects.map((board) => (
                <button
                  key={board.id}
                  type="button"
                  onClick={() => setTargetBoardId(board.id)}
                  className={`w-full px-3 py-2 rounded-lg border text-left text-xs font-medium flex items-center justify-between transition-colors ${
                    targetBoardId === board.id
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <FolderKanban className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{board.title}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {ensureTaskBoardData(board).tasks.length} task
                  </span>
                </button>
              ))}

              <button
                type="button"
                onClick={() => setTargetBoardId('NEW_BOARD')}
                className={`w-full px-3 py-2 rounded-lg border border-dashed text-left text-xs font-medium flex items-center gap-2 transition-colors ${
                  targetBoardId === 'NEW_BOARD'
                    ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Crea nuova Task Board dedicata
              </button>
            </div>
          </div>

          {targetBoardId === 'NEW_BOARD' ? (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Nome nuova Task Board
              </label>
              <input
                type="text"
                value={newBoardTitle}
                onChange={(e) => setNewBoardTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </div>
          ) : (
            selectedBoardCategories.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Categoria / Colonna iniziale
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  {selectedBoardCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.title}
                    </option>
                  ))}
                </select>
              </div>
            )
          )}

          {/* Priority + Planner */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Priorità
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                {(['low', 'medium', 'high', 'urgent'] as TaskPriority[]).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_META[p].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Colonna in Il mio Planner
              </label>
              <select
                value={plannerBucket}
                onChange={(e) => setPlannerBucket(e.target.value as PlannerBucket)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="now">Ora (Now)</option>
                <option value="next">Prossimamente (Next)</option>
                <option value="soon">Più avanti (Soon)</option>
              </select>
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Data inizio
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (e.target.value > dueDate) setDueDate(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Scadenza
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  if (e.target.value < startDate) setStartDate(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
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
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            Invia alla Task Board
          </button>
        </div>
      </form>
    </div>
  );
};
