export const HOME_WIDGETS_STORAGE_KEY = 'west_home_bento_v9';
export const HOME_WIDGETS_LEGACY_V8_KEY = 'west_home_bento_v8';
export const HOME_WIDGETS_LEGACY_V7_KEY = 'west_home_bento_v7';
export const HOME_WIDGETS_LEGACY_V6_KEY = 'west_home_bento_v6';
export const HOME_WIDGETS_LEGACY_V5_KEY = 'west_home_bento_v5';
export const HOME_WIDGETS_LEGACY_V4_KEY = 'west_home_bento_v4';
export const HOME_WIDGETS_EVENT = 'west:home-widgets-changed';
export const HOME_GRID_EDIT_EVENT = 'west:toggle-home-grid-edit';

let homeGridEditRequested = false;

export function requestHomeGridEdit(): void {
  homeGridEditRequested = true;
  window.dispatchEvent(new Event(HOME_GRID_EDIT_EVENT));
}

export function consumeHomeGridEditRequest(): boolean {
  const requested = homeGridEditRequested;
  homeGridEditRequested = false;
  return requested;
}

export const GRID_COLS = 12;
export const GRID_ROW_HEIGHT = 52;

export type BentoWidgetId =
  | 'stat_tareas'
  | 'stat_notas'
  | 'racha'
  | 'meta_diaria'
  | 'clima_hora'
  | 'constancia'
  | 'musica_reciente'
  | 'horario_tiempo_real'
  | 'tareas_pendientes'
  | 'notas_recientes'
  | 'destacado_eventos'
  | 'pomodoro_rapido'
  | 'habitos_hoy'
  | 'cursos_progreso'
  | 'accesos_rapidos'
  | 'pulso_dia'
  | 'cuenta_regresiva'
  | 'enfoque_dia'
  | 'progreso_semanal'
  | 'agua_ejercicio'
  | 'entregas_semana'
  | 'orden_rapida'
  | 'calendario_mes'
  | 'reloj_analogico'
  | 'carga_semana'
  | 'estudio_cursos'
  | 'repaso_tarjetas'
  | 'captura_rapida';

export type BentoSize = 'S' | 'M' | 'L' | 'XL';
export type BentoHeight = 'compact' | 'normal' | 'tall';
export type BentoDensity = 'tight' | 'balanced' | 'airy';
export type MusicWidgetStyle = 'carrusel' | 'reproductor' | 'compacto';
export type DailyGoalWidgetStyle = 'barra' | 'anillo' | 'minimal';
export type StatsWidgetMode = 'actividad' | 'meta' | 'tendencia';
export type HomeLayoutMode = 'balanced' | 'focus' | 'academic' | 'essential' | 'custom';
export type HeatmapMonths = 2 | 4 | 6;

export interface BentoWidgetItem {
  id: BentoWidgetId;
  enabled: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WeatherCityPreset {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  timezone: string;
}

export const WEATHER_CITIES: WeatherCityPreset[] = [
  { id: 'auto', name: 'Ubicación automática', country: '', lat: 0, lon: 0, timezone: '' },
  { id: 'lima', name: 'Lima', country: 'PE', lat: -12.0464, lon: -77.0428, timezone: 'America/Lima' },
  { id: 'madrid', name: 'Madrid', country: 'ES', lat: 40.4168, lon: -3.7038, timezone: 'Europe/Madrid' },
  { id: 'cdmx', name: 'Ciudad de México', country: 'MX', lat: 19.4326, lon: -99.1332, timezone: 'America/Mexico_City' },
  { id: 'bogota', name: 'Bogotá', country: 'CO', lat: 4.711, lon: -74.0721, timezone: 'America/Bogota' },
  { id: 'buenos_aires', name: 'Buenos Aires', country: 'AR', lat: -34.6037, lon: -58.3816, timezone: 'America/Argentina/Buenos_Aires' },
  { id: 'santiago', name: 'Santiago', country: 'CL', lat: -33.4489, lon: -70.6693, timezone: 'America/Santiago' },
  { id: 'quito', name: 'Quito', country: 'EC', lat: -0.1807, lon: -78.4678, timezone: 'America/Guayaquil' },
  { id: 'montevideo', name: 'Montevideo', country: 'UY', lat: -34.9011, lon: -56.1645, timezone: 'America/Montevideo' },
  { id: 'nyc', name: 'Nueva York', country: 'US', lat: 40.7128, lon: -74.006, timezone: 'America/New_York' },
  { id: 'miami', name: 'Miami', country: 'US', lat: 25.7617, lon: -80.1918, timezone: 'America/New_York' },
  { id: 'london', name: 'Londres', country: 'UK', lat: 51.5074, lon: -0.1278, timezone: 'Europe/London' },
];

const EXTRA_TZ_FALLBACKS: Record<string, WeatherCityPreset> = {
  'America/Lima': WEATHER_CITIES[1],
  'Europe/Madrid': WEATHER_CITIES[2],
  'America/Mexico_City': WEATHER_CITIES[3],
  'America/Bogota': WEATHER_CITIES[4],
  'America/Argentina/Buenos_Aires': WEATHER_CITIES[5],
  'America/Santiago': WEATHER_CITIES[6],
  'America/Guayaquil': WEATHER_CITIES[7],
  'America/Montevideo': WEATHER_CITIES[8],
  'America/New_York': WEATHER_CITIES[9],
  'Europe/London': WEATHER_CITIES[11],
  'America/La_Paz': { id: 'tz_lapaz', name: 'La Paz', country: 'BO', lat: -16.4897, lon: -68.1193, timezone: 'America/La_Paz' },
  'America/Asuncion': { id: 'tz_asuncion', name: 'Asunción', country: 'PY', lat: -25.2637, lon: -57.5759, timezone: 'America/Asuncion' },
  'America/Caracas': { id: 'tz_caracas', name: 'Caracas', country: 'VE', lat: 10.4806, lon: -66.9036, timezone: 'America/Caracas' },
  'America/Panama': { id: 'tz_panama', name: 'Panamá', country: 'PA', lat: 8.9824, lon: -79.5199, timezone: 'America/Panama' },
  'America/Costa_Rica': { id: 'tz_sanjose', name: 'San José', country: 'CR', lat: 9.9281, lon: -84.0907, timezone: 'America/Costa_Rica' },
  'America/Santo_Domingo': { id: 'tz_sdq', name: 'Santo Domingo', country: 'DO', lat: 18.4861, lon: -69.9312, timezone: 'America/Santo_Domingo' },
  'America/Guatemala': { id: 'tz_guat', name: 'Guatemala', country: 'GT', lat: 14.6349, lon: -90.5069, timezone: 'America/Guatemala' },
  'America/Chicago': { id: 'tz_chi', name: 'Chicago', country: 'US', lat: 41.8781, lon: -87.6298, timezone: 'America/Chicago' },
  'America/Los_Angeles': { id: 'tz_la', name: 'Los Ángeles', country: 'US', lat: 34.0522, lon: -118.2437, timezone: 'America/Los_Angeles' },
  'America/Sao_Paulo': { id: 'tz_sp', name: 'São Paulo', country: 'BR', lat: -23.5505, lon: -46.6333, timezone: 'America/Sao_Paulo' },
  'Europe/Paris': { id: 'tz_par', name: 'París', country: 'FR', lat: 48.8566, lon: 2.3522, timezone: 'Europe/Paris' },
  'Europe/Berlin': { id: 'tz_ber', name: 'Berlín', country: 'DE', lat: 52.52, lon: 13.405, timezone: 'Europe/Berlin' },
  'Asia/Tokyo': { id: 'tz_tok', name: 'Tokio', country: 'JP', lat: 35.6762, lon: 139.6503, timezone: 'Asia/Tokyo' },
};

export function resolveTimezoneFallbackCity(): WeatherCityPreset {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz && EXTRA_TZ_FALLBACKS[tz]) return EXTRA_TZ_FALLBACKS[tz];
    const byPreset = WEATHER_CITIES.find(c => c.id !== 'auto' && c.timezone === tz);
    if (byPreset) return byPreset;
    if (tz.includes('/')) {
      const cityLabel = tz.split('/').pop()?.replace(/_/g, ' ') || 'Tu zona';
      return { ...WEATHER_CITIES[1], id: 'tz_local', name: cityLabel, country: '', timezone: tz };
    }
  } catch { /* fallback */ }
  return WEATHER_CITIES[1];
}

