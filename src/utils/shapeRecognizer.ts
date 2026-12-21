import { InkPoint, Point2D, WhiteboardShapeKind } from '../types/mindmap';

export type RecognizedAutoShape =
  | {
      kind: 'shape';
      shapeType: WhiteboardShapeKind;
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | {
      kind: 'line';
      start: Point2D;
      end: Point2D;
      hasArrowEnd: boolean;
    };

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function perpendicularDistance(pt: Point2D, lineStart: Point2D, lineEnd: Point2D): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return dist(pt, lineStart);
  const t = Math.max(0, Math.min(1, ((pt.x - lineStart.x) * dx + (pt.y - lineStart.y) * dy) / lenSq));
  const projX = lineStart.x + t * dx;
  const projY = lineStart.y + t * dy;
  return Math.hypot(pt.x - projX, pt.y - projY);
}

/**
 * Ramer-Douglas-Peucker polyline simplification.
 */
export function simplifyDouglasPeucker(points: Point2D[], epsilon: number): Point2D[] {
  if (points.length <= 2) return points;

  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;

  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyDouglasPeucker(points.slice(0, index + 1), epsilon);
    const right = simplifyDouglasPeucker(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [points[0], points[end]];
}

function polygonArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) * 0.5;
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

function snapLineAngle(start: Point2D, end: Point2D): Point2D {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 12) return end;
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snapped = Math.round(angleDeg / 45) * 45;
  if (Math.abs(angleDeg - snapped) <= 7.5 && (snapped % 90 === 0)) {
    const rad = (snapped * Math.PI) / 180;
    return {
      x: Math.round(start.x + Math.cos(rad) * len),
      y: Math.round(start.y + Math.sin(rad) * len),
    };
  }
  return { x: Math.round(end.x), y: Math.round(end.y) };
}

/**
 * Client-side Auto-Forma recognizer (Douglas-Peucker + closure/angle/ellipse analysis).
 * Returns null if the stroke is too small or looks like handwriting/complex scribble.
 */
export function recognizeAutoShape(rawPoints: InkPoint[]): RecognizedAutoShape | null {
  if (rawPoints.length < 6) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let pathLength = 0;

  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLength += dist(rawPoints[i - 1], p);
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const diag = Math.hypot(width, height);

  // Ignore tiny taps or micro-strokes (likely punctuation or small letters)
  if (diag < 38 || pathLength < 44) return null;

  const first = rawPoints[0];
  const last = rawPoints[rawPoints.length - 1];
  const endGap = dist(first, last);

  // 1. Check for Straight Line or Arrow (open stroke)
  const simplifiedLine = simplifyDouglasPeucker(rawPoints, Math.max(8, diag * 0.065));

  // Detect single-stroke arrow: main straight shaft + small hook/barb at the end
  if (endGap > diag * 0.45 && simplifiedLine.length >= 2 && simplifiedLine.length <= 4) {
    // Check if the main segment dominates path length
    let maxDeviation = 0;
    for (const p of rawPoints) {
      const d = perpendicularDistance(p, first, last);
      if (d > maxDeviation) maxDeviation = d;
    }

    if (maxDeviation < Math.max(12, diag * 0.13) && pathLength < endGap * 1.24) {
      const snappedEnd = snapLineAngle(first, last);
      return {
        kind: 'line',
        start: { x: Math.round(first.x), y: Math.round(first.y) },
        end: snappedEnd,
        hasArrowEnd: false,
      };
    }

    // Check for arrow drawn in one motion (long shaft followed by sharp acute reversal at tip)
    if (simplifiedLine.length >= 3) {
      const tip = simplifiedLine[1];
      const shaftLen = dist(simplifiedLine[0], tip);
      const hookLen = dist(tip, simplifiedLine[2]);
      const angleAtTip = turningAngleDeg(simplifiedLine[0], tip, simplifiedLine[2]);
      if (
        shaftLen > diag * 0.58 &&
        hookLen > 10 &&
        hookLen < shaftLen * 0.42 &&
        angleAtTip < 65
      ) {
        const snappedTip = snapLineAngle(simplifiedLine[0], tip);
        return {
          kind: 'line',
          start: { x: Math.round(simplifiedLine[0].x), y: Math.round(simplifiedLine[0].y) },
          end: snappedTip,
          hasArrowEnd: true,
        };
      }
    }
  }

  // 2. Closed Shape Analysis (Rectangle, Ellipse/Circle, Triangle)
  const isClosed = endGap < Math.max(48, diag * 0.36);
  if (!isClosed || width < 28 || height < 28) {
    return null;
  }

  const bboxArea = width * height;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, width / 2);
  const ry = Math.max(1, height / 2);

  // Close contour for polygon simplification
  const closedContour: Point2D[] = [...rawPoints, first];
  const poly = simplifyDouglasPeucker(closedContour, Math.max(10, diag * 0.075));

  // Remove duplicate closing point and merge vertices that are very close or nearly collinear
  let vertices = poly.slice(0, -1);
  if (vertices.length > 2 && dist(vertices[0], vertices[vertices.length - 1]) < diag * 0.12) {
    vertices = vertices.slice(0, -1);
  }

  const corners: Point2D[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const prev = vertices[(i - 1 + vertices.length) % vertices.length];
    const curr = vertices[i];
    const next = vertices[(i + 1) % vertices.length];
    const angle = turningAngleDeg(prev, curr, next);
    if (angle < 150) {
      corners.push(curr);
    }
  }

  const area = polygonArea(rawPoints);
  const areaRatio = area / Math.max(1, bboxArea);

  // Evaluate radial ellipse fit error
  let radialErrorSum = 0;
  for (const p of rawPoints) {
    const nx = (p.x - cx) / rx;
    const ny = (p.y - cy) / ry;
    const r = Math.hypot(nx, ny);
    radialErrorSum += Math.abs(r - 1);
  }
  const avgRadialError = radialErrorSum / rawPoints.length;

  // Triangle check: 3 sharp corners OR area ratio ~ 0.38..0.60 with 3 corners
  if (corners.length === 3 && areaRatio > 0.25 && areaRatio < 0.68) {
    return {
      kind: 'shape',
      shapeType: 'triangle',
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(96, Math.round(width)),
      height: Math.max(84, Math.round(height)),
    };
  }

  // Rectangle check: 4 corners with right-ish angles OR high rectangular area fill (> 0.78)
  const rightAngleCount = corners.filter((c, i) => {
    const prev = corners[(i - 1 + corners.length) % corners.length];
    const next = corners[(i + 1) % corners.length];
    const a = turningAngleDeg(prev, c, next);
    return a >= 62 && a <= 118;
  }).length;

  const looksLikeRectangle =
    (corners.length === 4 && rightAngleCount >= 2 && areaRatio >= 0.64) ||
    (corners.length >= 4 && corners.length <= 5 && areaRatio >= 0.78 && avgRadialError > 0.13);

  if (looksLikeRectangle) {
    return {
      kind: 'shape',
      shapeType: 'rect',
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(110, Math.round(width)),
      height: Math.max(68, Math.round(height)),
    };
  }

  // Ellipse / Circle check: low radial error to ellipse and smooth perimeter
  if (avgRadialError < 0.22 && areaRatio >= 0.56 && areaRatio <= 0.92) {
    const aspect = width / height;
    // Snap near-circles to clean circles
    const finalW = Math.max(90, Math.round(width));
    const finalH =
      aspect >= 0.84 && aspect <= 1.18 ? finalW : Math.max(76, Math.round(height));
    return {
      kind: 'shape',
      shapeType: 'ellipse',
      x: Math.round(cx - finalW / 2),
      y: Math.round(cy - finalH / 2),
      width: finalW,
      height: finalH,
    };
  }

  // Fallback for slightly messy 4-corner boxes
  if (corners.length === 4 && areaRatio >= 0.52) {
    return {
      kind: 'shape',
      shapeType: 'rect',
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(110, Math.round(width)),
      height: Math.max(68, Math.round(height)),
    };
  }

  return null;
}

