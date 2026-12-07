import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useWestOwnerAccess } from './westAccount';

export type PluginCategory = 'canvas' | 'organization' | 'connections' | 'math' | 'reading' | 'focus' | 'core';

export type PluginPermission =
  | 'storage:local'
  | 'workspace:notes'
  | 'workspace:tasks'
  | 'workspace:courses'
  | 'files:export'
  | 'camera:capture'
  | 'clipboard:write'
  | 'network:sync';

export interface PluginSettingField {
  key: string;
  label: string;
  type: 'boolean' | 'number' | 'select' | 'text';
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
}

export interface WorkspacePluginDef {
  id: string;
  viewId: string;
  title: string;
  subtitle: string;
  description: string;
  category: PluginCategory;
  categoryLabel: string;
  badge?: string;
  accentColor: string;
  iconName:
    | 'Home'
    | 'Clock'
    | 'ListTodo'
    | 'NotebookPen'
    | 'Layers'
    | 'Calendar'
    | 'CalendarClock'
    | 'Music'
    | 'Bot'
    | 'GitFork'
    | 'PenTool'
    | 'Presentation'
    | 'Calculator'
    | 'Sigma'
    | 'ArrowLeftRight'
    | 'Quote'
    | 'Zap'
    | 'FileEdit'
    | 'Headphones'
    | 'GraduationCap'
    | 'Plug'
    | 'Activity'
    | 'AudioLines'
    | 'Mic'
    | 'CircleDot'
    | 'Captions'
    | 'Globe'
    | 'BookOpen'
    | 'BarChart3';
  isCore?: boolean;
  featured?: boolean;
  comingSoon?: boolean;
  ownerOnly?: boolean;
  features?: string[];
  defaultInstalled: boolean;
  author: string;
  version: string;
  permissions: PluginPermission[];
  defaultConfig?: Record<string, string | number | boolean>;
  settingsSchema?: PluginSettingField[];
}

export const PERMISSION_LABELS: Record<PluginPermission, string> = {
  'storage:local': 'Almacenamiento local aislado',
  'workspace:notes': 'Enviar contenido a Notas',
  'workspace:tasks': 'Leer tareas y entregas',
  'workspace:courses': 'Leer cursos y progreso',
  'files:export': 'Exportar mediante explorador nativo',
  'camera:capture': 'Captura con cámara del dispositivo',
  'clipboard:write': 'Copiar resultados al portapapeles',
  'network:sync': 'Sincronización y puente MCP',
};

