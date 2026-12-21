import React, { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  Copy,
  DatabaseBackup,
  FileSignature,
  FileUp,
  FolderKanban,
  LayoutGrid,
  Moon,
  Network,
  PenTool,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BoardTask,
  MapViewMode,
  PaletteId,
  PlannerBucket,
  Project,
  ProjectType,
} from '../types/mindmap';
import { BRANCH_PALETTES } from '../utils/palette';
import { ProjectPreviewSvg } from './ProjectPreviewSvg';
import { MyPlannerView } from './MyPlannerView';
import { NeuroSettingsPopover } from './NeuroSettingsPopover';
import { PomodoroState, PomodoroTimer } from './PomodoroTimer';
import { PWAInstallButton } from './PWAInstallButton';

type SidebarSection = 'all' | 'planner' | 'pdf_forms' | 'favorites' | 'trash' | 'settings';
type TypeFilter = 'all' | ProjectType;

interface DashboardProps {
  projects: Project[];
  settings: AppSettings;
  pomodoro: PomodoroState;
  onOpenProject: (projectId: string) => void;
  onCreateProject: (opts: {
    title: string;
    type: ProjectType;
    initialView?: MapViewMode;
    template?: 'blank' | 'strategy' | 'study';
  }) => void;
  onToggleFavorite: (projectId: string) => void;
  onDuplicateProject: (projectId: string) => void;
  onMoveToTrash: (projectId: string) => void;
  onRestoreFromTrash: (projectId: string) => void;
  onDeletePermanently: (projectId: string) => void;
  onEmptyTrash: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenBackupModal: () => void;
  onOpenAiPromptModal: () => void;
  onOpenImportDocModal: () => void;
  onRestoreDemoProjects: () => void;
  onUpdatePlannerTask: (projectId: string, taskId: string, patch: Partial<BoardTask>) => void;
  onQuickCreatePlannerTask: (
    targetBoardId: string | null,
    bucket: PlannerBucket,
    title: string
  ) => void;
  onOpenProjectAtTask: (projectId: string, taskId: string) => void;
  onOpenProjectAtNode: (projectId: string, nodeId: string) => void;
}

const TYPE_LABELS: Record<ProjectType, string> = {
  mindmap: 'Mappa Mentale',
  whiteboard: 'Lavagna',
  taskboard: 'Task Board',
  pdf_form: 'Compilazione & Firma',
};

const VIEW_LABELS: Record<MapViewMode, string> = {
  organic: 'Organica',
  speed: 'Speed Map',
  radial: 'Radiale',
  capture: 'Capture Map',
  whiteboard: 'Lavagna Infinita',
  kanban: 'Task Board',
  pdf_form: 'PDF & Firma',
};