/**
 * Automatically calculates minimum container dimensions so centered text never overflows a shape/sticky.
 */
export function computeAutoFitBox(
  text: string,
  currentWidth: number,
  currentHeight: number,
  fontSize = 15,
  shapeType?: WhiteboardShapeKind
): { width: number; height: number } {
  const clean = text.trim();
  if (!clean) return { width: currentWidth, height: currentHeight };

  const padX =
    shapeType === 'triangle'
      ? Math.max(16, Math.round(currentWidth * 0.28))
      : shapeType === 'diamond'
        ? Math.max(20, Math.round(currentWidth * 0.32))
        : shapeType === 'ellipse'
          ? Math.max(16, Math.round(currentWidth * 0.16))
          : 16;
  const padY =
    shapeType === 'triangle'
      ? Math.max(20, Math.round(currentHeight * 0.28) + 6)
      : shapeType === 'diamond'
        ? Math.max(16, Math.round(currentHeight * 0.32))
        : shapeType === 'ellipse'
          ? Math.max(12, Math.round(currentHeight * 0.16))
          : 12;

  const usableW = Math.max(48, currentWidth - padX);
  const avgCharW = fontSize * 0.56;
  const maxCharsPerLine = Math.max(6, Math.floor(usableW / avgCharW));

  const paragraphs = clean.split('\n');
  let totalLines = 0;
  let longestWordChars = 0;

  for (const para of paragraphs) {
    if (!para) {
      totalLines += 1;
      continue;
    }
    const words = para.split(/\s+/);
    let lineLen = 0;
    let linesInPara = 1;
    for (const w of words) {
      if (w.length > longestWordChars) longestWordChars = w.length;
      if (lineLen === 0) {
        lineLen = w.length;
      } else if (lineLen + 1 + w.length <= maxCharsPerLine) {
        lineLen += 1 + w.length;
      } else {
        linesInPara += 1;
        lineLen = w.length;
      }
    }
    totalLines += linesInPara;
  }

  const lineHeight = fontSize * 1.375;
  const neededH = Math.ceil(totalLines * lineHeight + padY + 4);
  const neededW = Math.ceil(
    Math.min(440, Math.max(currentWidth, longestWordChars * avgCharW + padX + 8))
  );

  return {
    width: Math.max(currentWidth, neededW),
    height: Math.max(currentHeight, neededH),
  };
}
