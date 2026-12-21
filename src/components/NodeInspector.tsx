import React, { useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  FileText,
  GitBranchPlus,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Scale,
  Smile,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { AiNodeActionType } from './AiNodeContextMenu';
import { MapViewMode, MindNode, NodeFont, NodeShape, PaletteId, Project } from '../types/mindmap';
import {
  compressImageToDataUrl,
  EMOJI_CATEGORIES,
  getNodeEffectiveColor,
  INSPECTOR_SWATCHES,
} from '../utils/palette';
import { MarkdownView } from './MarkdownView';

interface NodeInspectorProps {
  node: MindNode | null;
  allNodes: Record<string, MindNode>;
  rootId: string;
  activeView: MapViewMode;
  paletteId: PaletteId;
  onUpdateNode: (nodeId: string, patch: Partial<MindNode>, commitHistory?: boolean) => void;
  onApplyColorToSubtree: (nodeId: string, color: string) => void;
  onAddChild: (parentId: string) => void;
  onAddSibling: (nodeId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onRunAiAction?: (nodeId: string, action: AiNodeActionType) => void;
  aiBusy?: boolean;
  allProjects?: Project[];
  onConvertToTask?: (nodeId: string) => void;
  onOpenLinkedTask?: (projectId: string, taskId: string) => void;
  onUnlinkLinkedTask?: (nodeId: string) => void;
  onClose: () => void;
}

const SHAPES: { id: NodeShape; label: string }[] = [
  { id: 'pill', label: 'Capsula' },
  { id: 'rounded', label: 'Rettangolo' },
  { id: 'ellipse', label: 'Ellisse' },
  { id: 'bubble', label: 'Bolla' },
  { id: 'diamond', label: 'Rombo' },
  { id: 'underline', label: 'Organica' },
];

const FONTS: { id: NodeFont; label: string }[] = [
  { id: 'Plus Jakarta Sans', label: 'Jakarta Sans' },
  { id: 'Bricolage Grotesque', label: 'Bricolage' },
  { id: 'DM Sans', label: 'DM Sans' },
  { id: 'Playfair Display', label: 'Playfair Serif' },
  { id: 'JetBrains Mono', label: 'JetBrains Mono' },
];

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  node,
  allNodes,
  rootId,
  activeView,
  paletteId,
  onUpdateNode,
  onApplyColorToSubtree,
  onAddChild,
  onAddSibling,
  onDuplicateNode,
  onDeleteNode,
  onRunAiAction,
  aiBusy = false,
  allProjects = [],
  onConvertToTask,
  onOpenLinkedTask,
  onUnlinkLinkedTask,
  onClose,
}) => {
  const [notesMode, setNotesMode] = useState<'edit' | 'preview'>('edit');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [emojiCatIdx, setEmojiCatIdx] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!node) {
    return (
      <aside className="w-80 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
        <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ispettore Nodo
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Chiudi ispettore"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <Layers className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-3" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Nessun nodo selezionato
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Fai clic su un nodo della mappa per personalizzare colore, forma, tipografia, icone,
            immagini, note Markdown e avanzamento.
          </p>
        </div>
      </aside>
    );
  }

  const isRoot = node.id === rootId;
  const effectiveColor = getNodeEffectiveColor(node.id, allNodes, rootId, paletteId);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await compressImageToDataUrl(file, 520);
      onUpdateNode(node.id, { image: dataUrl }, true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Errore caricamento immagine.');
    } finally {
      e.target.value = '';
    }
  };

  const handleToggleMarkdownCheckbox = (lineIdx: number) => {
    const lines = node.notes.split('\n');
    const line = lines[lineIdx];
    if (!line) return;
    if (/^(\s*-\s*)\[ \]/.test(line)) {
      lines[lineIdx] = line.replace(/^(\s*-\s*)\[ \]/, '$1[x]');
    } else if (/^(\s*-\s*)\[[xX]\]/.test(line)) {
      lines[lineIdx] = line.replace(/^(\s*-\s*)\[[xX]\]/, '$1[ ]');
    }
    onUpdateNode(node.id, { notes: lines.join('\n') }, true);
  };

  return (
    <aside className="w-[336px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-3 h-3 rounded-sm shrink-0"
            style={{ backgroundColor: effectiveColor }}
          />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {isRoot ? 'Nodo Centrale' : 'Ispettore Nodo'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          title="Chiudi ispettore"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Testo Nodo */}
        <div>
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            Testo del nodo
          </label>
          <input
            type="text"
            value={node.text}
            onChange={(e) => onUpdateNode(node.id, { text: e.target.value }, false)}
            onBlur={() => onUpdateNode(node.id, { text: node.text.trim() || 'Nodo' }, true)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
            placeholder="Titolo del nodo..."
          />
          {/* Quick Structural Actions */}
          <div className="grid grid-cols-2 gap-1.5 mt-2">
            <button
              type="button"
              onClick={() => onAddChild(node.id)}
              className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <GitBranchPlus className="w-3.5 h-3.5" />
              Aggiungi figlio
            </button>
            {!isRoot ? (
              <button
                type="button"
                onClick={() => onAddSibling(node.id)}
                className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Aggiungi fratello
              </button>
            ) : (
              <div className="flex items-center justify-center text-[11px] text-slate-400 dark:text-slate-500">
                Radice mappa
              </div>
            )}
          </div>
        </div>

        {/* Azioni AI Gemini sul nodo selezionato */}
        {onRunAiAction && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                AI sul nodo
              </label>
              {aiBusy && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => onRunAiAction(node.id, 'subbranches')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-blue-200/80 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-950/60 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <GitBranchPlus className="w-3.5 h-3.5 shrink-0" />
                Sotto-rami
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => onRunAiAction(node.id, 'critical_questions')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <HelpCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                Domande Critiche
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => onRunAiAction(node.id, 'pros_cons')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Scale className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                Pro / Contro
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => onRunAiAction(node.id, 'explain_notes')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                Spiega Note
              </button>
            </div>
          </div>
        )}

        {/* Collegamento Mappa <-> Task Board */}
        {(onConvertToTask || node.linkedTask) && (
          <div>
            {node.linkedTask ? (
              (() => {
                const targetBoard = allProjects.find(
                  (p) => p.id === node.linkedTask?.projectId && !p.isTrashed
                );
                return (
                  <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5" />
                        Sincronizzato con Task Board
                      </span>
                      {onUnlinkLinkedTask && (
                        <button
                          type="button"
                          onClick={() => onUnlinkLinkedTask(node.id)}
                          className="text-[11px] text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 inline-flex items-center gap-1"
                        >
                          <Unlink className="w-3 h-3" />
                          Scollega
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                      {targetBoard
                        ? `Board: ${targetBoard.title} · Titolo, note e avanzamento sincronizzati.`
                        : 'Titolo, note e avanzamento sincronizzati in tempo reale.'}
                    </p>
                    {targetBoard && onOpenLinkedTask && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenLinkedTask(node.linkedTask!.projectId, node.linkedTask!.taskId)
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Apri Task nella Board
                      </button>
                    )}
                  </div>
                );
              })()
            ) : (
              onConvertToTask && (
                <button
                  type="button"
                  onClick={() => onConvertToTask(node.id)}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 text-xs font-medium transition-colors"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Converti in Task (sincronizzato)
                </button>
              )
            )}
          </div>
        )}

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Avanzamento / Completamento 0-100% */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Completamento
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateNode(node.id, { progress: node.progress >= 100 ? 0 : 100 }, true)
                }
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                title="Segna come completato / da fare"
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                    node.progress >= 100
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                  }`}
                >
                  {node.progress >= 100 && <Check className="w-3 h-3" strokeWidth={3} />}
                </span>
                <span>{node.progress >= 100 ? 'Completato' : 'Segna 100%'}</span>
              </button>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 w-9 text-right">
                {node.progress}%
              </span>
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={node.progress}
            onChange={(e) => onUpdateNode(node.id, { progress: Number(e.target.value) }, false)}
            onMouseUp={(e) =>
              onUpdateNode(node.id, { progress: Number((e.target as HTMLInputElement).value) }, true)
            }
            className="w-full accent-blue-600 cursor-pointer"
          />

          <div className="grid grid-cols-5 gap-1 mt-1.5">
            {[0, 25, 50, 75, 100].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateNode(node.id, { progress: val }, true)}
                className={`py-1 text-[11px] font-mono tabular-nums rounded border transition-colors ${
                  node.progress === val
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 font-semibold'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {val}%
              </button>
            ))}
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Colore Ramo / Nodo */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Colore nodo e ramo
            </label>
            {node.color && (
              <button
                type="button"
                onClick={() => onUpdateNode(node.id, { color: undefined }, true)}
                className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                title="Ripristina colore automatico del ramo"
              >
                <RotateCcw className="w-3 h-3" />
                Auto
              </button>
            )}
          </div>
          <div className="grid grid-cols-6 gap-2">
            {INSPECTOR_SWATCHES.map((hex) => {
              const active = effectiveColor.toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateNode(node.id, { color: hex }, true)}
                  className={`h-7 rounded-md transition-transform hover:scale-105 flex items-center justify-center ${
                    active ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                  title={hex}
                >
                  {active && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 mt-2.5">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="color"
                value={effectiveColor}
                onChange={(e) => onUpdateNode(node.id, { color: e.target.value }, true)}
                className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent p-0"
              />
              <span>Personalizzato</span>
            </label>
            {!isRoot && (
              <button
                type="button"
                onClick={() => onApplyColorToSubtree(node.id, effectiveColor)}
                className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Applica ai figli
              </button>
            )}
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Forma, Font e Dimensione */}
        <div className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Forma
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {SHAPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onUpdateNode(node.id, { shape: s.id }, true)}
                  className={`px-2 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap ${
                    node.shape === s.id
                      ? 'bg-blue-600 text-white border-blue-600 font-medium'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Carattere tipografico
              </label>
              <select
                value={node.font}
                onChange={(e) =>
                  onUpdateNode(node.id, { font: e.target.value as NodeFont }, true)
                }
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              >
                {FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Dimensione testo
                </label>
                <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  {node.fontSize} px
                </span>
              </div>
              <input
                type="range"
                min={11}
                max={28}
                step={1}
                value={node.fontSize}
                onChange={(e) => onUpdateNode(node.id, { fontSize: Number(e.target.value) }, false)}
                onMouseUp={(e) =>
                  onUpdateNode(
                    node.id,
                    { fontSize: Number((e.target as HTMLInputElement).value) },
                    true
                  )
                }
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            {activeView === 'radial' && !isRoot && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Ampiezza spicchio radiale
                  </label>
                  <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {(node.radialWeight ?? 1).toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.0}
                  step={0.1}
                  value={node.radialWeight ?? 1}
                  onChange={(e) =>
                    onUpdateNode(node.id, { radialWeight: Number(e.target.value) }, false)
                  }
                  onMouseUp={(e) =>
                    onUpdateNode(
                      node.id,
                      { radialWeight: Number((e.target as HTMLInputElement).value) },
                      true
                    )
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            )}
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Icona / Emoji */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Icona / Emoji
            </label>
            <div className="flex items-center gap-2">
              {node.icon && (
                <button
                  type="button"
                  onClick={() => onUpdateNode(node.id, { icon: undefined }, true)}
                  className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
                >
                  Rimuovi
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                className="flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Smile className="w-3.5 h-3.5" />
                {showEmojiPicker ? 'Chiudi' : node.icon ? `Cambia (${node.icon})` : 'Scegli'}
              </button>
            </div>
          </div>

          {showEmojiPicker && (
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2">
              <div className="flex gap-1 overflow-x-auto pb-1">
                {EMOJI_CATEGORIES.map((cat, idx) => (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => setEmojiCatIdx(idx)}
                    className={`px-2 py-1 text-[11px] rounded whitespace-nowrap transition-colors ${
                      emojiCatIdx === idx
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cat.label.split(' ')[0]}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-6 gap-1">
                {EMOJI_CATEGORIES[emojiCatIdx].items.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onUpdateNode(node.id, { icon: emoji }, true);
                      setShowEmojiPicker(false);
                    }}
                    className={`h-8 rounded flex items-center justify-center text-base hover:bg-slate-200/80 dark:hover:bg-slate-800 transition-colors ${
                      node.icon === emoji ? 'bg-blue-100 dark:bg-blue-900/40' : ''
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Immagine del Nodo */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Immagine allegata
            </label>
            {node.image && (
              <button
                type="button"
                onClick={() => onUpdateNode(node.id, { image: undefined }, true)}
                className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
              >
                Rimuovi immagine
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />

          {node.image ? (
            <div className="space-y-2">
              <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <img
                  src={node.image}
                  alt={node.text}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-36 object-cover"
                />
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                Sostituisci immagine
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors"
            >
              <ImageIcon className="w-4 h-4" />
              Carica immagine dal dispositivo
            </button>
          )}
          {uploadError && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">{uploadError}</p>
          )}
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Note in Markdown */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Note in Markdown
            </label>
            <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setNotesMode('edit')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  notesMode === 'edit'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Modifica
              </button>
              <button
                type="button"
                onClick={() => setNotesMode('preview')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  notesMode === 'preview'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Anteprima
              </button>
            </div>
          </div>

          {notesMode === 'edit' ? (
            <textarea
              rows={6}
              value={node.notes}
              onChange={(e) => onUpdateNode(node.id, { notes: e.target.value }, false)}
              onBlur={() => onUpdateNode(node.id, { notes: node.notes }, true)}
              placeholder="# Titolo&#10;Scrivi appunti in **Markdown**, liste (`- voce`) o checklist (`- [ ] attività`)..."
              className="w-full px-3 py-2 text-xs font-mono leading-relaxed rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 resize-y"
            />
          ) : (
            <div className="min-h-[120px] p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/60">
              <MarkdownView
                content={node.notes}
                onToggleCheckbox={handleToggleMarkdownCheckbox}
              />
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      {!isRoot && (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => onDuplicateNode(node.id)}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
            Duplica ramo
          </button>
          <button
            type="button"
            onClick={() => onDeleteNode(node.id)}
            className="flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
            title="Elimina nodo (Canc)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Elimina
          </button>
        </div>
      )}
    </aside>
  );
};