export const WORKSPACE_PLUGINS_CATALOG: WorkspacePluginDef[] = [
  {
    id: 'inicio',
    viewId: 'inicio',
    title: 'Inicio',
    subtitle: 'Resumen diario y accesos directos',
    description: 'Actividad diaria, agenda, métricas y accesos rápidos.',
    category: 'core',
    categoryLabel: 'Base',
    accentColor: '#3576d0',
    iconName: 'Home',
    isCore: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.35.0',
    permissions: ['storage:local', 'workspace:tasks', 'workspace:notes', 'workspace:courses'],
  },
  {
    id: 'notas',
    viewId: 'notas',
    title: 'Notas',
    subtitle: 'Cuadernos, portadas, pestañas y editor enriquecido',
    description: 'Organiza apuntes por colecciones con iconos vectoriales, portadas personalizadas, pestañas, bloques LaTeX y buscador por contenido.',
    category: 'reading',
    categoryLabel: 'Espacio',
    accentColor: '#d4822a',
    iconName: 'NotebookPen',
    isCore: false,
    featured: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.35.0',
    permissions: ['storage:local', 'workspace:notes', 'files:export'],
    features: [
      'Vista galería y tabla con organización por colecciones',
      'Editor tipo Notion con íconos vectoriales, portadas y barra anclada',
      'Pestañas rápidas y búsqueda por título y contenido',
    ],
  },
  {
    id: 'pizarra',
    viewId: 'pizarra',
    title: 'Pizarra',
    subtitle: 'Lienzo infinito para diagramas, mapas y bocetos',
    description: 'Pizarra vectorial profesional con figuras geométricas, flechas, dibujo libre, puntero láser, borrador suave y gestor lateral de proyectos.',
    category: 'canvas',
    categoryLabel: 'Lienzo',
    accentColor: '#6965db',
    iconName: 'Presentation',
    featured: true,
    defaultInstalled: false,
    author: 'West',
    version: '3.6.0',
    permissions: ['storage:local', 'workspace:notes', 'files:export'],
    features: [
      'Lienzo infinito con ajuste magnético, puntos, cuadrícula o líneas horizontales',
      'Figuras, conectores, trazo libre, texto dinámico, borrador continuo y puntero láser',
      'Panel lateral deslizable de proyectos con exportación PNG/SVG/JSON',
    ],
    defaultConfig: {
      defaultBg: 'plain',
      toolLock: true,
      roughness: 1,
      defaultStrokeWidth: 2.5,
    },
    settingsSchema: [
      {
        key: 'defaultBg',
        label: 'Fondo inicial de nuevas pizarras',
        type: 'select',
        options: [
          { value: 'plain', label: 'Liso' },
          { value: 'dots', label: 'Puntos sutiles' },
          { value: 'grid', label: 'Cuadrícula' },
          { value: 'lines', label: 'Líneas horizontales' },
        ],
      },
      { key: 'toolLock', label: 'Mantener herramienta activa tras dibujar', type: 'boolean' },
      {
        key: 'roughness',
        label: 'Estilo de trazado inicial',
        type: 'select',
        options: [
          { value: '0', label: 'Limpio' },
          { value: '1', label: 'Artista' },
          { value: '2', label: 'Boceto' },
        ],
      },
      { key: 'defaultStrokeWidth', label: 'Grosor inicial de trazo (px)', type: 'number', min: 1, max: 8, step: 0.5 },
    ],
  },
  {
    id: 'estudio',
    viewId: 'estudio',
    title: 'Estudio',
    subtitle: 'Pomodoro, cronómetro y analítica',
    description: 'Sesiones de enfoque vinculadas a tareas con contador flotante.',
    category: 'core',
    categoryLabel: 'Base',
    accentColor: '#d95b26',
    iconName: 'Clock',
    isCore: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.30.0',
    permissions: ['storage:local', 'workspace:tasks'],
  },
  {
    id: 'tareas',
    viewId: 'tareas',
    title: 'Tareas',
    subtitle: 'Entregas, subtareas y prioridades',
    description: 'Pendientes por curso, plazos y sincronización con Google Tasks.',
    category: 'core',
    categoryLabel: 'Base',
    accentColor: '#2ea043',
    iconName: 'ListTodo',
    isCore: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.30.0',
    permissions: ['storage:local', 'workspace:tasks', 'workspace:courses'],
  },
  {
    id: 'cursos',
    viewId: 'cursos',
    title: 'Cursos',
    subtitle: 'Asignaturas, flashcards y archivos',
    description: 'Espacio por curso con notas, tareas, temas y tarjetas.',
    category: 'core',
    categoryLabel: 'Base',
    accentColor: '#5468d4',
    iconName: 'Layers',
    isCore: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.30.0',
    permissions: ['storage:local', 'workspace:courses', 'files:export'],
  },
  {
    id: 'planificacion',
    viewId: 'planificacion',
    title: 'Planificador',
    subtitle: 'Calendario, horario y hábitos',
    description: 'Eventos recurrentes, horario semanal, hábitos y Google Calendar.',
    category: 'core',
    categoryLabel: 'Base',
    accentColor: '#1f8f82',
    iconName: 'Calendar',
    isCore: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.30.0',
    permissions: ['storage:local', 'workspace:tasks', 'network:sync'],
  },
  {
    id: 'musica',
    viewId: 'musica',
    title: 'Música',
    subtitle: 'Biblioteca, catálogos y letras',
    description: 'Reproductor local, radio, artistas y letras sincronizadas.',
    category: 'core',
    categoryLabel: 'Base',
    accentColor: '#c94a6a',
    iconName: 'Music',
    isCore: true,
    defaultInstalled: true,
    author: 'West',
    version: '6.30.0',
    permissions: ['storage:local', 'files:export'],
  },
  {
    id: 'plugin_grabadora',
    viewId: 'plugins:plugin_grabadora',
    title: 'Grabadora',
    subtitle: 'Estudio de voz profesional con detección de voz, ondas en vivo y doble vista sincronizada',
    description: 'Graba clases, reuniones e ideas con cadena DSP de estudio (filtro pasa-altos y compresor dinámico), detección de actividad vocal, marcadores en vivo y transcripción sincronizada en modo Por tiempos y modo Corrido iluminado palabra por palabra.',
    category: 'reading',
    categoryLabel: 'Audio & Voz',
    accentColor: '#ec4899',
    iconName: 'AudioLines',
    featured: true,
    features: [
      'Cadena DSP en tiempo real con filtro de ruido, compresor dinámico, pausa/reanudar y detector de voz (VAD)',
      'Forma de onda interactiva con regiones de voz, marcadores en vivo (tecla M) y exportación WAV/WebM/SRT',
      'Transcripción sincronizada en dos modos: Por tiempos y Corrido con iluminación karaoke palabra por palabra',
      'Búsqueda en transcripción, envío directo a Notas y respaldo offline sin conexión',
    ],
    defaultInstalled: false,
    author: 'West',
    version: '3.0.0',
    permissions: ['storage:local', 'workspace:notes', 'files:export'],
    defaultConfig: { maxMinutes: 30, enableShortcut: true },
    settingsSchema: [
      { key: 'maxMinutes', label: 'Límite de duración por grabación (min)', type: 'number', min: 1, max: 120, step: 1 },
      { key: 'enableShortcut', label: 'Activar atajo rápido Ctrl+Shift+F', type: 'boolean' },
    ],
  },
  {
    id: 'plugin_west_owner',
    viewId: 'plugins:plugin_west_owner',
    title: 'Centro West',
    subtitle: 'Dashboard de analítica compartida, usuarios y bandeja de sugerencias y errores',
    description: 'Panel ejecutivo con métricas de uso diario de los últimos 30 días, gráficas interactivas y bandeja de reportes de errores, sugerencias y propuestas.',
    category: 'connections',
    categoryLabel: 'Administración',
    badge: 'Privado',
    accentColor: '#10b981',
    iconName: 'BarChart3',
    isCore: false,
    featured: true,
    ownerOnly: true,
    defaultInstalled: false,
    author: 'West',
    version: '1.0.0',
    permissions: ['network:sync'],
    features: [
      'Bandeja filtrable por errores, sugerencias, propuestas y apartado',
      'Correo remitente, copia rápida y respuesta directa en un clic',
      'Gráfica y tabla de estudio, música y descargas compartidas (30 días)',
    ],
  },
  {
    id: 'ia',
    viewId: 'ia',
    title: 'Charvis IA',
    subtitle: 'Asistente académico inteligente · Próximamente',
    description: 'Asistente integrado con comprensión de apuntes, fórmulas y planificación. Disponible próximamente en West.',
    category: 'connections',
    categoryLabel: 'Inteligencia',
    badge: 'Próximamente',
    accentColor: '#7c5cbf',
    iconName: 'Bot',
    isCore: false,
    featured: true,
    comingSoon: true,
    defaultInstalled: false,
    author: 'West',
    version: 'Próximamente',
    permissions: ['storage:local', 'workspace:notes', 'workspace:tasks', 'network:sync'],
  },
];

