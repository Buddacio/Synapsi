import {
  Point2D,
  WhiteboardData,
  WhiteboardItem,
  WhiteboardPathBinding,
} from '../types/mindmap';

export interface CurveGuide {
  key: string;
  targetType: 'stroke' | 'line' | 'connector';
  targetId: string;
  /** Left-to-right reading-oriented polyline representing the real visible branch */
  points: Point2D[];
  /** Cumulative arc lengths parallel to points[] */
  cumLengths: number[];
  /** Total arc length of the real visible branch */
  length: number;
  /** Smooth SVG path d with tangential extensions on both ends so <textPath> never clips */
  svgPathD: string;
  /** Extension length added before start and after end (in SVG world px) */
  extensionPx: number;
  /** Stroke thickness of the branch (for crisp default vertical offset) */
  strokeWidth: number;
}

export interface CurveProjection {
  distance: number;
  offsetRatio: number;
  point: Point2D;
  /** Signed perpendicular distance along downward-pointing normal (negative = above curve) */
  signedNormalDist: number;
  angleDeg: number;
}

export interface CurveSample {
  x: number;
  y: number;
  angleDeg: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

const GUIDE_EXTENSION_PX = 240;

export function getCurveGuideKey(
  targetType: 'stroke' | 'line' | 'connector',
  targetId: string
): string {
  return `${targetType}:${targetId}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

function computeConnectorCubic(src: WhiteboardItem, tgt: WhiteboardItem): {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  p3: Point2D;
} {
  const sCenter = { x: src.x + src.width / 2, y: src.y + src.height / 2 };
  const tCenter = { x: tgt.x + tgt.width / 2, y: tgt.y + tgt.height / 2 };
  const sRot = src.rotation ?? 0;
  const tRot = tgt.rotation ?? 0;

  const sa = {
    top: rotatePointAround({ x: sCenter.x, y: src.y }, sCenter, sRot),
    right: rotatePointAround({ x: src.x + src.width, y: sCenter.y }, sCenter, sRot),
    bottom: rotatePointAround({ x: sCenter.x, y: src.y + src.height }, sCenter, sRot),
    left: rotatePointAround({ x: src.x, y: sCenter.y }, sCenter, sRot),
  };
  const ta = {
    top: rotatePointAround({ x: tCenter.x, y: tgt.y }, tCenter, tRot),
    right: rotatePointAround({ x: tgt.x + tgt.width, y: tCenter.y }, tCenter, tRot),
    bottom: rotatePointAround({ x: tCenter.x, y: tgt.y + tgt.height }, tCenter, tRot),
    left: rotatePointAround({ x: tgt.x, y: tCenter.y }, tCenter, tRot),
  };

  const dx = tCenter.x - sCenter.x;
  const dy = tCenter.y - sCenter.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const p0 = dx >= 0 ? sa.right : sa.left;
    const p3 = dx >= 0 ? ta.left : ta.right;
    const pull = Math.max(40, Math.abs(p3.x - p0.x) * 0.45);
    return {
      p0,
      p1: { x: p0.x + (dx >= 0 ? pull : -pull), y: p0.y },
      p2: { x: p3.x - (dx >= 0 ? pull : -pull), y: p3.y },
      p3,
    };
  }

  const p0 = dy >= 0 ? sa.bottom : sa.top;
  const p3 = dy >= 0 ? ta.top : ta.bottom;
  const pull = Math.max(40, Math.abs(p3.y - p0.y) * 0.45);
  return {
    p0,
    p1: { x: p0.x, y: p0.y + (dy >= 0 ? pull : -pull) },
    p2: { x: p3.x, y: p3.y - (dy >= 0 ? pull : -pull) },
    p3,
  };
}

function sampleCubicBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  steps = 28
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    pts.push({
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    });
  }
  return pts;
}

function computeCumLengths(points: Point2D[]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cum.push(cum[i - 1] + d);
  }
  return cum;
}

/**
 * Resamples a raw polyline at uniform arc-length steps so hand-drawn jitter is evened out.
 */
function resamplePolyline(raw: Point2D[], stepPx: number): Point2D[] {
  if (raw.length < 2) return raw;
  const cum = computeCumLengths(raw);
  const totalLen = cum[cum.length - 1];
  if (totalLen < 2) return [raw[0], raw[raw.length - 1]];

  const numSegs = Math.max(2, Math.min(80, Math.round(totalLen / stepPx)));
  const resampled: Point2D[] = [raw[0]];

  let segIdx = 0;
  for (let k = 1; k < numSegs; k++) {
    const target = (k / numSegs) * totalLen;
    while (segIdx < cum.length - 2 && cum[segIdx + 1] < target) {
      segIdx++;
    }
    const segLen = cum[segIdx + 1] - cum[segIdx];
    const t = segLen > 1e-5 ? (target - cum[segIdx]) / segLen : 0;
    const a = raw[segIdx];
    const b = raw[segIdx + 1];
    resampled.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  resampled.push(raw[raw.length - 1]);
  return resampled;
}

/**
 * Light Laplacian smoothing keeping endpoints fixed so <textPath> letters flow smoothly
 * without erratic tilting on hand-drawn pen strokes or sharp kinks.
 */
function smoothPolyline(pts: Point2D[], passes = 2): Point2D[] {
  if (pts.length <= 2) return pts;
  let curr = pts;
  for (let p = 0; p < passes; p++) {
    const next: Point2D[] = [curr[0]];
    for (let i = 1; i < curr.length - 1; i++) {
      next.push({
        x: curr[i - 1].x * 0.25 + curr[i].x * 0.5 + curr[i + 1].x * 0.25,
        y: curr[i - 1].y * 0.25 + curr[i].y * 0.5 + curr[i + 1].y * 0.25,
      });
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

/**
 * Ensures the curve flows in natural left-to-right reading order so <textPath> is never upside down.
 */
function orientReadable(pts: Point2D[]): Point2D[] {
  if (pts.length < 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  if (dx < -6 || (Math.abs(dx) <= 6 && dy < 0)) {
    return [...pts].reverse();
  }
  return pts;
}

function unitTangent(from: Point2D, to: Point2D): Point2D {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) return { x: 1, y: 0 };
  return { x: dx / len, y: dy / len };
}

/**
 * Builds a C1-smooth SVG path string with tangential extensions on both ends
 * so long words never get clipped by SVG <textPath>.
 */
function buildExtendedSmoothPath(pts: Point2D[], extensionPx: number): string {
  const n = pts.length;
  const first = pts[0];
  const last = pts[n - 1];

  const startRef = pts[Math.min(2, n - 1)];
  const endRef = pts[Math.max(0, n - 3)];
  const tStart = unitTangent(first, startRef);
  const tEnd = unitTangent(endRef, last);

  const extStart: Point2D = {
    x: first.x - tStart.x * extensionPx,
    y: first.y - tStart.y * extensionPx,
  };
  const extEnd: Point2D = {
    x: last.x + tEnd.x * extensionPx,
    y: last.y + tEnd.y * extensionPx,
  };

  if (n <= 2) {
    return `M ${extStart.x.toFixed(1)} ${extStart.y.toFixed(1)} L ${first.x.toFixed(1)} ${first.y.toFixed(1)} L ${last.x.toFixed(1)} ${last.y.toFixed(1)} L ${extEnd.x.toFixed(1)} ${extEnd.y.toFixed(1)}`;
  }

  let d = `M ${extStart.x.toFixed(1)} ${extStart.y.toFixed(1)} L ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
  const firstMid = {
    x: (pts[0].x + pts[1].x) / 2,
    y: (pts[0].y + pts[1].y) / 2,
  };
  d += ` L ${firstMid.x.toFixed(1)} ${firstMid.y.toFixed(1)}`;

  for (let i = 1; i < n - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }

  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)} L ${extEnd.x.toFixed(1)} ${extEnd.y.toFixed(1)}`;
  return d;
}

function createGuideFromPoints(
  targetType: 'stroke' | 'line' | 'connector',
  targetId: string,
  rawPoints: Point2D[],
  strokeWidth: number,
  smooth: boolean
): CurveGuide | null {
  if (rawPoints.length < 2) return null;
  const rawCum = computeCumLengths(rawPoints);
  const rawLen = rawCum[rawCum.length - 1];
  // Ignore tiny pen dots / micro-ticks
  if (rawLen < 32) return null;

  let processed = rawPoints;
  if (smooth) {
    processed = smoothPolyline(resamplePolyline(rawPoints, 14), 3);
  }
  const oriented = orientReadable(processed);
  const cumLengths = computeCumLengths(oriented);
  const length = cumLengths[cumLengths.length - 1];
  if (length < 24) return null;

  return {
    key: getCurveGuideKey(targetType, targetId),
    targetType,
    targetId,
    points: oriented,
    cumLengths,
    length,
    svgPathD: buildExtendedSmoothPath(oriented, GUIDE_EXTENSION_PX),
    extensionPx: GUIDE_EXTENSION_PX,
    strokeWidth,
  };
}

/**
 * Builds CurveGuides for all eligible branches on the whiteboard:
 * - Freehand pen strokes (curved or angular branches)
 * - Straight lines / arrows
 * - Dynamic Bezier connectors between shapes
 */
export function buildCurveGuidesForWhiteboard(data: WhiteboardData): Map<string, CurveGuide> {
  const map = new Map<string, CurveGuide>();
  const itemById = new Map<string, WhiteboardItem>();
  for (const it of data.items) {
    itemById.set(it.id, it);
  }

  // 1. Freehand pen strokes
  for (const st of data.strokes) {
    if (st.tool !== 'pen' || st.points.length < 2) continue;
    const guide = createGuideFromPoints('stroke', st.id, st.points, st.width || 3, true);
    if (guide) map.set(guide.key, guide);
  }

  // 2. Straight lines / arrows
  for (const it of data.items) {
    if (it.kind !== 'line' || !it.lineStart || !it.lineEnd) continue;
    const mid: Point2D = {
      x: (it.lineStart.x + it.lineEnd.x) / 2,
      y: (it.lineStart.y + it.lineEnd.y) / 2,
    };
    const guide = createGuideFromPoints(
      'line',
      it.id,
      [it.lineStart, mid, it.lineEnd],
      it.strokeWidth || 2.5,
      false
    );
    if (guide) map.set(guide.key, guide);
  }

  // 3. Curved connectors between items
  for (const c of data.connectors) {
    const src = itemById.get(c.sourceId);
    const tgt = itemById.get(c.targetId);
    if (!src || !tgt) continue;
    const bez = computeConnectorCubic(src, tgt);
    const sampled = sampleCubicBezier(bez.p0, bez.p1, bez.p2, bez.p3, 28);
    const guide = createGuideFromPoints('connector', c.id, sampled, 2.5, false);
    if (guide) map.set(guide.key, guide);
  }

  return map;
}

export function resolveItemCurveGuide(
  binding: WhiteboardPathBinding | undefined,
  guides: Map<string, CurveGuide>
): CurveGuide | null {
  if (!binding) return null;
  return guides.get(getCurveGuideKey(binding.targetType, binding.targetId)) ?? null;
}

export function computeTextPathStartOffsetPct(guide: CurveGuide, offsetRatio: number): number {
  const clamped = clamp(offsetRatio, 0.04, 0.96);
  const totalWithExt = guide.length + guide.extensionPx * 2;
  if (totalWithExt <= 1e-5) return 50;
  return ((guide.extensionPx + clamped * guide.length) / totalWithExt) * 100;
}

export function getDefaultCurveDy(
  guide: CurveGuide,
  fontSize = 16,
  side: 'above' | 'below' = 'above'
): number {
  const halfStroke = (guide.strokeWidth || 3) / 2;
  if (side === 'below') {
    return Math.round(halfStroke + fontSize * 0.92 + 4);
  }
  return -Math.round(halfStroke + 7);
}

/**
 * Evaluates exact world point, tangent angle, and downward normal at offsetRatio (0..1).
 */
export function sampleGuideAtRatio(guide: CurveGuide, offsetRatio: number): CurveSample {
  const pts = guide.points;
  const cum = guide.cumLengths;
  const target = clamp(offsetRatio, 0, 1) * guide.length;

  let idx = 0;
  while (idx < cum.length - 2 && cum[idx + 1] < target) {
    idx++;
  }

  const a = pts[idx];
  const b = pts[idx + 1] ?? a;
  const segLen = cum[idx + 1] - cum[idx];
  const t = segLen > 1e-5 ? clamp((target - cum[idx]) / segLen, 0, 1) : 0;

  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;

  // Smooth tangent across a tiny neighborhood so angle is stable near vertices
  const prev = pts[Math.max(0, idx - 1)];
  const next = pts[Math.min(pts.length - 1, idx + 2)];
  const tan = unitTangent(prev, next);
  const angleDeg = (Math.atan2(tan.y, tan.x) * 180) / Math.PI;

  return {
    x,
    y,
    angleDeg,
    tx: tan.x,
    ty: tan.y,
    // Downward-pointing normal in SVG coordinates (y increases downward)
    nx: -tan.y,
    ny: tan.x,
  };
}

/**
 * Projects a world point onto a CurveGuide, returning distance, arc-length ratio,
 * closest point, signed normal distance, and local tangent angle.
 */
export function projectPointOntoGuide(pt: Point2D, guide: CurveGuide): CurveProjection {
  const pts = guide.points;
  const cum = guide.cumLengths;

  let bestDistSq = Infinity;
  let bestArcLen = guide.length * 0.5;
  let bestPoint: Point2D = pts[0];
  let bestSegIdx = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-6 ? clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq, 0, 1) : 0;
    const projX = a.x + dx * t;
    const projY = a.y + dy * t;
    const distSq = (pt.x - projX) * (pt.x - projX) + (pt.y - projY) * (pt.y - projY);

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestPoint = { x: projX, y: projY };
      bestArcLen = cum[i] + Math.sqrt(lenSq) * t;
      bestSegIdx = i;
    }
  }

  const offsetRatio = guide.length > 1e-5 ? clamp(bestArcLen / guide.length, 0.06, 0.94) : 0.5;
  const prev = pts[Math.max(0, bestSegIdx - 1)];
  const next = pts[Math.min(pts.length - 1, bestSegIdx + 2)];
  const tan = unitTangent(prev, next);
  const nx = -tan.y;
  const ny = tan.x;
  const signedNormalDist = (pt.x - bestPoint.x) * nx + (pt.y - bestPoint.y) * ny;
  const angleDeg = (Math.atan2(tan.y, tan.x) * 180) / Math.PI;

  return {
    distance: Math.sqrt(bestDistSq),
    offsetRatio,
    point: bestPoint,
    signedNormalDist,
    angleDeg,
  };
}

/**
 * Finds the nearest eligible branch/curve to a world point within maxDistance.
 */
export function findNearestCurveGuide(
  pt: Point2D,
  guides: Iterable<CurveGuide>,
  maxDistance = Infinity
): { guide: CurveGuide; projection: CurveProjection } | null {
  let best: { guide: CurveGuide; projection: CurveProjection } | null = null;
  for (const guide of guides) {
    const projection = projectPointOntoGuide(pt, guide);
    if (projection.distance <= maxDistance && (!best || projection.distance < best.projection.distance)) {
      best = { guide, projection };
    }
  }
  return best;
}
