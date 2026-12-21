import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CircleDot,
  Columns2,
  Download,
  FileSignature,
  FileText,
  Focus,
  GitFork,
  Kanban,
  ListTree,
  Loader2,
  Map as MapIcon,
  Network,
  PanelRight,
  PenTool,
  Presentation,
  Redo2,
  Star,
  Undo2,
  Waypoints,
} from 'lucide-react';
import {
  AppSettings,
  InkStroke,
  MapViewMode,
  MindNode,
  PdfFormData,
  PlannerBucket,
  Project,
  TaskBoardData,
  TaskPriority,
  WhiteboardData,
} from '../types/mindmap';
import {
  createDefaultPdfFormData,
  createDefaultWhiteboardData,
  createId,
  createNode,
} from '../db/storage';
import { getChildren, getDescendantIds } from '../utils/layoutEngine';
import { ensureTaskBoardData } from '../utils/taskBoardHelpers';
import { CanvasTool, MindMapCanvas, MindMapCanvasHandle } from './MindMapCanvas';
import { NodeInspector } from './NodeInspector';
import { TaskBoardView } from './TaskBoardView';
import { WhiteboardCanvas, WhiteboardCanvasHandle } from './WhiteboardCanvas';
import { PdfFormSignHandle, PdfFormSignWorkspace } from './PdfFormSignWorkspace';
import { OutlineView } from './OutlineView';
import { DocumentModal } from './DocumentModal';
import { AiNodeActionType, AiNodeContextMenu } from './AiNodeContextMenu';
import { ConvertNodeToTaskModal } from './ConvertNodeToTaskModal';
import { NeuroSettingsPopover } from './NeuroSettingsPopover';
import { PomodoroState, PomodoroTimer } from './PomodoroTimer';
import { ExportModal } from './ExportModal';
import { PresentationOverlay } from './PresentationOverlay';

interface EditorWorkspaceProps {
  project: Project;
  allProjects: Project[];
  settings: AppSettings;
  pomodoro: PomodoroState;
  initialSelectedNodeId?: string | null;
  initialSelectedTaskId?: string | null;
  onSaveProject: (updated: Project) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onConvertNodeToTask: (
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
  ) => { boardProjectId: string; boardTitle: string; taskId: string };
  onUnlinkNodeAndTask: (
    mapProjectId: string,
    nodeId: string,
    boardProjectId: string,
    taskId: string
  ) => void;
  onNavigateToProject: (opts: {
    projectId: string;
    nodeId?: string;
    taskId?: string;
    forceView?: MapViewMode;
  }) => void;
  onBackToDashboard: () => void;
}

type MapPaneLayout = 'map' | 'outline' | 'split';

interface Snapshot {
  nodes: Record<string, MindNode>;
  customLinks: Project['customLinks'];
  strokes: Project['strokes'];
  whiteboard: WhiteboardData;
  taskBoard: TaskBoardData;
  pdfForm?: PdfFormData;
}

function getSafeWhiteboard(p: Project): WhiteboardData {
  return p.whiteboard ?? createDefaultWhiteboardData();
}

function getSafeTaskBoard(p: Project): TaskBoardData {
  return p.taskBoard ?? ensureTaskBoardData(p);
}

function getSafePdfForm(p: Project): PdfFormData {
  return p.pdfForm ?? createDefaultPdfFormData();
}

function cloneSnapshot(p: Project): Snapshot {
  return {
    nodes: structuredClone(p.nodes),
    customLinks: structuredClone(p.customLinks),
    strokes: structuredClone(p.strokes),
    whiteboard: structuredClone(getSafeWhiteboard(p)),
    taskBoard: structuredClone(getSafeTaskBoard(p)),
    pdfForm: p.type === 'pdf_form' || p.pdfForm ? structuredClone(getSafePdfForm(p)) : undefined,
  };
}