export interface CustomWeatherCity {
  name: string;
  country: string;
  admin1?: string;
  lat: number;
  lon: number;
  timezone: string;
}

export interface HomeBentoConfig {
  density: BentoDensity;
  weatherCityId: string;
  customWeatherCity?: CustomWeatherCity | null;
  weatherUnit?: 'C' | 'F';
  musicWidgetStyle?: MusicWidgetStyle;
  dailyGoalWidgetStyle?: DailyGoalWidgetStyle;
  statsWidgetMode?: StatsWidgetMode;
  heatmapMonths?: HeatmapMonths;
  layoutMode?: HomeLayoutMode;
  customWidgets?: BentoWidgetItem[];
  widgets: BentoWidgetItem[];
}

export interface BentoWidgetCatalogEntry {
  id: BentoWidgetId;
  title: string;
  description: string;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  defaultEnabled: boolean;
  defaultRect: { x: number; y: number; w: number; h: number };
}

export const BENTO_WIDGET_CATALOG: BentoWidgetCatalogEntry[] = [
  {
    id: 'horario_tiempo_real',
    title: 'Horario en tiempo real',
    description: 'Línea temporal del día con tu bloque actual y próximos.',
    minW: 4,
    maxW: 12,
    minH: 2,
    maxH: 6,
    defaultEnabled: true,
    defaultRect: { x: 0, y: 0, w: 7, h: 4 },
  },
  {
    id: 'clima_hora',
    title: 'Clima local',
    description: 'Recuadro compacto con temperatura, ubicación y hora local.',
    minW: 2,
    maxW: 12,
    minH: 1,
    maxH: 3,
    defaultEnabled: true,
    defaultRect: { x: 7, y: 2, w: 2, h: 2 },
  },
  {
    id: 'tareas_pendientes',
    title: 'Tareas pendientes',
    description: 'Pendientes prioritarios con vencimiento y cierre directo.',
    minW: 3,
    maxW: 12,
    minH: 3,
    maxH: 9,
    defaultEnabled: true,
    defaultRect: { x: 0, y: 4, w: 6, h: 4 },
  },
  {
    id: 'pomodoro_rapido',
    title: 'Pomodoro',
    description: 'Temporizador sincronizado con Estudio.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 3,
    defaultEnabled: true,
    defaultRect: { x: 9, y: 2, w: 3, h: 2 },
  },
  {
    id: 'racha',
    title: 'Racha diaria',
    description: 'Contador minimalista de días consecutivos de estudio.',
    minW: 1,
    maxW: 8,
    minH: 1,
    maxH: 4,
    defaultEnabled: false,
    defaultRect: { x: 9, y: 5, w: 3, h: 2 },
  },
  {
    id: 'musica_reciente',
    title: 'Música reciente',
    description: 'Reproductor directo con carátula cuadrada y escala adaptable.',
    minW: 2,
    maxW: 12,
    minH: 2,
    maxH: 6,
    defaultEnabled: true,
    defaultRect: { x: 10, y: 4, w: 2, h: 4 },
  },
  {
    id: 'constancia',
    title: 'Estadísticas y actividad',
    description: 'Calendario de actividad de estudio por día.',
    minW: 4,
    maxW: 12,
    minH: 3,
    maxH: 7,
    defaultEnabled: true,
    defaultRect: { x: 6, y: 4, w: 4, h: 4 },
  },
  {
    id: 'destacado_eventos',
    title: 'Próximos eventos',
    description: 'Cuenta regresiva fijada o próximos eventos planificados.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 7,
    defaultEnabled: true,
    defaultRect: { x: 6, y: 8, w: 6, h: 4 },
  },
  {
    id: 'notas_recientes',
    title: 'Notas recientes',
    description: 'Accesos rápidos minimalistas a tus últimas notas editadas.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 7,
    defaultEnabled: true,
    defaultRect: { x: 0, y: 8, w: 6, h: 4 },
  },
  {
    id: 'meta_diaria',
    title: 'Meta diaria',
    description: 'Minutos de estudio y avance hacia tu meta de hoy.',
    minW: 2,
    maxW: 12,
    minH: 1,
    maxH: 2,
    defaultEnabled: false,
    defaultRect: { x: 10, y: 4, w: 2, h: 1 },
  },
  {
    id: 'stat_tareas',
    title: 'Resumen de tareas',
    description: 'Contador rápido de tareas pendientes con acceso directo.',
    minW: 2,
    maxW: 6,
    minH: 2,
    maxH: 3,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 11, w: 3, h: 2 },
  },
  {
    id: 'stat_notas',
    title: 'Resumen de notas',
    description: 'Contador rápido de notas guardadas en tu espacio.',
    minW: 2,
    maxW: 6,
    minH: 2,
    maxH: 3,
    defaultEnabled: false,
    defaultRect: { x: 3, y: 11, w: 3, h: 2 },
  },
  {
    id: 'habitos_hoy',
    title: 'Hábitos del día',
    description: 'Marca tus hábitos diarios y revisa tu avance de hoy al instante.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 6,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 8, w: 4, h: 3 },
  },
  {
    id: 'cursos_progreso',
    title: 'Cursos activos',
    description: 'Resumen visual de tus cursos con progreso y pendientes.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 6,
    defaultEnabled: false,
    defaultRect: { x: 4, y: 11, w: 4, h: 3 },
  },
  {
    id: 'accesos_rapidos',
    title: 'Accesos rápidos',
    description: 'Atajos limpios a Estudio, Cursos, Planificación, Notas y Música.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 4,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 14, w: 6, h: 2 },
  },
  {
    id: 'pulso_dia',
    title: 'Pulso del día',
    description: 'Resumen compacto en vivo de estudio, pendientes, clases y hábitos de hoy.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 4,
    defaultEnabled: true,
    defaultRect: { x: 7, y: 0, w: 5, h: 2 },
  },
  {
    id: 'cuenta_regresiva',
    title: 'Próxima entrega',
    description: 'Cuenta regresiva automática hacia tu entrega, examen o evento más cercano.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 4,
    defaultEnabled: false,
    defaultRect: { x: 6, y: 11, w: 6, h: 2 },
  },
  {
    id: 'enfoque_dia',
    title: 'Enfoque del día (Top 3)',
    description: 'Tus 3 prioridades clave de hoy con guardado automático por fecha.',
    minW: 3,
    maxW: 12,
    minH: 3,
    maxH: 6,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 13, w: 4, h: 3 },
  },
  {
    id: 'progreso_semanal',
    title: 'Ritmo semanal',
    description: 'Minutos de estudio y días activos en la última semana.',
    minW: 4,
    maxW: 12,
    minH: 1,
    maxH: 5,
    defaultEnabled: false,
    defaultRect: { x: 4, y: 13, w: 4, h: 2 },
  },
  {
    id: 'agua_ejercicio',
    title: 'Agua y movimiento',
    description: 'Registro en un clic de hidratación y ejercicio sincronizado con Hábitos.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 4,
    defaultEnabled: false,
    defaultRect: { x: 8, y: 13, w: 4, h: 3 },
  },
  {
    id: 'entregas_semana',
    title: 'Entregas de la semana',
    description: 'Tareas con fecha de entrega en los próximos siete días.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 5,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 15, w: 5, h: 3 },
  },
  {
    id: 'orden_rapida',
    title: 'Orden rápida IA',
    description: 'Crea tareas, bloques, flashcards, eventos o inicia estudio hablando o escribiendo.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 3,
    defaultEnabled: false,
    defaultRect: { x: 6, y: 16, w: 6, h: 2 },
  },
  {
    id: 'calendario_mes',
    title: 'Calendario',
    description: 'El mes de un vistazo, con entregas y eventos en cada día.',
    minW: 3,
    maxW: 8,
    minH: 4,
    maxH: 7,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 18, w: 4, h: 5 },
  },
  {
    id: 'reloj_analogico',
    title: 'Reloj',
    description: 'Hora actual con manecillas, fecha y próximo bloque.',
    minW: 2,
    maxW: 5,
    minH: 2,
    maxH: 5,
    defaultEnabled: false,
    defaultRect: { x: 4, y: 18, w: 2, h: 3 },
  },
  {
    id: 'carga_semana',
    title: 'Carga de la semana',
    description: 'Cuánto trabajo tienes cada día entre clases, eventos y tareas.',
    minW: 3,
    maxW: 12,
    minH: 3,
    maxH: 6,
    defaultEnabled: false,
    defaultRect: { x: 6, y: 18, w: 6, h: 4 },
  },
  {
    id: 'estudio_cursos',
    title: 'Estudio por curso',
    description: 'En qué cursos se fue tu tiempo esta semana.',
    minW: 3,
    maxW: 8,
    minH: 3,
    maxH: 6,
    defaultEnabled: false,
    defaultRect: { x: 0, y: 23, w: 4, h: 4 },
  },
  {
    id: 'repaso_tarjetas',
    title: 'Repaso de tarjetas',
    description: 'Repasa tus flashcards sin salir de Inicio.',
    minW: 3,
    maxW: 8,
    minH: 3,
    maxH: 6,
    defaultEnabled: false,
    defaultRect: { x: 4, y: 23, w: 4, h: 4 },
  },
  {
    id: 'captura_rapida',
    title: 'Captura rápida',
    description: 'Escribe una tarea o una nota en un segundo.',
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 4,
    defaultEnabled: false,
    defaultRect: { x: 8, y: 23, w: 4, h: 2 },
  },
];

