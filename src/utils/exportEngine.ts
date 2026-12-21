import { jsPDF } from 'jspdf';
import {
  AppSettings,
  InkPoint,
  Point2D,
  Project,
  TintPreset,
} from '../types/mindmap';
import {
  buildTaperedOrganicBranchPath,
  computeCaptureLayout,
  computeOrganicLayout,
  computeRadialLayout,
  computeSpeedLayout,
  describeAnnularSector,
  describeArcPath,
} from './layoutEngine';
import { getContrastText, getNodeEffectiveColor, tintHex } from './palette';
import { convertProjectToStructuredMarkdown, downloadTextFile } from './documentExport';
import { ensureTaskBoardData, PRIORITY_META } from './taskBoardHelpers';
import {
  buildCurveGuidesForWhiteboard,
  computeTextPathStartOffsetPct,
  resolveItemCurveGuide,
} from './curveTextPath';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'synapsi-export'
  );
}

function getExportBackground(settings: AppSettings): string {
  if (settings.theme === 'dark') return '#0F172A';
  const preset: TintPreset = settings.tintPreset ?? 'default';
  if (preset === 'pastel') return '#EDF4F2';
  if (preset === 'cream') return '#F9F5EA';
  if (preset === 'sepia') return '#F1E6D2';
  return '#FFFFFF';
}

function getEffectiveFontFamily(baseFont: string, settings: AppSettings): string {
  if (settings.accessibilityFont === 'atkinson') {
    return '"Atkinson Hyperlegible", sans-serif';
  }
  if (settings.accessibilityFont === 'opendyslexic') {
    return '"OpenDyslexic", "Atkinson Hyperlegible", sans-serif';
  }
  return `"${baseFont}", "Plus Jakarta Sans", sans-serif`;
}

