import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  Circle,
  Diamond,
  Eraser,
  Focus,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Lasso,
  Loader2,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Triangle,
  Type,
  Unlink,
  Wand2,
} from 'lucide-react';
import {
  AppSettings,
  InkPoint,
  NodeFont,
  Point2D,
  WhiteboardConnector,
  WhiteboardData,
  WhiteboardGridStyle,
  WhiteboardItem,
  WhiteboardShapeKind,
  WhiteboardStroke,
} from '../types/mindmap';
import { createId } from '../db/storage';
import { computeAutoFitBox, recognizeAutoShape } from '../utils/shapeRecognizer';
import {
  findEnclosingContainerItem,
  isPointInPolygon,
  isPointInRect,
  rasterizeStrokesToPngBase64,
  separateHandwritingAndBranchStrokes,
} from '../utils/inkRasterizer';
import { getContrastText } from '../utils/palette';
import {
  buildCurveGuidesForWhiteboard,
  computeTextPathStartOffsetPct,
  CurveGuide,
  findNearestCurveGuide,
  getCurveGuideKey,
  getDefaultCurveDy,
  projectPointOntoGuide,
  resolveItemCurveGuide,
  sampleGuideAtRatio,
} from '../utils/curveTextPath';
import { AiImagePanel, AiImageStyle } from './AiImagePanel';

export type WhiteboardTool =
  | 'select'
  | 'lasso'
  | 'hand'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'sticky'
  | 'shape'
  | 'connector'
  | 'text';

export interface WhiteboardCanvasHandle {
  centerView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface WhiteboardCanvasProps {
  data: WhiteboardData;
  settings: AppSettings;
  onChangeWhiteboard: (
    updater: (prev: WhiteboardData) => WhiteboardData,
    commitHistory?: boolean
  ) => void;
}

const STICKY_COLORS = [
  { name: 'Giallo', fill: '#FEF08A', border: '#EAB308' },
  { name: 'Azzurro', fill: '#BAE6FD', border: '#0284C7' },
  { name: 'Menta', fill: '#BBF7D0', border: '#16A34A' },
  { name: 'Pesca', fill: '#FED7AA', border: '#EA580C' },
  { name: 'Lavanda', fill: '#E9D5FF', border: '#9333EA' },
  { name: 'Rosa', fill: '#FECDD3', border: '#E11D48' },
];

const PEN_SWATCHES: { color: string; label: string }[] = [
  { color: '#0F172A', label: 'Nero' },
  { color: '#2563EB', label: 'Blu' },
  { color: '#0284C7', label: 'Azzurro' },
  { color: '#059669', label: 'Verde' },
  { color: '#0D9488', label: 'Ottanio' },
  { color: '#D97706', label: 'Ambra' },
  { color: '#EA580C', label: 'Arancione' },
  { color: '#E11D48', label: 'Rosso' },
  { color: '#7C3AED', label: 'Viola' },
];
const HIGHLIGHTER_SWATCHES = ['#FDE047', '#86EFAC', '#7DD3FC', '#FDBA74', '#F9A8D4'];

const SHAPE_STROKE_SWATCHES: { color: string; label: string }[] = [
  { color: '#0F172A', label: 'Nero' },
  { color: '#2563EB', label: 'Blu' },
  { color: '#0284C7', label: 'Azzurro' },
  { color: '#059669', label: 'Verde' },
  { color: '#D97706', label: 'Ambra' },
  { color: '#EA580C', label: 'Arancione' },
  { color: '#E11D48', label: 'Rosso' },
  { color: '#7C3AED', label: 'Viola' },
];

const SHAPE_FILL_SWATCHES: { color: string; label: string }[] = [
  { color: '#FFFFFF', label: 'Bianco' },
  { color: 'transparent', label: 'Trasparente' },
  { color: '#EFF6FF', label: 'Azzurro chiaro' },
  { color: '#ECFDF5', label: 'Verde menta' },
  { color: '#FEFCE8', label: 'Giallo chiaro' },
  { color: '#FFF7ED', label: 'Pesca' },
  { color: '#FFF1F2', label: 'Rosa chiaro' },
  { color: '#F5F3FF', label: 'Lavanda' },
];

const READABLE_FONTS: { id: NodeFont; label: string }[] = [
  { id: 'Plus Jakarta Sans', label: 'Jakarta Sans' },
  { id: 'DM Sans', label: 'DM Sans' },
  { id: 'Bricolage Grotesque', label: 'Bricolage' },
  { id: 'JetBrains Mono', label: 'Mono' },
];

function buildPressureInkPath(points: InkPoint[], baseWidth: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const r = Math.max(1.2, baseWidth * 0.65);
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
    const pr = p.pressure > 0.05 ? p.pressure : 0.55;
    const halfW = Math.max(0.8, baseWidth * (0.45 + pr * 0.78));
    left.push({ x: p.x + nx * halfW, y: p.y + ny * halfW });
    right.push({ x: p.x - nx * halfW, y: p.y - ny * halfW });
  }