const CATALOG_MAP = new Map<BentoWidgetId, BentoWidgetCatalogEntry>(
  BENTO_WIDGET_CATALOG.map(c => [c.id, c])
);

export const DEFAULT_HOME_BENTO: HomeBentoConfig = {
  density: 'balanced',
  layoutMode: 'balanced',
  weatherCityId: 'auto',
  customWeatherCity: null,
  weatherUnit: 'C',
  musicWidgetStyle: 'compacto',
  dailyGoalWidgetStyle: 'minimal',
  statsWidgetMode: 'actividad',
  heatmapMonths: 6,
  widgets: BENTO_WIDGET_CATALOG.map(c => ({
    id: c.id,
    enabled: c.defaultEnabled,
    ...c.defaultRect,
  })),
};

export function getWidgetConstraints(id: BentoWidgetId) {
  const entry = CATALOG_MAP.get(id);
  return {
    minW: entry?.minW ?? 1,
    maxW: entry?.maxW ?? 12,
    minH: entry?.minH ?? 1,
    maxH: entry?.maxH ?? 8,
  };
}

export function clampWidgetRect(w: BentoWidgetItem): BentoWidgetItem {
  const { minW, maxW, minH, maxH } = getWidgetConstraints(w.id);
  const clampedW = Math.max(minW, Math.min(maxW, Math.min(GRID_COLS, Math.round(w.w))));
  const clampedH = Math.max(minH, Math.min(maxH, Math.round(w.h)));
  const clampedX = Math.max(0, Math.min(GRID_COLS - clampedW, Math.round(w.x)));
  const clampedY = Math.max(0, Math.round(w.y));
  return {
    ...w,
    x: clampedX,
    y: clampedY,
    w: clampedW,
    h: clampedH,
  };
}

