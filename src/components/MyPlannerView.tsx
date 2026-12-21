import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  Diamond,
  ExternalLink,
  Flag,
  Link2,
  Plus,
} from 'lucide-react';
import {
  BoardTask,
  PlannerBucket,
  Project,
  TaskPriority,
} from '../types/mindmap';
import {
  formatShortDateIt,
  getDueDateState,
  PLANNER_META,
  PRIORITY_META,
} from '../utils/taskBoardHelpers';

interface PlannerTaskEntry {
  projectId: string;
  projectTitle: string;
  categoryTitle: string;
  categoryColor: string;
  task: BoardTask;
}

interface MyPlannerViewProps {
  projects: Project[];
  searchQuery: string;
  onUpdatePlannerTask: (
    projectId: string,
    taskId: string,
    patch: Partial<BoardTask>
  ) => void;
  onQuickCreatePlannerTask: (
    targetBoardId: string | null,
    bucket: PlannerBucket,
    title: string
  ) => void;
  onOpenProjectAtTask: (projectId: string, taskId: string) => void;
  onOpenProjectAtNode: (projectId: string, nodeId: string) => void;
}

const BUCKETS: PlannerBucket[] = ['now', 'next', 'soon'];

export const MyPlannerView: React.FC<MyPlannerViewProps> = ({
  projects,
  searchQuery,
  onUpdatePlannerTask,
  onQuickCreatePlannerTask,
  onOpenProjectAtTask,
  onOpenProjectAtNode,
}) => {
  const [boardFilter, setBoardFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [draftByBucket, setDraftByBucket] = useState<Record<PlannerBucket, string>>({
    now: '',
    next: '',
    soon: '',
  });
  const [draggedEntry, setDraggedEntry] = useState<{
    projectId: string;
    taskId: string;
  } | null>(null);
  const [dropBucket, setDropBucket] = useState<PlannerBucket | null>(null);

  const activeProjects = useMemo(
    () => projects.filter((p) => !p.isTrashed),
    [projects]
  );

  const taskBoardProjects = useMemo(
    () => activeProjects.filter((p) => p.type === 'taskboard' || Boolean(p.taskBoard?.tasks.length)),
    [activeProjects]
  );

  const allEntries = useMemo<PlannerTaskEntry[]>(() => {
    const out: PlannerTaskEntry[] = [];
    for (const proj of activeProjects) {
      if (!proj.taskBoard) continue;
      const catById = Object.fromEntries(proj.taskBoard.categories.map((c) => [c.id, c]));
      for (const task of proj.taskBoard.tasks) {
        const cat = catById[task.categoryId];
        out.push({
          projectId: proj.id,
          projectTitle: proj.title,
          categoryTitle: cat?.title ?? 'Generale',
          categoryColor: cat?.color ?? '#2563EB',
          task,
        });
      }
    }
    return out;
  }, [activeProjects]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (boardFilter !== 'all' && entry.projectId !== boardFilter) return false;
      if (priorityFilter !== 'all' && entry.task.priority !== priorityFilter) return false;
      if (hideCompleted && entry.task.progress >= 100) return false;
      if (!q) return true;
      return (
        entry.task.title.toLowerCase().includes(q) ||
        entry.task.notes.toLowerCase().includes(q) ||
        entry.projectTitle.toLowerCase().includes(q) ||
        entry.task.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [allEntries, boardFilter, priorityFilter, hideCompleted, searchQuery]);

  const totalOpen = allEntries.filter((e) => e.task.progress < 100).length;
  const totalDone = allEntries.filter((e) => e.task.progress >= 100).length;

  const handleDropOnBucket = (bucket: PlannerBucket) => {
    setDropBucket(null);
    if (!draggedEntry) return;
    onUpdatePlannerTask(draggedEntry.projectId, draggedEntry.taskId, {
      plannerBucket: bucket,
    });
    setDraggedEntry(null);
  };

  return (
    <div className="h-full flex flex-col gap-5">
      {/* Filter & Summary Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={boardFilter}
            onChange={(e) => setBoardFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="all">Tutte le Task Board</option>
            {taskBoardProjects.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="all">Tutte le priorità</option>
            {(['urgent', 'high', 'medium', 'low'] as TaskPriority[]).map((p) => (
              <option key={p} value={p}>
                Priorità {PRIORITY_META[p].label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer ml-1">
            <input
              type="checkbox"
              checked={hideCompleted}
              onChange={(e) => setHideCompleted(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 accent-blue-600"
            />
            Nascondi completati
          </label>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          {totalOpen} aperti · {totalDone} completati
        </div>
      </div>

      {/* Three AYOA Planner Columns: Ora (Now), Prossimamente (Next), Più avanti (Soon) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-5 min-h-0">
        {BUCKETS.map((bucket) => {
          const meta = PLANNER_META[bucket];
          const items = filteredEntries.filter(
            (e) => (e.task.plannerBucket ?? 'next') === bucket
          );
          const isDropTarget = dropBucket === bucket;

          return (
            <div
              key={bucket}
              onDragOver={(e) => {
                e.preventDefault();
                if (dropBucket !== bucket) setDropBucket(bucket);
              }}
              onDragLeave={() => {
                if (dropBucket === bucket) setDropBucket(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnBucket(bucket);
              }}
              className={`flex flex-col rounded-xl border transition-colors min-h-[420px] ${
                isDropTarget
                  ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/50'
              }`}
            >
              {/* Column Header */}
              <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: meta.accent }}
                    />
                    <h2
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {meta.title}
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {meta.subtitle}
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums font-semibold text-slate-500 dark:text-slate-400">
                  {items.length}
                </span>
              </div>

              {/* Cards */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {items.map((entry) => {
                  const { task } = entry;
                  const prio = PRIORITY_META[task.priority];
                  const dueState = getDueDateState(task.dueDate, task.progress);
                  const chkTotal = task.checklist.length;
                  const chkDone = task.checklist.filter((c) => c.done).length;

                  return (
                    <div
                      key={`${entry.projectId}_${task.id}`}
                      draggable
                      onDragStart={() =>
                        setDraggedEntry({ projectId: entry.projectId, taskId: task.id })
                      }
                      onDragEnd={() => {
                        setDraggedEntry(null);
                        setDropBucket(null);
                      }}
                      className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePlannerTask(entry.projectId, task.id, {
                              progress: task.progress >= 100 ? 0 : 100,
                            })
                          }
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                            task.progress >= 100
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                          }`}
                          title="Segna completato"
                        >
                          {task.progress >= 100 && <Check className="w-3 h-3" strokeWidth={3} />}
                        </button>

                        <div className="flex-1 min-w-0">
                          {/* Task Title */}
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

                          {/* Origin Board & Category (clean unboxed metadata) */}
                          <div className="mt-1 flex items-center flex-wrap gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: entry.categoryColor }}
                            />
                            <span className="truncate max-w-[140px]">{entry.projectTitle}</span>
                            <span aria-hidden="true">/</span>
                            <span className="truncate max-w-[110px]">{entry.categoryTitle}</span>
                          </div>

                          {/* Priority · Due Date · Checklist */}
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

                          {/* Progress bar */}
                          <div className="mt-2 flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${task.progress}%`,
                                  backgroundColor:
                                    task.progress >= 100 ? '#059669' : entry.categoryColor,
                                }}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {task.progress}%
                            </span>
                          </div>

                          {/* Action Links */}
                          <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => onOpenProjectAtTask(entry.projectId, task.id)}
                              className="text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 font-medium inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Apri Board
                            </button>

                            {task.linkedNode && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenProjectAtNode(
                                    task.linkedNode!.projectId,
                                    task.linkedNode!.nodeId
                                  )
                                }
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium inline-flex items-center gap-1"
                              >
                                <Link2 className="w-3 h-3" />
                                Apri Mappa
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {items.length === 0 && (
                  <div className="py-10 text-center text-xs text-slate-400 dark:text-slate-500">
                    Nessun task in «{meta.title}». Trascina qui una card o creane una sotto.
                  </div>
                )}
              </div>

              {/* Quick Add in Bucket */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = draftByBucket[bucket].trim();
                  if (!title) return;
                  const targetBoard =
                    boardFilter !== 'all'
                      ? boardFilter
                      : taskBoardProjects[0]?.id ?? null;
                  onQuickCreatePlannerTask(targetBoard, bucket, title);
                  setDraftByBucket((prev) => ({ ...prev, [bucket]: '' }));
                }}
                className="p-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={draftByBucket[bucket]}
                  onChange={(e) =>
                    setDraftByBucket((prev) => ({ ...prev, [bucket]: e.target.value }))
                  }
                  placeholder={`Aggiungi in ${meta.title.split(' ')[0]}...`}
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
                <button
                  type="submit"
                  className="p-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors"
                  title="Aggiungi task al Planner"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          );
        })}
      </div>
    </div>
  );
};
