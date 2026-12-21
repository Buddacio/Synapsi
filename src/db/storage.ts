import Dexie, { Table } from 'dexie';
import {
  AppSettings,
  BackupPayload,
  MapViewMode,
  MindNode,
  PdfFormData,
  Project,
  ProjectType,
  TaskBoardData,
  WhiteboardData,
} from '../types/mindmap';
import {
  addDaysIso,
  createDefaultTaskBoardData,
  ensureTaskBoardData,
  getTodayIso,
} from '../utils/taskBoardHelpers';

export interface PdfBlobRecord {
  projectId: string;
  fileName: string;
  dataBase64: string;
  sizeBytes: number;
  updatedAt: number;
}

class SynapsiDB extends Dexie {
  projects!: Table<Project, string>;
  settings!: Table<AppSettings, string>;
  pdfBlobs!: Table<PdfBlobRecord, string>;

  constructor() {
    super('SynapsiLocalDB');
    this.version(1).stores({
      projects: 'id, type, isFavorite, isTrashed, updatedAt',
      settings: 'id',
    });
    this.version(2).stores({
      projects: 'id, type, isFavorite, isTrashed, updatedAt',
      settings: 'id',
      pdfBlobs: 'projectId',
    });
  }
}

export const db = new SynapsiDB();

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'light',
  defaultView: 'organic',
  gridStyle: 'dots',
  paletteId: 'ayoa',
  stylusDrawByDefault: true,
  readableFont: 'Plus Jakarta Sans',
  accessibilityFont: 'standard',
  letterSpacing: 0,
  lineHeight: 1.5,
  focusMode: false,
  tintPreset: 'default',
};

export function createDefaultWhiteboardData(): WhiteboardData {
  return {
    grid: 'dots',
    items: [],
    connectors: [],
    strokes: [],
  };
}

export function createDefaultPdfFormData(): PdfFormData {
  return {
    fileName: '',
    fileSizeBytes: 0,
    pageCount: 0,
    pageDimensions: [],
    fields: [],
    strokes: [],
    ocrPages: {},
  };
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 10)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createNode(
  partial: Partial<MindNode> & { id: string; parentId: string | null; text: string; order: number }
): MindNode {
  return {
    shape: partial.parentId === null ? 'pill' : 'rounded',
    font: 'Plus Jakarta Sans',
    fontSize: partial.parentId === null ? 18 : 14,
    notes: '',
    progress: 0,
    radialWeight: 1,
    ...partial,
  };
}