export type PluginConfigMap = Record<string, Record<string, string | number | boolean>>;

export type PluginRemovalMode = 'keep_content' | 'delete_all';

export interface PendingPluginRemoval {
  mode: PluginRemovalMode;
  createdAt: number;
  expiresAt: number;
}

interface PluginsStoreState {
  installedIds: string[];
  sidebarOrder: string[];
  activeSubToolId: string | null;
  configs: PluginConfigMap;
  pendingRemovals: Record<string, PendingPluginRemoval>;
  errors: Record<string, string>;
}

const STORAGE_KEY = 'west_plugins_v2';
const IDB_BACKUP_KEY = 'west_plugins_v2_backup';
const SIDEBAR_ORDER_FALLBACK_KEY = 'west_sidebar_order_v1';
const CATALOG_BY_ID = new Map(WORKSPACE_PLUGINS_CATALOG.map(p => [p.id, p]));
const KEEP_CONTENT_CONFIG_GRACE_MS = 24 * 60 * 60 * 1000;
const DELETE_ALL_CONTENT_GRACE_MS = 14 * 24 * 60 * 60 * 1000;

interface SerializedPluginsPayload {
  installedIds: string[];
  sidebarOrder: string[];
  activeSubToolId: string | null;
  configs: PluginConfigMap;
  pendingRemovals: Record<string, PendingPluginRemoval>;
  updatedAt?: number;
}