const VIEW_TABS: {
  id: MapViewMode;
  label: string;
  shortDesc: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'organic', label: 'Organica', shortDesc: 'Rami curvi Tony Buzan', icon: Network },
  { id: 'speed', label: 'Speed Map', shortDesc: 'Albero rapido da tastiera', icon: GitFork },
  { id: 'radial', label: 'Radiale', shortDesc: 'Anelli concentrici a spicchi', icon: CircleDot },
  { id: 'capture', label: 'Capture Map', shortDesc: 'Bolle brainstorming collegabili', icon: Waypoints },
  { id: 'whiteboard', label: 'Lavagna', shortDesc: 'Lavagna Infinita con Auto-Forma e AI', icon: PenTool },
  { id: 'kanban', label: 'Task Board', shortDesc: 'Bacheca avanzamento attività', icon: Kanban },
];

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  project,
  allProjects,
  settings,
  pomodoro,
  initialSelectedNodeId,
  initialSelectedTaskId,
  onSaveProject,
  onUpdateSettings,
  onConvertNodeToTask,
  onUnlinkNodeAndTask,
  onNavigateToProject,
  onBackToDashboard,
}) => {
  const [doc, setDoc] = useState<Project>(() => ({
    ...project,
    whiteboard: getSafeWhiteboard(project),
    taskBoard: getSafeTaskBoard(project),
  }));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialSelectedNodeId ?? project.rootId
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    initialSelectedTaskId ?? getSafeTaskBoard(project).tasks[0]?.id ?? null
  );
  const [convertNodeId, setConvertNodeId] = useState<string | null>(null);
  const [paneLayout, setPaneLayout] = useState<MapPaneLayout>('map');
  const [inspectorOpen, setInspectorOpen] = useState(project.activeView !== 'whiteboard');
  const [documentModalOpen, setDocumentModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [presentationOpen, setPresentationOpen] = useState(false);

  // Canvas drawing state
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [penColor, setPenColor] = useState('#2563EB');
  const [penWidth, setPenWidth] = useState(3);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.title);

  // AI Node Context Menu & Status
  const [contextMenu, setContextMenu] = useState<{
    nodeId: string;
    position: { x: number; y: number };
  } | null>(null);
  const [aiBusyNodeId, setAiBusyNodeId] = useState<string | null>(null);
  const [aiToast, setAiToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  // Undo / Redo Stacks
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const lastCommittedRef = useRef<Snapshot>(cloneSnapshot(project));

  const canvasRef = useRef<MindMapCanvasHandle>(null);
  const whiteboardRef = useRef<WhiteboardCanvasHandle>(null);
  const pdfFormRef = useRef<PdfFormSignHandle>(null);

  useEffect(() => {
    const safeBoard = getSafeTaskBoard(project);
    const normalized: Project = {
      ...project,
      whiteboard: getSafeWhiteboard(project),
      taskBoard: safeBoard,
    };
    setDoc(normalized);
    setSelectedNodeId(initialSelectedNodeId ?? project.rootId);
    setSelectedTaskId(initialSelectedTaskId ?? safeBoard.tasks[0]?.id ?? null);
    setPaneLayout('map');
    setInspectorOpen(project.activeView !== 'whiteboard');
    setTitleDraft(project.title);
    setPast([]);
    setFuture([]);
    lastCommittedRef.current = cloneSnapshot(normalized);
  }, [project.id, initialSelectedNodeId, initialSelectedTaskId]);

  useEffect(() => {
    if (!aiToast) return;
    const t = window.setTimeout(() => setAiToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [aiToast]);

  // Debounced auto-save to IndexedDB
  const saveTimerRef = useRef<number | null>(null);
  const latestDocRef = useRef<Project>(doc);
  latestDocRef.current = doc;

  const schedulePersist = useCallback(
    (next: Project) => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        onSaveProject(next);
      }, 220);
    },
    [onSaveProject]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        onSaveProject(latestDocRef.current);
      }
    };
  }, [onSaveProject]);

  const mutateDoc = useCallback(
    (updater: (prev: Project) => Project, commitHistory = true) => {
      setDoc((prev) => {
        const next = updater(prev);
        const stamped: Project = { ...next, updatedAt: Date.now() };
        if (commitHistory) {
          const prevSnap = lastCommittedRef.current;
          setPast((p) => [...p.slice(-59), prevSnap]);
          setFuture([]);
          lastCommittedRef.current = cloneSnapshot(stamped);
        }
        schedulePersist(stamped);
        return stamped;
      });
    },
    [schedulePersist]
  );

  // Undo / Redo
  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      const currentSnap = cloneSnapshot(latestDocRef.current);
      setFuture((f) => [currentSnap, ...f.slice(0, 59)]);
      lastCommittedRef.current = previous;
      setDoc((curr) => {
        const restored: Project = {
          ...curr,
          nodes: structuredClone(previous.nodes),
          customLinks: structuredClone(previous.customLinks),
          strokes: structuredClone(previous.strokes),
          whiteboard: structuredClone(previous.whiteboard),
          taskBoard: structuredClone(previous.taskBoard),
          pdfForm: previous.pdfForm ? structuredClone(previous.pdfForm) : curr.pdfForm,
          updatedAt: Date.now(),
        };
        schedulePersist(restored);
        return restored;
      });
      return prevPast.slice(0, -1);
    });
  }, [schedulePersist]);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const nextSnap = prevFuture[0];
      const currentSnap = cloneSnapshot(latestDocRef.current);
      setPast((p) => [...p.slice(-59), currentSnap]);
      lastCommittedRef.current = nextSnap;
      setDoc((curr) => {
        const restored: Project = {
          ...curr,
          nodes: structuredClone(nextSnap.nodes),
          customLinks: structuredClone(nextSnap.customLinks),
          strokes: structuredClone(nextSnap.strokes),
          whiteboard: structuredClone(nextSnap.whiteboard),
          taskBoard: structuredClone(nextSnap.taskBoard),
          pdfForm: nextSnap.pdfForm ? structuredClone(nextSnap.pdfForm) : curr.pdfForm,
          updatedAt: Date.now(),
        };
        schedulePersist(restored);
        return restored;
      });
      return prevFuture.slice(1);
    });
  }, [schedulePersist]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
      if (isInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleChangeWhiteboard = useCallback(
    (updater: (prev: WhiteboardData) => WhiteboardData, commitHistory = true) => {
      mutateDoc(
        (prev) => ({
          ...prev,
          whiteboard: updater(getSafeWhiteboard(prev)),
        }),
        commitHistory
      );
    },
    [mutateDoc]
  );

  const handleChangeTaskBoard = useCallback(
    (updater: (prev: TaskBoardData) => TaskBoardData, commitHistory = true) => {
      mutateDoc(
        (prev) => ({
          ...prev,
          taskBoard: updater(getSafeTaskBoard(prev)),
        }),
        commitHistory
      );
    },
    [mutateDoc]
  );

  const handleChangePdfForm = useCallback(
    (updater: (prev: PdfFormData) => PdfFormData, commitHistory = true) => {
      mutateDoc(
        (prev) => ({
          ...prev,
          pdfForm: updater(getSafePdfForm(prev)),
        }),
        commitHistory
      );
    },
    [mutateDoc]
  );

  // Node CRUD + Outline Tree Reordering / Indent / Outdent
  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<MindNode>, commitHistory = true) => {
      mutateDoc((prev) => {
        const existing = prev.nodes[nodeId];
        if (!existing) return prev;
        return {
          ...prev,
          nodes: {
            ...prev.nodes,
            [nodeId]: { ...existing, ...patch },
          },
        };
      }, commitHistory);
    },
    [mutateDoc]
  );

  const handleUpdateMultipleNodes = useCallback(
    (patches: Record<string, Partial<MindNode>>, commitHistory = true) => {
      mutateDoc((prev) => {
        const nextNodes = { ...prev.nodes };
        for (const [id, patch] of Object.entries(patches)) {
          if (nextNodes[id]) {
            nextNodes[id] = { ...nextNodes[id], ...patch };
          }
        }
        return { ...prev, nodes: nextNodes };
      }, commitHistory);
    },
    [mutateDoc]
  );

  const handleApplyColorToSubtree = useCallback(
    (nodeId: string, color: string) => {
      mutateDoc((prev) => {
        const ids = [nodeId, ...getDescendantIds(prev.nodes, nodeId)];
        const nextNodes = { ...prev.nodes };
        ids.forEach((id) => {
          if (nextNodes[id]) {
            nextNodes[id] = { ...nextNodes[id], color };
          }
        });
        return { ...prev, nodes: nextNodes };
      }, true);
    },
    [mutateDoc]
  );

  const handleAddChild = useCallback(
    (parentId: string, text = 'Nuovo nodo', extra?: Partial<MindNode>): string => {
      const newId = createId('node');
      mutateDoc((prev) => {
        const parent = prev.nodes[parentId];
        if (!parent) return prev;
        const siblings = getChildren(prev.nodes, parentId);
        const maxOrder = siblings.reduce((m, s) => Math.max(m, s.order), -1);
        const created = createNode({
          id: newId,
          parentId,
          text,
          order: maxOrder + 1,
          ...extra,
        });
        return {
          ...prev,
          nodes: {
            ...prev.nodes,
            [parentId]: parent.collapsed ? { ...parent, collapsed: false } : parent,
            [newId]: created,
          },
        };
      }, true);
      return newId;
    },
    [mutateDoc]
  );

  const handleAddSibling = useCallback(
    (nodeId: string): string | null => {
      const target = latestDocRef.current.nodes[nodeId];
      if (!target || target.parentId === null) return null;
      const newId = createId('node');
      mutateDoc((prev) => {
        const cur = prev.nodes[nodeId];
        if (!cur || cur.parentId === null) return prev;
        const siblings = getChildren(prev.nodes, cur.parentId);
        const nextNodes = { ...prev.nodes };
        let orderCursor = 0;
        for (const sib of siblings) {
          nextNodes[sib.id] = { ...sib, order: orderCursor++ };
          if (sib.id === nodeId) {
            nextNodes[newId] = createNode({
              id: newId,
              parentId: cur.parentId,
              text: 'Nuovo nodo',
              order: orderCursor++,
            });
          }
        }
        return { ...prev, nodes: nextNodes };
      }, true);
      return newId;
    },
    [mutateDoc]
  );

  const handleMoveNodeOrder = useCallback(
    (nodeId: string, direction: -1 | 1) => {
      mutateDoc((prev) => {
        const node = prev.nodes[nodeId];
        if (!node || node.parentId === null) return prev;
        const siblings = getChildren(prev.nodes, node.parentId);
        const idx = siblings.findIndex((s) => s.id === nodeId);
        const swapIdx = idx + direction;
        if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return prev;

        const reordered = [...siblings];
        const [moved] = reordered.splice(idx, 1);
        reordered.splice(swapIdx, 0, moved);

        const nextNodes = { ...prev.nodes };
        reordered.forEach((s, i) => {
          nextNodes[s.id] = { ...s, order: i, organicPos: undefined };
        });
        return { ...prev, nodes: nextNodes };
      }, true);
    },
    [mutateDoc]
  );

  const handleIndentNode = useCallback(
    (nodeId: string) => {
      mutateDoc((prev) => {
        const node = prev.nodes[nodeId];
        if (!node || node.parentId === null) return prev;
        const siblings = getChildren(prev.nodes, node.parentId);
        const idx = siblings.findIndex((s) => s.id === nodeId);
        if (idx <= 0) return prev;

        const newParent = siblings[idx - 1];
        const newParentKids = getChildren(prev.nodes, newParent.id);
        const nextOrder = newParentKids.reduce((m, k) => Math.max(m, k.order), -1) + 1;

        return {
          ...prev,
          nodes: {
            ...prev.nodes,
            [newParent.id]: { ...newParent, collapsed: false },
            [nodeId]: {
              ...node,
              parentId: newParent.id,
              order: nextOrder,
              organicPos: undefined,
            },
          },
        };
      }, true);
    },
    [mutateDoc]
  );

  const handleOutdentNode = useCallback(
    (nodeId: string) => {
      mutateDoc((prev) => {
        const node = prev.nodes[nodeId];
        if (!node || node.parentId === null || node.parentId === prev.rootId) return prev;
        const parent = prev.nodes[node.parentId];
        if (!parent || parent.parentId === null) return prev;

        const grandparentId = parent.parentId;
        const uncles = getChildren(prev.nodes, grandparentId);
        const nextNodes = { ...prev.nodes };

        let orderCursor = 0;
        for (const u of uncles) {
          nextNodes[u.id] = { ...u, order: orderCursor++ };
          if (u.id === parent.id) {
            nextNodes[nodeId] = {
              ...node,
              parentId: grandparentId,
              order: orderCursor++,
              organicPos: undefined,
            };
          }
        }
        return { ...prev, nodes: nextNodes };
      }, true);
    },
    [mutateDoc]
  );

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      const src = latestDocRef.current.nodes[nodeId];
      if (!src || src.parentId === null) return;
      const newRootId = createId('node');
      mutateDoc((prev) => {
        const origin = prev.nodes[nodeId];
        if (!origin || origin.parentId === null) return prev;
        const nextNodes = { ...prev.nodes };
        const siblings = getChildren(prev.nodes, origin.parentId);
        const maxOrder = siblings.reduce((m, s) => Math.max(m, s.order), -1);

        const cloneRec = (
          oldId: string,
          newParentId: string,
          overrideId?: string,
          orderVal?: number
        ) => {
          const item = prev.nodes[oldId];
          if (!item) return;
          const id = overrideId ?? createId('node');
          nextNodes[id] = {
            ...structuredClone(item),
            id,
            parentId: newParentId,
            text: overrideId ? `${item.text} (copia)` : item.text,
            order: orderVal ?? item.order,
            organicPos: item.organicPos
              ? { x: item.organicPos.x + 28, y: item.organicPos.y + 44 }
              : undefined,
            capturePos: item.capturePos
              ? { x: item.capturePos.x + 48, y: item.capturePos.y + 48 }
              : undefined,
          };
          const kids = getChildren(prev.nodes, oldId);
          kids.forEach((k, idx) => cloneRec(k.id, id, undefined, idx));
        };

        cloneRec(nodeId, origin.parentId, newRootId, maxOrder + 1);
        return { ...prev, nodes: nextNodes };
      }, true);
      setSelectedNodeId(newRootId);
    },
    [mutateDoc]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (nodeId === latestDocRef.current.rootId) return;
      const current = latestDocRef.current.nodes[nodeId];
      if (!current) return;
      const fallbackSelection = current.parentId ?? latestDocRef.current.rootId;

      mutateDoc((prev) => {
        const toRemove = new Set([nodeId, ...getDescendantIds(prev.nodes, nodeId)]);
        const nextNodes: Record<string, MindNode> = {};
        for (const [id, n] of Object.entries(prev.nodes)) {
          if (!toRemove.has(id)) nextNodes[id] = n;
        }
        const nextLinks = prev.customLinks.filter(
          (l) => !toRemove.has(l.sourceId) && !toRemove.has(l.targetId)
        );
        return { ...prev, nodes: nextNodes, customLinks: nextLinks };
      }, true);

      setSelectedNodeId(fallbackSelection);
    },
    [mutateDoc]
  );

  // --- AI CONTEXTUAL NODE ACTIONS (Gemini 2.5 Flash) ---
  const handleRunAiNodeAction = useCallback(
    async (nodeId: string, action: AiNodeActionType) => {
      const currentDoc = latestDocRef.current;
      const targetNode = currentDoc.nodes[nodeId];
      if (!targetNode || aiBusyNodeId) return;

      // Build ancestor breadcrumb context for sharper Gemini results
      const ancestorPath: string[] = [];
      let walker: MindNode | undefined = targetNode;
      let guard = 0;
      while (walker && guard < 20) {
        ancestorPath.unshift(walker.text);
        walker = walker.parentId ? currentDoc.nodes[walker.parentId] : undefined;
        guard++;
      }
      const existingChildren = getChildren(currentDoc.nodes, nodeId).map((c) => c.text);

      setAiBusyNodeId(nodeId);
      setAiToast(null);
      try {
        const res = await fetch('/api/ai/node-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            projectTitle: currentDoc.title,
            nodeText: targetNode.text,
            ancestorPath,
            existingChildren,
            nodeNotes: targetNode.notes,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Errore nella chiamata AI.');
        }

        if (action === 'subbranches' && Array.isArray(data.branches)) {
          mutateDoc((prev) => {
            const parent = prev.nodes[nodeId];
            if (!parent) return prev;
            const nextNodes = { ...prev.nodes, [nodeId]: { ...parent, collapsed: false } };
            const curKids = getChildren(prev.nodes, nodeId);
            let orderCursor = curKids.reduce((m, s) => Math.max(m, s.order), -1) + 1;

            for (const b of data.branches as { text: string; icon?: string; notes?: string }[]) {
              if (!b?.text?.trim()) continue;
              const id = createId('node');
              nextNodes[id] = createNode({
                id,
                parentId: nodeId,
                text: b.text.trim(),
                icon: b.icon || undefined,
                notes: (b.notes || '').trim(),
                order: orderCursor++,
              });
            }
            return { ...prev, nodes: nextNodes };
          }, true);
          setAiToast({
            kind: 'info',
            text: `Generati ${data.branches.length} sotto-rami per «${targetNode.text}».`,
          });
        } else if (action === 'critical_questions' && Array.isArray(data.questions)) {
          mutateDoc((prev) => {
            const parent = prev.nodes[nodeId];
            if (!parent) return prev;
            const nextNodes = { ...prev.nodes, [nodeId]: { ...parent, collapsed: false } };
            const curKids = getChildren(prev.nodes, nodeId);
            const nextOrder = curKids.reduce((m, s) => Math.max(m, s.order), -1) + 1;

            const groupId = createId('node');
            nextNodes[groupId] = createNode({
              id: groupId,
              parentId: nodeId,
              text: 'Domande Critiche',
              icon: '❓',
              color: '#D97706',
              order: nextOrder,
            });

            (data.questions as { text: string; notes?: string }[]).forEach((q, idx) => {
              if (!q?.text?.trim()) return;
              const qid = createId('node');
              nextNodes[qid] = createNode({
                id: qid,
                parentId: groupId,
                text: q.text.trim(),
                notes: (q.notes || '').trim(),
                order: idx,
              });
            });

            return { ...prev, nodes: nextNodes };
          }, true);
          setAiToast({
            kind: 'info',
            text: `Aggiunte ${data.questions.length} domande critiche sotto «${targetNode.text}».`,
          });
        } else if (action === 'pros_cons') {
          const pros = Array.isArray(data.pros) ? data.pros : [];
          const cons = Array.isArray(data.cons) ? data.cons : [];
          mutateDoc((prev) => {
            const parent = prev.nodes[nodeId];
            if (!parent) return prev;
            const nextNodes = { ...prev.nodes, [nodeId]: { ...parent, collapsed: false } };
            const curKids = getChildren(prev.nodes, nodeId);
            let nextOrder = curKids.reduce((m, s) => Math.max(m, s.order), -1) + 1;

            const proId = createId('node');
            nextNodes[proId] = createNode({
              id: proId,
              parentId: nodeId,
              text: 'Pro / Vantaggi',
              icon: '✅',
              color: '#059669',
              order: nextOrder++,
            });
            pros.forEach((p: { text: string; notes?: string }, idx: number) => {
              if (!p?.text?.trim()) return;
              const id = createId('node');
              nextNodes[id] = createNode({
                id,
                parentId: proId,
                text: p.text.trim(),
                notes: (p.notes || '').trim(),
                order: idx,
              });
            });

            const conId = createId('node');
            nextNodes[conId] = createNode({
              id: conId,
              parentId: nodeId,
              text: 'Contro / Rischi',
              icon: '⚠️',
              color: '#E11D48',
              order: nextOrder++,
            });
            cons.forEach((c: { text: string; notes?: string }, idx: number) => {
              if (!c?.text?.trim()) return;
              const id = createId('node');
              nextNodes[id] = createNode({
                id,
                parentId: conId,
                text: c.text.trim(),
                notes: (c.notes || '').trim(),
                order: idx,
              });
            });

            return { ...prev, nodes: nextNodes };
          }, true);
          setAiToast({
            kind: 'info',
            text: `Analisi Pro/Contro aggiunta a «${targetNode.text}».`,
          });
        } else if (action === 'explain_notes' && typeof data.markdown === 'string') {
          handleUpdateNode(nodeId, { notes: data.markdown }, true);
          setSelectedNodeId(nodeId);
          setInspectorOpen(true);
          setAiToast({
            kind: 'info',
            text: `Note Markdown compilate per «${targetNode.text}» nell’ispettore.`,
          });
        }
      } catch (err) {
        setAiToast({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Errore AI sul nodo.',
        });
      } finally {
        setAiBusyNodeId(null);
      }
    },
    [aiBusyNodeId, handleUpdateNode, mutateDoc]
  );

  const handleAddCustomLink = useCallback(
    (sourceId: string, targetId: string) => {
      if (sourceId === targetId) return;
      mutateDoc((prev) => {
        const exists = prev.customLinks.some(
          (l) =>
            (l.sourceId === sourceId && l.targetId === targetId) ||
            (l.sourceId === targetId && l.targetId === sourceId)
        );
        if (exists) return prev;
        return {
          ...prev,
          customLinks: [
            ...prev.customLinks,
            { id: createId('lnk'), sourceId, targetId, color: '#2563EB' },
          ],
        };
      }, true);
    },
    [mutateDoc]
  );

  const handleRemoveCustomLink = useCallback(
    (linkId: string) => {
      mutateDoc(
        (prev) => ({
          ...prev,
          customLinks: prev.customLinks.filter((l) => l.id !== linkId),
        }),
        true
      );
    },
    [mutateDoc]
  );

  const handleAddStroke = useCallback(
    (stroke: InkStroke) => {
      mutateDoc((prev) => ({ ...prev, strokes: [...prev.strokes, stroke] }), true);
    },
    [mutateDoc]
  );

  const handleRemoveStroke = useCallback(
    (strokeId: string) => {
      mutateDoc(
        (prev) => ({
          ...prev,
          strokes: prev.strokes.filter((s) => s.id !== strokeId),
        }),
        true
      );
    },
    [mutateDoc]
  );

  const handleClearStrokes = useCallback(() => {
    mutateDoc((prev) => ({ ...prev, strokes: [] }), true);
  }, [mutateDoc]);

  const handleResetOrganicPositions = useCallback(() => {
    mutateDoc((prev) => {
      const nextNodes: Record<string, MindNode> = {};
      for (const [id, n] of Object.entries(prev.nodes)) {
        nextNodes[id] = { ...n, organicPos: undefined };
      }
      return { ...prev, nodes: nextNodes };
    }, true);
    requestAnimationFrame(() => canvasRef.current?.centerView());
  }, [mutateDoc]);

  const handleChangeView = (view: MapViewMode) => {
    mutateDoc((prev) => ({ ...prev, activeView: view }), false);
    if (view === 'whiteboard') {
      setInspectorOpen(false);
    }
  };

  const handleToggleFavorite = () => {
    mutateDoc((prev) => ({ ...prev, isFavorite: !prev.isFavorite }), false);
  };

  const commitProjectTitle = () => {
    setTitleEditing(false);
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== doc.title) {
      mutateDoc((prev) => ({ ...prev, title: trimmed }), false);
    } else {
      setTitleDraft(doc.title);
    }
  };

  const handleCenterView = () => {
    if (doc.activeView === 'whiteboard') {
      whiteboardRef.current?.centerView();
    } else {
      canvasRef.current?.centerView();
    }
  };

  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] ?? null : null;
  const isPdfForm = doc.type === 'pdf_form' || doc.activeView === 'pdf_form';
  const isWhiteboard = !isPdfForm && doc.activeView === 'whiteboard';
  const isMindMapMode = !isPdfForm && !isWhiteboard && doc.activeView !== 'kanban';

  const contextNode = contextMenu ? doc.nodes[contextMenu.nodeId] ?? null : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 synapsi-canvas-bg">
      {/* Primary Top Bar */}
      <header className="h-14 px-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 synapsi-surface flex items-center justify-between gap-2 shrink-0 z-20">
        {/* Left: Back + Editable Project Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              onSaveProject(latestDocRef.current);
              onBackToDashboard();
            }}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Progetti
          </button>

          <div className="w-px h-5 bg-slate-200 dark:bg-slate-800 shrink-0" />

          {titleEditing ? (
            <input
              type="text"
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitProjectTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitProjectTitle();
                if (e.key === 'Escape') {
                  setTitleDraft(doc.title);
                  setTitleEditing(false);
                }
              }}
              className="px-2 py-1 text-sm font-semibold rounded-md border border-blue-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none w-56"
            />
          ) : (
            <button
              type="button"
              onClick={() => setTitleEditing(true)}
              className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate max-w-[200px] text-left transition-colors"
              style={{ fontFamily: 'var(--font-display)' }}
              title="Clicca per rinominare il progetto"
            >
              {doc.title}
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleFavorite}
            className={`p-1.5 rounded-md transition-colors shrink-0 ${
              doc.isFavorite
                ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={doc.isFavorite ? 'Rimuovi dai Preferiti' : 'Aggiungi ai Preferiti'}
          >
            <Star className={`w-4 h-4 ${doc.isFavorite ? 'fill-amber-400' : ''}`} />
          </button>
        </div>

        {/* Center: View Mode Tabs (or Dedicated Label for Compilazione & Firma PDF) */}
        {isPdfForm ? (
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
            <FileSignature className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Compilazione & Firma PDF</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span className="text-slate-400 dark:text-slate-500">OCR Domande & Firma Grafica</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0">
            {VIEW_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = doc.activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleChangeView(tab.id)}
                  title={tab.shortDesc}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Right: Undo/Redo, Pomodoro, Accessibilità, Export, Center View, Inspector */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={handleUndo}
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
              title="Annulla (Ctrl+Z)"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={handleRedo}
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
              title="Ripeti (Ctrl+Y)"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <div className="w-px h-5 bg-slate-200 dark:bg-slate-800 shrink-0" />

          <PomodoroTimer pomodoro={pomodoro} />
          <NeuroSettingsPopover settings={settings} onUpdateSettings={onUpdateSettings} />

          {!isPdfForm && (
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Esporta in PNG 2x, SVG, PDF A4 o Markdown"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Esporta</span>
            </button>
          )}

          {!isPdfForm && doc.activeView !== 'kanban' && paneLayout !== 'outline' && (
            <button
              type="button"
              onClick={handleCenterView}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Centra vista"
            >
              <Focus className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Centra vista</span>
            </button>
          )}

          {!isPdfForm && !isWhiteboard && (
            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                inspectorOpen
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Mostra/nascondi pannello ispettore"
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Ispettore</span>
            </button>
          )}
        </div>
      </header>

      {/* Mind Map Secondary Sync Bar: Mappa | Outline | Split View + Converti in Documento */}
      {isMindMapMode && (
        <div className="h-11 px-4 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70 flex items-center justify-between gap-4 shrink-0 z-10">
          <div className="flex items-center gap-3">
            <div className="flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
              {(
                [
                  { id: 'map', label: 'Mappa', icon: MapIcon },
                  { id: 'outline', label: 'Outline', icon: ListTree },
                  { id: 'split', label: 'Split View', icon: Columns2 },
                ] as { id: MapPaneLayout; label: string; icon: React.FC<{ className?: string }> }[]
              ).map((mode) => {
                const Icon = mode.icon;
                const active = paneLayout === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setPaneLayout(mode.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {mode.label}
                  </button>
                );
              })}
            </div>

            <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden lg:inline">
              Tasto destro su un nodo (o icona AI) per sotto-rami, domande critiche, Pro/Contro e
              note automatiche
            </span>
          </div>

          <div className="flex items-center gap-2">
            {aiBusyNodeId && (
              <span className="text-xs font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Assistente AI al lavoro...
              </span>
            )}
            <button
              type="button"
              onClick={() => setDocumentModalOpen(true)}
              className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Converti in Documento
            </button>
            <button
              type="button"
              onClick={() => setPresentationOpen(true)}
              className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs"
              title="Avvia presentazione a schermo intero con navigazione tra i rami"
            >
              <Presentation className="w-3.5 h-3.5" />
              Presenta
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {isPdfForm ? (
          <PdfFormSignWorkspace
            ref={pdfFormRef}
            projectId={doc.id}
            projectTitle={doc.title}
            data={getSafePdfForm(doc)}
            onChangeData={handleChangePdfForm}
            onRenameProject={(nextTitle) => {
              setTitleDraft(nextTitle);
              mutateDoc((prev) => ({ ...prev, title: nextTitle }), false);
            }}
          />
        ) : doc.activeView === 'whiteboard' ? (
          <WhiteboardCanvas
            ref={whiteboardRef}
            data={getSafeWhiteboard(doc)}
            settings={settings}
            onChangeWhiteboard={handleChangeWhiteboard}
          />
        ) : doc.activeView === 'kanban' ? (
          <TaskBoardView
            board={getSafeTaskBoard(doc)}
            allProjects={allProjects}
            selectedTaskId={selectedTaskId}
            inspectorOpen={inspectorOpen}
            focusMode={Boolean(settings.focusMode)}
            onSelectTask={setSelectedTaskId}
            onToggleInspector={setInspectorOpen}
            onChangeBoard={handleChangeTaskBoard}
            onOpenLinkedProject={(projId, nodeId) => {
              onSaveProject(latestDocRef.current);
              onNavigateToProject({ projectId: projId, nodeId });
            }}
            onUnlinkTaskNode={(taskId) => {
              const board = getSafeTaskBoard(latestDocRef.current);
              const target = board.tasks.find((t) => t.id === taskId);
              if (!target?.linkedNode) return;
              const { projectId: mapProjId, nodeId } = target.linkedNode;
              handleChangeTaskBoard(
                (prev) => ({
                  ...prev,
                  tasks: prev.tasks.map((t) =>
                    t.id === taskId ? { ...t, linkedNode: undefined } : t
                  ),
                }),
                true
              );
              onUnlinkNodeAndTask(mapProjId, nodeId, doc.id, taskId);
              setAiToast({
                kind: 'info',
                text: 'Collegamento con la Mappa Mentale rimosso.',
              });
            }}
          />
        ) : (
          <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
            {/* Outline Pane (full in 'outline', left 42% in 'split') */}
            {(paneLayout === 'outline' || paneLayout === 'split') && (
              <div
                className={
                  paneLayout === 'split'
                    ? 'w-[42%] min-w-[360px] max-w-[560px] border-r border-slate-200 dark:border-slate-800 h-full overflow-hidden shrink-0'
                    : 'flex-1 h-full overflow-hidden'
                }
              >
                <OutlineView
                  project={doc}
                  paletteId={settings.paletteId}
                  selectedNodeId={selectedNodeId}
                  aiBusyNodeId={aiBusyNodeId}
                  compact={paneLayout === 'split'}
                  onSelectNode={(id) => setSelectedNodeId(id)}
                  onUpdateNode={handleUpdateNode}
                  onAddChild={handleAddChild}
                  onAddSibling={handleAddSibling}
                  onDeleteNode={handleDeleteNode}
                  onMoveNodeOrder={handleMoveNodeOrder}
                  onIndentNode={handleIndentNode}
                  onOutdentNode={handleOutdentNode}
                  onOpenAiMenu={(nodeId, anchor) =>
                    setContextMenu({ nodeId, position: anchor })
                  }
                  onOpenDocumentModal={() => setDocumentModalOpen(true)}
                />
              </div>
            )}

            {/* Mind Map Canvas Pane (full in 'map', right 58% in 'split') */}
            {(paneLayout === 'map' || paneLayout === 'split') && (
              <MindMapCanvas
                ref={canvasRef}
                project={doc}
                settings={settings}
                selectedNodeId={selectedNodeId}
                activeTool={activeTool}
                penColor={penColor}
                penWidth={penWidth}
                onChangeTool={setActiveTool}
                onChangePenColor={setPenColor}
                onChangePenWidth={setPenWidth}
                onSelectNode={setSelectedNodeId}
                onUpdateNode={handleUpdateNode}
                onUpdateMultipleNodes={handleUpdateMultipleNodes}
                onAddChild={handleAddChild}
                onAddSibling={handleAddSibling}
                onDeleteNode={handleDeleteNode}
                onAddCustomLink={handleAddCustomLink}
                onRemoveCustomLink={handleRemoveCustomLink}
                onAddStroke={handleAddStroke}
                onRemoveStroke={handleRemoveStroke}
                onClearStrokes={handleClearStrokes}
                onResetOrganicPositions={handleResetOrganicPositions}
                aiBusyNodeId={aiBusyNodeId}
                onOpenNodeContextMenu={(nodeId, pos) =>
                  setContextMenu({ nodeId, position: pos })
                }
              />
            )}
          </div>
        )}

        {!isPdfForm && !isWhiteboard && doc.activeView !== 'kanban' && inspectorOpen && (
          <NodeInspector
            node={selectedNode}
            allNodes={doc.nodes}
            rootId={doc.rootId}
            activeView={doc.activeView}
            paletteId={settings.paletteId}
            allProjects={allProjects}
            onUpdateNode={handleUpdateNode}
            onApplyColorToSubtree={handleApplyColorToSubtree}
            onAddChild={(pid) => {
              const newId = handleAddChild(pid, 'Nuovo nodo');
              setSelectedNodeId(newId);
            }}
            onAddSibling={(nid) => {
              const newId = handleAddSibling(nid);
              if (newId) setSelectedNodeId(newId);
            }}
            onDuplicateNode={handleDuplicateNode}
            onDeleteNode={handleDeleteNode}
            onRunAiAction={handleRunAiNodeAction}
            aiBusy={Boolean(aiBusyNodeId)}
            onConvertToTask={(nodeId) => setConvertNodeId(nodeId)}
            onOpenLinkedTask={(boardProjectId, taskId) => {
              onSaveProject(latestDocRef.current);
              onNavigateToProject({
                projectId: boardProjectId,
                taskId,
                forceView: 'kanban',
              });
            }}
            onUnlinkLinkedTask={(nodeId) => {
              const target = latestDocRef.current.nodes[nodeId];
              if (!target?.linkedTask) return;
              const { projectId: boardProjId, taskId } = target.linkedTask;
              handleUpdateNode(nodeId, { linkedTask: undefined }, true);
              onUnlinkNodeAndTask(doc.id, nodeId, boardProjId, taskId);
              setAiToast({
                kind: 'info',
                text: 'Collegamento con la Task Board rimosso.',
              });
            }}
            onClose={() => setInspectorOpen(false)}
          />
        )}

        {/* Floating AI / Sync Toast Notification */}
        {aiToast && (
          <div
            className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl border shadow-lg text-xs font-medium ${
              aiToast.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
            }`}
          >
            {aiToast.text}
          </div>
        )}
      </div>

      {/* Floating Right-Click / Sparkle AI Context Menu on Nodes */}
      {contextMenu && contextNode && (
        <AiNodeContextMenu
          nodeId={contextNode.id}
          nodeText={contextNode.text}
          isRoot={contextNode.id === doc.rootId}
          hasLinkedTask={Boolean(contextNode.linkedTask)}
          position={contextMenu.position}
          busy={Boolean(aiBusyNodeId)}
          onRunAiAction={handleRunAiNodeAction}
          onConvertToTask={(nid) => setConvertNodeId(nid)}
          onOpenLinkedTask={(nid) => {
            const target = doc.nodes[nid];
            if (!target?.linkedTask) return;
            onSaveProject(latestDocRef.current);
            onNavigateToProject({
              projectId: target.linkedTask.projectId,
              taskId: target.linkedTask.taskId,
              forceView: 'kanban',
            });
          }}
          onAddChild={(pid) => {
            const newId = handleAddChild(pid, 'Nuovo nodo');
            setSelectedNodeId(newId);
          }}
          onAddSibling={(nid) => {
            const newId = handleAddSibling(nid);
            if (newId) setSelectedNodeId(newId);
          }}
          onDeleteNode={handleDeleteNode}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Convert Mind Map Node to Synchronized Task Modal */}
      <ConvertNodeToTaskModal
        open={Boolean(convertNodeId)}
        node={convertNodeId ? doc.nodes[convertNodeId] ?? null : null}
        sourceProjectTitle={doc.title}
        taskBoardProjects={allProjects.filter(
          (p) => !p.isTrashed && p.id !== doc.id && p.type === 'taskboard'
        )}
        onClose={() => setConvertNodeId(null)}
        onConfirm={(payload) => {
          if (!convertNodeId) return;
          const node = latestDocRef.current.nodes[convertNodeId];
          if (!node) return;
          const res = onConvertNodeToTask(doc.id, node, payload);
          handleUpdateNode(
            convertNodeId,
            { linkedTask: { projectId: res.boardProjectId, taskId: res.taskId } },
            true
          );
          setAiToast({
            kind: 'info',
            text: `Nodo inviato a «${res.boardTitle}» con sincronizzazione attiva.`,
          });
        }}
      />

      {/* Structured Document Modal (H1, H2, H3 + Notes) */}
      <DocumentModal
        open={documentModalOpen}
        project={doc}
        onClose={() => setDocumentModalOpen(false)}
      />

      {/* Full Export Modal (PNG 2x, SVG, PDF A4, Markdown) */}
      <ExportModal
        open={exportModalOpen}
        project={doc}
        settings={settings}
        onClose={() => setExportModalOpen(false)}
      />

      {/* Fullscreen Interactive Mind Map Presentation Mode */}
      <PresentationOverlay
        open={presentationOpen}
        project={doc}
        settings={settings}
        onClose={() => setPresentationOpen(false)}
      />
    </div>
  );
};