export function createNewProject(options: {
  title: string;
  type: ProjectType;
  initialView?: MapViewMode;
  template?: 'blank' | 'strategy' | 'study';
}): Project {
  const now = Date.now();
  const rootId = createId('node');
  const nodes: Record<string, MindNode> = {};

  const activeView: MapViewMode =
    options.initialView ??
    (options.type === 'pdf_form'
      ? 'pdf_form'
      : options.type === 'whiteboard'
        ? 'whiteboard'
        : options.type === 'taskboard'
          ? 'kanban'
          : 'organic');

  nodes[rootId] = createNode({
    id: rootId,
    parentId: null,
    text: options.title.trim() || 'Nuova Idea',
    order: 0,
    shape: 'pill',
    font: 'Bricolage Grotesque',
    fontSize: 19,
    icon:
      options.type === 'pdf_form'
        ? '✍️'
        : options.type === 'taskboard'
          ? '📋'
          : options.type === 'whiteboard'
            ? '🎨'
            : '🧠',
    notes:
      options.type === 'pdf_form'
        ? 'Progetto di compilazione PDF, OCR domande e firma grafica.'
        : 'Usa questo nodo centrale per descrivere lo scopo principale del progetto.',
    progress: 0,
  });

  if (options.template === 'strategy') {
    const branches = [
      { text: 'Obiettivi Chiave', icon: '🎯', kids: ['Definire metriche trimestrali', 'Validare ipotesi principali'] },
      { text: 'Ricerca & Analisi', icon: '🔍', kids: ['Analisi benchmark', 'Interviste utenti'] },
      { text: 'Piano Operativo', icon: '🚀', kids: ['Roadmap fase 1', 'Allocazione risorse'] },
      { text: 'Rischi & Mitigazione', icon: '⚠️', kids: ['Dipendenze critiche', 'Piano di contingenza'] },
    ];
    branches.forEach((b, idx) => {
      const bid = createId('node');
      nodes[bid] = createNode({
        id: bid,
        parentId: rootId,
        text: b.text,
        order: idx,
        icon: b.icon,
        progress: idx === 0 ? 50 : 0,
      });
      b.kids.forEach((kText, kIdx) => {
        const kid = createId('node');
        nodes[kid] = createNode({
          id: kid,
          parentId: bid,
          text: kText,
          order: kIdx,
          progress: idx === 0 && kIdx === 0 ? 100 : 0,
        });
      });
    });
  } else if (options.template === 'study') {
    const branches = [
      { text: 'Concetti Fondamentali', icon: '📚', kids: ['Definizioni chiave', 'Principi teorici'] },
      { text: 'Esempi Pratici', icon: '🧪', kids: ['Caso studio 1', 'Esercizi applicati'] },
      { text: 'Domande Aperte', icon: '💡', kids: ['Approfondimenti da rivedere'] },
    ];
    branches.forEach((b, idx) => {
      const bid = createId('node');
      nodes[bid] = createNode({
        id: bid,
        parentId: rootId,
        text: b.text,
        order: idx,
        icon: b.icon,
      });
      b.kids.forEach((kText, kIdx) => {
        const kid = createId('node');
        nodes[kid] = createNode({
          id: kid,
          parentId: bid,
          text: kText,
          order: kIdx,
        });
      });
    });
  } else {
    // Blank with 3 starter branches so every view looks immediately structured
    const starters =
      options.type === 'taskboard'
        ? ['Priorità Alta', 'In Sviluppo', 'Revisione']
        : ['Idea Principale 1', 'Idea Principale 2', 'Idea Principale 3'];

    starters.forEach((label, idx) => {
      const id = createId('node');
      nodes[id] = createNode({
        id,
        parentId: rootId,
        text: label,
        order: idx,
      });
    });
  }

  let taskBoard: TaskBoardData | undefined = undefined;
  if (options.type === 'taskboard') {
    const today = getTodayIso();
    taskBoard = createDefaultTaskBoardData(['Da Pianificare', 'In Corso', 'Revisione & Completati']);
    const [c0, c1, c2] = taskBoard.categories;
    taskBoard.tasks = [
      {
        id: createId('task'),
        categoryId: c0.id,
        title: 'Definire obiettivi e priorità principali',
        notes: 'Raccogliere i requisiti essenziali prima di avviare le attività.',
        progress: 0,
        priority: 'high',
        startDate: today,
        dueDate: addDaysIso(today, 3),
        tags: ['pianificazione'],
        checklist: [
          { id: createId('chk'), text: 'Elencare le consegne chiave', done: false },
          { id: createId('chk'), text: 'Fissare le scadenze nel Gantt', done: false },
        ],
        plannerBucket: 'now',
        order: 0,
        canvasOffset: { x: 0, y: 12 },
      },
      {
        id: createId('task'),
        categoryId: c1.id,
        title: 'Avviare prima bozza operativa',
        notes: '',
        progress: 40,
        priority: 'medium',
        startDate: addDaysIso(today, -1),
        dueDate: addDaysIso(today, 5),
        tags: ['operativo'],
        checklist: [],
        plannerBucket: 'next',
        order: 0,
        canvasOffset: { x: 0, y: 12 },
      },
      {
        id: createId('task'),
        categoryId: c2.id,
        title: 'Milestone verifica finale',
        notes: 'Controllo qualità prima della chiusura dello sprint.',
        progress: 0,
        priority: 'medium',
        startDate: addDaysIso(today, 7),
        dueDate: addDaysIso(today, 7),
        isMilestone: true,
        tags: ['milestone'],
        checklist: [],
        plannerBucket: 'soon',
        order: 0,
        canvasOffset: { x: 0, y: 12 },
      },
    ];
  }

  return {
    id: createId('proj'),
    title: options.title.trim() || 'Nuovo Progetto',
    type: options.type,
    activeView,
    isFavorite: false,
    isTrashed: false,
    createdAt: now,
    updatedAt: now,
    rootId,
    nodes,
    customLinks: [],
    strokes: [],
    whiteboard: createDefaultWhiteboardData(),
    taskBoard,
    pdfForm: options.type === 'pdf_form' ? createDefaultPdfFormData() : undefined,
  };
}