function getDefaultConfigs(): PluginConfigMap {
  const configs: PluginConfigMap = {};
  for (const p of WORKSPACE_PLUGINS_CATALOG) {
    if (p.defaultConfig) configs[p.id] = { ...p.defaultConfig };
  }
  return configs;
}

function readInitialActiveSubTool(installedIds: string[]): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const saved = sessionStorage.getItem('west_active_tool_plugin')?.trim();
    return saved && installedIds.includes(saved) ? saved : null;
  } catch {
    return null;
  }
}

function createDefaultState(): PluginsStoreState {
  const installedIds = WORKSPACE_PLUGINS_CATALOG.filter(p => p.defaultInstalled && !p.comingSoon).map(p => p.id);
  return {
    installedIds,
    sidebarOrder: WORKSPACE_PLUGINS_CATALOG.map(p => p.id),
    activeSubToolId: readInitialActiveSubTool(installedIds),
    configs: getDefaultConfigs(),
    pendingRemovals: {},
    errors: {},
  };
}

function purgePluginContent(pluginId: string) {
  try {
    if (pluginId === 'pizarra') {
      window.dispatchEvent(new CustomEvent('west:purge-plugin-content', { detail: { id: 'pizarra' } }));
      localStorage.removeItem('west_angu_excalidraw_v1');
      localStorage.removeItem('west_excalidraw_boards_v1');
      void import('./boardProjects').then(store => store.purgeBoardProjects()).catch(() => {});
    } else if (pluginId === 'plugin_grabadora') {
      void import('./voiceClipStore')
        .then(m => m.purgeVoiceClips())
        .catch(() => {});
    } else if (pluginId === 'notas') {
      window.dispatchEvent(new CustomEvent('west:purge-plugin-content', { detail: { id: 'notas' } }));
    }
  } catch {
    /* ignore storage cleanup failures */
  }
}

function parseSerializedPayload(parsed: unknown): { loaded: PluginsStoreState; swept: boolean; updatedAt: number } | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Partial<SerializedPluginsPayload>;
  const defaultInstalled = WORKSPACE_PLUGINS_CATALOG.filter(p => p.defaultInstalled && !p.comingSoon).map(p => p.id);
  const defaultOrder = WORKSPACE_PLUGINS_CATALOG.map(p => p.id);
  const defaultConfigs = getDefaultConfigs();
  const validIds = new Set(WORKSPACE_PLUGINS_CATALOG.map(p => p.id));
  const installableIds = new Set(WORKSPACE_PLUGINS_CATALOG.filter(p => !p.comingSoon).map(p => p.id));

  const installedIds = Array.isArray(obj.installedIds)
    ? Array.from(new Set(obj.installedIds.filter((id: unknown): id is string => typeof id === 'string' && installableIds.has(id))))
    : defaultInstalled;
  if (!installedIds.includes('inicio')) installedIds.unshift('inicio');

  const savedOrder = Array.isArray(obj.sidebarOrder)
    ? Array.from(new Set(obj.sidebarOrder.filter((id: unknown): id is string => typeof id === 'string' && validIds.has(id))))
    : [];
  const missingOrder = defaultOrder.filter(id => !savedOrder.includes(id));

  const mergedConfigs: PluginConfigMap = { ...defaultConfigs };
  if (obj.configs && typeof obj.configs === 'object') {
    for (const [pluginId, cfg] of Object.entries(obj.configs as Record<string, unknown>)) {
      if (validIds.has(pluginId) && cfg && typeof cfg === 'object') {
        mergedConfigs[pluginId] = {
          ...(defaultConfigs[pluginId] || {}),
          ...(cfg as Record<string, string | number | boolean>),
        };
      }
    }
  }

  const pendingRemovals: Record<string, PendingPluginRemoval> = {};
  let swept = false;
  const now = Date.now();
  if (obj.pendingRemovals && typeof obj.pendingRemovals === 'object') {
    for (const [pluginId, entry] of Object.entries(obj.pendingRemovals as Record<string, unknown>)) {
      if (!validIds.has(pluginId) || !entry || typeof entry !== 'object') continue;
      const item = entry as Partial<PendingPluginRemoval>;
      if ((item.mode !== 'keep_content' && item.mode !== 'delete_all') || typeof item.expiresAt !== 'number') continue;
      if (installedIds.includes(pluginId)) {
        swept = true;
        continue;
      }
      if (now >= item.expiresAt) {
        swept = true;
        if (defaultConfigs[pluginId]) mergedConfigs[pluginId] = { ...defaultConfigs[pluginId] };
        else delete mergedConfigs[pluginId];
        if (item.mode === 'delete_all') {
          purgePluginContent(pluginId);
        }
      } else {
        pendingRemovals[pluginId] = {
          mode: item.mode,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : now,
          expiresAt: item.expiresAt,
        };
      }
    }
  }

  const loaded: PluginsStoreState = {
    installedIds,
    sidebarOrder: [...savedOrder, ...missingOrder],
    activeSubToolId: readInitialActiveSubTool(installedIds),
    configs: mergedConfigs,
    pendingRemovals,
    errors: {},
  };

  return {
    loaded,
    swept,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
  };
}