function wrapLines(text: string, maxChars: number, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function buildStrokeSvgPath(points: InkPoint[]): string {
  if (points.length === 0) return '';
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
}

export interface ExportSvgResult {
  svgString: string;
  width: number;
  height: number;
}

/**
 * Generates a completely self-contained, crisp vector SVG document for any project view
 * (Mind Map Organic/Speed/Radial/Capture, Whiteboard, or Task Board).
 */
export function buildStandaloneExportSvg(
  project: Project,
  settings: AppSettings
): ExportSvgResult {
  const bg = getExportBackground(settings);
  const isDark = settings.theme === 'dark';
  const parts: string[] = [];
  let minX = -320;
  let maxX = 320;
  let minY = -220;
  let maxY = 220;

  // 1. WHITEBOARD EXPORT
  if (project.activeView === 'whiteboard' && project.whiteboard) {
    const wb = project.whiteboard;
    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;

    for (const it of wb.items) {
      if (it.kind === 'line' && it.lineStart && it.lineEnd) {
        minX = Math.min(minX, it.lineStart.x, it.lineEnd.x);
        maxX = Math.max(maxX, it.lineStart.x, it.lineEnd.x);
        minY = Math.min(minY, it.lineStart.y, it.lineEnd.y);
        maxY = Math.max(maxY, it.lineStart.y, it.lineEnd.y);
      } else {
        const cx = it.x + it.width / 2;
        const cy = it.y + it.height / 2;
        const rad = ((it.rotation ?? 0) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const hw = it.width / 2;
        const hh = it.height / 2;
        const corners = [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ];
        for (const [dx, dy] of corners) {
          const rx = cx + dx * cos - dy * sin;
          const ry = cy + dx * sin + dy * cos;
          minX = Math.min(minX, rx);
          maxX = Math.max(maxX, rx);
          minY = Math.min(minY, ry);
          maxY = Math.max(maxY, ry);
        }
      }
    }
    for (const s of wb.strokes) {
      for (const p of s.points) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
    }
    if (!Number.isFinite(minX)) {
      minX = -360;
      maxX = 360;
      minY = -220;
      maxY = 220;
    }

    const itemById = Object.fromEntries(wb.items.map((i) => [i.id, i]));
    const curveGuides = buildCurveGuidesForWhiteboard(wb);

    // Connectors
    for (const c of wb.connectors) {
      const s = itemById[c.sourceId];
      const t = itemById[c.targetId];
      if (!s || !t) continue;
      const sx = s.x + s.width / 2;
      const sy = s.y + s.height / 2;
      const tx = t.x + t.width / 2;
      const ty = t.y + t.height / 2;
      const mx = (sx + tx) / 2;
      parts.push(
        `<path d="M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${tx} ${ty}" fill="none" stroke="${escapeXml(
          c.color || '#2563EB'
        )}" stroke-width="2.4" ${c.dashed ? 'stroke-dasharray="7 5"' : ''} />`
      );
    }

    // Items (free items; curve-bound text is rendered after strokes)
    for (const it of wb.items) {
      if (it.kind === 'text' && it.pathBinding && resolveItemCurveGuide(it.pathBinding, curveGuides)) {
        continue;
      }
      const fontFam = getEffectiveFontFamily(it.fontFamily || 'Plus Jakarta Sans', settings);
      const fs = it.fontSize || 14;
      if (it.kind === 'line' && it.lineStart && it.lineEnd) {
        parts.push(
          `<line x1="${it.lineStart.x}" y1="${it.lineStart.y}" x2="${it.lineEnd.x}" y2="${it.lineEnd.y}" stroke="${escapeXml(
            it.strokeColor || '#0F172A'
          )}" stroke-width="${it.strokeWidth || 2.5}" stroke-linecap="round" />`
        );
        continue;
      }

      const rot = it.rotation ?? 0;
      const itemCx = it.x + it.width / 2;
      const itemCy = it.y + it.height / 2;
      if (rot) {
        parts.push(`<g transform="rotate(${rot} ${itemCx.toFixed(1)} ${itemCy.toFixed(1)})">`);
      }

      if (it.kind === 'image' && it.imageDataUrl) {
        parts.push(
          `<image href="${escapeXml(it.imageDataUrl)}" x="${it.x}" y="${it.y}" width="${it.width}" height="${it.height}" preserveAspectRatio="xMidYMid meet" />`
        );
        if (rot) parts.push('</g>');
        continue;
      }

      if (it.kind === 'shape') {
        const fill = it.fillColor || (isDark ? '#1E293B' : '#FFFFFF');
        const stroke = it.strokeColor || (isDark ? '#F1F5F9' : '#0F172A');
        const sw = it.strokeWidth || 2;
        if (it.shapeType === 'ellipse') {
          parts.push(
            `<ellipse cx="${it.x + it.width / 2}" cy="${it.y + it.height / 2}" rx="${it.width / 2}" ry="${it.height / 2}" fill="${escapeXml(
              fill
            )}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" />`
          );
        } else if (it.shapeType === 'triangle') {
          parts.push(
            `<polygon points="${it.x + it.width / 2},${it.y} ${it.x + it.width},${it.y + it.height} ${it.x},${it.y + it.height}" fill="${escapeXml(
              fill
            )}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round" />`
          );
        } else if (it.shapeType === 'diamond') {
          parts.push(
            `<polygon points="${it.x + it.width / 2},${it.y} ${it.x + it.width},${it.y + it.height / 2} ${it.x + it.width / 2},${it.y + it.height} ${it.x},${it.y + it.height / 2}" fill="${escapeXml(
              fill
            )}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round" />`
          );
        } else {
          parts.push(
            `<rect x="${it.x}" y="${it.y}" width="${it.width}" height="${it.height}" rx="10" fill="${escapeXml(
              fill
            )}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" />`
          );
        }
      } else if (it.kind === 'sticky') {
        parts.push(
          `<rect x="${it.x}" y="${it.y}" width="${it.width}" height="${it.height}" rx="8" fill="${escapeXml(
            it.fillColor || '#FEF08A'
          )}" stroke="${escapeXml(it.strokeColor || '#EAB308')}" stroke-width="1.5" />`
        );
      }

      if (it.text) {
        const lines = it.text
          .split('\n')
          .flatMap((l) => wrapLines(l, Math.max(12, Math.floor(it.width / (fs * 0.6))), 6))
          .slice(0, 7);
        const shapeFill = it.fillColor || (isDark ? '#1E293B' : '#FFFFFF');
        const textFill =
          it.kind === 'sticky'
            ? '#0F172A'
            : it.kind === 'shape'
              ? shapeFill === 'transparent'
                ? isDark
                  ? '#F8FAFC'
                  : '#0F172A'
                : getContrastText(shapeFill)
              : it.strokeColor || (isDark ? '#F8FAFC' : '#0F172A');
        const lineH = fs * 1.375;
        const centerY =
          it.kind === 'shape' && it.shapeType === 'triangle'
            ? it.y + it.height * 0.63
            : it.y + it.height / 2;
        const startY = centerY - ((lines.length - 1) * lineH) / 2;
        lines.forEach((line, idx) => {
          parts.push(
            `<text x="${it.x + it.width / 2}" y="${(startY + idx * lineH).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family='${escapeXml(
              fontFam
            )}' font-size="${fs}" font-weight="500" fill="${textFill}">${escapeXml(line)}</text>`
          );
        });
      }

      if (rot) {
        parts.push('</g>');
      }
    }

    // Ink strokes
    for (const st of wb.strokes) {
      const d = buildStrokeSvgPath(st.points);
      if (!d) continue;
      parts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(st.color)}" stroke-width="${st.width}" stroke-linecap="round" stroke-linejoin="round" opacity="${st.opacity}" />`
      );
    }

    // Curve-bound text labels (<defs> paths + <textPath>)
    const curveDefs: string[] = [];
    const curveTexts: string[] = [];
    for (const it of wb.items) {
      if (it.kind !== 'text' || !it.pathBinding || !it.text?.trim()) continue;
      const guide = resolveItemCurveGuide(it.pathBinding, curveGuides);
      if (!guide) continue;
      const pid = `exp_tp_${it.id}`;
      curveDefs.push(`<path id="${escapeXml(pid)}" d="${guide.svgPathD}" />`);
      const fontFam = getEffectiveFontFamily(it.fontFamily || 'Plus Jakarta Sans', settings);
      const fs = it.fontSize || 16;
      const textFill = isDark ? '#F8FAFC' : '#0F172A';
      const startPct = computeTextPathStartOffsetPct(guide, it.pathBinding.offsetRatio);
      const lines = it.text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      const lineH = Math.round(fs * 1.28);
      const baseDy = it.pathBinding.dy;
      lines.forEach((line, idx) => {
        const lineDy =
          baseDy >= 0 ? baseDy + idx * lineH : baseDy - (lines.length - 1 - idx) * lineH;
        curveTexts.push(
          `<text dy="${lineDy}" font-family='${escapeXml(
            fontFam
          )}' font-size="${fs}" font-weight="600" fill="${textFill}"><textPath href="#${escapeXml(
            pid
          )}" startOffset="${startPct.toFixed(2)}%" text-anchor="middle">${escapeXml(
            line
          )}</textPath></text>`
        );
      });
    }
    if (curveDefs.length > 0) {
      parts.push(`<defs>${curveDefs.join('')}</defs>${curveTexts.join('')}`);
    }
  } else if (project.activeView === 'kanban') {
    // 2. TASK BOARD EXPORT (Bubble Canvas / Categories)
    const tb = ensureTaskBoardData(project);
    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;
    const fontFam = getEffectiveFontFamily('Plus Jakarta Sans', settings);

    for (const cat of tb.categories) {
      minX = Math.min(minX, cat.canvasPos.x - cat.canvasRadius - 20);
      maxX = Math.max(maxX, cat.canvasPos.x + cat.canvasRadius + 20);
      minY = Math.min(minY, cat.canvasPos.y - cat.canvasRadius - 48);
      maxY = Math.max(maxY, cat.canvasPos.y + cat.canvasRadius + 24);

      parts.push(
        `<circle cx="${cat.canvasPos.x}" cy="${cat.canvasPos.y}" r="${cat.canvasRadius}" fill="${escapeXml(
          cat.color
        )}" fill-opacity="0.10" stroke="${escapeXml(cat.color)}" stroke-width="2.5" />`
      );
      parts.push(
        `<text x="${cat.canvasPos.x}" y="${cat.canvasPos.y - cat.canvasRadius - 18}" text-anchor="middle" font-family='${escapeXml(
          fontFam
        )}' font-size="16" font-weight="700" fill="${isDark ? '#F8FAFC' : '#0F172A'}">${escapeXml(
          cat.title
        )}</text>`
      );

      const catTasks = tb.tasks.filter((t) => t.categoryId === cat.id);
      catTasks.forEach((task, idx) => {
        const off = task.canvasOffset ?? {
          x: Math.cos((idx / Math.max(1, catTasks.length)) * Math.PI * 2) * 75,
          y: Math.sin((idx / Math.max(1, catTasks.length)) * Math.PI * 2) * 75,
        };
        const bx = cat.canvasPos.x + off.x;
        const by = cat.canvasPos.y + off.y;
        const r = 44;
        const circ = 2 * Math.PI * (r - 4);
        const dashOffset = circ * (1 - task.progress / 100);
        const ringColor = task.progress >= 100 ? '#059669' : cat.color;

        parts.push(
          `<circle cx="${bx}" cy="${by}" r="${r}" fill="${isDark ? '#0F172A' : '#FFFFFF'}" stroke="${
            isDark ? '#334155' : '#E2E8F0'
          }" stroke-width="2" />`
        );
        parts.push(
          `<circle cx="${bx}" cy="${by}" r="${r - 4}" fill="none" stroke="${ringColor}" stroke-width="4" stroke-dasharray="${circ.toFixed(
            1
          )}" stroke-dashoffset="${dashOffset.toFixed(1)}" transform="rotate(-90 ${bx} ${by})" />`
        );
        const lines = wrapLines(task.title, 13, 2);
        lines.forEach((ln, li) => {
          parts.push(
            `<text x="${bx}" y="${by - 2 + li * 13}" text-anchor="middle" font-family='${escapeXml(
              fontFam
            )}' font-size="11" font-weight="600" fill="${isDark ? '#F8FAFC' : '#0F172A'}">${escapeXml(
              ln
            )}</text>`
          );
        });
        parts.push(
          `<text x="${bx}" y="${by + 25}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" fill="${ringColor}">${task.progress}%</text>`
        );
      });
    }
    if (!Number.isFinite(minX)) {
      minX = -320;
      maxX = 320;
      minY = -200;
      maxY = 200;
    }
  } else if (project.activeView === 'radial') {
    // 3. RADIAL MAP EXPORT
    const { rootRadius, sectors } = computeRadialLayout(project.nodes, project.rootId);
    const maxR =
      Object.values(sectors).reduce((m, s) => Math.max(m, s.outerRadius), rootRadius) + 32;
    minX = -maxR;
    maxX = maxR;
    minY = -maxR;
    maxY = maxR;

    for (const sec of Object.values(sectors)) {
      if (sec.depth === 0) continue;
      const node = project.nodes[sec.id];
      if (!node) continue;
      const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, settings.paletteId);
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
      parts.push(
        `<path d="${d}" fill="${fillHex}" stroke="${isDark ? '#0F172A' : '#FFFFFF'}" stroke-width="2" />`
      );
      if (node.progress > 0) {
        const padA = Math.min(0.025, (sec.endAngle - sec.startAngle) * 0.12);
        const span = Math.max(0.01, sec.endAngle - sec.startAngle - padA * 2);
        const progD = describeArcPath(
          sec.outerRadius - 6,
          sec.startAngle + padA,
          sec.startAngle + padA + (span * node.progress) / 100
        );
        parts.push(
          `<path d="${progD}" fill="none" stroke="${
            textColor === '#FFFFFF' ? '#FFFFFF' : '#0F172A'
          }" stroke-width="4" stroke-linecap="round" />`
        );
      }
      const fontFam = getEffectiveFontFamily(node.font, settings);
      const lines = wrapLines(`${node.icon ? `${node.icon} ` : ''}${node.text}`, 14, 2);
      lines.forEach((ln, li) => {
        parts.push(
          `<text x="${sec.cx.toFixed(1)}" y="${(sec.cy - (lines.length - 1) * 7 + li * 14).toFixed(
            1
          )}" text-anchor="middle" dominant-baseline="central" font-family='${escapeXml(
            fontFam
          )}' font-size="${Math.min(13, Math.max(10, node.fontSize - 1))}" font-weight="600" fill="${textColor}">${escapeXml(
            ln
          )}</text>`
        );
      });
    }

    const root = project.nodes[project.rootId];
    if (root) {
      const rootFill = isDark ? '#F8FAFC' : '#0F172A';
      const rootText = isDark ? '#0F172A' : '#FFFFFF';
      parts.push(`<circle cx="0" cy="0" r="${rootRadius}" fill="${rootFill}" />`);
      const fontFam = getEffectiveFontFamily(root.font, settings);
      const lines = wrapLines(`${root.icon ? `${root.icon} ` : ''}${root.text}`, 14, 2);
      lines.forEach((ln, li) => {
        parts.push(
          `<text x="0" y="${(-((lines.length - 1) * 9) + li * 18).toFixed(
            1
          )}" text-anchor="middle" dominant-baseline="central" font-family='${escapeXml(
            fontFam
          )}' font-size="15" font-weight="700" fill="${rootText}">${escapeXml(ln)}</text>`
        );
      });
    }
  } else {
    // 4. ORGANIC / SPEED / CAPTURE MIND MAP EXPORT
    const view = project.activeView === 'speed' ? 'speed' : project.activeView === 'capture' ? 'capture' : 'organic';
    const layout =
      view === 'speed'
        ? computeSpeedLayout(project.nodes, project.rootId)
        : view === 'capture'
          ? computeCaptureLayout(project.nodes, project.rootId)
          : computeOrganicLayout(project.nodes, project.rootId);

    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;

    for (const pos of Object.values(layout)) {
      minX = Math.min(minX, pos.x - pos.width / 2 - 20);
      maxX = Math.max(maxX, pos.x + pos.width / 2 + 20);
      minY = Math.min(minY, pos.y - pos.height / 2 - 20);
      maxY = Math.max(maxY, pos.y + pos.height / 2 + 20);
    }

    // Edges
    for (const pos of Object.values(layout)) {
      const node = project.nodes[pos.id];
      if (!node?.parentId) continue;
      const parentPos = layout[node.parentId];
      if (!parentPos) continue;
      const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, settings.paletteId);

      if (view === 'organic') {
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
        const d = buildTaperedOrganicBranchPath(startPt, endPt, pos.depth);
        parts.push(`<path d="${d}" fill="${color}" opacity="0.92" />`);
      } else if (view === 'speed') {
        const x1 = parentPos.x + parentPos.width / 2;
        const y1 = parentPos.y;
        const x2 = pos.x - pos.width / 2;
        const y2 = pos.y;
        const midX = x1 + (x2 - x1) * 0.52;
        parts.push(
          `<path d="M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${
            pos.depth === 1 ? 2.6 : 2
          }" stroke-linecap="round" opacity="0.88" />`
        );
      } else {
        parts.push(
          `<line x1="${parentPos.x}" y1="${parentPos.y}" x2="${pos.x}" y2="${pos.y}" stroke="${color}" stroke-width="2" opacity="0.35" />`
        );
      }
    }

    // Custom links in Capture Map
    if (view === 'capture') {
      for (const lnk of project.customLinks) {
        const s = layout[lnk.sourceId];
        const t = layout[lnk.targetId];
        if (!s || !t) continue;
        const mx = (s.x + t.x) / 2;
        const my = (s.y + t.y) / 2 - 28;
        parts.push(
          `<path d="M ${s.x} ${s.y} Q ${mx} ${my} ${t.x} ${t.y}" fill="none" stroke="${escapeXml(
            lnk.color || '#2563EB'
          )}" stroke-width="2.6" stroke-dasharray="7 5" />`
        );
      }
    }

    // Nodes
    for (const pos of Object.values(layout)) {
      const node = project.nodes[pos.id];
      if (!node) continue;
      const isRoot = node.id === project.rootId;
      const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, settings.paletteId);
      const fontFam = getEffectiveFontFamily(node.font, settings);

      if (view === 'capture') {
        const r = pos.width / 2;
        const fill = isRoot ? (isDark ? '#F8FAFC' : '#0F172A') : isDark ? color : tintHex(color, 0.12);
        const textCol = isRoot ? (isDark ? '#0F172A' : '#FFFFFF') : getContrastText(fill);
        parts.push(
          `<circle cx="${pos.x}" cy="${pos.y}" r="${r}" fill="${fill}" stroke="${
            isRoot ? 'none' : color
          }" stroke-width="2" />`
        );
        const lines = wrapLines(`${node.icon ? `${node.icon} ` : ''}${node.text}`, 14, 3);
        lines.forEach((ln, li) => {
          parts.push(
            `<text x="${pos.x}" y="${(pos.y - (lines.length - 1) * 8 + li * 16).toFixed(
              1
            )}" text-anchor="middle" dominant-baseline="central" font-family='${escapeXml(
              fontFam
            )}' font-size="${Math.min(15, Math.max(11, node.fontSize - 1))}" font-weight="600" fill="${textCol}">${escapeXml(
              ln
            )}</text>`
          );
        });
        continue;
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
      const rx = node.shape === 'pill' ? pos.height / 2 : node.shape === 'rounded' ? 12 : 16;

      if (node.shape === 'underline' && view === 'organic' && !isRoot) {
        parts.push(
          `<line x1="${pos.x - pos.width / 2 + 6}" y1="${pos.y + pos.height / 2 - 2}" x2="${
            pos.x + pos.width / 2 - 6
          }" y2="${pos.y + pos.height / 2 - 2}" stroke="${color}" stroke-width="3.5" stroke-linecap="round" />`
        );
      } else if (node.shape === 'ellipse') {
        parts.push(
          `<ellipse cx="${pos.x}" cy="${pos.y}" rx="${pos.width / 2 + 4}" ry="${
            pos.height / 2 + 2
          }" fill="${fillBg}" stroke="${color}" stroke-width="${isRoot || pos.depth === 1 ? 0 : 2}" />`
        );
      } else {
        parts.push(
          `<rect x="${pos.x - pos.width / 2}" y="${pos.y - pos.height / 2}" width="${
            pos.width
          }" height="${pos.height}" rx="${rx}" fill="${fillBg}" stroke="${
            isRoot ? 'none' : color
          }" stroke-width="${pos.depth === 1 ? 0 : 1.8}" />`
        );
      }

      const lines = wrapLines(`${node.icon ? `${node.icon} ` : ''}${node.text}`, 24, 2);
      lines.forEach((ln, li) => {
        parts.push(
          `<text x="${pos.x}" y="${(pos.y - (lines.length - 1) * 9 + li * 18).toFixed(
            1
          )}" text-anchor="middle" dominant-baseline="central" font-family='${escapeXml(
            fontFam
          )}' font-size="${node.fontSize}" font-weight="${
            isRoot || pos.depth === 1 ? 600 : 500
          }" fill="${textCol}">${escapeXml(ln)}</text>`
        );
      });
    }

    // Freehand strokes on mindmap
    for (const s of project.strokes) {
      const d = buildStrokeSvgPath(s.points);
      if (!d) continue;
      for (const p of s.points) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      parts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(s.color)}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" />`
      );
    }

    if (!Number.isFinite(minX)) {
      minX = -320;
      maxX = 320;
      minY = -200;
      maxY = 200;
    }
  }

  const pad = 64;
  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad);
  const width = Math.max(640, Math.ceil(maxX - minX + pad * 2));
  const height = Math.max(420, Math.ceil(maxY - minY + pad * 2));

  const svgString = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${vbX} ${vbY} ${width} ${height}">
  <rect x="${vbX}" y="${vbY}" width="${width}" height="${height}" fill="${bg}" />
  ${parts.join('\n  ')}
