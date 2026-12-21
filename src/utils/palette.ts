import { MindNode, PaletteId } from '../types/mindmap';

export const BRANCH_PALETTES: Record<PaletteId, { name: string; colors: string[] }> = {
  ayoa: {
    name: 'Organica Vivida',
    colors: [
      '#2563EB', // Blu Cobalto
      '#0D9488', // Verde Ottanio
      '#D97706', // Ambra Calda
      '#E11D48', // Cremisi
      '#7C3AED', // Viola Ametista
      '#059669', // Smeraldo
      '#EA580C', // Arancio Bruciato
      '#0284C7', // Azzurro Oceano
    ],
  },
  botanical: {
    name: 'Botanica Naturale',
    colors: [
      '#15803D',
      '#0F766E',
      '#B45309',
      '#9F1239',
      '#4338CA',
      '#4D7C0F',
      '#C2410C',
      '#0369A1',
    ],
  },
  studio: {
    name: 'Studio Editoriale',
    colors: [
      '#1D4ED8',
      '#334155',
      '#0F766E',
      '#B91C1C',
      '#6D28D9',
      '#A16207',
      '#0E7490',
      '#BE185D',
    ],
  },
};

export const INSPECTOR_SWATCHES = [
  '#2563EB',
  '#0284C7',
  '#0D9488',
  '#059669',
  '#65A30D',
  '#D97706',
  '#EA580C',
  '#DC2626',
  '#E11D48',
  '#9333EA',
  '#7C3AED',
  '#475569',
];

export const EMOJI_CATEGORIES: { label: string; items: string[] }[] = [
  {
    label: 'Idee & Strategia',
    items: ['💡', '🎯', '🚀', '🧭', '⚡', '🔥', '🧠', '✨', '📌', '🔑', '🧩', '🌟'],
  },
  {
    label: 'Lavoro & Attività',
    items: ['📋', '✅', '📅', '⏱️', '📊', '📈', '🗂️', '💼', '🛠️', '⚙️', '📝', '🔍'],
  },
  {
    label: 'Creatività & Media',
    items: ['🎨', '✏️', '📐', '📸', '🎬', '🎵', '📚', '💬', '🌐', '💻', '🧪', '🌱'],
  },
  {
    label: 'Priorità & Stati',
    items: ['🔴', '🟠', '🟡', '🟢', '🔵', '⚠️', '💎', '🏆', '❤️', '👍', '🎉', '🔒'],
  },
];

/**
 * Returns the effective color of a node:
 * - If node has an explicit color, returns it.
 * - If root, returns a slate-indigo anchor color.
 * - Otherwise inherits from its level-1 ancestor (branch auto-coloring).
 */
export function getNodeEffectiveColor(
  nodeId: string,
  nodes: Record<string, MindNode>,
  rootId: string,
  paletteId: PaletteId = 'ayoa'
): string {
  const node = nodes[nodeId];
  if (!node) return '#2563EB';
  if (node.color) return node.color;
  if (node.id === rootId || node.parentId === null) return '#1E293B';

  const palette = BRANCH_PALETTES[paletteId]?.colors ?? BRANCH_PALETTES.ayoa.colors;

  // Walk up to find the direct child of root
  let curr: MindNode | undefined = node;
  let guard = 0;
  while (curr && curr.parentId && curr.parentId !== rootId && guard < 40) {
    const parent: MindNode | undefined = nodes[curr.parentId];
    if (parent?.color && parent.id !== rootId) {
      return parent.color;
    }
    curr = parent;
    guard++;
  }

  if (!curr) return palette[0];
  if (curr.color) return curr.color;

  // Determine index among root's children sorted by order
  const rootChildren = Object.values(nodes)
    .filter((n) => n.parentId === rootId)
    .sort((a, b) => a.order - b.order);

  const idx = rootChildren.findIndex((c) => c.id === curr!.id);
  return palette[(idx >= 0 ? idx : 0) % palette.length];
}

/**
 * Returns '#FFFFFF' or '#0F172A' depending on luminance of hex color.
 */
export function getContrastText(hex: string): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return '#FFFFFF';
  const r = parseInt(cleaned.substring(0, 2), 16) / 255;
  const g = parseInt(cleaned.substring(2, 4), 16) / 255;
  const b = parseInt(cleaned.substring(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.62 ? '#0F172A' : '#FFFFFF';
}

/**
 * Lightens a hex color by blending with white (factor 0..1)
 */
export function tintHex(hex: string, factor: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return '#EFF6FF';
  const r = parseInt(cleaned.substring(0, 2), 16);
  const g = parseInt(cleaned.substring(2, 4), 16);
  const b = parseInt(cleaned.substring(4, 6), 16);
  const nr = Math.round(r + (255 - r) * factor);
  const ng = Math.round(g + (255 - g) * factor);
  const nb = Math.round(b + (255 - b) * factor);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

/**
 * Compress an uploaded image file into a local Data URL suitable for IndexedDB + JSON backup.
 */
export function compressImageToDataUrl(file: File, maxDim = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossibile leggere il file immagine.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato immagine non valido.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
