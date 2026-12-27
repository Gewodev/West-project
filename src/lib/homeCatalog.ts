/** Everything Inicio knows about its widgets: names, limits, sizes and ready-made layouts. No I/O. */
export const GRID_COLS = 12;
export const GRID_ROW_HEIGHT = 52;

export type BentoWidgetId =
  | 'horario_tiempo_real'
  | 'tareas_pendientes'
  | 'calendario_mes'
  | 'entregas_semana'
  | 'destacado_eventos'
  | 'cuenta_regresiva'
  | 'enfoque_dia'
  | 'carga_semana'
  | 'stat_tareas'
  | 'pomodoro_rapido'
  | 'meta_diaria'
  | 'racha'
  | 'constancia'
  | 'progreso_semanal'
  | 'estudio_cursos'
  | 'cursos_progreso'
  | 'repaso_tarjetas'
  | 'pulso_dia'
  | 'reloj_analogico'
  | 'clima_hora'
  | 'musica_reciente'
  | 'habitos_hoy'
  | 'agua_ejercicio'
  | 'notas_recientes'
  | 'stat_notas'
  | 'captura_rapida'
  | 'orden_rapida'
  | 'accesos_rapidos';

export interface BentoWidgetItem {
  id: BentoWidgetId;
  enabled: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type WidgetGroup = 'agenda' | 'estudio' | 'dia';
export type WidgetSize = 'S' | 'M' | 'L';
export const WIDGET_GROUPS: Record<WidgetGroup, string> = { agenda: 'Agenda', estudio: 'Estudio', dia: 'Día a día' };

export interface BentoWidgetCatalogEntry {
  id: BentoWidgetId;
  title: string;
  description: string;
  group: WidgetGroup;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  /** Columns and rows of each preset size. */
  sizes: Record<WidgetSize, readonly [number, number]>;
}

export const BENTO_WIDGET_CATALOG: BentoWidgetCatalogEntry[] = [
  { id: 'horario_tiempo_real', title: 'Horario de hoy', description: 'Tu clase o bloque en curso y lo que sigue.', group: 'agenda', minW: 4, maxW: 12, minH: 2, maxH: 6, sizes: { S: [4, 3], M: [6, 4], L: [8, 4] } },
  { id: 'tareas_pendientes', title: 'Tareas', description: 'Lo más urgente primero, para marcarlo aquí mismo.', group: 'agenda', minW: 3, maxW: 12, minH: 3, maxH: 9, sizes: { S: [3, 4], M: [5, 5], L: [6, 7] } },
  { id: 'calendario_mes', title: 'Calendario', description: 'El mes de un vistazo, con entregas y eventos en cada día.', group: 'agenda', minW: 3, maxW: 8, minH: 4, maxH: 7, sizes: { S: [3, 5], M: [4, 5], L: [6, 6] } },
  { id: 'entregas_semana', title: 'Entregas de la semana', description: 'Lo que vence en los próximos siete días.', group: 'agenda', minW: 3, maxW: 12, minH: 2, maxH: 5, sizes: { S: [3, 3], M: [4, 4], L: [5, 5] } },
  { id: 'destacado_eventos', title: 'Próximos eventos', description: 'Lo que viene en tu planificador.', group: 'agenda', minW: 3, maxW: 12, minH: 2, maxH: 7, sizes: { S: [3, 3], M: [4, 4], L: [6, 5] } },
  { id: 'cuenta_regresiva', title: 'Próxima entrega', description: 'Días que faltan para tu entrega o examen más cercano.', group: 'agenda', minW: 3, maxW: 12, minH: 2, maxH: 4, sizes: { S: [3, 2], M: [4, 2], L: [6, 3] } },
  { id: 'enfoque_dia', title: 'Tres para hoy', description: 'Las tres cosas que de verdad importan hoy.', group: 'agenda', minW: 3, maxW: 12, minH: 3, maxH: 6, sizes: { S: [3, 3], M: [4, 4], L: [6, 4] } },
  { id: 'carga_semana', title: 'Carga de la semana', description: 'Cuánto trabajo tienes cada día entre clases, eventos y tareas.', group: 'agenda', minW: 3, maxW: 12, minH: 3, maxH: 6, sizes: { S: [3, 3], M: [6, 4], L: [8, 5] } },
  { id: 'stat_tareas', title: 'Total de tareas', description: 'Cuántas tareas te quedan.', group: 'agenda', minW: 2, maxW: 6, minH: 2, maxH: 3, sizes: { S: [2, 2], M: [3, 2], L: [3, 3] } },
  { id: 'pomodoro_rapido', title: 'Temporizador', description: 'Pomodoro y cronómetro, sincronizados con Estudio.', group: 'estudio', minW: 3, maxW: 12, minH: 2, maxH: 6, sizes: { S: [3, 2], M: [3, 4], L: [5, 5] } },
  { id: 'meta_diaria', title: 'Meta diaria', description: 'Cuánto llevas de tu meta de hoy.', group: 'estudio', minW: 2, maxW: 12, minH: 1, maxH: 4, sizes: { S: [2, 2], M: [3, 2], L: [4, 4] } },
  { id: 'racha', title: 'Racha', description: 'Días seguidos cumpliendo tu meta.', group: 'estudio', minW: 1, maxW: 8, minH: 1, maxH: 4, sizes: { S: [2, 2], M: [3, 2], L: [4, 3] } },
  { id: 'constancia', title: 'Actividad', description: 'Tu estudio de los últimos meses, día por día.', group: 'estudio', minW: 4, maxW: 12, minH: 3, maxH: 7, sizes: { S: [4, 3], M: [6, 4], L: [8, 5] } },
  { id: 'progreso_semanal', title: 'Ritmo semanal', description: 'Cuánto estudiaste cada día de esta semana.', group: 'estudio', minW: 4, maxW: 12, minH: 1, maxH: 5, sizes: { S: [4, 2], M: [4, 3], L: [6, 4] } },
  { id: 'estudio_cursos', title: 'Estudio por curso', description: 'En qué cursos se fue tu tiempo esta semana.', group: 'estudio', minW: 3, maxW: 8, minH: 3, maxH: 6, sizes: { S: [3, 3], M: [4, 4], L: [6, 5] } },
  { id: 'cursos_progreso', title: 'Cursos', description: 'Avance y pendientes de cada curso.', group: 'estudio', minW: 3, maxW: 12, minH: 2, maxH: 6, sizes: { S: [3, 3], M: [5, 4], L: [6, 6] } },
  { id: 'repaso_tarjetas', title: 'Repaso de tarjetas', description: 'Repasa tus flashcards sin salir de Inicio.', group: 'estudio', minW: 3, maxW: 8, minH: 3, maxH: 6, sizes: { S: [3, 3], M: [4, 4], L: [6, 5] } },
  { id: 'pulso_dia', title: 'Pulso del día', description: 'Estudio, tareas, clases y hábitos en una línea.', group: 'estudio', minW: 3, maxW: 12, minH: 2, maxH: 4, sizes: { S: [3, 2], M: [5, 2], L: [6, 3] } },
  { id: 'reloj_analogico', title: 'Reloj', description: 'La hora con manecillas, la fecha y el próximo bloque.', group: 'dia', minW: 2, maxW: 5, minH: 2, maxH: 5, sizes: { S: [2, 3], M: [3, 4], L: [4, 5] } },
  { id: 'clima_hora', title: 'Clima', description: 'Temperatura de ahora y de las próximas horas.', group: 'dia', minW: 2, maxW: 12, minH: 1, maxH: 4, sizes: { S: [2, 2], M: [3, 2], L: [6, 3] } },
  { id: 'musica_reciente', title: 'Música', description: 'Lo que suena, con su carátula y sus controles.', group: 'dia', minW: 2, maxW: 12, minH: 2, maxH: 6, sizes: { S: [2, 3], M: [3, 5], L: [5, 5] } },
  { id: 'habitos_hoy', title: 'Hábitos', description: 'Marca los de hoy con un toque.', group: 'dia', minW: 3, maxW: 12, minH: 2, maxH: 6, sizes: { S: [3, 3], M: [4, 4], L: [6, 5] } },
  { id: 'agua_ejercicio', title: 'Agua y ejercicio', description: 'Suma vasos y minutos sin salir de aquí.', group: 'dia', minW: 3, maxW: 12, minH: 2, maxH: 4, sizes: { S: [3, 2], M: [4, 3], L: [6, 3] } },
  { id: 'notas_recientes', title: 'Notas recientes', description: 'Las últimas que editaste.', group: 'dia', minW: 3, maxW: 12, minH: 2, maxH: 7, sizes: { S: [3, 3], M: [5, 4], L: [6, 6] } },
  { id: 'stat_notas', title: 'Total de notas', description: 'Cuántas notas tienes guardadas.', group: 'dia', minW: 2, maxW: 6, minH: 2, maxH: 3, sizes: { S: [2, 2], M: [3, 2], L: [3, 3] } },
  { id: 'captura_rapida', title: 'Captura rápida', description: 'Escribe una tarea o una nota en un segundo.', group: 'dia', minW: 3, maxW: 12, minH: 2, maxH: 4, sizes: { S: [3, 2], M: [4, 2], L: [6, 3] } },
  { id: 'orden_rapida', title: 'Orden rápida', description: 'Pide tareas, bloques o tarjetas con tu voz.', group: 'dia', minW: 3, maxW: 12, minH: 2, maxH: 3, sizes: { S: [3, 2], M: [5, 2], L: [6, 3] } },
  { id: 'accesos_rapidos', title: 'Accesos rápidos', description: 'Atajos a las partes de West que más usas.', group: 'dia', minW: 3, maxW: 12, minH: 2, maxH: 4, sizes: { S: [3, 2], M: [6, 2], L: [6, 3] } },
];

const CATALOG_MAP = new Map(BENTO_WIDGET_CATALOG.map(entry => [entry.id, entry]));

export function widgetMeta(id: BentoWidgetId): BentoWidgetCatalogEntry {
  return CATALOG_MAP.get(id)!;
}

export function getWidgetConstraints(id: BentoWidgetId) {
  const { minW, maxW, minH, maxH } = widgetMeta(id);
  return { minW, maxW, minH, maxH };
}

export type HomePreset = 'balanced' | 'focus' | 'academic' | 'essential';
type Rect = readonly [x: number, y: number, w: number, h: number];

/** Ready-made layouts. Each one fills its rows edge to edge on 12 columns. */
export const HOME_PRESETS: { id: HomePreset; title: string; description: string; layout: Partial<Record<BentoWidgetId, Rect>> }[] = [
  {
    id: 'balanced',
    title: 'Equilibrado',
    description: 'Horario, actividad, música, tareas, eventos, calendario y notas.',
    layout: {
      horario_tiempo_real: [0, 0, 5, 4],
      constancia: [5, 0, 4, 4],
      musica_reciente: [9, 0, 3, 4],
      tareas_pendientes: [0, 4, 5, 5],
      captura_rapida: [5, 4, 4, 2],
      destacado_eventos: [5, 6, 4, 3],
      calendario_mes: [9, 4, 3, 5],
      notas_recientes: [0, 9, 5, 4],
      enfoque_dia: [5, 9, 4, 4],
      repaso_tarjetas: [9, 9, 3, 4],
    },
  },
  {
    id: 'focus',
    title: 'Enfoque',
    description: 'El temporizador, tres prioridades y poco más.',
    layout: {
      pomodoro_rapido: [0, 0, 5, 5],
      enfoque_dia: [5, 0, 4, 5],
      meta_diaria: [9, 0, 3, 2],
      reloj_analogico: [9, 2, 3, 3],
      tareas_pendientes: [0, 5, 5, 5],
      estudio_cursos: [5, 5, 4, 5],
      musica_reciente: [9, 5, 3, 5],
    },
  },
  {
    id: 'academic',
    title: 'Académico',
    description: 'Clases, entregas, carga de la semana y cursos.',
    layout: {
      horario_tiempo_real: [0, 0, 8, 4],
      cuenta_regresiva: [8, 0, 4, 2],
      captura_rapida: [8, 2, 4, 2],
      calendario_mes: [0, 4, 4, 5],
      tareas_pendientes: [4, 4, 4, 5],
      entregas_semana: [8, 4, 4, 5],
      carga_semana: [0, 9, 7, 4],
      cursos_progreso: [7, 9, 5, 4],
      notas_recientes: [0, 13, 7, 4],
      repaso_tarjetas: [7, 13, 5, 4],
    },
  },
  {
    id: 'essential',
    title: 'Esencial',
    description: 'Solo tareas, temporizador, reloj y clima.',
    layout: {
      tareas_pendientes: [0, 0, 6, 5],
      pomodoro_rapido: [6, 0, 3, 5],
      reloj_analogico: [9, 0, 3, 3],
      clima_hora: [9, 3, 3, 2],
      captura_rapida: [0, 5, 6, 2],
      meta_diaria: [6, 5, 3, 2],
      racha: [9, 5, 3, 2],
    },
  },
];

/** Every widget of the catalog, with the ones of the preset placed and on. */
export function presetWidgets(preset: HomePreset): BentoWidgetItem[] {
  const { layout } = HOME_PRESETS.find(item => item.id === preset)!;
  return BENTO_WIDGET_CATALOG.map(({ id, sizes }) => {
    const [x, y, w, h] = layout[id] ?? [0, 0, ...sizes.M];
    return { id, enabled: id in layout, x, y, w, h };
  });
}
