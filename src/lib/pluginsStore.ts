import { useCallback, useMemo, useSyncExternalStore } from 'react';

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
    | 'BookOpen';
  isCore?: boolean;
  featured?: boolean;
  comingSoon?: boolean;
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
  {
    id: 'plugin_calculadora',
    viewId: 'plugins:plugin_calculadora',
    title: 'Calculadora',
    subtitle: 'Trigonometría, logaritmos y expresiones',
    description: 'Calculadora científica de precisión con expresiones y funciones.',
    category: 'math',
    categoryLabel: 'Cálculo',
    accentColor: '#3576d0',
    iconName: 'Calculator',
    defaultInstalled: false,
    author: 'West',
    version: '1.9.0',
    permissions: ['storage:local', 'clipboard:write'],
    defaultConfig: { precision: 8, angleUnit: 'rad' },
    settingsSchema: [
      { key: 'precision', label: 'Decimales de precisión', type: 'number', min: 2, max: 14, step: 1 },
      {
        key: 'angleUnit',
        label: 'Unidad angular predeterminada',
        type: 'select',
        options: [
          { value: 'rad', label: 'Radianes (rad)' },
          { value: 'deg', label: 'Grados (deg)' },
        ],
      },
    ],
  },
  {
    id: 'plugin_formulas',
    viewId: 'plugins:plugin_formulas',
    title: 'Formulario',
    subtitle: 'Referencia de Cálculo, Física y Química',
    description: 'Fórmulas clave copiables de cálculo, álgebra, física y química.',
    category: 'math',
    categoryLabel: 'Cálculo',
    accentColor: '#9b59b6',
    iconName: 'Sigma',
    defaultInstalled: false,
    author: 'West',
    version: '1.8.0',
    permissions: ['clipboard:write'],
    defaultConfig: { compactCards: false },
    settingsSchema: [
      { key: 'compactCards', label: 'Tarjetas compactas por área', type: 'boolean' },
    ],
  },
  {
    id: 'plugin_conversor',
    viewId: 'plugins:plugin_conversor',
    title: 'Conversor',
    subtitle: 'Longitud, masa y temperatura',
    description: 'Conversión instantánea entre magnitudes del SI e imperial.',
    category: 'math',
    categoryLabel: 'Cálculo',
    accentColor: '#1f8f82',
    iconName: 'ArrowLeftRight',
    defaultInstalled: false,
    author: 'West',
    version: '1.6.0',
    permissions: ['storage:local', 'clipboard:write'],
    defaultConfig: { precision: 4, defaultKind: 'length' },
    settingsSchema: [
      { key: 'precision', label: 'Decimales mostrados', type: 'number', min: 1, max: 10, step: 1 },
      {
        key: 'defaultKind',
        label: 'Magnitud inicial',
        type: 'select',
        options: [
          { value: 'length', label: 'Longitud' },
          { value: 'mass', label: 'Masa' },
          { value: 'temp', label: 'Temperatura' },
        ],
      },
    ],
  },
  {
    id: 'plugin_citas',
    viewId: 'plugins:plugin_citas',
    title: 'Citas APA/IEEE',
    subtitle: 'Bibliografía en APA 7, IEEE y MLA',
    description: 'Genera referencias bibliográficas limpias listas para copiar.',
    category: 'reading',
    categoryLabel: 'Lectura',
    accentColor: '#d4822a',
    iconName: 'Quote',
    defaultInstalled: false,
    author: 'West',
    version: '1.5.0',
    permissions: ['storage:local', 'clipboard:write'],
    defaultConfig: { defaultFormat: 'APA' },
    settingsSchema: [
      {
        key: 'defaultFormat',
        label: 'Formato predeterminado',
        type: 'select',
        options: [
          { value: 'APA', label: 'APA 7' },
          { value: 'IEEE', label: 'IEEE' },
          { value: 'MLA', label: 'MLA' },
        ],
      },
    ],
  },
  {
    id: 'plugin_rsvp',
    viewId: 'plugins:plugin_rsvp',
    title: 'Lectura RSVP',
    subtitle: 'Lectura rápida palabra por palabra',
    description: 'Entrenador visual de lectura de 150 a 850 palabras por minuto.',
    category: 'reading',
    categoryLabel: 'Lectura',
    accentColor: '#c94a6a',
    iconName: 'Zap',
    defaultInstalled: false,
    author: 'West',
    version: '1.4.0',
    permissions: ['storage:local'],
    defaultConfig: { defaultWpm: 320 },
    settingsSchema: [
      { key: 'defaultWpm', label: 'Velocidad inicial (PPM)', type: 'number', min: 150, max: 850, step: 25 },
    ],
  },
  {
    id: 'plugin_borrador',
    viewId: 'plugins:plugin_borrador',
    title: 'Borrador Rápido',
    subtitle: 'Bloc efímero con envío a Notas',
    description: 'Bloc instantáneo con autoguardado local y exportación a Notas.',
    category: 'organization',
    categoryLabel: 'Tiempo & Sync',
    accentColor: '#5468d4',
    iconName: 'FileEdit',
    defaultInstalled: false,
    author: 'West',
    version: '1.9.0',
    permissions: ['storage:local', 'workspace:notes'],
    defaultConfig: { defaultCourse: 'General' },
    settingsSchema: [
      { key: 'defaultCourse', label: 'Curso destino al guardar nota', type: 'text' },
    ],
  },
  {
    id: 'plugin_promedio',
    viewId: 'plugins:plugin_promedio',
    title: 'Promedio',
    subtitle: 'Cálculo ponderado de calificaciones',
    description: 'Simula promedios por porcentaje de evaluación y nota objetivo.',
    category: 'organization',
    categoryLabel: 'Tiempo & Sync',
    accentColor: '#2b9a66',
    iconName: 'GraduationCap',
    defaultInstalled: false,
    author: 'West',
    version: '1.7.0',
    permissions: ['storage:local'],
    defaultConfig: { scaleMax: 20, passingGrade: 11 },
    settingsSchema: [
      { key: 'scaleMax', label: 'Escala máxima de calificación', type: 'number', min: 5, max: 100, step: 1 },
      { key: 'passingGrade', label: 'Nota mínima aprobatoria', type: 'number', min: 1, max: 100, step: 0.5 },
    ],
  },
  {
    id: 'plugin_horario_temporal',
    viewId: 'plugins:plugin_horario_temporal',
    title: 'Horario Temporal',
    subtitle: 'Clase en curso, zonas y lector de foto',
    description: 'Carrusel temporal de clases con zonas horarias y lectura de imagen.',
    category: 'organization',
    categoryLabel: 'Tiempo & Sync',
    accentColor: '#3b82f6',
    iconName: 'CalendarClock',
    defaultInstalled: false,
    author: 'West',
    version: '2.1.0',
    permissions: ['storage:local', 'workspace:courses'],
    defaultConfig: { showInHome: true },
    settingsSchema: [
      { key: 'showInHome', label: 'Mostrar resumen en Inicio', type: 'boolean' },
    ],
  },
  {
    id: 'plugin_wire_conexiones',
    viewId: 'plugins:plugin_wire_conexiones',
    title: 'Sync & MCP',
    subtitle: 'Bóveda local, Drive y puente MCP',
    description: 'Respaldo real con Google Drive, puente MCP y verificación automática de integridad.',
    category: 'connections',
    categoryLabel: 'Conexiones',
    accentColor: '#10b981',
    iconName: 'Plug',
    defaultInstalled: false,
    author: 'West',
    version: '1.2.0',
    permissions: ['storage:local', 'network:sync', 'files:export'],
  },
  {
    id: 'plugin_metricas_informes',
    viewId: 'plugins:plugin_metricas_informes',
    title: 'Métricas 1–20',
    subtitle: 'Nota diaria del 1 al 20 e informes',
    description: 'Seguimiento semanal, avance de entregas y exportación HTML, Word (.doc) e impresión PDF.',
    category: 'focus',
    categoryLabel: 'Métricas',
    accentColor: '#f59e0b',
    iconName: 'Activity',
    defaultInstalled: false,
    author: 'West',
    version: '2.2.0',
    permissions: ['storage:local', 'workspace:tasks', 'workspace:courses', 'files:export'],
  },
  {
    id: 'plugin_habitos_anillos',
    viewId: 'plugins:plugin_habitos_anillos',
    title: 'Anillos de Hábitos',
    subtitle: 'Mañana, Tarde y Noche con anillos de progreso',
    description: 'Organiza tus hábitos en tres bloques diarios con anillos visuales, racha semanal y registro rápido.',
    category: 'focus',
    categoryLabel: 'Métricas',
    accentColor: '#10b981',
    iconName: 'CircleDot',
    defaultInstalled: false,
    author: 'West',
    version: '1.0.0',
    permissions: ['storage:local'],
    defaultConfig: { showWeeklyStrip: true },
    settingsSchema: [
      { key: 'showWeeklyStrip', label: 'Mostrar tira de constancia semanal (7 días)', type: 'boolean' },
    ],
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
    id: 'plugin_letras_sync',
    viewId: 'plugins:plugin_letras_sync',
    title: 'Letras Sync (.lrc)',
    subtitle: 'Desfase ±0.5s e importación de archivos .lrc',
    description: 'Sincroniza el tiempo de letras en cualquier pista musical con ajuste fino en segundos y visor LRC.',
    category: 'organization',
    categoryLabel: 'Tiempo & Sync',
    accentColor: '#c94a6a',
    iconName: 'Captions',
    defaultInstalled: false,
    author: 'West',
    version: '1.0.0',
    permissions: ['storage:local'],
    defaultConfig: { stepSeconds: 0.5 },
    settingsSchema: [
      { key: 'stepSeconds', label: 'Paso de ajuste rápido (s)', type: 'number', min: 0.1, max: 5, step: 0.1 },
    ],
  },
  {
    id: 'plugin_entorno_digital',
    viewId: 'plugins:plugin_entorno_digital',
    title: 'Entorno Digital',
    subtitle: 'YouTube, Gmail, Classroom, Drive y enlaces propios',
    description: 'Central de accesos rápidos a herramientas Google, aulas virtuales y enlaces de estudio.',
    category: 'connections',
    categoryLabel: 'Conexiones',
    accentColor: '#3576d0',
    iconName: 'Globe',
    defaultInstalled: false,
    author: 'West',
    version: '1.0.0',
    permissions: ['storage:local', 'network:sync'],
  },
  {
    id: 'plugin_biblioteca_recursos',
    viewId: 'plugins:plugin_biblioteca_recursos',
    title: 'Biblioteca IB / CNEB',
    subtitle: 'Recursos por asignatura y currículo académico',
    description: 'Índice unificado de materiales, guías y enlaces de tus cursos clasificados por IB, CNEB o Universidad.',
    category: 'reading',
    categoryLabel: 'Lectura',
    accentColor: '#5468d4',
    iconName: 'BookOpen',
    defaultInstalled: false,
    author: 'West',
    version: '1.0.0',
    permissions: ['storage:local', 'workspace:courses'],
    defaultConfig: { defaultCurriculum: 'all' },
    settingsSchema: [
      {
        key: 'defaultCurriculum',
        label: 'Filtro curricular inicial',
        type: 'select',
        options: [
          { value: 'all', label: 'Todos los cursos' },
          { value: 'IB', label: 'Bachillerato Internacional (IB)' },
          { value: 'CNEB', label: 'Currículo Nacional (CNEB)' },
          { value: 'Universidad', label: 'Universidad / Pregrado' },
        ],
      },
    ],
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

function createDefaultState(): PluginsStoreState {
  return {
    installedIds: WORKSPACE_PLUGINS_CATALOG.filter(p => p.defaultInstalled && !p.comingSoon).map(p => p.id),
    sidebarOrder: WORKSPACE_PLUGINS_CATALOG.map(p => p.id),
    activeSubToolId: null,
    configs: getDefaultConfigs(),
    pendingRemovals: {},
    errors: {},
  };
}

function purgePluginContent(pluginId: string) {
  try {
    if (pluginId === 'pizarra') {
      localStorage.removeItem('west_angu_excalidraw_v1');
      localStorage.removeItem('west_excalidraw_boards_v1');
    } else if (pluginId === 'plugin_grabadora') {
      void import('idb-keyval')
        .then(m => m.del('west_voice_clips_v1'))
        .catch(() => {});
    } else if (pluginId === 'notas') {
      window.dispatchEvent(new CustomEvent('west:purge-plugin-content', { detail: { id: 'notas' } }));
    } else if (pluginId === 'plugin_borrador') {
      localStorage.removeItem('west_scratchpad_v1');
      localStorage.removeItem('west_angu_scratchpad');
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
    activeSubToolId: null,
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

function loadInitialState(): PluginsStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      hasLocalStorageRecord = false;
      return createDefaultState();
    }
    const result = parseSerializedPayload(JSON.parse(raw));
    if (!result) {
      hasLocalStorageRecord = false;
      return createDefaultState();
    }
    hasLocalStorageRecord = true;
    lastUpdatedAt = result.updatedAt || 1;
    if (result.swept) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState(result.loaded, Date.now())));
      } catch {
        /* ignore */
      }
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
  mirrorToIndexedDb(payload);
  listeners.forEach(l => l());
}

