import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bold,
  Calendar,
  CaseUpper,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  FileSignature,
  FileText,
  FileUp,
  Loader2,
  Maximize2,
  Minus,
  MousePointer2,
  PanelRight,
  PenTool,
  Plus,
  ScanText,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import {
  PdfFieldKind,
  PdfFormData,
  PdfFormField,
  PdfInkStroke,
  SavedSignature,
} from '../types/mindmap';
import {
  createId,
  loadPdfBlobFromDb,
  savePdfBlobToDb,
} from '../db/storage';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  disposePdfDocument,
  exportCompiledPdf,
  extractPdfMetadataAndThumb,
  LoadedPdfDoc,
  loadPdfDocument,
  loadSavedSignatures,
  rasterizePdfInkStrokesForOcr,
  renderPdfPageForOcr,
  renderPdfPageToCanvas,
  saveSavedSignatures,
} from '../utils/pdfSignUtils';
import { SignaturePadModal } from './SignaturePadModal';

export interface PdfFormSignHandle {
  exportPdf: () => Promise<void>;
}

interface PdfFormSignWorkspaceProps {
  projectId: string;
  projectTitle: string;
  data: PdfFormData;
  onChangeData: (updater: (prev: PdfFormData) => PdfFormData, commitHistory?: boolean) => void;
  onRenameProject?: (nextTitle: string) => void;
}

type PdfTool = 'select' | 'text' | 'checkbox' | 'cross' | 'date' | 'signature' | 'pen';
type SidebarTab = 'fields' | 'ocr' | 'signatures';

const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB

