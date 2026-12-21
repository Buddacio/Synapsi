import { MindNode, Point2D } from '../types/mindmap';

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  side: -1 | 0 | 1; // -1 left, 0 center, 1 right
}

export interface RadialSector {
  id: string;
  depth: number;
  startAngle: number; // radians
  endAngle: number; // radians
  innerRadius: number;
  outerRadius: number;
  midAngle: number;
  midRadius: number;
  cx: number;
  cy: number;
}

export function getChildren(nodes: Record<string, MindNode>, parentId: string): MindNode[] {
  return Object.values(nodes)
    .filter((n) => n.parentId === parentId)
    .sort((a, b) => a.order - b.order);
}

export function getNodeDepth(nodes: Record<string, MindNode>, nodeId: string): number {
  let depth = 0;
  let curr = nodes[nodeId];
  while (curr && curr.parentId && depth < 30) {
    curr = nodes[curr.parentId];
    depth++;
  }
  return depth;
}

export function getDescendantIds(nodes: Record<string, MindNode>, nodeId: string): string[] {
  const result: string[] = [];
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const n of Object.values(nodes)) {
      if (n.parentId === id) {
        result.push(n.id);
        stack.push(n.id);
      }
    }
  }
  return result;
}

export function estimateNodeSize(node: MindNode, isRoot: boolean, view: 'organic' | 'speed' | 'capture'): { width: number; height: number } {
  const textLen = Math.max(4, node.text.length);
  const fontSize = node.fontSize || (isRoot ? 18 : 14);
  const hasIcon = Boolean(node.icon);
  const hasImage = Boolean(node.image);

  if (view === 'capture') {
    const baseRadius = isRoot ? 66 : Math.min(72, Math.max(46, 34 + Math.sqrt(textLen) * 5.2 + (hasImage ? 14 : 0)));
    return { width: baseRadius * 2, height: baseRadius * 2 };
  }

  const charWidth = fontSize * 0.57;
  const maxTextW = isRoot ? 220 : 210;
  const rawW = textLen * charWidth + (hasIcon ? 28 : 0) + (isRoot ? 56 : 44);
  const width = Math.max(isRoot ? 156 : 112, Math.min(maxTextW + 52, rawW));
  const lines = Math.max(1, Math.ceil((textLen * charWidth) / (width - 42)));
  const imageExtra = hasImage ? 64 : 0;
  const progressExtra = node.progress > 0 ? 8 : 0;
  const height = Math.max(isRoot ? 58 : 40, lines * (fontSize * 1.38) + 22 + imageExtra + progressExtra);

  return { width, height };
}

/**
 * 1. ORGANIC LAYOUT (Tony Buzan style)
 * Respects custom organicPos on any node, otherwise computes balanced left/right flowing branches.
 */
