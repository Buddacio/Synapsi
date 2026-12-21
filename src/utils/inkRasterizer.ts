import { Point2D, WhiteboardItem, WhiteboardStroke } from '../types/mindmap';
import { simplifyDouglasPeucker } from './shapeRecognizer';

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface OrientedBBox {
  cx: number;
  cy: number;
  width: number;
  height: number;
  angleDeg: number;
}

export function getStrokesBBox(strokes: WhiteboardStroke[]): BBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const st of strokes) {
    for (const p of st.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      count++;
    }
  }

  if (count === 0) return null;
  const width = Math.max(12, maxX - minX);
  const height = Math.max(12, maxY - minY);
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

/**
 * Estimates the writing baseline angle (in degrees, clamped to [-80, 80]) and
 * computes the tight oriented bounding box of handwritten strokes.
 * Uses segment-length-weighted 2D PCA with chronological writing-flow verification
 * so diagonal words (e.g. "salve" at 45 deg along a branch) keep their exact angle.
 */
export function estimateStrokesOrientation(strokes: WhiteboardStroke[]): OrientedBBox | null {
  const rawBbox = getStrokesBBox(strokes);
  if (!rawBbox) return null;

  // Collect segment-weighted samples for PCA and ordered samples for flow direction
  let sumW = 0;
  let meanX = 0;
  let meanY = 0;
  const samples: Array<{ x: number; y: number; w: number }> = [];

  for (const st of strokes) {
    const pts = st.points;
    if (pts.length === 0) continue;
    if (pts.length === 1) {
      samples.push({ x: pts[0].x, y: pts[0].y, w: 1 });
      sumW += 1;
      meanX += pts[0].x;
      meanY += pts[0].y;
      continue;
    }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const len = Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y));
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      samples.push({ x: mx, y: my, w: len });
      sumW += len;
      meanX += mx * len;
      meanY += my * len;
    }
  }

  if (sumW <= 0) return null;
  meanX /= sumW;
  meanY /= sumW;

  let cxx = 0;
  let cyy = 0;
  let cxy = 0;
  for (const s of samples) {
    const dx = s.x - meanX;
    const dy = s.y - meanY;
    cxx += s.w * dx * dx;
    cyy += s.w * dy * dy;
    cxy += s.w * dx * dy;
  }
  cxx /= sumW;
  cyy /= sumW;
  cxy /= sumW;

  // Principal eigenvector angle in [-90, 90] degrees
  const pcaRad = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const pcaDeg = (pcaRad * 180) / Math.PI;

  const trace = cxx + cyy;
  const disc = Math.hypot(cxx - cyy, 2 * cxy);
  const lambda1 = Math.max(1e-6, (trace + disc) / 2);
  const lambda2 = Math.max(1e-6, (trace - disc) / 2);
  const elongation = Math.sqrt(lambda1 / lambda2);

  // Also inspect chronological stroke progression (first 25% vs last 25% of stroke centroids)
  const strokeCentroids: Point2D[] = [];
  for (const st of strokes) {
    if (st.points.length === 0) continue;
    let sx = 0;
    let sy = 0;
    for (const p of st.points) {
      sx += p.x;
      sy += p.y;
    }
    strokeCentroids.push({ x: sx / st.points.length, y: sy / st.points.length });
  }

  let flowDeg: number | null = null;
  let flowDist = 0;
  if (strokeCentroids.length >= 2) {
    const first = strokeCentroids[0];
    const last = strokeCentroids[strokeCentroids.length - 1];
    const fx = last.x - first.x;
    const fy = last.y - first.y;
    flowDist = Math.hypot(fx, fy);
    if (flowDist > 16) {
      let deg = (Math.atan2(fy, fx) * 180) / Math.PI;
      // Keep text upright (never upside-down)
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      flowDeg = deg;
    }
  } else if (samples.length >= 4) {
    const k = Math.max(1, Math.floor(samples.length * 0.2));
    let sx = 0;
    let sy = 0;
    let ex = 0;
    let ey = 0;
    for (let i = 0; i < k; i++) {
      sx += samples[i].x;
      sy += samples[i].y;
      ex += samples[samples.length - 1 - i].x;
      ey += samples[samples.length - 1 - i].y;
    }
    const fx = ex / k - sx / k;
    const fy = ey / k - sy / k;
    flowDist = Math.hypot(fx, fy);
    if (flowDist > 16) {
      let deg = (Math.atan2(fy, fx) * 180) / Math.PI;
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      flowDeg = deg;
    }
  }

  // Decide final angle: trust PCA when word is elongated; fall back to flow on compact words
  let angleDeg = 0;
  if (elongation >= 1.55) {
    angleDeg = pcaDeg;
  } else if (flowDeg !== null && flowDist >= Math.max(rawBbox.width, rawBbox.height) * 0.45) {
    angleDeg = flowDeg;
  } else {
    angleDeg = 0;
  }

  // Clamp to readable upright range [-80, 80] and snap tiny unintentional slant (< 6 deg) to 0
  angleDeg = Math.max(-80, Math.min(80, angleDeg));
  if (Math.abs(angleDeg) < 6) {
    angleDeg = 0;
  } else {
    angleDeg = Math.round(angleDeg);
  }

  // Compute tight bounding box in the rotated frame aligned with angleDeg
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (const st of strokes) {
    for (const p of st.points) {
      const dx = p.x - meanX;
      const dy = p.y - meanY;
      // Rotate by -angleDeg into local horizontal baseline coordinates
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }

  const orientedW = Math.max(16, maxU - minU);
  const orientedH = Math.max(16, maxV - minV);

  // Convert local center of oriented box back to world coordinates
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const worldCx = meanX + midU * cos - midV * sin;
  const worldCy = meanY + midU * sin + midV * cos;

  // Guard against vertical tall single-stroke shapes that look rotated ~80 deg when they're just a tall letter
  if (angleDeg !== 0 && orientedW < orientedH * 1.15 && Math.abs(angleDeg) > 55) {
    return {
      cx: rawBbox.cx,
      cy: rawBbox.cy,
      width: rawBbox.width,
      height: rawBbox.height,
      angleDeg: 0,
    };
  }

  return {
    cx: worldCx,
    cy: worldCy,
    width: orientedW,
    height: orientedH,
    angleDeg,
  };
}