</svg>`;

  return { svgString, width, height };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Rasterizes the standalone SVG at 2x resolution onto an offscreen canvas and returns PNG dataUrl + Blob.
 */
async function rasterizeExportSvgToPng2x(
  project: Project,
  settings: AppSettings
): Promise<{ dataUrl: string; blob: Blob; pixelWidth: number; pixelHeight: number }> {
  const { svgString, width, height } = buildStandaloneExportSvg(project, settings);
  const maxDim = 4096;
  const rawScale = 2;
  const scale = Math.min(rawScale, maxDim / Math.max(width, height));
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Impossibile rasterizzare il file SVG in PNG.'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contesto Canvas 2D non disponibile.');

    ctx.fillStyle = getExportBackground(settings);
    ctx.fillRect(0, 0, pixelWidth, pixelHeight);
    ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);

    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Errore generazione PNG.'))), 'image/png', 1.0);
    });
    return { dataUrl, blob, pixelWidth, pixelHeight };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function exportProjectAsSvg(project: Project, settings: AppSettings): void {
  const { svgString } = buildStandaloneExportSvg(project, settings);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, `${slugifyTitle(project.title)}.svg`);
}

export async function exportProjectAsPng2x(
  project: Project,
  settings: AppSettings
): Promise<void> {
  const { blob } = await rasterizeExportSvgToPng2x(project, settings);
  triggerBlobDownload(blob, `${slugifyTitle(project.title)}-2x.png`);
}

export function buildFullProjectMarkdown(project: Project): string {
  if (project.activeView === 'whiteboard' && project.whiteboard) {
    const lines: string[] = [`# ${project.title}`, '', '## Contenuti della Lavagna', ''];
    for (const item of project.whiteboard.items) {
      if (item.text?.trim()) {
        const label =
          item.kind === 'sticky'
            ? 'Post-it'
            : item.kind === 'shape'
              ? 'Forma'
              : 'Testo';
        lines.push(`- **${label}**: ${item.text.trim().replace(/\n+/g, ' / ')}`);
      }
    }
    return lines.join('\n').trim() + '\n';
  }

  if (project.activeView === 'kanban') {
    const tb = ensureTaskBoardData(project);
    const lines: string[] = [`# ${project.title}`, ''];
    for (const cat of [...tb.categories].sort((a, b) => a.order - b.order)) {
      lines.push(`## ${cat.title}`, '');
      const tasks = tb.tasks
        .filter((t) => t.categoryId === cat.id)
        .sort((a, b) => a.order - b.order);
      for (const task of tasks) {
        const mark = task.progress >= 100 ? 'x' : ' ';
        const prio = PRIORITY_META[task.priority].label;
        lines.push(
          `- [${mark}] **${task.title}** (${task.progress}% · Priorità ${prio} · Scadenza ${task.dueDate})`
        );
        if (task.notes.trim()) {
          lines.push(`  > ${task.notes.trim().replace(/\n+/g, ' ')}`);
        }
        for (const chk of task.checklist) {
          lines.push(`  - [${chk.done ? 'x' : ' '}] ${chk.text}`);
        }
      }
      lines.push('');
    }
    return lines.join('\n').trim() + '\n';
  }

  return convertProjectToStructuredMarkdown(project);
}