export function rectsCollide(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export function toggleHomeWidget(config: HomeBentoConfig, id: BentoWidgetId): HomeBentoConfig {
  const item = config.widgets.find(widget => widget.id === id);
  const enabled = config.widgets.filter(widget => widget.enabled);
  if (!item || (item.enabled && enabled.length <= 1)) return config;

  const position = !item.enabled && enabled.some(widget => rectsCollide(widget, item))
    ? findFirstFreeSlot(enabled, item.w, item.h)
    : { x: item.x, y: item.y };
  const widgets = config.widgets.map(widget => widget.id === id
    ? { ...item, ...position, enabled: !item.enabled }
    : widget);
  return { ...config, widgets, layoutMode: 'custom', customWidgets: widgets };
}

/**
 * Resolves overlaps on the 12-column grid deterministically.
 * If `priorityId` is supplied, that item keeps its exact coordinates, supports
 * clean direct swapping when dropped onto an occupied peer slot, shifts colliding
 * widgets downward and keeps the position of neighbors that do not collide.
 */
export function resolveGridLayout(
  items: BentoWidgetItem[],
  priorityId?: BentoWidgetId,
  priorOrigin?: { x: number; y: number; w: number; h: number }
): BentoWidgetItem[] {
  const clamped = items.map(clampWidgetRect);
  const enabled = clamped.filter(i => i.enabled);
  const disabled = clamped.filter(i => !i.enabled);

  const placed: BentoWidgetItem[] = [];
  let prioItem: BentoWidgetItem | undefined;

  if (priorityId) {
    prioItem = enabled.find(i => i.id === priorityId);
    if (prioItem) placed.push({ ...prioItem });
  }

  let others = enabled.filter(i => i.id !== priorityId);

  // Direct swap assist: if priority widget moved onto a single widget's center/area
  // and `priorOrigin` was provided, try placing that displaced widget into `priorOrigin.y / priorOrigin.x`
  if (prioItem && priorOrigin && (prioItem.x !== priorOrigin.x || prioItem.y !== priorOrigin.y)) {
    const directHits = others.filter(o => rectsCollide(prioItem!, o));
    if (directHits.length === 1) {
      const targetHit = directHits[0];
      const swapX = Math.max(0, Math.min(GRID_COLS - targetHit.w, priorOrigin.x));
      const swapY = Math.max(0, priorOrigin.y);
      const swapCandidate = { ...targetHit, x: swapX, y: swapY };
      if (!rectsCollide(swapCandidate, prioItem)) {
        others = others.map(o => (o.id === targetHit.id ? swapCandidate : o));
      }
    }
  }

  others.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));

  for (const item of others) {
    const cur = { ...item };
    let guard = 0;
    while (guard < 80) {
      const hit = placed.find(p => rectsCollide(cur, p));
      if (!hit) break;
      cur.y = hit.y + hit.h;
      guard++;
    }
    placed.push(cur);
  }

  const byId = new Map<BentoWidgetId, BentoWidgetItem>();
  for (const widget of [...placed, ...disabled]) byId.set(widget.id, widget);
  return clamped.map(orig => byId.get(orig.id) || orig);
}

/**
 * Packs enabled widgets upward without changing relative ordering, removing empty gaps.
 */
export function compactGridLayout(items: BentoWidgetItem[]): BentoWidgetItem[] {
  const clamped = resolveGridLayout(items);
  const enabled = clamped
    .filter(i => i.enabled)
    .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  const disabled = clamped.filter(i => !i.enabled);

  const placed: BentoWidgetItem[] = [];
  for (const item of enabled) {
    let bestY = 0;
    while (bestY < item.y) {
      const candidate = { ...item, y: bestY };
      if (!placed.some(p => rectsCollide(candidate, p))) break;
      bestY++;
    }
    placed.push({ ...item, y: bestY });
  }

  const byId = new Map<BentoWidgetId, BentoWidgetItem>();
  for (const p of [...placed, ...disabled]) byId.set(p.id, p);
  return clamped.map(orig => byId.get(orig.id) || orig);
}

export function findFirstFreeSlot(
  enabledItems: BentoWidgetItem[],
  w: number,
  h: number
): { x: number; y: number } {
  const maxY = enabledItems.reduce((acc, it) => Math.max(acc, it.y + it.h), 0);
  for (let y = 0; y <= maxY + 2; y++) {
    for (let x = 0; x <= GRID_COLS - w; x++) {
      const box = { x, y, w, h };
      if (!enabledItems.some(it => rectsCollide(box, it))) {
        return { x, y };
      }
    }
  }
  return { x: 0, y: maxY };
}