/**
 * Crops and de-rotates the selected handwritten strokes onto a pure-white high-contrast PNG canvas
 * so Vision AI reads even steeply diagonal handwriting horizontally with maximum accuracy,
 * while returning the original angleDeg and oriented bounding box to preserve placement & angle.
 */
export function rasterizeStrokesToPngBase64(
  strokes: WhiteboardStroke[]
): { pngBase64: string; bbox: BBox; orientedBox: OrientedBBox; angleDeg: number } | null {
  const bbox = getStrokesBBox(strokes);
  const orientedBox = estimateStrokesOrientation(strokes);
  if (!bbox || !orientedBox) return null;

  const angleDeg = orientedBox.angleDeg;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const padding = 38;
  const rawW = orientedBox.width + padding * 2;
  const rawH = orientedBox.height + padding * 2;

  // Ensure crisp resolution for OCR (min 360px wide, max 1400px)
  const scale = Math.min(2.6, Math.max(1.6, 520 / Math.max(rawW, rawH)));
  const canvasW = Math.min(1400, Math.max(180, Math.round(rawW * scale)));
  const canvasH = Math.min(1400, Math.max(120, Math.round(rawH * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Pure white high-contrast background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Render de-rotated strokes in crisp deep black
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const actualScale = Math.min((canvasW - 24) / rawW, (canvasH - 24) / rawH);
  const toCanvas = (p: Point2D): Point2D => {
    const dx = p.x - orientedBox.cx;
    const dy = p.y - orientedBox.cy;
    // Rotate by -angleDeg so diagonal handwriting becomes horizontal for OCR
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    return {
      x: canvasW / 2 + u * actualScale,
      y: canvasH / 2 + v * actualScale,
    };
  };

  for (const st of strokes) {
    if (st.points.length === 0) continue;
    const lw = Math.max(2.8, Math.min(9, st.width * actualScale * 0.9));
    ctx.lineWidth = lw;

    if (st.points.length === 1) {
      const cp = toCanvas(st.points[0]);
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, lw / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    const first = toCanvas(st.points[0]);
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < st.points.length; i++) {
      const prev = toCanvas(st.points[i - 1]);
      const curr = toCanvas(st.points[i]);
      const mx = (prev.x + curr.x) / 2;
      const my = (prev.y + curr.y) / 2;
      ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
    }
    const last = toCanvas(st.points[st.points.length - 1]);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  const dataUrl = canvas.toDataURL('image/png');
  return {
    pngBase64: dataUrl,
    bbox,
    orientedBox,
    angleDeg,
  };
}

/**
 * Standard ray-casting point-in-polygon check for Lasso selection.
 */
export function isPointInPolygon(pt: Point2D, polygon: Point2D[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointInRect(
  pt: Point2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  return pt.x >= rx && pt.x <= rx + rw && pt.y >= ry && pt.y <= ry + rh;
}

/**
 * Checks whether a bounding box center falls inside a whiteboard container item (shape or sticky),
 * taking into account any rotation applied to that container item.
 */
export function findEnclosingContainerItem(
  bbox: { cx: number; cy: number },
  items: WhiteboardItem[]
): WhiteboardItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind !== 'shape' && item.kind !== 'sticky') continue;
    const margin = 12;
    const icx = item.x + item.width / 2;
    const icy = item.y + item.height / 2;
    const rot = item.rotation ?? 0;
    const rad = (-rot * Math.PI) / 180;
    const dx = bbox.cx - icx;
    const dy = bbox.cy - icy;
    const localX = dx * Math.cos(rad) - dy * Math.sin(rad);
    const localY = dx * Math.sin(rad) + dy * Math.cos(rad);
    if (
      Math.abs(localX) <= item.width / 2 + margin &&
      Math.abs(localY) <= item.height / 2 + margin
    ) {
      return item;
    }
  }
  return null;
}

function pointDistanceToItemRect(pt: Point2D, item: WhiteboardItem): {
  distToBorder: number;
  inside: boolean;
} {
  const icx = item.x + item.width / 2;
  const icy = item.y + item.height / 2;
  const rot = item.rotation ?? 0;
  const rad = (-rot * Math.PI) / 180;
  const dx = pt.x - icx;
  const dy = pt.y - icy;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  const hw = item.width / 2;
  const hh = item.height / 2;
  const inside = Math.abs(lx) <= hw && Math.abs(ly) <= hh;

  if (inside) {
    const distToBorder = Math.min(hw - Math.abs(lx), hh - Math.abs(ly));
    return { distToBorder, inside: true };
  }
  const ox = Math.max(0, Math.abs(lx) - hw);
  const oy = Math.max(0, Math.abs(ly) - hh);
  return { distToBorder: Math.hypot(ox, oy), inside: false };
}

function minDistPointToPolyline(pt: Point2D, pts: Point2D[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pt.x - pts[i].x, pt.y - pts[i].y);
    if (d < best) best = d;
  }
  return best;
}

function turningAngleDeg(a: Point2D, b: Point2D, c: Point2D): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-4 || m2 < 1e-4) return 180;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Separates drawn mind-map branches (curved or angular strokes extending from shapes
 * or long smooth connector lines) from handwritten letter strokes so Ink-to-Text
 * transcribes the words cleanly while preserving every branch intact on the canvas.
 */
export function separateHandwritingAndBranchStrokes(
  strokes: WhiteboardStroke[],
  items: WhiteboardItem[]
): { handwriting: WhiteboardStroke[]; branches: WhiteboardStroke[] } {
  if (strokes.length === 0) return { handwriting: [], branches: [] };

  const containers = items.filter(
    (it) => it.kind === 'shape' || it.kind === 'sticky' || it.kind === 'image'
  );
  const boundStrokeIds = new Set<string>();
  for (const it of items) {
    if (it.pathBinding?.targetType === 'stroke') {
      boundStrokeIds.add(it.pathBinding.targetId);
    }
  }

  interface StrokeMetrics {
    stroke: WhiteboardStroke;
    pathLength: number;
    chordLen: number;
    diag: number;
    tortuosity: number;
    simplifiedCount: number;
    sharpTurns: number;
    extendsFromContainer: boolean;
  }

  const metrics: StrokeMetrics[] = strokes.map((st) => {
    const pts = st.points;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let pathLength = 0;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (i > 0) {
        pathLength += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
      }
    }

    const first = pts[0];
    const last = pts[pts.length - 1];
    const chordLen = pts.length >= 2 ? Math.hypot(last.x - first.x, last.y - first.y) : 0;
    const diag = Math.hypot(Math.max(1, maxX - minX), Math.max(1, maxY - minY));
    const tortuosity = pathLength / Math.max(1, chordLen);

    const simplified =
      pts.length >= 3
        ? simplifyDouglasPeucker(pts, Math.max(8, diag * 0.085))
        : pts;

    let sharpTurns = 0;
    for (let i = 1; i < simplified.length - 1; i++) {
      const angle = turningAngleDeg(simplified[i - 1], simplified[i], simplified[i + 1]);
      if (angle < 110) sharpTurns++;
    }

    let extendsFromContainer = false;
    if (pts.length >= 2 && containers.length > 0) {
      for (const c of containers) {
        const dFirst = pointDistanceToItemRect(first, c);
        const dLast = pointDistanceToItemRect(last, c);
        const startNearAndEndOut =
          dFirst.distToBorder <= 32 && !dLast.inside && dLast.distToBorder >= 24;
        const endNearAndStartOut =
          dLast.distToBorder <= 32 && !dFirst.inside && dFirst.distToBorder >= 24;
        if (startNearAndEndOut || endNearAndStartOut) {
          extendsFromContainer = true;
          break;
        }
      }
    }

    return {
      stroke: st,
      pathLength,
      chordLen,
      diag,
      tortuosity,
      simplifiedCount: simplified.length,
      sharpTurns,
      extendsFromContainer,
    };
  });

  // Estimate typical small-stroke size (handwritten letters) for relative comparison
  const smallDiags = metrics
    .filter((m) => !m.extendsFromContainer && !boundStrokeIds.has(m.stroke.id))
    .map((m) => m.diag)
    .sort((a, b) => a - b);
  const medianSmallDiag =
    smallDiags.length > 0 ? smallDiags[Math.floor(smallDiags.length / 2)] : 36;

  const isBranch = new Set<string>();

  // Pass 1: Already-bound strokes, strokes branching out of containers, and long smooth standalone branches
  for (const m of metrics) {
    if (boundStrokeIds.has(m.stroke.id)) {
      isBranch.add(m.stroke.id);
      continue;
    }
    const isSmoothOpenBranch =
      m.tortuosity <= 1.85 && m.sharpTurns <= 2 && m.simplifiedCount <= 6;

    if (m.extendsFromContainer && m.chordLen >= 48 && isSmoothOpenBranch) {
      isBranch.add(m.stroke.id);
      continue;
    }

    if (
      strokes.length >= 2 &&
      m.chordLen >= 78 &&
      m.pathLength >= 84 &&
      m.tortuosity <= 1.72 &&
      m.sharpTurns <= 2 &&
      m.simplifiedCount <= 6 &&
      (m.chordLen >= Math.max(78, medianSmallDiag * 2.0) || m.chordLen >= 115)
    ) {
      isBranch.add(m.stroke.id);
    }
  }

  // Pass 2: Secondary sub-branches sprouting from an already-identified branch stroke
  if (isBranch.size > 0) {
    const branchStrokes = strokes.filter((s) => isBranch.has(s.id));
    for (const m of metrics) {
      if (isBranch.has(m.stroke.id)) continue;
      if (
        m.chordLen < 48 ||
        m.tortuosity > 1.78 ||
        m.sharpTurns > 2 ||
        m.simplifiedCount > 6
      ) {
        continue;
      }
      const first = m.stroke.points[0];
      const last = m.stroke.points[m.stroke.points.length - 1];
      for (const parent of branchStrokes) {
        const dFirst = minDistPointToPolyline(first, parent.points);
        const dLast = minDistPointToPolyline(last, parent.points);
        if ((dFirst <= 24 && dLast >= 28) || (dLast <= 24 && dFirst >= 28)) {
          isBranch.add(m.stroke.id);
          break;
        }
      }
    }
  }

  const handwriting: WhiteboardStroke[] = [];
  const branches: WhiteboardStroke[] = [];
  for (const st of strokes) {
    if (isBranch.has(st.id)) branches.push(st);
    else handwriting.push(st);
  }
  return { handwriting, branches };
}