const FIELD_COLORS = [
  { color: '#0F172A', label: 'Nero' },
  { color: '#1D4ED8', label: 'Blu inchiostro' },
  { color: '#047857', label: 'Verde' },
  { color: '#DC2626', label: 'Rosso' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getTodayItalian(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export const PdfFormSignWorkspace = forwardRef<PdfFormSignHandle, PdfFormSignWorkspaceProps>(
  ({ projectId, projectTitle, data, onChangeData, onRenameProject }, ref) => {
    const [loadingPdf, setLoadingPdf] = useState(true);
    const [pdfLoaded, setPdfLoaded] = useState(false);
    const [activePage, setActivePage] = useState(0);
    const [zoom, setZoom] = useState(1.1);
    const [tool, setTool] = useState<PdfTool>('select');
    const [inkColor, setInkColor] = useState('#1D4ED8');
    const [penWidth, setPenWidth] = useState(3);
    const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [sidebarTab, setSidebarTab] = useState<SidebarTab>('fields');
    const [isDraggingFile, setIsDraggingFile] = useState(false);

    // Signatures library
    const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>(() =>
      loadSavedSignatures()
    );
    const [activeSignatureId, setActiveSignatureId] = useState<string | null>(
      () => loadSavedSignatures()[0]?.id ?? null
    );
    const [signatureModalOpen, setSignatureModalOpen] = useState(false);
    const [pendingSignFieldId, setPendingSignFieldId] = useState<string | null>(null);
    const [pendingSignCoords, setPendingSignCoords] = useState<{ xPct: number; yPct: number } | null>(
      null
    );

    // Async operation states
    const [ocrBusy, setOcrBusy] = useState(false);
    const [inkOcrBusy, setInkOcrBusy] = useState(false);
    const [exportBusy, setExportBusy] = useState(false);
    const [aiAnsweringFieldId, setAiAnsweringFieldId] = useState<string | null>(null);
    const [copiedOcr, setCopiedOcr] = useState(false);
    const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

    // Live freehand drawing state
    const [liveStroke, setLiveStroke] = useState<PdfInkStroke | null>(null);
    const [pageRenderSize, setPageRenderSize] = useState<{ width: number; height: number }>({
      width: 654,
      height: 925,
    });

    const pdfDocRef = useRef<LoadedPdfDoc | null>(null);
    const pdfBytesRef = useRef<Uint8Array | null>(null);
    const pageCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const pageContainerRef = useRef<HTMLDivElement | null>(null);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const renderSeqRef = useRef(0);

    const dragRef = useRef<
      | { type: 'none' }
      | {
          type: 'moveField';
          fieldId: string;
          startClientX: number;
          startClientY: number;
          origX: number;
          origY: number;
          moved: boolean;
        }
      | {
          type: 'resizeField';
          fieldId: string;
          startClientX: number;
          startClientY: number;
          origW: number;
          origH: number;
          moved: boolean;
        }
      | {
          type: 'drawInk';
          stroke: PdfInkStroke;
        }
    >({ type: 'none' });

    const showToast = useCallback((kind: 'info' | 'error', text: string) => {
      setToast({ kind, text });
    }, []);

    useEffect(() => {
      if (!toast) return;
      const t = window.setTimeout(() => setToast(null), 4200);
      return () => window.clearTimeout(t);
    }, [toast]);

    // Load PDF binary from IndexedDB when opening a pdf_form project
    useEffect(() => {
      let cancelled = false;
      setLoadingPdf(true);
      setPdfLoaded(false);
      setActivePage(0);
      setSelectedFieldId(null);

      loadPdfBlobFromDb(projectId)
        .then(async (record) => {
          if (cancelled) return;
          if (!record || !record.dataBase64) {
            pdfDocRef.current = null;
            pdfBytesRef.current = null;
            setPdfLoaded(false);
            setLoadingPdf(false);
            return;
          }
          const bytes = base64ToUint8Array(record.dataBase64);
          const doc = await loadPdfDocument(bytes);
          if (cancelled) {
            disposePdfDocument(doc);
            return;
          }
          if (pdfDocRef.current) {
            disposePdfDocument(pdfDocRef.current);
          }
          pdfBytesRef.current = bytes;
          pdfDocRef.current = doc;
          setPdfLoaded(true);
          setLoadingPdf(false);
        })
        .catch((err) => {
          if (cancelled) return;
          console.error('Errore apertura PDF:', err);
          setLoadingPdf(false);
          showToast('error', 'Impossibile aprire il file PDF salvato. Ricaricalo dal computer.');
        });

      return () => {
        cancelled = true;
      };
    }, [projectId, showToast]);

    // Render active page onto canvas whenever pdfLoaded, activePage, or zoom changes
    useEffect(() => {
      const doc = pdfDocRef.current;
      const canvas = pageCanvasRef.current;
      if (!pdfLoaded || !doc || !canvas) return;

      const safePage = Math.max(0, Math.min(doc.numPages - 1, activePage));
      const seq = ++renderSeqRef.current;

      renderPdfPageToCanvas(doc, safePage, canvas, zoom)
        .then(({ cssWidth, cssHeight }) => {
          if (seq !== renderSeqRef.current) return;
          setPageRenderSize({ width: cssWidth, height: cssHeight });
        })
        .catch((err) => {
          if (seq !== renderSeqRef.current) return;
          console.error('Errore rendering pagina PDF:', err);
        });
    }, [pdfLoaded, activePage, zoom, data.fileName]);

    const handleFitWidth = useCallback(() => {
      const viewport = viewportRef.current;
      const dim = data.pageDimensions[activePage];
      if (!viewport || !dim || dim.width <= 0) return;
      const availW = Math.max(360, viewport.clientWidth - 72);
      const nextZoom = Math.max(0.55, Math.min(2.0, Number((availW / dim.width).toFixed(2))));
      setZoom(nextZoom);
    }, [activePage, data.pageDimensions]);

    // Fit width cleanly when a PDF first loads
    useEffect(() => {
      if (!pdfLoaded || data.pageDimensions.length === 0) return;
      const timer = window.setTimeout(() => handleFitWidth(), 60);
      return () => window.clearTimeout(timer);
    }, [pdfLoaded, data.fileName, handleFitWidth]);

    const handlePdfFileUpload = useCallback(
      async (file: File) => {
        if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
          showToast('error', 'Seleziona un file in formato PDF (.pdf).');
          return;
        }
        if (file.size > MAX_PDF_BYTES) {
          showToast('error', 'Il PDF supera il limite massimo di 25 MB.');
          return;
        }

        setLoadingPdf(true);
        try {
          const arrayBuffer = await file.arrayBuffer();
          const bytes = new Uint8Array(arrayBuffer);
          const doc = await loadPdfDocument(bytes);
          const meta = await extractPdfMetadataAndThumb(doc);
          const base64 = arrayBufferToBase64(arrayBuffer);

          await savePdfBlobToDb({
            projectId,
            fileName: file.name,
            dataBase64: base64,
            sizeBytes: file.size,
            updatedAt: Date.now(),
          });

          if (pdfDocRef.current) {
            disposePdfDocument(pdfDocRef.current);
          }
          pdfBytesRef.current = bytes;
          pdfDocRef.current = doc;

          onChangeData(
            () => ({
              fileName: file.name,
              fileSizeBytes: file.size,
              pageCount: meta.pageCount,
              pageDimensions: meta.pageDimensions,
              fields: [],
              strokes: [],
              ocrPages: {},
              firstPageThumb: meta.firstPageThumb,
            }),
            true
          );

          if (
            onRenameProject &&
            (!projectTitle ||
              projectTitle.startsWith('Nuova Compilazione') ||
              projectTitle === 'Nuovo Progetto')
          ) {
            const cleanTitle = file.name.replace(/\.pdf$/i, '').trim();
            if (cleanTitle) onRenameProject(cleanTitle);
          }

          setActivePage(0);
          setSelectedFieldId(null);
          setPdfLoaded(true);
          setLoadingPdf(false);
          showToast(
            'info',
            `PDF «${file.name}» caricato (${meta.pageCount} ${
              meta.pageCount === 1 ? 'pagina' : 'pagine'
            }). Attiva OCR o inizia a compilare.`
          );
        } catch (err) {
          console.error('Errore caricamento PDF:', err);
          setLoadingPdf(false);
          showToast(
            'error',
            err instanceof Error
              ? err.message
              : 'Impossibile leggere questo file PDF. Verifica che non sia danneggiato.'
          );
        }
      },
      [onChangeData, onRenameProject, projectId, projectTitle, showToast]
    );

    const handleExportPdf = useCallback(async () => {
      if (!pdfBytesRef.current || !pdfLoaded) {
        showToast('error', 'Carica prima un file PDF da esportare.');
        return;
      }
      setExportBusy(true);
      try {
        await exportCompiledPdf(pdfBytesRef.current, data, data.fileName || projectTitle);
        showToast('info', 'PDF compilato e firmato esportato con successo.');
      } catch (err) {
        console.error('Errore esportazione PDF:', err);
        showToast('error', 'Errore durante la generazione del PDF compilato.');
      } finally {
        setExportBusy(false);
      }
    }, [data, pdfLoaded, projectTitle, showToast]);

    useImperativeHandle(
      ref,
      () => ({
        exportPdf: handleExportPdf,
      }),
      [handleExportPdf]
    );

    const activeSignature = useMemo(
      () => savedSignatures.find((s) => s.id === activeSignatureId) ?? savedSignatures[0] ?? null,
      [savedSignatures, activeSignatureId]
    );

    const pageFields = useMemo(
      () => data.fields.filter((f) => f.pageIndex === activePage),
      [data.fields, activePage]
    );

    const pageStrokes = useMemo(
      () => data.strokes.filter((s) => s.pageIndex === activePage),
      [data.strokes, activePage]
    );

    const selectedField = useMemo(
      () => data.fields.find((f) => f.id === selectedFieldId) ?? null,
      [data.fields, selectedFieldId]
    );

    const currentOcr = data.ocrPages[activePage] ?? null;

    const updateField = useCallback(
      (fieldId: string, patch: Partial<PdfFormField>, commit = true) => {
        onChangeData(
          (prev) => ({
            ...prev,
            fields: prev.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
          }),
          commit
        );
      },
      [onChangeData]
    );

    const deleteField = useCallback(
      (fieldId: string) => {
        onChangeData(
          (prev) => ({
            ...prev,
            fields: prev.fields.filter((f) => f.id !== fieldId),
          }),
          true
        );
        setSelectedFieldId((curr) => (curr === fieldId ? null : curr));
      },
      [onChangeData]
    );

    const duplicateField = useCallback(
      (field: PdfFormField) => {
        const copy: PdfFormField = {
          ...field,
          id: createId('pfd'),
          xPct: Math.min(92, field.xPct + 2.5),
          yPct: Math.min(92, field.yPct + 2.5),
          fromOcr: false,
        };
        onChangeData((prev) => ({ ...prev, fields: [...prev.fields, copy] }), true);
        setSelectedFieldId(copy.id);
      },
      [onChangeData]
    );

    const placeSignatureAt = useCallback(
      (sigDataUrl: string, sigName: string, xPct: number, yPct: number, targetFieldId?: string | null) => {
        if (targetFieldId) {
          updateField(
            targetFieldId,
            {
              signatureDataUrl: sigDataUrl,
              value: sigName,
            },
            true
          );
          setSelectedFieldId(targetFieldId);
          setTool('select');
          return;
        }
        const newField: PdfFormField = {
          id: createId('pfd'),
          pageIndex: activePage,
          kind: 'signature',
          label: sigName || 'Firma grafica',
          value: sigName || 'Firmato',
          signatureDataUrl: sigDataUrl,
          xPct: Math.max(1, Math.min(72, xPct - 12)),
          yPct: Math.max(1, Math.min(88, yPct - 4)),
          wPct: 24,
          hPct: 8.5,
          fontSize: 12,
          color: inkColor,
        };
        onChangeData((prev) => ({ ...prev, fields: [...prev.fields, newField] }), true);
        setSelectedFieldId(newField.id);
        setTool('select');
      },
      [activePage, inkColor, onChangeData, updateField]
    );

    const handleConfirmSignatureModal = useCallback(
      ({ dataUrl, name, saveToLibrary }: { dataUrl: string; name: string; saveToLibrary: boolean }) => {
        if (saveToLibrary) {
          const nextSig: SavedSignature = {
            id: createId('sig'),
            name,
            dataUrl,
            createdAt: Date.now(),
          };
          setSavedSignatures((prev) => {
            const next = [nextSig, ...prev].slice(0, 12);
            saveSavedSignatures(next);
            return next;
          });
          setActiveSignatureId(nextSig.id);
        }

        if (pendingSignFieldId) {
          placeSignatureAt(dataUrl, name, 50, 75, pendingSignFieldId);
        } else if (pendingSignCoords) {
          placeSignatureAt(dataUrl, name, pendingSignCoords.xPct, pendingSignCoords.yPct, null);
        } else {
          placeSignatureAt(dataUrl, name, 68, 82, null);
        }

        setPendingSignFieldId(null);
        setPendingSignCoords(null);
      },
      [pendingSignCoords, pendingSignFieldId, placeSignatureAt]
    );

    // OCR + Automatic Question & Form Field Detection on Current Page
    const handleRunPageOcr = useCallback(async () => {
      const doc = pdfDocRef.current;
      if (!doc || ocrBusy) return;
      setOcrBusy(true);
      try {
        const { dataUrl, nativeText } = await renderPdfPageForOcr(doc, activePage);
        const res = await fetch('/api/ai/pdf-ocr-form', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: dataUrl,
            pageNumber: activePage + 1,
            pageTextHint: nativeText,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Errore durante l’analisi OCR della pagina.');
        }

        const detectedFields: PdfFormField[] = (
          Array.isArray(json.fields) ? json.fields : []
        ).map(
          (f: {
            label: string;
            questionContext?: string;
            kind: PdfFieldKind;
            xPct: number;
            yPct: number;
            wPct: number;
            hPct: number;
          }) => ({
            id: createId('pfd'),
            pageIndex: activePage,
            kind: f.kind || 'text',
            label: f.label || 'Campo',
            questionContext: f.questionContext || '',
            value: f.kind === 'date' ? getTodayItalian() : '',
            xPct: f.xPct,
            yPct: f.yPct,
            wPct: f.wPct,
            hPct: f.hPct,
            fontSize: f.kind === 'checkbox' ? 14 : 11,
            color: '#0F172A',
            fromOcr: true,
          })
        );

        onChangeData(
          (prev) => {
            // Keep manual fields AND any previously filled OCR fields; replace empty OCR fields on this page
            const keptFields = prev.fields.filter(
              (f) =>
                f.pageIndex !== activePage ||
                !f.fromOcr ||
                Boolean(f.value.trim()) ||
                Boolean(f.signatureDataUrl)
            );
            return {
              ...prev,
              fields: [...keptFields, ...detectedFields],
              ocrPages: {
                ...prev.ocrPages,
                [activePage]: {
                  pageIndex: activePage,
                  extractedText: typeof json.extractedText === 'string' ? json.extractedText : '',
                  detectedCount: detectedFields.length,
                  analyzedAt: Date.now(),
                },
              },
            };
          },
          true
        );

        setSidebarOpen(true);
        setSidebarTab('fields');
        if (detectedFields.length > 0) {
          setSelectedFieldId(detectedFields[0].id);
          showToast(
            'info',
            `OCR completato: rilevati ${detectedFields.length} campi/domande pronti da compilare.`
          );
        } else {
          showToast(
            'info',
            'OCR completato: testo estratto nel pannello laterale. Puoi aggiungere campi manualmente ovunque.'
          );
          setSidebarTab('ocr');
        }
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Errore durante il riconoscimento OCR.'
        );
      } finally {
        setOcrBusy(false);
      }
    }, [activePage, ocrBusy, onChangeData, showToast]);

    // Convert freehand handwritten pen strokes on current PDF page into typed text via /api/ink-to-text
    const handleConvertPageInkToText = useCallback(async () => {
      if (pageStrokes.length === 0 || inkOcrBusy) return;
      const dim = data.pageDimensions[activePage] ?? { width: 595, height: 842 };
      const raster = rasterizePdfInkStrokesForOcr(pageStrokes, dim.width, dim.height);
      if (!raster) return;

      setInkOcrBusy(true);
      try {
        const res = await fetch('/api/ink-to-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: raster.dataUrl }),
        });
        const json = await res.json();
        if (!res.ok || !json.text) {
          throw new Error(json.error || 'Impossibile riconoscere la scrittura a mano.');
        }

        const newField: PdfFormField = {
          id: createId('pfd'),
          pageIndex: activePage,
          kind: 'text',
          label: 'Testo da scrittura a mano',
          value: String(json.text).trim(),
          xPct: raster.boundsPct.xPct,
          yPct: raster.boundsPct.yPct,
          wPct: raster.boundsPct.wPct,
          hPct: raster.boundsPct.hPct,
          fontSize: 12,
          color: inkColor,
          uppercase: true,
        };

        onChangeData(
          (prev) => ({
            ...prev,
            strokes: prev.strokes.filter((s) => s.pageIndex !== activePage),
            fields: [...prev.fields, newField],
          }),
          true
        );
        setSelectedFieldId(newField.id);
        setTool('select');
        showToast('info', 'Scrittura a mano convertita in testo compilabile.');
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Errore OCR sulla scrittura a mano.'
        );
      } finally {
        setInkOcrBusy(false);
      }
    }, [activePage, data.pageDimensions, inkColor, inkOcrBusy, onChangeData, pageStrokes, showToast]);

    // AI Answer suggestion for a single detected question
    const handleSuggestAiAnswer = useCallback(
      async (field: PdfFormField) => {
        if (aiAnsweringFieldId) return;
        setAiAnsweringFieldId(field.id);
        try {
          const res = await fetch('/api/ai/pdf-answer-question', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              question: field.label,
              context: field.questionContext || '',
              pageOcrText: currentOcr?.extractedText || '',
              userHint: field.value.trim(),
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.answer) {
            throw new Error(json.error || 'Impossibile suggerire una risposta.');
          }
          updateField(field.id, { value: String(json.answer).trim() }, true);
          setSelectedFieldId(field.id);
          showToast('info', `Risposta inserita per «${field.label}». Puoi rifinirla liberamente.`);
        } catch (err) {
          showToast(
            'error',
            err instanceof Error ? err.message : 'Errore durante la compilazione AI.'
          );
        } finally {
          setAiAnsweringFieldId(null);
        }
      },
      [aiAnsweringFieldId, currentOcr?.extractedText, showToast, updateField]
    );

    // Coordinate conversion from pointer event to 0..100% inside the active PDF page
    const clientToPagePct = useCallback((clientX: number, clientY: number) => {
      const container = pageContainerRef.current;
      if (!container) return { xPct: 50, yPct: 50 };
      const rect = container.getBoundingClientRect();
      const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
      return { xPct, yPct };
    }, []);

    // Pointer handlers on the PDF overlay surface
    const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!pdfLoaded) return;
      const { xPct, yPct } = clientToPagePct(e.clientX, e.clientY);

      if (tool === 'pen') {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const stroke: PdfInkStroke = {
          id: createId('pst'),
          pageIndex: activePage,
          color: inkColor,
          width: penWidth,
          points: [{ xPct, yPct }],
        };
        dragRef.current = { type: 'drawInk', stroke };
        setLiveStroke(stroke);
        return;
      }

      if (tool === 'select') {
        setSelectedFieldId(null);
        return;
      }

      if (tool === 'signature') {
        if (activeSignature) {
          placeSignatureAt(activeSignature.dataUrl, activeSignature.name, xPct, yPct, null);
        } else {
          setPendingSignFieldId(null);
          setPendingSignCoords({ xPct, yPct });
          setSignatureModalOpen(true);
        }
        return;
      }

      if (tool === 'text' || tool === 'date') {
        const isDate = tool === 'date';
        const newField: PdfFormField = {
          id: createId('pfd'),
          pageIndex: activePage,
          kind: isDate ? 'date' : 'text',
          label: isDate ? 'Data' : 'Risposta / Testo',
          value: isDate ? getTodayItalian() : '',
          xPct: Math.max(1, Math.min(82, xPct - 2)),
          yPct: Math.max(1, Math.min(94, yPct - 1.6)),
          wPct: isDate ? 17 : 28,
          hPct: isDate ? 3.8 : 4.6,
          fontSize: 12,
          color: inkColor,
        };
        onChangeData((prev) => ({ ...prev, fields: [...prev.fields, newField] }), true);
        setSelectedFieldId(newField.id);
        setTool('select');
        return;
      }

      if (tool === 'checkbox' || tool === 'cross') {
        const newField: PdfFormField = {
          id: createId('pfd'),
          pageIndex: activePage,
          kind: tool,
          label: tool === 'checkbox' ? 'Spunta' : 'Croce',
          value: 'true',
          xPct: Math.max(0.5, Math.min(96, xPct - 1.5)),
          yPct: Math.max(0.5, Math.min(96, yPct - 1.3)),
          wPct: 3.2,
          hPct: 2.6,
          fontSize: 14,
          color: inkColor,
        };
        onChangeData((prev) => ({ ...prev, fields: [...prev.fields, newField] }), true);
        setSelectedFieldId(newField.id);
      }
    };

    const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (state.type === 'none') return;

      if (state.type === 'drawInk') {
        const { xPct, yPct } = clientToPagePct(e.clientX, e.clientY);
        const pts = state.stroke.points;
        const last = pts[pts.length - 1];
        if (last && Math.hypot(xPct - last.xPct, yPct - last.yPct) < 0.18) return;
        const nextStroke: PdfInkStroke = {
          ...state.stroke,
          points: [...pts, { xPct, yPct }],
        };
        state.stroke = nextStroke;
        setLiveStroke(nextStroke);
        return;
      }

      const container = pageContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const dxPct = ((e.clientX - state.startClientX) / Math.max(1, rect.width)) * 100;
      const dyPct = ((e.clientY - state.startClientY) / Math.max(1, rect.height)) * 100;

      if (state.type === 'moveField') {
        if (!state.moved && Math.hypot(e.clientX - state.startClientX, e.clientY - state.startClientY) < 2) {
          return;
        }
        state.moved = true;
        updateField(
          state.fieldId,
          {
            xPct: Number(Math.max(0, Math.min(96, state.origX + dxPct)).toFixed(2)),
            yPct: Number(Math.max(0, Math.min(96, state.origY + dyPct)).toFixed(2)),
          },
          false
        );
        return;
      }

      if (state.type === 'resizeField') {
        state.moved = true;
        updateField(
          state.fieldId,
          {
            wPct: Number(Math.max(2.2, Math.min(96, state.origW + dxPct)).toFixed(2)),
            hPct: Number(Math.max(2, Math.min(60, state.origH + dyPct)).toFixed(2)),
          },
          false
        );
      }
    };

    const handleOverlayPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (state.type === 'none') return;

      if (state.type === 'drawInk') {
        if (state.stroke.points.length >= 2) {
          const finished = state.stroke;
          onChangeData((prev) => ({ ...prev, strokes: [...prev.strokes, finished] }), true);
        }
        setLiveStroke(null);
      } else if ((state.type === 'moveField' || state.type === 'resizeField') && state.moved) {
        onChangeData((prev) => ({ ...prev }), true);
      }

      dragRef.current = { type: 'none' };
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    };

    const startMoveField = (e: React.PointerEvent, field: PdfFormField) => {
      if (tool === 'pen') return;
      e.stopPropagation();
      setSelectedFieldId(field.id);
      pageContainerRef.current?.setPointerCapture(e.pointerId);
      dragRef.current = {
        type: 'moveField',
        fieldId: field.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: field.xPct,
        origY: field.yPct,
        moved: false,
      };
    };

    const startResizeField = (e: React.PointerEvent, field: PdfFormField) => {
      e.stopPropagation();
      setSelectedFieldId(field.id);
      pageContainerRef.current?.setPointerCapture(e.pointerId);
      dragRef.current = {
        type: 'resizeField',
        fieldId: field.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origW: field.wPct,
        origH: field.hPct,
        moved: false,
      };
    };

    // Keyboard Delete for selected field
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (!selectedFieldId) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          deleteField(selectedFieldId);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [deleteField, selectedFieldId]);

    const handleCopyOcrText = () => {
      if (!currentOcr?.extractedText) return;
      void navigator.clipboard.writeText(currentOcr.extractedText);
      setCopiedOcr(true);
      window.setTimeout(() => setCopiedOcr(false), 1800);
    };

    const handleDeleteSavedSignature = (sigId: string) => {
      setSavedSignatures((prev) => {
        const next = prev.filter((s) => s.id !== sigId);
        saveSavedSignatures(next);
        if (activeSignatureId === sigId) {
          setActiveSignatureId(next[0]?.id ?? null);
        }
        return next;
      });
    };

    const filledCount = data.fields.filter(
      (f) =>
        (f.kind === 'signature' && Boolean(f.signatureDataUrl)) ||
        (f.kind !== 'signature' && Boolean(f.value.trim()))
    ).length;

    const currentPageDim = data.pageDimensions[activePage] ?? { width: 595, height: 842 };
    const fontScale = pageRenderSize.width / Math.max(1, currentPageDim.width);

    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-100 dark:bg-slate-950">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handlePdfFileUpload(f);
            e.target.value = '';
          }}
        />

        {/* Secondary Studio Toolbar */}
        {pdfLoaded && (
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0 overflow-x-auto">
            {/* Left: Compilation & Signing Tools */}
            <div className="flex items-center gap-1 shrink-0">
              {(
                [
                  { id: 'select', label: 'Seleziona', icon: MousePointer2 },
                  { id: 'text', label: 'Testo', icon: Type },
                  { id: 'checkbox', label: 'Spunta', icon: CheckSquare },
                  { id: 'cross', label: 'Croce', icon: X },
                  { id: 'date', label: 'Data', icon: Calendar },
                  { id: 'pen', label: 'Penna', icon: PenTool },
                ] as { id: PdfTool; label: string; icon: React.FC<{ className?: string }> }[]
              ).map((t) => {
                const Icon = t.icon;
                const active = tool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTool(t.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  if (activeSignature) {
                    setTool('signature');
                    showToast(
                      'info',
                      'Clicca sul punto del PDF dove posizionare la tua firma grafica.'
                    );
                  } else {
                    setPendingSignFieldId(null);
                    setPendingSignCoords(null);
                    setSignatureModalOpen(true);
                  }
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  tool === 'signature'
                    ? 'bg-blue-600 text-white'
                    : 'border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-950/70'
                }`}
              >
                <FileSignature className="w-3.5 h-3.5" />
                Firma Grafica
              </button>

              {tool === 'pen' && (
                <div className="flex items-center gap-1.5 ml-1.5 pl-2 border-l border-slate-200 dark:border-slate-700">
                  {FIELD_COLORS.map((c) => (
                    <button
                      key={c.color}
                      type="button"
                      onClick={() => setInkColor(c.color)}
                      title={c.label}
                      className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 ${
                        inkColor === c.color ? 'ring-2 ring-offset-1 ring-blue-600' : ''
                      }`}
                      style={{ backgroundColor: c.color }}
                    />
                  ))}
                  <input
                    type="range"
                    min={1.5}
                    max={6}
                    step={0.5}
                    value={penWidth}
                    onChange={(e) => setPenWidth(Number(e.target.value))}
                    title="Spessore penna"
                    className="w-16 accent-blue-600"
                  />
                  {pageStrokes.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeData(
                          (prev) => ({
                            ...prev,
                            strokes: prev.strokes.filter((s) => s.pageIndex !== activePage),
                          }),
                          true
                        )
                      }
                      className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="Cancella i tratti a mano libera di questa pagina"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Center: OCR Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={ocrBusy}
                onClick={() => void handleRunPageOcr()}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0 shadow-xs"
                title="Esegue OCR sulla pagina corrente e crea automaticamente i campi compilabili per tutte le domande e spazi firma"
              >
                {ocrBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ScanText className="w-3.5 h-3.5" />
                )}
                {ocrBusy ? 'Analisi OCR in corso...' : 'Attiva OCR & Rileva Domande'}
              </button>

              {pageStrokes.length > 0 && (
                <button
                  type="button"
                  disabled={inkOcrBusy}
                  onClick={() => void handleConvertPageInkToText()}
                  className="px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  title="Trasforma i tratti scritti a mano su questa pagina in testo digitale"
                >
                  {inkOcrBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  OCR Tratti → Testo
                </button>
              )}
            </div>

            {/* Right: Zoom, Replace PDF, Export Signed PDF, Toggle Sidebar */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-l-lg"
                  title="Riduci zoom"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                  title="Aumenta zoom"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFitWidth}
                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-r-lg border-l border-slate-200 dark:border-slate-700"
                  title="Adatta alla larghezza"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title="Carica un altro PDF in questo progetto"
              >
                <FileUp className="w-3.5 h-3.5" />
                Cambia PDF
              </button>

              <button
                type="button"
                disabled={exportBusy}
                onClick={() => void handleExportPdf()}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0 shadow-xs"
              >
                {exportBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Esporta PDF Firmato
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                  sidebarOpen
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Mostra/nascondi pannello Domande OCR e Firme"
              >
                <PanelRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        {loadingPdf ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              Caricamento documento PDF...
            </div>
          </div>
        ) : !pdfLoaded ? (
          /* Empty State: Upload / Drop PDF */
          <div className="flex-1 flex items-center justify-center p-8 overflow-y-auto">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handlePdfFileUpload(f);
              }}
              className={`w-full max-w-2xl rounded-2xl border-2 border-dashed p-10 text-center transition-colors bg-white dark:bg-slate-900 ${
                isDraggingFile
                  ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/20'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-4">
                <FileSignature className="w-6 h-6" />
              </div>

              <h2
                className="text-xl font-bold text-slate-900 dark:text-slate-100"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Carica un file PDF da compilare e firmare
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 max-w-lg mx-auto">
                Trascina qui qualsiasi modulo, contratto, scheda o questionario in formato PDF
                (fino a 25 MB). Il documento rimane salvato nel tuo archivio locale.
              </p>

              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors flex items-center gap-2 shadow-xs"
                >
                  <FileUp className="w-4 h-4" />
                  Seleziona file PDF
                </button>
              </div>

              <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-6 text-left">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    01. OCR Domande & Campi
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Rileva automaticamente righe vuote, domande, checkbox, date e spazi firma su ogni
                    pagina.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    02. Firma Grafica
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Disegna con mouse/stilo, digita in corsivo o carica una scansione con rimozione
                    dello sfondo.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    03. Esportazione PDF
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Scarica il PDF originale compilato e firmato mantenendo nitida la qualità del
                    documento.
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Populated 3-Column Studio */
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Left Page Rail (shown for multi-page PDFs) */}
            {data.pageCount > 1 && (
              <aside className="w-36 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
                <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>Pagine</span>
                  <span className="font-mono tabular-nums text-slate-400">{data.pageCount}</span>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                  {Array.from({ length: data.pageCount }).map((_, idx) => {
                    const active = idx === activePage;
                    const countOnPage = data.fields.filter((f) => f.pageIndex === idx).length;
                    const hasOcr = Boolean(data.ocrPages[idx]);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setActivePage(idx);
                          setSelectedFieldId(null);
                        }}
                        className={`w-full p-2.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/35'
                            : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            Pagina {idx + 1}
                          </span>
                          {hasOcr && (
                            <ScanText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {countOnPage === 0
                            ? 'Vuota'
                            : `${countOnPage} ${countOnPage === 1 ? 'campo' : 'campi'}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </aside>
            )}

            {/* Center PDF Interactive Viewport */}
            <div
              ref={viewportRef}
              className="flex-1 overflow-auto relative flex flex-col items-center py-6 px-6 bg-slate-200/70 dark:bg-slate-950"
            >
              {/* Clean File Info & Page Navigation Strip */}
              <div className="w-full max-w-4xl mb-4 flex items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {data.fileName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums shrink-0">{formatBytes(data.fileSizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums shrink-0">
                    {filledCount}/{data.fields.length} compilati
                  </span>
                </div>

                {data.pageCount > 1 && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={activePage === 0}
                      onClick={() => {
                        setActivePage((p) => Math.max(0, p - 1));
                        setSelectedFieldId(null);
                      }}
                      className="p-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-35"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {activePage + 1} / {data.pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={activePage >= data.pageCount - 1}
                      onClick={() => {
                        setActivePage((p) => Math.min(data.pageCount - 1, p + 1));
                        setSelectedFieldId(null);
                      }}
                      className="p-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-35"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Selected Field Floating Format Bar */}
              {selectedField && selectedField.pageIndex === activePage && (
                <div className="mb-3 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm flex items-center flex-wrap gap-2 text-xs z-20">
                  <span className="font-medium text-slate-700 dark:text-slate-200 max-w-[160px] truncate">
                    {selectedField.label}
                  </span>
                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700" />

                  {(selectedField.kind === 'text' || selectedField.kind === 'date') && (
                    <>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateField(selectedField.id, {
                              fontSize: Math.max(8, (selectedField.fontSize || 12) - 1),
                            })
                          }
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Riduci testo"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono tabular-nums w-6 text-center">
                          {selectedField.fontSize || 12}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateField(selectedField.id, {
                              fontSize: Math.min(28, (selectedField.fontSize || 12) + 1),
                            })
                          }
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Ingrandisci testo"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          updateField(selectedField.id, { bold: !selectedField.bold })
                        }
                        className={`p-1.5 rounded-md ${
                          selectedField.bold
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title="Grassetto"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateField(selectedField.id, { uppercase: !selectedField.uppercase })
                        }
                        className={`p-1.5 rounded-md ${
                          selectedField.uppercase
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title="Tutto MAIUSCOLO"
                      >
                        <CaseUpper className="w-3.5 h-3.5" />
                      </button>

                      <div className="w-px h-4 bg-slate-200 dark:bg-slate-700" />
                    </>
                  )}

                  {selectedField.kind !== 'signature' ? (
                    <div className="flex items-center gap-1">
                      {FIELD_COLORS.map((c) => (
                        <button
                          key={c.color}
                          type="button"
                          onClick={() => updateField(selectedField.id, { color: c.color })}
                          title={c.label}
                          className={`w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 ${
                            selectedField.color === c.color
                              ? 'ring-2 ring-offset-1 ring-blue-600'
                              : ''
                          }`}
                          style={{ backgroundColor: c.color }}
                        />
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setPendingSignFieldId(selectedField.id);
                        setPendingSignCoords(null);
                        setSignatureModalOpen(true);
                      }}
                      className="px-2 py-1 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 font-medium flex items-center gap-1"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      Cambia firma
                    </button>
                  )}

                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700" />

                  <button
                    type="button"
                    onClick={() => duplicateField(selectedField)}
                    className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Duplica campo"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteField(selectedField.id)}
                    className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    title="Elimina campo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Crisp PDF Paper Sheet + Interactive Overlay */}
              <div
                ref={pageContainerRef}
                onPointerDown={handleOverlayPointerDown}
                onPointerMove={handleOverlayPointerMove}
                onPointerUp={handleOverlayPointerUp}
                onPointerCancel={handleOverlayPointerUp}
                style={{
                  width: pageRenderSize.width,
                  height: pageRenderSize.height,
                }}
                className={`relative bg-white shadow-lg ring-1 ring-slate-300/80 dark:ring-slate-700 select-none shrink-0 ${
                  tool === 'pen'
                    ? 'cursor-crosshair touch-none'
                    : tool === 'select'
                      ? 'cursor-default'
                      : 'cursor-copy'
                }`}
              >
                {/* Rendered PDF Page Canvas */}
                <canvas
                  ref={pageCanvasRef}
                  className="block w-full h-full pointer-events-none"
                />

                {/* SVG Layer for Freehand Pen Strokes */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {[...pageStrokes, ...(liveStroke ? [liveStroke] : [])].map((st) => {
                    if (st.points.length < 2) return null;
                    const d = st.points
                      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.xPct} ${p.yPct}`)
                      .join(' ');
                    return (
                      <path
                        key={st.id}
                        d={d}
                        fill="none"
                        stroke={st.color}
                        strokeWidth={st.width * 0.11}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                        style={{ strokeWidth: Math.max(1.5, st.width * fontScale * 0.9) }}
                      />
                    );
                  })}
                </svg>

                {/* Interactive Form Fields & Signatures Overlay */}
                {pageFields.map((field) => {
                  const selected = field.id === selectedFieldId;
                  const isCheckKind = field.kind === 'checkbox' || field.kind === 'cross';
                  const isSignature = field.kind === 'signature';

                  return (
                    <div
                      key={field.id}
                      style={{
                        left: `${field.xPct}%`,
                        top: `${field.yPct}%`,
                        width: `${field.wPct}%`,
                        height: `${field.hPct}%`,
                      }}
                      onPointerDown={(e) => {
                        if (tool === 'pen') return;
                        e.stopPropagation();
                        setSelectedFieldId(field.id);
                      }}
                      className={`group absolute rounded-[3px] transition-shadow ${
                        selected
                          ? 'ring-2 ring-blue-600 bg-blue-50/25 z-20'
                          : isSignature && !field.signatureDataUrl
                            ? 'border border-dashed border-blue-500/80 bg-blue-50/40 hover:bg-blue-50/65 z-10'
                            : field.fromOcr && !field.value
                              ? 'border border-dashed border-indigo-400/75 bg-indigo-50/20 hover:bg-indigo-50/40 z-10'
                              : 'hover:ring-1 hover:ring-blue-400/80 z-10'
                      }`}
                    >
                      {/* Drag Handle Pill Top-Left (visible on hover or selection) */}
                      <div
                        onPointerDown={(e) => startMoveField(e, field)}
                        title="Trascina per spostare il campo"
                        className={`absolute -top-4 left-0 h-4 px-1.5 rounded-t bg-blue-600 text-white text-[9px] font-medium flex items-center gap-1 cursor-move transition-opacity whitespace-nowrap ${
                          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-95'
                        }`}
                      >
                        <span className="max-w-[110px] truncate">{field.label}</span>
                      </div>

                      {/* Field Content */}
                      {isSignature ? (
                        field.signatureDataUrl ? (
                          <div
                            onPointerDown={(e) => startMoveField(e, field)}
                            className="w-full h-full flex items-center justify-center p-0.5 cursor-move"
                          >
                            <img
                              src={field.signatureDataUrl}
                              alt={field.label}
                              draggable={false}
                              className="max-w-full max-h-full object-contain pointer-events-none"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (activeSignature) {
                                placeSignatureAt(
                                  activeSignature.dataUrl,
                                  activeSignature.name,
                                  field.xPct,
                                  field.yPct,
                                  field.id
                                );
                              } else {
                                setPendingSignFieldId(field.id);
                                setPendingSignCoords(null);
                                setSignatureModalOpen(true);
                              }
                            }}
                            className="w-full h-full flex items-center justify-center gap-1 text-[11px] font-medium text-blue-700 px-1 cursor-pointer"
                          >
                            <FileSignature className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">Clicca per firmare</span>
                          </button>
                        )
                      ) : isCheckKind ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateField(
                              field.id,
                              { value: field.value === 'true' ? '' : 'true' },
                              true
                            );
                          }}
                          className="w-full h-full flex items-center justify-center cursor-pointer"
                          title="Clicca per attivare o togliere il segno"
                        >
                          {field.value === 'true' && (
                            <span
                              style={{
                                color: field.color || '#0F172A',
                                fontSize: Math.max(
                                  12,
                                  Math.round(
                                    Math.min(
                                      (field.wPct / 100) * pageRenderSize.width,
                                      (field.hPct / 100) * pageRenderSize.height
                                    ) * 0.85
                                  )
                                ),
                                lineHeight: 1,
                              }}
                              className="font-bold"
                            >
                              {field.kind === 'checkbox' ? '✓' : '✕'}
                            </span>
                          )}
                        </button>
                      ) : (
                        <textarea
                          value={field.value}
                          onChange={(e) => updateField(field.id, { value: e.target.value }, false)}
                          onBlur={() => onChangeData((prev) => ({ ...prev }), true)}
                          onFocus={() => setSelectedFieldId(field.id)}
                          placeholder={selected ? 'Scrivi qui...' : ''}
                          spellCheck={false}
                          style={{
                            fontSize: `${Math.max(8, (field.fontSize || 12) * fontScale)}px`,
                            color: field.color || '#0F172A',
                            fontWeight: field.bold ? 700 : 500,
                            textTransform: field.uppercase ? 'uppercase' : 'none',
                            lineHeight: 1.24,
                          }}
                          className="w-full h-full bg-transparent resize-none border-none outline-none px-1 py-0.5 overflow-hidden text-slate-900 placeholder:text-slate-400/80"
                        />
                      )}

                      {/* Bottom-Right Resize Corner Handle */}
                      {selected && (
                        <div
                          onPointerDown={(e) => startResizeField(e, field)}
                          title="Ridimensiona riquadro"
                          className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-[2px] bg-white border-2 border-blue-600 cursor-nwse-resize z-30"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Sidebar: OCR Questions, Extracted Text & Signature Library */}
            {sidebarOpen && (
              <aside className="w-[340px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
                {/* Segmented Tabs */}
                <div className="p-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    {(
                      [
                        { id: 'fields', label: `Campi (${pageFields.length})` },
                        { id: 'ocr', label: 'Testo OCR' },
                        { id: 'signatures', label: 'Firme' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSidebarTab(t.id)}
                        className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          sidebarTab === t.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tab 1: Fields & OCR Questions */}
                {sidebarTab === 'fields' && (
                  <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                    {pageFields.length === 0 ? (
                      <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                        <ScanText className="w-6 h-6 text-indigo-500 mx-auto mb-2.5" />
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Nessun campo su questa pagina
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          Premi <strong>Attiva OCR & Rileva Domande</strong> per trovare
                          automaticamente domande e spazi firma, oppure usa gli strumenti in alto.
                        </p>
                        <button
                          type="button"
                          disabled={ocrBusy}
                          onClick={() => void handleRunPageOcr()}
                          className="mt-4 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                        >
                          {ocrBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ScanText className="w-3.5 h-3.5" />
                          )}
                          Avvia OCR Pagina {activePage + 1}
                        </button>
                      </div>
                    ) : (
                      pageFields.map((field, idx) => {
                        const isSelected = field.id === selectedFieldId;
                        const isAnswering = aiAnsweringFieldId === field.id;
                        return (
                          <div
                            key={field.id}
                            onClick={() => setSelectedFieldId(field.id)}
                            className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/25'
                                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                  <span className="font-mono text-slate-400 mr-1.5">
                                    {String(idx + 1).padStart(2, '0')}.
                                  </span>
                                  {field.label}
                                </div>
                                {field.questionContext &&
                                  field.questionContext !== field.label && (
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                                      {field.questionContext}
                                    </p>
                                  )}
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteField(field.id);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 shrink-0"
                                title="Rimuovi campo"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Input control matching field kind */}
                            <div className="mt-2.5">
                              {field.kind === 'signature' ? (
                                <div className="flex items-center justify-between gap-2">
                                  {field.signatureDataUrl ? (
                                    <div className="h-10 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white flex items-center">
                                      <img
                                        src={field.signatureDataUrl}
                                        alt="Firma applicata"
                                        className="max-h-8 object-contain"
                                      />
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                                      Da firmare
                                    </span>
                                  )}

                                  <div className="flex items-center gap-1.5">
                                    {activeSignature && !field.signatureDataUrl && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          placeSignatureAt(
                                            activeSignature.dataUrl,
                                            activeSignature.name,
                                            field.xPct,
                                            field.yPct,
                                            field.id
                                          );
                                        }}
                                        className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium"
                                      >
                                        Applica firma
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPendingSignFieldId(field.id);
                                        setPendingSignCoords(null);
                                        setSignatureModalOpen(true);
                                      }}
                                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      {field.signatureDataUrl ? 'Cambia' : 'Disegna'}
                                    </button>
                                  </div>
                                </div>
                              ) : field.kind === 'checkbox' || field.kind === 'cross' ? (
                                <label
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={field.value === 'true'}
                                    onChange={(e) =>
                                      updateField(
                                        field.id,
                                        { value: e.target.checked ? 'true' : '' },
                                        true
                                      )
                                    }
                                    className="rounded accent-blue-600"
                                  />
                                  {field.value === 'true' ? 'Selezionata' : 'Non selezionata'}
                                </label>
                              ) : (
                                <div className="space-y-1.5">
                                  <textarea
                                    rows={field.hPct > 6 ? 3 : 2}
                                    value={field.value}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      updateField(field.id, { value: e.target.value }, false)
                                    }
                                    onBlur={() => onChangeData((prev) => ({ ...prev }), true)}
                                    placeholder="Inserisci la risposta..."
                                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 resize-y"
                                  />
                                  <div className="flex items-center justify-end">
                                    <button
                                      type="button"
                                      disabled={Boolean(aiAnsweringFieldId)}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleSuggestAiAnswer(field);
                                      }}
                                      className="px-2 py-1 rounded-md text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors flex items-center gap-1 disabled:opacity-50"
                                      title="Genera una bozza di risposta AI in base alla domanda e al testo OCR"
                                    >
                                      {isAnswering ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Wand2 className="w-3 h-3" />
                                      )}
                                      {isAnswering ? 'Elaboro...' : 'Suggerisci risposta AI'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Tab 2: Extracted OCR Text */}
                {sidebarTab === 'ocr' && (
                  <div className="flex-1 flex flex-col overflow-hidden p-3.5 gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Testo OCR · Pagina {activePage + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {currentOcr?.extractedText && (
                          <button
                            type="button"
                            onClick={handleCopyOcrText}
                            className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                          >
                            {copiedOcr ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedOcr ? 'Copiato' : 'Copia'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={ocrBusy}
                          onClick={() => void handleRunPageOcr()}
                          className="px-2 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium flex items-center gap-1 disabled:opacity-60"
                        >
                          {ocrBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ScanText className="w-3 h-3" />
                          )}
                          Scansiona
                        </button>
                      </div>
                    </div>

                    {currentOcr?.extractedText ? (
                      <div className="flex-1 overflow-y-auto p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap select-text">
                        {currentOcr.extractedText}
                      </div>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center text-center px-4 text-xs text-slate-500 dark:text-slate-400">
                        Nessuna scansione OCR eseguita su questa pagina. Premi{' '}
                        <strong className="mx-1">Scansiona</strong> per estrarre il testo e rilevare
                        i campi compilabili.
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 3: Saved Graphical Signatures */}
                {sidebarTab === 'signatures' && (
                  <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingSignFieldId(null);
                        setPendingSignCoords(null);
                        setSignatureModalOpen(true);
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Crea nuova firma grafica
                    </button>

                    {savedSignatures.length === 0 ? (
                      <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        Non hai ancora salvato nessuna firma grafica. Disegnala una volta e
                        riutilizzala su qualsiasi PDF.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {savedSignatures.map((sig) => {
                          const isActive = sig.id === activeSignature?.id;
                          return (
                            <div
                              key={sig.id}
                              onClick={() => setActiveSignatureId(sig.id)}
                              className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/25'
                                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                            >
                              <div className="h-16 rounded-lg bg-white border border-slate-100 flex items-center justify-center p-2">
                                <img
                                  src={sig.dataUrl}
                                  alt={sig.name}
                                  className="max-h-full max-w-full object-contain"
                                />
                              </div>
                              <div className="mt-2 flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {sig.name}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveSignatureId(sig.id);
                                      placeSignatureAt(sig.dataUrl, sig.name, 68, 82, null);
                                      showToast(
                                        'info',
                                        'Firma aggiunta sulla pagina: trascinala e ridimensionala liberamente.'
                                      );
                                    }}
                                    className="px-2 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium"
                                  >
                                    Inserisci
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteSavedSignature(sig.id);
                                    }}
                                    className="p-1 rounded text-slate-400 hover:text-rose-600"
                                    title="Elimina firma salvata"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </aside>
            )}
          </div>
        )}

        {/* Toast Feedback */}
        {toast && (
          <div
            className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl border shadow-lg text-xs font-medium max-w-lg ${
              toast.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Graphical Signature Modal */}
        <SignaturePadModal
          open={signatureModalOpen}
          onClose={() => {
            setSignatureModalOpen(false);
            setPendingSignFieldId(null);
            setPendingSignCoords(null);
          }}
          onConfirm={handleConfirmSignatureModal}
        />
      </div>
    );
  }
);

PdfFormSignWorkspace.displayName = 'PdfFormSignWorkspace';