export function buildSeedProjects(): Project[] {
  const now = Date.now();
  const hour = 3600 * 1000;

  // 1. Mappa Organica ricca
  const p1Root = 'p1_root';
  const p1: Project = {
    id: 'proj_strategia_2026',
    title: 'Lancio Prodotto Digitale 2026',
    description: 'Mappa organica completa di strategia, design e lancio.',
    type: 'mindmap',
    activeView: 'organic',
    isFavorite: true,
    isTrashed: false,
    createdAt: now - 72 * hour,
    updatedAt: now - 2 * hour,
    rootId: p1Root,
    customLinks: [],
    strokes: [],
    nodes: {
      [p1Root]: createNode({
        id: p1Root,
        parentId: null,
        text: 'Lancio Prodotto 2026',
        order: 0,
        shape: 'pill',
        font: 'Bricolage Grotesque',
        fontSize: 19,
        icon: '🚀',
        progress: 65,
        notes:
          '# Piano Strategico\n\nCoordinamento completo tra **Prodotto**, **Design** e **Comunicazione** per il rilascio del Q4.\n\n- [x] Definire posizionamento\n- [x] Approvare architettura\n- [ ] Completare beta privata',
      }),
      p1_b1: createNode({
        id: 'p1_b1',
        parentId: p1Root,
        text: 'Ricerca & Posizionamento',
        order: 0,
        icon: '🧭',
        progress: 85,
        radialWeight: 1.3,
        notes: 'Interviste con 24 utenti target completate. Ottimo riscontro sulla semplicità offline.',
      }),
      p1_b1_1: createNode({
        id: 'p1_b1_1',
        parentId: 'p1_b1',
        text: 'Analisi Competitor',
        order: 0,
        progress: 100,
        notes: 'Confronto funzionalità su mappe organiche, radiali e task board.',
      }),
      p1_b1_2: createNode({
        id: 'p1_b1_2',
        parentId: 'p1_b1',
        text: 'Interviste Utenti Beta',
        order: 1,
        progress: 70,
        notes: 'Restano 4 sessioni di usability testing con tavoletta grafica.',
      }),
      p1_b2: createNode({
        id: 'p1_b2',
        parentId: p1Root,
        text: 'Esperienza & Design',
        order: 1,
        icon: '🎨',
        progress: 75,
        radialWeight: 1.4,
        notes: 'Sistema visivo pulito con alta leggibilità e supporto stilo.',
      }),
      p1_b2_1: createNode({
        id: 'p1_b2_1',
        parentId: 'p1_b2',
        text: 'Palette Organica',
        order: 0,
        progress: 100,
      }),
      p1_b2_2: createNode({
        id: 'p1_b2_2',
        parentId: 'p1_b2',
        text: 'Prototipo Canvas Fluido',
        order: 1,
        progress: 80,
        notes: 'Verificare zoom con rotella, trascinamento bolle e fluidità con penna.',
        linkedTask: {
          projectId: 'proj_sprint_personale',
          taskId: 'tb_task_2',
        },
      }),
      p1_b2_3: createNode({
        id: 'p1_b2_3',
        parentId: 'p1_b2',
        text: 'Micro-interazioni Tastiera',
        order: 2,
        progress: 45,
      }),
      p1_b3: createNode({
        id: 'p1_b3',
        parentId: p1Root,
        text: 'Sviluppo Core Locale',
        order: 2,
        icon: '⚡',
        progress: 60,
        radialWeight: 1.2,
      }),
      p1_b3_1: createNode({
        id: 'p1_b3_1',
        parentId: 'p1_b3',
        text: 'Database IndexedDB',
        order: 0,
        progress: 100,
      }),
      p1_b3_2: createNode({
        id: 'p1_b3_2',
        parentId: 'p1_b3',
        text: 'Esportazione Backup JSON',
        order: 1,
        progress: 100,
      }),
      p1_b3_3: createNode({
        id: 'p1_b3_3',
        parentId: 'p1_b3',
        text: 'Motore Rendering SVG',
        order: 2,
        progress: 55,
      }),
      p1_b4: createNode({
        id: 'p1_b4',
        parentId: p1Root,
        text: 'Comunicazione & Lancio',
        order: 3,
        icon: '📣',
        progress: 30,
        radialWeight: 1.0,
      }),
      p1_b4_1: createNode({
        id: 'p1_b4_1',
        parentId: 'p1_b4',
        text: 'Video Dimostrativo',
        order: 0,
        progress: 40,
      }),
      p1_b4_2: createNode({
        id: 'p1_b4_2',
        parentId: 'p1_b4',
        text: 'Guida Rapida Utente',
        order: 1,
        progress: 20,
      }),
    },
  };

  // 2. Mappa Radiale per Studio & Crescita Personale
  const p2Root = 'p2_root';
  const p2: Project = {
    id: 'proj_crescita_radiale',
    title: 'Piano Annuale Studio & Competenze',
    description: 'Mappa radiale con spicchi proporzionali e tracciamento avanzamento.',
    type: 'mindmap',
    activeView: 'radial',
    isFavorite: true,
    isTrashed: false,
    createdAt: now - 120 * hour,
    updatedAt: now - 9 * hour,
    rootId: p2Root,
    customLinks: [],
    strokes: [],
    nodes: {
      [p2Root]: createNode({
        id: p2Root,
        parentId: null,
        text: 'Crescita 2026',
        order: 0,
        shape: 'ellipse',
        font: 'Bricolage Grotesque',
        fontSize: 18,
        icon: '🌱',
        progress: 58,
      }),
      p2_1: createNode({
        id: 'p2_1',
        parentId: p2Root,
        text: 'Architettura Software',
        order: 0,
        icon: '💻',
        progress: 75,
        radialWeight: 1.5,
      }),
      p2_1_1: createNode({
        id: 'p2_1_1',
        parentId: 'p2_1',
        text: 'Local-First & Sync',
        order: 0,
        progress: 90,
        radialWeight: 1.2,
      }),
      p2_1_2: createNode({
        id: 'p2_1_2',
        parentId: 'p2_1',
        text: 'Grafica SVG & Canvas',
        order: 1,
        progress: 60,
        radialWeight: 1.0,
      }),
      p2_2: createNode({
        id: 'p2_2',
        parentId: p2Root,
        text: 'Lettura & Scrittura',
        order: 1,
        icon: '📚',
        progress: 65,
        radialWeight: 1.2,
      }),
      p2_2_1: createNode({
        id: 'p2_2_1',
        parentId: 'p2_2',
        text: 'Saggi di Design',
        order: 0,
        progress: 80,
      }),
      p2_2_2: createNode({
        id: 'p2_2_2',
        parentId: 'p2_2',
        text: 'Diario Tecnico',
        order: 1,
        progress: 50,
      }),
      p2_3: createNode({
        id: 'p2_3',
        parentId: p2Root,
        text: 'Lingue Straniere',
        order: 2,
        icon: '🌐',
        progress: 45,
        radialWeight: 0.9,
      }),
      p2_3_1: createNode({
        id: 'p2_3_1',
        parentId: 'p2_3',
        text: 'Conversazione Inglese',
        order: 0,
        progress: 45,
      }),
      p2_4: createNode({
        id: 'p2_4',
        parentId: p2Root,
        text: 'Salute & Energia',
        order: 3,
        icon: '⚡',
        progress: 50,
        radialWeight: 1.1,
      }),
      p2_4_1: createNode({
        id: 'p2_4_1',
        parentId: 'p2_4',
        text: 'Corsa 3x Settimana',
        order: 0,
        progress: 65,
      }),
      p2_4_2: createNode({
        id: 'p2_4_2',
        parentId: 'p2_4',
        text: 'Igiene del Sonno',
        order: 1,
        progress: 35,
      }),
    },
  };

  // 3. Lavagna Infinita con Post-it, Forme, Connettori e Auto-Forma
  const p3Root = 'p3_root';
  const p3: Project = {
    id: 'proj_brainstorming_lavagna',
    title: 'Lavagna Idee & Concept Creativi',
    description: 'Lavagna infinita con post-it, forme raddrizzate, connettori dinamici e strumenti AI.',
    type: 'whiteboard',
    activeView: 'whiteboard',
    isFavorite: false,
    isTrashed: false,
    createdAt: now - 48 * hour,
    updatedAt: now - 5 * hour,
    rootId: p3Root,
    strokes: [],
    whiteboard: {
      grid: 'dots',
      items: [
        {
          id: 'wb_demo_1',
          kind: 'shape',
          shapeType: 'rect',
          x: -290,
          y: -120,
          width: 210,
          height: 110,
          text: 'Obiettivo Workshop\nVisual Thinking 2026',
          fillColor: '#FFFFFF',
          strokeColor: '#2563EB',
          strokeWidth: 2.2,
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 15,
        },
        {
          id: 'wb_demo_2',
          kind: 'sticky',
          x: 20,
          y: -150,
          width: 195,
          height: 145,
          text: 'Prova la Penna con Auto-Forma ON: disegna un rettangolo o un cerchio a mano libera!',
          fillColor: '#FEF08A',
          strokeColor: '#EAB308',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 14,
        },
        {
          id: 'wb_demo_3',
          kind: 'sticky',
          x: 20,
          y: 30,
          width: 195,
          height: 145,
          text: 'Scrivi a mano, seleziona con Lazo/Box e premi "Converti scrittura in testo".',
          fillColor: '#BAE6FD',
          strokeColor: '#0284C7',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 14,
        },
        {
          id: 'wb_demo_4',
          kind: 'shape',
          shapeType: 'ellipse',
          x: 290,
          y: -60,
          width: 190,
          height: 120,
          text: 'Genera Immagine AI\ncon stili per mappe',
          fillColor: '#FFFFFF',
          strokeColor: '#0D9488',
          strokeWidth: 2.2,
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 14,
        },
      ],
      connectors: [
        { id: 'wbc_1', sourceId: 'wb_demo_1', targetId: 'wb_demo_2', color: '#2563EB' },
        { id: 'wbc_2', sourceId: 'wb_demo_1', targetId: 'wb_demo_3', color: '#2563EB' },
        { id: 'wbc_3', sourceId: 'wb_demo_2', targetId: 'wb_demo_4', color: '#0D9488', dashed: true },
      ],
      strokes: [],
    },
    customLinks: [
      { id: 'link_1', sourceId: 'p3_2', targetId: 'p3_4', color: '#0D9488' },
      { id: 'link_2', sourceId: 'p3_3', targetId: 'p3_5', color: '#D97706' },
    ],
    nodes: {
      [p3Root]: createNode({
        id: p3Root,
        parentId: null,
        text: 'Concept Workshop',
        order: 0,
        shape: 'bubble',
        font: 'Bricolage Grotesque',
        fontSize: 17,
        icon: '💡',
        capturePos: { x: 0, y: 0 },
        progress: 40,
      }),
      p3_1: createNode({
        id: 'p3_1',
        parentId: p3Root,
        text: 'Esperienza Tattile',
        order: 0,
        shape: 'bubble',
        icon: '✨',
        capturePos: { x: -210, y: -110 },
        progress: 80,
      }),
      p3_2: createNode({
        id: 'p3_2',
        parentId: p3Root,
        text: 'Modalità Focus Zen',
        order: 1,
        shape: 'bubble',
        icon: '🎯',
        capturePos: { x: 220, y: -120 },
        progress: 60,
      }),
      p3_3: createNode({
        id: 'p3_3',
        parentId: p3Root,
        text: 'Appunti con Penna',
        order: 2,
        shape: 'bubble',
        icon: '✏️',
        capturePos: { x: -200, y: 140 },
        progress: 100,
      }),
      p3_4: createNode({
        id: 'p3_4',
        parentId: p3Root,
        text: 'Scorciatoie Rapide',
        order: 3,
        shape: 'bubble',
        icon: '⚡',
        capturePos: { x: 240, y: 120 },
        progress: 50,
      }),
      p3_5: createNode({
        id: 'p3_5',
        parentId: 'p3_3',
        text: 'Esportazione Pulita',
        order: 0,
        shape: 'bubble',
        icon: '📌',
        capturePos: { x: 10, y: 215 },
        progress: 25,
      }),
    },
  };

  // 4. Task Board personale stile AYOA (Canvas a bolle + Kanban + Gantt)
  const today = getTodayIso();
  const p4Root = 'p4_root';
  const p4: Project = {
    id: 'proj_sprint_personale',
    title: 'Sprint Settimanale & Consegne',
    description: 'Project Management con viste Canvas a bolle, Kanban, Gantt e sincronizzazione Mappe.',
    type: 'taskboard',
    activeView: 'kanban',
    isFavorite: true,
    isTrashed: false,
    createdAt: now - 30 * hour,
    updatedAt: now - 1 * hour,
    rootId: p4Root,
    customLinks: [],
    strokes: [],
    taskBoard: {
      activeSubView: 'canvas',
      categories: [
        {
          id: 'tb_cat_design',
          title: 'Prodotto & Design',
          color: '#2563EB',
          order: 0,
          canvasPos: { x: -380, y: -15 },
          canvasRadius: 172,
        },
        {
          id: 'tb_cat_dev',
          title: 'Sviluppo Tecnico',
          color: '#0D9488',
          order: 1,
          canvasPos: { x: 10, y: 20 },
          canvasRadius: 176,
        },
        {
          id: 'tb_cat_launch',
          title: 'Lancio & Consegne',
          color: '#D97706',
          order: 2,
          canvasPos: { x: 400, y: -15 },
          canvasRadius: 168,
        },
      ],
      tasks: [
        {
          id: 'tb_task_1',
          categoryId: 'tb_cat_design',
          title: 'Revisione documento architettura',
          notes: 'Completata e archiviata con note finali e diagrammi aggiornati.',
          progress: 100,
          priority: 'medium',
          startDate: addDaysIso(today, -6),
          dueDate: addDaysIso(today, -2),
          tags: ['architettura', 'docs'],
          checklist: [
            { id: 'chk_1a', text: 'Rivedere schema IndexedDB', done: true },
            { id: 'chk_1b', text: 'Validare flussi offline', done: true },
          ],
          plannerBucket: 'soon',
          order: 0,
          canvasOffset: { x: -58, y: -38 },
        },
        {
          id: 'tb_task_2',
          categoryId: 'tb_cat_design',
          title: 'Prototipo Canvas Fluido',
          notes: 'Verificare zoom con rotella, trascinamento bolle e fluidità con penna.',
          progress: 80,
          priority: 'urgent',
          startDate: addDaysIso(today, -3),
          dueDate: addDaysIso(today, 2),
          tags: ['ux', 'canvas'],
          checklist: [
            { id: 'chk_2a', text: 'Testare zoom rotella mouse', done: true },
            { id: 'chk_2b', text: 'Calibrare anelli avanzamento', done: true },
            { id: 'chk_2c', text: 'Verifica tema scuro', done: false },
          ],
          plannerBucket: 'now',
          order: 1,
          canvasOffset: { x: 64, y: -12 },
          linkedNode: {
            projectId: 'proj_strategia_2026',
            nodeId: 'p1_b2_2',
          },
        },
        {
          id: 'tb_task_3',
          categoryId: 'tb_cat_design',
          title: 'Rifinire vista Mappa Radiale',
          notes: 'Controllare etichette lunghe e maniglie di ridimensionamento spicchi.',
          progress: 45,
          priority: 'high',
          startDate: addDaysIso(today, -1),
          dueDate: addDaysIso(today, 4),
          tags: ['design', 'radiale'],
          checklist: [
            { id: 'chk_3a', text: 'Testare 4 livelli concentrici', done: true },
            { id: 'chk_3b', text: 'Verificare contrasto testi', done: false },
          ],
          plannerBucket: 'now',
          order: 2,
          canvasOffset: { x: -12, y: 66 },
        },
        {
          id: 'tb_task_4',
          categoryId: 'tb_cat_dev',
          title: 'Sincronizzazione bidirezionale Mappa-Task',
          notes: 'Assicurarsi che titolo, note e completamento si aggiornino istantaneamente in entrambe le direzioni.',
          progress: 65,
          priority: 'high',
          startDate: addDaysIso(today, -2),
          dueDate: addDaysIso(today, 3),
          tags: ['core', 'sync'],
          checklist: [
            { id: 'chk_4a', text: 'Collegamento da nodo mappa', done: true },
            { id: 'chk_4b', text: 'Aggiornamento completamento live', done: true },
            { id: 'chk_4c', text: 'Test export/import backup JSON', done: false },
          ],
          plannerBucket: 'now',
          order: 0,
          canvasOffset: { x: -62, y: -28 },
        },
        {
          id: 'tb_task_5',
          categoryId: 'tb_cat_dev',
          title: 'Ottimizzazione salvataggio locale IndexedDB',
          notes: 'Verificare tempi di scrittura con 500+ nodi e immagini allegate.',
          progress: 20,
          priority: 'medium',
          startDate: addDaysIso(today, 1),
          dueDate: addDaysIso(today, 6),
          tags: ['performance', 'storage'],
          checklist: [
            { id: 'chk_5a', text: 'Profilare debounce autosave', done: false },
          ],
          plannerBucket: 'next',
          order: 1,
          canvasOffset: { x: 64, y: -20 },
        },
        {
          id: 'tb_task_6',
          categoryId: 'tb_cat_dev',
          title: 'Backup mensile archivio locale',
          notes: 'Scaricare il file JSON completo e conservarlo su disco esterno.',
          progress: 0,
          priority: 'low',
          startDate: addDaysIso(today, 5),
          dueDate: addDaysIso(today, 9),
          tags: ['manutenzione'],
          checklist: [],
          plannerBucket: 'soon',
          order: 2,
          canvasOffset: { x: 2, y: 68 },
        },
        {
          id: 'tb_task_7',
          categoryId: 'tb_cat_launch',
          title: 'Preparare presentazione cliente',
          notes: 'Raccogliere metriche di produttività e schermate delle nuove viste.',
          progress: 35,
          priority: 'high',
          startDate: today,
          dueDate: addDaysIso(today, 5),
          tags: ['cliente', 'demo'],
          checklist: [
            { id: 'chk_7a', text: 'Raccogliere metriche chiave', done: true },
            { id: 'chk_7b', text: 'Preparare demo live Gantt e Bolle', done: false },
          ],
          plannerBucket: 'next',
          order: 0,
          canvasOffset: { x: -48, y: -24 },
        },
        {
          id: 'tb_task_8',
          categoryId: 'tb_cat_launch',
          title: 'Rilascio Beta Privata v1.0',
          notes: 'Traguardo di consegna versione completa per uso quotidiano.',
          progress: 0,
          priority: 'urgent',
          startDate: addDaysIso(today, 8),
          dueDate: addDaysIso(today, 8),
          isMilestone: true,
          tags: ['milestone', 'rilascio'],
          checklist: [],
          plannerBucket: 'next',
          order: 1,
          canvasOffset: { x: 52, y: 42 },
        },
      ],
    },
    nodes: {
      [p4Root]: createNode({
        id: p4Root,
        parentId: null,
        text: 'Sprint Settimanale & Consegne',
        order: 0,
        shape: 'rounded',
        font: 'Bricolage Grotesque',
        fontSize: 18,
        icon: '📋',
        progress: 55,
      }),
      p4_1: createNode({
        id: 'p4_1',
        parentId: p4Root,
        text: 'Revisione documento architettura',
        order: 0,
        icon: '📝',
        progress: 100,
        notes: 'Completata e archiviata con note finali.',
      }),
      p4_2: createNode({
        id: 'p4_2',
        parentId: p4Root,
        text: 'Rifinire vista Mappa Radiale',
        order: 1,
        icon: '🎯',
        progress: 45,
        notes: 'Verificare fluidità maniglie di ridimensionamento spicchi.',
      }),
      p4_3: createNode({
        id: 'p4_3',
        parentId: p4Root,
        text: 'Preparare presentazione cliente',
        order: 2,
        icon: '📊',
        progress: 35,
        notes: '- [x] Raccogliere metriche\n- [ ] Esportare grafici chiave',
      }),
    },
  };

  return [p1, p2, p3, p4];
}

