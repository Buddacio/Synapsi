import React, { useEffect, useState } from 'react';
import {
  CircleDot,
  FolderPlus,
  GanttChart,
  Kanban,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  BoardTask,
  Project,
  TaskBoardData,
  TaskBoardSubView,
  TaskCategory,
} from '../types/mindmap';
import { createId } from '../db/storage';
import {
  addDaysIso,
  CATEGORY_COLORS,
  computeBubbleOffsetInCircle,
  getTodayIso,
} from '../utils/taskBoardHelpers';
import { TaskBubbleCanvas } from './TaskBubbleCanvas';
import { TaskKanbanView } from './TaskKanbanView';
import { TaskGanttView } from './TaskGanttView';
import { TaskInspector } from './TaskInspector';

interface TaskBoardViewProps {
  board: TaskBoardData;
  allProjects: Project[];
  selectedTaskId: string | null;
  inspectorOpen: boolean;
  focusMode?: boolean;
  onSelectTask: (taskId: string | null) => void;
  onToggleInspector: (open: boolean) => void;
  onChangeBoard: (updater: (prev: TaskBoardData) => TaskBoardData, commitHistory?: boolean) => void;
  onOpenLinkedProject?: (projectId: string, nodeId?: string) => void;
  onUnlinkTaskNode?: (taskId: string) => void;
}

const SUB_VIEWS: {
  id: TaskBoardSubView;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'canvas', label: 'Vista Canvas', desc: 'Categorie a cerchi e bolle trascinabili', icon: CircleDot },
  { id: 'kanban', label: 'Vista Kanban', desc: 'Colonne trascinabili con card e checklist', icon: Kanban },
  { id: 'gantt', label: 'Vista Gantt', desc: 'Timeline interattiva con barre e milestone', icon: GanttChart },
];

