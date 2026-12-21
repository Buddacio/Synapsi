import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Diamond,
  Focus,
  Link2,
  Minus,
  Plus,
} from 'lucide-react';
import {
  BoardTask,
  Point2D,
  TaskBoardData,
  TaskCategory,
} from '../types/mindmap';
import {
  computeBubbleOffsetInCircle,
  getDueDateState,
  PRIORITY_META,
} from '../utils/taskBoardHelpers';

interface TaskBubbleCanvasProps {
  board: TaskBoardData;
  selectedTaskId: string | null;
  searchQuery: string;
  focusMode?: boolean;
  onSelectTask: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<BoardTask>, commitHistory?: boolean) => void;
  onUpdateCategory: (catId: string, patch: Partial<TaskCategory>, commitHistory?: boolean) => void;
  onQuickAddTask: (categoryId: string) => void;
}

const BUBBLE_RADIUS = 46;

function clampOffsetToCategory(offset: Point2D, catRadius: number): Point2D {
  const maxDist = Math.max(24, catRadius - BUBBLE_RADIUS - 16);
  const dist = Math.hypot(offset.x, offset.y);
  if (dist <= maxDist) return offset;
  const scale = maxDist / dist;
  return { x: offset.x * scale, y: offset.y * scale };
}

export const TaskBubbleCanvas: React.FC<TaskBubbleCanvasProps> = ({
  board,
  selectedTaskId,
  searchQuery,
  focusMode,
  onSelectTask,
  onUpdateTask,
  onUpdateCategory,
  onQuickAddTask,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ x: 0, y: 0, zoom: 0.92 });
  const [panState, setPanState] = useState<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [draggingCat, setDraggingCat] = useState<{
    catId: string;
    startWorld: Point2D;
    origPos: Point2D;
    currentPos: Point2D;
    moved: boolean;
  } | null>(null);

  const [draggingTask, setDraggingTask] = useState<{
    taskId: string;
    origCatId: string;
    startWorld: Point2D;
    origWorldPos: Point2D;
    currentWorldPos: Point2D;
    hoverCatId: string | null;
    moved: boolean;
  } | null>(null);

  const sortedCategories = useMemo(
    () => [...board.categories].sort((a, b) => a.order - b.order),
    [board.categories]
  );

  const catMap = useMemo(
    () => Object.fromEntries(sortedCategories.map((c) => [c.id, c])),
    [sortedCategories]
  );

  const visibleTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return board.tasks;
    return board.tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.notes.toLowerCase().includes(q) ||
        t.tags.some((tg) => tg.toLowerCase().includes(q))
    );
  }, [board.tasks, searchQuery]);

  // Compute default world positions for all tasks
  const taskPositions = useMemo(() => {
    const byCat: Record<string, BoardTask[]> = {};
    for (const t of visibleTasks) {
      if (!byCat[t.categoryId]) byCat[t.categoryId] = [];
      byCat[t.categoryId].push(t);
    }

    const posMap: Record<string, Point2D> = {};
    for (const cat of sortedCategories) {
      const catPos =
        draggingCat?.catId === cat.id ? draggingCat.currentPos : cat.canvasPos;
      const list = (byCat[cat.id] ?? []).sort((a, b) => a.order - b.order);
      list.forEach((task, idx) => {
        if (draggingTask?.taskId === task.id) {
          posMap[task.id] = draggingTask.currentWorldPos;
        } else {
          const offset =
            task.canvasOffset ??
            computeBubbleOffsetInCircle(idx, list.length, cat.canvasRadius);
          const clamped = clampOffsetToCategory(offset, cat.canvasRadius);
          posMap[task.id] = {
            x: catPos.x + clamped.x,
            y: catPos.y + clamped.y,
          };
        }
      });
    }
    return posMap;
  }, [visibleTasks, sortedCategories, draggingCat, draggingTask]);

  const centerView = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (sortedCategories.length === 0) {
      setViewport({ x: rect.width / 2, y: rect.height / 2, zoom: 0.95 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of sortedCategories) {
      minX = Math.min(minX, c.canvasPos.x - c.canvasRadius);
      maxX = Math.max(maxX, c.canvasPos.x + c.canvasRadius);
      minY = Math.min(minY, c.canvasPos.y - c.canvasRadius - 24);
      maxY = Math.max(maxY, c.canvasPos.y + c.canvasRadius + 24);
    }
    const contentW = Math.max(360, maxX - minX + 120);
    const contentH = Math.max(300, maxY - minY + 120);
    const zoom = Math.min(1.08, Math.max(0.45, Math.min(rect.width / contentW, rect.height / contentH)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setViewport({
      x: rect.width / 2 - cx * zoom,
      y: rect.height / 2 - cy * zoom,
      zoom,
    });
  }, [sortedCategories]);

  useEffect(() => {
    centerView();
    // Center on initial mount only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      };
    },
    [viewport]
  );

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.09 : 0.91;
    const nextZoom = Math.min(1.85, Math.max(0.35, viewport.zoom * factor));
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const worldX = (mx - viewport.x) / viewport.zoom;
    const worldY = (my - viewport.y) / viewport.zoom;
    setViewport({
      zoom: nextZoom,
      x: mx - worldX * nextZoom,
      y: my - worldY * nextZoom,
    });
  };

  const handleBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setPanState({
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: viewport.x,
      origY: viewport.y,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panState) {
      setViewport((v) => ({
        ...v,
        x: panState.origX + (e.clientX - panState.startClientX),
        y: panState.origY + (e.clientY - panState.startClientY),
      }));
      return;
    }

    if (draggingCat) {
      const world = clientToWorld(e.clientX, e.clientY);
      const dx = world.x - draggingCat.startWorld.x;
      const dy = world.y - draggingCat.startWorld.y;
      setDraggingCat((prev) =>
        prev
          ? {
              ...prev,
              currentPos: { x: prev.origPos.x + dx, y: prev.origPos.y + dy },
              moved: prev.moved || Math.hypot(dx, dy) > 4,
            }
          : null
      );
      return;
    }

    if (draggingTask) {
      const world = clientToWorld(e.clientX, e.clientY);
      const dx = world.x - draggingTask.startWorld.x;
      const dy = world.y - draggingTask.startWorld.y;
      const nextWorld = {
        x: draggingTask.origWorldPos.x + dx,
        y: draggingTask.origWorldPos.y + dy,
      };
      // Check which category circle contains nextWorld
      let hoverCatId: string | null = null;
      let bestDist = Infinity;
      for (const c of sortedCategories) {
        const d = Math.hypot(nextWorld.x - c.canvasPos.x, nextWorld.y - c.canvasPos.y);
        if (d <= c.canvasRadius + 30 && d < bestDist) {
          bestDist = d;
          hoverCatId = c.id;
        }
      }
      setDraggingTask((prev) =>
        prev
          ? {
              ...prev,
              currentWorldPos: nextWorld,
              hoverCatId,
              moved: prev.moved || Math.hypot(dx, dy) > 4,
            }
          : null
      );
    }
  };

  const handlePointerUp = () => {
    if (panState) {
      setPanState(null);
    }

    if (draggingCat) {
      if (draggingCat.moved) {
        onUpdateCategory(
          draggingCat.catId,
          {
            canvasPos: {
              x: Math.round(draggingCat.currentPos.x),
              y: Math.round(draggingCat.currentPos.y),
            },
          },
          true
        );
      }
      setDraggingCat(null);
    }

    if (draggingTask) {
      if (draggingTask.moved) {
        const targetCatId = draggingTask.hoverCatId ?? draggingTask.origCatId;
        const targetCat = catMap[targetCatId];
        if (targetCat) {
          const rawOffset = {
            x: draggingTask.currentWorldPos.x - targetCat.canvasPos.x,
            y: draggingTask.currentWorldPos.y - targetCat.canvasPos.y,
          };
          const clamped = clampOffsetToCategory(rawOffset, targetCat.canvasRadius);
          onUpdateTask(
            draggingTask.taskId,
            {
              categoryId: targetCatId,
              canvasOffset: { x: Math.round(clamped.x), y: Math.round(clamped.y) },
            },
            true
          );
        }
      } else {
        onSelectTask(draggingTask.taskId);
      }
      setDraggingTask(null);
    }
  };

  const ringCircumference = 2 * Math.PI * (BUBBLE_RADIUS - 3.5);
  const selectedTaskObj = selectedTaskId
    ? board.tasks.find((t) => t.id === selectedTaskId) ?? null
    : null;
  const focusActive = Boolean(focusMode && selectedTaskObj);

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative flex-1 h-full overflow-hidden select-none bg-slate-50 dark:bg-slate-950 synapsi-canvas-bg cursor-grab active:cursor-grabbing"
      style={{
        backgroundImage:
          'radial-gradient(circle, rgba(148,163,184,0.28) 1px, transparent 1px)',
        backgroundSize: `${Math.max(14, 24 * viewport.zoom)}px ${Math.max(14, 24 * viewport.zoom)}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      {/* Transformed Infinite World Layer */}
      <div
        className="absolute top-0 left-0 origin-top-left will-change-transform"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        }}
      >
        {/* Category Circles */}
        {sortedCategories.map((cat) => {
          const pos =
            draggingCat?.catId === cat.id ? draggingCat.currentPos : cat.canvasPos;
          const catTasks = visibleTasks.filter((t) => t.categoryId === cat.id);
          const doneCount = catTasks.filter((t) => t.progress >= 100).length;
          const avgProgress =
            catTasks.length > 0
              ? Math.round(catTasks.reduce((s, t) => s + t.progress, 0) / catTasks.length)
              : 0;
          const isDropTarget =
            Boolean(draggingTask) &&
            draggingTask?.hoverCatId === cat.id &&
            draggingTask?.origCatId !== cat.id;

          return (
            <div
              key={cat.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (e.button !== 0) return;
                containerRef.current?.setPointerCapture(e.pointerId);
                setDraggingCat({
                  catId: cat.id,
                  startWorld: clientToWorld(e.clientX, e.clientY),
                  origPos: cat.canvasPos,
                  currentPos: cat.canvasPos,
                  moved: false,
                });
              }}
              style={{
                left: pos.x - cat.canvasRadius,
                top: pos.y - cat.canvasRadius,
                width: cat.canvasRadius * 2,
                height: cat.canvasRadius * 2,
                borderColor: cat.color,
                backgroundColor: `${cat.color}${isDropTarget ? '20' : '10'}`,
                opacity: focusActive && selectedTaskObj?.categoryId !== cat.id ? 0.2 : 1,
                transition: 'opacity 220ms ease',
              }}
              className={`absolute rounded-full border-2 transition-colors cursor-move ${
                isDropTarget ? 'border-dashed ring-4 ring-blue-500/20' : ''
              }`}
            >
              {/* Category Header Floating Above Circle */}
              <div
                className="absolute -top-11 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-xs whitespace-nowrap"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: cat.color }}
                />
                <span
                  className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {cat.title}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {doneCount}/{catTasks.length} · {avgProgress}%
                </span>
                <button
                  type="button"
                  onClick={() => onQuickAddTask(cat.id)}
                  className="ml-0.5 p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  title={`Aggiungi task in ${cat.title}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {catTasks.length === 0 && (
                <div className="w-full h-full flex items-center justify-center p-8 text-center pointer-events-none">
                  <span className="text-xs text-slate-400 dark:text-slate-500">
                    Trascina qui una bolla o premi + sopra
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {/* Task Bubbles with SVG Progress Ring */}
        {visibleTasks.map((task) => {
          const cat = catMap[task.categoryId];
          const pos = taskPositions[task.id];
          if (!pos || !cat) return null;

          const isSelected = selectedTaskId === task.id;
          const isDraggingThis = draggingTask?.taskId === task.id;
          const ringColor = task.progress >= 100 ? '#059669' : cat.color;
          const dashOffset = ringCircumference * (1 - Math.min(100, Math.max(0, task.progress)) / 100);
          const dueState = getDueDateState(task.dueDate, task.progress);
          const prio = PRIORITY_META[task.priority];

          return (
            <div
              key={task.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (e.button !== 0) return;
                containerRef.current?.setPointerCapture(e.pointerId);
                setDraggingTask({
                  taskId: task.id,
                  origCatId: task.categoryId,
                  startWorld: clientToWorld(e.clientX, e.clientY),
                  origWorldPos: pos,
                  currentWorldPos: pos,
                  hoverCatId: task.categoryId,
                  moved: false,
                });
              }}
              style={{
                left: pos.x - BUBBLE_RADIUS,
                top: pos.y - BUBBLE_RADIUS,
                width: BUBBLE_RADIUS * 2,
                height: BUBBLE_RADIUS * 2,
                zIndex: isDraggingThis ? 30 : isSelected ? 20 : 10,
                opacity: focusActive && !isSelected ? 0.16 : 1,
                transition: 'opacity 220ms ease, box-shadow 150ms ease',
              }}
              className={`absolute rounded-full bg-white dark:bg-slate-900 flex flex-col items-center justify-center text-center px-2.5 transition-shadow cursor-grab active:cursor-grabbing ${
                isDraggingThis
                  ? 'shadow-2xl scale-105'
                  : isSelected
                    ? 'shadow-lg ring-3 ring-blue-600/35'
                    : 'shadow-sm hover:shadow-md'
              }`}
              title={`${task.title} (${task.progress}% · Priorità ${prio.label})`}
            >
              {/* Circular SVG Progress Ring */}
              <svg
                width={BUBBLE_RADIUS * 2}
                height={BUBBLE_RADIUS * 2}
                className="absolute inset-0 -rotate-90 pointer-events-none"
              >
                <circle
                  cx={BUBBLE_RADIUS}
                  cy={BUBBLE_RADIUS}
                  r={BUBBLE_RADIUS - 3.5}
                  fill="none"
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={4.5}
                />
                <circle
                  cx={BUBBLE_RADIUS}
                  cy={BUBBLE_RADIUS}
                  r={BUBBLE_RADIUS - 3.5}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>

              {/* Top Indicators (Milestone / Map Sync / Priority) */}
              <div className="flex items-center gap-1 mb-0.5 pointer-events-none">
                {task.isMilestone && (
                  <Diamond className="w-2.5 h-2.5 text-amber-500 fill-amber-400" />
                )}
                {task.linkedNode && (
                  <Link2 className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400" />
                )}
                <span
                  className="text-[9px] font-mono tabular-nums font-semibold"
                  style={{ color: dueState === 'overdue' ? '#DC2626' : ringColor }}
                >
                  {task.progress}%
                </span>
              </div>

              {/* Bubble Title */}
              <div
                className={`text-[11px] font-semibold leading-tight line-clamp-2 pointer-events-none ${
                  task.progress >= 100
                    ? 'line-through text-slate-400 dark:text-slate-500'
                    : 'text-slate-800 dark:text-slate-100'
                }`}
              >
                {task.title}
              </div>

              {/* Quick Toggle Check Button at bottom of bubble */}
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdateTask(task.id, { progress: task.progress >= 100 ? 0 : 100 }, true);
                }}
                className={`mt-1 w-4 h-4 rounded-full flex items-center justify-center border transition-colors ${
                  task.progress >= 100
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-slate-300 dark:border-slate-600 text-transparent hover:border-blue-500'
                }`}
                title="Completa / Riapri task"
              >
                <Check className="w-2.5 h-2.5" strokeWidth={3} />
              </button>
            </div>
          );
        })}
      </div>

      {/* Bottom Floating Canvas Controls */}
      <div
        className="absolute bottom-4 left-4 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-sm"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setViewport((v) => ({ ...v, zoom: Math.max(0.35, v.zoom - 0.12) }))}
          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          title="Riduci zoom"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 w-10 text-center">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setViewport((v) => ({ ...v, zoom: Math.min(1.85, v.zoom + 0.12) }))}
          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          title="Aumenta zoom"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        <button
          type="button"
          onClick={centerView}
          className="px-2 py-0.5 rounded text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
        >
          <Focus className="w-3 h-3" />
          Centra
        </button>
      </div>

      {/* Subtle Canvas Tip */}
      <div className="absolute bottom-4 right-4 z-10 pointer-events-none text-[11px] text-slate-500 dark:text-slate-400 bg-white/80 dark:bg-slate-900/80 px-2.5 py-1 rounded-md border border-slate-200/70 dark:border-slate-800">
        Trascina le bolle tra i cerchi per cambiare categoria · Rotella per zoom
      </div>
    </div>
  );
};