let hasLocalStorageRecord = false;
let lastUpdatedAt = 0;
let hasLocalMutation = false;

function serializeState(s: PluginsStoreState, updatedAt: number): SerializedPluginsPayload {
  return {
    installedIds: s.installedIds,
    sidebarOrder: s.sidebarOrder,
    activeSubToolId: null,
    configs: s.configs,
    pendingRemovals: s.pendingRemovals,
    updatedAt,
  };
}

function loadFallbackSidebarOrder(): string[] | null {
  try {
    const raw = localStorage.getItem(SIDEBAR_ORDER_FALLBACK_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const validIds = new Set(WORKSPACE_PLUGINS_CATALOG.map(p => p.id));
    const cleaned = Array.from(new Set(arr.filter((id: unknown): id is string => typeof id === 'string' && validIds.has(id))));
    if (cleaned.length === 0) return null;
    const missing = WORKSPACE_PLUGINS_CATALOG.map(p => p.id).filter(id => !cleaned.includes(id));
    return [...cleaned, ...missing];
  } catch {
    return null;
  }
}

function saveFallbackSidebarOrder(order: string[]) {
  try {
    localStorage.setItem(SIDEBAR_ORDER_FALLBACK_KEY, JSON.stringify(order));
  } catch {
    /* ignore */
  }
}

function loadInitialState(): PluginsStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      hasLocalStorageRecord = false;
      const fallback = createDefaultState();
      const savedOrder = loadFallbackSidebarOrder();
      if (savedOrder) {
        fallback.sidebarOrder = savedOrder;
      }
      return fallback;
    }
    const result = parseSerializedPayload(JSON.parse(raw));
    if (!result) {
      hasLocalStorageRecord = false;
      const fallback = createDefaultState();
      const savedOrder = loadFallbackSidebarOrder();
      if (savedOrder) {
        fallback.sidebarOrder = savedOrder;
      }
      return fallback;
    }
    hasLocalStorageRecord = true;
    lastUpdatedAt = result.updatedAt || 1;
    if (result.swept) {
      lastUpdatedAt = Date.now();
      const sweptPayload = serializeState(result.loaded, lastUpdatedAt);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sweptPayload));
      } catch {
        /* ignore */
      }
      mirrorToIndexedDb(sweptPayload);
    }
    return result.loaded;
  } catch {
    hasLocalStorageRecord = false;
    return createDefaultState();
  }
}

let state: PluginsStoreState = loadInitialState();
const listeners = new Set<() => void>();

// Isolated plugin event bus (decouples plugin widgets from core stores)
type PluginEventListener = (payload: unknown) => void;
const pluginEventListeners = new Map<string, Set<PluginEventListener>>();

export function emitPluginEvent(event: string, payload?: unknown) {
  const subs = pluginEventListeners.get(event);
  if (!subs) return;
  subs.forEach(fn => {
    try {
      fn(payload);
    } catch (err) {
      console.error(`[PluginBus:${event}]`, err);
    }
  });
}

