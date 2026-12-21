import {
  BoardTask,
  PlannerBucket,
  Project,
  TaskBoardData,
  TaskCategory,
  TaskPriority,
} from '../types/mindmap';

export const CATEGORY_COLORS = [
  '#2563EB', // Blu cobalto
  '#0D9488', // Verde petrolio
  '#D97706', // Ambra calda
  '#7C3AED', // Viola indaco
  '#E11D48', // Cremisi
  '#059669', // Smeraldo
  '#0284C7', // Azzurro cielo
  '#EA580C', // Arancio
];

export const PRIORITY_META: Record<
  TaskPriority,
  { label: string; color: string; textClass: string }
> = {
  low: {
    label: 'Bassa',
    color: '#64748B',
    textClass: 'text-slate-500 dark:text-slate-400',
  },
  medium: {
    label: 'Media',
    color: '#2563EB',
    textClass: 'text-blue-600 dark:text-blue-400',
  },
  high: {
    label: 'Alta',
    color: '#D97706',
    textClass: 'text-amber-600 dark:text-amber-400',
  },
  urgent: {
    label: 'Urgente',
    color: '#DC2626',
    textClass: 'text-rose-600 dark:text-rose-400',
  },
};

export const PLANNER_META: Record<
  PlannerBucket,
  { title: string; subtitle: string; accent: string }
> = {
  now: {
    title: 'Ora (Now)',
    subtitle: 'Focus immediato e attività prioritarie di oggi',
    accent: '#2563EB',
  },
  next: {
    title: 'Prossimamente (Next)',
    subtitle: 'In coda per i prossimi giorni della settimana',
    accent: '#0D9488',
  },
  soon: {
    title: 'Più avanti (Soon)',
    subtitle: 'Pianificazione futura e attività in osservazione',
    accent: '#64748B',
  },
};

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso(): string {
  return formatIsoDate(new Date());
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + days);
  return formatIsoDate(dt);
}

export function diffDaysIso(startIso: string, endIso: string): number {
  const a = parseIsoDate(startIso);
  const b = parseIsoDate(endIso);
  return Math.round((b.getTime() - a.getTime()) / (24 * 3600 * 1000));
}

export function formatShortDateIt(iso: string): string {
  try {
    return new Intl.DateTimeFormat('it-IT', {
      day: 'numeric',
      month: 'short',
    }).format(parseIsoDate(iso));
  } catch {
    return iso;
  }
}

export function getDueDateState(
  dueDate: string,
  progress: number
): 'done' | 'overdue' | 'soon' | 'normal' {
  if (progress >= 100) return 'done';
  const diff = diffDaysIso(getTodayIso(), dueDate);
  if (diff < 0) return 'overdue';
  if (diff <= 2) return 'soon';
  return 'normal';
}

export function computeBubbleOffsetInCircle(index: number, total: number, radius: number) {
  if (total <= 1) return { x: 0, y: 8 };
  const ringR = Math.min(radius * 0.54, 58 + Math.min(total, 6) * 8);
  const angle = -Math.PI / 2 + (index / total) * Math.PI * 2;
  return {
    x: Math.round(Math.cos(angle) * ringR),
    y: Math.round(Math.sin(angle) * ringR) + 10,
  };
}

