import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  Diamond,
  Flag,
  GripVertical,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  BoardTask,
  TaskBoardData,
  TaskCategory,
} from '../types/mindmap';
import {
  CATEGORY_COLORS,
  formatShortDateIt,
  getDueDateState,
  PRIORITY_META,
} from '../utils/taskBoardHelpers';

interface TaskKanbanViewProps {
  board: TaskBoardData;
  selectedTaskId: string | null;
  searchQuery: string;
  onSelectTask: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<BoardTask>, commitHistory?: boolean) => void;
  onAddTaskInCategory: (categoryId: string, title: string) => void;
  onUpdateCategory: (catId: string, patch: Partial<TaskCategory>, commitHistory?: boolean) => void;
  onReorderCategories: (sourceCatId: string, targetCatId: string) => void;
  onDeleteCategory: (catId: string) => void;
  onAddCategory: () => void;
}

export const TaskKanbanView: React.FC<TaskKanbanViewProps> = ({
  board,
  selectedTaskId,
  searchQuery,
  onSelectTask,
  onUpdateTask,
  onAddTaskInCategory,
  onUpdateCategory,
  onReorderCategories,
  onDeleteCategory,
  onAddCategory,
}) => {
  const [draftByCat, setDraftByCat] = useState<Record<string, string>>({});
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [draggedColId, setDraggedColId] = useState<string | null>(null);
  const [dropColId, setDropColId] = useState<string | null>(null);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [colTitleDraft, setColTitleDraft] = useState('');

  const sortedCategories = useMemo(
    () => [...board.categories].sort((a, b) => a.order - b.order),
    [board.categories]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return board.tasks;
    return board.tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.notes.toLowerCase().includes(q) ||
        t.tags.some((tg) => tg.toLowerCase().includes(q))
    );
  }, [board.tasks, searchQuery]);

  const handleDropOnColumn = (targetCatId: string) => {
    setDropColId(null);
    if (draggedColId && draggedColId !== targetCatId) {
      onReorderCategories(draggedColId, targetCatId);
      setDraggedColId(null);
      return;
    }
    if (draggedTaskId) {
      const task = board.tasks.find((t) => t.id === draggedTaskId);
      if (task && task.categoryId !== targetCatId) {
        onUpdateTask(draggedTaskId, { categoryId: targetCatId }, true);
      }
      setDraggedTaskId(null);
    }
  };

  const commitColTitle = (catId: string) => {
    setEditingColId(null);
    const trimmed = colTitleDraft.trim();
    if (trimmed) {
      onUpdateCategory(catId, { title: trimmed }, true);
    }
  };

  return (
    <div className="flex-1 h-full overflow-x-auto overflow-y-hidden bg-slate-50 dark:bg-slate-950 p-6">
      <div className="flex items-start gap-5 h-full min-w-max">
        {sortedCategories.map((cat) => {
          const items = filteredTasks
            .filter((t) => t.categoryId === cat.id)
            .sort((a, b) => a.order - b.order);
          const isDropTarget = dropColId === cat.id;

          return (
            <div
              key={cat.id}
              draggable
              onDragStart={(e) => {
                // Only initiate column drag when not dragging a card
                if (draggedTaskId) return;
                setDraggedColId(cat.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                setDraggedColId(null);
                setDropColId(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dropColId !== cat.id) setDropColId(cat.id);
              }}
              onDragLeave={() => {
                if (dropColId === cat.id) setDropColId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnColumn(cat.id);
              }}
              className={`w-[320px] max-h-full flex flex-col rounded-xl border transition-colors ${
                isDropTarget
                  ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60'
              }`}
            >
              {/* Column Header (Draggable Handle + Editable Name + Color Cycle) */}
              <div className="px-3.5 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const idx = CATEGORY_COLORS.indexOf(cat.color);
                      const nextColor = CATEGORY_COLORS[(idx + 1) % CATEGORY_COLORS.length];
                      onUpdateCategory(cat.id, { color: nextColor }, true);
                    }}
                    className="w-3 h-3 rounded-full shrink-0 hover:scale-125 transition-transform"
                    style={{ backgroundColor: cat.color }}
                    title="Clicca per cambiare colore colonna"
                  />
                  {editingColId === cat.id ? (
                    <input
                      type="text"
                      autoFocus
                      value={colTitleDraft}
                      onChange={(e) => setColTitleDraft(e.target.value)}
                      onBlur={() => commitColTitle(cat.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitColTitle(cat.id);
                        if (e.key === 'Escape') setEditingColId(null);
                      }}
                      className="flex-1 min-w-0 px-1.5 py-0.5 text-xs font-semibold rounded border border-blue-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingColId(cat.id);
                        setColTitleDraft(cat.title);
                      }}
                      className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate text-left hover:text-blue-600 dark:hover:text-blue-400"
                      style={{ fontFamily: 'var(--font-display)' }}
                      title="Clicca per rinominare colonna"
                    >
                      {cat.title}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 px-1">
                    {items.length}
                  </span>
                  {sortedCategories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(cat.id)}
                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                      title="Elimina colonna"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Cards Scroll List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-[120px]">
                {items.map((task) => {
                  const isSelected = selectedTaskId === task.id;
                  const prio = PRIORITY_META[task.priority];
                  const dueState = getDueDateState(task.dueDate, task.progress);
                  const chkTotal = task.checklist.length;
                  const chkDone = task.checklist.filter((c) => c.done).length;

                  return (
                    <div
                      key={task.id}
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDraggedTaskId(task.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDropColId(null);
                      }}
                      onClick={() => onSelectTask(task.id)}
                      className={`p-3.5 rounded-lg bg-white dark:bg-slate-900 border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 ring-2 ring-blue-600/20'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {/* Top Row: Checkbox + Title */}
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateTask(
                              task.id,
                              { progress: task.progress >= 100 ? 0 : 100 },
                              true
                            );
                          }}
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                            task.progress >= 100
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                          }`}
                          title="Alterna completamento"
                        >
                          {task.progress >= 100 && <Check className="w-3 h-3" strokeWidth={3} />}
                        </button>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            {task.isMilestone && (
                              <Diamond className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" />
                            )}
                            <span
                              className={`text-sm font-medium leading-snug ${
                                task.progress >= 100
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {task.title}
                            </span>
                          </div>

                          {/* Clean Unboxed Metadata Row (Priority · Due Date · Checklist) */}
                          <div className="mt-2 flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className={`inline-flex items-center gap-1 font-medium ${prio.textClass}`}>
                              <Flag className="w-3 h-3" />
                              {prio.label}
                            </span>

                            <span aria-hidden="true">·</span>

                            <span
                              className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                                dueState === 'overdue'
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : dueState === 'soon'
                                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                                    : ''
                              }`}
                            >
                              <Calendar className="w-3 h-3" />
                              {formatShortDateIt(task.dueDate)}
                              {dueState === 'overdue' && ' (scaduto)'}
                            </span>

                            {chkTotal > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                  <CheckSquare className="w-3 h-3" />
                                  {chkDone}/{chkTotal}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Unboxed Typographic Tags & Map Sync */}
                          {(task.tags.length > 0 || task.linkedNode) && (
                            <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px]">
                              {task.linkedNode && (
                                <span className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400">
                                  <Link2 className="w-3 h-3" />
                                  Sincronizzato Mappa
                                </span>
                              )}
                              {task.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="text-slate-500 dark:text-slate-400 font-mono"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Progress Bar */}
                          <div className="mt-2.5 flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${task.progress}%`,
                                  backgroundColor: task.progress >= 100 ? '#059669' : cat.color,
                                }}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {task.progress}%
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {items.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                    Trascina qui una scheda o crea un task sotto.
                  </div>
                )}
              </div>

              {/* Quick Add Task in Column */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const val = (draftByCat[cat.id] || '').trim();
                  if (!val) return;
                  onAddTaskInCategory(cat.id, val);
                  setDraftByCat((prev) => ({ ...prev, [cat.id]: '' }));
                }}
                className="p-3 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={draftByCat[cat.id] || ''}
                  onChange={(e) =>
                    setDraftByCat((prev) => ({ ...prev, [cat.id]: e.target.value }))
                  }
                  placeholder="Nuovo task..."
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
                <button
                  type="submit"
                  className="p-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors"
                  title="Aggiungi task"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          );
        })}

        {/* Add New Column Button */}
        <button
          type="button"
          onClick={onAddCategory}
          className="w-64 h-12 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 hover:bg-white dark:hover:bg-slate-900 hover:border-blue-500 text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Aggiungi colonna
        </button>
      </div>
    </div>
  );
};