export function onPluginEvent(event: string, listener: PluginEventListener): () => void {
  let set = pluginEventListeners.get(event);
  if (!set) {
    set = new Set();
    pluginEventListeners.set(event, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

const PLUGINS_DISK_KEY = 'plugins_v2';

function mirrorToIndexedDb(payload: SerializedPluginsPayload) {
  writeMirroredState(PLUGINS_DISK_KEY, IDB_BACKUP_KEY, payload, payload.updatedAt || Date.now());
}

function persistAndEmit() {
  hasLocalMutation = true;
  hasLocalStorageRecord = true;
  lastUpdatedAt = Date.now();
  const payload = serializeState(state, lastUpdatedAt);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore quota errors */
  }
  saveFallbackSidebarOrder(state.sidebarOrder);
  mirrorToIndexedDb(payload);
  listeners.forEach(l => l());
}

// Triple-persistence bootstrap: recover from native AppData JSON / IndexedDB backup if localStorage
// was cleared or stale, and mirror existing localStorage state so custom plugins & sidebar order always survive restarts/upgrades.
if (typeof window !== 'undefined') {
  void (async () => {
    try {
      const newer = await readNewestMirroredState<SerializedPluginsPayload>(
        PLUGINS_DISK_KEY,
        IDB_BACKUP_KEY,
        hasLocalStorageRecord ? lastUpdatedAt : -1
      );
      if (hasLocalMutation) return;
      if (newer && newer.data) {
        const parsed = parseSerializedPayload(newer.data);
        if (parsed && (!hasLocalStorageRecord || (parsed.updatedAt || newer.updatedAt) > lastUpdatedAt)) {
          state = { ...parsed.loaded, activeSubToolId: state.activeSubToolId, errors: state.errors };
          lastUpdatedAt = Math.max(parsed.updatedAt || 0, newer.updatedAt || 0) || Date.now();
          hasLocalStorageRecord = true;
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState(state, lastUpdatedAt)));
          } catch {
            /* ignore */
          }
          saveFallbackSidebarOrder(state.sidebarOrder);
          listeners.forEach(l => l());
          return;
        }
      }
      if (hasLocalStorageRecord) {
        mirrorToIndexedDb(serializeState(state, lastUpdatedAt || Date.now()));
        saveFallbackSidebarOrder(state.sidebarOrder);
      }
    } catch {
      /* ignore */
    }
  })();

  window.addEventListener('storage', (ev) => {
    if (ev.key !== STORAGE_KEY || !ev.newValue) return;
    try {
      const parsed = parseSerializedPayload(JSON.parse(ev.newValue));
      if (!parsed) return;
      if (parsed.updatedAt && parsed.updatedAt < lastUpdatedAt) return;
      state = { ...parsed.loaded, activeSubToolId: state.activeSubToolId, errors: state.errors };
      lastUpdatedAt = parsed.updatedAt || Date.now();
      hasLocalStorageRecord = true;
      saveFallbackSidebarOrder(state.sidebarOrder);
      listeners.forEach(l => l());
    } catch {
      /* ignore malformed cross-tab storage event */
    }
  });

  const flushSync = () => {
    if (!hasLocalStorageRecord && !hasLocalMutation) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState(state, lastUpdatedAt || Date.now())));
      saveFallbackSidebarOrder(state.sidebarOrder);
    } catch {
      /* ignore */
    }
  };
  window.addEventListener('pagehide', flushSync);
  window.addEventListener('beforeunload', flushSync);
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const pluginsStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot(): PluginsStoreState {
    return state;
  },
  isInstalled(id: string): boolean {
    return state.installedIds.includes(id);
  },
  getPluginConfig(id: string): Record<string, string | number | boolean> {
    const def = CATALOG_BY_ID.get(id)?.defaultConfig || {};
    return { ...def, ...(state.configs[id] || {}) };
  },
  setPluginConfig(id: string, patch: Record<string, string | number | boolean>) {
    const prev = pluginsStore.getPluginConfig(id);
    const next = { ...prev, ...patch };
    state = {
      ...state,
      configs: { ...state.configs, [id]: next },
    };
    persistAndEmit();
    emitPluginEvent(`config:${id}`, next);
  },
  resetPluginConfig(id: string) {
    const def = CATALOG_BY_ID.get(id)?.defaultConfig;
    const nextConfigs = { ...state.configs };
    if (def) {
      nextConfigs[id] = { ...def };
    } else {
      delete nextConfigs[id];
    }
    state = { ...state, configs: nextConfigs };
    persistAndEmit();
    emitPluginEvent(`reset:${id}`, def || {});
  },
  setPluginError(id: string, message: string | null) {
    const current = state.errors[id] || null;
    if (current === message) return;
    const nextErrors = { ...state.errors };
    if (message) nextErrors[id] = message;
    else delete nextErrors[id];
    state = { ...state, errors: nextErrors };
    listeners.forEach(l => l());
  },
  togglePlugin(id: string) {
    if (id === 'inicio' || CATALOG_BY_ID.get(id)?.comingSoon) return;
    const exists = state.installedIds.includes(id);
    if (exists) {
      pluginsStore.removePlugin(id, 'keep_content');
    } else {
      pluginsStore.installPlugin(id);
    }
  },
  toggleBlock(id: string) {
    pluginsStore.togglePlugin(id);
  },
  installPlugin(id: string) {
    const def = CATALOG_BY_ID.get(id);
    if (!def || def.comingSoon) return;
    const nextPending = { ...state.pendingRemovals };
    const hadPending = Boolean(nextPending[id]);
    delete nextPending[id];
    const nextInstalled = state.installedIds.includes(id)
      ? state.installedIds
      : [...state.installedIds, id];
    if (nextInstalled === state.installedIds && !hadPending) return;
    state = {
      ...state,
      installedIds: nextInstalled,
      pendingRemovals: nextPending,
    };
    persistAndEmit();
  },
  removePlugin(id: string, mode: PluginRemovalMode = 'keep_content') {
    if (id === 'inicio') return;
    const now = Date.now();
    const graceMs = mode === 'delete_all' ? DELETE_ALL_CONTENT_GRACE_MS : KEEP_CONTENT_CONFIG_GRACE_MS;
    const nextInstalled = state.installedIds.filter(x => x !== id);
    const nextSub = state.activeSubToolId === id ? null : state.activeSubToolId;
    state = {
      ...state,
      installedIds: nextInstalled,
      activeSubToolId: nextSub,
      pendingRemovals: {
        ...state.pendingRemovals,
        [id]: {
          mode,
          createdAt: now,
          expiresAt: now + graceMs,
        },
      },
    };
    persistAndEmit();
  },
  cancelPendingRemoval(id: string) {
    const def = CATALOG_BY_ID.get(id);
    if (!def || def.comingSoon) return;
    const nextPending = { ...state.pendingRemovals };
    delete nextPending[id];
    const nextInstalled = state.installedIds.includes(id)
      ? state.installedIds
      : [...state.installedIds, id];
    state = {
      ...state,
      installedIds: nextInstalled,
      pendingRemovals: nextPending,
    };
    persistAndEmit();
  },
  sweepExpiredRemovals() {
    const now = Date.now();
    let changed = false;
    const nextPending = { ...state.pendingRemovals };
    const nextConfigs = { ...state.configs };
    for (const [pluginId, entry] of Object.entries(state.pendingRemovals)) {
      if (now >= entry.expiresAt) {
        changed = true;
        delete nextPending[pluginId];
        const def = CATALOG_BY_ID.get(pluginId)?.defaultConfig;
        if (def) nextConfigs[pluginId] = { ...def };
        else delete nextConfigs[pluginId];
        if (entry.mode === 'delete_all') {
          purgePluginContent(pluginId);
        }
      }
    }
    if (changed) {
      state = { ...state, pendingRemovals: nextPending, configs: nextConfigs };
      persistAndEmit();
    }
  },
  uninstallPlugin(id: string) {
    pluginsStore.removePlugin(id, 'keep_content');
  },
  moveVisibleSidebarBlock(id: string, direction: 'up' | 'down', scopeIds?: string[]) {
    const visibleSet = new Set(
      scopeIds && scopeIds.length > 0
        ? scopeIds
        : state.installedIds.filter(pid => !CATALOG_BY_ID.get(pid)?.comingSoon)
    );
    const visibleOrder = state.sidebarOrder.filter(pid => visibleSet.has(pid));
    const visIdx = visibleOrder.indexOf(id);
    if (visIdx === -1) return;
    const targetVisIdx = direction === 'up' ? visIdx - 1 : visIdx + 1;
    if (targetVisIdx < 0 || targetVisIdx >= visibleOrder.length) return;
    const neighborId = visibleOrder[targetVisIdx];
    const order = [...state.sidebarOrder];
    const idxA = order.indexOf(id);
    const idxB = order.indexOf(neighborId);
    if (idxA === -1 || idxB === -1) return;
    order[idxA] = neighborId;
    order[idxB] = id;
    state = { ...state, sidebarOrder: order };
    persistAndEmit();
  },
  moveSidebarBlock(id: string, direction: 'up' | 'down') {
    pluginsStore.moveVisibleSidebarBlock(id, direction);
  },
  moveBlock(id: string, direction: 'up' | 'down') {
    pluginsStore.moveVisibleSidebarBlock(id, direction);
  },
  reorderSidebarBlocks(newOrderIds: string[]) {
    const validIds = new Set(WORKSPACE_PLUGINS_CATALOG.map(p => p.id));
    const filtered = newOrderIds.filter(id => validIds.has(id));
    const remaining = state.sidebarOrder.filter(id => !filtered.includes(id));
    const nextOrder = [...filtered, ...remaining];
    if (arraysEqual(state.sidebarOrder, nextOrder)) return;
    state = { ...state, sidebarOrder: nextOrder };
    persistAndEmit();
  },
  setActiveSubTool(id: string | null) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (id) sessionStorage.setItem('west_active_tool_plugin', id);
        else sessionStorage.removeItem('west_active_tool_plugin');
      }
    } catch {
      /* ignore */
    }
    if (state.activeSubToolId === id) return;
    state = { ...state, activeSubToolId: id };
    listeners.forEach(l => l());
  },
  resetDefaults() {
    const defaultInstalled = WORKSPACE_PLUGINS_CATALOG.filter(p => p.defaultInstalled && !p.comingSoon).map(p => p.id);
    const defaultOrder = WORKSPACE_PLUGINS_CATALOG.map(p => p.id);
    state = {
      installedIds: defaultInstalled,
      sidebarOrder: defaultOrder,
      activeSubToolId: null,
      configs: getDefaultConfigs(),
      pendingRemovals: {},
      errors: {},
    };
    persistAndEmit();
  },
};