export function computeOrganicLayout(
  nodes: Record<string, MindNode>,
  rootId: string
): Record<string, PositionedNode> {
  const result: Record<string, PositionedNode> = {};
  const root = nodes[rootId];
  if (!root) return result;

  const rootPos = root.organicPos ?? { x: 0, y: 0 };
  const rootSize = estimateNodeSize(root, true, 'organic');
  result[rootId] = {
    id: rootId,
    x: rootPos.x,
    y: rootPos.y,
    width: rootSize.width,
    height: rootSize.height,
    depth: 0,
    side: 0,
  };

  const level1 = getChildren(nodes, rootId);
  if (root.collapsed || level1.length === 0) return result;

  // Split level 1 branches cleanly between right and left
  const rightBranches: MindNode[] = [];
  const leftBranches: MindNode[] = [];

  level1.forEach((child, idx) => {
    if (child.organicPos) {
      if (child.organicPos.x >= rootPos.x) rightBranches.push(child);
      else leftBranches.push(child);
    } else {
      if (idx % 2 === 0) rightBranches.push(child);
      else leftBranches.push(child);
    }
  });

  const measureSubtreeHeight = (nodeId: string): number => {
    const n = nodes[nodeId];
    if (!n) return 60;
    const sz = estimateNodeSize(n, false, 'organic');
    if (n.collapsed) return sz.height + 24;
    const kids = getChildren(nodes, nodeId);
    if (kids.length === 0) return sz.height + 24;
    const sum = kids.reduce((acc, k) => acc + measureSubtreeHeight(k.id), 0);
    return Math.max(sz.height + 24, sum);
  };

  const placeSubtree = (
    node: MindNode,
    depth: number,
    side: -1 | 1,
    anchorX: number,
    centerY: number
  ) => {
    const sz = estimateNodeSize(node, false, 'organic');
    const x = node.organicPos ? node.organicPos.x : anchorX;
    const y = node.organicPos ? node.organicPos.y : centerY;

    result[node.id] = {
      id: node.id,
      x,
      y,
      width: sz.width,
      height: sz.height,
      depth,
      side: x >= rootPos.x ? 1 : -1,
    };

    if (node.collapsed) return;
    const kids = getChildren(nodes, node.id);
    if (kids.length === 0) return;

    const heights = kids.map((k) => measureSubtreeHeight(k.id));
    const totalH = heights.reduce((a, b) => a + b, 0);
    let cursorY = y - totalH / 2;

    const effectiveSide: -1 | 1 = x >= rootPos.x ? 1 : -1;
    const horizontalGap = depth === 1 ? 220 : 195;

    kids.forEach((kid, i) => {
      const h = heights[i];
      const kidCenterY = cursorY + h / 2;
      const kidX = x + effectiveSide * horizontalGap;
      placeSubtree(kid, depth + 1, effectiveSide, kidX, kidCenterY);
      cursorY += h;
    });
  };

  const layoutSide = (branches: MindNode[], side: -1 | 1) => {
    const heights = branches.map((b) => measureSubtreeHeight(b.id));
    const totalH = heights.reduce((a, b) => a + b, 0) + Math.max(0, branches.length - 1) * 28;
    let cursorY = rootPos.y - totalH / 2;

    branches.forEach((branch, i) => {
      const h = heights[i];
      const y = cursorY + h / 2;
      const x = rootPos.x + side * 255;
      placeSubtree(branch, 1, side, x, y);
      cursorY += h + 28;
    });
  };

  layoutSide(rightBranches, 1);
  layoutSide(leftBranches, -1);

  return result;
}

/**
 * Generates an organic Tony Buzan tapered branch SVG polygon path between parent and child.
 * Starts thicker at the parent and smoothly tapers down to the child!
 */
