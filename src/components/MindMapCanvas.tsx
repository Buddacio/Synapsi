import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronRight,
  Eraser,
  FileText,
  Focus,
  Keyboard,
  Link2,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  InkPoint,
  InkStroke,
  MindNode,
  Point2D,
  Project,
} from '../types/mindmap';
import {
  buildTaperedOrganicBranchPath,
  computeCaptureLayout,
  computeOrganicLayout,
  computeRadialLayout,
  computeSpeedLayout,
  describeAnnularSector,
  describeArcPath,
  getChildren,
  getDescendantIds,
  PositionedNode,
} from '../utils/layoutEngine';
import { getContrastText, getNodeEffectiveColor, tintHex } from '../utils/palette';
import { createId } from '../db/storage';

export type CanvasTool = 'select' | 'pen' | 'eraser';

export interface MindMapCanvasHandle {
  centerView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface MindMapCanvasProps {
  project: Project;
  settings: AppSettings;
  selectedNodeId: string | null;
  activeTool: CanvasTool;
  penColor: string;
  penWidth: number;
  onChangeTool: (tool: CanvasTool) => void;
  onChangePenColor: (color: string) => void;
  onChangePenWidth: (width: number) => void;
  onSelectNode: (id: string | null) => void;
  onUpdateNode: (id: string, patch: Partial<MindNode>, commitHistory?: boolean) => void;
  onUpdateMultipleNodes: (
    patches: Record<string, Partial<MindNode>>,
    commitHistory?: boolean
  ) => void;
  onAddChild: (parentId: string, text?: string, extra?: Partial<MindNode>) => string;
  onAddSibling: (nodeId: string) => string | null;
  onDeleteNode: (nodeId: string) => void;
  onAddCustomLink: (sourceId: string, targetId: string) => void;
  onRemoveCustomLink: (linkId: string) => void;
  onAddStroke: (stroke: InkStroke) => void;
  onRemoveStroke: (strokeId: string) => void;
  onClearStrokes: () => void;
  onResetOrganicPositions: () => void;
  aiBusyNodeId?: string | null;
  onOpenNodeContextMenu?: (nodeId: string, pos: { x: number; y: number }) => void;
}

const PEN_COLORS = ['#0F172A', '#2563EB', '#E11D48', '#0D9488', '#D97706', '#7C3AED'];

/**
 * Renders a smooth variable-width ink stroke path using pressure values.
 */
function buildInkPath(points: InkPoint[], baseWidth: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const r = Math.max(1.2, baseWidth * (points[0].pressure || 0.5));
    return `M ${points[0].x - r} ${points[0].y} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`;
  }
  const left: Point2D[] = [];
  const right: Point2D[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const pressure = p.pressure > 0.05 ? p.pressure : 0.55;
    const halfW = Math.max(0.8, baseWidth * (0.45 + pressure * 0.85));
    left.push({ x: p.x + nx * halfW, y: p.y + ny * halfW });
    right.push({ x: p.x - nx * halfW, y: p.y - ny * halfW });
  }

  const d: string[] = [`M ${left[0].x.toFixed(1)} ${left[0].y.toFixed(1)}`];
  for (let i = 1; i < left.length; i++) {
    d.push(`L ${left[i].x.toFixed(1)} ${left[i].y.toFixed(1)}`);
  }
  for (let i = right.length - 1; i >= 0; i--) {
    d.push(`L ${right[i].x.toFixed(1)} ${right[i].y.toFixed(1)}`);
  }
  d.push('Z');
  return d.join(' ');
}