export function usePluginsStore() {
  const snap = useSyncExternalStore(pluginsStore.subscribe, pluginsStore.getSnapshot, pluginsStore.getSnapshot);
  const isOwner = useWestOwnerAccess();

  const installedSet = useMemo(() => new Set(snap.installedIds), [snap.installedIds]);
  const isInstalled = useCallback((id: string) => installedSet.has(id), [installedSet]);

  const orderedCatalog = useMemo(
    () =>
      snap.sidebarOrder
        .map(id => CATALOG_BY_ID.get(id))
        .filter((p): p is WorkspacePluginDef => Boolean(p) && (!p!.ownerOnly || isOwner)),
    [snap.sidebarOrder, isOwner]
  );

  const sidebarBlocks = useMemo(
    () => orderedCatalog.filter(p => installedSet.has(p.id)),
    [orderedCatalog, installedSet]
  );

  const blocks = useMemo(
    () =>
      orderedCatalog.map(p => ({
        ...p,
        label: p.title,
        enabled: installedSet.has(p.id),
      })),
    [orderedCatalog, installedSet]
  );

  return useMemo(
    () => ({
      ...snap,
      catalog: orderedCatalog,
      sidebarBlocks,
      blocks,
      isInstalled,
      getPluginConfig: pluginsStore.getPluginConfig,
      setPluginConfig: pluginsStore.setPluginConfig,
      resetPluginConfig: pluginsStore.resetPluginConfig,
      setPluginError: pluginsStore.setPluginError,
      togglePlugin: pluginsStore.togglePlugin,
      toggleBlock: pluginsStore.togglePlugin,
      installPlugin: pluginsStore.installPlugin,
      removePlugin: pluginsStore.removePlugin,
      cancelPendingRemoval: pluginsStore.cancelPendingRemoval,
      sweepExpiredRemovals: pluginsStore.sweepExpiredRemovals,
      uninstallPlugin: pluginsStore.uninstallPlugin,
      moveVisibleSidebarBlock: pluginsStore.moveVisibleSidebarBlock,
      moveSidebarBlock: pluginsStore.moveVisibleSidebarBlock,
      moveBlock: pluginsStore.moveVisibleSidebarBlock,
      reorderSidebarBlocks: pluginsStore.reorderSidebarBlocks,
      setActiveSubTool: pluginsStore.setActiveSubTool,
      resetDefaults: pluginsStore.resetDefaults,
    }),
    [snap, orderedCatalog, sidebarBlocks, blocks, isInstalled]
  );
}