export function createDefaultTaskBoardData(
  categoryNames: string[] = ['Da Pianificare', 'In Corso', 'Completati']
): TaskBoardData {
  const categories: TaskCategory[] = categoryNames.map((title, idx) => ({
    id: `cat_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
    order: idx,
    canvasPos: {
      x: (idx - (categoryNames.length - 1) / 2) * 390,
      y: idx % 2 === 0 ? -15 : 25,
    },
    canvasRadius: 165,
  }));

  return {
    activeSubView: 'canvas',
    categories,
    tasks: [],
  };
}

/**
 * Ensures any Project (including legacy mindmap/taskboard records saved in IndexedDB before
 * the AYOA Project Management update) has a valid TaskBoardData structure ready to use.
 */
export function ensureTaskBoardData(project: Project): TaskBoardData {
  if (project.taskBoard && Array.isArray(project.taskBoard.categories)) {
    return {
      activeSubView: project.taskBoard.activeSubView ?? 'canvas',
      categories: project.taskBoard.categories,
      tasks: Array.isArray(project.taskBoard.tasks) ? project.taskBoard.tasks : [],
    };
  }

  const today = getTodayIso();
  const catTodo: TaskCategory = {
    id: `${project.id}_cat_todo`,
    title: 'Da Iniziare',
    color: '#2563EB',
    order: 0,
    canvasPos: { x: -390, y: 0 },
    canvasRadius: 165,
  };
  const catDoing: TaskCategory = {
    id: `${project.id}_cat_doing`,
    title: 'In Corso',
    color: '#D97706',
    order: 1,
    canvasPos: { x: 0, y: 0 },
    canvasRadius: 165,
  };
  const catDone: TaskCategory = {
    id: `${project.id}_cat_done`,
    title: 'Completati',
    color: '#059669',
    order: 2,
    canvasPos: { x: 390, y: 0 },
    canvasRadius: 165,
  };

  const nodeItems = Object.values(project.nodes)
    .filter((n) => n.id !== project.rootId)
    .sort((a, b) => a.order - b.order);

  const countByCat: Record<string, number> = {};
  const tasks: BoardTask[] = nodeItems.map((node, idx) => {
    const categoryId =
      node.progress >= 100
        ? catDone.id
        : node.progress > 0
          ? catDoing.id
          : catTodo.id;
    const catIdx = countByCat[categoryId] ?? 0;
    countByCat[categoryId] = catIdx + 1;

    const startOffset = idx * 2 - 3;
    return {
      id: `task_${node.id}`,
      categoryId,
      title: node.text,
      notes: node.notes || '',
      progress: node.progress,
      priority: node.progress > 0 && node.progress < 100 ? 'high' : 'medium',
      startDate: addDaysIso(today, startOffset),
      dueDate: addDaysIso(today, startOffset + 4),
      tags: [],
      checklist: [],
      plannerBucket:
        node.progress > 0 && node.progress < 100
          ? 'now'
          : node.progress === 0
            ? 'next'
            : 'soon',
      order: catIdx,
      canvasOffset: computeBubbleOffsetInCircle(catIdx, Math.max(3, nodeItems.length / 2), 165),
    };
  });

  return {
    activeSubView: 'canvas',
    categories: [catTodo, catDoing, catDone],
    tasks,
  };
}

/**
 * Bidirectional sync helper:
 * When `updatedProject` is saved, propagates any changes on:
 * 1) MindNodes with `linkedTask` -> updates matching BoardTask (title, notes, progress) in target TaskBoard project
 * 2) BoardTasks with `linkedNode` -> updates matching MindNode (text, notes, progress) in target MindMap project
 * Returns the full updated projects array plus the list of secondary projects that also need IndexedDB persistence.
 */
export function applyBidirectionalSync(
  allProjects: Project[],
  updatedProject: Project
): { nextProjects: Project[]; dirtySecondaryProjects: Project[] } {
  const byId = new Map<string, Project>();
  for (const p of allProjects) {
    byId.set(p.id, p.id === updatedProject.id ? updatedProject : p);
  }
  if (!byId.has(updatedProject.id)) {
    byId.set(updatedProject.id, updatedProject);
  }

  const dirtyIds = new Set<string>();

  // Direction A: Mind Map Node -> Linked Task in Task Board
  for (const node of Object.values(updatedProject.nodes)) {
    if (!node.linkedTask) continue;
    const { projectId: targetProjId, taskId } = node.linkedTask;
    const targetProj = byId.get(targetProjId);
    if (!targetProj || targetProj.isTrashed || !targetProj.taskBoard) continue;

    const idx = targetProj.taskBoard.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) continue;
    const curTask = targetProj.taskBoard.tasks[idx];

    if (
      curTask.title !== node.text ||
      curTask.notes !== node.notes ||
      curTask.progress !== node.progress
    ) {
      const nextTasks = [...targetProj.taskBoard.tasks];
      nextTasks[idx] = {
        ...curTask,
        title: node.text,
        notes: node.notes,
        progress: node.progress,
      };
      byId.set(targetProjId, {
        ...targetProj,
        updatedAt: Date.now(),
        taskBoard: {
          ...targetProj.taskBoard,
          tasks: nextTasks,
        },
      });
      dirtyIds.add(targetProjId);
    }
  }

  // Direction B: Task Board Task -> Linked Node in Mind Map
  if (updatedProject.taskBoard) {
    for (const task of updatedProject.taskBoard.tasks) {
      if (!task.linkedNode) continue;
      const { projectId: targetProjId, nodeId } = task.linkedNode;
      const targetProj = byId.get(targetProjId);
      if (!targetProj || targetProj.isTrashed) continue;
      const curNode = targetProj.nodes[nodeId];
      if (!curNode) continue;

      if (
        curNode.text !== task.title ||
        curNode.notes !== task.notes ||
        curNode.progress !== task.progress
      ) {
        byId.set(targetProjId, {
          ...targetProj,
          updatedAt: Date.now(),
          nodes: {
            ...targetProj.nodes,
            [nodeId]: {
              ...curNode,
              text: task.title,
              notes: task.notes,
              progress: task.progress,
            },
          },
        });
        dirtyIds.add(targetProjId);
      }
    }
  }

  const nextProjects = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  const dirtySecondaryProjects = Array.from(dirtyIds)
    .filter((id) => id !== updatedProject.id)
    .map((id) => byId.get(id)!)
    .filter(Boolean);

  return { nextProjects, dirtySecondaryProjects };
}