function formatDateIt(ts: number): string {
  try {
    return new Intl.DateTimeFormat('it-IT', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

function getProjectProgress(project: Project): number {
  if (project.type === 'pdf_form') {
    const fields = project.pdfForm?.fields ?? [];
    if (fields.length === 0) return 0;
    const filled = fields.filter(
      (f) =>
        (f.kind === 'signature' && Boolean(f.signatureDataUrl)) ||
        (f.kind !== 'signature' && Boolean(f.value.trim()))
    ).length;
    return Math.round((filled / fields.length) * 100);
  }
  if (project.type === 'taskboard' && project.taskBoard && project.taskBoard.tasks.length > 0) {
    const sum = project.taskBoard.tasks.reduce((acc, t) => acc + (t.progress || 0), 0);
    return Math.round(sum / project.taskBoard.tasks.length);
  }
  const list = Object.values(project.nodes);
  if (list.length === 0) return 0;
  const sum = list.reduce((acc, n) => acc + (n.progress || 0), 0);
  return Math.round(sum / list.length);
}

export const Dashboard: React.FC<DashboardProps> = ({
  projects,
  settings,
  pomodoro,
  onOpenProject,
  onCreateProject,
  onToggleFavorite,
  onDuplicateProject,
  onMoveToTrash,
  onRestoreFromTrash,
  onDeletePermanently,
  onEmptyTrash,
  onUpdateSettings,
  onOpenBackupModal,
  onOpenAiPromptModal,
  onOpenImportDocModal,
  onRestoreDemoProjects,
  onUpdatePlannerTask,
  onQuickCreatePlannerTask,
  onOpenProjectAtTask,
  onOpenProjectAtNode,
}) => {
  const [section, setSection] = useState<SidebarSection>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // New Project Modal State
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<ProjectType>('mindmap');
  const [newInitialView, setNewInitialView] = useState<MapViewMode>(settings.defaultView);
  const [newTemplate, setNewTemplate] = useState<'blank' | 'strategy' | 'study'>('blank');

  const counts = useMemo(() => {
    const active = projects.filter((p) => !p.isTrashed);
    const openPlannerTasks = active.reduce((sum, p) => {
      if (!p.taskBoard) return sum;
      return sum + p.taskBoard.tasks.filter((t) => t.progress < 100).length;
    }, 0);
    return {
      all: active.length,
      planner: openPlannerTasks,
      pdfForms: active.filter((p) => p.type === 'pdf_form').length,
      favorites: active.filter((p) => p.isFavorite).length,
      trash: projects.filter((p) => p.isTrashed).length,
    };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (section === 'trash') return p.isTrashed;
        if (p.isTrashed) return false;
        if (section === 'pdf_forms') {
          if (p.type !== 'pdf_form') return false;
        } else {
          if (section === 'favorites' && !p.isFavorite) return false;
          if (typeFilter !== 'all' && p.type !== typeFilter) return false;
        }
        if (!q) return true;
        if (p.title.toLowerCase().includes(q)) return true;
        if (p.pdfForm?.fileName?.toLowerCase().includes(q)) return true;
        return Object.values(p.nodes).some(
          (n) => n.text.toLowerCase().includes(q) || n.notes.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [projects, section, typeFilter, searchQuery]);

  const openCreateModal = (forcedType?: ProjectType) => {
    const chosenType: ProjectType =
      forcedType ??
      (section === 'pdf_forms'
        ? 'pdf_form'
        : typeFilter === 'all'
          ? 'mindmap'
          : typeFilter);
    setNewTitle('');
    setNewType(chosenType);
    setNewInitialView(
      chosenType === 'pdf_form'
        ? 'pdf_form'
        : chosenType === 'whiteboard'
          ? 'whiteboard'
          : chosenType === 'taskboard'
            ? 'kanban'
            : settings.defaultView
    );
    setNewTemplate('blank');
    setNewModalOpen(true);
  };

  const handleSubmitNewProject = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateProject({
      title: newTitle.trim() || `Nuova ${TYPE_LABELS[newType]}`,
      type: newType,
      initialView:
        newType === 'mindmap'
          ? newInitialView
          : newType === 'pdf_form'
            ? 'pdf_form'
            : newType === 'whiteboard'
              ? 'whiteboard'
              : 'kanban',
      template: newTemplate,
    });
    setNewModalOpen(false);
  };

  const sectionTitle =
    section === 'all'
      ? 'Tutti i Progetti'
      : section === 'planner'
        ? 'Il mio Planner'
        : section === 'pdf_forms'
          ? 'Compilazione & Firma'
          : section === 'favorites'
            ? 'Preferiti'
            : section === 'trash'
              ? 'Cestino'
              : 'Impostazioni';

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-slate-50 dark:bg-slate-950 synapsi-canvas-bg text-slate-900 dark:text-slate-100">
      {/* Left Fixed Desktop Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 synapsi-surface flex flex-col">
        {/* Brand */}
        <div className="h-16 px-5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <span
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Synapsi
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings(
                settings.theme === 'dark'
                  ? { theme: 'light', tintPreset: 'default' }
                  : { theme: 'dark', tintPreset: 'dark' }
              )
            }
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={settings.theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
          >
            {settings.theme === 'dark' ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 p-3 space-y-1">
          <button
            type="button"
            onClick={() => setSection('all')}
            className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between transition-colors ${
              section === 'all'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <LayoutGrid className="w-4 h-4" />
              Tutti i Progetti
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{counts.all}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('planner')}
            className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between transition-colors ${
              section === 'planner'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <CalendarCheck2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Il mio Planner
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{counts.planner}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('pdf_forms')}
            className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between transition-colors ${
              section === 'pdf_forms'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <FileSignature className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Compilazione & Firma
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{counts.pdfForms}</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('favorites')}
            className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between transition-colors ${
              section === 'favorites'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Star className="w-4 h-4" />
              Preferiti
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {counts.favorites}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSection('trash')}
            className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between transition-colors ${
              section === 'trash'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Trash2 className="w-4 h-4" />
              Cestino
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{counts.trash}</span>
          </button>

          <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSection('settings')}
              className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors ${
                section === 'settings'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Settings className="w-4 h-4" />
              Impostazioni
            </button>
          </div>
        </nav>

        {/* Bottom Local Backup Button */}
        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
          <button
            type="button"
            onClick={onOpenBackupModal}
            className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <DatabaseBackup className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            Esporta/Importa Backup JSON
          </button>
          <PWAInstallButton />
          <p className="text-[11px] text-center text-slate-400 dark:text-slate-500">
            Archivio 100% locale · Salvataggio automatico
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-16 px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 synapsi-surface flex items-center justify-between gap-4 shrink-0 z-20">
          <h1
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {sectionTitle}
          </h1>

          <div className="flex items-center gap-2.5 min-w-0">
            {section !== 'settings' && (
              <>
                {/* Live Search */}
                <div className="relative w-56 xl:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      section === 'planner'
                        ? 'Cerca task, board o #tag...'
                        : 'Cerca progetti o nodi...'
                    }
                    className="w-full pl-9 pr-8 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {section === 'trash' ? (
                  counts.trash > 0 && (
                    <button
                      type="button"
                      onClick={onEmptyTrash}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap shrink-0"
                    >
                      Svuota Cestino
                    </button>
                  )
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onOpenImportDocModal}
                      className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      title="Importa .txt, .md o testo lungo in Mappa Mentale"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      Importa
                    </button>
                    <button
                      type="button"
                      onClick={onOpenAiPromptModal}
                      className="px-3 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-950/70 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      title="Genera un'intera mappa mentale modificabile da un prompt"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Crea Mappa da Prompt
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal()}
                      className="px-3.5 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      {section === 'pdf_forms' ? 'Nuovo PDF' : 'Nuovo'}
                    </button>
                  </div>
                )}

                <div className="w-px h-5 bg-slate-200 dark:bg-slate-800 shrink-0" />
              </>
            )}

            {/* Always-accessible Pomodoro & Neuro-Settings */}
            <PomodoroTimer pomodoro={pomodoro} />
            <NeuroSettingsPopover settings={settings} onUpdateSettings={onUpdateSettings} />
          </div>
        </header>

        {/* Body Viewport */}
        <div className="flex-1 overflow-y-auto px-8 py-6">
          {section === 'settings' ? (
            <div className="max-w-2xl space-y-8">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Aspetto e Area di Lavoro
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Tutte le preferenze vengono salvate immediatamente in IndexedDB sul tuo browser.
                </p>

                <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                  {/* Tema */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Tema interfaccia</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Scegli tra superfici luminose ad alta leggibilità o modalità scura.
                      </div>
                    </div>
                    <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ theme: 'light', tintPreset: 'default' })}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                          settings.theme === 'light'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Chiaro
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ theme: 'dark', tintPreset: 'dark' })}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                          settings.theme === 'dark'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Scuro
                      </button>
                    </div>
                  </div>

                  {/* Vista Predefinita */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Vista predefinita nuove mappe</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Imposta lo stile iniziale quando crei una nuova Mappa Mentale.
                      </div>
                    </div>
                    <select
                      value={settings.defaultView}
                      onChange={(e) =>
                        onUpdateSettings({
                          defaultView: e.target.value as AppSettings['defaultView'],
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    >
                      <option value="organic">Mappa Organica (Tony Buzan)</option>
                      <option value="speed">Speed Map (Tastiera)</option>
                      <option value="radial">Mappa Radiale (Anelli)</option>
                      <option value="capture">Capture Map (Bolle)</option>
                    </select>
                  </div>

                  {/* Griglia Canvas */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Sfondo foglio di lavoro</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Stile della griglia sul canvas vettoriale.
                      </div>
                    </div>
                    <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {(
                        [
                          { id: 'dots', label: 'Puntini' },
                          { id: 'lines', label: 'Griglia' },
                          { id: 'none', label: 'Pulito' },
                        ] as const
                      ).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => onUpdateSettings({ gridStyle: g.id })}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                            settings.gridStyle === g.id
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Palette Rami */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Palette automatica dei rami</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Colorazione automatica assegnata a ciascun ramo principale.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {(Object.keys(BRANCH_PALETTES) as PaletteId[]).map((pid) => {
                        const pal = BRANCH_PALETTES[pid];
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => onUpdateSettings({ paletteId: pid })}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors ${
                              settings.paletteId === pid
                                ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex -space-x-1">
                              {pal.colors.slice(0, 4).map((c) => (
                                <span
                                  key={c}
                                  className="w-2.5 h-2.5 rounded-full border border-white dark:border-slate-900"
                                  style={{ backgroundColor: c }}
                                />
                              ))}
                            </span>
                            {pal.name.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Stilo / Penna */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Disegno automatico con penna/stilo</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Quando rileva una penna digitale (Pointer Events), disegna direttamente sul
                        foglio senza cambiare strumento.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ stylusDrawByDefault: !settings.stylusDrawByDefault })
                      }
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                        settings.stylusDrawByDefault
                          ? 'bg-blue-600'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                          settings.stylusDrawByDefault ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Dati e Backup */}
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Archivio Locale e Backup
                </h2>
                <div className="mt-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium">Backup portatile in formato JSON</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Esporta periodicamente le tue mappe per conservarle sul disco o trasferirle su
                      un altro computer.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenBackupModal}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors"
                    >
                      Esporta / Importa JSON
                    </button>
                    <button
                      type="button"
                      onClick={onRestoreDemoProjects}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      Aggiungi progetti dimostrativi
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : section === 'planner' ? (
            <MyPlannerView
              projects={projects}
              searchQuery={searchQuery}
              onUpdatePlannerTask={onUpdatePlannerTask}
              onQuickCreatePlannerTask={onQuickCreatePlannerTask}
              onOpenProjectAtTask={onOpenProjectAtTask}
              onOpenProjectAtNode={onOpenProjectAtNode}
            />
          ) : (
            <div className="space-y-6">
              {/* Segmented Filter Bar (for Tutti & Preferiti) */}
              {section !== 'trash' && section !== 'pdf_forms' && (
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/60 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: 'Tutti i tipi' },
                        { id: 'mindmap', label: 'Mappa Mentale' },
                        { id: 'whiteboard', label: 'Lavagna' },
                        { id: 'taskboard', label: 'Task Board' },
                        { id: 'pdf_form', label: 'Compilazione & Firma' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTypeFilter(f.id)}
                        className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          typeFilter === f.id
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {filteredProjects.length}{' '}
                    {filteredProjects.length === 1 ? 'progetto' : 'progetti'}
                  </div>
                </div>
              )}

              {/* Dedicated Header Strip for Compilazione & Firma Section */}
              {section === 'pdf_forms' && (
                <div className="flex flex-wrap items-center justify-between gap-4 pb-2 border-b border-slate-200/80 dark:border-slate-800">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Documenti PDF da compilare e firmare
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Carica qualsiasi PDF, attiva l’OCR per rilevare le domande, firma graficamente
                      ed esporta il documento pronto.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreateModal('pdf_form')}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <FileSignature className="w-3.5 h-3.5" />
                    Nuovo PDF da Compilare
                  </button>
                </div>
              )}

              {/* Projects Grid */}
              {filteredProjects.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {filteredProjects.map((proj) => {
                    const nodeCount = Object.keys(proj.nodes).length;
                    const avgProgress = getProjectProgress(proj);

                    return (
                      <div
                        key={proj.id}
                        onClick={() => {
                          if (!proj.isTrashed) onOpenProject(proj.id);
                        }}
                        className={`group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden transition-all flex flex-col ${
                          proj.isTrashed
                            ? 'opacity-90'
                            : 'cursor-pointer hover:border-blue-500/60 hover:shadow-md'
                        }`}
                      >
                        {/* Live SVG Miniature Preview */}
                        <div className="h-40 bg-slate-50/90 dark:bg-slate-950/70 border-b border-slate-100 dark:border-slate-800/80 relative p-2 overflow-hidden">
                          <ProjectPreviewSvg project={proj} paletteId={settings.paletteId} />

                          {/* Hover Quick Actions */}
                          {!proj.isTrashed && (
                            <div
                              className="absolute top-2.5 right-2.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => onToggleFavorite(proj.id)}
                                className="p-1.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-amber-500 shadow-xs"
                                title={
                                  proj.isFavorite ? 'Rimuovi dai Preferiti' : 'Aggiungi ai Preferiti'
                                }
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    proj.isFavorite ? 'fill-amber-400 text-amber-500' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateProject(proj.id)}
                                className="p-1.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-blue-600 shadow-xs"
                                title="Duplica progetto"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onMoveToTrash(proj.id)}
                                className="p-1.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 shadow-xs"
                                title="Sposta nel Cestino"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Card Info — Clean unboxed metadata, zero static pills */}
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-1">
                                {proj.title}
                              </h3>
                              {proj.isFavorite && !proj.isTrashed && (
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0 mt-0.5" />
                              )}
                            </div>

                            <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <span>{TYPE_LABELS[proj.type]}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {proj.type === 'pdf_form'
                                  ? proj.pdfForm?.pageCount
                                    ? `${proj.pdfForm.pageCount} ${
                                        proj.pdfForm.pageCount === 1 ? 'pagina' : 'pagine'
                                      }`
                                    : 'In attesa di PDF'
                                  : proj.type === 'taskboard' && proj.taskBoard
                                    ? proj.taskBoard.activeSubView === 'canvas'
                                      ? 'Canvas Bolle'
                                      : proj.taskBoard.activeSubView === 'gantt'
                                        ? 'Gantt'
                                        : 'Kanban'
                                    : VIEW_LABELS[proj.activeView]}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {proj.type === 'pdf_form'
                                  ? `${proj.pdfForm?.fields.length ?? 0} campi`
                                  : proj.type === 'taskboard' && proj.taskBoard
                                    ? `${proj.taskBoard.tasks.length} task`
                                    : `${nodeCount} nodi`}
                              </span>
                            </div>
                          </div>

                          {proj.isTrashed ? (
                            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                              <button
                                type="button"
                                onClick={() => onRestoreFromTrash(proj.id)}
                                className="flex-1 py-1.5 px-2.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 transition-colors"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Ripristina
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeletePermanently(proj.id)}
                                className="py-1.5 px-2.5 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                              >
                                Elimina
                              </button>
                            </div>
                          ) : (
                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
                              <span className="tabular-nums">{formatDateIt(proj.updatedAt)}</span>
                              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {avgProgress}% completato
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-20 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-white/50 dark:bg-slate-900/40">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {section === 'trash'
                      ? 'Il cestino è vuoto.'
                      : searchQuery
                        ? 'Nessun progetto corrisponde alla ricerca.'
                        : section === 'pdf_forms'
                          ? 'Non hai ancora creato nessun documento PDF da compilare e firmare.'
                          : section === 'favorites'
                            ? 'Non hai ancora aggiunto progetti ai Preferiti.'
                            : 'Nessun progetto in questa categoria.'}
                  </p>
                  {section !== 'trash' && (
                    <button
                      type="button"
                      onClick={() => openCreateModal()}
                      className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      {section === 'pdf_forms'
                        ? 'Crea il primo PDF da Compilare'
                        : 'Crea il tuo primo progetto'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Modal: + Nuovo Progetto */}
      {newModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setNewModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitNewProject}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Nuovo Progetto
              </h3>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Titolo del progetto
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Es. Piano Q1, Studio Esame, Idee Libro..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>

              {/* Project Type */}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                  Tipo di progetto
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: 'mindmap',
                        label: 'Mappa Mentale',
                        desc: '4 viste intercambiabili',
                        icon: Network,
                      },
                      {
                        id: 'whiteboard',
                        label: 'Lavagna',
                        desc: 'Bolle + Penna/Stilo',
                        icon: PenTool,
                      },
                      {
                        id: 'taskboard',
                        label: 'Task Board',
                        desc: 'Bolle, Kanban e Gantt',
                        icon: FolderKanban,
                      },
                      {
                        id: 'pdf_form',
                        label: 'Compilazione & Firma',
                        desc: 'PDF, Firma grafica e OCR',
                        icon: FileSignature,
                      },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = newType === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setNewType(item.id);
                          if (item.id === 'pdf_form') setNewInitialView('pdf_form');
                          else if (item.id === 'whiteboard') setNewInitialView('whiteboard');
                          else if (item.id === 'taskboard') setNewInitialView('kanban');
                          else setNewInitialView(settings.defaultView);
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 mb-2 ${
                            active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500'
                          }`}
                        />
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {item.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Initial View for Mind Map */}
              {newType === 'mindmap' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    Vista iniziale (sempre intercambiabile in seguito)
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'organic', label: 'Organica' },
                        { id: 'speed', label: 'Speed Map' },
                        { id: 'radial', label: 'Radiale' },
                        { id: 'capture', label: 'Capture' },
                      ] as const
                    ).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setNewInitialView(v.id)}
                        className={`py-2 px-2 text-xs font-medium rounded-md border transition-colors ${
                          newInitialView === v.id
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Starter Template (hidden for PDF Form projects) */}
              {newType !== 'pdf_form' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    Struttura di partenza
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'blank', label: 'Essenziale' },
                        { id: 'strategy', label: 'Piano Progetto' },
                        { id: 'study', label: 'Studio & Appunti' },
                      ] as const
                    ).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setNewTemplate(tpl.id)}
                        className={`py-1.5 px-3 text-xs font-medium rounded-md border transition-colors ${
                          newTemplate === tpl.id
                            ? 'border-blue-600 text-blue-700 dark:text-blue-300 bg-blue-50/50 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
              >
                Crea e Apri
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