export function hasGridOverlap(items: BentoWidgetItem[]): boolean {
  const enabled = items.filter(i => i.enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      if (rectsCollide(enabled[i], enabled[j])) return true;
    }
  }
  return false;
}

/**
 * Projects a canonical 12-column layout onto a narrower responsive column count
 * (e.g. 6 cols on medium panes, 2 cols on narrow/mobile panes) while preserving
 * the user's exact reading order and proportional widget shapes without ever
 * mutating the persisted 12-column coordinates.
 */
export function projectLayoutToColumns(
  enabledItems: BentoWidgetItem[],
  cols: number
): BentoWidgetItem[] {
  const ordered = sortWidgetsByGrid(enabledItems.filter(i => i.enabled));
  if (cols >= GRID_COLS) return ordered;

  // Single-column ultra-narrow stack: preserve exact reading order with comfortable compact heights
  if (cols <= 1) {
    let cursorY = 0;
    return ordered.map(item => {
      const compactH =
        item.id === 'clima_hora' ? 2
          : item.id === 'racha' || item.id === 'meta_diaria' || item.id === 'stat_tareas' || item.id === 'stat_notas' ? Math.min(2, Math.max(1, item.h))
          : item.id === 'pomodoro_rapido' ? Math.min(3, Math.max(2, item.h))
          : Math.min(4, Math.max(2, item.h));
      const placedItem = { ...item, x: 0, y: cursorY, w: 1, h: compactH };
      cursorY += compactH;
      return placedItem;
    });
  }

  // Assign clean proportional spans for medium (6-col half-screen) and narrow (2-col) layouts
  const desired = ordered.map(item => {
    let targetW: number;
    let targetH = Math.max(1, item.h);
    if (cols === 6) {
      if (item.id === 'horario_tiempo_real' || item.w >= 7) {
        targetW = 6;
      } else if (item.id === 'racha' || item.w <= 2) {
        targetW = 2;
      } else if (item.id === 'pomodoro_rapido') {
        targetW = 3;
      } else if (item.id === 'destacado_eventos' || item.id === 'notas_recientes' || item.id === 'stat_tareas' || item.id === 'stat_notas') {
        targetW = 3;
      } else if (item.id === 'clima_hora') {
        targetW = 3;
        targetH = Math.min(targetH, 2);
      } else if (item.w >= 6) {
        targetW = 6;
      } else {
        targetW = 3;
      }
    } else {
      // 2-column compact desktop/tablet layout: keep compact KPI/weather tiles 1-col pairable, full lists 2-col
      const isCompactTile =
        item.id === 'racha' ||
        item.id === 'meta_diaria' ||
        item.id === 'clima_hora' ||
        item.id === 'stat_tareas' ||
        item.id === 'stat_notas' ||
        item.w <= 3;
      targetW = isCompactTile ? 1 : cols;
      if (item.id === 'clima_hora') targetH = Math.min(targetH, 2);
    }
    return { item, w: Math.min(cols, Math.max(1, targetW)), h: targetH };
  });

  // Row-by-row gapless packing: pair consecutive widgets whose spans fit <= cols and have compatible height;
  // expand any lone partial-width widget to full row width so half-screen never shows dead empty holes.
  const placed: BentoWidgetItem[] = [];
  let cursorY = 0;
  let i = 0;
  while (i < desired.length) {
    const cur = desired[i];
    if (cur.w >= cols) {
      const stripH = cur.item.id === 'clima_hora' ? Math.min(cur.h, 2) : cur.h;
      placed.push({ ...cur.item, x: 0, y: cursorY, w: cols, h: stripH });
      cursorY += stripH;
      i += 1;
      continue;
    }

    // Try to fill this row with consecutive compact widgets
    const rowGroup = [cur];
    let usedW = cur.w;
    let j = i + 1;
    while (j < desired.length && usedW + desired[j].w <= cols && Math.abs(desired[j].h - cur.h) <= 1) {
      rowGroup.push(desired[j]);
      usedW += desired[j].w;
      j += 1;
    }

    if (rowGroup.length === 1) {
      // Lone widget on this row: expand to full width cleanly
      const stripH = cur.item.id === 'clima_hora' ? Math.min(cur.h, 2) : cur.h;
      placed.push({ ...cur.item, x: 0, y: cursorY, w: cols, h: stripH });
      cursorY += stripH;
      i += 1;
    } else {
      // Distribute any leftover columns to the widest widget in the row so the row is 100% full
      const leftover = cols - usedW;
      const widths = rowGroup.map(g => g.w);
      if (leftover > 0) {
        let widestIdx = 0;
        for (let k = 1; k < widths.length; k++) {
          if (widths[k] > widths[widestIdx]) widestIdx = k;
        }
        widths[widestIdx] += leftover;
      }
      const rowH = Math.max(...rowGroup.map(g => g.h));
      let x = 0;
      for (let k = 0; k < rowGroup.length; k++) {
        placed.push({ ...rowGroup[k].item, x, y: cursorY, w: widths[k], h: rowH });
        x += widths[k];
      }
      cursorY += rowH;
      i = j;
    }
  }
  return placed;
}