export function buildTaperedOrganicBranchPath(
  p0: Point2D,
  p3: Point2D,
  depth: number
): string {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const dist = Math.hypot(dx, dy) || 1;

  // Control points create an S-curve with organic curvature
  const c1x = p0.x + dx * 0.42;
  const c1y = p0.y + dy * 0.08;
  const c2x = p0.x + dx * 0.58;
  const c2y = p3.y;

  const startHalfW = depth === 1 ? 8.5 : depth === 2 ? 4.5 : 2.6;
  const endHalfW = depth === 1 ? 2.6 : depth === 2 ? 1.8 : 1.2;

  const steps = 16;
  const upper: Point2D[] = [];
  const lower: Point2D[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;

    // Cubic Bezier point
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * c1x +
      3 * mt * t * t * c2x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * c1y +
      3 * mt * t * t * c2y +
      t * t * t * p3.y;

    // Derivative for normal vector
    const tx =
      3 * mt * mt * (c1x - p0.x) +
      6 * mt * t * (c2x - c1x) +
      3 * t * t * (p3.x - c2x);
    const ty =
      3 * mt * mt * (c1y - p0.y) +
      6 * mt * t * (c2y - c1y) +
      3 * t * t * (p3.y - c2y);

    const len = Math.hypot(tx, ty) || dist;
    const nx = -ty / len;
    const ny = tx / len;

    // Smooth ease-out taper
    const halfW = startHalfW * Math.pow(1 - t, 0.72) + endHalfW * (1 - Math.pow(1 - t, 0.72));

    upper.push({ x: x + nx * halfW, y: y + ny * halfW });
    lower.push({ x: x - nx * halfW, y: y - ny * halfW });
  }

  const parts: string[] = [];
  parts.push(`M ${upper[0].x.toFixed(1)} ${upper[0].y.toFixed(1)}`);
  for (let i = 1; i < upper.length; i++) {
    parts.push(`L ${upper[i].x.toFixed(1)} ${upper[i].y.toFixed(1)}`);
  }
  for (let i = lower.length - 1; i >= 0; i--) {
    parts.push(`L ${lower[i].x.toFixed(1)} ${lower[i].y.toFixed(1)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * 2. SPEED MAP LAYOUT
 * Clean, deterministic left-to-right hierarchical tree optimized for rapid keyboard navigation.
 */
export function computeSpeedLayout(
  nodes: Record<string, MindNode>,
  rootId: string
): Record<string, PositionedNode> {
  const result: Record<string, PositionedNode> = {};
  const root = nodes[rootId];
  if (!root) return result;

  const vGap = 18;
  const hGap = 62;

  const measureH = (nodeId: string): number => {
    const n = nodes[nodeId];
    if (!n) return 44;
    const sz = estimateNodeSize(n, nodeId === rootId, 'speed');
    if (n.collapsed) return sz.height;
    const kids = getChildren(nodes, nodeId);
    if (kids.length === 0) return sz.height;
    const sum = kids.reduce((acc, k) => acc + measureH(k.id), 0) + (kids.length - 1) * vGap;
    return Math.max(sz.height, sum);
  };

  const place = (nodeId: string, depth: number, leftX: number, centerY: number) => {
    const n = nodes[nodeId];
    if (!n) return;
    const isRoot = nodeId === rootId;
    const sz = estimateNodeSize(n, isRoot, 'speed');
    const cx = leftX + sz.width / 2;

    result[nodeId] = {
      id: nodeId,
      x: cx,
      y: centerY,
      width: sz.width,
      height: sz.height,
      depth,
      side: depth === 0 ? 0 : 1,
    };

    if (n.collapsed) return;
    const kids = getChildren(nodes, nodeId);
    if (kids.length === 0) return;

    const heights = kids.map((k) => measureH(k.id));
    const totalH = heights.reduce((a, b) => a + b, 0) + (kids.length - 1) * vGap;
    let cursorY = centerY - totalH / 2;

    const nextLeftX = leftX + sz.width + hGap;
    kids.forEach((kid, idx) => {
      const h = heights[idx];
      place(kid.id, depth + 1, nextLeftX, cursorY + h / 2);
      cursorY += h + vGap;
    });
  };

  place(rootId, 0, -280, 0);
  return result;
}

/**
 * 3. RADIAL MAP LAYOUT
 * Concentric rings with adjustable angular wedges (radialWeight).
 */
export function computeRadialLayout(
  nodes: Record<string, MindNode>,
  rootId: string
): { rootRadius: number; sectors: Record<string, RadialSector> } {
  const sectors: Record<string, RadialSector> = {};
  const root = nodes[rootId];
  const rootRadius = 84;
  if (!root) return { rootRadius, sectors };

  sectors[rootId] = {
    id: rootId,
    depth: 0,
    startAngle: 0,
    endAngle: Math.PI * 2,
    innerRadius: 0,
    outerRadius: rootRadius,
    midAngle: 0,
    midRadius: 0,
    cx: 0,
    cy: 0,
  };

  if (root.collapsed) return { rootRadius, sectors };

  const ringThickness = 112;
  const ringGap = 6;

  const layoutChildren = (
    parentId: string,
    depth: number,
    startAngle: number,
    endAngle: number
  ) => {
    const kids = getChildren(nodes, parentId);
    if (kids.length === 0) return;

    const weights = kids.map((k) => Math.max(0.25, k.radialWeight ?? 1));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const span = endAngle - startAngle;

    const innerR = rootRadius + ringGap + (depth - 1) * (ringThickness + ringGap);
    const outerR = innerR + ringThickness;

    let cursor = startAngle;
    kids.forEach((kid, idx) => {
      const sliceSpan = (weights[idx] / totalWeight) * span;
      const a0 = cursor;
      const a1 = cursor + sliceSpan;
      const midA = (a0 + a1) / 2;
      const midR = (innerR + outerR) / 2;

      sectors[kid.id] = {
        id: kid.id,
        depth,
        startAngle: a0,
        endAngle: a1,
        innerRadius: innerR,
        outerRadius: outerR,
        midAngle: midA,
        midRadius: midR,
        cx: Math.cos(midA) * midR,
        cy: Math.sin(midA) * midR,
      };

      if (!kid.collapsed) {
        layoutChildren(kid.id, depth + 1, a0, a1);
      }

      cursor = a1;
    });
  };

  // Start at top (-PI/2) for natural clock-like reading
  layoutChildren(rootId, 1, -Math.PI / 2, Math.PI * 1.5);

  return { rootRadius, sectors };
}

/**
 * Build an SVG annular sector (donut wedge) path.
 */
export function describeAnnularSector(
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
  padAngle = 0.015
): string {
  const span = endAngle - startAngle;
  const pad = Math.min(padAngle, span * 0.12);
  const a0 = startAngle + pad;
  const a1 = endAngle - pad;

  // Handle full circle safely
  if (a1 - a0 >= Math.PI * 1.999) {
    return [
      `M 0 ${-outerR}`,
      `A ${outerR} ${outerR} 0 1 1 0 ${outerR}`,
      `A ${outerR} ${outerR} 0 1 1 0 ${-outerR}`,
      `M 0 ${-innerR}`,
      `A ${innerR} ${innerR} 0 1 0 0 ${innerR}`,
      `A ${innerR} ${innerR} 0 1 0 0 ${-innerR}`,
      'Z',
    ].join(' ');
  }

  const largeArc = a1 - a0 > Math.PI ? 1 : 0;

  const ox0 = Math.cos(a0) * outerR;
  const oy0 = Math.sin(a0) * outerR;
  const ox1 = Math.cos(a1) * outerR;
  const oy1 = Math.sin(a1) * outerR;

  const ix1 = Math.cos(a1) * innerR;
  const iy1 = Math.sin(a1) * innerR;
  const ix0 = Math.cos(a0) * innerR;
  const iy0 = Math.sin(a0) * innerR;

  return [
    `M ${ox0.toFixed(2)} ${oy0.toFixed(2)}`,
    `A ${outerR.toFixed(2)} ${outerR.toFixed(2)} 0 ${largeArc} 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${innerR.toFixed(2)} ${innerR.toFixed(2)} 0 ${largeArc} 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function describeArcPath(radius: number, startAngle: number, endAngle: number): string {
  const span = Math.min(Math.PI * 1.998, Math.max(0.005, endAngle - startAngle));
  const a0 = startAngle;
  const a1 = startAngle + span;
  const largeArc = span > Math.PI ? 1 : 0;
  const x0 = Math.cos(a0) * radius;
  const y0 = Math.sin(a0) * radius;
  const x1 = Math.cos(a1) * radius;
  const y1 = Math.sin(a1) * radius;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArc} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * 4. CAPTURE MAP LAYOUT
 * Floating brainstorming bubbles. Uses capturePos if saved, otherwise places in a golden-angle spiral cluster.
 */
export function computeCaptureLayout(
  nodes: Record<string, MindNode>,
  rootId: string
): Record<string, PositionedNode> {
  const result: Record<string, PositionedNode> = {};
  const list = Object.values(nodes);

  // Order deterministically so root is center, then level 1, etc.
  const sorted = [...list].sort((a, b) => {
    if (a.id === rootId) return -1;
    if (b.id === rootId) return 1;
    return getNodeDepth(nodes, a.id) - getNodeDepth(nodes, b.id) || a.order - b.order;
  });

  const goldenAngle = 2.399963229728653; // ~137.5 deg

  sorted.forEach((node, idx) => {
    const isRoot = node.id === rootId;
    const sz = estimateNodeSize(node, isRoot, 'capture');
    let x = 0;
    let y = 0;

    if (node.capturePos) {
      x = node.capturePos.x;
      y = node.capturePos.y;
    } else if (!isRoot) {
      const r = 165 + Math.sqrt(idx) * 112;
      const theta = idx * goldenAngle - Math.PI / 3;
      x = Math.cos(theta) * r;
      y = Math.sin(theta) * r;
    }

    result[node.id] = {
      id: node.id,
      x,
      y,
      width: sz.width,
      height: sz.height,
      depth: getNodeDepth(nodes, node.id),
      side: x >= 0 ? 1 : -1,
    };
  });

  return result;
}
