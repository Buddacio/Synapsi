import { useCallback, useEffect, useState } from 'react';
import {
  AppSettings,
  BoardTask,
  MapViewMode,
  MindNode,
  PlannerBucket,
  Project,
  ProjectType,
  TaskPriority,
} from './types/mindmap';
import {
  buildSeedProjects,
  clonePdfBlobInDb,
  createId,
  createNewProject,
  DEFAULT_SETTINGS,
  deleteProjectPermanently,
  initializeStorage,
  saveProjectToDb,
  saveSettingsToDb,
} from './db/storage';
import {
  addDaysIso,
  applyBidirectionalSync,
  computeBubbleOffsetInCircle,
  ensureTaskBoardData,
  getTodayIso,
} from './utils/taskBoardHelpers';
import { Dashboard } from './components/Dashboard';
import { EditorWorkspace } from './components/EditorWorkspace';
import { BackupModal } from './components/BackupModal';
import { AiMapPromptModal, DocumentImportModal } from './components/AiDashboardModals';
import { OfflineIndicator } from './components/PWAInstallButton';
import { usePomodoroTimer } from './components/PomodoroTimer';

interface ActiveEditorTarget {
  projectId: string;
  nodeId?: string;
  taskId?: string;
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [activeTarget, setActiveTarget] = useState<ActiveEditorTarget | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [aiPromptModalOpen, setAiPromptModalOpen] = useState(false);
  const [importDocModalOpen, setImportDocModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const pomodoro = usePomodoroTimer();

  useEffect(() => {
    let active = true;
    initializeStorage().then(({ projects: loadedProjects, settings: loadedSettings }) => {
      if (!active) return;
      setProjects(loadedProjects);
      setSettings(loadedSettings);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Synchronize light/dark theme, soothing tint preset, and Neuro-Settings typography on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    root.dataset.a11yFont = settings.accessibilityFont ?? 'standard';
    root.dataset.tint =
      settings.theme === 'dark' ? 'dark' : settings.tintPreset ?? 'default';
    root.style.setProperty('--a11y-letter-spacing', `${settings.letterSpacing ?? 0}em`);
    root.style.setProperty('--a11y-line-height', `${settings.lineHeight ?? 1.5}`);
  }, [
    settings.theme,
    settings.accessibilityFont,
    settings.tintPreset,
    settings.letterSpacing,
    settings.lineHeight,
  ]);

  // Save project AND run real-time bidirectional Map <-> Task synchronization
  const handleSaveProject = useCallback((updated: Project) => {
    setProjects((prev) => {
      const { nextProjects, dirtySecondaryProjects } = applyBidirectionalSync(prev, updated);
      void saveProjectToDb(updated);
      dirtySecondaryProjects.forEach((sec) => void saveProjectToDb(sec));
      return nextProjects;
    });
  }, []);

  const handleNavigateToProject = useCallback(
    (opts: {
      projectId: string;
      nodeId?: string;
      taskId?: string;
      forceView?: MapViewMode;
    }) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== opts.projectId) return p;
          let nextView: MapViewMode | null = opts.forceView ?? null;
          if (!nextView && opts.nodeId && (p.activeView === 'kanban' || p.activeView === 'whiteboard')) {
            nextView = settings.defaultView;
          }
          if (!nextView || nextView === p.activeView) return p;
          const next = { ...p, activeView: nextView, updatedAt: Date.now() };
          void saveProjectToDb(next);
          return next;
        })
      );
      setActiveTarget({
        projectId: opts.projectId,
        nodeId: opts.nodeId,
        taskId: opts.taskId,
      });
    },
    [settings.defaultView]
  );

  // Convert any Mind Map node into a synchronized Task inside an existing or new Task Board
  const handleConvertNodeToTask = useCallback(
    (
      sourceProjectId: string,
      node: MindNode,
      payload: {
        targetBoardId: string | 'NEW_BOARD';
        newBoardTitle?: string;
        categoryId?: string;
        priority: TaskPriority;
        startDate: string;
        dueDate: string;
        plannerBucket: PlannerBucket;
      }
    ): { boardProjectId: string; boardTitle: string; taskId: string } => {
      const newTaskId = createId('task');
      let resultBoardId = payload.targetBoardId;
      let resultBoardTitle = payload.newBoardTitle || 'Nuova Task Board';

      if (payload.targetBoardId === 'NEW_BOARD') {
        const createdBoard = createNewProject({
          title: resultBoardTitle,
          type: 'taskboard',
          initialView: 'kanban',
        });
        const boardData = ensureTaskBoardData(createdBoard);
        const firstCat = boardData.categories[0];
        const newTask: BoardTask = {
          id: newTaskId,
          categoryId: firstCat.id,
          title: node.text,
          notes: node.notes || '',
          progress: node.progress,
          priority: payload.priority,
          startDate: payload.startDate,
          dueDate: payload.dueDate,
          tags: [],
          checklist: [],
          plannerBucket: payload.plannerBucket,
          order: 0,
          canvasOffset: { x: 0, y: 12 },
          linkedNode: { projectId: sourceProjectId, nodeId: node.id },
        };
        const finalizedBoard: Project = {
          ...createdBoard,
          taskBoard: {
            ...boardData,
            tasks: [newTask],
          },
        };
        resultBoardId = finalizedBoard.id;
        resultBoardTitle = finalizedBoard.title;

        setProjects((prev) => {
          const next = [
            finalizedBoard,
            ...prev.map((p) => {
              if (p.id !== sourceProjectId || !p.nodes[node.id]) return p;
              const updatedMap: Project = {
                ...p,
                updatedAt: Date.now(),
                nodes: {
                  ...p.nodes,
                  [node.id]: {
                    ...p.nodes[node.id],
                    linkedTask: { projectId: finalizedBoard.id, taskId: newTaskId },
                  },
                },
              };
              void saveProjectToDb(updatedMap);
              return updatedMap;
            }),
          ];
          void saveProjectToDb(finalizedBoard);
          return next.sort((a, b) => b.updatedAt - a.updatedAt);
        });
      } else {
        setProjects((prev) => {
          const targetBoard = prev.find((p) => p.id === payload.targetBoardId);
          if (!targetBoard) return prev;
          resultBoardTitle = targetBoard.title;
          const boardData = ensureTaskBoardData(targetBoard);
          const targetCat =
            boardData.categories.find((c) => c.id === payload.categoryId) ??
            boardData.categories[0];
          const catTasks = boardData.tasks.filter((t) => t.categoryId === targetCat.id);
          const newTask: BoardTask = {
            id: newTaskId,
            categoryId: targetCat.id,
            title: node.text,
            notes: node.notes || '',
            progress: node.progress,
            priority: payload.priority,
            startDate: payload.startDate,
            dueDate: payload.dueDate,
            tags: [],
            checklist: [],
            plannerBucket: payload.plannerBucket,
            order: catTasks.length,
            canvasOffset: computeBubbleOffsetInCircle(
              catTasks.length,
              Math.max(3, catTasks.length + 1),
              targetCat.canvasRadius
            ),
            linkedNode: { projectId: sourceProjectId, nodeId: node.id },
          };

          const updatedBoard: Project = {
            ...targetBoard,
            updatedAt: Date.now(),
            taskBoard: {
              ...boardData,
              tasks: [...boardData.tasks, newTask],
            },
          };
          void saveProjectToDb(updatedBoard);

          return prev
            .map((p) => {
              if (p.id === updatedBoard.id) return updatedBoard;
              if (p.id === sourceProjectId && p.nodes[node.id]) {
                const updatedMap: Project = {
                  ...p,
                  updatedAt: Date.now(),
                  nodes: {
                    ...p.nodes,
                    [node.id]: {
                      ...p.nodes[node.id],
                      linkedTask: { projectId: updatedBoard.id, taskId: newTaskId },
                    },
                  },
                };
                void saveProjectToDb(updatedMap);
                return updatedMap;
              }
              return p;
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
        });

        const existing = projects.find((p) => p.id === payload.targetBoardId);
        if (existing) resultBoardTitle = existing.title;
      }

      return {
        boardProjectId: resultBoardId,
        boardTitle: resultBoardTitle,
        taskId: newTaskId,
      };
    },
    [projects]
  );

  const handleUnlinkNodeAndTask = useCallback(
    (mapProjectId: string, nodeId: string, boardProjectId: string, taskId: string) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id === mapProjectId && p.nodes[nodeId]) {
            const updated: Project = {
              ...p,
              updatedAt: Date.now(),
              nodes: {
                ...p.nodes,
                [nodeId]: { ...p.nodes[nodeId], linkedTask: undefined },
              },
            };
            void saveProjectToDb(updated);
            return updated;
          }
          if (p.id === boardProjectId && p.taskBoard) {
            const updated: Project = {
              ...p,
              updatedAt: Date.now(),
              taskBoard: {
                ...p.taskBoard,
                tasks: p.taskBoard.tasks.map((t) =>
                  t.id === taskId ? { ...t, linkedNode: undefined } : t
                ),
              },
            };
            void saveProjectToDb(updated);
            return updated;
          }
          return p;
        })
      );
    },
    []
  );

  // Update any task directly from "Il mio Planner" (with automatic Mind Map sync!)
  const handleUpdatePlannerTask = useCallback(
    (projectId: string, taskId: string, patch: Partial<BoardTask>) => {
      setProjects((prev) => {
        const target = prev.find((p) => p.id === projectId);
        if (!target || !target.taskBoard) return prev;
        const updatedBoard: Project = {
          ...target,
          updatedAt: Date.now(),
          taskBoard: {
            ...target.taskBoard,
            tasks: target.taskBoard.tasks.map((t) =>
              t.id === taskId ? { ...t, ...patch } : t
            ),
          },
        };
        const { nextProjects, dirtySecondaryProjects } = applyBidirectionalSync(
          prev,
          updatedBoard
        );
        void saveProjectToDb(updatedBoard);
        dirtySecondaryProjects.forEach((sec) => void saveProjectToDb(sec));
        return nextProjects;
      });
    },
    []
  );

  // Quick-add a task directly inside "Il mio Planner" (Now / Next / Soon)
  const handleQuickCreatePlannerTask = useCallback(
    (targetBoardId: string | null, bucket: PlannerBucket, title: string) => {
      const today = getTodayIso();
      setProjects((prev) => {
        const existingBoard = targetBoardId
          ? prev.find((p) => p.id === targetBoardId && !p.isTrashed)
          : prev.find((p) => p.type === 'taskboard' && !p.isTrashed);

        if (existingBoard) {
          const boardData = ensureTaskBoardData(existingBoard);
          const firstCat = [...boardData.categories].sort((a, b) => a.order - b.order)[0];
          const catTasks = boardData.tasks.filter((t) => t.categoryId === firstCat.id);
          const newTask: BoardTask = {
            id: createId('task'),
            categoryId: firstCat.id,
            title,
            notes: '',
            progress: 0,
            priority: bucket === 'now' ? 'high' : 'medium',
            startDate: today,
            dueDate: addDaysIso(today, bucket === 'now' ? 2 : bucket === 'next' ? 5 : 10),
            tags: [],
            checklist: [],
            plannerBucket: bucket,
            order: catTasks.length,
            canvasOffset: computeBubbleOffsetInCircle(
              catTasks.length,
              Math.max(3, catTasks.length + 1),
              firstCat.canvasRadius
            ),
          };
          const updated: Project = {
            ...existingBoard,
            updatedAt: Date.now(),
            taskBoard: {
              ...boardData,
              tasks: [...boardData.tasks, newTask],
            },
          };
          void saveProjectToDb(updated);
          return prev
            .map((p) => (p.id === updated.id ? updated : p))
            .sort((a, b) => b.updatedAt - a.updatedAt);
        }

        // If no Task Board exists yet, create a personal board automatically
        const created = createNewProject({
          title: 'Attività Personali',
          type: 'taskboard',
          initialView: 'kanban',
        });
        const boardData = ensureTaskBoardData(created);
        const firstCat = boardData.categories[0];
        const newTask: BoardTask = {
          id: createId('task'),
          categoryId: firstCat.id,
          title,
          notes: '',
          progress: 0,
          priority: bucket === 'now' ? 'high' : 'medium',
          startDate: today,
          dueDate: addDaysIso(today, 3),
          tags: [],
          checklist: [],
          plannerBucket: bucket,
          order: 0,
          canvasOffset: { x: 0, y: 12 },
        };
        const finalized: Project = {
          ...created,
          taskBoard: { ...boardData, tasks: [newTask] },
        };
        void saveProjectToDb(finalized);
        return [finalized, ...prev];
      });
    },
    []
  );

  const handleCreateProject = useCallback(
    (opts: {
      title: string;
      type: ProjectType;
      initialView?: MapViewMode;
      template?: 'blank' | 'strategy' | 'study';
    }) => {
      const created = createNewProject(opts);
      setProjects((prev) => [created, ...prev]);
      void saveProjectToDb(created);
      setActiveTarget({ projectId: created.id });
    },
    []
  );

  const handleInsertAndOpenProject = useCallback((project: Project) => {
    setProjects((prev) => [project, ...prev]);
    void saveProjectToDb(project);
    setActiveTarget({ projectId: project.id });
  }, []);

  const handleToggleFavorite = useCallback((projectId: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updated = { ...p, isFavorite: !p.isFavorite, updatedAt: Date.now() };
        void saveProjectToDb(updated);
        return updated;
      })
    );
  }, []);

  const handleDuplicateProject = useCallback((projectId: string) => {
    setProjects((prev) => {
      const target = prev.find((p) => p.id === projectId);
      if (!target) return prev;
      const now = Date.now();
      const copy: Project = {
        ...structuredClone(target),
        id: createId('proj'),
        title: `${target.title} (Copia)`,
        isFavorite: false,
        isTrashed: false,
        createdAt: now,
        updatedAt: now,
      };
      void saveProjectToDb(copy);
      if (target.type === 'pdf_form') {
        void clonePdfBlobInDb(target.id, copy.id);
      }
      return [copy, ...prev];
    });
  }, []);

  const handleMoveToTrash = useCallback((projectId: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updated = { ...p, isTrashed: true, trashedAt: Date.now() };
        void saveProjectToDb(updated);
        return updated;
      })
    );
    setActiveTarget((curr) => (curr?.projectId === projectId ? null : curr));
  }, []);

  const handleRestoreFromTrash = useCallback((projectId: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updated = { ...p, isTrashed: false, trashedAt: undefined, updatedAt: Date.now() };
        void saveProjectToDb(updated);
        return updated;
      })
    );
  }, []);

  const handleDeletePermanently = useCallback((projectId: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    void deleteProjectPermanently(projectId);
  }, []);

  const handleEmptyTrash = useCallback(() => {
    setProjects((prev) => {
      const trashed = prev.filter((p) => p.isTrashed);
      trashed.forEach((p) => void deleteProjectPermanently(p.id));
      return prev.filter((p) => !p.isTrashed);
    });
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = { ...prev, ...patch, id: 'default' };
      void saveSettingsToDb(next);
      return next;
    });
  }, []);

  const handleRestoreDemoProjects = useCallback(() => {
    const seeds = buildSeedProjects().map((p) => ({
      ...p,
      id: createId('proj'),
      updatedAt: Date.now(),
    }));
    seeds.forEach((p) => void saveProjectToDb(p));
    setProjects((prev) => [...seeds, ...prev]);
  }, []);

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400">
        <div className="text-sm font-medium">Caricamento archivio locale Synapsi...</div>
      </div>
    );
  }

  const activeProject = activeTarget
    ? projects.find((p) => p.id === activeTarget.projectId && !p.isTrashed) ?? null
    : null;

  return (
    <>
      {activeProject ? (
        <EditorWorkspace
          project={activeProject}
          allProjects={projects}
          settings={settings}
          pomodoro={pomodoro}
          initialSelectedNodeId={activeTarget?.nodeId}
          initialSelectedTaskId={activeTarget?.taskId}
          onSaveProject={handleSaveProject}
          onUpdateSettings={handleUpdateSettings}
          onConvertNodeToTask={handleConvertNodeToTask}
          onUnlinkNodeAndTask={handleUnlinkNodeAndTask}
          onNavigateToProject={handleNavigateToProject}
          onBackToDashboard={() => setActiveTarget(null)}
        />
      ) : (
        <Dashboard
          projects={projects}
          settings={settings}
          pomodoro={pomodoro}
          onOpenProject={(id) => setActiveTarget({ projectId: id })}
          onCreateProject={handleCreateProject}
          onToggleFavorite={handleToggleFavorite}
          onDuplicateProject={handleDuplicateProject}
          onMoveToTrash={handleMoveToTrash}
          onRestoreFromTrash={handleRestoreFromTrash}
          onDeletePermanently={handleDeletePermanently}
          onEmptyTrash={handleEmptyTrash}
          onUpdateSettings={handleUpdateSettings}
          onOpenBackupModal={() => setBackupModalOpen(true)}
          onOpenAiPromptModal={() => setAiPromptModalOpen(true)}
          onOpenImportDocModal={() => setImportDocModalOpen(true)}
          onRestoreDemoProjects={handleRestoreDemoProjects}
          onUpdatePlannerTask={handleUpdatePlannerTask}
          onQuickCreatePlannerTask={handleQuickCreatePlannerTask}
          onOpenProjectAtTask={(projectId, taskId) =>
            handleNavigateToProject({ projectId, taskId, forceView: 'kanban' })
          }
          onOpenProjectAtNode={(projectId, nodeId) =>
            handleNavigateToProject({ projectId, nodeId })
          }
        />
      )}

      <BackupModal
        open={backupModalOpen}
        projectCount={projects.filter((p) => !p.isTrashed).length}
        onClose={() => setBackupModalOpen(false)}
        onImported={(importedProjects, importedSettings) => {
          setProjects(importedProjects);
          setSettings(importedSettings);
          setActiveTarget(null);
        }}
      />

      <AiMapPromptModal
        open={aiPromptModalOpen}
        defaultView={settings.defaultView}
        onClose={() => setAiPromptModalOpen(false)}
        onProjectGenerated={handleInsertAndOpenProject}
      />

      <DocumentImportModal
        open={importDocModalOpen}
        defaultView={settings.defaultView}
        onClose={() => setImportDocModalOpen(false)}
        onProjectImported={handleInsertAndOpenProject}
      />

      <OfflineIndicator />
    </>
  );
}
