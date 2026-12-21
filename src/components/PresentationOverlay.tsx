import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { AppSettings, MindNode, Point2D, Project } from '../types/mindmap';
import {
  buildTaperedOrganicBranchPath,
  computeCaptureLayout,
  computeOrganicLayout,
  computeRadialLayout,
  computeSpeedLayout,
  describeAnnularSector,
  getChildren,
  getDescendantIds,
} from '../utils/layoutEngine';
import { getContrastText, getNodeEffectiveColor, tintHex } from '../utils/palette';
import { MarkdownView } from './MarkdownView';

interface PresentationOverlayProps {
  open: boolean;
  project: Project;
  settings: AppSettings;
  onClose: () => void;
}

interface SlideStop {
  id: string;
  kind: 'overview' | 'node';
  nodeId?: string;
  label: string;
}

function buildPresentationSlides(project: Project): SlideStop[] {
  const slides: SlideStop[] = [
    { id: 'overview', kind: 'overview', label: `Panoramica · ${project.title}` },
  ];

  const visit = (nodeId: string) => {
    const node = project.nodes[nodeId];
    if (!node) return;
    slides.push({
      id: `node_${node.id}`,
      kind: 'node',
      nodeId: node.id,
      label: node.text,
    });
    if (node.collapsed) return;
    const kids = getChildren(project.nodes, node.id);
    for (const k of kids) {
      visit(k.id);
    }
  };

  visit(project.rootId);
  return slides;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export const PresentationOverlay: React.FC<PresentationOverlayProps> = ({
  open,
  project,
  settings,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(true);
  const [viewport, setViewport] = useState({ width: 1280, height: 760 });
  const [camera, setCamera] = useState({ x: 0, y: 0, scale: 0.9 });
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const animRef = useRef<number | null>(null);

  const view =
    project.activeView === 'kanban' || project.activeView === 'whiteboard'
      ? 'organic'
      : project.activeView;
  const isDark = settings.theme === 'dark';

  const slides = useMemo(() => buildPresentationSlides(project), [project]);

  const graphLayout = useMemo(() => {
    if (view === 'speed') return computeSpeedLayout(project.nodes, project.rootId);
    if (view === 'capture') return computeCaptureLayout(project.nodes, project.rootId);
    if (view === 'organic') return computeOrganicLayout(project.nodes, project.rootId);
    return {};
  }, [project.nodes, project.rootId, view]);

  const radialData = useMemo(() => {
    if (view !== 'radial') return null;
    return computeRadialLayout(project.nodes, project.rootId);
  }, [project.nodes, project.rootId, view]);

  // Enter native browser fullscreen safely when opened (graceful fallback inside iframes)
  useEffect(() => {
    if (!open) return;
    setSlideIndex(0);
    const el = containerRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {
        // Fallback: overlay still covers 100vw x 100vh cleanly
      });
    }
    return () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, [open]);

  // Measure viewport
  useEffect(() => {
    if (!open) return;
    const update = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open]);

  // Compute target camera for a given slide stop
  const computeTargetCamera = useCallback(
    (stop: SlideStop): { x: number; y: number; scale: number } => {
      const w = viewport.width || 1280;
      const h = viewport.height || 760;

      if (stop.kind === 'overview' || !stop.nodeId) {
        if (view === 'radial' && radialData) {
          const maxR =
            Object.values(radialData.sectors).reduce(
              (m, s) => Math.max(m, s.outerRadius),
              radialData.rootRadius
            ) + 64;
          const scale = Math.min(1.15, Math.max(0.38, Math.min(w, h - 110) / (maxR * 2.15)));
          return { x: 0, y: 0, scale };
        }
        const pts = Object.values(graphLayout);
        if (pts.length === 0) return { x: 0, y: 0, scale: 1 };
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const p of pts) {
          minX = Math.min(minX, p.x - p.width / 2);
          maxX = Math.max(maxX, p.x + p.width / 2);
          minY = Math.min(minY, p.y - p.height / 2);
          maxY = Math.max(maxY, p.y + p.height / 2);
        }
        const cw = Math.max(300, maxX - minX + 180);
        const ch = Math.max(240, maxY - minY + 180);
        const scale = Math.min(1.12, Math.max(0.35, Math.min(w / cw, (h - 100) / ch)));
        return {
          x: -((minX + maxX) / 2) * scale,
          y: -((minY + maxY) / 2) * scale,
          scale,
        };
      }

      // Focus on node + its immediate children for rich contextual framing
      if (view === 'radial' && radialData) {
        const sec = radialData.sectors[stop.nodeId];
        if (!sec) return { x: 0, y: 0, scale: 1 };
        const scale = sec.depth === 0 ? 1.25 : 1.55;
        return { x: -sec.cx * scale, y: -sec.cy * scale, scale };
      }

      const mainPos = graphLayout[stop.nodeId];
      if (!mainPos) return { x: 0, y: 0, scale: 1 };

      const kids = getChildren(project.nodes, stop.nodeId)
        .map((k) => graphLayout[k.id])
        .filter(Boolean);

      let minX = mainPos.x - mainPos.width / 2;
      let maxX = mainPos.x + mainPos.width / 2;
      let minY = mainPos.y - mainPos.height / 2;
      let maxY = mainPos.y + mainPos.height / 2;

      for (const kp of kids) {
        minX = Math.min(minX, kp.x - kp.width / 2);
        maxX = Math.max(maxX, kp.x + kp.width / 2);
        minY = Math.min(minY, kp.y - kp.height / 2);
        maxY = Math.max(maxY, kp.y + kp.height / 2);
      }

      const padW = kids.length > 0 ? 220 : 320;
      const padH = kids.length > 0 ? 190 : 240;
      const cw = Math.max(360, maxX - minX + padW);
      const ch = Math.max(240, maxY - minY + padH);
      const targetScale = Math.min(1.65, Math.max(0.65, Math.min(w / cw, (h - 140) / ch)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;

      return {
        x: -cx * targetScale,
        y: -cy * targetScale,
        scale: targetScale,
      };
    },
    [graphLayout, radialData, project.nodes, view, viewport]
  );

  // Smoothly animate camera whenever slideIndex changes
  useEffect(() => {
    if (!open) return;
    const stop = slides[slideIndex] ?? slides[0];
    if (!stop) return;
    const target = computeTargetCamera(stop);
    const start = { ...cameraRef.current };
    const startTime = performance.now();
    const duration = 520;

    if (animRef.current) cancelAnimationFrame(animRef.current);

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const e = easeInOutCubic(t);
      setCamera({
        x: start.x + (target.x - start.x) * e,
        y: start.y + (target.y - start.y) * e,
        scale: start.scale + (target.scale - start.scale) * e,
      });
      if (t < 1) {
        animRef.current = requestAnimationFrame(step);
      }
    };
    animRef.current = requestAnimationFrame(step);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [open, slideIndex, slides, computeTargetCamera]);

  // Keyboard arrow navigation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setSlideIndex((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSlideIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Home' || e.key === '0') {
        e.preventDefault();
        setSlideIndex(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, slides.length, onClose]);

  const currentStop = slides[slideIndex] ?? slides[0];
  const activeNode: MindNode | null =
    currentStop?.nodeId ? project.nodes[currentStop.nodeId] ?? null : null;

  // Highlight active branch (ancestors + node + descendants) during node slides
  const highlightSet = useMemo<Set<string> | null>(() => {
    if (!currentStop || currentStop.kind === 'overview' || !currentStop.nodeId) return null;
    const set = new Set<string>([
      currentStop.nodeId,
      ...getDescendantIds(project.nodes, currentStop.nodeId),
    ]);
    let curr: MindNode | undefined = project.nodes[currentStop.nodeId];
    let guard = 0;
    while (curr?.parentId && guard < 30) {
      set.add(curr.parentId);
      curr = project.nodes[curr.parentId];
      guard++;
    }
    return set;
  }, [currentStop, project.nodes]);

  if (!open) return null;

  const fontOverride =
    settings.accessibilityFont === 'atkinson'
      ? '"Atkinson Hyperlegible", sans-serif'
      : settings.accessibilityFont === 'opendyslexic'
        ? '"OpenDyslexic", "Atkinson Hyperlegible", sans-serif'
        : null;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 synapsi-canvas-bg flex flex-col overflow-hidden select-none"
    >
      {/* Minimal Top Presentation Header */}
      <div className="h-14 px-6 flex items-center justify-between gap-4 z-20 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 shadow-xs backdrop-blur-sm">
          <span
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {project.title}
          </span>
          <span className="text-slate-300 dark:text-slate-700">/</span>
          <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-[260px]">
            {currentStop?.label}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {activeNode?.notes?.trim() && (
            <button
              type="button"
              onClick={() => setShowNotes((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                showNotes
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Note
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Esci (Esc)
          </button>
        </div>
      </div>

      {/* Main Animated Presentation SVG Viewport */}
      <svg className="flex-1 w-full h-full">
        <g
          transform={`translate(${viewport.width / 2 + camera.x}, ${
            (viewport.height - 56) / 2 + camera.y
          }) scale(${camera.scale})`}
        >
          {/* Radial View Presentation */}
          {view === 'radial' && radialData && (
            <g>
              {Object.values(radialData.sectors).map((sec) => {
                if (sec.depth === 0) return null;
                const node = project.nodes[sec.id];
                if (!node) return null;
                const color = getNodeEffectiveColor(
                  node.id,
                  project.nodes,
                  project.rootId,
                  settings.paletteId
                );
                const focused = !highlightSet || highlightSet.has(node.id);
                const isCurrent = currentStop?.nodeId === node.id;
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
                const d = describeAnnularSector(
                  sec.innerRadius,
                  sec.outerRadius,
                  sec.startAngle,
                  sec.endAngle,
                  0.012
                );
                return (
                  <g
                    key={sec.id}
                    opacity={focused ? 1 : 0.16}
                    style={{ transition: 'opacity 320ms ease' }}
                  >
                    <path
                      d={d}
                      fill={fillHex}
                      stroke={isCurrent ? '#2563EB' : isDark ? '#0F172A' : '#FFFFFF'}
                      strokeWidth={isCurrent ? 4 : 2}
                    />
                    <foreignObject
                      x={sec.cx - 64}
                      y={sec.cy - 24}
                      width={128}
                      height={48}
                      className="pointer-events-none"
                    >
                      <div
                        className="w-full h-full flex items-center justify-center text-center text-xs font-semibold leading-tight px-1"
                        style={{ color: textColor, fontFamily: fontOverride ?? node.font }}
                      >
                        {node.icon ? `${node.icon} ` : ''}
                        {node.text}
                      </div>
                    </foreignObject>
                  </g>
                );
              })}
              {/* Center Root */}
              {(() => {
                const root = project.nodes[project.rootId];
                if (!root) return null;
                return (
                  <g>
                    <circle
                      r={radialData.rootRadius}
                      fill={isDark ? '#F8FAFC' : '#0F172A'}
                      stroke={currentStop?.nodeId === root.id ? '#2563EB' : 'none'}
                      strokeWidth={4}
                    />
                    <foreignObject
                      x={-radialData.rootRadius + 10}
                      y={-radialData.rootRadius + 10}
                      width={(radialData.rootRadius - 10) * 2}
                      height={(radialData.rootRadius - 10) * 2}
                    >
                      <div
                        className="w-full h-full flex flex-col items-center justify-center text-center text-sm font-bold leading-tight"
                        style={{
                          color: isDark ? '#0F172A' : '#FFFFFF',
                          fontFamily: fontOverride ?? root.font,
                        }}
                      >
                        {root.icon && <span className="text-xl mb-0.5">{root.icon}</span>}
                        {root.text}
                      </div>
                    </foreignObject>
                  </g>
                );
              })()}
            </g>
          )}

          {/* Graph Views (Organic / Speed / Capture) */}
          {view !== 'radial' && (
            <g>
              {/* Edges */}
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
                const focused = !highlightSet || highlightSet.has(node.id);

                if (view === 'organic') {
                  const startPt: Point2D = {
                    x:
                      parentPos.depth === 0
                        ? parentPos.x
                        : parentPos.x +
                          (pos.x >= parentPos.x
                            ? parentPos.width / 2 - 4
                            : -parentPos.width / 2 + 4),
                    y: parentPos.y,
                  };
                  const endPt: Point2D = {
                    x: pos.x + (pos.x >= parentPos.x ? -pos.width / 2 + 6 : pos.width / 2 - 6),
                    y: node.shape === 'underline' ? pos.y + pos.height / 2 - 2 : pos.y,
                  };
                  return (
                    <path
                      key={`pe_${node.id}`}
                      d={buildTaperedOrganicBranchPath(startPt, endPt, pos.depth)}
                      fill={color}
                      opacity={focused ? 0.92 : 0.14}
                      style={{ transition: 'opacity 320ms ease' }}
                    />
                  );
                }

                if (view === 'speed') {
                  const x1 = parentPos.x + parentPos.width / 2;
                  const y1 = parentPos.y;
                  const x2 = pos.x - pos.width / 2;
                  const y2 = pos.y;
                  const midX = x1 + (x2 - x1) * 0.52;
                  return (
                    <path
                      key={`pe_${node.id}`}
                      d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={color}
                      strokeWidth={pos.depth === 1 ? 2.6 : 2}
                      opacity={focused ? 0.88 : 0.14}
                      style={{ transition: 'opacity 320ms ease' }}
                    />
                  );
                }

                return (
                  <line
                    key={`pe_${node.id}`}
                    x1={parentPos.x}
                    y1={parentPos.y}
                    x2={pos.x}
                    y2={pos.y}
                    stroke={color}
                    strokeWidth={2}
                    opacity={focused ? 0.4 : 0.1}
                    style={{ transition: 'opacity 320ms ease' }}
                  />
                );
              })}

              {/* Nodes */}
              {Object.values(graphLayout).map((pos) => {
                const node = project.nodes[pos.id];
                if (!node) return null;
                const isRoot = node.id === project.rootId;
                const isCurrent = currentStop?.nodeId === node.id;
                const focused = !highlightSet || highlightSet.has(node.id);
                const color = getNodeEffectiveColor(
                  node.id,
                  project.nodes,
                  project.rootId,
                  settings.paletteId
                );

                if (view === 'capture') {
                  const r = pos.width / 2;
                  const bg = isRoot
                    ? isDark
                      ? '#F8FAFC'
                      : '#0F172A'
                    : isDark
                      ? color
                      : tintHex(color, 0.12);
                  const textCol = isRoot ? (isDark ? '#0F172A' : '#FFFFFF') : getContrastText(bg);
                  return (
                    <g
                      key={`pn_${node.id}`}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      opacity={focused ? 1 : 0.15}
                      style={{ transition: 'opacity 320ms ease' }}
                    >
                      {isCurrent && (
                        <circle r={r + 8} fill="none" stroke="#2563EB" strokeWidth={3} />
                      )}
                      <circle r={r} fill={bg} stroke={isRoot ? 'none' : color} strokeWidth={2} />
                      <foreignObject x={-r + 8} y={-r + 8} width={(r - 8) * 2} height={(r - 8) * 2}>
                        <div
                          className="w-full h-full flex flex-col items-center justify-center text-center text-xs font-semibold leading-tight"
                          style={{ color: textCol, fontFamily: fontOverride ?? node.font }}
                        >
                          {node.icon && <span className="text-lg mb-0.5">{node.icon}</span>}
                          {node.text}
                        </div>
                      </foreignObject>
                    </g>
                  );
                }

                const fillBg = isRoot
                  ? isDark
                    ? '#F8FAFC'
                    : '#0F172A'
                  : pos.depth === 1
                    ? color
                    : isDark
                      ? '#1E293B'
                      : '#FFFFFF';
                const textCol = isRoot
                  ? isDark
                    ? '#0F172A'
                    : '#FFFFFF'
                  : pos.depth === 1
                    ? getContrastText(color)
                    : isDark
                      ? '#F1F5F9'
                      : '#0F172A';
                const rx = node.shape === 'pill' ? pos.height / 2 : 12;

                return (
                  <g
                    key={`pn_${node.id}`}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={focused ? 1 : 0.15}
                    style={{ transition: 'opacity 320ms ease' }}
                    onClick={() => {
                      const idx = slides.findIndex((s) => s.nodeId === node.id);
                      if (idx >= 0) setSlideIndex(idx);
                    }}
                    className="cursor-pointer"
                  >
                    {isCurrent && (
                      <rect
                        x={-pos.width / 2 - 7}
                        y={-pos.height / 2 - 7}
                        width={pos.width + 14}
                        height={pos.height + 14}
                        rx={rx + 5}
                        fill="none"
                        stroke="#2563EB"
                        strokeWidth={3}
                      />
                    )}
                    <rect
                      x={-pos.width / 2}
                      y={-pos.height / 2}
                      width={pos.width}
                      height={pos.height}
                      rx={rx}
                      fill={fillBg}
                      stroke={isRoot ? 'none' : color}
                      strokeWidth={pos.depth === 1 ? 0 : 2}
                    />
                    <foreignObject
                      x={-pos.width / 2}
                      y={-pos.height / 2}
                      width={pos.width}
                      height={pos.height}
                    >
                      <div className="w-full h-full flex items-center justify-center gap-1.5 px-3 text-center">
                        {node.icon && <span className="text-base">{node.icon}</span>}
                        <span
                          className="leading-tight line-clamp-2"
                          style={{
                            color: textCol,
                            fontFamily: fontOverride ?? node.font,
                            fontSize: `${node.fontSize}px`,
                            fontWeight: isRoot || pos.depth === 1 ? 600 : 500,
                          }}
                        >
                          {node.text}
                        </span>
                      </div>
                    </foreignObject>
                  </g>
                );
              })}
            </g>
          )}
        </g>
      </svg>

      {/* Optional Slide Notes Floating Card */}
      {showNotes && activeNode?.notes?.trim() && (
        <div className="fixed bottom-20 left-6 z-30 w-96 max-w-[calc(100vw-3rem)] max-h-60 overflow-y-auto p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-xl backdrop-blur-sm">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2 flex items-center justify-between">
            <span>Note · {activeNode.text}</span>
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              {activeNode.progress}%
            </span>
          </div>
          <MarkdownView content={activeNode.notes} />
        </div>
      )}

      {/* Bottom Floating Presentation Controls */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-xl backdrop-blur-sm">
        <button
          type="button"
          disabled={slideIndex === 0}
          onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 flex items-center gap-1 transition-colors"
          title="Precedente (Freccia sinistra)"
        >
          <ChevronLeft className="w-4 h-4" />
          Indietro
        </button>

        <div className="flex items-center gap-2.5 px-2">
          <button
            type="button"
            onClick={() => setSlideIndex(0)}
            className={`p-1.5 rounded-md transition-colors ${
              slideIndex === 0
                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Torna alla panoramica completa (Home)"
          >
            {slideIndex === 0 ? (
              <Maximize2 className="w-3.5 h-3.5" />
            ) : (
              <Minimize2 className="w-3.5 h-3.5" />
            )}
          </button>

          <span className="font-mono text-xs tabular-nums font-semibold text-slate-700 dark:text-slate-200 min-w-[56px] text-center">
            {slideIndex + 1} / {slides.length}
          </span>
        </div>

        <button
          type="button"
          disabled={slideIndex >= slides.length - 1}
          onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))}
          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-35 text-xs font-medium flex items-center gap-1 transition-colors"
          title="Successivo (Freccia destra o Spazio)"
        >
          Avanti
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
