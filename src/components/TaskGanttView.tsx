import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  Diamond,
  Link2,
  Plus,
} from 'lucide-react';
import { BoardTask, TaskBoardData } from '../types/mindmap';
import {
  addDaysIso,
  diffDaysIso,
  formatShortDateIt,
  getTodayIso,
  parseIsoDate,
} from '../utils/taskBoardHelpers';

interface TaskGanttViewProps {
  board: TaskBoardData;
  selectedTaskId: string | null;
  searchQuery: string;
  onSelectTask: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<BoardTask>, commitHistory?: boolean) => void;
  onQuickAddTask: (categoryId: string) => void;
}

type GanttZoom = 'compact' | 'normal' | 'detailed';

const DAY_WIDTH_MAP: Record<GanttZoom, number> = {
  compact: 28,
  normal: 42,
  detailed: 60,
};

const ROW_HEIGHT = 44;

export const TaskGanttView: React.FC<TaskGanttViewProps> = ({
  board,
  selectedTaskId,
  searchQuery,
  onSelectTask,
  onUpdateTask,
  onQuickAddTask,
}) => {
  const [zoom, setZoom] = useState<GanttZoom>('normal');
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [dragBar, setDragBar] = useState<{
    taskId: string;
    mode: 'move' | 'resize-start' | 'resize-end';
    startClientX: number;
    origStart: string;
    origEnd: string;
    deltaDays: number;
    moved: boolean;
  } | null>(null);

  const todayIso = useMemo(() => getTodayIso(), []);
  const dayWidth = DAY_WIDTH_MAP[zoom];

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

  // Compute timeline range (always includes today with generous padding)
  const { timelineStartIso, totalDays } = useMemo(() => {
    let minIso = addDaysIso(todayIso, -10);
    let maxIso = addDaysIso(todayIso, 28);
    for (const t of board.tasks) {
      if (diffDaysIso(minIso, t.startDate) < 0) minIso = t.startDate;
      if (diffDaysIso(maxIso, t.dueDate) > 0) maxIso = t.dueDate;
    }
    const start = addDaysIso(minIso, -4);
    const end = addDaysIso(maxIso, 10);
    const span = Math.max(36, diffDaysIso(start, end) + 1);
    return { timelineStartIso: start, totalDays: span };
  }, [board.tasks, todayIso]);

  const days = useMemo(() => {
    const list: { iso: string; dayNum: number; weekday: string; monthLabel: string; isWeekend: boolean; isToday: boolean }[] = [];
    const weekdayFmt = new Intl.DateTimeFormat('it-IT', { weekday: 'narrow' });
    const monthFmt = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' });
    for (let i = 0; i < totalDays; i++) {
      const iso = addDaysIso(timelineStartIso, i);
      const dt = parseIsoDate(iso);
      const dow = dt.getDay();
      list.push({
        iso,
        dayNum: dt.getDate(),
        weekday: weekdayFmt.format(dt).toUpperCase(),
        monthLabel: monthFmt.format(dt),
        isWeekend: dow === 0 || dow === 6,
        isToday: iso === todayIso,
      });
    }
    return list;
  }, [timelineStartIso, totalDays, todayIso]);

  const monthSpans = useMemo(() => {
    const spans: { label: string; count: number }[] = [];
    for (const d of days) {
      const last = spans[spans.length - 1];
      if (last && last.label === d.monthLabel) {
        last.count++;
      } else {
        spans.push({ label: d.monthLabel, count: 1 });
      }
    }
    return spans;
  }, [days]);

  const todayIdx = diffDaysIso(timelineStartIso, todayIso);
  const todayX = todayIdx * dayWidth + dayWidth / 2;

  const scrollToToday = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const targetLeft = Math.max(0, todayX - el.clientWidth / 2 + 120);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, todayX - 240);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Flatten rows (category header row + its task rows)
  const rows = useMemo(() => {
    const out: (
      | { kind: 'category'; cat: TaskBoardData['categories'][number]; count: number }
      | { kind: 'task'; task: BoardTask; color: string }
    )[] = [];
    for (const cat of sortedCategories) {
      const catTasks = filteredTasks
        .filter((t) => t.categoryId === cat.id)
        .sort((a, b) => a.order - b.order);
      out.push({ kind: 'category', cat, count: catTasks.length });
      for (const task of catTasks) {
        out.push({ kind: 'task', task, color: cat.color });
      }
    }
    return out;
  }, [sortedCategories, filteredTasks]);

  const handleGlobalPointerMove = (e: React.PointerEvent) => {
    if (!dragBar) return;
    const dx = e.clientX - dragBar.startClientX;
    const deltaDays = Math.round(dx / dayWidth);
    setDragBar((prev) =>
      prev
        ? {
            ...prev,
            deltaDays,
            moved: prev.moved || Math.abs(dx) > 4,
          }
        : null
    );
  };

  const handleGlobalPointerUp = () => {
    if (!dragBar) return;
    if (dragBar.moved && dragBar.deltaDays !== 0) {
      let nextStart = dragBar.origStart;
      let nextEnd = dragBar.origEnd;
      if (dragBar.mode === 'move') {
        nextStart = addDaysIso(dragBar.origStart, dragBar.deltaDays);
        nextEnd = addDaysIso(dragBar.origEnd, dragBar.deltaDays);
      } else if (dragBar.mode === 'resize-start') {
        const candidate = addDaysIso(dragBar.origStart, dragBar.deltaDays);
        nextStart = diffDaysIso(candidate, dragBar.origEnd) >= 0 ? candidate : dragBar.origEnd;
      } else if (dragBar.mode === 'resize-end') {
        const candidate = addDaysIso(dragBar.origEnd, dragBar.deltaDays);
        nextEnd = diffDaysIso(dragBar.origStart, candidate) >= 0 ? candidate : dragBar.origStart;
      }
      onUpdateTask(dragBar.taskId, { startDate: nextStart, dueDate: nextEnd }, true);
    } else if (!dragBar.moved) {
      onSelectTask(dragBar.taskId);
    }
    setDragBar(null);
  };

  const getEffectiveDates = (task: BoardTask): { start: string; end: string } => {
    if (dragBar?.taskId !== task.id || dragBar.deltaDays === 0) {
      return { start: task.startDate, end: task.dueDate };
    }
    if (dragBar.mode === 'move') {
      return {
        start: addDaysIso(dragBar.origStart, dragBar.deltaDays),
        end: addDaysIso(dragBar.origEnd, dragBar.deltaDays),
      };
    }
    if (dragBar.mode === 'resize-start') {
      const candidate = addDaysIso(dragBar.origStart, dragBar.deltaDays);
      return {
        start: diffDaysIso(candidate, dragBar.origEnd) >= 0 ? candidate : dragBar.origEnd,
        end: dragBar.origEnd,
      };
    }
    const candidate = addDaysIso(dragBar.origEnd, dragBar.deltaDays);
    return {
      start: dragBar.origStart,
      end: diffDaysIso(dragBar.origStart, candidate) >= 0 ? candidate : dragBar.origStart,
    };
  };

  const timelineWidth = totalDays * dayWidth;

  return (
    <div
      className="flex-1 h-full flex flex-col overflow-hidden bg-white dark:bg-slate-950 select-none"
      onPointerMove={handleGlobalPointerMove}
      onPointerUp={handleGlobalPointerUp}
      onPointerCancel={handleGlobalPointerUp}
    >
      {/* Gantt Sub-Toolbar */}
      <div className="h-10 px-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>Trascina le barre per ripianificare · Bordi per ridimensionare la durata</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={scrollToToday}
            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <CalendarClock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            Vai a Oggi
          </button>

          <div className="flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
            {(
              [
                { id: 'compact', label: 'Compatta' },
                { id: 'normal', label: 'Normale' },
                { id: 'detailed', label: 'Dettagliata' },
              ] as { id: GanttZoom; label: string }[]
            ).map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => setZoom(z.id)}
                className={`px-2.5 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  zoom === z.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split Scroll Area (Sticky Left Task Column + Scrollable Timeline) */}
      <div ref={scrollContainerRef} className="flex-1 overflow-auto relative">
        <div className="flex min-w-max min-h-full">
          {/* Sticky Left Task Column */}
          <div className="w-[290px] shrink-0 sticky left-0 z-20 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
            {/* Header Cell matching 2-row timeline header (56px) */}
            <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/90 dark:bg-slate-900 sticky top-0 z-30">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Attività e Categorie
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {filteredTasks.length} task
              </span>
            </div>

            {/* Rows */}
            <div>
              {rows.map((row) => {
                if (row.kind === 'category') {
                  return (
                    <div
                      key={`gcat_${row.cat.id}`}
                      style={{ height: 36 }}
                      className="px-3 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-800/40 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.cat.color }}
                        />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {row.cat.title}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          {row.count}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onQuickAddTask(row.cat.id)}
                        className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                        title={`Nuovo task in ${row.cat.title}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }

                const { task } = row;
                const isSelected = selectedTaskId === task.id;
                return (
                  <div
                    key={`gtask_${task.id}`}
                    style={{ height: ROW_HEIGHT }}
                    onClick={() => onSelectTask(task.id)}
                    className={`px-3.5 border-b border-slate-100 dark:border-slate-800/70 flex items-center gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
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
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                        task.progress >= 100
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                      }`}
                    >
                      {task.progress >= 100 && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                    </button>

                    {task.isMilestone && (
                      <Diamond className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" />
                    )}
                    {task.linkedNode && (
                      <Link2 className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                    )}

                    <span
                      className={`text-xs font-medium truncate flex-1 ${
                        task.progress >= 100
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {task.title}
                    </span>

                    <span className="font-mono text-[10px] tabular-nums text-slate-400 shrink-0">
                      {task.progress}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Timeline Grid */}
          <div className="relative" style={{ width: timelineWidth }}>
            {/* Sticky 2-Row Date Header (56px) */}
            <div className="h-14 sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              {/* Row 1: Months */}
              <div className="h-6 flex border-b border-slate-100 dark:border-slate-800">
                {monthSpans.map((m, i) => (
                  <div
                    key={`${m.label}_${i}`}
                    style={{ width: m.count * dayWidth }}
                    className="px-2.5 flex items-center text-[11px] font-semibold capitalize text-slate-600 dark:text-slate-300 border-r border-slate-200/70 dark:border-slate-800 truncate"
                  >
                    {m.label}
                  </div>
                ))}
              </div>
              {/* Row 2: Days */}
              <div className="h-8 flex">
                {days.map((d) => (
                  <div
                    key={d.iso}
                    style={{ width: dayWidth }}
                    className={`flex flex-col items-center justify-center border-r border-slate-100 dark:border-slate-800/70 text-[10px] font-mono tabular-nums ${
                      d.isToday
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-bold'
                        : d.isWeekend
                          ? 'bg-slate-50/90 dark:bg-slate-800/40 text-slate-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span>{d.isToday ? 'OGGI' : d.weekday}</span>
                    <span>{d.dayNum}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Grid Body with Vertical Day Lines & Today Line */}
            <div className="relative">
              {/* Background Day Columns */}
              <div className="absolute inset-0 flex pointer-events-none">
                {days.map((d) => (
                  <div
                    key={`bg_${d.iso}`}
                    style={{ width: dayWidth }}
                    className={`h-full border-r border-slate-100 dark:border-slate-800/60 ${
                      d.isWeekend ? 'bg-slate-50/60 dark:bg-slate-900/40' : ''
                    }`}
                  />
                ))}
              </div>

              {/* Today Vertical Indicator Line */}
              <div
                style={{ left: todayX }}
                className="absolute top-0 bottom-0 w-0.5 bg-rose-500/90 dark:bg-rose-400 z-10 pointer-events-none"
              >
                <div className="w-2.5 h-2.5 rounded-full bg-rose-500 -translate-x-[4px] -translate-y-1" />
              </div>

              {/* Task Bars & Milestone Diamonds */}
              {rows.map((row) => {
                if (row.kind === 'category') {
                  return (
                    <div
                      key={`ggrid_cat_${row.cat.id}`}
                      style={{ height: 36 }}
                      className="border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/30"
                    />
                  );
                }

                const { task, color } = row;
                const { start, end } = getEffectiveDates(task);
                const startOffsetDays = diffDaysIso(timelineStartIso, start);
                const durationDays = Math.max(1, diffDaysIso(start, end) + 1);
                const barLeft = startOffsetDays * dayWidth + 3;
                const barWidth = Math.max(dayWidth - 6, durationDays * dayWidth - 6);
                const isSelected = selectedTaskId === task.id;
                const barColor = task.progress >= 100 ? '#059669' : color;

                return (
                  <div
                    key={`ggrid_task_${task.id}`}
                    style={{ height: ROW_HEIGHT }}
                    className="relative border-b border-slate-100 dark:border-slate-800/70"
                  >
                    {task.isMilestone ? (
                      /* Draggable Milestone Diamond */
                      <div
                        style={{
                          left: diffDaysIso(timelineStartIso, end) * dayWidth + dayWidth / 2 - 11,
                          top: (ROW_HEIGHT - 22) / 2,
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDragBar({
                            taskId: task.id,
                            mode: 'move',
                            startClientX: e.clientX,
                            origStart: task.dueDate,
                            origEnd: task.dueDate,
                            deltaDays: 0,
                            moved: false,
                          });
                        }}
                        className="absolute flex items-center cursor-ew-resize group z-10"
                        title={`Milestone: ${task.title} (${formatShortDateIt(end)})`}
                      >
                        <div
                          className={`w-[22px] h-[22px] rotate-45 rounded-[3px] border-2 border-white dark:border-slate-950 shadow-sm transition-transform group-hover:scale-110 ${
                            isSelected ? 'ring-2 ring-blue-600' : ''
                          }`}
                          style={{ backgroundColor: '#D97706' }}
                        />
                        <span className="ml-3 text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap bg-white/90 dark:bg-slate-900/90 px-1.5 py-0.5 rounded">
                          {task.title} · {formatShortDateIt(end)}
                        </span>
                      </div>
                    ) : (
                      /* Draggable & Resizable Task Bar */
                      <div
                        style={{
                          left: barLeft,
                          top: 8,
                          width: barWidth,
                          height: ROW_HEIGHT - 16,
                          backgroundColor: `${barColor}24`,
                          borderColor: barColor,
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDragBar({
                            taskId: task.id,
                            mode: 'move',
                            startClientX: e.clientX,
                            origStart: task.startDate,
                            origEnd: task.dueDate,
                            deltaDays: 0,
                            moved: false,
                          });
                        }}
                        className={`absolute rounded-md border flex items-center overflow-hidden cursor-grab active:cursor-grabbing group z-10 transition-shadow ${
                          isSelected ? 'ring-2 ring-blue-600/50 shadow-sm' : 'hover:shadow-xs'
                        }`}
                        title={`${task.title} · ${formatShortDateIt(start)} → ${formatShortDateIt(end)} (${task.progress}%)`}
                      >
                        {/* Progress Fill */}
                        <div
                          className="absolute inset-y-0 left-0 pointer-events-none"
                          style={{
                            width: `${task.progress}%`,
                            backgroundColor: barColor,
                            opacity: 0.85,
                          }}
                        />

                        {/* Left Resize Handle */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            setDragBar({
                              taskId: task.id,
                              mode: 'resize-start',
                              startClientX: e.clientX,
                              origStart: task.startDate,
                              origEnd: task.dueDate,
                              deltaDays: 0,
                              moved: false,
                            });
                          }}
                          className="absolute left-0 inset-y-0 w-2 cursor-ew-resize hover:bg-black/20 z-20"
                          title="Trascina per modificare la data di inizio"
                        />

                        {/* Bar Label */}
                        <div className="relative z-10 px-2.5 flex items-center justify-between w-full gap-2 pointer-events-none">
                          <span
                            className={`text-[11px] font-semibold truncate ${
                              task.progress >= 45
                                ? 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {task.title}
                          </span>
                          {barWidth > 105 && (
                            <span
                              className={`font-mono text-[10px] tabular-nums shrink-0 ${
                                task.progress >= 85
                                  ? 'text-white/95'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {task.progress}%
                            </span>
                          )}
                        </div>

                        {/* Right Resize Handle */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            setDragBar({
                              taskId: task.id,
                              mode: 'resize-end',
                              startClientX: e.clientX,
                              origStart: task.startDate,
                              origEnd: task.dueDate,
                              deltaDays: 0,
                              moved: false,
                            });
                          }}
                          className="absolute right-0 inset-y-0 w-2 cursor-ew-resize hover:bg-black/20 z-20"
                          title="Trascina per modificare la scadenza"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