  const parts: string[] = [`M ${left[0].x.toFixed(1)} ${left[0].y.toFixed(1)}`];
  for (let i = 1; i < left.length; i++) {
    parts.push(`L ${left[i].x.toFixed(1)} ${left[i].y.toFixed(1)}`);
  }
  for (let i = right.length - 1; i >= 0; i--) {
    parts.push(`L ${right[i].x.toFixed(1)} ${right[i].y.toFixed(1)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function buildPolylinePath(points: Point2D[]): string {
  if (points.length === 0) return '';
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
}

function normalizeAngleDeg(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return Math.round(a);
}

function rotatePointAround(pt: Point2D, center: Point2D, angleDeg: number): Point2D {
  if (!angleDeg) return pt;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

function snapRotationAngle(rawDeg: number, shiftKey: boolean): number {
  let nextAngle = normalizeAngleDeg(rawDeg);
  if (shiftKey) {
    return normalizeAngleDeg(Math.round(nextAngle / 15) * 15);
  }
  const snaps = [-180, -135, -90, -45, 0, 45, 90, 135, 180];
  for (const s of snaps) {
    if (Math.abs(nextAngle - s) <= 2.5) {
      nextAngle = s === -180 ? 180 : s;
      break;
    }
  }
  return nextAngle;
}

function getStrokeBounds(points: InkPoint[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
} {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function getLineAngleDeg(start: Point2D, end: Point2D): number {
  return normalizeAngleDeg((Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI);
}

/** Matches orientReadable() in curveTextPath.ts so bound text keeps its physical spot when rotated past vertical */
function isEndpointsFlipped(first: Point2D, last: Point2D): boolean {
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  return dx < -6 || (Math.abs(dx) <= 6 && dy < 0);
}

function computeStrokeArcParams(points: InkPoint[]): {
  cum: number[];
  totalLen: number;
  tValues: number[];
} {
  const n = points.length;
  if (n === 0) return { cum: [], totalLen: 0, tValues: [] };
  const cum: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < n; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cum.push(totalLen);
  }
  const tValues =
    totalLen > 1e-4
      ? cum.map((c) => c / totalLen)
      : points.map((_, idx) => idx / Math.max(1, n - 1));
  return { cum, totalLen, tValues };
}

function sampleStrokeAtT(points: InkPoint[], tValues: number[], targetT: number): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || targetT <= 0) return { x: points[0].x, y: points[0].y };
  if (targetT >= 1) {
    const last = points[points.length - 1];
    return { x: last.x, y: last.y };
  }
  for (let i = 1; i < points.length; i++) {
    if (tValues[i] >= targetT) {
      const span = tValues[i] - tValues[i - 1];
      const u = span > 1e-6 ? (targetT - tValues[i - 1]) / span : 0;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * u,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * u,
      };
    }
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

function subdivideStrokeIfSparse(points: InkPoint[], minCount = 28): InkPoint[] {
  if (points.length < 2 || points.length >= minCount) {
    return points.map((p) => ({ ...p }));
  }
  const { tValues } = computeStrokeArcParams(points);
  const resampled: InkPoint[] = [];
  for (let i = 0; i < minCount; i++) {
    if (i === 0) {
      resampled.push({ ...points[0] });
      continue;
    }
    if (i === minCount - 1) {
      resampled.push({ ...points[points.length - 1] });
      continue;
    }
    const targetT = i / (minCount - 1);
    let segIdx = 1;
    while (segIdx < points.length - 1 && tValues[segIdx] < targetT) {
      segIdx++;
    }
    const span = tValues[segIdx] - tValues[segIdx - 1];
    const u = span > 1e-6 ? (targetT - tValues[segIdx - 1]) / span : 0;
    const a = points[segIdx - 1];
    const b = points[segIdx];
    const pA = a.pressure ?? 0.5;
    const pB = b.pressure ?? 0.5;
    resampled.push({
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      pressure: pA + (pB - pA) * u,
    });
  }
  return resampled;
}

function smoothStrokePoints(points: InkPoint[], passes = 3): InkPoint[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  let current = points.map((p) => ({ ...p }));
  for (let pass = 0; pass < passes; pass++) {
    const next: InkPoint[] = [{ ...current[0] }];
    for (let i = 1; i < current.length - 1; i++) {
      const prev = current[i - 1];
      const curr = current[i];
      const after = current[i + 1];
      next.push({
        ...curr,
        x: prev.x * 0.25 + curr.x * 0.5 + after.x * 0.25,
        y: prev.y * 0.25 + curr.y * 0.5 + after.y * 0.25,
      });
    }
    next.push({ ...current[current.length - 1] });
    current = next;
  }
  return current;
}

function isPointInRotatedItem(pt: Point2D, item: WhiteboardItem, margin = 10): boolean {
  const cx = item.x + item.width / 2;
  const cy = item.y + item.height / 2;
  const local = rotatePointAround(pt, { x: cx, y: cy }, -(item.rotation ?? 0));
  return (
    local.x >= item.x - margin &&
    local.x <= item.x + item.width + margin &&
    local.y >= item.y - margin &&
    local.y <= item.y + item.height + margin
  );
}

function getItemAnchorPoints(item: WhiteboardItem): {
  top: Point2D;
  right: Point2D;
  bottom: Point2D;
  left: Point2D;
  center: Point2D;
} {
  const cx = item.x + item.width / 2;
  const cy = item.y + item.height / 2;
  const center = { x: cx, y: cy };
  const rot = item.rotation ?? 0;
  return {
    top: rotatePointAround({ x: cx, y: item.y }, center, rot),
    right: rotatePointAround({ x: item.x + item.width, y: cy }, center, rot),
    bottom: rotatePointAround({ x: cx, y: item.y + item.height }, center, rot),
    left: rotatePointAround({ x: item.x, y: cy }, center, rot),
    center,
  };
}

function getItemTextBox(item: WhiteboardItem): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (item.kind === 'text') {
    return {
      x: item.x + 4,
      y: item.y + 2,
      width: Math.max(24, item.width - 8),
      height: Math.max(20, item.height - 4),
    };
  }
  if (item.kind === 'shape' && item.shapeType === 'triangle') {
    const padX = Math.max(8, Math.round(item.width * 0.14));
    const padTop = Math.max(12, Math.round(item.height * 0.28));
    const padBottom = 6;
    return {
      x: item.x + padX,
      y: item.y + padTop,
      width: Math.max(24, item.width - padX * 2),
      height: Math.max(20, item.height - padTop - padBottom),
    };
  }
  if (item.kind === 'shape' && item.shapeType === 'diamond') {
    const padX = Math.max(10, Math.round(item.width * 0.16));
    const padY = Math.max(8, Math.round(item.height * 0.16));
    return {
      x: item.x + padX,
      y: item.y + padY,
      width: Math.max(24, item.width - padX * 2),
      height: Math.max(20, item.height - padY * 2),
    };
  }
  if (item.kind === 'shape' && item.shapeType === 'ellipse') {
    const padX = Math.max(8, Math.round(item.width * 0.08));
    const padY = Math.max(6, Math.round(item.height * 0.08));
    return {
      x: item.x + padX,
      y: item.y + padY,
      width: Math.max(24, item.width - padX * 2),
      height: Math.max(20, item.height - padY * 2),
    };
  }
  // Rectangles & sticky notes: tight inset so text fills outward toward the borders
  return {
    x: item.x + 8,
    y: item.y + 6,
    width: Math.max(24, item.width - 16),
    height: Math.max(20, item.height - 12),
  };
}

function computeDynamicConnectorPath(src: WhiteboardItem, tgt: WhiteboardItem): {
  d: string;
  start: Point2D;
  end: Point2D;
} {
  const sa = getItemAnchorPoints(src);
  const ta = getItemAnchorPoints(tgt);
  const dx = ta.center.x - sa.center.x;
  const dy = ta.center.y - sa.center.y;

  let start: Point2D;
  let end: Point2D;
  let c1: Point2D;
  let c2: Point2D;

  if (Math.abs(dx) >= Math.abs(dy)) {
    start = dx >= 0 ? sa.right : sa.left;
    end = dx >= 0 ? ta.left : ta.right;
    const pull = Math.max(40, Math.abs(end.x - start.x) * 0.45);
    c1 = { x: start.x + (dx >= 0 ? pull : -pull), y: start.y };
    c2 = { x: end.x - (dx >= 0 ? pull : -pull), y: end.y };
  } else {
    start = dy >= 0 ? sa.bottom : sa.top;
    end = dy >= 0 ? ta.top : ta.bottom;
    const pull = Math.max(40, Math.abs(end.y - start.y) * 0.45);
    c1 = { x: start.x, y: start.y + (dy >= 0 ? pull : -pull) };
    c2 = { x: end.x, y: end.y - (dy >= 0 ? pull : -pull) };
  }

  const d = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(
    1
  )}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;

  return { d, start, end };
}

/** Custom compact Pen+T icon for Ink-to-Text */
const PenTextIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 19l7-7 3 3-7 7-3-3z" />
    <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
    <path d="M2 2l7.586 7.586" />
    <text
      x="15.5"
      y="9.5"
      fontSize="9"
      fontWeight="700"
      fill="currentColor"
      stroke="none"
      fontFamily="sans-serif"
    >
      T
    </text>
  </svg>
);

/** Custom compact curved branch + text icon for "Testo su curva" */
const CurvedTextIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M3 18c4-7 14-7 18 0" />
    <path d="M9.5 6.5h5" />
    <path d="M12 6.5v5.5" />
  </svg>
);

function detachItemFromCurve(
  item: WhiteboardItem,
  guides: Map<string, CurveGuide>
): WhiteboardItem {
  if (!item.pathBinding) return item;
  const guide = resolveItemCurveGuide(item.pathBinding, guides);
  if (!guide) {
    return { ...item, pathBinding: undefined };
  }
  const sample = sampleGuideAtRatio(guide, item.pathBinding.offsetRatio);
  const anchorX = sample.x + sample.nx * item.pathBinding.dy;
  const anchorY = sample.y + sample.ny * item.pathBinding.dy;
  const nextRot = normalizeAngleDeg(sample.angleDeg);
  return {
    ...item,
    x: Math.round(anchorX - item.width / 2),
    y: Math.round(anchorY - item.height / 2),
    rotation: nextRot || undefined,
    pathBinding: undefined,
  };
}

export const WhiteboardCanvas = React.forwardRef<WhiteboardCanvasHandle, WhiteboardCanvasProps>(
  ({ data, settings, onChangeWhiteboard }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);
    const editAreaRef = useRef<HTMLTextAreaElement>(null);

    const [camera, setCamera] = useState({ x: 0, y: 0, scale: 1 });
    const [viewportSize, setViewportSize] = useState({ width: 1200, height: 760 });
    const [spacePressed, setSpacePressed] = useState(false);

    // Active tools & styling
    const [tool, setTool] = useState<WhiteboardTool>('select');
    const [toolMenuOpen, setToolMenuOpen] = useState(false);
    const [curveMenuOpen, setCurveMenuOpen] = useState(false);
    const [curveBindMode, setCurveBindMode] = useState(false);
    const [autoShapeEnabled, setAutoShapeEnabled] = useState(true);
    const [penColor, setPenColor] = useState('#0F172A');
    const [penWidth, setPenWidth] = useState(3);
    const [highlighterColor, setHighlighterColor] = useState('#FDE047');
    const [stickyColorIdx, setStickyColorIdx] = useState(0);
    const [shapeKind, setShapeKind] = useState<WhiteboardShapeKind>('rect');
    const [activeFont, setActiveFont] = useState<NodeFont>(
      settings.readableFont ?? 'Plus Jakarta Sans'
    );

    // Multi-selection (items + strokes)
    const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
    const [selectedStrokeIds, setSelectedStrokeIds] = useState<Set<string>>(new Set());
    const [editingItemId, setEditingItemId] = useState<string | null>(null);
    const [editingText, setEditingText] = useState('');

    // AI panels & status toast
    const [aiImageOpen, setAiImageOpen] = useState(false);
    const [inkBusy, setInkBusy] = useState(false);
    const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

    // Live interactive previews
    const [liveStroke, setLiveStroke] = useState<{
      tool: 'pen' | 'highlighter';
      color: string;
      width: number;
      opacity: number;
      points: InkPoint[];
    } | null>(null);
    const [selectionBox, setSelectionBox] = useState<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(null);
    const [lassoPoints, setLassoPoints] = useState<Point2D[] | null>(null);
    const [liveShapeDraft, setLiveShapeDraft] = useState<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(null);
    const [liveConnector, setLiveConnector] = useState<{
      sourceId: string;
      from: Point2D;
      to: Point2D;
    } | null>(null);

    const [rotatingHud, setRotatingHud] = useState<{ itemId: string; angle: number } | null>(null);
    const lastItemTapRef = useRef<{ itemId: string; time: number; x: number; y: number } | null>(null);

    // Lossless snapshot captured while dragging the bottom-center Quadrante dial for a stroke or line
    const dialRotateRef = useRef<
      | {
          kind: 'stroke';
          strokeId: string;
          center: Point2D;
          origPoints: InkPoint[];
          origRotation: number;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
        }
      | {
          kind: 'line';
          itemId: string;
          center: Point2D;
          origStart: Point2D;
          origEnd: Point2D;
          origAngle: number;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
        }
      | null
    >(null);

    const interactionRef = useRef<
      | { type: 'none' }
      | { type: 'pan'; startClient: Point2D; startCam: { x: number; y: number } }
      | {
          type: 'draw';
          tool: 'pen' | 'highlighter';
          color: string;
          width: number;
          opacity: number;
          points: InkPoint[];
        }
      | { type: 'boxSelect'; startWorld: Point2D }
      | { type: 'lassoSelect'; points: Point2D[] }
      | { type: 'createShape'; startWorld: Point2D }
      | {
          type: 'moveSelection';
          startWorld: Point2D;
          itemOrigins: Record<string, { x: number; y: number; lineStart?: Point2D; lineEnd?: Point2D }>;
          strokeOrigins: Record<string, InkPoint[]>;
          moved: boolean;
          captured: boolean;
        }
      | {
          type: 'resizeItem';
          itemId: string;
          startWorld: Point2D;
          origX: number;
          origY: number;
          origW: number;
          origH: number;
          rotation: number;
          moved: boolean;
        }
      | {
          type: 'rotateItem';
          itemId: string;
          center: Point2D;
          moved: boolean;
        }
      | {
          type: 'rotateStroke';
          strokeId: string;
          center: Point2D;
          origPoints: InkPoint[];
          origRotation: number;
          startPointerAngle: number;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
          moved: boolean;
        }
      | {
          type: 'rotateLine';
          itemId: string;
          center: Point2D;
          origStart: Point2D;
          origEnd: Point2D;
          origAngle: number;
          startPointerAngle: number;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
          moved: boolean;
        }
      | {
          type: 'resizeStroke';
          strokeId: string;
          startWorld: Point2D;
          origPoints: InkPoint[];
          origMinX: number;
          origMinY: number;
          origW: number;
          origH: number;
          moved: boolean;
        }
      | {
          type: 'dragStrokeEndpoint';
          strokeId: string;
          endpoint: 'start' | 'end';
          origPoints: InkPoint[];
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
          moved: boolean;
        }
      | {
          type: 'bendStroke';
          strokeId: string;
          targetT: number;
          singleHandle: boolean;
          startWorld: Point2D;
          origPoints: InkPoint[];
          tValues: number[];
          moved: boolean;
        }
      | {
          type: 'dragLineEndpoint';
          itemId: string;
          endpoint: 'start' | 'end';
          origStart: Point2D;
          origEnd: Point2D;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
          moved: boolean;
        }
      | {
          type: 'slideCurveText';
          itemId: string;
          startWorld: Point2D;
          moved: boolean;
          captured: boolean;
        }
      | { type: 'connect'; sourceId: string; from: Point2D }
    >({ type: 'none' });

    const isDark = settings.theme === 'dark';

    const applyStrokeRotation = useCallback(
      (
        strokeId: string,
        nextAngleDeg: number,
        recordHistory: boolean,
        snapshot?: {
          center: Point2D;
          origPoints: InkPoint[];
          origRotation: number;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
        }
      ) => {
        const normalized = normalizeAngleDeg(nextAngleDeg);
        onChangeWhiteboard((prev) => {
          const stroke = prev.strokes.find((s) => s.id === strokeId);
          if (!stroke || stroke.points.length < 2) return prev;

          const basePoints = snapshot ? snapshot.origPoints : stroke.points;
          const baseRotation = snapshot ? snapshot.origRotation : normalizeAngleDeg(stroke.rotation ?? 0);
          const center: Point2D = snapshot
            ? snapshot.center
            : (() => {
                const b = getStrokeBounds(basePoints);
                return { x: b.cx, y: b.cy };
              })();
          const wasFlipped = snapshot
            ? snapshot.origFlipped
            : isEndpointsFlipped(basePoints[0], basePoints[basePoints.length - 1]);

          const delta = normalized - baseRotation;
          const rotatedPoints: InkPoint[] = basePoints.map((p) => {
            const rp = rotatePointAround(p, center, delta);
            return { x: rp.x, y: rp.y, pressure: p.pressure };
          });
          const nowFlipped = isEndpointsFlipped(
            rotatedPoints[0],
            rotatedPoints[rotatedPoints.length - 1]
          );
          const flippedChanged = wasFlipped !== nowFlipped;

          return {
            ...prev,
            strokes: prev.strokes.map((s) =>
              s.id === strokeId ? { ...s, points: rotatedPoints, rotation: normalized } : s
            ),
            items: prev.items.map((it) => {
              if (it.pathBinding?.targetType !== 'stroke' || it.pathBinding.targetId !== strokeId) {
                return it;
              }
              const baseOffset =
                snapshot && snapshot.origBoundOffsets[it.id] !== undefined
                  ? snapshot.origBoundOffsets[it.id]
                  : it.pathBinding.offsetRatio;
              const nextOffset = flippedChanged ? 1 - baseOffset : baseOffset;
              if (Math.abs(nextOffset - it.pathBinding.offsetRatio) < 1e-6) return it;
              return {
                ...it,
                pathBinding: { ...it.pathBinding, offsetRatio: nextOffset },
              };
            }),
          };
        }, recordHistory);
      },
      [onChangeWhiteboard]
    );

    const applyLineRotation = useCallback(
      (
        itemId: string,
        nextAngleDeg: number,
        recordHistory: boolean,
        snapshot?: {
          center: Point2D;
          origStart: Point2D;
          origEnd: Point2D;
          origAngle: number;
          origBoundOffsets: Record<string, number>;
          origFlipped: boolean;
        }
      ) => {
        const normalized = normalizeAngleDeg(nextAngleDeg);
        onChangeWhiteboard((prev) => {
          const lineItem = prev.items.find((it) => it.id === itemId);
          if (!lineItem || lineItem.kind !== 'line' || !lineItem.lineStart || !lineItem.lineEnd) {
            return prev;
          }

          const baseStart = snapshot ? snapshot.origStart : lineItem.lineStart;
          const baseEnd = snapshot ? snapshot.origEnd : lineItem.lineEnd;
          const baseAngle = snapshot ? snapshot.origAngle : getLineAngleDeg(baseStart, baseEnd);
          const center = snapshot
            ? snapshot.center
            : { x: (baseStart.x + baseEnd.x) / 2, y: (baseStart.y + baseEnd.y) / 2 };
          const wasFlipped = snapshot
            ? snapshot.origFlipped
            : isEndpointsFlipped(baseStart, baseEnd);

          const delta = normalized - baseAngle;
          const nextStart = rotatePointAround(baseStart, center, delta);
          const nextEnd = rotatePointAround(baseEnd, center, delta);
          const nowFlipped = isEndpointsFlipped(nextStart, nextEnd);
          const flippedChanged = wasFlipped !== nowFlipped;

          return {
            ...prev,
            items: prev.items.map((it) => {
              if (it.id === itemId) {
                return {
                  ...it,
                  x: Math.min(nextStart.x, nextEnd.x),
                  y: Math.min(nextStart.y, nextEnd.y),
                  width: Math.max(10, Math.abs(nextEnd.x - nextStart.x)),
                  height: Math.max(10, Math.abs(nextEnd.y - nextStart.y)),
                  lineStart: nextStart,
                  lineEnd: nextEnd,
                };
              }
              if (it.pathBinding?.targetType === 'line' && it.pathBinding.targetId === itemId) {
                const baseOffset =
                  snapshot && snapshot.origBoundOffsets[it.id] !== undefined
                    ? snapshot.origBoundOffsets[it.id]
                    : it.pathBinding.offsetRatio;
                const nextOffset = flippedChanged ? 1 - baseOffset : baseOffset;
                if (Math.abs(nextOffset - it.pathBinding.offsetRatio) < 1e-6) return it;
                return {
                  ...it,
                  pathBinding: { ...it.pathBinding, offsetRatio: nextOffset },
                };
              }
              return it;
            }),
          };
        }, recordHistory);
      },
      [onChangeWhiteboard]
    );

    const updateSelectedStrokeColor = useCallback(
      (strokeId: string, color: string) => {
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            strokes: prev.strokes.map((s) => (s.id === strokeId ? { ...s, color } : s)),
          }),
          true
        );
      },
      [onChangeWhiteboard]
    );

    const showToast = useCallback((kind: 'info' | 'error', text: string) => {
      setToast({ kind, text });
    }, []);

    useEffect(() => {
      if (!toast) return;
      const t = window.setTimeout(() => setToast(null), 4200);
      return () => window.clearTimeout(t);
    }, [toast]);

    // Observe container dimensions
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const sync = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setViewportSize({ width: rect.width, height: rect.height });
        }
      };
      sync();
      const ro = new ResizeObserver(sync);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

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

    const centerView = useCallback(() => {
      const w = viewportSize.width || 1100;
      const h = viewportSize.height || 700;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let hasAny = false;

      for (const item of data.items) {
        hasAny = true;
        if (item.kind === 'line' && item.lineStart && item.lineEnd) {
          minX = Math.min(minX, item.lineStart.x, item.lineEnd.x);
          maxX = Math.max(maxX, item.lineStart.x, item.lineEnd.x);
          minY = Math.min(minY, item.lineStart.y, item.lineEnd.y);
          maxY = Math.max(maxY, item.lineStart.y, item.lineEnd.y);
        } else {
          minX = Math.min(minX, item.x);
          maxX = Math.max(maxX, item.x + item.width);
          minY = Math.min(minY, item.y);
          maxY = Math.max(maxY, item.y + item.height);
        }
      }
      for (const st of data.strokes) {
        for (const p of st.points) {
          hasAny = true;
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
        }
      }

      if (!hasAny) {
        setCamera({ x: 0, y: 0, scale: 1 });
        return;
      }

      const contentW = Math.max(360, maxX - minX + 180);
      const contentH = Math.max(260, maxY - minY + 180);
      const scale = Math.min(1.15, Math.max(0.28, Math.min(w / contentW, h / contentH)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setCamera({ x: -cx * scale, y: -cy * scale, scale });
    }, [data.items, data.strokes, viewportSize]);

    // Auto-center once on initial mount
    const didInitCenterRef = useRef(false);
    useEffect(() => {
      if (!didInitCenterRef.current && viewportSize.width > 100) {
        didInitCenterRef.current = true;
        centerView();
      }
    }, [viewportSize.width, centerView]);

    useImperativeHandle(
      ref,
      () => ({
        centerView,
        zoomIn: () =>
          setCamera((c) => ({ ...c, scale: Math.min(3.0, Number((c.scale * 1.18).toFixed(3))) })),
        zoomOut: () =>
          setCamera((c) => ({ ...c, scale: Math.max(0.2, Number((c.scale / 1.18).toFixed(3))) })),
      }),
      [centerView]
    );

    const editingItem = useMemo(
      () => (editingItemId ? data.items.find((it) => it.id === editingItemId) ?? null : null),
      [data.items, editingItemId]
    );

    const syncEditTextareaHeight = useCallback((fontSize = 15) => {
      const ta = editAreaRef.current;
      if (!ta) return;
      const minLineH = Math.ceil(fontSize * 1.375);
      ta.style.height = '0px';
      const nextH = Math.max(minLineH, ta.scrollHeight);
      ta.style.height = `${nextH}px`;
    }, []);

    useLayoutEffect(() => {
      if (!editingItemId) return;
      syncEditTextareaHeight(editingItem?.fontSize ?? 15);
    }, [
      editingItemId,
      editingText,
      editingItem?.width,
      editingItem?.height,
      editingItem?.fontSize,
      syncEditTextareaHeight,
    ]);

    // Focus inline textarea only when entering edit mode on a new item
    useEffect(() => {
      if (!editingItemId) return;
      requestAnimationFrame(() => {
        const ta = editAreaRef.current;
        if (!ta) return;
        ta.focus();
        ta.select();
      });
    }, [editingItemId]);

    const commitItemEdit = useCallback(() => {
      if (!editingItemId) return;
      const targetId = editingItemId;
      const nextText = editingText;
      const ta = editAreaRef.current;
      const measuredContentH = ta ? ta.scrollHeight : 0;
      onChangeWhiteboard((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.id !== targetId) return it;
          const fitted = computeAutoFitBox(
            nextText,
            it.width,
            it.height,
            it.fontSize ?? 15,
            it.shapeType
          );
          const box = getItemTextBox(it);
          const extraH =
            measuredContentH > box.height ? Math.ceil(measuredContentH - box.height) + 4 : 0;
          const nextW = Math.max(it.width, fitted.width);
          const nextH = Math.max(it.height, fitted.height, it.height + extraH);
          const dx = Math.round((nextW - it.width) / 2);
          const dy = Math.round((nextH - it.height) / 2);
          return {
            ...it,
            text: nextText,
            x: it.x - dx,
            y: it.y - dy,
            width: nextW,
            height: nextH,
          };
        }),
      }), true);
      setEditingItemId(null);
    }, [editingItemId, editingText, onChangeWhiteboard]);

    const curveGuides = useMemo(() => buildCurveGuidesForWhiteboard(data), [data]);

    const deleteCurrentSelection = useCallback(() => {
      if (selectedItemIds.size === 0 && selectedStrokeIds.size === 0) return;
      onChangeWhiteboard((prev) => {
        const prevGuides = buildCurveGuidesForWhiteboard(prev);
        const removedConnectorIds = new Set(
          prev.connectors
            .filter((c) => selectedItemIds.has(c.sourceId) || selectedItemIds.has(c.targetId))
            .map((c) => c.id)
        );
        const nextItems = prev.items
          .filter((it) => !selectedItemIds.has(it.id))
          .map((it) => {
            if (!it.pathBinding) return it;
            const b = it.pathBinding;
            const targetRemoved =
              (b.targetType === 'stroke' && selectedStrokeIds.has(b.targetId)) ||
              (b.targetType === 'line' && selectedItemIds.has(b.targetId)) ||
              (b.targetType === 'connector' && removedConnectorIds.has(b.targetId));
            return targetRemoved ? detachItemFromCurve(it, prevGuides) : it;
          });
        return {
          ...prev,
          items: nextItems,
          connectors: prev.connectors.filter((c) => !removedConnectorIds.has(c.id)),
          strokes: prev.strokes.filter((s) => !selectedStrokeIds.has(s.id)),
        };
      }, true);
      setSelectedItemIds(new Set());
      setSelectedStrokeIds(new Set());
    }, [onChangeWhiteboard, selectedItemIds, selectedStrokeIds]);

    const bindTextItemToCurve = useCallback(
      (itemId: string, preferredGuide?: CurveGuide) => {
        const targetItem = data.items.find((it) => it.id === itemId);
        if (!targetItem || targetItem.kind !== 'text') return;

        // If already bound and no explicit new branch requested -> detach cleanly
        if (targetItem.pathBinding && !preferredGuide) {
          onChangeWhiteboard(
            (prev) => {
              const guides = buildCurveGuidesForWhiteboard(prev);
              return {
                ...prev,
                items: prev.items.map((it) =>
                  it.id === itemId ? detachItemFromCurve(it, guides) : it
                ),
              };
            },
            true
          );
          showToast('info', 'Scritta scollegata dalla curva.');
          return;
        }

        if (curveGuides.size === 0) {
          showToast(
            'error',
            'Disegna prima una linea, una curva o un ramo con la penna per legare il testo.'
          );
          return;
        }

        const center: Point2D = {
          x: targetItem.x + targetItem.width / 2,
          y: targetItem.y + targetItem.height / 2,
        };
        const match = preferredGuide
          ? { guide: preferredGuide, projection: projectPointOntoGuide(center, preferredGuide) }
          : findNearestCurveGuide(center, curveGuides.values());

        if (!match) {
          showToast('error', 'Nessuna linea o curva trovata sulla lavagna.');
          return;
        }

        const side = match.projection.signedNormalDist > 18 ? 'below' : 'above';
        const dy = getDefaultCurveDy(match.guide, targetItem.fontSize ?? 16, side);
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId
                ? {
                    ...it,
                    rotation: undefined,
                    pathBinding: {
                      targetType: match.guide.targetType,
                      targetId: match.guide.targetId,
                      offsetRatio: match.projection.offsetRatio,
                      dy,
                    },
                  }
                : it
            ),
          }),
          true
        );
        setSelectedItemIds(new Set([itemId]));
        setSelectedStrokeIds(new Set());
        showToast(
          'info',
          'Testo legato alla curva! Trascinalo per farlo scorrere lungo il ramo.'
        );
      },
      [curveGuides, data.items, onChangeWhiteboard, showToast]
    );

    const handleBindAllNearbyTexts = useCallback(() => {
      setCurveMenuOpen(false);
      setCurveBindMode(false);
      if (curveGuides.size === 0) {
        showToast(
          'error',
          'Disegna prima almeno una linea, curva o ramo con la penna.'
        );
        return;
      }

      const PROXIMITY_RADIUS = 280;
      let boundCount = 0;
      const updates = new Map<string, WhiteboardItem['pathBinding']>();

      for (const it of data.items) {
        if (it.kind !== 'text' || it.pathBinding || !it.text?.trim()) continue;
        const center: Point2D = {
          x: it.x + it.width / 2,
          y: it.y + it.height / 2,
        };
        const nearest = findNearestCurveGuide(center, curveGuides.values(), PROXIMITY_RADIUS);
        if (!nearest) continue;
        const side = nearest.projection.signedNormalDist > 18 ? 'below' : 'above';
        updates.set(it.id, {
          targetType: nearest.guide.targetType,
          targetId: nearest.guide.targetId,
          offsetRatio: nearest.projection.offsetRatio,
          dy: getDefaultCurveDy(nearest.guide, it.fontSize ?? 16, side),
        });
        boundCount++;
      }

      if (boundCount === 0) {
        showToast(
          'info',
          'Nessuna scritta libera trovata vicino a una curva o linea. Avvicina le parole ai rami oppure usa "Clicca parola → curva".'
        );
        return;
      }

      onChangeWhiteboard(
        (prev) => ({
          ...prev,
          items: prev.items.map((it) => {
            const nextBinding = updates.get(it.id);
            return nextBinding ? { ...it, rotation: undefined, pathBinding: nextBinding } : it;
          }),
        }),
        true
      );
      showToast(
        'info',
        boundCount === 1
          ? '1 scritta legata al ramo più vicino. Premi Ctrl+Z per annullare.'
          : `${boundCount} scritte legate ai rami più vicini. Premi Ctrl+Z per annullare.`
      );
    }, [curveGuides, data.items, onChangeWhiteboard, showToast]);

    const handleDetachAllCurveTexts = useCallback(() => {
      setCurveMenuOpen(false);
      setCurveBindMode(false);
      onChangeWhiteboard((prev) => {
        const guides = buildCurveGuidesForWhiteboard(prev);
        return {
          ...prev,
          items: prev.items.map((it) =>
            it.pathBinding ? detachItemFromCurve(it, guides) : it
          ),
        };
      }, true);
      showToast('info', 'Tutte le scritte sono state scollegate dalle curve.');
    }, [onChangeWhiteboard, showToast]);

    const handleCurveToolbarClick = useCallback(() => {
      if (curveBindMode) {
        setCurveBindMode(false);
        setCurveMenuOpen(false);
        return;
      }

      const selectedTexts = data.items.filter(
        (it) => selectedItemIds.has(it.id) && it.kind === 'text'
      );

      if (selectedTexts.length > 0) {
        setCurveMenuOpen(false);
        // Check if user also selected a specific stroke or line to bind onto
        let preferredGuide: CurveGuide | undefined;
        const selLine = data.items.find(
          (it) => selectedItemIds.has(it.id) && it.kind === 'line'
        );
        if (selLine) {
          preferredGuide = curveGuides.get(getCurveGuideKey('line', selLine.id));
        } else if (selectedStrokeIds.size === 1) {
          const onlyStrokeId = Array.from(selectedStrokeIds)[0];
          preferredGuide = curveGuides.get(getCurveGuideKey('stroke', onlyStrokeId));
        }

        const unboundTexts = selectedTexts.filter((t) => !t.pathBinding);
        if (unboundTexts.length === 0 && !preferredGuide) {
          // All selected texts are already bound -> detach them
          onChangeWhiteboard((prev) => {
            const guides = buildCurveGuidesForWhiteboard(prev);
            return {
              ...prev,
              items: prev.items.map((it) =>
                selectedItemIds.has(it.id) && it.pathBinding
                  ? detachItemFromCurve(it, guides)
                  : it
              ),
            };
          }, true);
          showToast('info', 'Testo scollegato dalla curva.');
          return;
        }

        if (curveGuides.size === 0) {
          showToast(
            'error',
            'Disegna prima una linea, una curva o un ramo con la penna.'
          );
          return;
        }

        const targetsToBind = preferredGuide ? selectedTexts : unboundTexts;
        const bindingMap = new Map<string, WhiteboardItem['pathBinding']>();
        for (const t of targetsToBind) {
          const center: Point2D = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
          const match = preferredGuide
            ? { guide: preferredGuide, projection: projectPointOntoGuide(center, preferredGuide) }
            : findNearestCurveGuide(center, curveGuides.values());
          if (!match) continue;
          const side = match.projection.signedNormalDist > 18 ? 'below' : 'above';
          bindingMap.set(t.id, {
            targetType: match.guide.targetType,
            targetId: match.guide.targetId,
            offsetRatio: match.projection.offsetRatio,
            dy: getDefaultCurveDy(match.guide, t.fontSize ?? 16, side),
          });
        }

        if (bindingMap.size > 0) {
          onChangeWhiteboard(
            (prev) => ({
              ...prev,
              items: prev.items.map((it) => {
                const nextB = bindingMap.get(it.id);
                return nextB ? { ...it, rotation: undefined, pathBinding: nextB } : it;
              }),
            }),
            true
          );
          showToast(
            'info',
            bindingMap.size === 1
              ? 'Testo legato alla curva! Trascinalo per posizionarlo lungo il ramo.'
              : `${bindingMap.size} scritte legate alle curve più vicine.`
          );
        }
        return;
      }

      // No text selected -> toggle clean dropdown with both modes
      setCurveMenuOpen((v) => !v);
    }, [
      curveBindMode,
      curveGuides,
      data.items,
      onChangeWhiteboard,
      selectedItemIds,
      selectedStrokeIds,
      showToast,
    ]);

    // Keyboard shortcuts for Space pan & Delete selection
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT');
        if (isTyping || editingItemId) return;

        if (e.code === 'Space') {
          if (target?.tagName === 'BUTTON') return;
          e.preventDefault();
          setSpacePressed(true);
          return;
        }
        if (e.key === 'Enter' && selectedItemIds.size === 1 && selectedStrokeIds.size === 0) {
          const onlyId = Array.from(selectedItemIds)[0];
          const found = data.items.find((it) => it.id === onlyId);
          if (found && found.kind !== 'image' && found.kind !== 'line') {
            e.preventDefault();
            setEditingItemId(found.id);
            setEditingText(found.text ?? '');
            return;
          }
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (selectedItemIds.size > 0 || selectedStrokeIds.size > 0) {
            e.preventDefault();
            deleteCurrentSelection();
          }
        }
        if (e.key === 'Escape') {
          setSelectedItemIds(new Set());
          setSelectedStrokeIds(new Set());
          setSpacePressed(false);
          setToolMenuOpen(false);
          setCurveMenuOpen(false);
          setCurveBindMode(false);
          setTool('select');
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') setSpacePressed(false);
      };
      const resetSpace = () => setSpacePressed(false);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', resetSpace);
      document.addEventListener('visibilitychange', resetSpace);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', resetSpace);
        document.removeEventListener('visibilitychange', resetSpace);
      };
    }, [data.items, deleteCurrentSelection, editingItemId, selectedItemIds, selectedStrokeIds.size]);

    // Wheel zoom centered at pointer
    const handleWheel = useCallback((e: React.WheelEvent) => {
      e.preventDefault();
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      setCamera((prev) => {
        const nextScale = Math.min(3.0, Math.max(0.2, prev.scale * factor));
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

    // --- INK-TO-TEXT (Vision OCR with smart branch preservation) ---
    const handleInkToText = async () => {
      if (inkBusy) return;
      const penStrokes = data.strokes.filter((s) => s.tool === 'pen');
      const explicitlySelected = data.strokes.filter((s) => selectedStrokeIds.has(s.id));
      let candidateStrokes = explicitlySelected;

      // If no strokes explicitly selected, inspect all pen strokes on board
      if (candidateStrokes.length === 0) {
        if (penStrokes.length === 0) {
          showToast(
            'info',
            'Scrivi a mano con la Penna e seleziona i tratti (Box o Lazo) per convertirli in testo.'
          );
          return;
        }
        candidateStrokes = penStrokes;
      }

      // Separate drawn branches/curves from handwritten letters so branches are NEVER erased!
      const { handwriting, branches } = separateHandwritingAndBranchStrokes(
        candidateStrokes,
        data.items
      );

      let targetStrokes = handwriting;
      let preservedBranchesCount = branches.length;

      if (targetStrokes.length === 0) {
        if (explicitlySelected.length > 0) {
          // Allow explicit user selection even on a single long stroke, unless it already has bound curve text
          const boundIds = new Set(
            data.items
              .filter((it) => it.pathBinding?.targetType === 'stroke')
              .map((it) => it.pathBinding!.targetId)
          );
          targetStrokes = explicitlySelected.filter((s) => !boundIds.has(s.id));
          preservedBranchesCount = explicitlySelected.length - targetStrokes.length;
        }
        if (targetStrokes.length === 0) {
          showToast(
            'info',
            'Ho mantenuto intatti i rami disegnati: scrivi una parola a mano vicino a un ramo e riprova.'
          );
          return;
        }
      }

      const raster = rasterizeStrokesToPngBase64(targetStrokes);
      if (!raster) {
        showToast('error', 'Impossibile acquisire i tratti selezionati.');
        return;
      }

      setInkBusy(true);
      try {
        const res = await fetch('/api/ink-to-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: raster.pngBase64 }),
        });
        const payload = (await res.json()) as { text?: string; error?: string };
        if (!res.ok || !payload.text) {
          throw new Error(payload.error || 'Errore nella trascrizione della scrittura a mano.');
        }

        const transcribed = payload.text.trim().toLocaleUpperCase('it-IT');
        const strokeIdSet = new Set(targetStrokes.map((s) => s.id));
        const enclosing = findEnclosingContainerItem(raster.bbox, data.items);

        let createdOrUpdatedId = '';

        onChangeWhiteboard((prev) => {
          const remainingStrokes = prev.strokes.filter((s) => !strokeIdSet.has(s.id));

          if (enclosing) {
            createdOrUpdatedId = enclosing.id;
            const nextItems = prev.items.map((it) => {
              if (it.id !== enclosing.id) return it;
              const combinedText = it.text?.trim()
                ? `${it.text.trim()}\n${transcribed}`
                : transcribed;
              const fontSize = it.fontSize ?? 15;
              const fitted = computeAutoFitBox(
                combinedText,
                it.width,
                it.height,
                fontSize,
                it.shapeType
              );
              return {
                ...it,
                text: combinedText,
                fontFamily: activeFont,
                width: fitted.width,
                height: fitted.height,
              };
            });
            return {
              ...prev,
              items: nextItems,
              strokes: remainingStrokes,
            };
          }

          // Create an editable digital text block preserving the exact position, size, and writing angle!
          const oriented = raster.orientedBox;
          const fontSize = Math.max(15, Math.min(28, Math.round(oriented.height * 0.46)));
          const fitted = computeAutoFitBox(
            transcribed,
            Math.max(120, Math.round(oriented.width + 26)),
            Math.max(40, Math.round(oriented.height + 14)),
            fontSize
          );
          const newItem: WhiteboardItem = {
            id: createId('wb_txt'),
            kind: 'text',
            x: Math.round(oriented.cx - fitted.width / 2),
            y: Math.round(oriented.cy - fitted.height / 2),
            width: fitted.width,
            height: fitted.height,
            text: transcribed,
            fillColor: 'transparent',
            strokeColor: isDark ? '#F1F5F9' : '#0F172A',
            fontFamily: activeFont,
            fontSize,
            rotation: oriented.angleDeg || undefined,
          };
          createdOrUpdatedId = newItem.id;

          return {
            ...prev,
            items: [...prev.items, newItem],
            strokes: remainingStrokes,
          };
        }, true);

        setSelectedStrokeIds(new Set());
        if (createdOrUpdatedId) {
          setSelectedItemIds(new Set([createdOrUpdatedId]));
        }
        const branchNote =
          preservedBranchesCount > 0 ? ' (i rami disegnati sono stati mantenuti intatti)' : '';
        showToast(
          'info',
          enclosing
            ? `Testo trascritto e impaginato nel contenitore${branchNote}.`
            : raster.angleDeg !== 0
              ? `Scrittura convertita mantenendo l'inclinazione (${raster.angleDeg}°)${branchNote}.`
              : `Scrittura convertita in testo digitale${branchNote}.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Errore di riconoscimento scrittura.'
        );
      } finally {
        setInkBusy(false);
      }
    };

    // --- INSERT AI GENERATED IMAGE ---
    const handleInsertAiImage = ({
      imageDataUrl,
      prompt,
      style,
    }: {
      imageDataUrl: string;
      prompt: string;
      style: AiImageStyle;
    }) => {
      const worldCenter = {
        x: Math.round(-camera.x / camera.scale),
        y: Math.round(-camera.y / camera.scale),
      };
      const newImg: WhiteboardItem = {
        id: createId('wb_img'),
        kind: 'image',
        x: worldCenter.x - 130,
        y: worldCenter.y - 130,
        width: 260,
        height: 260,
        imageDataUrl,
        imagePrompt: prompt,
        imageStyle: style,
      };
      onChangeWhiteboard((prev) => ({ ...prev, items: [...prev.items, newImg] }), true);
      setSelectedItemIds(new Set([newImg.id]));
      setSelectedStrokeIds(new Set());
      setTool('select');
    };

    // --- POINTER HANDLERS ON SVG CANVAS ---
    const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      if (toolMenuOpen) {
        setToolMenuOpen(false);
      }
      if (curveMenuOpen) {
        setCurveMenuOpen(false);
      }
      if (editingItemId) {
        commitItemEdit();
      }

      const world = clientToWorld(e.clientX, e.clientY);

      // Middle click or Hand tool or Spacebar -> Pan
      if (e.button === 1 || tool === 'hand' || spacePressed) {
        e.currentTarget.setPointerCapture(e.pointerId);
        interactionRef.current = {
          type: 'pan',
          startClient: { x: e.clientX, y: e.clientY },
          startCam: { x: camera.x, y: camera.y },
        };
        return;
      }

      if (e.button !== 0) return;

      // Auto-stylus detection: if physical pen/stylus touches board while in select mode
      const isStylusAutoPen =
        e.pointerType === 'pen' &&
        settings.stylusDrawByDefault &&
        tool === 'select';

      if (tool === 'pen' || tool === 'highlighter' || isStylusAutoPen) {
        e.currentTarget.setPointerCapture(e.pointerId);
        const isHL = tool === 'highlighter' && !isStylusAutoPen;
        const strokeColor = isHL ? highlighterColor : penColor;
        const strokeWidth = isHL ? 18 : penWidth;
        const opacity = isHL ? 0.36 : 1;
        const firstPt: InkPoint = { x: world.x, y: world.y, pressure: e.pressure || 0.55 };
        interactionRef.current = {
          type: 'draw',
          tool: isHL ? 'highlighter' : 'pen',
          color: strokeColor,
          width: strokeWidth,
          opacity,
          points: [firstPt],
        };
        setLiveStroke({
          tool: isHL ? 'highlighter' : 'pen',
          color: strokeColor,
          width: strokeWidth,
          opacity,
          points: [firstPt],
        });
        return;
      }

      if (tool === 'sticky') {
        const swatch = STICKY_COLORS[stickyColorIdx];
        const newSticky: WhiteboardItem = {
          id: createId('wb_stk'),
          kind: 'sticky',
          x: Math.round(world.x - 95),
          y: Math.round(world.y - 80),
          width: 190,
          height: 160,
          text: 'Nuova nota...',
          fillColor: swatch.fill,
          strokeColor: swatch.border,
          fontFamily: activeFont,
          fontSize: 15,
        };
        onChangeWhiteboard((prev) => ({ ...prev, items: [...prev.items, newSticky] }), true);
        setSelectedItemIds(new Set([newSticky.id]));
        setSelectedStrokeIds(new Set());
        setEditingItemId(newSticky.id);
        setEditingText('Nuova nota...');
        setTool('select');
        return;
      }

      if (tool === 'text') {
        const newText: WhiteboardItem = {
          id: createId('wb_txt'),
          kind: 'text',
          x: Math.round(world.x - 80),
          y: Math.round(world.y - 22),
          width: 200,
          height: 48,
          text: 'Testo libero',
          fillColor: 'transparent',
          strokeColor: isDark ? '#F1F5F9' : '#0F172A',
          fontFamily: activeFont,
          fontSize: 17,
        };
        onChangeWhiteboard((prev) => ({ ...prev, items: [...prev.items, newText] }), true);
        setSelectedItemIds(new Set([newText.id]));
        setSelectedStrokeIds(new Set());
        setEditingItemId(newText.id);
        setEditingText('Testo libero');
        setTool('select');
        return;
      }

      if (tool === 'shape') {
        e.currentTarget.setPointerCapture(e.pointerId);
        interactionRef.current = { type: 'createShape', startWorld: world };
        setLiveShapeDraft({ x: world.x, y: world.y, w: 0, h: 0 });
        return;
      }

      if (tool === 'lasso') {
        e.currentTarget.setPointerCapture(e.pointerId);
        interactionRef.current = { type: 'lassoSelect', points: [world] };
        setLassoPoints([world]);
        return;
      }

      if (tool === 'select') {
        if (!e.shiftKey) {
          setSelectedItemIds(new Set());
          setSelectedStrokeIds(new Set());
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        interactionRef.current = { type: 'boxSelect', startWorld: world };
        setSelectionBox({ x: world.x, y: world.y, w: 0, h: 0 });
      }
    };

    const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      const state = interactionRef.current;
      if (state.type === 'none') return;

      if (state.type === 'pan') {
        setCamera((c) => ({
          ...c,
          x: state.startCam.x + (e.clientX - state.startClient.x),
          y: state.startCam.y + (e.clientY - state.startClient.y),
        }));
        return;
      }

      const world = clientToWorld(e.clientX, e.clientY);

      if (state.type === 'draw') {
        const last = state.points[state.points.length - 1];
        if (!last || Math.hypot(world.x - last.x, world.y - last.y) > 2) {
          const nextPt: InkPoint = { x: world.x, y: world.y, pressure: e.pressure || 0.55 };
          state.points.push(nextPt);
          setLiveStroke({
            tool: state.tool,
            color: state.color,
            width: state.width,
            opacity: state.opacity,
            points: [...state.points],
          });
        }
        return;
      }

      if (state.type === 'boxSelect') {
        const x = Math.min(state.startWorld.x, world.x);
        const y = Math.min(state.startWorld.y, world.y);
        const w = Math.abs(world.x - state.startWorld.x);
        const h = Math.abs(world.y - state.startWorld.y);
        setSelectionBox({ x, y, w, h });
        return;
      }

      if (state.type === 'lassoSelect') {
        const last = state.points[state.points.length - 1];
        if (!last || Math.hypot(world.x - last.x, world.y - last.y) > 4) {
          state.points.push(world);
          setLassoPoints([...state.points]);
        }
        return;
      }

      if (state.type === 'createShape') {
        const x = Math.min(state.startWorld.x, world.x);
        const y = Math.min(state.startWorld.y, world.y);
        const w = Math.abs(world.x - state.startWorld.x);
        const h = Math.abs(world.y - state.startWorld.y);
        setLiveShapeDraft({ x, y, w, h });
        return;
      }

      if (state.type === 'moveSelection') {
        const dx = world.x - state.startWorld.x;
        const dy = world.y - state.startWorld.y;
        // Dead-zone so double-clicks with tiny cursor tremor never drag the item
        if (!state.moved && Math.hypot(dx, dy) <= 3) {
          return;
        }
        if (!state.captured) {
          try {
            svgRef.current?.setPointerCapture(e.pointerId);
          } catch {
            // Ignore if pointer capture is unavailable
          }
          state.captured = true;
        }
        state.moved = true;

        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) => {
              const orig = state.itemOrigins[it.id];
              if (!orig) return it;
              if (it.kind === 'line' && orig.lineStart && orig.lineEnd) {
                return {
                  ...it,
                  x: Math.round(orig.x + dx),
                  y: Math.round(orig.y + dy),
                  lineStart: {
                    x: Math.round(orig.lineStart.x + dx),
                    y: Math.round(orig.lineStart.y + dy),
                  },
                  lineEnd: {
                    x: Math.round(orig.lineEnd.x + dx),
                    y: Math.round(orig.lineEnd.y + dy),
                  },
                };
              }
              return {
                ...it,
                x: Math.round(orig.x + dx),
                y: Math.round(orig.y + dy),
              };
            }),
            strokes: prev.strokes.map((st) => {
              const origPts = state.strokeOrigins[st.id];
              if (!origPts) return st;
              return {
                ...st,
                points: origPts.map((p) => ({
                  x: p.x + dx,
                  y: p.y + dy,
                  pressure: p.pressure,
                })),
              };
            }),
          }),
          false
        );
        return;
      }

      if (state.type === 'resizeItem') {
        const dx = world.x - state.startWorld.x;
        const dy = world.y - state.startWorld.y;
        const rad = (state.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        // Project drag delta onto item's rotated local axes
        const dxLocal = dx * cos + dy * sin;
        const dyLocal = -dx * sin + dy * cos;
        const nextW = Math.max(72, Math.round(state.origW + dxLocal));
        const nextH = Math.max(44, Math.round(state.origH + dyLocal));
        // Keep the top-left corner anchored in world space while resizing a rotated item
        const halfDw = (nextW - state.origW) / 2;
        const halfDh = (nextH - state.origH) / 2;
        const origCx = state.origX + state.origW / 2;
        const origCy = state.origY + state.origH / 2;
        const nextCx = origCx + halfDw * cos - halfDh * sin;
        const nextCy = origCy + halfDw * sin + halfDh * cos;
        const nextX = Math.round(nextCx - nextW / 2);
        const nextY = Math.round(nextCy - nextH / 2);

        state.moved = true;
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) =>
              it.id === state.itemId
                ? {
                    ...it,
                    x: nextX,
                    y: nextY,
                    width: nextW,
                    height: nextH,
                  }
                : it
            ),
          }),
          false
        );
        return;
      }

      if (state.type === 'rotateItem') {
        const rawDeg =
          (Math.atan2(world.y - state.center.y, world.x - state.center.x) * 180) / Math.PI + 90;
        const nextAngle = snapRotationAngle(rawDeg, e.shiftKey);
        state.moved = true;
        setRotatingHud({ itemId: state.itemId, angle: nextAngle });
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) =>
              it.id === state.itemId ? { ...it, rotation: nextAngle } : it
            ),
          }),
          false
        );
        return;
      }

      if (state.type === 'rotateStroke') {
        const currentPointerAngle =
          (Math.atan2(world.y - state.center.y, world.x - state.center.x) * 180) / Math.PI;
        const nextAngle = snapRotationAngle(
          state.origRotation + (currentPointerAngle - state.startPointerAngle),
          e.shiftKey
        );
        state.moved = true;
        setRotatingHud({ itemId: state.strokeId, angle: nextAngle });
        applyStrokeRotation(state.strokeId, nextAngle, false, {
          center: state.center,
          origPoints: state.origPoints,
          origRotation: state.origRotation,
          origBoundOffsets: state.origBoundOffsets,
          origFlipped: state.origFlipped,
        });
        return;
      }

      if (state.type === 'rotateLine') {
        const currentPointerAngle =
          (Math.atan2(world.y - state.center.y, world.x - state.center.x) * 180) / Math.PI;
        const nextAngle = snapRotationAngle(
          state.origAngle + (currentPointerAngle - state.startPointerAngle),
          e.shiftKey
        );
        state.moved = true;
        setRotatingHud({ itemId: state.itemId, angle: nextAngle });
        applyLineRotation(state.itemId, nextAngle, false, {
          center: state.center,
          origStart: state.origStart,
          origEnd: state.origEnd,
          origAngle: state.origAngle,
          origBoundOffsets: state.origBoundOffsets,
          origFlipped: state.origFlipped,
        });
        return;
      }

      if (state.type === 'resizeStroke') {
        const dx = world.x - state.startWorld.x;
        const dy = world.y - state.startWorld.y;
        let scaleX = state.origW > 4 ? Math.max(20, state.origW + dx) / state.origW : 1;
        let scaleY = state.origH > 4 ? Math.max(20, state.origH + dy) / state.origH : 1;
        if (e.shiftKey) {
          const diagLenSq = state.origW * state.origW + state.origH * state.origH;
          if (diagLenSq > 16) {
            const dot = (state.origW + dx) * state.origW + (state.origH + dy) * state.origH;
            const minScale = 20 / Math.max(state.origW, state.origH, 1);
            const s = Math.max(minScale, dot / diagLenSq);
            scaleX = s;
            scaleY = s;
          }
        }
        const nextPoints = state.origPoints.map((p) => ({
          ...p,
          x: state.origMinX + (p.x - state.origMinX) * scaleX,
          y: state.origMinY + (p.y - state.origMinY) * scaleY,
        }));
        state.moved = true;
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            strokes: prev.strokes.map((st) =>
              st.id === state.strokeId ? { ...st, points: nextPoints } : st
            ),
          }),
          false
        );
        return;
      }

      if (state.type === 'dragStrokeEndpoint') {
        const origPoints = state.origPoints;
        const n = origPoints.length;
        if (n < 2) return;
        const origA = state.endpoint === 'end' ? origPoints[0] : origPoints[n - 1];
        const origB = state.endpoint === 'end' ? origPoints[n - 1] : origPoints[0];

        let targetB = world;
        if (e.shiftKey) {
          const dist = Math.max(8, Math.hypot(world.x - origA.x, world.y - origA.y));
          const rawDeg = (Math.atan2(world.y - origA.y, world.x - origA.x) * 180) / Math.PI;
          const snappedRad = ((Math.round(rawDeg / 15) * 15) * Math.PI) / 180;
          targetB = {
            x: origA.x + Math.cos(snappedRad) * dist,
            y: origA.y + Math.sin(snappedRad) * dist,
          };
        }

        const origLen = Math.hypot(origB.x - origA.x, origB.y - origA.y);
        let nextPoints: InkPoint[];
        if (origLen >= 8) {
          const newLen = Math.max(8, Math.hypot(targetB.x - origA.x, targetB.y - origA.y));
          const scale = newLen / origLen;
          const deltaRad =
            Math.atan2(targetB.y - origA.y, targetB.x - origA.x) -
            Math.atan2(origB.y - origA.y, origB.x - origA.x);
          const cos = Math.cos(deltaRad);
          const sin = Math.sin(deltaRad);
          nextPoints = origPoints.map((p) => {
            const dx = p.x - origA.x;
            const dy = p.y - origA.y;
            return {
              ...p,
              x: origA.x + scale * (dx * cos - dy * sin),
              y: origA.y + scale * (dx * sin + dy * cos),
            };
          });
        } else {
          const { tValues } = computeStrokeArcParams(origPoints);
          const ddx = targetB.x - origB.x;
          const ddy = targetB.y - origB.y;
          nextPoints = origPoints.map((p, idx) => {
            const t = tValues[idx] ?? idx / Math.max(1, n - 1);
            const w = Math.pow(state.endpoint === 'end' ? t : 1 - t, 1.5);
            return {
              ...p,
              x: p.x + ddx * w,
              y: p.y + ddy * w,
            };
          });
        }

        const nowFlipped = isEndpointsFlipped(nextPoints[0], nextPoints[nextPoints.length - 1]);
        const flipChanged = nowFlipped !== state.origFlipped;
        state.moved = true;
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            strokes: prev.strokes.map((st) =>
              st.id === state.strokeId ? { ...st, points: nextPoints } : st
            ),
            items:
              Object.keys(state.origBoundOffsets).length === 0
                ? prev.items
                : prev.items.map((it) => {
                    const origOffset = state.origBoundOffsets[it.id];
                    if (origOffset === undefined || !it.pathBinding) return it;
                    return {
                      ...it,
                      pathBinding: {
                        ...it.pathBinding,
                        offsetRatio: flipChanged ? 1 - origOffset : origOffset,
                      },
                    };
                  }),
          }),
          false
        );
        return;
      }

      if (state.type === 'bendStroke') {
        const dx = world.x - state.startWorld.x;
        const dy = world.y - state.startWorld.y;
        const n = state.origPoints.length;
        const sigma = 0.25;
        const peak = Math.sin(Math.PI * state.targetT);
        const nextPoints = state.origPoints.map((p, idx) => {
          if (idx === 0 || idx === n - 1) return { ...p };
          const t = state.tValues[idx] ?? idx / Math.max(1, n - 1);
          let w: number;
          if (state.singleHandle) {
            w = Math.pow(Math.sin(Math.PI * t), 1.5);
          } else {
            const raw = Math.exp(-Math.pow((t - state.targetT) / sigma, 2)) * Math.sin(Math.PI * t);
            w = peak > 1e-4 ? raw / peak : 0;
          }
          return {
            ...p,
            x: p.x + dx * w,
            y: p.y + dy * w,
          };
        });
        state.moved = true;
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            strokes: prev.strokes.map((st) =>
              st.id === state.strokeId ? { ...st, points: nextPoints } : st
            ),
          }),
          false
        );
        return;
      }

      if (state.type === 'dragLineEndpoint') {
        const fixed = state.endpoint === 'end' ? state.origStart : state.origEnd;
        let movingPt = world;
        if (e.shiftKey) {
          const dist = Math.max(10, Math.hypot(world.x - fixed.x, world.y - fixed.y));
          const rawDeg = (Math.atan2(world.y - fixed.y, world.x - fixed.x) * 180) / Math.PI;
          const snappedRad = ((Math.round(rawDeg / 15) * 15) * Math.PI) / 180;
          movingPt = {
            x: fixed.x + Math.cos(snappedRad) * dist,
            y: fixed.y + Math.sin(snappedRad) * dist,
          };
        }
        const nextStart = state.endpoint === 'start' ? movingPt : state.origStart;
        const nextEnd = state.endpoint === 'end' ? movingPt : state.origEnd;
        const nowFlipped = isEndpointsFlipped(nextStart, nextEnd);
        const flipChanged = nowFlipped !== state.origFlipped;
        state.moved = true;
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) => {
              if (it.id === state.itemId) {
                return {
                  ...it,
                  x: Math.min(nextStart.x, nextEnd.x),
                  y: Math.min(nextStart.y, nextEnd.y),
                  width: Math.max(10, Math.abs(nextEnd.x - nextStart.x)),
                  height: Math.max(10, Math.abs(nextEnd.y - nextStart.y)),
                  lineStart: nextStart,
                  lineEnd: nextEnd,
                };
              }
              const origOffset = state.origBoundOffsets[it.id];
              if (origOffset !== undefined && it.pathBinding) {
                return {
                  ...it,
                  pathBinding: {
                    ...it.pathBinding,
                    offsetRatio: flipChanged ? 1 - origOffset : origOffset,
                  },
                };
              }
              return it;
            }),
          }),
          false
        );
        return;
      }

      if (state.type === 'slideCurveText') {
        const dx = world.x - state.startWorld.x;
        const dyDrag = world.y - state.startWorld.y;
        if (!state.moved && Math.hypot(dx, dyDrag) <= 3) {
          return;
        }
        if (!state.captured) {
          try {
            svgRef.current?.setPointerCapture(e.pointerId);
          } catch {
            // Ignore if pointer capture is unavailable
          }
          state.captured = true;
        }
        state.moved = true;

        const targetItem = data.items.find((it) => it.id === state.itemId);
        const binding = targetItem?.pathBinding;
        const guide = resolveItemCurveGuide(binding, curveGuides);
        if (targetItem && binding && guide) {
          const proj = projectPointOntoGuide(world, guide);
          const fs = targetItem.fontSize ?? 16;
          // Smoothly flip above/below branch when dragged across it, otherwise stay cleanly seated
          let nextDy = binding.dy;
          if (proj.signedNormalDist > 14) {
            nextDy = getDefaultCurveDy(guide, fs, 'below');
          } else if (proj.signedNormalDist < -14) {
            nextDy = getDefaultCurveDy(guide, fs, 'above');
          }
          onChangeWhiteboard(
            (prev) => ({
              ...prev,
              items: prev.items.map((it) =>
                it.id === state.itemId && it.pathBinding
                  ? {
                      ...it,
                      pathBinding: {
                        ...it.pathBinding,
                        offsetRatio: proj.offsetRatio,
                        dy: nextDy,
                      },
                    }
                  : it
              ),
            }),
            false
          );
        }
        return;
      }

      if (state.type === 'connect') {
        setLiveConnector({ sourceId: state.sourceId, from: state.from, to: world });
      }
    };

    const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
      const state = interactionRef.current;
      if (state.type === 'none') return;

      const world = clientToWorld(e.clientX, e.clientY);

      if (state.type === 'draw') {
        if (state.points.length >= 2) {
          // Run Client-Side Auto-Forma if enabled and using Pen tool!
          const recognized =
            state.tool === 'pen' && autoShapeEnabled
              ? recognizeAutoShape(state.points)
              : null;

          if (recognized) {
            if (recognized.kind === 'line') {
              const newLine: WhiteboardItem = {
                id: createId('wb_ln'),
                kind: 'line',
                x: Math.min(recognized.start.x, recognized.end.x),
                y: Math.min(recognized.start.y, recognized.end.y),
                width: Math.max(10, Math.abs(recognized.end.x - recognized.start.x)),
                height: Math.max(10, Math.abs(recognized.end.y - recognized.start.y)),
                lineStart: recognized.start,
                lineEnd: recognized.end,
                hasArrowEnd: recognized.hasArrowEnd,
                strokeColor: state.color,
                strokeWidth: Math.max(2.5, state.width),
              };
              onChangeWhiteboard(
                (prev) => ({ ...prev, items: [...prev.items, newLine] }),
                true
              );
              showToast(
                'info',
                recognized.hasArrowEnd
                  ? 'Auto-Forma: freccia raddrizzata.'
                  : 'Auto-Forma: linea raddrizzata.'
              );
            } else {
              const newShape: WhiteboardItem = {
                id: createId('wb_shp'),
                kind: 'shape',
                shapeType: recognized.shapeType,
                x: recognized.x,
                y: recognized.y,
                width: recognized.width,
                height: recognized.height,
                text: '',
                fillColor: isDark ? '#1E293B' : '#FFFFFF',
                strokeColor: state.color || (isDark ? '#F1F5F9' : '#0F172A'),
                strokeWidth: 2.2,
                fontFamily: activeFont,
                fontSize: 15,
              };
              onChangeWhiteboard(
                (prev) => ({ ...prev, items: [...prev.items, newShape] }),
                true
              );
              const label =
                recognized.shapeType === 'rect'
                  ? 'Rettangolo'
                  : recognized.shapeType === 'ellipse'
                    ? 'Ellisse'
                    : 'Triangolo';
              showToast(
                'info',
                `Auto-Forma: ${label} creato. Doppio clic o scrivi dentro per inserire testo.`
              );
            }
          } else {
            const newStroke: WhiteboardStroke = {
              id: createId('wb_st'),
              tool: state.tool,
              color: state.color,
              width: state.width,
              opacity: state.opacity,
              points: state.points,
            };
            onChangeWhiteboard(
              (prev) => ({ ...prev, strokes: [...prev.strokes, newStroke] }),
              true
            );
          }
        }
        setLiveStroke(null);
      } else if (state.type === 'boxSelect') {
        const bx = Math.min(state.startWorld.x, world.x);
        const by = Math.min(state.startWorld.y, world.y);
        const bw = Math.abs(world.x - state.startWorld.x);
        const bh = Math.abs(world.y - state.startWorld.y);

        if (bw > 6 || bh > 6) {
          const hitItems = new Set<string>();
          for (const it of data.items) {
            const cx = it.x + it.width / 2;
            const cy = it.y + it.height / 2;
            if (isPointInRect({ x: cx, y: cy }, bx, by, bw, bh)) {
              hitItems.add(it.id);
            }
          }
          const hitStrokes = new Set<string>();
          for (const st of data.strokes) {
            if (st.points.some((p) => isPointInRect(p, bx, by, bw, bh))) {
              hitStrokes.add(st.id);
            }
          }
          setSelectedItemIds(hitItems);
          setSelectedStrokeIds(hitStrokes);
        }
        setSelectionBox(null);
      } else if (state.type === 'lassoSelect') {
        if (state.points.length >= 3) {
          const hitItems = new Set<string>();
          for (const it of data.items) {
            const cx = it.x + it.width / 2;
            const cy = it.y + it.height / 2;
            if (isPointInPolygon({ x: cx, y: cy }, state.points)) {
              hitItems.add(it.id);
            }
          }
          const hitStrokes = new Set<string>();
          for (const st of data.strokes) {
            if (st.points.some((p) => isPointInPolygon(p, state.points))) {
              hitStrokes.add(st.id);
            }
          }
          setSelectedItemIds(hitItems);
          setSelectedStrokeIds(hitStrokes);
        }
        setLassoPoints(null);
      } else if (state.type === 'createShape') {
        const x = Math.min(state.startWorld.x, world.x);
        const y = Math.min(state.startWorld.y, world.y);
        const rawW = Math.abs(world.x - state.startWorld.x);
        const rawH = Math.abs(world.y - state.startWorld.y);
        const w = rawW < 24 ? 170 : Math.round(rawW);
        const h = rawH < 24 ? 110 : Math.round(rawH);
        const finalX = rawW < 24 ? Math.round(state.startWorld.x - w / 2) : Math.round(x);
        const finalY = rawH < 24 ? Math.round(state.startWorld.y - h / 2) : Math.round(y);

        const newShape: WhiteboardItem = {
          id: createId('wb_shp'),
          kind: 'shape',
          shapeType: shapeKind,
          x: finalX,
          y: finalY,
          width: w,
          height: h,
          text: '',
          fillColor: isDark ? '#1E293B' : '#FFFFFF',
          strokeColor: isDark ? '#F1F5F9' : '#0F172A',
          strokeWidth: 2,
          fontFamily: activeFont,
          fontSize: 15,
        };
        onChangeWhiteboard((prev) => ({ ...prev, items: [...prev.items, newShape] }), true);
        setSelectedItemIds(new Set([newShape.id]));
        setSelectedStrokeIds(new Set());
        setLiveShapeDraft(null);
        setTool('select');
      } else if (state.type === 'moveSelection' && state.moved) {
        onChangeWhiteboard((prev) => ({ ...prev }), true);
      } else if (
        (state.type === 'resizeItem' ||
          state.type === 'resizeStroke' ||
          state.type === 'dragStrokeEndpoint' ||
          state.type === 'bendStroke' ||
          state.type === 'dragLineEndpoint') &&
        state.moved
      ) {
        onChangeWhiteboard((prev) => ({ ...prev }), true);
      } else if (
        state.type === 'rotateItem' ||
        state.type === 'rotateStroke' ||
        state.type === 'rotateLine'
      ) {
        if (state.moved) {
          onChangeWhiteboard((prev) => ({ ...prev }), true);
        }
        setRotatingHud(null);
      } else if (state.type === 'slideCurveText' && state.moved) {
        onChangeWhiteboard((prev) => ({ ...prev }), true);
      } else if (state.type === 'connect') {
        // Find target item under release pointer (rotation-aware)
        const target = [...data.items].reverse().find(
          (it) =>
            it.id !== state.sourceId &&
            it.kind !== 'line' &&
            isPointInRotatedItem(world, it, 12)
        );
        if (target) {
          const exists = data.connectors.some(
            (c) =>
              (c.sourceId === state.sourceId && c.targetId === target.id) ||
              (c.sourceId === target.id && c.targetId === state.sourceId)
          );
          if (!exists) {
            const conn: WhiteboardConnector = {
              id: createId('wb_cn'),
              sourceId: state.sourceId,
              targetId: target.id,
              color: '#2563EB',
            };
            onChangeWhiteboard(
              (prev) => ({ ...prev, connectors: [...prev.connectors, conn] }),
              true
            );
          }
        }
        setLiveConnector(null);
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

    // Start dragging an item (or multi-selection group), or enter inline text editing on double-click
    const handleItemPointerDown = (e: React.PointerEvent, item: WhiteboardItem) => {
      if (toolMenuOpen) {
        setToolMenuOpen(false);
      }
      if (curveMenuOpen) {
        setCurveMenuOpen(false);
      }
      if (editingItemId === item.id) {
        e.stopPropagation();
        return;
      }
      // Active "Clicca parola -> curva" mode: single click on any text binds/unbinds it immediately!
      if (curveBindMode && item.kind === 'text') {
        e.stopPropagation();
        e.preventDefault();
        bindTextItemToCurve(item.id);
        return;
      }
      if (tool === 'pen' || tool === 'highlighter' || tool === 'hand' || spacePressed) return;
      if (e.pointerType === 'pen' && settings.stylusDrawByDefault && tool === 'select') return;
      e.stopPropagation();

      if (tool === 'eraser') {
        onChangeWhiteboard((prev) => {
          const prevGuides = buildCurveGuidesForWhiteboard(prev);
          const removedConnIds = new Set(
            prev.connectors
              .filter((c) => c.sourceId === item.id || c.targetId === item.id)
              .map((c) => c.id)
          );
          return {
            ...prev,
            items: prev.items
              .filter((i) => i.id !== item.id)
              .map((it) => {
                if (!it.pathBinding) return it;
                const b = it.pathBinding;
                const orphaned =
                  (b.targetType === 'line' && b.targetId === item.id) ||
                  (b.targetType === 'connector' && removedConnIds.has(b.targetId));
                return orphaned ? detachItemFromCurve(it, prevGuides) : it;
              }),
            connectors: prev.connectors.filter((c) => !removedConnIds.has(c.id)),
          };
        }, true);
        return;
      }

      if (tool === 'connector' && item.kind !== 'line') {
        svgRef.current?.setPointerCapture(e.pointerId);
        const anchors = getItemAnchorPoints(item);
        interactionRef.current = { type: 'connect', sourceId: item.id, from: anchors.center };
        setLiveConnector({
          sourceId: item.id,
          from: anchors.center,
          to: clientToWorld(e.clientX, e.clientY),
        });
        return;
      }

      // Reliable double-click / double-tap detection (works with mouse, trackpad, touch & stylus)
      const now = Date.now();
      const prevTap = lastItemTapRef.current;
      const isDoubleTap =
        e.detail >= 2 ||
        (prevTap !== null &&
          prevTap.itemId === item.id &&
          now - prevTap.time < 380 &&
          Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 16);

      if (isDoubleTap) {
        lastItemTapRef.current = null;
        interactionRef.current = { type: 'none' };
        if (item.kind === 'line') {
          onChangeWhiteboard(
            (prev) => ({
              ...prev,
              items: prev.items.map((it) =>
                it.id === item.id ? { ...it, hasArrowEnd: !it.hasArrowEnd } : it
              ),
            }),
            true
          );
          return;
        }
        if (item.kind !== 'image') {
          e.preventDefault();
          setSelectedItemIds(new Set([item.id]));
          setSelectedStrokeIds(new Set());
          setEditingItemId(item.id);
          setEditingText(item.text ?? '');
          return;
        }
      } else {
        lastItemTapRef.current = { itemId: item.id, time: now, x: e.clientX, y: e.clientY };
      }

      // If dragging a curve-bound text item -> slide smoothly along its bound curve!
      if (item.kind === 'text' && item.pathBinding && resolveItemCurveGuide(item.pathBinding, curveGuides)) {
        setSelectedItemIds(new Set([item.id]));
        setSelectedStrokeIds(new Set());
        interactionRef.current = {
          type: 'slideCurveText',
          itemId: item.id,
          startWorld: clientToWorld(e.clientX, e.clientY),
          moved: false,
          captured: false,
        };
        return;
      }

      // Compute next selection set
      let nextItems = new Set(selectedItemIds);
      let nextStrokes = new Set(selectedStrokeIds);
      if (e.shiftKey) {
        if (nextItems.has(item.id)) nextItems.delete(item.id);
        else nextItems.add(item.id);
      } else if (!nextItems.has(item.id)) {
        nextItems = new Set([item.id]);
        nextStrokes = new Set();
      }
      setSelectedItemIds(nextItems);
      setSelectedStrokeIds(nextStrokes);

      // Prepare move origins for ALL selected items and strokes
      const itemOrigins: Record<
        string,
        { x: number; y: number; lineStart?: Point2D; lineEnd?: Point2D }
      > = {};
      for (const it of data.items) {
        if (nextItems.has(it.id)) {
          itemOrigins[it.id] = {
            x: it.x,
            y: it.y,
            lineStart: it.lineStart ? { ...it.lineStart } : undefined,
            lineEnd: it.lineEnd ? { ...it.lineEnd } : undefined,
          };
        }
      }
      const strokeOrigins: Record<string, InkPoint[]> = {};
      for (const st of data.strokes) {
        if (nextStrokes.has(st.id)) {
          strokeOrigins[st.id] = st.points.map((p) => ({ ...p }));
        }
      }

      // Defer pointer capture until actual drag movement (>3px) so clicks & dblclicks are never stolen
      interactionRef.current = {
        type: 'moveSelection',
        startWorld: clientToWorld(e.clientX, e.clientY),
        itemOrigins,
        strokeOrigins,
        moved: false,
        captured: false,
      };
    };

    // Start dragging a selected stroke
    const handleStrokePointerDown = (e: React.PointerEvent, stroke: WhiteboardStroke) => {
      if (toolMenuOpen) setToolMenuOpen(false);
      if (curveMenuOpen) setCurveMenuOpen(false);
      if (tool === 'pen' || tool === 'highlighter' || tool === 'hand' || spacePressed) return;
      e.stopPropagation();

      if (tool === 'eraser') {
        onChangeWhiteboard((prev) => {
          const prevGuides = buildCurveGuidesForWhiteboard(prev);
          return {
            ...prev,
            items: prev.items.map((it) =>
              it.pathBinding?.targetType === 'stroke' && it.pathBinding.targetId === stroke.id
                ? detachItemFromCurve(it, prevGuides)
                : it
            ),
            strokes: prev.strokes.filter((s) => s.id !== stroke.id),
          };
        }, true);
        return;
      }

      let nextStrokes = new Set(selectedStrokeIds);
      let nextItems = new Set(selectedItemIds);
      if (e.shiftKey) {
        if (nextStrokes.has(stroke.id)) nextStrokes.delete(stroke.id);
        else nextStrokes.add(stroke.id);
      } else if (!nextStrokes.has(stroke.id)) {
        nextStrokes = new Set([stroke.id]);
        nextItems = new Set();
      }
      setSelectedStrokeIds(nextStrokes);
      setSelectedItemIds(nextItems);

      const itemOrigins: Record<
        string,
        { x: number; y: number; lineStart?: Point2D; lineEnd?: Point2D }
      > = {};
      for (const it of data.items) {
        if (nextItems.has(it.id)) {
          itemOrigins[it.id] = {
            x: it.x,
            y: it.y,
            lineStart: it.lineStart ? { ...it.lineStart } : undefined,
            lineEnd: it.lineEnd ? { ...it.lineEnd } : undefined,
          };
        }
      }
      const strokeOrigins: Record<string, InkPoint[]> = {};
      for (const st of data.strokes) {
        if (nextStrokes.has(st.id)) {
          strokeOrigins[st.id] = st.points.map((p) => ({ ...p }));
        }
      }

      svgRef.current?.setPointerCapture(e.pointerId);
      interactionRef.current = {
        type: 'moveSelection',
        startWorld: clientToWorld(e.clientX, e.clientY),
        itemOrigins,
        strokeOrigins,
        moved: false,
        captured: true,
      };
    };

    const handleStartResize = (e: React.PointerEvent, item: WhiteboardItem) => {
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      interactionRef.current = {
        type: 'resizeItem',
        itemId: item.id,
        startWorld: clientToWorld(e.clientX, e.clientY),
        origX: item.x,
        origY: item.y,
        origW: item.width,
        origH: item.height,
        rotation: item.rotation ?? 0,
        moved: false,
      };
    };

    const handleStartRotate = (e: React.PointerEvent, item: WhiteboardItem) => {
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const center = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
      setRotatingHud({ itemId: item.id, angle: normalizeAngleDeg(item.rotation ?? 0) });
      interactionRef.current = {
        type: 'rotateItem',
        itemId: item.id,
        center,
        moved: false,
      };
    };

    const handleStartRotateStroke = (e: React.PointerEvent, stroke: WhiteboardStroke) => {
      if (stroke.points.length < 2) return;
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const bounds = getStrokeBounds(stroke.points);
      const center = { x: bounds.cx, y: bounds.cy };
      const startWorld = clientToWorld(e.clientX, e.clientY);
      const startPointerAngle =
        (Math.atan2(startWorld.y - center.y, startWorld.x - center.x) * 180) / Math.PI;
      const origRotation = normalizeAngleDeg(stroke.rotation ?? 0);
      const origBoundOffsets: Record<string, number> = {};
      for (const it of data.items) {
        if (it.pathBinding?.targetType === 'stroke' && it.pathBinding.targetId === stroke.id) {
          origBoundOffsets[it.id] = it.pathBinding.offsetRatio;
        }
      }
      setRotatingHud({ itemId: stroke.id, angle: origRotation });
      interactionRef.current = {
        type: 'rotateStroke',
        strokeId: stroke.id,
        center,
        origPoints: stroke.points.map((p) => ({ ...p })),
        origRotation,
        startPointerAngle,
        origBoundOffsets,
        origFlipped: isEndpointsFlipped(stroke.points[0], stroke.points[stroke.points.length - 1]),
        moved: false,
      };
    };

    const handleStartRotateLine = (e: React.PointerEvent, item: WhiteboardItem) => {
      if (!item.lineStart || !item.lineEnd) return;
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const center = {
        x: (item.lineStart.x + item.lineEnd.x) / 2,
        y: (item.lineStart.y + item.lineEnd.y) / 2,
      };
      const startWorld = clientToWorld(e.clientX, e.clientY);
      const startPointerAngle =
        (Math.atan2(startWorld.y - center.y, startWorld.x - center.x) * 180) / Math.PI;
      const origAngle = getLineAngleDeg(item.lineStart, item.lineEnd);
      const origBoundOffsets: Record<string, number> = {};
      for (const it of data.items) {
        if (it.pathBinding?.targetType === 'line' && it.pathBinding.targetId === item.id) {
          origBoundOffsets[it.id] = it.pathBinding.offsetRatio;
        }
      }
      setRotatingHud({ itemId: item.id, angle: origAngle });
      interactionRef.current = {
        type: 'rotateLine',
        itemId: item.id,
        center,
        origStart: { ...item.lineStart },
        origEnd: { ...item.lineEnd },
        origAngle,
        startPointerAngle,
        origBoundOffsets,
        origFlipped: isEndpointsFlipped(item.lineStart, item.lineEnd),
        moved: false,
      };
    };

    const handleStartResizeStroke = (e: React.PointerEvent, stroke: WhiteboardStroke) => {
      if (stroke.points.length < 2) return;
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const bounds = getStrokeBounds(stroke.points);
      interactionRef.current = {
        type: 'resizeStroke',
        strokeId: stroke.id,
        startWorld: clientToWorld(e.clientX, e.clientY),
        origPoints: stroke.points.map((p) => ({ ...p })),
        origMinX: bounds.minX,
        origMinY: bounds.minY,
        origW: bounds.width,
        origH: bounds.height,
        moved: false,
      };
    };

    const handleStartDragStrokeEndpoint = (
      e: React.PointerEvent,
      stroke: WhiteboardStroke,
      endpoint: 'start' | 'end'
    ) => {
      if (stroke.points.length < 2) return;
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const origBoundOffsets: Record<string, number> = {};
      for (const it of data.items) {
        if (it.pathBinding?.targetType === 'stroke' && it.pathBinding.targetId === stroke.id) {
          origBoundOffsets[it.id] = it.pathBinding.offsetRatio;
        }
      }
      interactionRef.current = {
        type: 'dragStrokeEndpoint',
        strokeId: stroke.id,
        endpoint,
        origPoints: stroke.points.map((p) => ({ ...p })),
        origBoundOffsets,
        origFlipped: isEndpointsFlipped(stroke.points[0], stroke.points[stroke.points.length - 1]),
        moved: false,
      };
    };

    const handleStartBendStroke = (
      e: React.PointerEvent,
      stroke: WhiteboardStroke,
      targetT: number,
      singleHandle: boolean
    ) => {
      if (stroke.points.length < 2) return;
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const dense = subdivideStrokeIfSparse(stroke.points, 28);
      const { tValues } = computeStrokeArcParams(dense);
      interactionRef.current = {
        type: 'bendStroke',
        strokeId: stroke.id,
        targetT,
        singleHandle,
        startWorld: clientToWorld(e.clientX, e.clientY),
        origPoints: dense,
        tValues,
        moved: false,
      };
    };

    const handleStartDragLineEndpoint = (
      e: React.PointerEvent,
      item: WhiteboardItem,
      endpoint: 'start' | 'end'
    ) => {
      if (!item.lineStart || !item.lineEnd) return;
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      const origBoundOffsets: Record<string, number> = {};
      for (const it of data.items) {
        if (it.pathBinding?.targetType === 'line' && it.pathBinding.targetId === item.id) {
          origBoundOffsets[it.id] = it.pathBinding.offsetRatio;
        }
      }
      interactionRef.current = {
        type: 'dragLineEndpoint',
        itemId: item.id,
        endpoint,
        origStart: { ...item.lineStart },
        origEnd: { ...item.lineEnd },
        origBoundOffsets,
        origFlipped: isEndpointsFlipped(item.lineStart, item.lineEnd),
        moved: false,
      };
    };

    const handleSmoothStroke = useCallback(
      (strokeId: string) => {
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            strokes: prev.strokes.map((st) =>
              st.id === strokeId
                ? { ...st, points: smoothStrokePoints(subdivideStrokeIfSparse(st.points, 24), 3) }
                : st
            ),
          }),
          true
        );
      },
      [onChangeWhiteboard]
    );

    const updateSelectedItemRotation = useCallback(
      (itemId: string, nextAngleDeg: number, recordHistory: boolean) => {
        const normalized = normalizeAngleDeg(nextAngleDeg);
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId ? { ...it, rotation: normalized } : it
            ),
          }),
          recordHistory
        );
      },
      [onChangeWhiteboard]
    );

    const updateSelectedItemStyle = useCallback(
      (itemId: string, patch: Partial<Pick<WhiteboardItem, 'strokeColor' | 'fillColor' | 'hasArrowEnd'>>) => {
        onChangeWhiteboard(
          (prev) => ({
            ...prev,
            items: prev.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
          }),
          true
        );
      },
      [onChangeWhiteboard]
    );

    const handleStartAnchorConnector = (
      e: React.PointerEvent,
      item: WhiteboardItem,
      pt: Point2D
    ) => {
      e.stopPropagation();
      svgRef.current?.setPointerCapture(e.pointerId);
      interactionRef.current = { type: 'connect', sourceId: item.id, from: pt };
      setLiveConnector({ sourceId: item.id, from: pt, to: clientToWorld(e.clientX, e.clientY) });
    };

    const itemMap = useMemo(() => {
      const m: Record<string, WhiteboardItem> = {};
      for (const it of data.items) m[it.id] = it;
      return m;
    }, [data.items]);

    const highlighterStrokes = useMemo(
      () => data.strokes.filter((s) => s.tool === 'highlighter'),
      [data.strokes]
    );
    const penStrokes = useMemo(
      () => data.strokes.filter((s) => s.tool === 'pen'),
      [data.strokes]
    );

    const gridPatternId = `wb_grid_${data.grid}_${isDark ? 'd' : 'l'}`;
    const cursorClass =
      tool === 'hand' || spacePressed
        ? 'cursor-grab active:cursor-grabbing'
        : tool === 'pen' || tool === 'highlighter' || tool === 'lasso' || tool === 'shape'
          ? 'cursor-crosshair'
          : tool === 'eraser'
            ? 'cursor-cell'
            : 'cursor-default';

    const totalSelected = selectedItemIds.size + selectedStrokeIds.size;
    const wbFocusActive = Boolean(settings.focusMode) && totalSelected > 0;
    const singleSelectedRotatableItem = useMemo(() => {
      if (selectedItemIds.size !== 1 || selectedStrokeIds.size > 0 || editingItemId) return null;
      const onlyId = Array.from(selectedItemIds)[0];
      const found = itemMap[onlyId];
      if (!found || found.kind === 'line' || found.pathBinding) return null;
      return found;
    }, [selectedItemIds, selectedStrokeIds.size, editingItemId, itemMap]);

    const singleSelectedLineItem = useMemo(() => {
      if (selectedItemIds.size !== 1 || selectedStrokeIds.size > 0 || editingItemId) return null;
      const onlyId = Array.from(selectedItemIds)[0];
      const found = itemMap[onlyId];
      if (!found || found.kind !== 'line') return null;
      return found;
    }, [selectedItemIds, selectedStrokeIds.size, editingItemId, itemMap]);

    const singleSelectedStroke = useMemo(() => {
      if (selectedStrokeIds.size !== 1 || selectedItemIds.size > 0 || editingItemId) return null;
      const onlyId = Array.from(selectedStrokeIds)[0];
      const found = data.strokes.find((s) => s.id === onlyId);
      if (!found || found.points.length < 2) return null;
      return found;
    }, [selectedStrokeIds, selectedItemIds.size, editingItemId, data.strokes]);

    const singleSelectedLineBoundCount = useMemo(() => {
      if (!singleSelectedLineItem) return 0;
      return data.items.filter(
        (it) =>
          it.pathBinding?.targetType === 'line' &&
          it.pathBinding.targetId === singleSelectedLineItem.id
      ).length;
    }, [singleSelectedLineItem, data.items]);

    const singleSelectedStrokeBoundCount = useMemo(() => {
      if (!singleSelectedStroke) return 0;
      return data.items.filter(
        (it) =>
          it.pathBinding?.targetType === 'stroke' &&
          it.pathBinding.targetId === singleSelectedStroke.id
      ).length;
    }, [singleSelectedStroke, data.items]);

    const singleSelectedCurveTextItem = useMemo(() => {
      if (selectedItemIds.size !== 1 || selectedStrokeIds.size > 0 || editingItemId) return null;
      const onlyId = Array.from(selectedItemIds)[0];
      const found = itemMap[onlyId];
      if (!found || found.kind !== 'text' || !found.pathBinding) return null;
      if (!resolveItemCurveGuide(found.pathBinding, curveGuides)) return null;
      return found;
    }, [selectedItemIds, selectedStrokeIds.size, editingItemId, itemMap, curveGuides]);

    const boundCurveTextCount = useMemo(
      () => data.items.filter((it) => it.kind === 'text' && Boolean(it.pathBinding)).length,
      [data.items]
    );

    const hasSelectedTextItem = useMemo(
      () =>
        data.items.some((it) => selectedItemIds.has(it.id) && it.kind === 'text'),
      [data.items, selectedItemIds]
    );

    const resolveWbFont = (itemFont?: string) => {
      if (settings.accessibilityFont === 'atkinson') {
        return '"Atkinson Hyperlegible", ui-sans-serif, sans-serif';
      }
      if (settings.accessibilityFont === 'opendyslexic') {
        return '"OpenDyslexic", "Atkinson Hyperlegible", ui-sans-serif, sans-serif';
      }
      return itemFont ?? activeFont;
    };

    return (
      <div
        ref={containerRef}
        className="relative flex-1 h-full overflow-hidden bg-white dark:bg-slate-950 synapsi-canvas-bg select-none"
        style={{ touchAction: 'none' }}
      >
        {/* Top Floating Whiteboard Action Bar (AI Ink-to-Text, Auto-Forma, AI Image, Grid, Font) */}
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm backdrop-blur-xs max-w-[96%]">
          {/* Auto-Forma Toggle */}
          <button
            type="button"
            onClick={() => setAutoShapeEnabled((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              autoShapeEnabled
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Raddrizza automaticamente rettangoli, ellissi, triangoli, linee e frecce disegnati a mano"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Auto-Forma {autoShapeEnabled ? 'ON' : 'OFF'}
          </button>

          {/* Testo su curva / ramo (Click-to-bind & Auto-bind nearby) */}
          <div className="relative flex items-center shrink-0">
            <button
              type="button"
              onClick={handleCurveToolbarClick}
              className={`pl-2.5 pr-1.5 py-1.5 rounded-l-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                curveBindMode
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : hasSelectedTextItem
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-r-0 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/80'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={
                hasSelectedTextItem
                  ? 'Lega subito il testo selezionato alla linea o curva più vicina'
                  : 'Lega le scritte lungo l’andamento delle linee e curve disegnate'
              }
            >
              <CurvedTextIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{curveBindMode ? 'Lega a curva: ON' : 'Testo su curva'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCurveMenuOpen((v) => !v)}
              aria-label="Opzioni Testo su curva"
              title="Scegli modalità: clicca singola parola oppure lega tutte le scritte vicine"
              className={`px-1.5 py-1.5 rounded-r-lg text-xs transition-colors flex items-center ${
                curveBindMode
                  ? 'bg-indigo-700 text-white hover:bg-indigo-800'
                  : hasSelectedTextItem
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-l border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/80'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {curveMenuOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full left-0 mt-2 w-64 p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-30 space-y-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    const next = !curveBindMode;
                    setCurveBindMode(next);
                    setCurveMenuOpen(false);
                    if (next) {
                      setTool('select');
                      showToast(
                        'info',
                        'Modalità attiva: clicca una parola per legarla alla curva o linea più vicina (Esc per uscire).'
                      );
                    }
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-start gap-2.5 ${
                    curveBindMode
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <MousePointer2 className="w-4 h-4 mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold leading-tight">
                      Clicca parola → curva {curveBindMode ? '(Attiva)' : ''}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      Attiva la selezione: ogni scritta che clicchi si adagia sul ramo più vicino.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleBindAllNearbyTexts}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors flex items-start gap-2.5"
                >
                  <CurvedTextIcon className="w-4 h-4 mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  <div>
                    <div className="text-xs font-semibold leading-tight">
                      Lega tutte le scritte vicine
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      Avvicina automaticamente ogni scritta al ramo, curva o linea più vicina.
                    </div>
                  </div>
                </button>

                {boundCurveTextCount > 0 && (
                  <>
                    <div className="h-px bg-slate-200 dark:bg-slate-800 my-1" />
                    <button
                      type="button"
                      onClick={handleDetachAllCurveTexts}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 transition-colors flex items-center gap-2 text-xs font-medium"
                    >
                      <Unlink className="w-3.5 h-3.5 shrink-0" />
                      <span>Scollega tutte le scritte ({boundCurveTextCount})</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 shrink-0" />

          {/* Converti scrittura in testo (Ink-to-Text Gemini 2.5 Flash) */}
          <button
            type="button"
            disabled={inkBusy}
            onClick={handleInkToText}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Trascrivi i tratti selezionati in testo digitale con AI"
          >
            {inkBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <PenTextIcon className="w-4 h-4" />
            )}
            <span>
              Converti scrittura in testo
              {selectedStrokeIds.size > 0 ? ` (${selectedStrokeIds.size})` : ''}
            </span>
          </button>

          {/* Genera Immagine AI */}
          <button
            type="button"
            onClick={() => setAiImageOpen((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              aiImageOpen
                ? 'bg-blue-600 text-white'
                : 'border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-950/70'
            }`}
            title="Genera icone, schizzi o illustrazioni didattiche con AI"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Genera Immagine AI
          </button>

          <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 shrink-0" />

          {/* Font Alta Leggibilità */}
          <select
            value={activeFont}
            onChange={(e) => setActiveFont(e.target.value as NodeFont)}
            className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none"
            title="Font ad alta leggibilità per testo e Ink-to-Text"
          >
            {READABLE_FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>

          <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 shrink-0" />

          {/* Griglia opzionale (Puntini / Quadretti / Bianca) */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
            {(
              [
                { id: 'dots', label: 'Puntini' },
                { id: 'grid', label: 'Quadretti' },
                { id: 'blank', label: 'Bianca' },
              ] as { id: WhiteboardGridStyle; label: string }[]
            ).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() =>
                  onChangeWhiteboard((prev) => ({ ...prev, grid: g.id }), false)
                }
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  data.grid === g.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        {/* Left Floating Drawing & Creation Dock */}
        <div className="absolute left-4 top-1/2 -translate-y-1/2 z-20 flex items-start gap-2">
          <div className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm flex flex-col gap-1">
            {(
              [
                { id: 'select', icon: MousePointer2, label: 'Selezione Box (trascina per multi-selezione)' },
                { id: 'lasso', icon: Lasso, label: 'Selezione Lazo (seleziona tratti scritti a mano)' },
                { id: 'hand', icon: Hand, label: 'Mano / Sposta lavagna (oppure Spazio + trascina)' },
                { id: 'pen', icon: PenTool, label: 'Penna a mano libera (supporta stilo e Auto-Forma)' },
                { id: 'highlighter', icon: Highlighter, label: 'Evidenziatore traslucido' },
                { id: 'eraser', icon: Eraser, label: 'Gomma (clicca o scorri su tratti ed elementi)' },
                { id: 'sticky', icon: StickyNote, label: 'Post-it colorato' },
                { id: 'shape', icon: Square, label: 'Forme contenitore di testo' },
                { id: 'connector', icon: ArrowUpRight, label: 'Connettore dinamico tra elementi' },
                { id: 'text', icon: Type, label: 'Blocco testo digitale' },
              ] as { id: WhiteboardTool; icon: React.FC<{ className?: string }>; label: string }[]
            ).map((btn) => {
              const Icon = btn.icon;
              const active = tool === btn.id;
              const hasSubmenu =
                btn.id === 'pen' ||
                btn.id === 'highlighter' ||
                btn.id === 'sticky' ||
                btn.id === 'shape';
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    if (hasSubmenu) {
                      if (tool === btn.id) {
                        setToolMenuOpen((open) => !open);
                      } else {
                        setTool(btn.id);
                        setToolMenuOpen(true);
                      }
                    } else {
                      setTool(btn.id);
                      setToolMenuOpen(false);
                    }
                  }}
                  title={btn.label}
                  className={`p-2 rounded-lg transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              );
            })}

            {totalSelected > 0 && (
              <>
                <div className="h-px bg-slate-200 dark:bg-slate-700 my-0.5" />
                <button
                  type="button"
                  onClick={deleteCurrentSelection}
                  title="Elimina selezione (Canc)"
                  className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {/* Contextual Sub-Options for Pen, Highlighter, Sticky, Shape (auto-close on final pick or canvas draw) */}
          {toolMenuOpen && tool === 'pen' && (
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm space-y-2.5 w-36">
              <div>
                <div className="flex justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  <span>Spessore</span>
                  <span className="font-mono tabular-nums">{penWidth}px</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={8}
                  step={0.5}
                  value={penWidth}
                  onChange={(e) => setPenWidth(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Inchiostro penna
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {PEN_SWATCHES.map(({ color, label }) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => {
                        setPenColor(color);
                        setToolMenuOpen(false);
                      }}
                      title={label}
                      aria-label={label}
                      className={`h-6 rounded-md transition-transform hover:scale-105 ${
                        penColor === color ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {toolMenuOpen && tool === 'highlighter' && (
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm space-y-2 w-36">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Evidenziatore
              </div>
              <div className="grid grid-cols-5 gap-1">
                {HIGHLIGHTER_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setHighlighterColor(c);
                      setToolMenuOpen(false);
                    }}
                    className={`h-6 rounded-md transition-transform hover:scale-105 ${
                      highlighterColor === c ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          )}

          {toolMenuOpen && tool === 'sticky' && (
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm space-y-2 w-36">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Colore Post-it
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {STICKY_COLORS.map((s, idx) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => {
                      setStickyColorIdx(idx);
                      setToolMenuOpen(false);
                    }}
                    title={s.name}
                    className={`h-6 rounded-md border transition-transform hover:scale-105 ${
                      stickyColorIdx === idx ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                    }`}
                    style={{ backgroundColor: s.fill, borderColor: s.border }}
                  />
                ))}
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">
                Clicca sulla lavagna per posizionare il post-it.
              </p>
            </div>
          )}

          {toolMenuOpen && tool === 'shape' && (
            <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm space-y-2 w-44">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Forma geometrica
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'rect', icon: Square, label: 'Rett.' },
                    { id: 'ellipse', icon: Circle, label: 'Ellisse' },
                    { id: 'triangle', icon: Triangle, label: 'Triang.' },
                    { id: 'diamond', icon: Diamond, label: 'Rombo' },
                  ] as const
                ).map((s) => {
                  const Icon = s.icon;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setShapeKind(s.id);
                        setToolMenuOpen(false);
                      }}
                      className={`py-1.5 px-2 rounded-md border text-[11px] flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        shapeKind === s.id
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{s.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Floating Mini-AI Image Generator Panel */}
        <AiImagePanel
          open={aiImageOpen}
          onClose={() => setAiImageOpen(false)}
          onInsertImage={handleInsertAiImage}
        />

        {/* Infinite SVG Whiteboard Surface */}
        <svg
          ref={svgRef}
          className={`w-full h-full ${cursorClass}`}
          onWheel={handleWheel}
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
        >
          <defs>
            <filter id="wbShadow" x="-15%" y="-15%" width="130%" height="135%">
              <feDropShadow
                dx="0"
                dy="4"
                stdDeviation="5"
                floodColor={isDark ? '#000000' : '#0F172A'}
                floodOpacity={isDark ? '0.4' : '0.10'}
              />
            </filter>
            <marker
              id="wbArrowBlue"
              markerWidth="10"
              markerHeight="10"
              refX="8"
              refY="5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M 1 1 L 9 5 L 1 9 z" fill="#2563EB" />
            </marker>
            <marker
              id="wbArrowDark"
              markerWidth="10"
              markerHeight="10"
              refX="8"
              refY="5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M 1 1 L 9 5 L 1 9 z" fill={isDark ? '#E2E8F0' : '#0F172A'} />
            </marker>

            {data.grid === 'dots' && (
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
                  opacity={0.85}
                />
              </pattern>
            )}

            {data.grid === 'grid' && (
              <pattern
                id={gridPatternId}
                width={28 * camera.scale}
                height={28 * camera.scale}
                patternUnits="userSpaceOnUse"
                x={(viewportSize.width / 2 + camera.x) % (28 * camera.scale)}
                y={(viewportSize.height / 2 + camera.y) % (28 * camera.scale)}
              >
                <path
                  d={`M ${28 * camera.scale} 0 L 0 0 0 ${28 * camera.scale}`}
                  fill="none"
                  stroke={isDark ? '#1E293B' : '#E2E8F0'}
                  strokeWidth={1}
                />
              </pattern>
            )}

            {/* Smooth oriented SVG guide paths for curve-bound branch text */}
            {data.items.map((it) => {
              if (it.kind !== 'text' || !it.pathBinding) return null;
              const guide = resolveItemCurveGuide(it.pathBinding, curveGuides);
              if (!guide) return null;
              return <path key={`tp_${it.id}`} id={`wb_tp_${it.id}`} d={guide.svgPathD} />;
            })}
          </defs>

          {/* Grid Background */}
          <rect
            width="100%"
            height="100%"
            fill={data.grid === 'blank' ? 'transparent' : `url(#${gridPatternId})`}
          />

          {/* World Layer */}
          <g
            transform={`translate(${viewportSize.width / 2 + camera.x}, ${
              viewportSize.height / 2 + camera.y
            }) scale(${camera.scale})`}
          >
            {/* 1. Highlighter Strokes Layer (underneath items) */}
            <g>
              {highlighterStrokes.map((st) => {
                const isSel = selectedStrokeIds.has(st.id);
                const strokeOpacity = wbFocusActive && !isSel ? 0.12 : isSel ? 0.65 : st.opacity;
                return (
                  <path
                    key={st.id}
                    d={buildPolylinePath(st.points)}
                    fill="none"
                    stroke={st.color}
                    strokeWidth={st.width}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={strokeOpacity}
                    style={{ transition: 'opacity 220ms ease' }}
                    onPointerDown={(e) => handleStrokePointerDown(e, st)}
                    onPointerEnter={() => {
                      if (tool === 'eraser') {
                        onChangeWhiteboard(
                          (prev) => ({
                            ...prev,
                            strokes: prev.strokes.filter((s) => s.id !== st.id),
                          }),
                          true
                        );
                      }
                    }}
                    className={tool === 'eraser' ? 'cursor-cell' : 'cursor-pointer'}
                  />
                );
              })}
            </g>

            {/* 2. Dynamic Connectors Layer */}
            <g>
              {data.connectors.map((conn) => {
                const src = itemMap[conn.sourceId];
                const tgt = itemMap[conn.targetId];
                if (!src || !tgt) return null;
                const { d } = computeDynamicConnectorPath(src, tgt);
                const connFocused =
                  !wbFocusActive ||
                  selectedItemIds.has(conn.sourceId) ||
                  selectedItemIds.has(conn.targetId);
                return (
                  <g
                    key={conn.id}
                    opacity={connFocused ? 1 : 0.14}
                    style={{ transition: 'opacity 220ms ease' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (tool === 'eraser') {
                        onChangeWhiteboard(
                          (prev) => ({
                            ...prev,
                            connectors: prev.connectors.filter((c) => c.id !== conn.id),
                          }),
                          true
                        );
                      } else {
                        onChangeWhiteboard(
                          (prev) => ({
                            ...prev,
                            connectors: prev.connectors.map((c) =>
                              c.id === conn.id ? { ...c, dashed: !c.dashed } : c
                            ),
                          }),
                          true
                        );
                      }
                    }}
                    className="cursor-pointer group"
                  >
                    <title>Clicca per tratteggiare (o usa la Gomma per eliminare)</title>
                    <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                    <path
                      d={d}
                      fill="none"
                      stroke={conn.color || '#2563EB'}
                      strokeWidth={2.4}
                      strokeDasharray={conn.dashed ? '7 5' : undefined}
                      markerEnd="url(#wbArrowBlue)"
                      className="group-hover:stroke-blue-500"
                    />
                  </g>
                );
              })}

              {liveConnector && (
                <line
                  x1={liveConnector.from.x}
                  y1={liveConnector.from.y}
                  x2={liveConnector.to.x}
                  y2={liveConnector.to.y}
                  stroke="#2563EB"
                  strokeWidth={2.4}
                  strokeDasharray="6 4"
                  markerEnd="url(#wbArrowBlue)"
                />
              )}
            </g>

            {/* 3. Whiteboard Items (Sticky Notes, Shapes, Images, Lines, Free Text) */}
            <g>
              {data.items.map((item) => {
                // Curve-bound text items are rendered in Layer 4.5 right above strokes
                if (
                  item.kind === 'text' &&
                  item.pathBinding &&
                  resolveItemCurveGuide(item.pathBinding, curveGuides)
                ) {
                  return null;
                }
                const isSelected = selectedItemIds.has(item.id);
                const isEditing = editingItemId === item.id;

                if (item.kind === 'line' && item.lineStart && item.lineEnd) {
                  return (
                    <g
                      key={item.id}
                      opacity={wbFocusActive && !isSelected ? 0.14 : 1}
                      style={{ transition: 'opacity 220ms ease' }}
                      onPointerDown={(e) => handleItemPointerDown(e, item)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        // Toggle arrowhead on double click
                        onChangeWhiteboard(
                          (prev) => ({
                            ...prev,
                            items: prev.items.map((it) =>
                              it.id === item.id ? { ...it, hasArrowEnd: !it.hasArrowEnd } : it
                            ),
                          }),
                          true
                        );
                      }}
                      className="cursor-move"
                    >
                      <title>Doppio clic per attivare/disattivare la punta freccia</title>
                      <line
                        x1={item.lineStart.x}
                        y1={item.lineStart.y}
                        x2={item.lineEnd.x}
                        y2={item.lineEnd.y}
                        stroke="transparent"
                        strokeWidth={16}
                      />
                      <line
                        x1={item.lineStart.x}
                        y1={item.lineStart.y}
                        x2={item.lineEnd.x}
                        y2={item.lineEnd.y}
                        stroke={isSelected ? '#2563EB' : item.strokeColor || '#0F172A'}
                        strokeWidth={item.strokeWidth ?? 3}
                        strokeLinecap="round"
                        markerEnd={item.hasArrowEnd ? 'url(#wbArrowDark)' : undefined}
                      />
                    </g>
                  );
                }

                const anchors = getItemAnchorPoints(item);
                const itemCx = item.x + item.width / 2;
                const itemCy = item.y + item.height / 2;
                const itemRot = item.rotation ?? 0;
                const localPorts = [
                  { local: { x: itemCx, y: item.y }, world: anchors.top },
                  { local: { x: item.x + item.width, y: itemCy }, world: anchors.right },
                  { local: { x: itemCx, y: item.y + item.height }, world: anchors.bottom },
                  { local: { x: item.x, y: itemCy }, world: anchors.left },
                ];
                const shapeFill = item.fillColor || (isDark ? '#1E293B' : '#FFFFFF');
                const shapeStroke = item.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
                const textColor =
                  item.kind === 'sticky'
                    ? '#1E293B'
                    : item.kind === 'shape'
                      ? shapeFill === 'transparent'
                        ? isDark
                          ? '#F1F5F9'
                          : '#0F172A'
                        : getContrastText(shapeFill)
                      : item.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
                const textBox = getItemTextBox(item);

                return (
                  <g
                    key={item.id}
                    transform={itemRot ? `rotate(${itemRot} ${itemCx} ${itemCy})` : undefined}
                    opacity={wbFocusActive && !isSelected ? 0.14 : 1}
                    style={{ transition: 'opacity 220ms ease' }}
                    onPointerDown={(e) => handleItemPointerDown(e, item)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (item.kind === 'image') return;
                      setEditingItemId(item.id);
                      setEditingText(item.text ?? '');
                    }}
                    className={tool === 'connector' ? 'cursor-crosshair' : 'cursor-move'}
                  >
                    {/* Visual geometry by kind */}
                    {item.kind === 'sticky' && (
                      <rect
                        x={item.x}
                        y={item.y}
                        width={item.width}
                        height={item.height}
                        rx={8}
                        fill={item.fillColor || '#FEF08A'}
                        stroke={item.strokeColor || '#EAB308'}
                        strokeWidth={isSelected ? 2 : 1.2}
                        filter="url(#wbShadow)"
                      />
                    )}

                    {item.kind === 'shape' && item.shapeType === 'rect' && (
                      <rect
                        x={item.x}
                        y={item.y}
                        width={item.width}
                        height={item.height}
                        rx={10}
                        fill={shapeFill}
                        stroke={shapeStroke}
                        strokeWidth={item.strokeWidth ?? 2.2}
                        filter={shapeFill === 'transparent' ? undefined : 'url(#wbShadow)'}
                      />
                    )}

                    {item.kind === 'shape' && item.shapeType === 'ellipse' && (
                      <ellipse
                        cx={item.x + item.width / 2}
                        cy={item.y + item.height / 2}
                        rx={item.width / 2}
                        ry={item.height / 2}
                        fill={shapeFill}
                        stroke={shapeStroke}
                        strokeWidth={item.strokeWidth ?? 2.2}
                        filter={shapeFill === 'transparent' ? undefined : 'url(#wbShadow)'}
                      />
                    )}

                    {item.kind === 'shape' && item.shapeType === 'triangle' && (
                      <polygon
                        points={`${item.x + item.width / 2},${item.y} ${item.x + item.width},${
                          item.y + item.height
                        } ${item.x},${item.y + item.height}`}
                        fill={shapeFill}
                        stroke={shapeStroke}
                        strokeWidth={item.strokeWidth ?? 2.2}
                        strokeLinejoin="round"
                        filter={shapeFill === 'transparent' ? undefined : 'url(#wbShadow)'}
                      />
                    )}

                    {item.kind === 'shape' && item.shapeType === 'diamond' && (
                      <polygon
                        points={`${item.x + item.width / 2},${item.y} ${item.x + item.width},${
                          item.y + item.height / 2
                        } ${item.x + item.width / 2},${item.y + item.height} ${item.x},${
                          item.y + item.height / 2
                        }`}
                        fill={shapeFill}
                        stroke={shapeStroke}
                        strokeWidth={item.strokeWidth ?? 2.2}
                        strokeLinejoin="round"
                        filter={shapeFill === 'transparent' ? undefined : 'url(#wbShadow)'}
                      />
                    )}

                    {item.kind === 'text' && (
                      <rect
                        x={item.x}
                        y={item.y}
                        width={item.width}
                        height={item.height}
                        rx={8}
                        fill={isSelected ? (isDark ? 'rgba(37,99,235,0.12)' : 'rgba(37,99,235,0.06)') : 'transparent'}
                        stroke={isSelected ? '#2563EB' : 'transparent'}
                        strokeWidth={1.5}
                        strokeDasharray="5 3"
                      />
                    )}

                    {item.kind === 'image' && (
                      <g>
                        <rect
                          x={item.x}
                          y={item.y}
                          width={item.width}
                          height={item.height}
                          rx={12}
                          fill="#FFFFFF"
                          stroke={isSelected ? '#2563EB' : isDark ? '#334155' : '#E2E8F0'}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                          filter="url(#wbShadow)"
                        />
                        {item.imageDataUrl ? (
                          <image
                            href={item.imageDataUrl}
                            x={item.x + 6}
                            y={item.y + 6}
                            width={Math.max(10, item.width - 12)}
                            height={Math.max(10, item.height - 12)}
                            preserveAspectRatio="xMidYMid meet"
                          />
                        ) : (
                          <foreignObject
                            x={item.x}
                            y={item.y}
                            width={item.width}
                            height={item.height}
                          >
                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                              <ImageIcon className="w-8 h-8" />
                            </div>
                          </foreignObject>
                        )}
                      </g>
                    )}

                    {/* Centered Text Content inside Sticky / Shape / Text block */}
                    {item.kind !== 'image' && !isEditing && (
                      <foreignObject
                        x={textBox.x}
                        y={textBox.y}
                        width={textBox.width}
                        height={textBox.height}
                        className="pointer-events-none select-none"
                      >
                        <div
                          className={`w-full h-full flex items-center overflow-hidden ${
                            item.kind === 'text' ? 'justify-start text-left' : 'justify-center text-center'
                          }`}
                        >
                          {item.text?.trim() ? (
                            <div
                              className="whitespace-pre-wrap break-words leading-snug font-medium w-full"
                              style={{
                                fontFamily: resolveWbFont(item.fontFamily),
                                fontSize: `${item.fontSize ?? 15}px`,
                                color: textColor,
                              }}
                            >
                              {item.text}
                            </div>
                          ) : (
                            item.kind === 'shape' &&
                            isSelected && (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                                Doppio clic per scrivere
                              </span>
                            )
                          )}
                        </div>
                      </foreignObject>
                    )}

                    {/* Inline Text Editor inside Shape / Sticky / Text — starts dead-center and expands symmetrically toward borders */}
                    {isEditing && (
                      <foreignObject
                        x={textBox.x}
                        y={textBox.y}
                        width={textBox.width}
                        height={textBox.height}
                        onPointerDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (e.target !== editAreaRef.current) {
                              e.preventDefault();
                              editAreaRef.current?.focus();
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (e.target !== editAreaRef.current) {
                              editAreaRef.current?.focus();
                            }
                          }}
                          className={`w-full h-full flex items-center overflow-hidden cursor-text ${
                            item.kind === 'text' ? 'justify-start' : 'justify-center'
                          }`}
                        >
                          <textarea
                            ref={editAreaRef}
                            rows={1}
                            value={editingText}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setEditingText(nextVal);
                              const ta = e.currentTarget;
                              const minLineH = Math.ceil((item.fontSize ?? 15) * 1.375);
                              ta.style.height = '0px';
                              const measuredH = Math.max(minLineH, ta.scrollHeight);
                              ta.style.height = `${measuredH}px`;

                              // Fill available space toward the borders first; once full, expand symmetrically around center
                              const fitted = computeAutoFitBox(
                                nextVal,
                                item.width,
                                item.height,
                                item.fontSize ?? 15,
                                item.shapeType
                              );
                              const extraHNeeded =
                                measuredH > textBox.height
                                  ? Math.ceil(measuredH - textBox.height) + 4
                                  : 0;
                              const targetW = Math.max(item.width, fitted.width);
                              const targetH = Math.max(
                                item.height,
                                fitted.height,
                                item.height + extraHNeeded
                              );
                              if (targetW > item.width || targetH > item.height) {
                                const dx = Math.round((targetW - item.width) / 2);
                                const dy = Math.round((targetH - item.height) / 2);
                                onChangeWhiteboard(
                                  (prev) => ({
                                    ...prev,
                                    items: prev.items.map((it) =>
                                      it.id === item.id
                                        ? {
                                            ...it,
                                            x: it.x - dx,
                                            y: it.y - dy,
                                            width: targetW,
                                            height: targetH,
                                          }
                                        : it
                                    ),
                                  }),
                                  false
                                );
                              }
                            }}
                            onBlur={commitItemEdit}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Escape') {
                                commitItemEdit();
                              }
                            }}
                            className={`w-full p-0 m-0 border-0 bg-transparent resize-none focus:outline-none leading-snug font-medium overflow-hidden whitespace-pre-wrap break-words ${
                              item.kind === 'text' ? 'text-left' : 'text-center'
                            }`}
                            style={{
                              fontFamily: resolveWbFont(item.fontFamily),
                              fontSize: `${item.fontSize ?? 15}px`,
                              color: textColor,
                            }}
                          />
                        </div>
                      </foreignObject>
                    )}

                    {/* Selection Bounding Box + Rotation Handle + Resize Handle + 4 Dynamic Connector Ports */}
                    {isSelected && !isEditing && (
                      <g>
                        <rect
                          x={item.x - 3}
                          y={item.y - 3}
                          width={item.width + 6}
                          height={item.height + 6}
                          rx={6}
                          fill="none"
                          stroke="#2563EB"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                          className="pointer-events-none"
                        />

                        {/* Top-center Rotation Stem & Interactive Handle */}
                        <line
                          x1={itemCx}
                          y1={item.y - 3}
                          x2={itemCx}
                          y2={item.y - 26}
                          stroke="#2563EB"
                          strokeWidth={1.6}
                          className="pointer-events-none"
                        />
                        <g
                          transform={`translate(${itemCx}, ${item.y - 32})`}
                          onPointerDown={(e) => handleStartRotate(e, item)}
                          className="cursor-grab active:cursor-grabbing"
                        >
                          <title>Trascina per ruotare (Shift = scatti da 15°)</title>
                          <circle
                            r={9.5}
                            fill="#FFFFFF"
                            stroke="#2563EB"
                            strokeWidth={2}
                          />
                          <path
                            d="M -3.8 -1.2 A 4.2 4.2 0 1 1 -1.5 3.8 M -4.2 -3.8 L -4.1 -0.8 L -1.1 -1.3"
                            fill="none"
                            stroke="#2563EB"
                            strokeWidth={1.6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </g>

                        {/* Live Angle Badge while actively rotating */}
                        {rotatingHud?.itemId === item.id && (
                          <g
                            transform={`translate(${itemCx + 28}, ${item.y - 32}) rotate(${-itemRot})`}
                            className="pointer-events-none"
                          >
                            <rect
                              x={-22}
                              y={-11}
                              width={44}
                              height={22}
                              rx={6}
                              fill="#0F172A"
                            />
                            <text
                              x={0}
                              y={0.5}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#FFFFFF"
                              fontSize={11}
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight={600}
                            >
                              {rotatingHud.angle}°
                            </text>
                          </g>
                        )}

                        {/* Bottom-right resize handle */}
                        <rect
                          x={item.x + item.width - 5}
                          y={item.y + item.height - 5}
                          width={11}
                          height={11}
                          rx={2.5}
                          fill="#FFFFFF"
                          stroke="#2563EB"
                          strokeWidth={2}
                          onPointerDown={(e) => handleStartResize(e, item)}
                          className="cursor-nwse-resize"
                        />

                        {/* 4 Connector Ports */}
                        {localPorts.map((port, idx) => (
                          <circle
                            key={idx}
                            cx={port.local.x}
                            cy={port.local.y}
                            r={5.5}
                            fill="#2563EB"
                            stroke="#FFFFFF"
                            strokeWidth={1.8}
                            onPointerDown={(e) => handleStartAnchorConnector(e, item, port.world)}
                            className="cursor-crosshair opacity-85 hover:opacity-100"
                          >
                            <title>Trascina verso un altro elemento per collegarli</title>
                          </circle>
                        ))}
                      </g>
                    )}
                  </g>
                );
              })}
            </g>

            {/* 4. Freehand Pen Strokes Layer */}
            <g>
              {penStrokes.map((st) => {
                const isSel = selectedStrokeIds.has(st.id);
                const strokePath = buildPressureInkPath(st.points, st.width);
                return (
                  <g
                    key={st.id}
                    opacity={wbFocusActive && !isSel ? 0.14 : 1}
                    style={{ transition: 'opacity 220ms ease' }}
                    onPointerDown={(e) => handleStrokePointerDown(e, st)}
                    onPointerEnter={() => {
                      if (tool === 'eraser') {
                        onChangeWhiteboard((prev) => {
                          const prevGuides = buildCurveGuidesForWhiteboard(prev);
                          return {
                            ...prev,
                            items: prev.items.map((it) =>
                              it.pathBinding?.targetType === 'stroke' &&
                              it.pathBinding.targetId === st.id
                                ? detachItemFromCurve(it, prevGuides)
                                : it
                            ),
                            strokes: prev.strokes.filter((s) => s.id !== st.id),
                          };
                        }, true);
                      }
                    }}
                    className={tool === 'eraser' ? 'cursor-cell' : 'cursor-pointer'}
                  >
                    {/* Invisible wider hit area for easy selection */}
                    <path
                      d={buildPolylinePath(st.points)}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={Math.max(14, st.width + 10)}
                    />
                    {isSel && (
                      <path
                        d={buildPolylinePath(st.points)}
                        fill="none"
                        stroke="#2563EB"
                        strokeWidth={st.width + 8}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.28}
                      />
                    )}
                    <path d={strokePath} fill={st.color} />
                  </g>
                );
              })}