export async function initializeStorage(): Promise<{ projects: Project[]; settings: AppSettings }> {
  try {
    let settings = await db.settings.get('default');
    if (!settings) {
      settings = { ...DEFAULT_SETTINGS };
      await db.settings.put(settings);
    }

    let projects = await db.projects.toArray();
    const seededFlag = localStorage.getItem('synapsi_initialized_v1');
    if (projects.length === 0 && !seededFlag) {
      const seeds = buildSeedProjects();
      await db.projects.bulkPut(seeds);
      localStorage.setItem('synapsi_initialized_v1', 'true');
      projects = seeds;
    }

    // Hydrate taskBoard data on existing taskboard projects created before this update
    projects = projects.map((p) =>
      p.type === 'taskboard' && !p.taskBoard ? { ...p, taskBoard: ensureTaskBoardData(p) } : p
    );

    projects.sort((a, b) => b.updatedAt - a.updatedAt);
    return { projects, settings };
  } catch (err) {
    console.error('Errore IndexedDB, uso dati iniziali in memoria:', err);
    return { projects: buildSeedProjects(), settings: { ...DEFAULT_SETTINGS } };
  }
}

export async function saveProjectToDb(project: Project): Promise<void> {
  try {
    await db.projects.put(project);
  } catch (err) {
    console.error('Errore salvataggio progetto su IndexedDB:', err);
  }
}

