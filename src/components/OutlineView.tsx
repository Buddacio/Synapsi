import React, { useMemo, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  IndentDecrease,
  IndentIncrease,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { MindNode, PaletteId, Project } from '../types/mindmap';
import { getChildren } from '../utils/layoutEngine';
import { getNodeEffectiveColor } from '../utils/palette';

interface OutlineViewProps {
  project: Project;
  paletteId: PaletteId;
  selectedNodeId: string | null;
  aiBusyNodeId: string | null;
  compact?: boolean;
  onSelectNode: (id: string) => void;
  onUpdateNode: (id: string, patch: Partial<MindNode>, commitHistory?: boolean) => void;
  onAddChild: (parentId: string, text?: string) => string;
  onAddSibling: (nodeId: string) => string | null;
  onDeleteNode: (nodeId: string) => void;
  onMoveNodeOrder: (nodeId: string, direction: -1 | 1) => void;
  onIndentNode: (nodeId: string) => void;
  onOutdentNode: (nodeId: string) => void;
  onOpenAiMenu: (nodeId: string, anchor: { x: number; y: number }) => void;
  onOpenDocumentModal: () => void;
}

interface FlatRow {
  node: MindNode;
  depth: number;
  hasChildren: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canIndent: boolean;
  canOutdent: boolean;
}

export const OutlineView: React.FC<OutlineViewProps> = ({
  project,
  paletteId,
  selectedNodeId,
  aiBusyNodeId,
  compact = false,
  onSelectNode,
  onUpdateNode,
  onAddChild,
  onAddSibling,
  onDeleteNode,
  onMoveNodeOrder,
  onIndentNode,
  onOutdentNode,
  onOpenAiMenu,
  onOpenDocumentModal,
}) => {
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const rows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    const walk = (nodeId: string, depth: number) => {
      const node = project.nodes[nodeId];
      if (!node) return;
      const kids = getChildren(project.nodes, nodeId);
      const siblings = node.parentId ? getChildren(project.nodes, node.parentId) : [node];
      const idx = siblings.findIndex((s) => s.id === node.id);

      out.push({
        node,
        depth,
        hasChildren: kids.length > 0,
        canMoveUp: node.parentId !== null && idx > 0,
        canMoveDown: node.parentId !== null && idx < siblings.length - 1,
        canIndent: node.parentId !== null && idx > 0,
        canOutdent: node.parentId !== null && node.parentId !== project.rootId,
      });

      if (!node.collapsed) {
        for (const kid of kids) {
          walk(kid.id, depth + 1);
        }
      }
    };
    walk(project.rootId, 0);
    return out;
  }, [project.nodes, project.rootId]);

  const focusNodeInput = (id: string | null) => {
    if (!id) return;
    requestAnimationFrame(() => {
      const el = inputRefs.current[id];
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const totalNodes = Object.keys(project.nodes).length;

  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900 overflow-hidden">
      {/* Outline Header */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-slate-900">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5">
            <h2
              className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Outline Gerarchico
            </h2>
            <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
              {totalNodes} nodi
            </span>
          </div>
          {!compact && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Invio = fratello · Tab / Shift+Tab = rientro · Alt+↑/↓ = riordina · Sincronizzato in
              tempo reale con la mappa
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenDocumentModal}
          className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <FileText className="w-3.5 h-3.5" />
          Converti in Documento
        </button>
      </div>

      {/* Tree Rows */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className={compact ? 'space-y-0.5' : 'max-w-3xl mx-auto space-y-1'}>
          {rows.map((row, rowIndex) => {
            const { node, depth } = row;
            const isRoot = node.id === project.rootId;
            const isSelected = selectedNodeId === node.id;
            const isBusy = aiBusyNodeId === node.id;
            const branchColor = getNodeEffectiveColor(
              node.id,
              project.nodes,
              project.rootId,
              paletteId
            );

            return (
              <div
                key={node.id}
                onClick={() => onSelectNode(node.id)}
                className={`group rounded-lg transition-colors ${
                  isSelected
                    ? 'bg-blue-50/75 dark:bg-blue-950/35 ring-1 ring-blue-600/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
                style={{ paddingLeft: `${depth * 24 + 8}px`, paddingRight: '8px' }}
              >
                <div className="flex items-center gap-1.5 py-1.5">
                  {/* Collapse / Expand chevron */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (row.hasChildren) {
                        onUpdateNode(node.id, { collapsed: !node.collapsed }, false);
                      }
                    }}
                    className={`w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors ${
                      row.hasChildren
                        ? 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700'
                        : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {node.collapsed ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Branch color dot / Completion checkbox */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateNode(
                        node.id,
                        { progress: node.progress >= 100 ? 0 : 100 },
                        true
                      );
                    }}
                    className="w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors"
                    style={{
                      borderColor: node.progress >= 100 ? '#059669' : branchColor,
                      backgroundColor: node.progress >= 100 ? '#059669' : 'transparent',
                    }}
                    title={`Completamento: ${node.progress}% (clicca per alternare)`}
                  >
                    {node.progress >= 100 ? (
                      <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />
                    ) : (
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: branchColor }}
                      />
                    )}
                  </button>

                  {node.icon && <span className="text-sm leading-none shrink-0">{node.icon}</span>}

                  {/* Live editable node title */}
                  <input
                    ref={(el) => {
                      inputRefs.current[node.id] = el;
                    }}
                    type="text"
                    value={node.text}
                    onFocus={() => onSelectNode(node.id)}
                    onChange={(e) => onUpdateNode(node.id, { text: e.target.value }, false)}
                    onBlur={() =>
                      onUpdateNode(node.id, { text: node.text.trim() || 'Nodo' }, true)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const newId = isRoot
                          ? onAddChild(node.id, 'Nuovo ramo')
                          : onAddSibling(node.id);
                        if (newId) {
                          onSelectNode(newId);
                          focusNodeInput(newId);
                        }
                      } else if (e.key === 'Tab' && !e.shiftKey) {
                        e.preventDefault();
                        if (row.canIndent) {
                          onIndentNode(node.id);
                          focusNodeInput(node.id);
                        }
                      } else if (e.key === 'Tab' && e.shiftKey) {
                        e.preventDefault();
                        if (row.canOutdent) {
                          onOutdentNode(node.id);
                          focusNodeInput(node.id);
                        }
                      } else if (e.altKey && e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (row.canMoveUp) onMoveNodeOrder(node.id, -1);
                      } else if (e.altKey && e.key === 'ArrowDown') {
                        e.preventDefault();
                        if (row.canMoveDown) onMoveNodeOrder(node.id, 1);
                      } else if (e.key === 'ArrowUp' && !e.altKey) {
                        if (rowIndex > 0) {
                          e.preventDefault();
                          const prevId = rows[rowIndex - 1].node.id;
                          onSelectNode(prevId);
                          focusNodeInput(prevId);
                        }
                      } else if (e.key === 'ArrowDown' && !e.altKey) {
                        if (rowIndex < rows.length - 1) {
                          e.preventDefault();
                          const nextId = rows[rowIndex + 1].node.id;
                          onSelectNode(nextId);
                          focusNodeInput(nextId);
                        }
                      }
                    }}
                    className={`flex-1 min-w-0 bg-transparent focus:outline-none truncate ${
                      isRoot
                        ? 'text-base font-bold text-slate-900 dark:text-slate-100'
                        : depth === 1
                          ? 'text-sm font-semibold text-slate-900 dark:text-slate-100'
                          : 'text-[13px] font-medium text-slate-700 dark:text-slate-200'
                    } ${node.progress >= 100 ? 'line-through opacity-60' : ''}`}
                    style={isRoot ? { fontFamily: 'var(--font-display)' } : undefined}
                  />

                  {/* Subtle progress number if partially complete */}
                  {node.progress > 0 && node.progress < 100 && (
                    <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                      {node.progress}%
                    </span>
                  )}

                  {/* Row Hover / Selected Action Controls */}
                  <div
                    className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
                      isSelected || isBusy ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        onOpenAiMenu(node.id, { x: rect.left, y: rect.bottom + 4 });
                      }}
                      className={`p-1 rounded transition-colors ${
                        isBusy
                          ? 'text-blue-600 animate-pulse'
                          : 'text-blue-600 dark:text-blue-400 hover:bg-blue-100/70 dark:hover:bg-blue-950/60'
                      }`}
                      title="Menu AI su questo nodo"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const newId = onAddChild(node.id, 'Nuovo nodo');
                        onSelectNode(newId);
                        focusNodeInput(newId);
                      }}
                      className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                      title="Aggiungi sotto-ramo"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>

                    {!isRoot && (
                      <>
                        <button
                          type="button"
                          disabled={!row.canOutdent}
                          onClick={() => onOutdentNode(node.id)}
                          className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none"
                          title="Riduci rientro (Shift+Tab)"
                        >
                          <IndentDecrease className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!row.canIndent}
                          onClick={() => onIndentNode(node.id)}
                          className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none"
                          title="Aumenta rientro (Tab)"
                        >
                          <IndentIncrease className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!row.canMoveUp}
                          onClick={() => onMoveNodeOrder(node.id, -1)}
                          className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none"
                          title="Sposta su (Alt+↑)"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!row.canMoveDown}
                          onClick={() => onMoveNodeOrder(node.id, 1)}
                          className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none"
                          title="Sposta giù (Alt+↓)"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNode(node.id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title="Elimina nodo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Compact preview of node Markdown notes when present */}
                {node.notes.trim() && (
                  <div className="pl-11 pb-1.5 pr-4 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                    {node.notes.replace(/[#*_`>-]/g, '').trim()}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