export function sortWidgetsByGrid(items: BentoWidgetItem[]): BentoWidgetItem[] {
  return [...items].sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

export function createPresetBento(preset: 'essential' | 'balanced' | 'focus' | 'academic' | 'full'): HomeBentoConfig {
  const cur = loadHomeBento();
  const basePrefs = {
    density: cur.density,
    weatherCityId: cur.weatherCityId,
    customWeatherCity: cur.customWeatherCity ?? null,
    weatherUnit: cur.weatherUnit ?? 'C',
    musicWidgetStyle: cur.musicWidgetStyle ?? 'compacto',
    dailyGoalWidgetStyle: cur.dailyGoalWidgetStyle ?? 'minimal',
    statsWidgetMode: 'actividad' as StatsWidgetMode,
    heatmapMonths: normalizeHeatmapMonths(cur.heatmapMonths),
    customWidgets: cur.customWidgets,
  };
  if (preset === 'full') {
    return {
      ...basePrefs,
      layoutMode: 'custom',
      widgets: resolveGridLayout(DEFAULT_HOME_BENTO.widgets.map(w => ({ ...w, enabled: true }))),
    };
  }
  if (preset === 'academic') {
    const academicLayout: Partial<Record<BentoWidgetId, { x: number; y: number; w: number; h: number }>> = {
      horario_tiempo_real: { x: 0, y: 0, w: 8, h: 2 },
      cuenta_regresiva: { x: 8, y: 0, w: 4, h: 2 },
      tareas_pendientes: { x: 0, y: 2, w: 6, h: 4 },
      cursos_progreso: { x: 6, y: 2, w: 6, h: 4 },
      notas_recientes: { x: 0, y: 6, w: 6, h: 3 },
      entregas_semana: { x: 6, y: 6, w: 6, h: 3 },
    };
    return {
      ...basePrefs,
      layoutMode: 'academic',
      widgets: DEFAULT_HOME_BENTO.widgets.map(w => {
        const ov = academicLayout[w.id];
        return ov ? { ...w, enabled: true, ...ov } : { ...w, enabled: false };
      }),
    };
  }
  if (preset === 'focus') {
    const focusLayout: Partial<Record<BentoWidgetId, { x: number; y: number; w: number; h: number }>> = {
      pomodoro_rapido: { x: 0, y: 0, w: 7, h: 3 },
      enfoque_dia: { x: 7, y: 0, w: 5, h: 3 },
      tareas_pendientes: { x: 0, y: 3, w: 7, h: 4 },
      musica_reciente: { x: 7, y: 3, w: 3, h: 4 },
      meta_diaria: { x: 10, y: 3, w: 2, h: 2 },
      racha: { x: 10, y: 5, w: 2, h: 2 },
    };
    return {
      ...basePrefs,
      layoutMode: 'focus',
      widgets: DEFAULT_HOME_BENTO.widgets.map(w => {
        const ov = focusLayout[w.id];
        return ov ? { ...w, enabled: true, ...ov } : { ...w, enabled: false };
      }),
    };
  }
  if (preset === 'balanced') {
    return {
      ...basePrefs,
      layoutMode: 'balanced',
      widgets: DEFAULT_HOME_BENTO.widgets.map(w => ({ ...w })),
    };
  }
  // Esencial: bloques clave limpios y alineados
  const essentialLayout: Partial<Record<BentoWidgetId, { x: number; y: number; w: number; h: number }>> = {
    tareas_pendientes: { x: 0, y: 0, w: 7, h: 4 },
    horario_tiempo_real: { x: 7, y: 0, w: 5, h: 2 },
    pomodoro_rapido: { x: 7, y: 2, w: 5, h: 2 },
    accesos_rapidos: { x: 0, y: 4, w: 12, h: 2 },
  };
  return {
    ...basePrefs,
    layoutMode: 'essential',
    widgets: DEFAULT_HOME_BENTO.widgets.map(w => {
      const ov = essentialLayout[w.id];
      return ov ? { ...w, enabled: true, ...ov } : { ...w, enabled: false };
    }),
  };
}

/**
 * Switches between Default (balanced), 3 presets (focus, academic, essential), and Personalizado (custom).
 * Automatically snapshots the user's custom widgets before leaving custom mode and restores them on return.
 */
export function applyHomeLayoutMode(current: HomeBentoConfig, mode: HomeLayoutMode): HomeBentoConfig {
  const preservedCustom =
    current.layoutMode === 'custom' || !current.customWidgets?.length
      ? current.widgets.map(w => ({ ...w }))
      : current.customWidgets.map(w => ({ ...w }));

  if (mode === 'custom') {
    return {
      ...current,
      layoutMode: 'custom',
      customWidgets: preservedCustom,
      widgets: preservedCustom.map(w => ({ ...w })),
    };
  }

  const preset = createPresetBento(mode);
  return {
    ...current,
    layoutMode: mode,
    customWidgets: preservedCustom,
    widgets: preset.widgets,
  };
}

import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

const HOME_WIDGETS_IDB_BACKUP_KEY = 'west_home_bento_v9_backup';
const HOME_WIDGETS_DISK_KEY = 'home_bento_v9';
const HOME_WIDGETS_LEGACY_V8_IDB_KEY = 'west_home_bento_v8_backup';
const HOME_WIDGETS_LEGACY_V8_DISK_KEY = 'home_bento_v8';
const HOME_WIDGETS_LEGACY_V7_IDB_KEY = 'west_home_bento_v7_backup';
const HOME_WIDGETS_LEGACY_V7_DISK_KEY = 'home_bento_v7';
const HOME_WIDGETS_LEGACY_V6_IDB_KEY = 'west_home_bento_v6_backup';
const HOME_WIDGETS_LEGACY_V6_DISK_KEY = 'home_bento_v6';
const HOME_WIDGETS_LEGACY_V5_IDB_KEY = 'west_home_bento_v5_backup';
const HOME_WIDGETS_LEGACY_V5_DISK_KEY = 'home_bento_v5';
let homeBentoLocalMutation = false;

interface PersistedHomeBento extends HomeBentoConfig {
  updatedAt?: number;
}

function normalizeMusicStyle(v: unknown): MusicWidgetStyle {
  return v === 'reproductor' || v === 'compacto' || v === 'carrusel' ? v : 'compacto';
}

function normalizeDailyGoalStyle(v: unknown): DailyGoalWidgetStyle {
  return v === 'anillo' || v === 'minimal' || v === 'barra' ? v : 'minimal';
}

function normalizeStatsMode(_v: unknown): StatsWidgetMode {
  return 'actividad';
}

function normalizeHeatmapMonths(v: unknown): HeatmapMonths {
  return v === 2 || v === 4 || v === 6 ? v : 6;
}

function normalizeLayoutMode(v: unknown): HomeLayoutMode {
  return v === 'balanced' || v === 'focus' || v === 'academic' || v === 'essential' || v === 'custom'
    ? v
    : 'custom';
}

function sanitizeWidgetList(list: unknown): BentoWidgetItem[] | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  const seen = new Set<BentoWidgetId>();
  const validIds = new Set(BENTO_WIDGET_CATALOG.map(c => c.id));
  const merged: BentoWidgetItem[] = [];
  for (const item of list as Partial<BentoWidgetItem>[]) {
    if (item && item.id && validIds.has(item.id) && !seen.has(item.id)) {
      seen.add(item.id);
      const def = CATALOG_MAP.get(item.id)!.defaultRect;
      merged.push(
        clampWidgetRect({
          id: item.id,
          enabled: Boolean(item.enabled),
          x: typeof item.x === 'number' ? item.x : def.x,
          y: typeof item.y === 'number' ? item.y : def.y,
          w: typeof item.w === 'number' ? item.w : def.w,
          h: typeof item.h === 'number' ? item.h : def.h,
        })
      );
    }
  }
  for (const cat of BENTO_WIDGET_CATALOG) {
    if (!seen.has(cat.id)) {
      merged.push({
        id: cat.id,
        enabled: false,
        ...cat.defaultRect,
      });
    }
  }
  if (!merged.some(m => m.enabled) && merged.length > 0) {
    merged[0] = { ...merged[0], enabled: true };
  }
  return hasGridOverlap(merged) ? resolveGridLayout(merged) : merged;
}