export function exportProjectAsMarkdown(project: Project): void {
  const md = buildFullProjectMarkdown(project);
  downloadTextFile(`${slugifyTitle(project.title)}.md`, md, 'text/markdown;charset=utf-8');
}

export async function exportProjectAsPdfA4(
  project: Project,
  settings: AppSettings,
  orientation: 'portrait' | 'landscape',
  includeNotesPage: boolean
): Promise<void> {
  const { dataUrl, pixelWidth, pixelHeight } = await rasterizeExportSvgToPng2x(
    project,
    settings
  );

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;

  // Clean header on A4 page 1
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(project.title, margin, margin + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const dateLabel = new Intl.DateTimeFormat('it-IT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  doc.text(`Synapsi · Esportato il ${dateLabel}`, pageW - margin, margin + 4, {
    align: 'right',
  });

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, margin + 7, pageW - margin, margin + 7);

  // Fit 2x rasterized image cleanly inside remaining A4 area
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - 14;
  const imgRatio = pixelWidth / pixelHeight;
  const boxRatio = availW / availH;

  let drawW = availW;
  let drawH = availW / imgRatio;
  if (imgRatio < boxRatio) {
    drawH = availH;
    drawW = availH * imgRatio;
  }

  const drawX = margin + (availW - drawW) / 2;
  const drawY = margin + 11 + (availH - drawH) / 2;

  doc.addImage(dataUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');

  // Optional structured notes & outline page
  if (includeNotesPage) {
    const mdText = buildFullProjectMarkdown(project)
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/\*\*(.*?)\*\*/g, '$1');
    const wrapped = doc.splitTextToSize(mdText, pageW - margin * 2) as string[];

    doc.addPage('a4', orientation);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`${project.title} — Struttura e Note`, margin, margin + 4);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, margin + 7, pageW - margin, margin + 7);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);

    let y = margin + 14;
    const lineH = 5.2;
    for (const line of wrapped) {
      if (y > pageH - margin) {
        doc.addPage('a4', orientation);
        y = margin + 8;
      }
      doc.text(line, margin, y);
      y += lineH;
    }
  }

  const orientTag = orientation === 'portrait' ? 'verticale' : 'orizzontale';
  doc.save(`${slugifyTitle(project.title)}-A4-${orientTag}.pdf`);
}
