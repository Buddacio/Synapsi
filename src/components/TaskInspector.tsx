import React, { useState } from 'react';
import {
  Check,
  Diamond,
  ExternalLink,
  Flag,
  Layers,
  Link2,
  Plus,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  BoardTask,
  PlannerBucket,
  Project,
  TaskCategory,
  TaskPriority,
} from '../types/mindmap';
import { createId } from '../db/storage';
import { PLANNER_META, PRIORITY_META } from '../utils/taskBoardHelpers';
import { MarkdownView } from './MarkdownView';

interface TaskInspectorProps {
  task: BoardTask | null;
  categories: TaskCategory[];
  allProjects: Project[];
  onUpdateTask: (taskId: string, patch: Partial<BoardTask>, commitHistory?: boolean) => void;
  onDeleteTask: (taskId: string) => void;
  onOpenLinkedProject?: (projectId: string, nodeId?: string) => void;
  onUnlinkTaskNode?: (taskId: string) => void;
  onClose: () => void;
}

const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const BUCKETS: PlannerBucket[] = ['now', 'next', 'soon'];

export const TaskInspector: React.FC<TaskInspectorProps> = ({
  task,
  categories,
  allProjects,
  onUpdateTask,
  onDeleteTask,
  onOpenLinkedProject,
  onUnlinkTaskNode,
  onClose,
}) => {
  const [notesMode, setNotesMode] = useState<'edit' | 'preview'>('edit');
  const [checklistDraft, setChecklistDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');

  if (!task) {
    return (
      <aside className="w-[340px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
        <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Dettagli Task
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Chiudi ispettore"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <Layers className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-3" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Nessun task selezionato
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Seleziona una bolla, una card Kanban o una barra Gantt per modificare priorità,
            scadenze, checklist, tag e note sincronizzate.
          </p>
        </div>
      </aside>
    );
  }

  const category = categories.find((c) => c.id === task.categoryId);
  const linkedMapProject = task.linkedNode
    ? allProjects.find((p) => p.id === task.linkedNode?.projectId && !p.isTrashed)
    : undefined;
  const linkedNodeObj =
    linkedMapProject && task.linkedNode
      ? linkedMapProject.nodes[task.linkedNode.nodeId]
      : undefined;

  const handleAddChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    const text = checklistDraft.trim();
    if (!text) return;
    const nextList = [...task.checklist, { id: createId('chk'), text, done: false }];
    onUpdateTask(task.id, { checklist: nextList }, true);
    setChecklistDraft('');
  };

  const handleToggleChecklistItem = (itemId: string) => {
    const nextList = task.checklist.map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item
    );
    const doneCount = nextList.filter((i) => i.done).length;
    const autoProgress =
      nextList.length > 0 ? Math.round((doneCount / nextList.length) * 100) : task.progress;
    onUpdateTask(task.id, { checklist: nextList, progress: autoProgress }, true);
  };

  const handleDeleteChecklistItem = (itemId: string) => {
    const nextList = task.checklist.filter((item) => item.id !== itemId);
    onUpdateTask(task.id, { checklist: nextList }, true);
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagDraft.trim().replace(/^#+/, '').toLowerCase();
    if (!cleaned || task.tags.includes(cleaned)) {
      setTagDraft('');
      return;
    }
    onUpdateTask(task.id, { tags: [...task.tags, cleaned] }, true);
    setTagDraft('');
  };

  const handleRemoveTag = (tag: string) => {
    onUpdateTask(
      task.id,
      { tags: task.tags.filter((t) => t !== tag) },
      true
    );
  };

  return (
    <aside className="w-[348px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-3 h-3 rounded-full shrink-0"
            style={{ backgroundColor: category?.color ?? '#2563EB' }}
          />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Dettagli Task
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Chiudi ispettore"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Synced Map Banner (if linked to a Mind Map node) */}
        {task.linkedNode && (
          <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/30 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                Sincronizzato con Mappa Mentale
              </span>
              {onUnlinkTaskNode && (
                <button
                  type="button"
                  onClick={() => onUnlinkTaskNode(task.id)}
                  className="text-[11px] text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 inline-flex items-center gap-1"
                  title="Rimuovi sincronizzazione con la mappa"
                >
                  <Unlink className="w-3 h-3" />
                  Scollega
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
              {linkedMapProject
                ? `Mappa: ${linkedMapProject.title}${linkedNodeObj ? ` · Nodo: ${linkedNodeObj.text}` : ''}`
                : 'Collegamento attivo: titolo, note e completamento restano allineati.'}
            </p>
            {linkedMapProject && onOpenLinkedProject && (
              <button
                type="button"
                onClick={() =>
                  onOpenLinkedProject(linkedMapProject.id, task.linkedNode?.nodeId)
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Apri nodo nella Mappa
              </button>
            )}
          </div>
        )}

        {/* Title & Category */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Titolo attività
            </label>
            <input
              type="text"
              value={task.title}
              onChange={(e) => onUpdateTask(task.id, { title: e.target.value }, false)}
              onBlur={() =>
                onUpdateTask(task.id, { title: task.title.trim() || 'Nuovo task' }, true)
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Categoria / Colonna
            </label>
            <select
              value={task.categoryId}
              onChange={(e) => onUpdateTask(task.id, { categoryId: e.target.value }, true)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            >
              {categories
                .slice()
                .sort((a, b) => a.order - b.order)
                .map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.title}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Completamento */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Avanzamento
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateTask(task.id, { progress: task.progress >= 100 ? 0 : 100 }, true)
                }
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400"
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border ${
                    task.progress >= 100
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {task.progress >= 100 && <Check className="w-3 h-3" strokeWidth={3} />}
                </span>
                <span>{task.progress >= 100 ? 'Completato' : 'Completa'}</span>
              </button>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 w-9 text-right">
                {task.progress}%
              </span>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={task.progress}
            onChange={(e) => onUpdateTask(task.id, { progress: Number(e.target.value) }, false)}
            onMouseUp={(e) =>
              onUpdateTask(
                task.id,
                { progress: Number((e.target as HTMLInputElement).value) },
                true
              )
            }
            className="w-full accent-blue-600 cursor-pointer"
          />

          <div className="grid grid-cols-5 gap-1 mt-1.5">
            {[0, 25, 50, 75, 100].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateTask(task.id, { progress: val }, true)}
                className={`py-1 text-[11px] font-mono tabular-nums rounded border transition-colors ${
                  task.progress === val
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 font-semibold'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {val}%
              </button>
            ))}
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Priority & Planner Bucket */}
        <div className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Priorità
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {PRIORITIES.map((p) => {
                const meta = PRIORITY_META[p];
                const active = task.priority === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onUpdateTask(task.id, { priority: p }, true)}
                    className={`py-1.5 px-1.5 text-[11px] font-medium rounded-md border flex items-center justify-center gap-1 transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Flag
                      className="w-3 h-3 shrink-0"
                      style={{ color: active ? undefined : meta.color }}
                    />
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Il mio Planner
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {BUCKETS.map((b) => {
                const active = task.plannerBucket === b;
                const shortLabel = b === 'now' ? 'Ora' : b === 'next' ? 'Prossimamente' : 'Più avanti';
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => onUpdateTask(task.id, { plannerBucket: b }, true)}
                    className={`py-1.5 px-2 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title={PLANNER_META[b].subtitle}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Dates & Milestone */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Data inizio
              </label>
              <input
                type="date"
                value={task.startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  onUpdateTask(
                    task.id,
                    {
                      startDate: val,
                      dueDate: val > task.dueDate ? val : task.dueDate,
                    },
                    true
                  );
                }}
                className="w-full px-2 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Scadenza
              </label>
              <input
                type="date"
                value={task.dueDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  onUpdateTask(
                    task.id,
                    {
                      dueDate: val,
                      startDate: val < task.startDate ? val : task.startDate,
                    },
                    true
                  );
                }}
                className="w-full px-2 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdateTask(
                task.id,
                {
                  isMilestone: !task.isMilestone,
                  startDate: !task.isMilestone ? task.dueDate : task.startDate,
                },
                true
              )
            }
            className={`w-full px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors ${
              task.isMilestone
                ? 'border-amber-400 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-2">
              <Diamond
                className={`w-3.5 h-3.5 ${
                  task.isMilestone ? 'text-amber-500 fill-amber-400' : 'text-slate-400'
                }`}
              />
              Segna come Milestone (Gantt)
            </span>
            <span className="text-[11px] font-mono">
              {task.isMilestone ? 'ATTIVA' : 'OFF'}
            </span>
          </button>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Checklist */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Checklist
            </label>
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              {task.checklist.filter((c) => c.done).length}/{task.checklist.length}
            </span>
          </div>

          <div className="space-y-1.5 mb-2">
            {task.checklist.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 group py-1 px-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <button
                  type="button"
                  onClick={() => handleToggleChecklistItem(item.id)}
                  className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                    item.done
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                  }`}
                >
                  {item.done && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                </button>
                <span
                  className={`flex-1 text-xs leading-snug ${
                    item.done
                      ? 'line-through text-slate-400 dark:text-slate-500'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {item.text}
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteChecklistItem(item.id)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-600 transition-opacity"
                  title="Rimuovi voce"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddChecklistItem} className="flex items-center gap-1.5">
            <input
              type="text"
              value={checklistDraft}
              onChange={(e) => setChecklistDraft(e.target.value)}
              placeholder="Aggiungi punto checklist..."
              className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
            <button
              type="submit"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Aggiungi voce"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Tag */}
        <div>
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            Tag
          </label>
          {task.tags.length > 0 && (
            <div className="flex flex-wrap gap-x-2.5 gap-y-1 mb-2 text-xs font-mono text-slate-600 dark:text-slate-300">
              {task.tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1">
                  #{tag}
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="text-slate-400 hover:text-rose-600"
                    title={`Rimuovi #${tag}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <form onSubmit={handleAddTag} className="flex items-center gap-1.5">
            <input
              type="text"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="Es. design, urgente, q4..."
              className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Aggiungi
            </button>
          </form>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Note Markdown */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Note (Markdown)
            </label>
            <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setNotesMode('edit')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                  notesMode === 'edit'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Modifica
              </button>
              <button
                type="button"
                onClick={() => setNotesMode('preview')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                  notesMode === 'preview'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Anteprima
              </button>
            </div>
          </div>

          {notesMode === 'edit' ? (
            <textarea
              rows={5}
              value={task.notes}
              onChange={(e) => onUpdateTask(task.id, { notes: e.target.value }, false)}
              onBlur={() => onUpdateTask(task.id, { notes: task.notes }, true)}
              placeholder="Dettagli, link o appunti sincronizzati con la mappa..."
              className="w-full px-3 py-2 text-xs font-mono leading-relaxed rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30 resize-y"
            />
          ) : (
            <div className="min-h-[100px] p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/60">
              <MarkdownView content={task.notes} />
            </div>
          )}
        </div>
      </div>

      {/* Footer Delete */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 shrink-0">
        <button
          type="button"
          onClick={() => onDeleteTask(task.id)}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Elimina task
        </button>
      </div>
    </aside>
  );
};