export async function deleteProjectPermanently(projectId: string): Promise<void> {
  try {
    await db.projects.delete(projectId);
    await db.pdfBlobs.delete(projectId);
  } catch (err) {
    console.error('Errore eliminazione definitiva progetto:', err);
  }
}

export async function savePdfBlobToDb(record: PdfBlobRecord): Promise<void> {
  try {
    await db.pdfBlobs.put(record);
  } catch (err) {
    console.error('Errore salvataggio file PDF su IndexedDB:', err);
    throw new Error('Spazio di archiviazione locale esaurito per questo PDF.');
  }
}

export async function loadPdfBlobFromDb(projectId: string): Promise<PdfBlobRecord | undefined> {
  try {
    return await db.pdfBlobs.get(projectId);
  } catch (err) {
    console.error('Errore caricamento PDF da IndexedDB:', err);
    return undefined;
  }
}

export async function deletePdfBlobFromDb(projectId: string): Promise<void> {
  try {
    await db.pdfBlobs.delete(projectId);
  } catch (err) {
    console.error('Errore rimozione PDF da IndexedDB:', err);
  }
}

export async function clonePdfBlobInDb(
  sourceProjectId: string,
  targetProjectId: string
): Promise<void> {
  try {
    const existing = await db.pdfBlobs.get(sourceProjectId);
    if (existing) {
      await db.pdfBlobs.put({
        ...existing,
        projectId: targetProjectId,
        updatedAt: Date.now(),
      });
    }
  } catch (err) {
    console.error('Errore duplicazione PDF su IndexedDB:', err);
  }
}