              {/* Live Drawing Stroke */}
              {liveStroke && liveStroke.points.length > 0 && (
                liveStroke.tool === 'highlighter' ? (
                  <path
                    d={buildPolylinePath(liveStroke.points)}
                    fill="none"
                    stroke={liveStroke.color}
                    strokeWidth={liveStroke.width}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={liveStroke.opacity}
                  />
                ) : (
                  <path
                    d={buildPressureInkPath(liveStroke.points, liveStroke.width)}
                    fill={liveStroke.color}
                  />
                )
              )}
            </g>

            {/* 4.5 Curve-Bound Text Layer (follows drawn branches, lines & connectors via SVG <textPath>) */}
            <g>
              {data.items.map((item) => {
                if (item.kind !== 'text' || !item.pathBinding) return null;
                const guide = resolveItemCurveGuide(item.pathBinding, curveGuides);
                if (!guide) return null;

                const isSelected = selectedItemIds.has(item.id);
                const isEditing = editingItemId === item.id;
                const fs = item.fontSize ?? 16;
                const fontFam = resolveWbFont(item.fontFamily);
                const textColor = item.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
                const haloColor = isDark ? 'rgba(2, 6, 23, 0.85)' : 'rgba(255, 255, 255, 0.9)';
                const sample = sampleGuideAtRatio(guide, item.pathBinding.offsetRatio);
                const anchorX = sample.x + sample.nx * item.pathBinding.dy;
                const anchorY = sample.y + sample.ny * item.pathBinding.dy;

                if (isEditing) {
                  const editW = Math.max(140, item.width);
                  const editH = Math.max(40, item.height);
                  return (
                    <g
                      key={`ct_edit_${item.id}`}
                      transform={`rotate(${sample.angleDeg.toFixed(1)} ${anchorX.toFixed(1)} ${anchorY.toFixed(1)})`}
                    >
                      <foreignObject
                        x={anchorX - editW / 2}
                        y={anchorY - editH / 2}
                        width={editW}
                        height={editH}
                        onPointerDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <div className="w-full h-full flex items-center justify-center rounded-md bg-white/95 dark:bg-slate-900/95 ring-2 ring-indigo-500 shadow-sm px-2">
                          <textarea
                            ref={editAreaRef}
                            rows={1}
                            value={editingText}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              setEditingText(e.target.value);
                              const ta = e.currentTarget;
                              const minLineH = Math.ceil(fs * 1.375);
                              ta.style.height = '0px';
                              ta.style.height = `${Math.max(minLineH, ta.scrollHeight)}px`;
                            }}
                            onBlur={commitItemEdit}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Escape') {
                                commitItemEdit();
                              }
                            }}
                            className="w-full p-0 m-0 border-0 bg-transparent resize-none focus:outline-none leading-snug font-medium text-center overflow-hidden whitespace-pre-wrap break-words"
                            style={{
                              fontFamily: fontFam,
                              fontSize: `${fs}px`,
                              color: textColor,
                            }}
                          />
                        </div>
                      </foreignObject>
                    </g>
                  );
                }

                const startOffsetPct = computeTextPathStartOffsetPct(
                  guide,
                  item.pathBinding.offsetRatio
                );
                const lines = (item.text || '')
                  .split('\n')
                  .map((l) => l.trim())
                  .filter((l) => l.length > 0);
                const displayLines = lines.length > 0 ? lines : ['Testo'];
                const lineH = Math.round(fs * 1.28);
                const baseDy = item.pathBinding.dy;

                return (
                  <g
                    key={`ct_${item.id}`}
                    opacity={wbFocusActive && !isSelected ? 0.14 : 1}
                    style={{ transition: 'opacity 220ms ease' }}
                    onPointerDown={(e) => handleItemPointerDown(e, item)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingItemId(item.id);
                      setEditingText(item.text ?? '');
                    }}
                    className={
                      curveBindMode
                        ? 'cursor-pointer'
                        : tool === 'eraser'
                          ? 'cursor-cell'
                          : 'cursor-grab active:cursor-grabbing'
                    }
                  >
                    <title>
                      Trascina lungo la curva per spostare · Doppio clic per modificare
                    </title>
                    {isSelected && (
                      <circle
                        cx={sample.x}
                        cy={sample.y}
                        r={4.5}
                        fill="#4F46E5"
                        stroke="#FFFFFF"
                        strokeWidth={1.8}
                        className="pointer-events-none"
                      />
                    )}
                    {displayLines.map((line, idx) => {
                      const lineDy =
                        baseDy >= 0
                          ? baseDy + idx * lineH
                          : baseDy - (displayLines.length - 1 - idx) * lineH;
                      return (
                        <text
                          key={idx}
                          dy={lineDy}
                          fontFamily={fontFam}
                          fontSize={fs}
                          fontWeight={600}
                          fill={isSelected ? '#4F46E5' : textColor}
                          stroke={isSelected ? 'rgba(79, 70, 229, 0.22)' : haloColor}
                          strokeWidth={isSelected ? 5 : 3.5}
                          strokeLinejoin="round"
                          paintOrder="stroke"
                          className="select-none"
                        >
                          <textPath
                            href={`#wb_tp_${item.id}`}
                            startOffset={`${startOffsetPct.toFixed(2)}%`}
                            textAnchor="middle"
                          >
                            {line}
                          </textPath>
                        </text>
                      );
                    })}
                  </g>
                );
              })}
            </g>

            {/* 4.8 On-Canvas Selection Frame, Resize, Sculpt & Rotation Handles for Single Selected Stroke or Straight Line */}
            {singleSelectedStroke && (() => {
              const st = singleSelectedStroke;
              const bounds = getStrokeBounds(st.points);
              const pad = Math.max(10, Math.round(st.width / 2) + 6);
              const bx = bounds.minX - pad;
              const by = bounds.minY - pad;
              const bw = Math.max(24, bounds.width + pad * 2);
              const bh = Math.max(24, bounds.height + pad * 2);
              const cx = bx + bw / 2;
              const isActivelyRotating = rotatingHud?.itemId === st.id;
              const hasEndpoints = st.points.length >= 2;
              const startPt = hasEndpoints ? st.points[0] : null;
              const endPt = hasEndpoints ? st.points[st.points.length - 1] : null;
              const arc = hasEndpoints ? computeStrokeArcParams(st.points) : null;
              const bendTs =
                arc && arc.totalLen >= 180
                  ? [0.33, 0.67]
                  : arc && arc.totalLen >= 28
                    ? [0.5]
                    : [];

              return (
                <g>
                  <rect
                    x={bx}
                    y={by}
                    width={bw}
                    height={bh}
                    rx={6}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    className="pointer-events-none"
                  />
                  {isActivelyRotating && (
                    <circle
                      cx={bounds.cx}
                      cy={bounds.cy}
                      r={3.5}
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                      className="pointer-events-none"
                    />
                  )}
                  <line
                    x1={cx}
                    y1={by}
                    x2={cx}
                    y2={by - 24}
                    stroke="#2563EB"
                    strokeWidth={1.6}
                    className="pointer-events-none"
                  />
                  <g
                    transform={`translate(${cx}, ${by - 30})`}
                    onPointerDown={(e) => handleStartRotateStroke(e, st)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <title>Trascina per ruotare il tratto e i testi collegati (Shift = scatti da 15°)</title>
                    <circle r={9.5} fill="#FFFFFF" stroke="#2563EB" strokeWidth={2} />
                    <path
                      d="M -3.8 -1.2 A 4.2 4.2 0 1 1 -1.5 3.8 M -4.2 -3.8 L -4.1 -0.8 L -1.1 -1.3"
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth={1.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                  {isActivelyRotating && rotatingHud && (
                    <g
                      transform={`translate(${cx + 28}, ${by - 30})`}
                      className="pointer-events-none"
                    >
                      <rect x={-22} y={-11} width={44} height={22} rx={6} fill="#0F172A" />
                      <text
                        x={0}
                        y={0.5}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#FFFFFF"
                        fontSize={11}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={600}
                      >
                        {rotatingHud.angle}°
                      </text>
                    </g>
                  )}

                  {/* Bottom-Right Resize Handle */}
                  {hasEndpoints && (
                    <g
                      transform={`translate(${bx + bw}, ${by + bh})`}
                      onPointerDown={(e) => handleStartResizeStroke(e, st)}
                      className="cursor-nwse-resize"
                    >
                      <title>Ridimensiona tratto (Shift = scala proporzionale)</title>
                      <rect
                        x={-5.5}
                        y={-5.5}
                        width={11}
                        height={11}
                        rx={2.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                  )}

                  {/* Bend / Sculpt Control Diamond(s) Along Curve */}
                  {arc &&
                    bendTs.map((targetT) => {
                      const pt = sampleStrokeAtT(st.points, arc.tValues, targetT);
                      return (
                        <g
                          key={`bend-${targetT}`}
                          transform={`translate(${pt.x}, ${pt.y})`}
                          onPointerDown={(e) =>
                            handleStartBendStroke(e, st, targetT, bendTs.length === 1)
                          }
                          className="cursor-grab active:cursor-grabbing"
                        >
                          <title>
                            Trascina per modellare e curvare il tratto mantenendo fisse le estremità
                          </title>
                          <circle r={11} fill="transparent" />
                          <rect
                            x={-5}
                            y={-5}
                            width={10}
                            height={10}
                            rx={1.5}
                            transform="rotate(45)"
                            fill="#6366F1"
                            stroke="#FFFFFF"
                            strokeWidth={1.8}
                          />
                        </g>
                      );
                    })}

                  {/* Start Endpoint Handle (Teal Ring) */}
                  {startPt && (
                    <g
                      transform={`translate(${startPt.x}, ${startPt.y})`}
                      onPointerDown={(e) => handleStartDragStrokeEndpoint(e, st, 'start')}
                      className="cursor-move"
                    >
                      <title>
                        Trascina l&apos;inizio della curva per allungarla o orientarla (Shift = scatti da 15°)
                      </title>
                      <circle r={11} fill="transparent" />
                      <circle r={6} fill="#FFFFFF" stroke="#0D9488" strokeWidth={2.2} />
                      <circle r={2} fill="#0D9488" className="pointer-events-none" />
                    </g>
                  )}

                  {/* End Endpoint Handle (Solid Blue Target for Continuing Sub-Branches) */}
                  {endPt && (
                    <g
                      transform={`translate(${endPt.x}, ${endPt.y})`}
                      onPointerDown={(e) => handleStartDragStrokeEndpoint(e, st, 'end')}
                      className="cursor-move"
                    >
                      <title>
                        Trascina l&apos;estremità finale per posizionare dove continuare i sottorami (Shift = scatti da 15°)
                      </title>
                      <circle r={12} fill="transparent" />
                      <circle r={6.5} fill="#2563EB" stroke="#FFFFFF" strokeWidth={2.2} />
                    </g>
                  )}
                </g>
              );
            })()}

            {singleSelectedLineItem &&
              singleSelectedLineItem.lineStart &&
              singleSelectedLineItem.lineEnd &&
              (() => {
                const ln = singleSelectedLineItem;
                const s = ln.lineStart!;
                const ePt = ln.lineEnd!;
                const pad = 10;
                const minX = Math.min(s.x, ePt.x);
                const maxX = Math.max(s.x, ePt.x);
                const minY = Math.min(s.y, ePt.y);
                const maxY = Math.max(s.y, ePt.y);
                const bx = minX - pad;
                const by = minY - pad;
                const bw = Math.max(24, maxX - minX + pad * 2);
                const bh = Math.max(24, maxY - minY + pad * 2);
                const cx = (s.x + ePt.x) / 2;
                const cy = (s.y + ePt.y) / 2;
                const isActivelyRotating = rotatingHud?.itemId === ln.id;

                return (
                  <g>
                    <rect
                      x={bx}
                      y={by}
                      width={bw}
                      height={bh}
                      rx={6}
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth={1.6}
                      strokeDasharray="4 3"
                      className="pointer-events-none"
                    />
                    {isActivelyRotating && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={3.5}
                        fill="#2563EB"
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                        className="pointer-events-none"
                      />
                    )}
                    <line
                      x1={cx}
                      y1={by}
                      x2={cx}
                      y2={by - 24}
                      stroke="#2563EB"
                      strokeWidth={1.6}
                      className="pointer-events-none"
                    />
                    <g
                      transform={`translate(${cx}, ${by - 30})`}
                      onPointerDown={(e) => handleStartRotateLine(e, ln)}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <title>Trascina per ruotare la linea e i testi collegati (Shift = scatti da 15°)</title>
                      <circle r={9.5} fill="#FFFFFF" stroke="#2563EB" strokeWidth={2} />
                      <path
                        d="M -3.8 -1.2 A 4.2 4.2 0 1 1 -1.5 3.8 M -4.2 -3.8 L -4.1 -0.8 L -1.1 -1.3"
                        fill="none"
                        stroke="#2563EB"
                        strokeWidth={1.6}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                    {isActivelyRotating && rotatingHud && (
                      <g
                        transform={`translate(${cx + 28}, ${by - 30})`}
                        className="pointer-events-none"
                      >
                        <rect x={-22} y={-11} width={44} height={22} rx={6} fill="#0F172A" />
                        <text
                          x={0}
                          y={0.5}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#FFFFFF"
                          fontSize={11}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={600}
                        >
                          {rotatingHud.angle}°
                        </text>
                      </g>
                    )}

                    {/* Line Start Endpoint Handle */}
                    <g
                      transform={`translate(${s.x}, ${s.y})`}
                      onPointerDown={(e) => handleStartDragLineEndpoint(e, ln, 'start')}
                      className="cursor-move"
                    >
                      <title>Trascina l&apos;inizio della linea (Shift = scatti da 15°)</title>
                      <circle r={11} fill="transparent" />
                      <circle r={6} fill="#FFFFFF" stroke="#0D9488" strokeWidth={2.2} />
                      <circle r={2} fill="#0D9488" className="pointer-events-none" />
                    </g>

                    {/* Line End Endpoint Handle */}
                    <g
                      transform={`translate(${ePt.x}, ${ePt.y})`}
                      onPointerDown={(e) => handleStartDragLineEndpoint(e, ln, 'end')}
                      className="cursor-move"
                    >
                      <title>
                        Trascina l&apos;estremità finale della linea per posizionare dove continuare i sottorami (Shift = scatti da 15°)
                      </title>
                      <circle r={12} fill="transparent" />
                      <circle r={6.5} fill="#2563EB" stroke="#FFFFFF" strokeWidth={2.2} />
                    </g>
                  </g>
                );
              })()}

            {/* 5. Live Shape Draft Preview */}
            {liveShapeDraft && (
              <rect
                x={liveShapeDraft.x}
                y={liveShapeDraft.y}
                width={liveShapeDraft.w}
                height={liveShapeDraft.h}
                rx={shapeKind === 'ellipse' ? Math.max(liveShapeDraft.w, liveShapeDraft.h) / 2 : 8}
                fill="rgba(37, 99, 235, 0.08)"
                stroke="#2563EB"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            )}

            {/* 6. Box Selection Preview */}
            {selectionBox && (
              <rect
                x={selectionBox.x}
                y={selectionBox.y}
                width={selectionBox.w}
                height={selectionBox.h}
                fill="rgba(37, 99, 235, 0.1)"
                stroke="#2563EB"
                strokeWidth={1.5}
                strokeDasharray="5 3"
              />
            )}

            {/* 7. Lasso Selection Polygon Preview */}
            {lassoPoints && lassoPoints.length > 1 && (
              <polygon
                points={lassoPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                fill="rgba(37, 99, 235, 0.12)"
                stroke="#2563EB"
                strokeWidth={1.8}
                strokeDasharray="6 4"
              />
            )}
          </g>
        </svg>

        {/* Bottom-Center Control Bar for Selected Curve-Bound Text */}
        {singleSelectedCurveTextItem && singleSelectedCurveTextItem.pathBinding && (() => {
          const sel = singleSelectedCurveTextItem;
          const binding = sel.pathBinding!;
          const guide = resolveItemCurveGuide(binding, curveGuides);
          const isBelow = binding.dy > 0;
          const pct = Math.round(binding.offsetRatio * 100);

          return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-white/95 dark:bg-slate-900/95 shadow-md backdrop-blur-xs"
            >
              <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                <CurvedTextIcon className="w-4 h-4 shrink-0" />
                <span className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap">
                  Testo su curva
                </span>
              </div>

              <div className="w-px h-5 bg-slate-200 dark:bg-slate-700" />

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Posizione
                </span>
                <input
                  type="range"
                  min={6}
                  max={94}
                  step={1}
                  value={pct}
                  onChange={(e) => {
                    const nextRatio = Number(e.target.value) / 100;
                    onChangeWhiteboard(
                      (prev) => ({
                        ...prev,
                        items: prev.items.map((it) =>
                          it.id === sel.id && it.pathBinding
                            ? {
                                ...it,
                                pathBinding: { ...it.pathBinding, offsetRatio: nextRatio },
                              }
                            : it
                        ),
                      }),
                      false
                    );
                  }}
                  onPointerUp={() => onChangeWhiteboard((prev) => ({ ...prev }), true)}
                  className="w-24 accent-indigo-600"
                />
                <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 w-8">
                  {pct}%
                </span>
              </div>

              <div className="w-px h-5 bg-slate-200 dark:bg-slate-700" />

              <button
                type="button"
                onClick={() => {
                  if (!guide) return;
                  const nextDy = getDefaultCurveDy(
                    guide,
                    sel.fontSize ?? 16,
                    isBelow ? 'above' : 'below'
                  );
                  onChangeWhiteboard(
                    (prev) => ({
                      ...prev,
                      items: prev.items.map((it) =>
                        it.id === sel.id && it.pathBinding
                          ? { ...it, pathBinding: { ...it.pathBinding, dy: nextDy } }
                          : it
                      ),
                    }),
                    true
                  );
                }}
                className="px-2 py-1 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1 whitespace-nowrap"
                title="Sposta il testo sopra o sotto il ramo"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                {isBelow ? 'Porta sopra' : 'Porta sotto'}
              </button>

              <button
                type="button"
                onClick={() => bindTextItemToCurve(sel.id)}
                className="px-2 py-1 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors flex items-center gap-1 whitespace-nowrap"
                title="Scollega il testo dalla curva mantenendo l'inclinazione"
              >
                <Unlink className="w-3.5 h-3.5" />
                Scollega
              </button>
            </div>
          );
        })()}

        {/* Bottom-Center Interactive Rotation Dial ("Quadrante Rotazione") for Selected Item */}
        {singleSelectedRotatableItem && (() => {
          const sel = singleSelectedRotatableItem;
          const angle = normalizeAngleDeg(sel.rotation ?? 0);
          const dialRad = ((angle - 90) * Math.PI) / 180;
          const needleX = 22 + Math.cos(dialRad) * 14;
          const needleY = 22 + Math.sin(dialRad) * 14;
          const kindLabel =
            sel.kind === 'image'
              ? 'Immagine'
              : sel.kind === 'shape'
                ? 'Forma'
                : sel.kind === 'sticky'
                  ? 'Post-it'
                  : 'Testo';

          const applyDialPointer = (e: React.PointerEvent<SVGSVGElement>, commit: boolean) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const rawDeg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + 90;
            let next = normalizeAngleDeg(rawDeg);
            if (e.shiftKey) {
              next = normalizeAngleDeg(Math.round(next / 15) * 15);
            }
            updateSelectedItemRotation(sel.id, next, commit);
          };

          return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-md backdrop-blur-xs"
            >
              {/* Interactive Circular Rotation Dial (Quadrante) */}
              <div className="flex items-center gap-2">
                <svg
                  width={44}
                  height={44}
                  viewBox="0 0 44 44"
                  className="shrink-0 cursor-pointer select-none"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    applyDialPointer(e, false);
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    applyDialPointer(e, false);
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      applyDialPointer(e, true);
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                >
                  <title>Quadrante di rotazione: clicca o trascina per ruotare (Shift = scatti da 15°)</title>
                  <circle
                    cx={22}
                    cy={22}
                    r={19}
                    fill={isDark ? '#0F172A' : '#F8FAFC'}
                    stroke={isDark ? '#334155' : '#CBD5E1'}
                    strokeWidth={1.5}
                  />
                  {[0, 45, 90, 135, 180, 225, 270, 315].map((tick) => {
                    const tr = ((tick - 90) * Math.PI) / 180;
                    const inner = tick % 90 === 0 ? 14.5 : 16;
                    return (
                      <line
                        key={tick}
                        x1={22 + Math.cos(tr) * inner}
                        y1={22 + Math.sin(tr) * inner}
                        x2={22 + Math.cos(tr) * 18.5}
                        y2={22 + Math.sin(tr) * 18.5}
                        stroke={tick === 0 ? '#2563EB' : isDark ? '#475569' : '#94A3B8'}
                        strokeWidth={tick % 90 === 0 ? 1.5 : 1}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  <line
                    x1={22}
                    y1={22}
                    x2={needleX}
                    y2={needleY}
                    stroke="#2563EB"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                  <circle cx={needleX} cy={needleY} r={3.2} fill="#2563EB" />
                  <circle cx={22} cy={22} r={2.2} fill={isDark ? '#E2E8F0' : '#0F172A'} />
                </svg>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 leading-none">
                    {kindLabel} · {Math.round(sel.width)}×{Math.round(sel.height)}
                  </span>
                  <div className="flex items-center gap-1 mt-1">
                    <button
                      type="button"
                      onClick={() => updateSelectedItemRotation(sel.id, angle - 15, true)}
                      className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      title="Ruota -15°"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>

                    <div className="relative flex items-center">
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        value={angle}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isNaN(val)) {
                            updateSelectedItemRotation(sel.id, val, true);
                          }
                        }}
                        aria-label="Angolo di rotazione in gradi"
                        className="w-14 pl-1.5 pr-4 py-0.5 text-xs font-mono tabular-nums text-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                      />
                      <span className="absolute right-1.5 text-[11px] font-mono text-slate-400 pointer-events-none">
                        °
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => updateSelectedItemRotation(sel.id, angle + 15, true)}
                      className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      title="Ruota +15°"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>

                    {angle !== 0 && (
                      <button
                        type="button"
                        onClick={() => updateSelectedItemRotation(sel.id, 0, true)}
                        className="ml-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors"
                        title="Riporta a 0°"
                      >
                        0°
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Post-Creation Color Controls for Selected Shape */}
              {sel.kind === 'shape' && (
                <>
                  <div className="w-px h-9 bg-slate-200 dark:bg-slate-700 shrink-0" />
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 w-12">
                        Bordo
                      </span>
                      <div className="flex items-center gap-1">
                        {SHAPE_STROKE_SWATCHES.map((sw) => {
                          const currentStroke =
                            sel.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
                          const active =
                            currentStroke.toLowerCase() === sw.color.toLowerCase();
                          return (
                            <button
                              key={sw.color}
                              type="button"
                              onClick={() =>
                                updateSelectedItemStyle(sel.id, { strokeColor: sw.color })
                              }
                              title={`Bordo ${sw.label}`}
                              aria-label={`Bordo ${sw.label}`}
                              className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110 ${
                                active ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                              }`}
                              style={{ backgroundColor: sw.color }}
                            />
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 w-12">
                        Sfondo
                      </span>
                      <div className="flex items-center gap-1">
                        {SHAPE_FILL_SWATCHES.map((sw) => {
                          const currentFill =
                            sel.fillColor || (isDark ? '#1E293B' : '#FFFFFF');
                          const active =
                            currentFill.toLowerCase() === sw.color.toLowerCase();
                          return (
                            <button
                              key={sw.color}
                              type="button"
                              onClick={() =>
                                updateSelectedItemStyle(sel.id, { fillColor: sw.color })
                              }
                              title={`Sfondo ${sw.label}`}
                              aria-label={`Sfondo ${sw.label}`}
                              className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110 relative overflow-hidden ${
                                active ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                              }`}
                              style={{
                                backgroundColor:
                                  sw.color === 'transparent' ? '#FFFFFF' : sw.color,
                              }}
                            >
                              {sw.color === 'transparent' && (
                                <span className="absolute inset-0 block bg-gradient-to-tr from-transparent via-rose-500 to-transparent h-[1.5px] top-1/2 -rotate-45" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* Post-Creation Color Controls for Selected Sticky Note */}
              {sel.kind === 'sticky' && (
                <>
                  <div className="w-px h-8 bg-slate-200 dark:bg-slate-700 shrink-0" />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Colore
                    </span>
                    <div className="flex items-center gap-1">
                      {STICKY_COLORS.map((s) => {
                        const active =
                          (sel.fillColor || '#FEF08A').toLowerCase() === s.fill.toLowerCase();
                        return (
                          <button
                            key={s.name}
                            type="button"
                            onClick={() =>
                              updateSelectedItemStyle(sel.id, {
                                fillColor: s.fill,
                                strokeColor: s.border,
                              })
                            }
                            title={`Post-it ${s.name}`}
                            className={`w-4.5 h-4.5 rounded-full border transition-transform hover:scale-110 ${
                              active ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                            }`}
                            style={{ backgroundColor: s.fill, borderColor: s.border }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* Post-Creation Color Controls for Selected Free Text */}
              {sel.kind === 'text' && (
                <>
                  <div className="w-px h-8 bg-slate-200 dark:bg-slate-700 shrink-0" />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Testo
                    </span>
                    <div className="flex items-center gap-1">
                      {SHAPE_STROKE_SWATCHES.map((sw) => {
                        const currentColor =
                          sel.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
                        const active =
                          currentColor.toLowerCase() === sw.color.toLowerCase();
                        return (
                          <button
                            key={sw.color}
                            type="button"
                            onClick={() =>
                              updateSelectedItemStyle(sel.id, { strokeColor: sw.color })
                            }
                            title={`Testo ${sw.label}`}
                            className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110 ${
                              active ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                            }`}
                            style={{ backgroundColor: sw.color }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* Bottom-Center Quadrante & Style Bar for Selected Straight Line / Arrow */}
        {singleSelectedLineItem &&
          singleSelectedLineItem.lineStart &&
          singleSelectedLineItem.lineEnd &&
          (() => {
            const sel = singleSelectedLineItem;
            const angle = getLineAngleDeg(sel.lineStart!, sel.lineEnd!);
            const dialRad = ((angle - 90) * Math.PI) / 180;
            const needleX = 22 + Math.cos(dialRad) * 14;
            const needleY = 22 + Math.sin(dialRad) * 14;

            const applyLineDialPointer = (
              e: React.PointerEvent<SVGSVGElement>,
              commit: boolean
            ) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const cx = rect.left + rect.width / 2;
              const cy = rect.top + rect.height / 2;
              const rawDeg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + 90;
              let next = normalizeAngleDeg(rawDeg);
              if (e.shiftKey) {
                next = normalizeAngleDeg(Math.round(next / 15) * 15);
              }
              const snap =
                dialRotateRef.current?.kind === 'line' &&
                dialRotateRef.current.itemId === sel.id
                  ? dialRotateRef.current
                  : undefined;
              applyLineRotation(sel.id, next, commit, snap);
            };

            return (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-md backdrop-blur-xs"
              >
                {/* Interactive Circular Rotation Dial (Quadrante) */}
                <div className="flex items-center gap-2">
                  <svg
                    width={44}
                    height={44}
                    viewBox="0 0 44 44"
                    className="shrink-0 cursor-pointer select-none"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const origBoundOffsets: Record<string, number> = {};
                      for (const it of data.items) {
                        if (
                          it.pathBinding?.targetType === 'line' &&
                          it.pathBinding.targetId === sel.id
                        ) {
                          origBoundOffsets[it.id] = it.pathBinding.offsetRatio;
                        }
                      }
                      dialRotateRef.current = {
                        kind: 'line',
                        itemId: sel.id,
                        center: {
                          x: (sel.lineStart!.x + sel.lineEnd!.x) / 2,
                          y: (sel.lineStart!.y + sel.lineEnd!.y) / 2,
                        },
                        origStart: { ...sel.lineStart! },
                        origEnd: { ...sel.lineEnd! },
                        origAngle: angle,
                        origBoundOffsets,
                        origFlipped: isEndpointsFlipped(sel.lineStart!, sel.lineEnd!),
                      };
                      applyLineDialPointer(e, false);
                    }}
                    onPointerMove={(e) => {
                      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                      applyLineDialPointer(e, false);
                    }}
                    onPointerUp={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        applyLineDialPointer(e, true);
                        dialRotateRef.current = null;
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                    }}
                  >
                    <title>
                      Quadrante di rotazione: ruota la linea e i testi collegati (Shift = scatti da 15°)
                    </title>
                    <circle
                      cx={22}
                      cy={22}
                      r={19}
                      fill={isDark ? '#0F172A' : '#F8FAFC'}
                      stroke={isDark ? '#334155' : '#CBD5E1'}
                      strokeWidth={1.5}
                    />
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((tick) => {
                      const tr = ((tick - 90) * Math.PI) / 180;
                      const inner = tick % 90 === 0 ? 14.5 : 16;
                      return (
                        <line
                          key={tick}
                          x1={22 + Math.cos(tr) * inner}
                          y1={22 + Math.sin(tr) * inner}
                          x2={22 + Math.cos(tr) * 18.5}
                          y2={22 + Math.sin(tr) * 18.5}
                          stroke={tick === 0 ? '#2563EB' : isDark ? '#475569' : '#94A3B8'}
                          strokeWidth={tick % 90 === 0 ? 1.5 : 1}
                          strokeLinecap="round"
                        />
                      );
                    })}
                    <line
                      x1={22}
                      y1={22}
                      x2={needleX}
                      y2={needleY}
                      stroke="#2563EB"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                    />
                    <circle cx={needleX} cy={needleY} r={3.2} fill="#2563EB" />
                    <circle cx={22} cy={22} r={2.2} fill={isDark ? '#E2E8F0' : '#0F172A'} />
                  </svg>

                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 leading-none">
                      Linea
                      {singleSelectedLineBoundCount > 0 && (
                        <span className="text-indigo-600 dark:text-indigo-400">
                          {' '}
                          · {singleSelectedLineBoundCount}{' '}
                          {singleSelectedLineBoundCount === 1 ? 'testo' : 'testi'}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1 mt-1">
                      <button
                        type="button"
                        onClick={() => applyLineRotation(sel.id, angle - 15, true)}
                        className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title="Ruota -15°"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>

                      <div className="relative flex items-center">
                        <input
                          type="number"
                          min={-180}
                          max={180}
                          value={angle}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isNaN(val)) {
                              applyLineRotation(sel.id, val, true);
                            }
                          }}
                          aria-label="Angolo di rotazione linea in gradi"
                          className="w-14 pl-1.5 pr-4 py-0.5 text-xs font-mono tabular-nums text-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                        />
                        <span className="absolute right-1.5 text-[11px] font-mono text-slate-400 pointer-events-none">
                          °
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => applyLineRotation(sel.id, angle + 15, true)}
                        className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title="Ruota +15°"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>

                      {angle !== 0 && (
                        <button
                          type="button"
                          onClick={() => applyLineRotation(sel.id, 0, true)}
                          className="ml-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors"
                          title="Riporta orizzontale (0°)"
                        >
                          0°
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="w-px h-8 bg-slate-200 dark:bg-slate-700 shrink-0" />

                <div className="flex items-center gap-1">
                  {SHAPE_STROKE_SWATCHES.map((sw) => {
                    const currentColor = sel.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
                    const active = currentColor.toLowerCase() === sw.color.toLowerCase();
                    return (
                      <button
                        key={sw.color}
                        type="button"
                        onClick={() =>
                          updateSelectedItemStyle(sel.id, {
                            strokeColor: sw.color,
                          })
                        }
                        title={`Linea ${sw.label}`}
                        className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110 ${
                          active ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                        }`}
                        style={{ backgroundColor: sw.color }}
                      />
                    );
                  })}
                </div>
                <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 shrink-0" />
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedItemStyle(sel.id, {
                      hasArrowEnd: !sel.hasArrowEnd,
                    })
                  }
                  className={`px-2 py-1 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 whitespace-nowrap ${
                    sel.hasArrowEnd
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Freccia {sel.hasArrowEnd ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })()}

        {/* Bottom-Center Quadrante & Color Bar for Selected Freehand Stroke / Curve */}
        {singleSelectedStroke && (() => {
          const sel = singleSelectedStroke;
          const angle = normalizeAngleDeg(sel.rotation ?? 0);
          const dialRad = ((angle - 90) * Math.PI) / 180;
          const needleX = 22 + Math.cos(dialRad) * 14;
          const needleY = 22 + Math.sin(dialRad) * 14;

          const applyStrokeDialPointer = (
            e: React.PointerEvent<SVGSVGElement>,
            commit: boolean
          ) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const rawDeg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + 90;
            let next = normalizeAngleDeg(rawDeg);
            if (e.shiftKey) {
              next = normalizeAngleDeg(Math.round(next / 15) * 15);
            }
            const snap =
              dialRotateRef.current?.kind === 'stroke' &&
              dialRotateRef.current.strokeId === sel.id
                ? dialRotateRef.current
                : undefined;
            applyStrokeRotation(sel.id, next, commit, snap);
          };

          return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-md backdrop-blur-xs"
            >
              {/* Interactive Circular Rotation Dial (Quadrante) */}
              <div className="flex items-center gap-2">
                <svg
                  width={44}
                  height={44}
                  viewBox="0 0 44 44"
                  className="shrink-0 cursor-pointer select-none"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const bounds = getStrokeBounds(sel.points);
                    const origBoundOffsets: Record<string, number> = {};
                    for (const it of data.items) {
                      if (
                        it.pathBinding?.targetType === 'stroke' &&
                        it.pathBinding.targetId === sel.id
                      ) {
                        origBoundOffsets[it.id] = it.pathBinding.offsetRatio;
                      }
                    }
                    dialRotateRef.current = {
                      kind: 'stroke',
                      strokeId: sel.id,
                      center: { x: bounds.cx, y: bounds.cy },
                      origPoints: sel.points.map((p) => ({ ...p })),
                      origRotation: angle,
                      origBoundOffsets,
                      origFlipped: isEndpointsFlipped(
                        sel.points[0],
                        sel.points[sel.points.length - 1]
                      ),
                    };
                    applyStrokeDialPointer(e, false);
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    applyStrokeDialPointer(e, false);
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      applyStrokeDialPointer(e, true);
                      dialRotateRef.current = null;
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                >
                  <title>
                    Quadrante di rotazione: ruota il tratto e i testi collegati (Shift = scatti da 15°)
                  </title>
                  <circle
                    cx={22}
                    cy={22}
                    r={19}
                    fill={isDark ? '#0F172A' : '#F8FAFC'}
                    stroke={isDark ? '#334155' : '#CBD5E1'}
                    strokeWidth={1.5}
                  />
                  {[0, 45, 90, 135, 180, 225, 270, 315].map((tick) => {
                    const tr = ((tick - 90) * Math.PI) / 180;
                    const inner = tick % 90 === 0 ? 14.5 : 16;
                    return (
                      <line
                        key={tick}
                        x1={22 + Math.cos(tr) * inner}
                        y1={22 + Math.sin(tr) * inner}
                        x2={22 + Math.cos(tr) * 18.5}
                        y2={22 + Math.sin(tr) * 18.5}
                        stroke={tick === 0 ? '#2563EB' : isDark ? '#475569' : '#94A3B8'}
                        strokeWidth={tick % 90 === 0 ? 1.5 : 1}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  <line
                    x1={22}
                    y1={22}
                    x2={needleX}
                    y2={needleY}
                    stroke="#2563EB"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                  <circle cx={needleX} cy={needleY} r={3.2} fill="#2563EB" />
                  <circle cx={22} cy={22} r={2.2} fill={isDark ? '#E2E8F0' : '#0F172A'} />
                </svg>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 leading-none">
                    {sel.tool === 'highlighter' ? 'Evidenziatore' : 'Tratto'}
                    {singleSelectedStrokeBoundCount > 0 && (
                      <span className="text-indigo-600 dark:text-indigo-400">
                        {' '}
                        · {singleSelectedStrokeBoundCount}{' '}
                        {singleSelectedStrokeBoundCount === 1 ? 'testo' : 'testi'}
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-1 mt-1">
                    <button
                      type="button"
                      onClick={() => applyStrokeRotation(sel.id, angle - 15, true)}
                      className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      title="Ruota -15°"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>

                    <div className="relative flex items-center">
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        value={angle}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isNaN(val)) {
                            applyStrokeRotation(sel.id, val, true);
                          }
                        }}
                        aria-label="Angolo di rotazione tratto in gradi"
                        className="w-14 pl-1.5 pr-4 py-0.5 text-xs font-mono tabular-nums text-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                      />
                      <span className="absolute right-1.5 text-[11px] font-mono text-slate-400 pointer-events-none">
                        °
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => applyStrokeRotation(sel.id, angle + 15, true)}
                      className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      title="Ruota +15°"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>

                    {angle !== 0 && (
                      <button
                        type="button"
                        onClick={() => applyStrokeRotation(sel.id, 0, true)}
                        className="ml-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors"
                        title="Riporta all'angolo originale (0°)"
                      >
                        0°
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="w-px h-8 bg-slate-200 dark:bg-slate-700 shrink-0" />

              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Colore
                </span>
                <div className="flex items-center gap-1">
                  {(sel.tool === 'highlighter'
                    ? HIGHLIGHTER_SWATCHES.map((c) => ({ color: c, label: c }))
                    : SHAPE_STROKE_SWATCHES
                  ).map((sw) => {
                    const active = sel.color.toLowerCase() === sw.color.toLowerCase();
                    return (
                      <button
                        key={sw.color}
                        type="button"
                        onClick={() => updateSelectedStrokeColor(sel.id, sw.color)}
                        title={`Colore ${sw.label}`}
                        className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110 ${
                          active ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                        }`}
                        style={{ backgroundColor: sw.color }}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="w-px h-8 bg-slate-200 dark:bg-slate-700 shrink-0" />

              <button
                type="button"
                onClick={() => handleSmoothStroke(sel.id)}
                className="px-2 py-1 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors flex items-center gap-1 whitespace-nowrap"
                title="Smussa e armonizza la curva mantenendo fisse le estremità"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Smussa
              </button>
            </div>
          );
        })()}

        {/* Bottom-Left Toast Feedback / Quick Tips */}
        {toast ? (
          <div
            className={`absolute bottom-4 left-4 z-20 px-3.5 py-2 rounded-xl border shadow-sm text-xs font-medium max-w-md ${
              toast.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {toast.text}
          </div>
        ) : (
          <div className="absolute bottom-4 left-4 z-10 px-3 py-1.5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 text-[11px] text-slate-500 dark:text-slate-400">
            Lavagna Infinita · Rotella = Zoom · Spazio+Trascina = Pan · Doppio clic su forme =
            Testo centrato
          </div>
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
              setCamera((c) => ({ ...c, scale: Math.min(3.0, Number((c.scale * 1.18).toFixed(3))) }))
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
            title="Centra vista"
          >
            <Focus className="w-3.5 h-3.5" />
            Centra vista
          </button>
        </div>
      </div>
    );
  }
);

WhiteboardCanvas.displayName = 'WhiteboardCanvas';
