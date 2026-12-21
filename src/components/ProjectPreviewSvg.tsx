import React, { useMemo } from 'react';
import { PaletteId, Project } from '../types/mindmap';
import {
  computeCaptureLayout,
  computeOrganicLayout,
  computeRadialLayout,
  computeSpeedLayout,
  describeAnnularSector,
} from '../utils/layoutEngine';
import { getNodeEffectiveColor } from '../utils/palette';

interface ProjectPreviewSvgProps {
  project: Project;
  paletteId: PaletteId;
}

export const ProjectPreviewSvg: React.FC<ProjectPreviewSvgProps> = ({ project, paletteId }) => {
  const preview = useMemo(() => {
    const view = project.activeView;

    if (project.type === 'pdf_form' || view === 'pdf_form') {
      return { kind: 'pdf_form' as const, pdf: project.pdfForm };
    }

    if (view === 'whiteboard' && project.whiteboard) {
      return { kind: 'whiteboard' as const, wb: project.whiteboard };
    }

    if (view === 'radial') {
      const { rootRadius, sectors } = computeRadialLayout(project.nodes, project.rootId);
      const maxR = Object.values(sectors).reduce((m, s) => Math.max(m, s.outerRadius), rootRadius) + 28;
      return { kind: 'radial' as const, sectors, rootRadius, maxR };
    }

    if (view === 'kanban') {
      if (project.taskBoard && project.taskBoard.categories.length > 0) {
        return { kind: 'taskboard' as const, tb: project.taskBoard };
      }
      const items = Object.values(project.nodes).filter((n) => n.id !== project.rootId);
      const todo = items.filter((n) => n.progress === 0).slice(0, 4);
      const doing = items.filter((n) => n.progress > 0 && n.progress < 100).slice(0, 4);
      const done = items.filter((n) => n.progress >= 100).slice(0, 4);
      return { kind: 'kanban' as const, cols: [todo, doing, done] };
    }

    const layout =
      view === 'speed'
        ? computeSpeedLayout(project.nodes, project.rootId)
        : view === 'capture'
          ? computeCaptureLayout(project.nodes, project.rootId)
          : computeOrganicLayout(project.nodes, project.rootId);

    const pts = Object.values(layout);
    if (pts.length === 0) {
      return { kind: 'graph' as const, layout, viewBox: '-200 -120 400 240', isCapture: view === 'capture' };
    }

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
    const pad = 70;
    const w = Math.max(360, maxX - minX + pad * 2);
    const h = Math.max(220, maxY - minY + pad * 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    return {
      kind: 'graph' as const,
      layout,
      viewBox: `${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`,
      isCapture: view === 'capture',
    };
  }, [project]);

  if (preview.kind === 'pdf_form') {
    const thumb = preview.pdf?.firstPageThumb;
    if (thumb) {
      return (
        <div className="w-full h-full flex items-center justify-center p-1">
          <div className="relative h-full aspect-[1/1.38] rounded-md overflow-hidden bg-white shadow-xs ring-1 ring-slate-200 dark:ring-slate-700">
            <img
              src={thumb}
              alt={preview.pdf?.fileName || project.title}
              className="w-full h-full object-cover object-top"
            />
          </div>
        </div>
      );
    }

    return (
      <svg viewBox="0 0 280 156" className="w-full h-full">
        <rect
          x={84}
          y={12}
          width={112}
          height={132}
          rx={8}
          className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700"
          strokeWidth={1.6}
        />
        <rect x={98} y={26} width={58} height={6} rx={3} fill="#2563EB" opacity={0.85} />
        <rect x={98} y={40} width={84} height={4} rx={2} className="fill-slate-200 dark:fill-slate-700" />
        <rect x={98} y={50} width={72} height={4} rx={2} className="fill-slate-200 dark:fill-slate-700" />
        {/* Checkbox & line */}
        <rect x={98} y={64} width={11} height={11} rx={2.5} fill="#EEF2FF" stroke="#4F46E5" strokeWidth={1.5} />
        <path d="M 100.5 69.5 L 103 72 L 107 67" fill="none" stroke="#4F46E5" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <rect x={115} y={67.5} width={64} height={4} rx={2} className="fill-slate-200 dark:fill-slate-700" />
        {/* Input answer box */}
        <rect x={98} y={84} width={84} height={16} rx={3} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={1} strokeDasharray="3 2" />
        <rect x={103} y={90} width={44} height={3.5} rx={1.5} fill="#64748B" opacity={0.7} />
        {/* Graphical signature stroke */}
        <line x1={124} y1={131} x2={182} y2={131} stroke="#CBD5E1" strokeWidth={1} />
        <path
          d="M 128 126 C 134 114, 141 116, 140 126 C 145 117, 152 128, 158 121 C 164 115, 169 125, 178 122"
          fill="none"
          stroke="#1D4ED8"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (preview.kind === 'whiteboard') {
    const wb = preview.wb;
    let minX = -320;
    let maxX = 320;
    let minY = -180;
    let maxY = 180;
    if (wb.items.length > 0) {
      minX = Infinity;
      maxX = -Infinity;
      minY = Infinity;
      maxY = -Infinity;
      for (const it of wb.items) {
        minX = Math.min(minX, it.x);
        maxX = Math.max(maxX, it.x + it.width);
        minY = Math.min(minY, it.y);
        maxY = Math.max(maxY, it.y + it.height);
      }
      minX -= 60;
      maxX += 60;
      minY -= 50;
      maxY += 50;
    }
    const w = Math.max(420, maxX - minX);
    const h = Math.max(240, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const itemById = Object.fromEntries(wb.items.map((i) => [i.id, i]));

    return (
      <svg
        viewBox={`${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`}
        className="w-full h-full"
      >
        {wb.connectors.map((c) => {
          const s = itemById[c.sourceId];
          const t = itemById[c.targetId];
          if (!s || !t) return null;
          return (
            <line
              key={c.id}
              x1={s.x + s.width / 2}
              y1={s.y + s.height / 2}
              x2={t.x + t.width / 2}
              y2={t.y + t.height / 2}
              stroke={c.color || '#2563EB'}
              strokeWidth={4}
              strokeDasharray={c.dashed ? '10 7' : undefined}
              opacity={0.7}
            />
          );
        })}
        {wb.items.map((it) => {
          if (it.kind === 'line' && it.lineStart && it.lineEnd) {
            return (
              <line
                key={it.id}
                x1={it.lineStart.x}
                y1={it.lineStart.y}
                x2={it.lineEnd.x}
                y2={it.lineEnd.y}
                stroke={it.strokeColor || '#0F172A'}
                strokeWidth={5}
              />
            );
          }
          if (it.kind === 'shape' && it.shapeType === 'ellipse') {
            return (
              <ellipse
                key={it.id}
                cx={it.x + it.width / 2}
                cy={it.y + it.height / 2}
                rx={it.width / 2}
                ry={it.height / 2}
                fill={it.fillColor || '#FFFFFF'}
                stroke={it.strokeColor || '#2563EB'}
                strokeWidth={5}
              />
            );
          }
          if (it.kind === 'shape' && it.shapeType === 'triangle') {
            return (
              <polygon
                key={it.id}
                points={`${it.x + it.width / 2},${it.y} ${it.x + it.width},${it.y + it.height} ${it.x},${it.y + it.height}`}
                fill={it.fillColor || '#FFFFFF'}
                stroke={it.strokeColor || '#2563EB'}
                strokeWidth={5}
              />
            );
          }
          return (
            <rect
              key={it.id}
              x={it.x}
              y={it.y}
              width={it.width}
              height={it.height}
              rx={12}
              fill={it.kind === 'sticky' ? it.fillColor || '#FEF08A' : it.fillColor || '#FFFFFF'}
              stroke={it.strokeColor || '#CBD5E1'}
              strokeWidth={4}
            />
          );
        })}
      </svg>
    );
  }

  if (preview.kind === 'taskboard') {
    const { tb } = preview;
    const cats = [...tb.categories].sort((a, b) => a.order - b.order).slice(0, 3);

    if (tb.activeSubView === 'gantt') {
      const rows = tb.tasks.slice(0, 6);
      return (
        <svg viewBox="0 0 280 156" className="w-full h-full">
          <line x1={148} y1={12} x2={148} y2={146} stroke="#E11D48" strokeWidth={1.5} strokeDasharray="3 3" />
          {rows.map((t, idx) => {
            const cat = tb.categories.find((c) => c.id === t.categoryId);
            const color = cat?.color ?? '#2563EB';
            const y = 22 + idx * 20;
            const x = 24 + ((idx * 31) % 95);
            const w = t.isMilestone ? 10 : 62 + ((idx * 17) % 58);
            return (
              <g key={t.id}>
                <line x1={12} y1={y + 12} x2={268} y2={y + 12} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth={0.7} />
                {t.isMilestone ? (
                  <rect x={x} y={y} width={10} height={10} rx={2} fill="#D97706" transform={`rotate(45 ${x + 5} ${y + 5})`} />
                ) : (
                  <>
                    <rect x={x} y={y} width={w} height={10} rx={4} fill={color} opacity={0.25} />
                    <rect x={x} y={y} width={Math.max(8, (w * t.progress) / 100)} height={10} rx={4} fill={color} opacity={0.9} />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      );
    }

    if (tb.activeSubView === 'canvas') {
      return (
        <svg viewBox="0 0 280 156" className="w-full h-full">
          {cats.map((cat, idx) => {
            const cx = 54 + idx * 86;
            const cy = idx === 1 ? 82 : 74;
            const catTasks = tb.tasks.filter((t) => t.categoryId === cat.id).slice(0, 3);
            return (
              <g key={cat.id}>
                <circle cx={cx} cy={cy} r={38} fill={cat.color} fillOpacity={0.11} stroke={cat.color} strokeWidth={1.8} />
                {catTasks.map((t, ti) => {
                  const angle = -Math.PI / 2 + (ti / Math.max(1, catTasks.length)) * Math.PI * 2;
                  const bx = cx + (catTasks.length === 1 ? 0 : Math.cos(angle) * 16);
                  const by = cy + (catTasks.length === 1 ? 0 : Math.sin(angle) * 15);
                  return (
                    <circle
                      key={t.id}
                      cx={bx}
                      cy={by}
                      r={10}
                      className="fill-white dark:fill-slate-900"
                      stroke={t.progress >= 100 ? '#059669' : cat.color}
                      strokeWidth={2}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      );
    }

    return (
      <svg viewBox="0 0 280 156" className="w-full h-full">
        {cats.map((cat, colIdx) => {
          const x = 14 + colIdx * 88;
          const colTasks = tb.tasks.filter((t) => t.categoryId === cat.id).slice(0, 4);
          return (
            <g key={cat.id}>
              <rect
                x={x}
                y={14}
                width={76}
                height={128}
                rx={8}
                className="fill-slate-100/90 dark:fill-slate-800/70"
              />
              <rect x={x + 8} y={22} width={40} height={5} rx={2.5} fill={cat.color} opacity={0.85} />
              {colTasks.map((task, rowIdx) => (
                <g key={task.id} transform={`translate(${x + 7}, ${35 + rowIdx * 25})`}>
                  <rect
                    width={62}
                    height={19}
                    rx={5}
                    className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700"
                    strokeWidth={1}
                  />
                  <rect x={5} y={6} width={36} height={3.5} rx={1.7} fill={cat.color} opacity={0.85} />
                  <rect
                    x={5}
                    y={12}
                    width={Math.max(8, (task.progress / 100) * 52)}
                    height={2.5}
                    rx={1.2}
                    fill={task.progress >= 100 ? '#059669' : cat.color}
                    opacity={0.4}
                  />
                </g>
              ))}
            </g>
          );
        })}
      </svg>
    );
  }

  if (preview.kind === 'kanban') {
    return (
      <svg viewBox="0 0 280 156" className="w-full h-full">
        {preview.cols.map((col, colIdx) => {
          const x = 14 + colIdx * 88;
          return (
            <g key={colIdx}>
              <rect
                x={x}
                y={14}
                width={76}
                height={128}
                rx={8}
                className="fill-slate-100/90 dark:fill-slate-800/70"
              />
              <rect
                x={x + 8}
                y={22}
                width={38}
                height={5}
                rx={2.5}
                fill={colIdx === 0 ? '#64748B' : colIdx === 1 ? '#2563EB' : '#059669'}
                opacity={0.75}
              />
              {col.map((node, rowIdx) => {
                const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, paletteId);
                return (
                  <g key={node.id} transform={`translate(${x + 7}, ${35 + rowIdx * 25})`}>
                    <rect
                      width={62}
                      height={19}
                      rx={5}
                      className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700"
                      strokeWidth={1}
                    />
                    <rect x={5} y={6} width={34} height={3.5} rx={1.7} fill={color} opacity={0.85} />
                    <rect x={5} y={12} width={Math.max(8, (node.progress / 100) * 52)} height={2.5} rx={1.2} fill={color} opacity={0.35} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    );
  }

  if (preview.kind === 'radial') {
    const r = preview.maxR;
    return (
      <svg viewBox={`${-r} ${-r * 0.72} ${r * 2} ${r * 1.44}`} className="w-full h-full">
        {Object.values(preview.sectors).map((sec) => {
          const color = getNodeEffectiveColor(sec.id, project.nodes, project.rootId, paletteId);
          if (sec.depth === 0) {
            return (
              <circle
                key={sec.id}
                cx={0}
                cy={0}
                r={sec.outerRadius * 0.92}
                className="fill-slate-800 dark:fill-slate-200"
              />
            );
          }
          const d = describeAnnularSector(sec.innerRadius, sec.outerRadius, sec.startAngle, sec.endAngle, 0.02);
          return (
            <path
              key={sec.id}
              d={d}
              fill={color}
              opacity={sec.depth === 1 ? 0.88 : 0.56}
            />
          );
        })}
      </svg>
    );
  }

  return (
    <svg viewBox={preview.viewBox} className="w-full h-full">
      {/* Edges */}
      {Object.values(preview.layout).map((pos) => {
        const node = project.nodes[pos.id];
        if (!node?.parentId) return null;
        const parentPos = preview.layout[node.parentId];
        if (!parentPos) return null;
        const color = getNodeEffectiveColor(node.id, project.nodes, project.rootId, paletteId);
        const mx = (parentPos.x + pos.x) / 2;
        return (
          <path
            key={`e_${node.id}`}
            d={`M ${parentPos.x} ${parentPos.y} C ${mx} ${parentPos.y}, ${mx} ${pos.y}, ${pos.x} ${pos.y}`}
            fill="none"
            stroke={color}
            strokeWidth={pos.depth === 1 ? 8 : 4.5}
            strokeLinecap="round"
            opacity={0.78}
          />
        );
      })}
      {/* Custom links */}
      {project.customLinks.map((lnk) => {
        const s = preview.layout[lnk.sourceId];
        const t = preview.layout[lnk.targetId];
        if (!s || !t) return null;
        return (
          <line
            key={lnk.id}
            x1={s.x}
            y1={s.y}
            x2={t.x}
            y2={t.y}
            stroke={lnk.color || '#64748B'}
            strokeWidth={4}
            strokeDasharray="10 8"
            opacity={0.7}
          />
        );
      })}
      {/* Nodes */}
      {Object.values(preview.layout).map((pos) => {
        const color = getNodeEffectiveColor(pos.id, project.nodes, project.rootId, paletteId);
        if (preview.isCapture) {
          return (
            <circle
              key={pos.id}
              cx={pos.x}
              cy={pos.y}
              r={pos.width / 2}
              fill={pos.depth === 0 ? '#1E293B' : color}
              opacity={pos.depth === 0 ? 0.95 : 0.88}
            />
          );
        }
        return (
          <rect
            key={pos.id}
            x={pos.x - pos.width / 2}
            y={pos.y - pos.height / 2}
            width={pos.width}
            height={pos.height}
            rx={pos.depth === 0 ? pos.height / 2 : 12}
            fill={pos.depth === 0 ? '#1E293B' : color}
            opacity={pos.depth === 0 ? 0.96 : pos.depth === 1 ? 0.92 : 0.72}
          />
        );
      })}
    </svg>
  );
};