export async function saveSettingsToDb(settings: AppSettings): Promise<void> {
  try {
    await db.settings.put(settings);
  } catch (err) {
    console.error('Errore salvataggio impostazioni:', err);
  }
}

export async function exportBackupJson(): Promise<void> {
  const projects = await db.projects.toArray();
  const settings = (await db.settings.get('default')) ?? DEFAULT_SETTINGS;
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: 'Synapsi',
    settings,
    projects,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `synapsi-backup-${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function importBackupJson(
  rawText: string,
  mode: 'merge' | 'replace'
): Promise<{ projects: Project[]; settings: AppSettings; importedCount: number }> {
  const parsed = JSON.parse(rawText) as Partial<BackupPayload>;
  if (!parsed || !Array.isArray(parsed.projects)) {
    throw new Error('Il file JSON non contiene un backup Synapsi valido.');
  }

  // Validate basic structure of every project
  const validProjects: Project[] = parsed.projects.filter(
    (p): p is Project =>
      Boolean(p && typeof p.id === 'string' && typeof p.title === 'string' && p.nodes && p.rootId)
  );

  if (mode === 'replace') {
    await db.projects.clear();
  }
  if (validProjects.length > 0) {
    await db.projects.bulkPut(validProjects);
  }

  let settings = (await db.settings.get('default')) ?? DEFAULT_SETTINGS;
  if (parsed.settings && typeof parsed.settings === 'object') {
    settings = { ...DEFAULT_SETTINGS, ...parsed.settings, id: 'default' };
    await db.settings.put(settings);
  }

  localStorage.setItem('synapsi_initialized_v1', 'true');
  const allProjects = await db.projects.toArray();
  allProjects.sort((a, b) => b.updatedAt - a.updatedAt);

  return {
    projects: allProjects,
    settings,
    importedCount: validProjects.length,
  };
}