// Triple-persistence bootstrap: recover from native AppData JSON / IndexedDB backup if localStorage
// was cleared or stale, and mirror existing localStorage state so custom plugins always survive restarts/upgrades.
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
          state = parsed.loaded;
          lastUpdatedAt = Math.max(parsed.updatedAt || 0, newer.updatedAt || 0) || Date.now();
          hasLocalStorageRecord = true;
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState(state, lastUpdatedAt)));
          } catch {
            /* ignore */
          }
          listeners.forEach(l => l());
          return;
        }
      }
      if (hasLocalStorageRecord) {
        mirrorToIndexedDb(serializeState(state, lastUpdatedAt || Date.now()));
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
      state = { ...parsed.loaded, errors: state.errors };
      lastUpdatedAt = parsed.updatedAt || Date.now();
      hasLocalStorageRecord = true;
      listeners.forEach(l => l());
    } catch {
      /* ignore malformed cross-tab storage event */
    }
  });

  const flushSync = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState(state, lastUpdatedAt || Date.now())));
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
  moveSidebarBlock(id: string, direction: 'up' | 'down') {
    const order = [...state.sidebarOrder];
    const idx = order.indexOf(id);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= order.length) return;
    const tmp = order[idx];
    order[idx] = order[swapIdx];
    order[swapIdx] = tmp;
    state = { ...state, sidebarOrder: order };
    persistAndEmit();
  },
  moveBlock(id: string, direction: 'up' | 'down') {
    pluginsStore.moveSidebarBlock(id, direction);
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
    if (state.activeSubToolId === id) return;
    state = { ...state, activeSubToolId: id };
    persistAndEmit();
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

  const installedSet = useMemo(() => new Set(snap.installedIds), [snap.installedIds]);
  const isInstalled = useCallback((id: string) => installedSet.has(id), [installedSet]);

  const orderedCatalog = useMemo(
    () =>
      snap.sidebarOrder
        .map(id => CATALOG_BY_ID.get(id))
        .filter((p): p is WorkspacePluginDef => Boolean(p)),
    [snap.sidebarOrder]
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
      moveSidebarBlock: pluginsStore.moveSidebarBlock,
      moveBlock: pluginsStore.moveSidebarBlock,
      reorderSidebarBlocks: pluginsStore.reorderSidebarBlocks,
      setActiveSubTool: pluginsStore.setActiveSubTool,
      resetDefaults: pluginsStore.resetDefaults,
    }),
    [snap, orderedCatalog, sidebarBlocks, blocks, isInstalled]
  );
}