export const MindMapCanvas = React.forwardRef<MindMapCanvasHandle, MindMapCanvasProps>(
  (
    {
      project,
      settings,
      selectedNodeId,
      activeTool,
      penColor,
      penWidth,
      onChangeTool,
      onChangePenColor,
      onChangePenWidth,
      onSelectNode,
      onUpdateNode,
      onUpdateMultipleNodes,
      onAddChild,
      onAddSibling,
      onDeleteNode,
      onAddCustomLink,
      onRemoveCustomLink,
      onAddStroke,
      onRemoveStroke,
      onClearStrokes,
      onResetOrganicPositions,
      aiBusyNodeId,
      onOpenNodeContextMenu,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);

    // Camera viewport state
    const [camera, setCamera] = useState({ x: 0, y: 0, scale: 1 });
    const [viewportSize, setViewportSize] = useState({ width: 1200, height: 760 });
    const [spacePressed, setSpacePressed] = useState(false);

    // Inline editing state
    const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
    const [editingDraft, setEditingDraft] = useState('');
    const editInputRef = useRef<HTMLInputElement>(null);

    // Capture quick-add bar
    const [quickBubbleText, setQuickBubbleText] = useState('');
    const [showSpeedHints, setShowSpeedHints] = useState(true);
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

    // Accessibility font override & Focus Mode active branch set
    const resolveNodeFont = useCallback(
      (nodeFont: string) => {
        if (settings.accessibilityFont === 'atkinson') {
          return '"Atkinson Hyperlegible", ui-sans-serif, sans-serif';
        }
        if (settings.accessibilityFont === 'opendyslexic') {
          return '"OpenDyslexic", "Atkinson Hyperlegible", ui-sans-serif, sans-serif';
        }
        return nodeFont;
      },
      [settings.accessibilityFont]
    );

    const focusedNodeIds = useMemo<Set<string> | null>(() => {
      if (!settings.focusMode || !selectedNodeId || !project.nodes[selectedNodeId]) {
        return null;
      }
      const set = new Set<string>([selectedNodeId]);
      // Include ancestors up to root
      let cursor = project.nodes[selectedNodeId];
      let guard = 0;
      while (cursor?.parentId && guard < 40) {
        set.add(cursor.parentId);
        cursor = project.nodes[cursor.parentId];
        guard++;
      }
      // Include all descendants of the selected node
      for (const descId of getDescendantIds(project.nodes, selectedNodeId)) {
        set.add(descId);
      }
      return set;
    }, [settings.focusMode, selectedNodeId, project.nodes]);

    const getFocusOpacity = (nodeId: string, base = 1) =>
      !focusedNodeIds || focusedNodeIds.has(nodeId) ? base : Math.min(base, 0.14);

    // Active drag interactions
    const interactionRef = useRef<
      | { type: 'none' }
      | { type: 'pan'; startClient: Point2D; startCam: { x: number; y: number } }
      | {
          type: 'dragNode';
          nodeId: string;
          mode: 'organic' | 'capture';
          offset: Point2D;
          moved: boolean;
        }
      | {
          type: 'linkBubble';
          sourceId: string;
          currentWorld: Point2D;
        }
      | {
          type: 'radialResize';
          leftId: string;
          rightId: string;
          parentStartAngle: number;
          parentSpan: number;
          totalSiblingWeight: number;
          combinedPairWeight: number;
          pairStartAngle: number;
          moved: boolean;
        }
      | {
          type: 'drawInk';
          points: InkPoint[];
        }
    >({ type: 'none' });

    const [liveLinkLine, setLiveLinkLine] = useState<{ from: Point2D; to: Point2D } | null>(null);
    const [liveStroke, setLiveStroke] = useState<InkPoint[] | null>(null);

    const view =
      project.activeView === 'kanban' || project.activeView === 'whiteboard'
        ? 'organic'
        : project.activeView;
    const isDark = settings.theme === 'dark';

    // Track container dimensions
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setViewportSize({ width: rect.width, height: rect.height });
        }
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    // Compute layouts based on active view
    const graphLayout = useMemo<Record<string, PositionedNode>>(() => {
      if (view === 'speed') return computeSpeedLayout(project.nodes, project.rootId);
      if (view === 'capture') return computeCaptureLayout(project.nodes, project.rootId);
      if (view === 'organic') return computeOrganicLayout(project.nodes, project.rootId);
      return {};
    }, [project.nodes, project.rootId, view]);

    const radialData = useMemo(() => {
      if (view !== 'radial') return null;
      return computeRadialLayout(project.nodes, project.rootId);
    }, [project.nodes, project.rootId, view]);

    // Coordinate conversion helpers
    const clientToWorld = useCallback(
      (clientX: number, clientY: number): Point2D => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return { x: 0, y: 0 };
        const sx = clientX - rect.left - rect.width / 2;
        const sy = clientY - rect.top - rect.height / 2;
        return {
          x: (sx - camera.x) / camera.scale,
          y: (sy - camera.y) / camera.scale,
        };
      },
      [camera]
    );

    // Center & fit view cleanly inside viewport
    const centerView = useCallback(() => {
      const w = viewportSize.width || 1100;
      const h = viewportSize.height || 700;

      if (view === 'radial' && radialData) {
        const maxR =
          Object.values(radialData.sectors).reduce(
            (m, s) => Math.max(m, s.outerRadius),
            radialData.rootRadius
          ) + 64;
        const scale = Math.min(1.15, Math.max(0.35, Math.min(w, h) / (maxR * 2.12)));
        setCamera({ x: 0, y: 0, scale });
        return;
      }

      const nodesList = Object.values(graphLayout);
      if (nodesList.length === 0) {
        setCamera({ x: 0, y: 0, scale: 1 });
        return;
      }

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of nodesList) {
        minX = Math.min(minX, p.x - p.width / 2);
        maxX = Math.max(maxX, p.x + p.width / 2);
        minY = Math.min(minY, p.y - p.height / 2);
        maxY = Math.max(maxY, p.y + p.height / 2);
      }

      const contentW = Math.max(260, maxX - minX + 160);
      const contentH = Math.max(200, maxY - minY + 160);
      const scale = Math.min(1.15, Math.max(0.32, Math.min(w / contentW, h / contentH)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;

      setCamera({
        x: -cx * scale,
        y: -cy * scale,
        scale,
      });
    }, [graphLayout, radialData, view, viewportSize]);

    // Auto-center when switching project or switching view mode
    const lastCenteredKeyRef = useRef<string>('');
    useEffect(() => {
      const key = `${project.id}:${view}`;
      if (lastCenteredKeyRef.current !== key && viewportSize.width > 100) {
        lastCenteredKeyRef.current = key;
        centerView();
      }
    }, [project.id, view, viewportSize.width, centerView]);

    useImperativeHandle(
      ref,
      () => ({
        centerView,
        zoomIn: () =>
          setCamera((c) => ({ ...c, scale: Math.min(2.8, Number((c.scale * 1.18).toFixed(3))) })),
        zoomOut: () =>
          setCamera((c) => ({ ...c, scale: Math.max(0.2, Number((c.scale / 1.18).toFixed(3))) })),
      }),
      [centerView]
    );

    // Focus inline edit input when opened
    useEffect(() => {
      if (editingNodeId) {
        requestAnimationFrame(() => {
          editInputRef.current?.focus();
          editInputRef.current?.select();
        });
      }
    }, [editingNodeId]);

    const startInlineEdit = useCallback(
      (nodeId: string) => {
        const n = project.nodes[nodeId];
        if (!n) return;
        setEditingNodeId(nodeId);
        setEditingDraft(n.text);
      },
      [project.nodes]
    );

    const commitInlineEdit = useCallback(() => {
      if (!editingNodeId) return;
      const trimmed = editingDraft.trim();
      if (trimmed) {
        onUpdateNode(editingNodeId, { text: trimmed }, true);
      }
      setEditingNodeId(null);
    }, [editingNodeId, editingDraft, onUpdateNode]);

    // Wheel zoom centered at cursor
    const handleWheel = useCallback((e: React.WheelEvent) => {
      e.preventDefault();
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;

      setCamera((prev) => {
        const nextScale = Math.min(2.8, Math.max(0.2, prev.scale * factor));
        const mx = e.clientX - rect.left - rect.width / 2;
        const my = e.clientY - rect.top - rect.height / 2;
        const wx = (mx - prev.x) / prev.scale;
        const wy = (my - prev.y) / prev.scale;
        return {
          scale: nextScale,
          x: mx - wx * nextScale,
          y: my - wy * nextScale,
        };
      });
    }, []);

    // Global keyboard shortcuts (Speed Map + general navigation + Space pan)
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable);

        if (e.code === 'Space' && !isTyping && !editingNodeId) {
          if (view === 'speed' && selectedNodeId) {
            e.preventDefault();
            startInlineEdit(selectedNodeId);
            return;
          }
          setSpacePressed(true);
          return;
        }

        if (isTyping || editingNodeId) return;

        // Global shortcuts when a node is selected
        if (!selectedNodeId) return;
        const selNode = project.nodes[selectedNodeId];
        if (!selNode) return;

        if (e.key === 'Tab') {
          e.preventDefault();
          const newId = onAddChild(selectedNodeId, 'Nuovo nodo');
          onSelectNode(newId);
          setEditingNodeId(newId);
          setEditingDraft('Nuovo nodo');
          return;
        }

        if (e.key === 'Enter') {
          e.preventDefault();
          if (selNode.parentId === null) {
            const newId = onAddChild(selectedNodeId, 'Nuova idea');
            onSelectNode(newId);
            setEditingNodeId(newId);
            setEditingDraft('Nuova idea');
          } else {
            const newId = onAddSibling(selectedNodeId);
            if (newId) {
              onSelectNode(newId);
              setEditingNodeId(newId);
              setEditingDraft('Nuovo nodo');
            }
          }
          return;
        }

        if (e.key === 'F2') {
          e.preventDefault();
          startInlineEdit(selectedNodeId);
          return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (selectedNodeId !== project.rootId) {
            e.preventDefault();
            onDeleteNode(selectedNodeId);
          }
          return;
        }

        // Arrow navigation (especially powerful in Speed Map & Organic)
        if (
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown'
        ) {
          e.preventDefault();
          if (e.key === 'ArrowLeft') {
            if (selNode.parentId) {
              onSelectNode(selNode.parentId);
            }
            return;
          }
          if (e.key === 'ArrowRight') {
            if (selNode.collapsed) {
              onUpdateNode(selNode.id, { collapsed: false }, false);
            }
            const kids = getChildren(project.nodes, selNode.id);
            if (kids.length > 0) {
              onSelectNode(kids[0].id);
            }
            return;
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            if (!selNode.parentId) {
              const kids = getChildren(project.nodes, selNode.id);
              if (kids.length > 0) {
                onSelectNode(e.key === 'ArrowUp' ? kids[0].id : kids[kids.length - 1].id);
              }
              return;
            }
            const siblings = getChildren(project.nodes, selNode.parentId);
            const idx = siblings.findIndex((s) => s.id === selNode.id);
            if (idx >= 0) {
              const nextIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
              if (nextIdx >= 0 && nextIdx < siblings.length) {
                onSelectNode(siblings[nextIdx].id);
                return;
              }
            }
            // Fallback to spatially nearest visible node in that vertical direction
            const curPos = graphLayout[selNode.id];
            if (curPos) {
              const candidates = Object.values(graphLayout).filter((p) =>
                e.key === 'ArrowUp' ? p.y < curPos.y - 10 : p.y > curPos.y + 10
              );
              if (candidates.length > 0) {
                candidates.sort(
                  (a, b) =>
                    Math.hypot(a.x - curPos.x, (a.y - curPos.y) * 1.4) -
                    Math.hypot(b.x - curPos.x, (b.y - curPos.y) * 1.4)
                );
                onSelectNode(candidates[0].id);
              }
            }
          }
        }
      };

      const handleKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') {
          setSpacePressed(false);
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
      };
    }, [
      editingNodeId,
      graphLayout,
      onAddChild,
      onAddSibling,
      onDeleteNode,
      onSelectNode,
      onUpdateNode,
      project.nodes,
      project.rootId,
      selectedNodeId,
      startInlineEdit,
      view,
    ]);

    // Background Pointer Down (Pan or Pen Draw)
    const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      if (editingNodeId) {
        commitInlineEdit();
      }

      const isPenAutoDraw = e.pointerType === 'pen' && settings.stylusDrawByDefault;
      const shouldDraw = (activeTool === 'pen' || isPenAutoDraw) && e.button === 0 && !spacePressed;

      if (shouldDraw && activeTool !== 'eraser') {
        e.currentTarget.setPointerCapture(e.pointerId);
        const pt = clientToWorld(e.clientX, e.clientY);
        const startPt: InkPoint = { x: pt.x, y: pt.y, pressure: e.pressure || 0.55 };
        interactionRef.current = { type: 'drawInk', points: [startPt] };
        setLiveStroke([startPt]);
        return;
      }

      if (activeTool === 'eraser') return;

      // Middle click or primary click on empty background starts Pan
      if (e.button === 0 || e.button === 1) {
        e.currentTarget.setPointerCapture(e.pointerId);
        interactionRef.current = {
          type: 'pan',
          startClient: { x: e.clientX, y: e.clientY },
          startCam: { x: camera.x, y: camera.y },
        };
      }
    };

    const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      const state = interactionRef.current;
      if (state.type === 'none') return;

      if (state.type === 'pan') {
        const dx = e.clientX - state.startClient.x;
        const dy = e.clientY - state.startClient.y;
        setCamera((c) => ({ ...c, x: state.startCam.x + dx, y: state.startCam.y + dy }));
        return;
      }

      if (state.type === 'drawInk') {
        const pt = clientToWorld(e.clientX, e.clientY);
        const last = state.points[state.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 2.2) {
          const nextPt: InkPoint = { x: pt.x, y: pt.y, pressure: e.pressure || 0.55 };
          state.points.push(nextPt);
          setLiveStroke([...state.points]);
        }
        return;
      }

      if (state.type === 'dragNode') {
        const world = clientToWorld(e.clientX, e.clientY);
        const nx = Math.round(world.x - state.offset.x);
        const ny = Math.round(world.y - state.offset.y);
        state.moved = true;
        if (state.mode === 'organic') {
          onUpdateNode(state.nodeId, { organicPos: { x: nx, y: ny } }, false);
        } else {
          onUpdateNode(state.nodeId, { capturePos: { x: nx, y: ny } }, false);
        }
        return;
      }

      if (state.type === 'linkBubble') {
        const world = clientToWorld(e.clientX, e.clientY);
        state.currentWorld = world;
        const src = graphLayout[state.sourceId];
        if (src) {
          setLiveLinkLine({ from: { x: src.x, y: src.y }, to: world });
        }
        return;
      }

      if (state.type === 'radialResize') {
        const world = clientToWorld(e.clientX, e.clientY);
        let angle = Math.atan2(world.y, world.x);
        // Normalize angle relative to pairStartAngle
        while (angle < state.pairStartAngle) angle += Math.PI * 2;
        while (angle > state.pairStartAngle + Math.PI * 2) angle -= Math.PI * 2;

        const pairSpan =
          (state.combinedPairWeight / state.totalSiblingWeight) * state.parentSpan;
        const rel = angle - state.pairStartAngle;
        const clampedRatio = Math.min(0.84, Math.max(0.16, rel / Math.max(0.05, pairSpan)));

        const leftW = Number((state.combinedPairWeight * clampedRatio).toFixed(2));
        const rightW = Number((state.combinedPairWeight * (1 - clampedRatio)).toFixed(2));
        state.moved = true;

        onUpdateMultipleNodes(
          {
            [state.leftId]: { radialWeight: Math.max(0.25, leftW) },
            [state.rightId]: { radialWeight: Math.max(0.25, rightW) },
          },
          false
        );
      }
    };

    const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
      const state = interactionRef.current;
      if (state.type === 'none') return;

      if (state.type === 'drawInk') {
        if (state.points.length >= 2) {
          onAddStroke({
            id: createId('ink'),
            color: penColor,
            width: penWidth,
            points: state.points,
          });
        }
        setLiveStroke(null);
      } else if (state.type === 'dragNode' && state.moved) {
        const node = project.nodes[state.nodeId];
        if (node) {
          onUpdateNode(
            state.nodeId,
            state.mode === 'organic'
              ? { organicPos: node.organicPos }
              : { capturePos: node.capturePos },
            true
          );
        }
      } else if (state.type === 'linkBubble') {
        const world = clientToWorld(e.clientX, e.clientY);
        // Check if released over another bubble
        for (const pos of Object.values(graphLayout)) {
          if (pos.id === state.sourceId) continue;
          const r = pos.width / 2 + 8;
          if (Math.hypot(world.x - pos.x, world.y - pos.y) <= r) {
            onAddCustomLink(state.sourceId, pos.id);
            break;
          }
        }
        setLiveLinkLine(null);
      } else if (state.type === 'radialResize' && state.moved) {
        const ln = project.nodes[state.leftId];
        const rn = project.nodes[state.rightId];
        if (ln && rn) {
          onUpdateMultipleNodes(
            {
              [state.leftId]: { radialWeight: ln.radialWeight },
              [state.rightId]: { radialWeight: rn.radialWeight },
            },
            true
          );
        }
      }

      interactionRef.current = { type: 'none' };
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if not captured
      }
    };

    // Double click empty space in Capture Map spawns a new floating bubble right there!
    const handleBackgroundDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
      if (e.target !== svgRef.current && (e.target as Element).getAttribute('data-bg') !== 'true') {
        return;
      }
      if (view === 'capture' && activeTool === 'select') {
        const pt = clientToWorld(e.clientX, e.clientY);
        const newId = onAddChild(project.rootId, 'Nuova idea', {
          shape: 'bubble',
          capturePos: { x: Math.round(pt.x), y: Math.round(pt.y) },
        });
        onSelectNode(newId);
        setEditingNodeId(newId);
        setEditingDraft('Nuova idea');
      }
    };

    const handleQuickBubbleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const text = quickBubbleText.trim();
      if (!text) return;
      const angle = Math.random() * Math.PI * 2;
      const dist = 175 + Math.random() * 140;
      const newId = onAddChild(selectedNodeId || project.rootId, text, {
        shape: 'bubble',
        capturePos: {
          x: Math.round(Math.cos(angle) * dist),
          y: Math.round(Math.sin(angle) * dist),
        },
      });
      setQuickBubbleText('');
      onSelectNode(newId);
    };

    // Start dragging a node (Organic or Capture)
    const handleNodePointerDown = (
      e: React.PointerEvent,
      nodeId: string,
      pos: PositionedNode
    ) => {
      if (activeTool === 'pen' || activeTool === 'eraser') return;
      if (e.pointerType === 'pen' && settings.stylusDrawByDefault) return;
      if (spacePressed || e.button !== 0) return;

      e.stopPropagation();
      onSelectNode(nodeId);

      if (view === 'organic' || view === 'capture') {
        svgRef.current?.setPointerCapture(e.pointerId);
        const world = clientToWorld(e.clientX, e.clientY);
        interactionRef.current = {
          type: 'dragNode',
          nodeId,
          mode: view,
          offset: { x: world.x - pos.x, y: world.y - pos.y },
          moved: false,
        };
      }
    };

    // Start dragging a Capture Map link handle
    const handleStartLinkDrag = (e: React.PointerEvent, sourceId: string) => {
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const src = graphLayout[sourceId];
      const world = clientToWorld(e.clientX, e.clientY);
      interactionRef.current = {
        type: 'linkBubble',
        sourceId,
        currentWorld: world,
      };
      if (src) {
        setLiveLinkLine({ from: { x: src.x, y: src.y }, to: world });
      }
    };

    // Render individual node in Organic or Speed Map
    const renderStandardNode = (pos: PositionedNode) => {
      const node = project.nodes[pos.id];
      if (!node) return null;
      const isRoot = node.id === project.rootId;
      const isSelected = selectedNodeId === node.id;
      const isHovered = hoveredNodeId === node.id;
      const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, settings.paletteId);
      const kids = getChildren(project.nodes, node.id);

      const fillBg = isRoot
        ? isDark
          ? '#F8FAFC'
          : '#0F172A'
        : view === 'organic' && node.shape === 'underline'
          ? 'transparent'
          : pos.depth === 1
            ? color
            : isDark
              ? '#1E293B'
              : '#FFFFFF';

      const textColor = isRoot
        ? isDark
          ? '#0F172A'
          : '#FFFFFF'
        : view === 'organic' && node.shape === 'underline'
          ? isDark
            ? '#F1F5F9'
            : '#0F172A'
          : pos.depth === 1
            ? getContrastText(color)
            : isDark
              ? '#F1F5F9'
              : '#0F172A';

      const rx =
        node.shape === 'pill'
          ? pos.height / 2
          : node.shape === 'ellipse'
            ? pos.height / 2
            : node.shape === 'bubble'
              ? 24
              : 10;

      const x0 = pos.x - pos.width / 2;
      const y0 = pos.y - pos.height / 2;

      return (
        <g
          key={node.id}
          transform={`translate(${pos.x}, ${pos.y})`}
          opacity={getFocusOpacity(node.id)}
          style={{ transition: 'opacity 220ms ease' }}
          onPointerDown={(e) => handleNodePointerDown(e, node.id, pos)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSelectNode(node.id);
            onOpenNodeContextMenu?.(node.id, { x: e.clientX, y: e.clientY });
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            startInlineEdit(node.id);
          }}
          onPointerEnter={() => setHoveredNodeId(node.id)}
          onPointerLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
          className={view === 'organic' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
        >
          {/* Selection halo */}
          {isSelected && (
            <rect
              x={-pos.width / 2 - 5}
              y={-pos.height / 2 - 5}
              width={pos.width + 10}
              height={pos.height + 10}
              rx={rx + 4}
              fill="none"
              stroke="#2563EB"
              strokeWidth={2.2}
              strokeDasharray={view === 'speed' ? undefined : '5 3'}
            />
          )}

          {/* Node Shape */}
          {node.shape === 'diamond' ? (
            <polygon
              points={`0,${-pos.height / 2 - 6} ${pos.width / 2 + 12},0 0,${pos.height / 2 + 6} ${-pos.width / 2 - 12},0`}
              fill={fillBg}
              stroke={color}
              strokeWidth={pos.depth === 1 ? 0 : 2}
              filter="url(#nodeShadow)"
            />
          ) : node.shape === 'ellipse' ? (
            <ellipse
              cx={0}
              cy={0}
              rx={pos.width / 2 + 4}
              ry={pos.height / 2 + 2}
              fill={fillBg}
              stroke={color}
              strokeWidth={isRoot || pos.depth === 1 ? 0 : 2}
              filter="url(#nodeShadow)"
            />
          ) : node.shape === 'underline' && view === 'organic' && !isRoot ? (
            <g>
              <rect
                x={-pos.width / 2}
                y={-pos.height / 2}
                width={pos.width}
                height={pos.height}
                fill="transparent"
              />
              <line
                x1={-pos.width / 2 + 6}
                y1={pos.height / 2 - 2}
                x2={pos.width / 2 - 6}
                y2={pos.height / 2 - 2}
                stroke={color}
                strokeWidth={3.5}
                strokeLinecap="round"
              />
            </g>
          ) : (
            <rect
              x={-pos.width / 2}
              y={-pos.height / 2}
              width={pos.width}
              height={pos.height}
              rx={rx}
              fill={fillBg}
              stroke={isRoot ? 'none' : color}
              strokeWidth={pos.depth === 1 ? 0 : 1.8}
              filter="url(#nodeShadow)"
            />
          )}

          {/* Progress strip inside bottom of node */}
          {node.progress > 0 && node.shape !== 'diamond' && node.shape !== 'underline' && (
            <g transform={`translate(${-pos.width / 2 + 12}, ${pos.height / 2 - 7})`}>
              <rect
                width={pos.width - 24}
                height={3.5}
                rx={1.75}
                fill={pos.depth === 1 || isRoot ? 'rgba(255,255,255,0.28)' : 'rgba(148,163,184,0.25)'}
              />
              <rect
                width={((pos.width - 24) * Math.min(100, node.progress)) / 100}
                height={3.5}
                rx={1.75}
                fill={pos.depth === 1 || isRoot ? '#FFFFFF' : color}
              />
            </g>
          )}

          {/* Node Inner Content via foreignObject */}
          <foreignObject
            x={-pos.width / 2}
            y={-pos.height / 2}
            width={pos.width}
            height={pos.height}
            className="pointer-events-none select-none overflow-visible"
          >
            <div className="w-full h-full flex flex-col items-center justify-center px-3 py-1.5 text-center">
              {node.image && (
                <img
                  src={node.image}
                  alt={node.text}
                  referrerPolicy="no-referrer"
                  className="w-full h-14 object-cover rounded-md mb-1.5"
                />
              )}
              <div className="flex items-center justify-center gap-1.5 max-w-full">
                {node.progress >= 100 && (
                  <span
                    className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"
                    title="Completato"
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={3.5} />
                  </span>
                )}
                {node.icon && <span className="text-base leading-none shrink-0">{node.icon}</span>}
                <span
                  className="font-medium leading-tight break-words line-clamp-2"
                  style={{
                    fontFamily: resolveNodeFont(node.font),
                    fontSize: `${node.fontSize}px`,
                    color: textColor,
                    fontWeight: isRoot || pos.depth === 1 ? 600 : 500,
                  }}
                >
                  {node.text}
                </span>
                {node.notes.trim() && (
                  <FileText
                    className="w-3 h-3 shrink-0 opacity-70"
                    style={{ color: textColor }}
                  />
                )}
              </div>
            </div>
          </foreignObject>

          {/* Collapse / Expand badge */}
          {kids.length > 0 && !isRoot && (
            <g
              transform={`translate(${pos.side === -1 ? -pos.width / 2 - 11 : pos.width / 2 + 11}, 0)`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onUpdateNode(node.id, { collapsed: !node.collapsed }, false);
              }}
              className="cursor-pointer"
            >
              <circle
                r={9.5}
                fill={isDark ? '#0F172A' : '#FFFFFF'}
                stroke={color}
                strokeWidth={1.6}
              />
              {node.collapsed ? (
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={9}
                  fontWeight={700}
                  fill={color}
                  className="font-mono select-none"
                >
                  {kids.length}
                </text>
              ) : (
                <line x1={-3.5} y1={0} x2={3.5} y2={0} stroke={color} strokeWidth={1.8} />
              )}
            </g>
          )}

          {/* Quick Add Child '+' and AI Sparkle Menu buttons on hover/select */}
          {(isSelected || isHovered || aiBusyNodeId === node.id) && activeTool === 'select' && (
            <>
              <g
                transform={`translate(${
                  isRoot
                    ? pos.width / 2 + 14
                    : pos.side === -1
                      ? -pos.width / 2 - (kids.length > 0 ? 31 : 14)
                      : pos.width / 2 + (kids.length > 0 ? 31 : 14)
                }, 0)`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  const newId = onAddChild(node.id, 'Nuovo nodo');
                  onSelectNode(newId);
                  setEditingNodeId(newId);
                  setEditingDraft('Nuovo nodo');
                }}
                className="cursor-pointer"
              >
                <title>Aggiungi figlio</title>
                <circle r={10} fill="#2563EB" />
                <line x1={-4} y1={0} x2={4} y2={0} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
                <line x1={0} y1={-4} x2={0} y2={4} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
              </g>

              {onOpenNodeContextMenu && (
                <g
                  transform={`translate(${pos.width / 2 - 4}, ${-pos.height / 2 - 12})`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectNode(node.id);
                    onOpenNodeContextMenu(node.id, { x: e.clientX, y: e.clientY + 6 });
                  }}
                  className="cursor-pointer"
                >
                  <title>Menu AI su questo nodo (o tasto destro)</title>
                  <circle
                    r={11}
                    fill={aiBusyNodeId === node.id ? '#7C3AED' : '#0F172A'}
                    stroke="#FFFFFF"
                    strokeWidth={1.6}
                  />
                  <foreignObject x={-6} y={-6} width={12} height={12} className="pointer-events-none">
                    <Sparkles className="w-3 h-3 text-white" />
                  </foreignObject>
                </g>
              )}
            </>
          )}

          {/* Inline Editor Overlay */}
          {editingNodeId === node.id && (
            <foreignObject
              x={x0 - pos.x - 16}
              y={y0 - pos.y - 4}
              width={pos.width + 32}
              height={Math.max(44, pos.height + 8)}
              className="overflow-visible"
            >
              <input
                ref={editInputRef}
                type="text"
                value={editingDraft}
                onChange={(e) => setEditingDraft(e.target.value)}
                onBlur={commitInlineEdit}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    commitInlineEdit();
                  } else if (e.key === 'Escape') {
                    setEditingNodeId(null);
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    commitInlineEdit();
                    const nextId = onAddChild(node.id, 'Nuovo nodo');
                    onSelectNode(nextId);
                    setEditingNodeId(nextId);
                    setEditingDraft('Nuovo nodo');
                  }
                }}
                className="w-full h-full px-3 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-2 border-blue-600 shadow-lg text-center text-sm font-medium focus:outline-none"
              />
            </foreignObject>
          )}
        </g>
      );
    };

    // Render Capture Map floating bubble
    const renderCaptureBubble = (pos: PositionedNode) => {
      const node = project.nodes[pos.id];
      if (!node) return null;
      const isRoot = node.id === project.rootId;
      const isSelected = selectedNodeId === node.id;
      const isHovered = hoveredNodeId === node.id;
      const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, settings.paletteId);
      const r = pos.width / 2;
      const bg = isRoot
        ? isDark
          ? '#F8FAFC'
          : '#0F172A'
        : isDark
          ? color
          : tintHex(color, 0.12);
      const textCol = isRoot ? (isDark ? '#0F172A' : '#FFFFFF') : getContrastText(bg);
      const progressCircumference = 2 * Math.PI * (r - 4);
      const progressOffset = progressCircumference * (1 - node.progress / 100);

      return (
        <g
          key={node.id}
          transform={`translate(${pos.x}, ${pos.y})`}
          opacity={getFocusOpacity(node.id)}
          style={{ transition: 'opacity 220ms ease' }}
          onPointerDown={(e) => handleNodePointerDown(e, node.id, pos)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSelectNode(node.id);
            onOpenNodeContextMenu?.(node.id, { x: e.clientX, y: e.clientY });
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            startInlineEdit(node.id);
          }}
          onPointerEnter={() => setHoveredNodeId(node.id)}
          onPointerLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
          className="cursor-grab active:cursor-grabbing"
        >
          {isSelected && (
            <circle
              r={r + 6}
              fill="none"
              stroke="#2563EB"
              strokeWidth={2.5}
              strokeDasharray="6 4"
            />
          )}

          {/* Main Bubble */}
          <circle
            r={r}
            fill={bg}
            stroke={isRoot ? 'none' : color}
            strokeWidth={2}
            filter="url(#nodeShadow)"
          />

          {/* Progress Ring */}
          {node.progress > 0 && (
            <circle
              r={r - 4}
              fill="none"
              stroke={isRoot ? '#38BDF8' : '#FFFFFF'}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeDasharray={progressCircumference}
              strokeDashoffset={progressOffset}
              transform="rotate(-90)"
              opacity={0.9}
            />
          )}

          <foreignObject
            x={-r + 8}
            y={-r + 8}
            width={(r - 8) * 2}
            height={(r - 8) * 2}
            className="pointer-events-none select-none"
          >
            <div className="w-full h-full flex flex-col items-center justify-center text-center px-1 gap-1">
              {node.image ? (
                <img
                  src={node.image}
                  alt={node.text}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-white/50"
                />
              ) : (
                node.icon && <span className="text-xl leading-none">{node.icon}</span>
              )}
              <span
                className="font-semibold leading-tight break-words line-clamp-3"
                style={{
                  fontFamily: resolveNodeFont(node.font),
                  fontSize: `${Math.min(16, Math.max(11, node.fontSize - 1))}px`,
                  color: textCol,
                }}
              >
                {node.text}
              </span>
            </div>
          </foreignObject>

          {/* Connect Handle (drag to link any two bubbles!) */}
          {(isSelected || isHovered) && activeTool === 'select' && (
            <g
              transform={`translate(${r + 4}, 0)`}
              onPointerDown={(e) => handleStartLinkDrag(e, node.id)}
              className="cursor-crosshair"
            >
              <title>Trascina su un&apos;altra bolla per collegarle</title>
              <circle r={12} fill="#2563EB" stroke="#FFFFFF" strokeWidth={2} />
              <foreignObject x={-6} y={-6} width={12} height={12} className="pointer-events-none">
                <Link2 className="w-3 h-3 text-white" />
              </foreignObject>
            </g>
          )}

          {editingNodeId === node.id && (
            <foreignObject x={-90} y={-22} width={180} height={44} className="overflow-visible">
              <input
                ref={editInputRef}
                type="text"
                value={editingDraft}
                onChange={(e) => setEditingDraft(e.target.value)}
                onBlur={commitInlineEdit}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commitInlineEdit();
                  if (e.key === 'Escape') setEditingNodeId(null);
                }}
                className="w-full h-full px-3 rounded-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-2 border-blue-600 shadow-lg text-center text-sm font-medium focus:outline-none"
              />
            </foreignObject>
          )}
        </g>
      );
    };

    // Render Radial Map concentric rings & adjustable handles
    const renderRadialView = () => {
      if (!radialData) return null;
      const { rootRadius, sectors } = radialData;
      const root = project.nodes[project.rootId];
      if (!root) return null;

      // Gather boundary resize handles between adjacent siblings on the same ring
      const resizeHandles: {
        key: string;
        leftId: string;
        rightId: string;
        angle: number;
        radius: number;
        parentStartAngle: number;
        parentSpan: number;
        totalSiblingWeight: number;
        combinedPairWeight: number;
        pairStartAngle: number;
      }[] = [];

      Object.values(project.nodes).forEach((parentNode) => {
        if (parentNode.collapsed) return;
        const parentSec = sectors[parentNode.id];
        if (!parentSec) return;
        const kids = getChildren(project.nodes, parentNode.id);
        if (kids.length < 2) return;

        const parentSpan =
          parentNode.id === project.rootId
            ? Math.PI * 2
            : parentSec.endAngle - parentSec.startAngle;
        const totalW = kids.reduce((acc, k) => acc + Math.max(0.25, k.radialWeight ?? 1), 0);

        for (let i = 0; i < kids.length - 1; i++) {
          const leftKid = kids[i];
          const rightKid = kids[i + 1];
          const leftSec = sectors[leftKid.id];
          const rightSec = sectors[rightKid.id];
          if (!leftSec || !rightSec) continue;

          resizeHandles.push({
            key: `rh_${leftKid.id}_${rightKid.id}`,
            leftId: leftKid.id,
            rightId: rightKid.id,
            angle: leftSec.endAngle,
            radius: (leftSec.innerRadius + leftSec.outerRadius) / 2,
            parentStartAngle:
              parentNode.id === project.rootId ? -Math.PI / 2 : parentSec.startAngle,
            parentSpan,
            totalSiblingWeight: totalW,
            combinedPairWeight:
              Math.max(0.25, leftKid.radialWeight ?? 1) +
              Math.max(0.25, rightKid.radialWeight ?? 1),
            pairStartAngle: leftSec.startAngle,
          });
        }
      });

      const rootSelected = selectedNodeId === root.id;
      const rootCircumference = 2 * Math.PI * (rootRadius - 6);

      return (
        <g>
          {/* Sectors */}
          {Object.values(sectors).map((sec) => {
            if (sec.depth === 0) return null;
            const node = project.nodes[sec.id];
            if (!node) return null;
            const color = getNodeEffectiveColor(
              node.id,
              project.nodes,
              project.rootId,
              settings.paletteId
            );
            const isSelected = selectedNodeId === node.id;
            const fillHex =
              sec.depth === 1
                ? color
                : sec.depth === 2
                  ? isDark
                    ? tintHex(color, 0.14)
                    : tintHex(color, 0.32)
                  : isDark
                    ? tintHex(color, 0.25)
                    : tintHex(color, 0.56);
            const textColor = getContrastText(fillHex);

            const sectorPath = describeAnnularSector(
              sec.innerRadius,
              sec.outerRadius,
              sec.startAngle,
              sec.endAngle,
              0.012
            );

            // Progress arc along outer edge of wedge
            const padA = Math.min(0.025, (sec.endAngle - sec.startAngle) * 0.12);
            const availSpan = Math.max(0.01, sec.endAngle - sec.startAngle - padA * 2);
            const progressEnd = sec.startAngle + padA + (availSpan * node.progress) / 100;
            const trackPath = describeArcPath(
              sec.outerRadius - 6,
              sec.startAngle + padA,
              sec.endAngle - padA
            );
            const progressPath =
              node.progress > 0
                ? describeArcPath(sec.outerRadius - 6, sec.startAngle + padA, progressEnd)
                : '';

            const arcWidth = (sec.endAngle - sec.startAngle) * sec.midRadius;
            const labelW = Math.max(54, Math.min(138, arcWidth - 16));

            return (
              <g
                key={sec.id}
                opacity={getFocusOpacity(node.id)}
                style={{ transition: 'opacity 220ms ease' }}
                onPointerDown={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  onSelectNode(node.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectNode(node.id);
                  onOpenNodeContextMenu?.(node.id, { x: e.clientX, y: e.clientY });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  startInlineEdit(node.id);
                }}
                className="cursor-pointer"
              >
                <path
                  d={sectorPath}
                  fill={fillHex}
                  stroke={isSelected ? '#2563EB' : isDark ? '#0F172A' : '#FFFFFF'}
                  strokeWidth={isSelected ? 3.5 : 2}
                  className="transition-opacity hover:opacity-95"
                />

                {/* Progress Track & Bar */}
                <path
                  d={trackPath}
                  fill="none"
                  stroke={textColor === '#FFFFFF' ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.16)'}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                />
                {node.progress > 0 && (
                  <path
                    d={progressPath}
                    fill="none"
                    stroke={textColor === '#FFFFFF' ? '#FFFFFF' : '#0F172A'}
                    strokeWidth={4.5}
                    strokeLinecap="round"
                  />
                )}

                {/* Sector Label */}
                <foreignObject
                  x={sec.cx - labelW / 2}
                  y={sec.cy - 28}
                  width={labelW}
                  height={56}
                  className="pointer-events-none select-none"
                >
                  <div className="w-full h-full flex flex-col items-center justify-center text-center px-1">
                    <div className="flex items-center justify-center gap-1 max-w-full">
                      {node.icon && <span className="text-sm leading-none">{node.icon}</span>}
                      <span
                        className="font-semibold leading-tight line-clamp-2"
                        style={{
                          fontFamily: resolveNodeFont(node.font),
                          fontSize: `${Math.min(14, Math.max(10.5, node.fontSize - 1))}px`,
                          color: textColor,
                        }}
                      >
                        {node.text}
                      </span>
                    </div>
                    {node.progress > 0 && (
                      <span
                        className="font-mono text-[10px] tabular-nums opacity-85 mt-0.5"
                        style={{ color: textColor }}
                      >
                        {node.progress}%
                      </span>
                    )}
                  </div>
                </foreignObject>

                {/* Add child '+' on selected wedge outer rim */}
                {isSelected && activeTool === 'select' && (
                  <g
                    transform={`translate(${Math.cos(sec.midAngle) * (sec.outerRadius + 15)}, ${Math.sin(sec.midAngle) * (sec.outerRadius + 15)})`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const newId = onAddChild(node.id, 'Sotto-obiettivo');
                      onSelectNode(newId);
                      setEditingNodeId(newId);
                      setEditingDraft('Sotto-obiettivo');
                    }}
                    className="cursor-pointer"
                  >
                    <title>Aggiungi anello figlio</title>
                    <circle r={11} fill="#2563EB" stroke="#FFFFFF" strokeWidth={2} />
                    <line x1={-4} y1={0} x2={4} y2={0} stroke="#FFFFFF" strokeWidth={1.8} />
                    <line x1={0} y1={-4} x2={0} y2={4} stroke="#FFFFFF" strokeWidth={1.8} />
                  </g>
                )}

                {editingNodeId === node.id && (
                  <foreignObject
                    x={sec.cx - 84}
                    y={sec.cy - 20}
                    width={168}
                    height={40}
                    className="overflow-visible"
                  >
                    <input
                      ref={editInputRef}
                      type="text"
                      value={editingDraft}
                      onChange={(e) => setEditingDraft(e.target.value)}
                      onBlur={commitInlineEdit}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') commitInlineEdit();
                        if (e.key === 'Escape') setEditingNodeId(null);
                      }}
                      className="w-full h-full px-2.5 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-2 border-blue-600 shadow-lg text-center text-xs font-semibold focus:outline-none"
                    />
                  </foreignObject>
                )}
              </g>
            );
          })}

          {/* Draggable Angular Resize Handles between sibling wedges */}
          {activeTool === 'select' &&
            resizeHandles.map((h) => {
              const hx = Math.cos(h.angle) * h.radius;
              const hy = Math.sin(h.angle) * h.radius;
              return (
                <g
                  key={h.key}
                  transform={`translate(${hx}, ${hy})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    svgRef.current?.setPointerCapture(e.pointerId);
                    interactionRef.current = {
                      type: 'radialResize',
                      leftId: h.leftId,
                      rightId: h.rightId,
                      parentStartAngle: h.parentStartAngle,
                      parentSpan: h.parentSpan,
                      totalSiblingWeight: h.totalSiblingWeight,
                      combinedPairWeight: h.combinedPairWeight,
                      pairStartAngle: h.pairStartAngle,
                      moved: false,
                    };
                  }}
                  className="cursor-ew-resize group"
                >
                  <title>Trascina per regolare l&apos;ampiezza degli spicchi</title>
                  <circle r={11} fill="transparent" />
                  <circle
                    r={6}
                    fill={isDark ? '#0F172A' : '#FFFFFF'}
                    stroke="#2563EB"
                    strokeWidth={2}
                    className="opacity-85 group-hover:opacity-100"
                  />
                </g>
              );
            })}

          {/* Center Root Hub */}
          <g
            onPointerDown={(e) => {
              if (activeTool !== 'select') return;
              e.stopPropagation();
              onSelectNode(root.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectNode(root.id);
              onOpenNodeContextMenu?.(root.id, { x: e.clientX, y: e.clientY });
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startInlineEdit(root.id);
            }}
            className="cursor-pointer"
          >
            <circle
              r={rootRadius}
              fill={isDark ? '#F8FAFC' : '#0F172A'}
              stroke={rootSelected ? '#2563EB' : isDark ? '#334155' : '#E2E8F0'}
              strokeWidth={rootSelected ? 4 : 2}
              filter="url(#nodeShadow)"
            />
            {root.progress > 0 && (
              <circle
                r={rootRadius - 6}
                fill="none"
                stroke="#3B82F6"
                strokeWidth={4}
                strokeLinecap="round"
                strokeDasharray={rootCircumference}
                strokeDashoffset={rootCircumference * (1 - root.progress / 100)}
                transform="rotate(-90)"
              />
            )}
            <foreignObject
              x={-rootRadius + 12}
              y={-rootRadius + 12}
              width={(rootRadius - 12) * 2}
              height={(rootRadius - 12) * 2}
              className="pointer-events-none select-none"
            >
              <div className="w-full h-full flex flex-col items-center justify-center text-center gap-1">
                {root.icon && <span className="text-2xl leading-none">{root.icon}</span>}
                <span
                  className="font-bold leading-tight line-clamp-2"
                  style={{
                    fontFamily: resolveNodeFont(root.font),
                    fontSize: `${Math.min(16, root.fontSize)}px`,
                    color: isDark ? '#0F172A' : '#FFFFFF',
                  }}
                >
                  {root.text}
                </span>
                <span
                  className="font-mono text-[11px] tabular-nums opacity-75"
                  style={{ color: isDark ? '#334155' : '#CBD5E1' }}
                >
                  {root.progress}%
                </span>
              </div>
            </foreignObject>

            {editingNodeId === root.id && (
              <foreignObject x={-86} y={-20} width={172} height={40} className="overflow-visible">
                <input
                  ref={editInputRef}
                  type="text"
                  value={editingDraft}
                  onChange={(e) => setEditingDraft(e.target.value)}
                  onBlur={commitInlineEdit}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitInlineEdit();
                    if (e.key === 'Escape') setEditingNodeId(null);
                  }}
                  className="w-full h-full px-2.5 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-2 border-blue-600 shadow-lg text-center text-xs font-semibold focus:outline-none"
                />
              </foreignObject>
            )}
          </g>
        </g>
      );
    };

    const gridPatternId = `grid_${settings.gridStyle}_${isDark ? 'd' : 'l'}`;
    const cursorClass =
      activeTool === 'pen'
        ? 'cursor-crosshair'
        : activeTool === 'eraser'
          ? 'cursor-cell'
          : spacePressed
            ? 'cursor-grab active:cursor-grabbing'
            : 'cursor-default';

    return (
      <div
        ref={containerRef}
        className="relative flex-1 h-full overflow-hidden bg-slate-50 dark:bg-slate-950 synapsi-canvas-bg select-none"
        style={{ touchAction: 'none' }}
      >
        <svg
          ref={svgRef}
          className={`w-full h-full ${cursorClass}`}
          onWheel={handleWheel}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onDoubleClick={handleBackgroundDoubleClick}
        >
          <defs>
            <filter id="nodeShadow" x="-15%" y="-15%" width="130%" height="135%">
              <feDropShadow
                dx="0"
                dy="3"
                stdDeviation="5"
                floodColor={isDark ? '#000000' : '#0F172A'}
                floodOpacity={isDark ? '0.38' : '0.09'}
              />
            </filter>

            {settings.gridStyle === 'dots' && (
              <pattern
                id={gridPatternId}
                width={26 * camera.scale}
                height={26 * camera.scale}
                patternUnits="userSpaceOnUse"
                x={(viewportSize.width / 2 + camera.x) % (26 * camera.scale)}
                y={(viewportSize.height / 2 + camera.y) % (26 * camera.scale)}
              >
                <circle
                  cx={1.5}
                  cy={1.5}
                  r={1.15}
                  fill={isDark ? '#334155' : '#CBD5E1'}
                  opacity={0.75}
                />
              </pattern>
            )}

            {settings.gridStyle === 'lines' && (
              <pattern
                id={gridPatternId}
                width={32 * camera.scale}
                height={32 * camera.scale}
                patternUnits="userSpaceOnUse"
                x={(viewportSize.width / 2 + camera.x) % (32 * camera.scale)}
                y={(viewportSize.height / 2 + camera.y) % (32 * camera.scale)}
              >
                <path
                  d={`M ${32 * camera.scale} 0 L 0 0 0 ${32 * camera.scale}`}
                  fill="none"
                  stroke={isDark ? '#1E293B' : '#E2E8F0'}
                  strokeWidth={1}
                />
              </pattern>
            )}
          </defs>

          {/* Interactive Background Fill */}
          <rect
            data-bg="true"
            width="100%"
            height="100%"
            fill={settings.gridStyle === 'none' ? 'transparent' : `url(#${gridPatternId})`}
          />

          {/* World Transform Group */}
          <g
            transform={`translate(${viewportSize.width / 2 + camera.x}, ${
              viewportSize.height / 2 + camera.y
            }) scale(${camera.scale})`}
          >
            {/* 1. ORGANIC VIEW */}
            {view === 'organic' && (
              <g>
                {/* Tapered Tony Buzan Organic Branches */}
                {Object.values(graphLayout).map((pos) => {
                  const node = project.nodes[pos.id];
                  if (!node?.parentId) return null;
                  const parentPos = graphLayout[node.parentId];
                  if (!parentPos) return null;
                  const color = getNodeEffectiveColor(
                    node.id,
                    project.nodes,
                    project.rootId,
                    settings.paletteId
                  );

                  const startPt: Point2D = {
                    x:
                      parentPos.depth === 0
                        ? parentPos.x
                        : parentPos.x + (pos.x >= parentPos.x ? parentPos.width / 2 - 4 : -parentPos.width / 2 + 4),
                    y: parentPos.y,
                  };
                  const endPt: Point2D = {
                    x: pos.x + (pos.x >= parentPos.x ? -pos.width / 2 + 6 : pos.width / 2 - 6),
                    y: node.shape === 'underline' ? pos.y + pos.height / 2 - 2 : pos.y,
                  };

                  const taperedPath = buildTaperedOrganicBranchPath(startPt, endPt, pos.depth);
                  return (
                    <path
                      key={`branch_${node.id}`}
                      d={taperedPath}
                      fill={color}
                      opacity={getFocusOpacity(node.id, 0.92)}
                      style={{ transition: 'opacity 220ms ease' }}
                    />
                  );
                })}

                {/* Nodes */}
                {Object.values(graphLayout).map((pos) => renderStandardNode(pos))}
              </g>
            )}

            {/* 2. SPEED MAP VIEW */}
            {view === 'speed' && (
              <g>
                {Object.values(graphLayout).map((pos) => {
                  const node = project.nodes[pos.id];
                  if (!node?.parentId) return null;
                  const parentPos = graphLayout[node.parentId];
                  if (!parentPos) return null;
                  const color = getNodeEffectiveColor(
                    node.id,
                    project.nodes,
                    project.rootId,
                    settings.paletteId
                  );
                  const x1 = parentPos.x + parentPos.width / 2;
                  const y1 = parentPos.y;
                  const x2 = pos.x - pos.width / 2;
                  const y2 = pos.y;
                  const midX = x1 + (x2 - x1) * 0.52;

                  return (
                    <path
                      key={`speed_edge_${node.id}`}
                      d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={color}
                      strokeWidth={pos.depth === 1 ? 2.6 : 2}
                      strokeLinecap="round"
                      opacity={getFocusOpacity(node.id, 0.85)}
                      style={{ transition: 'opacity 220ms ease' }}
                    />
                  );
                })}
                {Object.values(graphLayout).map((pos) => renderStandardNode(pos))}
              </g>
            )}

            {/* 3. RADIAL MAP VIEW */}
            {view === 'radial' && renderRadialView()}

            {/* 4. CAPTURE MAP VIEW */}
            {view === 'capture' && (
              <g>
                {/* Parent-child light elastic tethers */}
                {Object.values(graphLayout).map((pos) => {
                  const node = project.nodes[pos.id];
                  if (!node?.parentId) return null;
                  const parentPos = graphLayout[node.parentId];
                  if (!parentPos) return null;
                  const color = getNodeEffectiveColor(
                    node.id,
                    project.nodes,
                    project.rootId,
                    settings.paletteId
                  );
                  return (
                    <line
                      key={`cap_edge_${node.id}`}
                      x1={parentPos.x}
                      y1={parentPos.y}
                      x2={pos.x}
                      y2={pos.y}
                      stroke={color}
                      strokeWidth={2}
                      opacity={getFocusOpacity(node.id, 0.35)}
                      style={{ transition: 'opacity 220ms ease' }}
                    />
                  );
                })}

                {/* Custom user-created connections between bubbles */}
                {project.customLinks.map((lnk) => {
                  const s = graphLayout[lnk.sourceId];
                  const t = graphLayout[lnk.targetId];
                  if (!s || !t) return null;
                  const mx = (s.x + t.x) / 2;
                  const my = (s.y + t.y) / 2 - 28;
                  const pathD = `M ${s.x} ${s.y} Q ${mx} ${my} ${t.x} ${t.y}`;
                  const linkFocused =
                    !focusedNodeIds ||
                    focusedNodeIds.has(lnk.sourceId) ||
                    focusedNodeIds.has(lnk.targetId);
                  return (
                    <g
                      key={lnk.id}
                      opacity={linkFocused ? 1 : 0.14}
                      style={{ transition: 'opacity 220ms ease' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveCustomLink(lnk.id);
                      }}
                      className="cursor-pointer group"
                    >
                      <title>Clicca per scollegare le due bolle</title>
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={lnk.color || '#2563EB'}
                        strokeWidth={2.8}
                        strokeDasharray="7 5"
                        className="group-hover:stroke-rose-500 transition-colors"
                      />
                    </g>
                  );
                })}

                {/* Live link dragging preview */}
                {liveLinkLine && (
                  <line
                    x1={liveLinkLine.from.x}
                    y1={liveLinkLine.from.y}
                    x2={liveLinkLine.to.x}
                    y2={liveLinkLine.to.y}
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                  />
                )}

                {Object.values(graphLayout).map((pos) => renderCaptureBubble(pos))}
              </g>
            )}

            {/* Freehand Pen / Stylus Ink Layer (shared across views in world space) */}
            <g>
              {project.strokes.map((st) => (
                <path
                  key={st.id}
                  d={buildInkPath(st.points, st.width)}
                  fill={st.color}
                  opacity={0.9}
                  onPointerEnter={() => {
                    if (activeTool === 'eraser') onRemoveStroke(st.id);
                  }}
                  onClick={(e) => {
                    if (activeTool === 'eraser') {
                      e.stopPropagation();
                      onRemoveStroke(st.id);
                    }
                  }}
                  className={activeTool === 'eraser' ? 'cursor-pointer hover:opacity-35' : 'pointer-events-none'}
                />
              ))}
              {liveStroke && liveStroke.length > 0 && (
                <path d={buildInkPath(liveStroke, penWidth)} fill={penColor} opacity={0.85} />
              )}
            </g>
          </g>
        </svg>

        {/* Left Floating Tool Dock (Pointer / Stylus Pen / Eraser) */}
        <div className="absolute left-4 top-4 flex flex-col gap-2 z-10">
          <div className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm flex flex-col gap-1">
            <button
              type="button"
              onClick={() => onChangeTool('select')}
              className={`p-2 rounded-lg transition-colors ${
                activeTool === 'select'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Seleziona e sposta (Mouse / Stilo)"
            >
              <MousePointer2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTool('pen')}
              className={`p-2 rounded-lg transition-colors ${
                activeTool === 'pen'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Disegna a mano libera (supporta pressione stilo)"
            >
              <PenTool className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTool('eraser')}
              className={`p-2 rounded-lg transition-colors ${
                activeTool === 'eraser'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Gomma tratti penna"
            >
              <Eraser className="w-4 h-4" />
            </button>
          </div>

          {/* Pen Options Popover when Pen or Eraser active */}
          {activeTool === 'pen' && (
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm space-y-2.5 w-36">
              <div className="grid grid-cols-3 gap-1.5">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onChangePenColor(c)}
                    className={`h-6 rounded-md transition-transform hover:scale-105 ${
                      penColor === c ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  <span>Tratto</span>
                  <span className="font-mono tabular-nums">{penWidth}px</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={8}
                  step={0.5}
                  value={penWidth}
                  onChange={(e) => onChangePenWidth(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>
          )}

          {activeTool === 'eraser' && project.strokes.length > 0 && (
            <button
              type="button"
              onClick={onClearStrokes}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 shadow-sm flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Pulisci tratti ({project.strokes.length})
            </button>
          )}
        </div>

        {/* Context Helper Bar (Organic Auto-Layout / Capture Quick Bubble / Speed Shortcuts) */}
        {view === 'organic' && (
          <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={onResetOrganicPositions}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-sm flex items-center gap-1.5 transition-colors"
              title="Ridispone automaticamente i rami organici"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Riordina rami organici
            </button>
          </div>
        )}

        {view === 'speed' && showSpeedHints && (
          <div className="absolute bottom-4 left-4 z-10 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            <Keyboard className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="flex items-center gap-3 flex-wrap">
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-semibold">
                  Tab
                </kbd>{' '}
                Figlio
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-semibold">
                  Invio
                </kbd>{' '}
                Fratello
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-semibold">
                  Frecce
                </kbd>{' '}
                Naviga
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-semibold">
                  Spazio
                </kbd>{' '}
                Rinomina
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-semibold">
                  Canc
                </kbd>{' '}
                Elimina
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSpeedHints(false)}
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              title="Nascondi suggerimenti"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {view === 'radial' && (
          <div className="absolute bottom-4 left-4 z-10 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <ChevronRight className="w-3.5 h-3.5 text-blue-600" />
            <span>
              Trascina i pallini blu tra due spicchi per ridimensionarne l&apos;ampiezza. Doppio
              clic per rinominare.
            </span>
          </div>
        )}

        {view === 'capture' && (
          <form
            onSubmit={handleQuickBubbleSubmit}
            className="absolute bottom-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 p-1.5 pl-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-lg w-[460px] max-w-[90%]"
          >
            <input
              type="text"
              value={quickBubbleText}
              onChange={(e) => setQuickBubbleText(e.target.value)}
              placeholder="Aggiungi una bolla rapida (o fai doppio clic sul foglio)..."
              className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Lancia bolla
            </button>
          </form>
        )}

        {/* Bottom-Right Zoom & Center View Controls */}
        <div className="absolute bottom-4 right-4 z-10 flex items-center gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm">
          <button
            type="button"
            onClick={() =>
              setCamera((c) => ({ ...c, scale: Math.max(0.2, Number((c.scale / 1.18).toFixed(3))) }))
            }
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Riduci zoom"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 w-12 text-center">
            {Math.round(camera.scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              setCamera((c) => ({ ...c, scale: Math.min(2.8, Number((c.scale * 1.18).toFixed(3))) }))
            }
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Aumenta zoom"
          >
            <Plus className="w-4 h-4" />
          </button>
          <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
          <button
            type="button"
            onClick={centerView}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            title="Centra vista sulla mappa"
          >
            <Focus className="w-3.5 h-3.5" />
            Centra vista
          </button>
        </div>
      </div>
    );
  }
);

MindMapCanvas.displayName = 'MindMapCanvas';