export const TaskBoardView: React.FC<TaskBoardViewProps> = ({
  board,
  allProjects,
  selectedTaskId,
  inspectorOpen,
  focusMode,
  onSelectTask,
  onToggleInspector,
  onChangeBoard,
  onOpenLinkedProject,
  onUnlinkTaskNode,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  // Auto-select first task if current selection disappeared
  useEffect(() => {
    if (selectedTaskId && !board.tasks.some((t) => t.id === selectedTaskId)) {
      onSelectTask(board.tasks[0]?.id ?? null);
    }
  }, [board.tasks, selectedTaskId, onSelectTask]);

  const handleSelectSubView = (subView: TaskBoardSubView) => {
    onChangeBoard((prev) => ({ ...prev, activeSubView: subView }), false);
  };

  const handleUpdateTask = (
    taskId: string,
    patch: Partial<BoardTask>,
    commitHistory = true
  ) => {
    onChangeBoard(
      (prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
      }),
      commitHistory
    );
  };

  const handleAddTaskInCategory = (categoryId: string, title = 'Nuovo task') => {
    const targetCat = board.categories.find((c) => c.id === categoryId) ?? board.categories[0];
    if (!targetCat) return;
    const catTasks = board.tasks.filter((t) => t.categoryId === targetCat.id);
    const today = getTodayIso();
    const newId = createId('task');
    const newTask: BoardTask = {
      id: newId,
      categoryId: targetCat.id,
      title,
      notes: '',
      progress: 0,
      priority: 'medium',
      startDate: today,
      dueDate: addDaysIso(today, 4),
      tags: [],
      checklist: [],
      plannerBucket: 'next',
      order: catTasks.length,
      canvasOffset: computeBubbleOffsetInCircle(
        catTasks.length,
        Math.max(3, catTasks.length + 1),
        targetCat.canvasRadius
      ),
    };
    onChangeBoard(
      (prev) => ({
        ...prev,
        tasks: [...prev.tasks, newTask],
      }),
      true
    );
    onSelectTask(newId);
    onToggleInspector(true);
  };

  const handleDeleteTask = (taskId: string) => {
    const task = board.tasks.find((t) => t.id === taskId);
    if (task?.linkedNode && onUnlinkTaskNode) {
      onUnlinkTaskNode(taskId);
    }
    onChangeBoard(
      (prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== taskId),
      }),
      true
    );
    onSelectTask(null);
  };

  const handleUpdateCategory = (
    catId: string,
    patch: Partial<TaskCategory>,
    commitHistory = true
  ) => {
    onChangeBoard(
      (prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === catId ? { ...c, ...patch } : c)),
      }),
      commitHistory
    );
  };

  const handleAddCategory = () => {
    onChangeBoard((prev) => {
      const idx = prev.categories.length;
      const maxX = prev.categories.reduce(
        (m, c) => Math.max(m, c.canvasPos.x),
        -380
      );
      const newCat: TaskCategory = {
        id: createId('cat'),
        title: `Categoria ${idx + 1}`,
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
        order: idx,
        canvasPos: {
          x: prev.categories.length === 0 ? 0 : maxX + 390,
          y: idx % 2 === 0 ? -15 : 20,
        },
        canvasRadius: 165,
      };
      return {
        ...prev,
        categories: [...prev.categories, newCat],
      };
    }, true);
  };

  const handleReorderCategories = (sourceCatId: string, targetCatId: string) => {
    onChangeBoard((prev) => {
      const sorted = [...prev.categories].sort((a, b) => a.order - b.order);
      const srcIdx = sorted.findIndex((c) => c.id === sourceCatId);
      const tgtIdx = sorted.findIndex((c) => c.id === targetCatId);
      if (srcIdx < 0 || tgtIdx < 0 || srcIdx === tgtIdx) return prev;
      const [moved] = sorted.splice(srcIdx, 1);
      sorted.splice(tgtIdx, 0, moved);
      return {
        ...prev,
        categories: sorted.map((c, idx) => ({ ...c, order: idx })),
      };
    }, true);
  };

  const handleDeleteCategory = (catId: string) => {
    onChangeBoard((prev) => {
      if (prev.categories.length <= 1) return prev;
      const remaining = prev.categories
        .filter((c) => c.id !== catId)
        .sort((a, b) => a.order - b.order)
        .map((c, idx) => ({ ...c, order: idx }));
      const fallbackCatId = remaining[0].id;
      const reassignedTasks = prev.tasks.map((t) =>
        t.categoryId === catId ? { ...t, categoryId: fallbackCatId } : t
      );
      return {
        ...prev,
        categories: remaining,
        tasks: reassignedTasks,
      };
    }, true);
  };

  const selectedTask = selectedTaskId
    ? board.tasks.find((t) => t.id === selectedTaskId) ?? null
    : null;
  const completedCount = board.tasks.filter((t) => t.progress >= 100).length;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
      {/* Task Board Secondary Switcher Bar: Canvas | Kanban | Gantt */}
      <div className="h-11 px-4 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70 flex items-center justify-between gap-4 shrink-0 z-10">
        <div className="flex items-center gap-3">
          <div className="flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {SUB_VIEWS.map((view) => {
              const Icon = view.icon;
              const active = board.activeSubView === view.id;
              return (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => handleSelectSubView(view.id)}
                  title={view.desc}
                  className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {view.label}
                </button>
              );
            })}
          </div>

          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 hidden md:inline">
            {completedCount}/{board.tasks.length} completati
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Quick Search Filter */}
          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtra task o #tag..."
              className="w-full pl-8 pr-6 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/25"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleAddCategory}
            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Categoria
          </button>

          <button
            type="button"
            onClick={() => {
              const firstCat = [...board.categories].sort((a, b) => a.order - b.order)[0];
              if (firstCat) handleAddTaskInCategory(firstCat.id, 'Nuovo task');
            }}
            className="px-3 py-1 rounded-md bg-blue-600 text-white hover:bg-blue-700 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuovo Task
          </button>
        </div>
      </div>

      {/* Active Sub-View + Docked Task Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {board.activeSubView === 'canvas' && (
          <TaskBubbleCanvas
            board={board}
            selectedTaskId={selectedTaskId}
            searchQuery={searchQuery}
            focusMode={focusMode}
            onSelectTask={(id) => {
              onSelectTask(id);
              onToggleInspector(true);
            }}
            onUpdateTask={handleUpdateTask}
            onUpdateCategory={handleUpdateCategory}
            onQuickAddTask={(catId) => handleAddTaskInCategory(catId, 'Nuovo task')}
          />
        )}

        {board.activeSubView === 'kanban' && (
          <TaskKanbanView
            board={board}
            selectedTaskId={selectedTaskId}
            searchQuery={searchQuery}
            onSelectTask={(id) => {
              onSelectTask(id);
              onToggleInspector(true);
            }}
            onUpdateTask={handleUpdateTask}
            onAddTaskInCategory={handleAddTaskInCategory}
            onUpdateCategory={handleUpdateCategory}
            onReorderCategories={handleReorderCategories}
            onDeleteCategory={handleDeleteCategory}
            onAddCategory={handleAddCategory}
          />
        )}

        {board.activeSubView === 'gantt' && (
          <TaskGanttView
            board={board}
            selectedTaskId={selectedTaskId}
            searchQuery={searchQuery}
            onSelectTask={(id) => {
              onSelectTask(id);
              onToggleInspector(true);
            }}
            onUpdateTask={handleUpdateTask}
            onQuickAddTask={(catId) => handleAddTaskInCategory(catId, 'Nuovo task')}
          />
        )}

        {inspectorOpen && (
          <TaskInspector
            task={selectedTask}
            categories={board.categories}
            allProjects={allProjects}
            onUpdateTask={handleUpdateTask}
            onDeleteTask={handleDeleteTask}
            onOpenLinkedProject={onOpenLinkedProject}
            onUnlinkTaskNode={onUnlinkTaskNode}
            onClose={() => onToggleInspector(false)}
          />
        )}
      </div>
    </div>
  );
};