function sanitizeParsedBento(parsed: Partial<HomeBentoConfig> | null | undefined): HomeBentoConfig | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const finalWidgets = sanitizeWidgetList(parsed.widgets);
  if (!finalWidgets) return null;
  const cleanCustomWidgets = sanitizeWidgetList(parsed.customWidgets) || undefined;
  const rawCustom = parsed.customWeatherCity;
  const customWeatherCity: CustomWeatherCity | null =
    rawCustom &&
    typeof rawCustom === 'object' &&
    typeof rawCustom.name === 'string' &&
    rawCustom.name.trim() &&
    typeof rawCustom.lat === 'number' &&
    Number.isFinite(rawCustom.lat) &&
    typeof rawCustom.lon === 'number' &&
    Number.isFinite(rawCustom.lon)
      ? {
          name: rawCustom.name.trim(),
          country: String(rawCustom.country || '').trim(),
          admin1: typeof rawCustom.admin1 === 'string' && rawCustom.admin1.trim() ? rawCustom.admin1.trim() : undefined,
          lat: rawCustom.lat,
          lon: rawCustom.lon,
          timezone: String(rawCustom.timezone || '').trim(),
        }
      : null;
  const weatherUnit: 'C' | 'F' = parsed.weatherUnit === 'F' ? 'F' : 'C';
  return {
    density: (['tight', 'balanced', 'airy'].includes(String(parsed.density)) ? parsed.density : 'balanced') as BentoDensity,
    weatherCityId: parsed.weatherCityId || 'auto',
    customWeatherCity,
    weatherUnit,
    musicWidgetStyle: normalizeMusicStyle(parsed.musicWidgetStyle),
    dailyGoalWidgetStyle: normalizeDailyGoalStyle(parsed.dailyGoalWidgetStyle),
    statsWidgetMode: normalizeStatsMode(parsed.statsWidgetMode),
    heatmapMonths: normalizeHeatmapMonths(parsed.heatmapMonths),
    layoutMode: normalizeLayoutMode(parsed.layoutMode),
    customWidgets: cleanCustomWidgets,
    widgets: parsed.layoutMode === 'balanced' ? DEFAULT_HOME_BENTO.widgets.map(widget => ({ ...widget })) : finalWidgets,
  };
}

export function loadHomeBento(): HomeBentoConfig {
  try {
    const rawV9 = localStorage.getItem(HOME_WIDGETS_STORAGE_KEY);
    if (rawV9) {
      const parsed = JSON.parse(rawV9) as Partial<HomeBentoConfig>;
      const clean = sanitizeParsedBento(parsed);
      if (clean) return clean;
    }

    // Preserve user's custom widgets AND preferences from v8/v7/v6/v5 instead of wiping them
    for (const legacyKey of [
      HOME_WIDGETS_LEGACY_V8_KEY,
      HOME_WIDGETS_LEGACY_V7_KEY,
      HOME_WIDGETS_LEGACY_V6_KEY,
      HOME_WIDGETS_LEGACY_V5_KEY,
    ]) {
      const rawLegacy = localStorage.getItem(legacyKey);
      if (!rawLegacy) continue;
      const parsed = JSON.parse(rawLegacy) as Partial<HomeBentoConfig>;
      const preserved = sanitizeParsedBento(parsed);
      if (preserved) return preserved;
    }

    const rawV4 = localStorage.getItem(HOME_WIDGETS_LEGACY_V4_KEY);
    if (rawV4) {
      const parsed = JSON.parse(rawV4) as {
        density?: BentoDensity;
        weatherCityId?: string;
      };
      return {
        ...DEFAULT_HOME_BENTO,
        layoutMode: 'balanced',
        heatmapMonths: 6,
        density: (['tight', 'balanced', 'airy'].includes(String(parsed.density)) ? parsed.density : 'balanced') as BentoDensity,
        weatherCityId: parsed.weatherCityId || 'auto',
        widgets: DEFAULT_HOME_BENTO.widgets.map(w => ({ ...w })),
      };
    }
  } catch {
    /* fallback */
  }
  return { ...DEFAULT_HOME_BENTO, layoutMode: 'balanced', heatmapMonths: 6 };
}

