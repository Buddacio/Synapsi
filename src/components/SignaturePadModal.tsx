import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Type, Upload, X } from 'lucide-react';
import {
  cropCanvasToTransparentPng,
  processUploadedSignatureImage,
} from '../utils/pdfSignUtils';

interface SignaturePadModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (payload: { dataUrl: string; name: string; saveToLibrary: boolean }) => void;
}

type PadTab = 'draw' | 'type' | 'upload';

const INK_COLORS = [
  { color: '#1D4ED8', label: 'Blu inchiostro' },
  { color: '#0F172A', label: 'Nero' },
  { color: '#1E3A8A', label: 'Blu scuro' },
  { color: '#047857', label: 'Verde' },
];

const SCRIPT_STYLES = [
  { id: 'serif-italic', label: 'Elegante', font: 'italic 600 58px "Playfair Display", Georgia, serif' },
  { id: 'script', label: 'Calligrafica', font: 'italic 400 62px "Brush Script MT", "Segoe Script", cursive' },
  { id: 'modern', label: 'Essenziale', font: 'italic 500 52px "Plus Jakarta Sans", sans-serif' },
] as const;

export const SignaturePadModal: React.FC<SignaturePadModalProps> = ({
  open,
  onClose,
  onConfirm,
}) => {
  const [tab, setTab] = useState<PadTab>('draw');
  const [inkColor, setInkColor] = useState('#1D4ED8');
  const [penSize, setPenSize] = useState(3.2);
  const [sigName, setSigName] = useState('Firma personale');
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const [hasDrawing, setHasDrawing] = useState(false);

  // Type signature state
  const [typedText, setTypedText] = useState('');
  const [scriptStyleId, setScriptStyleId] = useState<(typeof SCRIPT_STYLES)[number]['id']>('serif-italic');

  // Upload signature state
  const [uploadedImg, setUploadedImg] = useState<HTMLImageElement | null>(null);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [bgThreshold, setBgThreshold] = useState(222);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Array<{ color: string; size: number; pts: Array<{ x: number; y: number; p: number }> }>>([]);
  const drawingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const stroke of strokesRef.current) {
      if (stroke.pts.length < 2) {
        if (stroke.pts.length === 1) {
          ctx.fillStyle = stroke.color;
          ctx.beginPath();
          ctx.arc(stroke.pts[0].x, stroke.pts[0].y, stroke.size * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.strokeStyle = stroke.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < stroke.pts.length; i++) {
        const prev = stroke.pts[i - 1];
        const curr = stroke.pts[i];
        const pressure = Math.max(0.45, Math.min(1.4, (prev.p + curr.p) * 0.95));
        ctx.beginPath();
        ctx.lineWidth = stroke.size * pressure;
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    strokesRef.current = [];
    setHasDrawing(false);
    setUploadedImg(null);
    setUploadedPreviewUrl(null);
    setTypedText('');
    setTab('draw');
  }, [open]);

  useEffect(() => {
    if (!uploadedImg) {
      setUploadedPreviewUrl(null);
      return;
    }
    const processed = processUploadedSignatureImage(uploadedImg, removeWhiteBg, bgThreshold);
    setUploadedPreviewUrl(processed);
  }, [uploadedImg, removeWhiteBg, bgThreshold]);

  if (!open) return null;

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      p: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.65,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    strokesRef.current.push({
      color: inkColor,
      size: penSize * 2,
      pts: [pt],
    });
    setHasDrawing(true);
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const current = strokesRef.current[strokesRef.current.length - 1];
    if (!current) return;
    const pt = getCanvasPoint(e);
    const prev = current.pts[current.pts.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.5) return;
    current.pts.push(pt);
    redrawCanvas();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleClearCanvas = () => {
    strokesRef.current = [];
    setHasDrawing(false);
    redrawCanvas();
  };

  const handleUploadChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setUploadedImg(img);
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = () => {
    let finalDataUrl: string | null = null;

    if (tab === 'draw') {
      if (!canvasRef.current || !hasDrawing) return;
      finalDataUrl = cropCanvasToTransparentPng(canvasRef.current, 14);
    } else if (tab === 'type') {
      const clean = typedText.trim();
      if (!clean) return;
      const off = document.createElement('canvas');
      off.width = 1100;
      off.height = 240;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      const style = SCRIPT_STYLES.find((s) => s.id === scriptStyleId) ?? SCRIPT_STYLES[0];
      ctx.font = style.font;
      ctx.fillStyle = inkColor;
      ctx.textBaseline = 'middle';
      ctx.fillText(clean, 32, 120);
      finalDataUrl = cropCanvasToTransparentPng(off, 14);
    } else if (tab === 'upload') {
      finalDataUrl = uploadedPreviewUrl;
    }

    if (!finalDataUrl) return;
    onConfirm({
      dataUrl: finalDataUrl,
      name: sigName.trim() || (tab === 'type' && typedText.trim() ? typedText.trim() : 'Firma'),
      saveToLibrary,
    });
    onClose();
  };

  const canConfirm =
    (tab === 'draw' && hasDrawing) ||
    (tab === 'type' && typedText.trim().length > 0) ||
    (tab === 'upload' && Boolean(uploadedPreviewUrl));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Crea Firma Grafica
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Disegna con penna o mouse, digita in stile calligrafico oppure carica una scansione.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(
              [
                { id: 'draw', label: 'Disegna', icon: PenTool },
                { id: 'type', label: 'Digita', icon: Type },
                { id: 'upload', label: 'Carica immagine', icon: Upload },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`py-2 px-3 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {tab === 'draw' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Inchiostro
                  </span>
                  {INK_COLORS.map((c) => (
                    <button
                      key={c.color}
                      type="button"
                      onClick={() => setInkColor(c.color)}
                      title={c.label}
                      className={`w-5 h-5 rounded-full border border-slate-300 dark:border-slate-600 transition-transform hover:scale-110 ${
                        inkColor === c.color ? 'ring-2 ring-offset-2 ring-blue-600' : ''
                      }`}
                      style={{ backgroundColor: c.color }}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-xs text-slate-500 dark:text-slate-400">Tratto</label>
                  <input
                    type="range"
                    min={1.6}
                    max={6}
                    step={0.4}
                    value={penSize}
                    onChange={(e) => setPenSize(Number(e.target.value))}
                    className="w-20 accent-blue-600"
                  />
                  <button
                    type="button"
                    onClick={handleClearCanvas}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Pulisci
                  </button>
                </div>
              </div>

              <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-white overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={1040}
                  height={380}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="w-full h-48 touch-none cursor-crosshair block"
                />
                <div className="pointer-events-none absolute inset-x-8 bottom-9 border-b border-dashed border-slate-300" />
                {!hasDrawing && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                    Firma qui con mouse, trackpad o stilo digitale
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  autoFocus
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder="Scrivi Nome e Cognome..."
                  className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
                />
                <div className="flex items-center gap-1.5">
                  {INK_COLORS.map((c) => (
                    <button
                      key={c.color}
                      type="button"
                      onClick={() => setInkColor(c.color)}
                      title={c.label}
                      className={`w-5 h-5 rounded-full border border-slate-300 dark:border-slate-600 ${
                        inkColor === c.color ? 'ring-2 ring-offset-2 ring-blue-600' : ''
                      }`}
                      style={{ backgroundColor: c.color }}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {SCRIPT_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setScriptStyleId(st.id)}
                    className={`p-3 rounded-lg border text-center transition-colors ${
                      scriptStyleId === st.id
                        ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      {st.label}
                    </div>
                    <div
                      className="text-xl truncate"
                      style={{
                        color: inkColor,
                        fontStyle: 'italic',
                        fontFamily:
                          st.id === 'serif-italic'
                            ? '"Playfair Display", Georgia, serif'
                            : st.id === 'script'
                              ? '"Brush Script MT", "Segoe Script", cursive'
                              : '"Plus Jakarta Sans", sans-serif',
                      }}
                    >
                      {typedText.trim() || 'Mario Rossi'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-6 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 transition-colors flex flex-col items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
              >
                <Upload className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <span>Carica una foto o scansione della tua firma (PNG, JPG, WEBP)</span>
              </button>

              {uploadedPreviewUrl && (
                <div className="space-y-2.5">
                  <div className="h-32 rounded-xl border border-slate-200 dark:border-slate-700 bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#ffffff_0%_50%)] bg-[length:16px_16px] flex items-center justify-center p-4">
                    <img
                      src={uploadedPreviewUrl}
                      alt="Anteprima firma caricata"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={removeWhiteBg}
                        onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                        className="rounded accent-blue-600"
                      />
                      Rimuovi sfondo bianco automaticamente
                    </label>
                    {removeWhiteBg && (
                      <div className="flex items-center gap-2">
                        <span className="text-slate-500">Sensibilità</span>
                        <input
                          type="range"
                          min={160}
                          max={248}
                          value={bgThreshold}
                          onChange={(e) => setBgThreshold(Number(e.target.value))}
                          className="w-24 accent-blue-600"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Save Options */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={sigName}
              onChange={(e) => setSigName(e.target.value)}
              placeholder="Nome etichetta firma"
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 w-48"
            />
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToLibrary}
                onChange={(e) => setSaveToLibrary(e.target.checked)}
                className="rounded accent-blue-600"
              />
              Salva nella libreria firme per riutilizzarla
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
          >
            Annulla
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleSubmit}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-45 disabled:pointer-events-none transition-colors flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            Usa questa firma
          </button>
        </div>
      </div>
    </div>
  );
};
