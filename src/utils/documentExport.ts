import { MapViewMode, MindNode, Project } from '../types/mindmap';
import { createDefaultWhiteboardData, createId, createNode } from '../db/storage';
import { getChildren } from './layoutEngine';

export interface AiTreeLeaf {
  text: string;
  notes?: string;
}

export interface AiTreeChild {
  text: string;
  notes?: string;
  children?: AiTreeLeaf[];
}

export interface AiTreeBranch {
  text: string;
  icon?: string;
  notes?: string;
  children?: AiTreeChild[];
}

export interface AiGeneratedTree {
  title: string;
  rootText: string;
  rootIcon?: string;
  rootNotes?: string;
  branches: AiTreeBranch[];
}

/**
 * Converts a Project's mind map hierarchy into a structured Markdown document (H1, H2, H3 + notes).
 */
export function convertProjectToStructuredMarkdown(project: Project): string {
  const root = project.nodes[project.rootId];
  if (!root) return `# ${project.title}\n`;

  const lines: string[] = [];

  const pushNotes = (notes: string, indent = '') => {
    const trimmed = notes.trim();
    if (!trimmed) return;
    for (const line of trimmed.split('\n')) {
      lines.push(indent ? `${indent}${line}` : line);
    }
    lines.push('');
  };

  // Root -> H1
  const rootPrefix = root.icon ? `${root.icon} ` : '';
  lines.push(`# ${rootPrefix}${root.text}`);
  lines.push('');
  pushNotes(root.notes);

  const walk = (parentId: string, depth: number) => {
    const kids = getChildren(project.nodes, parentId);
    for (const kid of kids) {
      const iconStr = kid.icon ? `${kid.icon} ` : '';
      const statusSuffix =
        kid.progress >= 100
          ? ' *(Completato)*'
          : kid.progress > 0
            ? ` *(${kid.progress}%)*`
            : '';

      if (depth === 1) {
        lines.push(`## ${iconStr}${kid.text}${statusSuffix}`);
        lines.push('');
        pushNotes(kid.notes);
      } else if (depth === 2) {
        lines.push(`### ${iconStr}${kid.text}${statusSuffix}`);
        lines.push('');
        pushNotes(kid.notes);
      } else {
        const indent = '  '.repeat(Math.max(0, depth - 3));
        const check = kid.progress >= 100 ? '[x] ' : '';
        lines.push(`${indent}- ${check}${iconStr}**${kid.text}**${statusSuffix}`);
        if (kid.notes.trim()) {
          const noteIndent = `${indent}  `;
          for (const nl of kid.notes.trim().split('\n')) {
            lines.push(`${noteIndent}${nl}`);
          }
        }
      }

      walk(kid.id, depth + 1);
      if (depth >= 3) {
        // Keep nested bullet blocks readable
      }
    }
  };

  walk(project.rootId, 1);

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/**
 * Converts a structured AI tree response into a full, editable local Synapsi Project.
 */
export function buildProjectFromAiTree(
  tree: AiGeneratedTree,
  options?: { initialView?: MapViewMode; description?: string }
): Project {
  const now = Date.now();
  const rootId = createId('node');
  const nodes: Record<string, MindNode> = {};

  nodes[rootId] = createNode({
    id: rootId,
    parentId: null,
    text: (tree.rootText || tree.title || 'Nuova Mappa').trim(),
    order: 0,
    shape: 'pill',
    font: 'Bricolage Grotesque',
    fontSize: 19,
    icon: tree.rootIcon || '🧠',
    notes: (tree.rootNotes || '').trim(),
  });

  (tree.branches || []).forEach((branch, bIdx) => {
    if (!branch?.text?.trim()) return;
    const branchId = createId('node');
    nodes[branchId] = createNode({
      id: branchId,
      parentId: rootId,
      text: branch.text.trim(),
      order: bIdx,
      icon: branch.icon || undefined,
      notes: (branch.notes || '').trim(),
    });

    (branch.children || []).forEach((child, cIdx) => {
      if (!child?.text?.trim()) return;
      const childId = createId('node');
      nodes[childId] = createNode({
        id: childId,
        parentId: branchId,
        text: child.text.trim(),
        order: cIdx,
        notes: (child.notes || '').trim(),
      });

      (child.children || []).forEach((leaf, lIdx) => {
        if (!leaf?.text?.trim()) return;
        const leafId = createId('node');
        nodes[leafId] = createNode({
          id: leafId,
          parentId: childId,
          text: leaf.text.trim(),
          order: lIdx,
          notes: (leaf.notes || '').trim(),
        });
      });
    });
  });

  return {
    id: createId('proj'),
    title: (tree.title || tree.rootText || 'Mappa AI').trim(),
    description: options?.description,
    type: 'mindmap',
    activeView: options?.initialView ?? 'organic',
    isFavorite: false,
    isTrashed: false,
    createdAt: now,
    updatedAt: now,
    rootId,
    nodes,
    customLinks: [],
    strokes: [],
    whiteboard: createDefaultWhiteboardData(),
  };
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