export function saveHomeBento(config: HomeBentoConfig): void {
  homeBentoLocalMutation = true;
  const now = Date.now();
  const sanitizedWidgets = config.widgets.map(clampWidgetRect);
  const resolvedWidgets = hasGridOverlap(sanitizedWidgets) ? resolveGridLayout(sanitizedWidgets) : sanitizedWidgets;
  const mode = normalizeLayoutMode(config.layoutMode);
  const customWidgets =
    mode === 'custom'
      ? resolvedWidgets.map(w => ({ ...w }))
      : sanitizeWidgetList(config.customWidgets) || undefined;

  const sanitized: PersistedHomeBento = {
    density: (['tight', 'balanced', 'airy'].includes(String(config.density)) ? config.density : 'balanced') as BentoDensity,
    weatherCityId: config.weatherCityId || 'auto',
    customWeatherCity: config.customWeatherCity || null,
    weatherUnit: config.weatherUnit === 'F' ? 'F' : 'C',
    musicWidgetStyle: normalizeMusicStyle(config.musicWidgetStyle),
    dailyGoalWidgetStyle: normalizeDailyGoalStyle(config.dailyGoalWidgetStyle),
    statsWidgetMode: 'actividad',
    heatmapMonths: normalizeHeatmapMonths(config.heatmapMonths),
    layoutMode: mode,
    customWidgets,
    widgets: resolvedWidgets,
    updatedAt: now,
  };
  lastHydratedBento = sanitized;
  try {
    localStorage.setItem(HOME_WIDGETS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    /* ignore quota */
  }
  writeMirroredState(HOME_WIDGETS_DISK_KEY, HOME_WIDGETS_IDB_BACKUP_KEY, sanitized, now);
  window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: sanitized }));
}

let homeBentoHydratePromise: Promise<HomeBentoConfig | null> | null = null;
let lastHydratedBento: HomeBentoConfig | null = null;

export function hydrateHomeBentoFromBackup(): Promise<HomeBentoConfig | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (homeBentoHydratePromise) {
    return homeBentoHydratePromise.then(res => lastHydratedBento || res);
  }
  homeBentoHydratePromise = (async () => {
    try {
      const rawLs = localStorage.getItem(HOME_WIDGETS_STORAGE_KEY);
      let lsTime = 0;
      let parsedLs: PersistedHomeBento | null = null;
      if (rawLs) {
        try {
          parsedLs = JSON.parse(rawLs) as PersistedHomeBento;
          // If localStorage exists without updatedAt, treat it as authoritative current state (not 1ms epoch!)
          lsTime = typeof parsedLs.updatedAt === 'number' && parsedLs.updatedAt > 0 ? parsedLs.updatedAt : Date.now();
        } catch {
          lsTime = 0;
        }
      }
      const newer = await readNewestMirroredState<PersistedHomeBento>(
        HOME_WIDGETS_DISK_KEY,
        HOME_WIDGETS_IDB_BACKUP_KEY,
        rawLs ? lsTime : -1
      );
      if (homeBentoLocalMutation) return lastHydratedBento;
      if (newer && newer.data) {
        const clean = sanitizeParsedBento(newer.data);
        if (clean) {
          const stamped: PersistedHomeBento = { ...clean, updatedAt: newer.updatedAt || Date.now() };
          lastHydratedBento = clean;
          try {
            localStorage.setItem(HOME_WIDGETS_STORAGE_KEY, JSON.stringify(stamped));
          } catch { /* ignore */ }
          window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: clean }));
          return clean;
        }
      }

      if (!parsedLs) {
        for (const [diskK, idbK] of [
          [HOME_WIDGETS_LEGACY_V8_DISK_KEY, HOME_WIDGETS_LEGACY_V8_IDB_KEY],
          [HOME_WIDGETS_LEGACY_V7_DISK_KEY, HOME_WIDGETS_LEGACY_V7_IDB_KEY],
          [HOME_WIDGETS_LEGACY_V6_DISK_KEY, HOME_WIDGETS_LEGACY_V6_IDB_KEY],
          [HOME_WIDGETS_LEGACY_V5_DISK_KEY, HOME_WIDGETS_LEGACY_V5_IDB_KEY],
        ]) {
          const legacyBackup = await readNewestMirroredState<PersistedHomeBento>(diskK, idbK, -1);
          if (homeBentoLocalMutation) return lastHydratedBento;
          if (legacyBackup && legacyBackup.data) {
            const migrated = sanitizeParsedBento(legacyBackup.data);
            if (migrated) {
              const now = Date.now();
              lastHydratedBento = migrated;
              try {
                localStorage.setItem(HOME_WIDGETS_STORAGE_KEY, JSON.stringify({ ...migrated, updatedAt: now }));
              } catch { /* ignore */ }
              writeMirroredState(HOME_WIDGETS_DISK_KEY, HOME_WIDGETS_IDB_BACKUP_KEY, migrated, now);
              window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: migrated }));
              return migrated;
            }
          }
        }
      }

      if (parsedLs) {
        const clean = sanitizeParsedBento(parsedLs);
        if (clean) {
          lastHydratedBento = clean;
          writeMirroredState(HOME_WIDGETS_DISK_KEY, HOME_WIDGETS_IDB_BACKUP_KEY, clean, lsTime || Date.now());
          return clean;
        }
      }
    } catch {
      /* ignore */
    }
    return null;
  })();
  return homeBentoHydratePromise;
}

if (typeof window !== 'undefined') {
  void hydrateHomeBentoFromBackup();
  window.addEventListener('storage', e => {
    if (e.key === HOME_WIDGETS_STORAGE_KEY && e.newValue) {
      try {
        const clean = sanitizeParsedBento(JSON.parse(e.newValue));
        if (clean) {
          lastHydratedBento = clean;
          window.dispatchEvent(new CustomEvent(HOME_WIDGETS_EVENT, { detail: clean }));
        }
      } catch { /* ignore */ }
    }
  });
}

export function sizeToGridCols(size: BentoSize, customCols?: number): number {
  if (typeof customCols === 'number') return customCols;
  switch (size) {
    case 'S':
      return 3;
    case 'M':
      return 4;
    case 'L':
      return 6;
    case 'XL':
      return 12;
  }
}
