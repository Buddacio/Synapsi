export type ProjectType = 'mindmap' | 'whiteboard' | 'taskboard' | 'pdf_form';

export type MapViewMode = 'organic' | 'speed' | 'radial' | 'capture' | 'whiteboard' | 'kanban' | 'pdf_form';

export type NodeShape =
  | 'pill'
  | 'rounded'
  | 'ellipse'
  | 'bubble'
  | 'diamond'
  | 'underline';

export type NodeFont =
  | 'Plus Jakarta Sans'
  | 'Bricolage Grotesque'
  | 'DM Sans'
  | 'Playfair Display'
  | 'JetBrains Mono';

export interface Point2D {
  x: number;
  y: number;
}

export interface InkPoint {
  x: number;
  y: number;
  pressure: number;
}

export interface InkStroke {
  id: string;
  color: string;
  width: number;
  points: InkPoint[];
}

export interface CustomLink {
  id: string;
  sourceId: string;
  targetId: string;
  label?: string;
  color?: string;
}

export interface MindNode {
  id: string;
  parentId: string | null;
  text: string;
  order: number;
  color?: string;
  shape: NodeShape;
  font: NodeFont;
  fontSize: number;
  icon?: string;
  image?: string;
  notes: string;
  progress: number; // 0 to 100
  collapsed?: boolean;
  organicPos?: Point2D;
  capturePos?: Point2D;
  radialWeight?: number; // relative angular weight in Radial Map
  linkedTask?: {
    projectId: string;
    taskId: string;
  };
}

// --- AYOA Project Management & Task Board Types ---

export type TaskBoardSubView = 'canvas' | 'kanban' | 'gantt';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type PlannerBucket = 'now' | 'next' | 'soon';

export interface TaskChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TaskCategory {
  id: string;
  title: string;
  color: string;
  order: number;
  canvasPos: Point2D;
  canvasRadius: number;
}

export interface BoardTask {
  id: string;
  categoryId: string;
  title: string;
  notes: string;
  progress: number; // 0 to 100
  priority: TaskPriority;
  startDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  isMilestone?: boolean;
  tags: string[];
  checklist: TaskChecklistItem[];
  plannerBucket: PlannerBucket;
  order: number;
  canvasOffset?: Point2D;
  linkedNode?: {
    projectId: string;
    nodeId: string;
  };
}

export interface TaskBoardData {
  activeSubView: TaskBoardSubView;
  categories: TaskCategory[];
  tasks: BoardTask[];
}

// --- Infinite Whiteboard Types ---

export type WhiteboardGridStyle = 'dots' | 'grid' | 'blank';

export type WhiteboardShapeKind = 'rect' | 'ellipse' | 'triangle' | 'diamond';

export interface WhiteboardPathBinding {
  targetType: 'stroke' | 'line' | 'connector';
  targetId: string;
  /** Normalized arc-length position along the left-to-right oriented curve (0..1) */
  offsetRatio: number;
  /** Perpendicular offset from the curve in px (negative = above curve, positive = below) */
  dy: number;
}

export interface WhiteboardItem {
  id: string;
  kind: 'sticky' | 'shape' | 'text' | 'image' | 'line';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  shapeType?: WhiteboardShapeKind;
  // For straight lines & arrows (relative or world coords stored as world start/end)
  lineStart?: Point2D;
  lineEnd?: Point2D;
  hasArrowEnd?: boolean;
  // For AI generated or uploaded images
  imageDataUrl?: string;
  imagePrompt?: string;
  imageStyle?: string;
  // Typography
  fontFamily?: NodeFont;
  fontSize?: number;
  // Rotation in degrees around item center (-180..180)
  rotation?: number;
  // Optional curve/branch binding so text follows a drawn stroke, line, or connector
  pathBinding?: WhiteboardPathBinding;
}

export interface WhiteboardConnector {
  id: string;
  sourceId: string;
  targetId: string;
  color: string;
  dashed?: boolean;
}

export interface WhiteboardStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  opacity: number;
  points: InkPoint[];
  /** Cumulative rotation in degrees (-180..180) applied to points around stroke center */
  rotation?: number;
}

export interface WhiteboardData {
  grid: WhiteboardGridStyle;
  items: WhiteboardItem[];
  connectors: WhiteboardConnector[];
  strokes: WhiteboardStroke[];
}

// --- PDF Form Filling, OCR & Graphical Signature Types ---

export type PdfFieldKind = 'text' | 'checkbox' | 'cross' | 'date' | 'signature';

export interface PdfPageDimension {
  width: number;
  height: number;
}

export interface PdfFormField {
  id: string;
  pageIndex: number;
  kind: PdfFieldKind;
  label: string;
  questionContext?: string;
  value: string;
  signatureDataUrl?: string;
  /** Normalized top-left coordinates and size in percentage of page (0..100) */
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  fontSize: number;
  color: string;
  bold?: boolean;
  uppercase?: boolean;
  fromOcr?: boolean;
}

export interface PdfInkStroke {
  id: string;
  pageIndex: number;
  color: string;
  width: number;
  points: Array<{ xPct: number; yPct: number }>;
}

export interface PdfOcrPageResult {
  pageIndex: number;
  extractedText: string;
  detectedCount: number;
  analyzedAt: number;
}

export interface PdfFormData {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  pageDimensions: PdfPageDimension[];
  fields: PdfFormField[];
  strokes: PdfInkStroke[];
  ocrPages: Record<number, PdfOcrPageResult>;
  firstPageThumb?: string;
}

export interface SavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: number;
}

export interface Project {
  id: string;
  title: string;
  description?: string;
  type: ProjectType;
  activeView: MapViewMode;
  isFavorite: boolean;
  isTrashed: boolean;
  trashedAt?: number;
  createdAt: number;
  updatedAt: number;
  rootId: string;
  nodes: Record<string, MindNode>;
  customLinks: CustomLink[];
  strokes: InkStroke[];
  whiteboard?: WhiteboardData;
  taskBoard?: TaskBoardData;
  pdfForm?: PdfFormData;
}

export type PaletteId = 'ayoa' | 'botanical' | 'studio';
export type AccessibilityFont = 'standard' | 'atkinson' | 'opendyslexic';
export type TintPreset = 'default' | 'pastel' | 'cream' | 'sepia' | 'dark';

export interface AppSettings {
  id: 'default';
  theme: 'light' | 'dark';
  defaultView: 'organic' | 'speed' | 'radial' | 'capture';
  gridStyle: 'dots' | 'lines' | 'none';
  paletteId: PaletteId;
  stylusDrawByDefault: boolean;
  readableFont?: NodeFont;
  accessibilityFont?: AccessibilityFont;
  letterSpacing?: number; // em (0..0.12)
  lineHeight?: number; // 1.3..2.0
  focusMode?: boolean;
  tintPreset?: TintPreset;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  app: 'Synapsi';
  settings: AppSettings;
  projects: Project[];
}
