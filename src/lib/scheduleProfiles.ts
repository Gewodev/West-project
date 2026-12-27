import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

export const SCHEDULE_STORE_KEY = 'west_schedule_store_v1';
export const SCHEDULE_ACTIVE_PROFILE_KEY = 'west_active_schedule_profile_id_v1';
export const SCHEDULE_STORE_DISK_KEY = 'west-schedule-profiles';
export const SCHEDULE_STORE_IDB_KEY = 'west_schedule_profiles_idb_v1';
export const SCHEDULE_STORE_EVENT = 'west:schedule-store-changed';
export const SCHEDULE_IMAGE_INDEX_KEY = 'owa_sched_active_image_idx';
export const SCHEDULE_IMAGE_ID_KEY = 'owa_sched_active_image_id';
export const SCHEDULE_IMAGE_MIRROR_KEY = 'west-schedule-active-image';
export const SCHEDULE_IMAGE_CHANGE_EVENT = 'west:schedule-image-changed';
export const MAX_SCHEDULE_PROFILES = 20;

export const DAY_LABELS_FULL: string[] = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];

export const DAY_LABELS_SHORT: string[] = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export const SCHEDULE_BLOCK_COLORS: string[] = [
  '#3B82F6',
  '#8B5CF6',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#06B6D4',
  '#EF4444',
  '#6366F1',
];

export interface ScheduleBlock {
  id: string;
  title: string;
  day: number; // 0 = Lunes .. 6 = Domingo
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  color: string;
  room?: string;
  teacher?: string;
  courseId?: string;
  coverImage?: string;
  detectedCourseKey?: string;
}

export interface DetectedScheduleCourse {
  name: string;
  color: string;
  teacher?: string;
  code?: string;
  matchedCourseId?: string;
}

export type ScheduleImportMode = 'append' | 'replace';

export interface ScheduleTemporalities {
  morningFree: string;
  afternoonFree: string;
  eveningFree: string;
  weekendFree: string;
  freeCoverImage?: string;
}

export interface ScheduleProfile {
  id: string;
  name: string;
  startHour: number;
  endHour: number;
  blocks: ScheduleBlock[];
  temporalities?: ScheduleTemporalities;
  imageId?: string; // Photo this schedule was loaded from (see scheduleImages.ts)
}

export interface ScheduleStoreState {
  activeProfileId: string;
  profiles: ScheduleProfile[];
  plannerProfileIds?: string[];
  updatedAt?: number;
}

export function getPlannerScheduleProfileIds(store: ScheduleStoreState): readonly string[] {
  return store.plannerProfileIds ?? [store.activeProfileId];
}

/** Connects or disconnects one schedule from the calendar and leaves the others as they were. */
export function withPlannerLink(store: ScheduleStoreState, profileId: string, connected: boolean): ScheduleStoreState {
  const rest = getPlannerScheduleProfileIds(store).filter(id => id !== profileId);
  return { ...store, plannerProfileIds: connected ? [...rest, profileId] : rest };
}

export const DEFAULT_TEMPORALITIES: ScheduleTemporalities = {
  morningFree: 'Mañana libre · Buen momento para repasar o adelantar tareas',
  afternoonFree: 'Tarde libre · Espacio disponible para estudio profundo',
  eveningFree: 'Noche tranquila · Cierre de jornada y descanso',
  weekendFree: 'Fin de semana · Avanza a tu ritmo o descansa',
};

export const SCHEDULE_PROMPT_TEMPLATE = `Convierte mi horario (texto, tabla o imagen) en un JSON válido para West.
Responde ÚNICAMENTE con el bloque JSON, sin texto extra antes ni después.

Formato exacto requerido:
{
  "name": "Nombre del horario (ej. Semestre 2026-II)",
  "detectedCourses": [
    {
      "name": "Nombre limpio de la materia",
      "code": "Código opcional (ej. MAT-101)",
      "teacher": "Docente si aparece",
      "color": "#3B82F6"
    }
  ],
  "blocks": [
    {
      "title": "Nombre de la clase o bloque",
      "days": [0, 2, 4],
      "startTime": "08:00",
      "endTime": "10:00",
      "room": "Aula o lugar (opcional)",
      "teacher": "Docente (opcional)",
      "color": "#3B82F6"
    }
  ],
  "temporalities": {
    "morningFree": "Mensaje cuando no hay bloques en la mañana",
    "afternoonFree": "Mensaje cuando no hay bloques en la tarde",
    "eveningFree": "Mensaje cuando no hay bloques en la noche",
    "weekendFree": "Mensaje para el fin de semana"
  }
}

Reglas:
- "days": arreglo con índices de día donde 0=Lunes, 1=Martes, 2=Miércoles, 3=Jueves, 4=Viernes, 5=Sábado, 6=Domingo.
- "startTime" y "endTime" SIEMPRE en formato 24h "HH:MM" (convierte AM/PM: "2:30 PM" -> "14:30", "12:15 PM" -> "12:15", "12:00 AM" -> "00:00").
- Usa colores hex distintos por materia (#3B82F6, #8B5CF6, #10B981, #F59E0B, #EC4899, #06B6D4, #EF4444, #6366F1).
- Si una materia se repite varios días a la misma hora, agrúpala en "days" o sepárala en bloques individuales.
- Si es una imagen, identifica los encabezados de los días y las horas antes de leer las celdas. Respeta la duración completa de las celdas combinadas.
- Omite celdas vacías, recreos y datos ilegibles. Separa el nombre limpio del curso, el código, el aula y el docente en "teacher".

Aquí está mi horario:
[PEGA O ADJUNTA TU HORARIO AQUÍ]`;

function createDefaultStore(): ScheduleStoreState {
  return {
    activeProfileId: 'default',
    profiles: [
      {
        id: 'default',
        name: 'Horario Principal',
        startHour: 6,
        endHour: 22,
        blocks: [],
        temporalities: { ...DEFAULT_TEMPORALITIES },
      },
    ],
  };
}

export function compressScheduleImageDataUrl(src: string, maxW = 1600, quality = 0.86): Promise<string> {
  return new Promise(resolve => {
    const img = new Image();
    img.onerror = () => resolve(src);
    img.onload = () => {
      const scale = Math.min(1, maxW / Math.max(1, img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(src);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      try {
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(src);
      }
    };
    img.src = src;
  });
}

export function normalizeHHMM(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw
    .trim()
    .toLowerCase()
    .replace(/^(\d{1,2})\s*[h.]\s*(\d{2})/i, '$1:$2')
    .replace(/\./g, '');
  // Support 24h "8:00", "08:30", "14:00", "14h30", "08.00", or 12h "2:30 pm"
  const m12 = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2] || '0', 10);
    const ap = m12[3];
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    if (ap === 'pm' && h !== 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  const m24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*hrs?)?$/);
  if (!m24) return null;
  const h = parseInt(m24[1], 10);
  const min = parseInt(m24[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '').split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

/** Last minute a block can end at: a class that ends at midnight still belongs to its own day. */
const DAY_END = '23:59';

/**
 * Splits a range into the days it covers. "22:00 a 00:00" ends with the day and
 * "22:00 a 01:00" continues on the next one, instead of being dropped as invalid.
 */
export function scheduleRanges(day: number, rawStart: unknown, rawEnd: unknown): { day: number; startTime: string; endTime: string }[] {
  const startTime = normalizeHHMM(rawStart);
  const midnight = typeof rawEnd === 'string' && /^24[:.h]?00/.test(rawEnd.trim());
  const endTime = midnight ? '00:00' : normalizeHHMM(rawEnd);
  if (!startTime || !endTime || startTime === endTime) return [];
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (end > start) return [{ day, startTime, endTime }];
  // Only evening classes run past midnight; "10:00 a 8:00" is a reading mistake.
  if (start < 17 * 60 || end > 6 * 60) return [];
  const first = { day, startTime, endTime: DAY_END };
  return end === 0 ? [first] : [first, { day: (day + 1) % 7, startTime: '00:00', endTime }];
}

const DAY_NAME_MAP: Record<string, number> = {
  lunes: 0,
  lun: 0,
  lu: 0,
  l: 0,
  monday: 0,
  mon: 0,
  martes: 1,
  mar: 1,
  ma: 1,
  tuesday: 1,
  tue: 1,
  miercoles: 2,
  miércoles: 2,
  mie: 2,
  mié: 2,
  mi: 2,
  x: 2,
  wednesday: 2,
  wed: 2,
  jueves: 3,
  jue: 3,
  ju: 3,
  j: 3,
  thursday: 3,
  thu: 3,
  viernes: 4,
  vie: 4,
  vi: 4,
  v: 4,
  friday: 4,
  fri: 4,
  sabado: 5,
  sábado: 5,
  sab: 5,
  sáb: 5,
  sa: 5,
  saturday: 5,
  sat: 5,
  domingo: 6,
  dom: 6,
  do: 6,
  d: 6,
  sunday: 6,
  sun: 6,
};

const ROMAN_COURSE_MAP: Record<string, string> = {
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
};

const SCHEDULE_MODALITY_RE = /\b(?:lab|laboratorio|teoria|practica|taller|seminario|grupo|sec|seccion|turno|virtual|presencial)\b/g;
const COURSE_STOPWORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'para', 'con', 'al']);

export function normalizeScheduleCourseName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\[[^\]]{1,28}\]|\([^)]{1,28}\)/g, ' ')
    .replace(/^\s*[a-z]{2,6}[-\s]?\d{2,5}[a-z]?\s*[-:|]?\s*/i, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(tok => ROMAN_COURSE_MAP[tok] || tok)
    .join(' ');
}

function stripCourseNoise(norm: string): string {
  return norm
    .replace(SCHEDULE_MODALITY_RE, ' ')
    .replace(/\s+[a-z]\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function singularizeEs(tok: string): string {
  if (tok.length > 4 && tok.endsWith('es') && !tok.endsWith('ses')) return tok.slice(0, -2);
  if (tok.length > 4 && tok.endsWith('s')) return tok.slice(0, -1);
  return tok;
}

export function findBestCourseMatch<T extends { id: string; name: string; color?: string }>(
  rawName: string,
  courses: readonly T[]
): T | undefined {
  const key = normalizeScheduleCourseName(rawName);
  if (!key || key === 'general' || courses.length === 0) return undefined;
  const cleanKey = stripCourseNoise(key) || key;
  const keyTokens = new Set(
    cleanKey.split(' ').filter(t => t && !COURSE_STOPWORDS.has(t)).map(singularizeEs)
  );

  let bestCourse: T | undefined;
  let bestScore = 0;

  for (const course of courses) {
    const cNorm = normalizeScheduleCourseName(course.name);
    if (!cNorm) continue;
    const cleanCourse = stripCourseNoise(cNorm) || cNorm;
    if (cNorm === key || cleanCourse === cleanKey) {
      return course;
    }
    if (cleanKey.length >= 4 && cleanCourse.length >= 4 && (cleanCourse.includes(cleanKey) || cleanKey.includes(cleanCourse))) {
      const ratio = Math.min(cleanKey.length, cleanCourse.length) / Math.max(cleanKey.length, cleanCourse.length);
      const score = 0.72 + ratio * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestCourse = course;
      }
      continue;
    }
    const cTokens = new Set(
      cleanCourse.split(' ').filter(t => t && !COURSE_STOPWORDS.has(t)).map(singularizeEs)
    );
    if (keyTokens.size === 0 || cTokens.size === 0) continue;
    let shared = 0;
    for (const t of keyTokens) {
      if (cTokens.has(t)) shared++;
    }
    if (shared === 0) continue;
    const jaccard = shared / (keyTokens.size + cTokens.size - shared);
    if (jaccard >= 0.6 && jaccard > bestScore) {
      bestScore = jaccard;
      bestCourse = course;
    }
  }
  return bestCourse;
}

function expandRawDays(raw: unknown, oneBasedHint: boolean): number[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.flatMap(item => expandRawDays(item, oneBasedHint))));
  }
  const single = parseDayValue(raw, oneBasedHint);
  if (single !== null) return [single];
  if (typeof raw === 'string') {
    const rangeMatch = raw.trim().match(/^([a-zA-Záéíóúüñ0-9]+)(?:\s*[-–—]\s*|\s+a\s+|\s+al\s+)([a-zA-Záéíóúüñ0-9]+)$/i);
    if (rangeMatch) {
      const a = parseDayValue(rangeMatch[1], oneBasedHint);
      const b = parseDayValue(rangeMatch[2], oneBasedHint);
      if (a !== null && b !== null && b >= a) {
        return Array.from({ length: b - a + 1 }, (_, i) => a + i);
      }
    }
    const parts = raw
      .split(/[,;/|]+|\s+-\s+|\s+y\s+|\s+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      return Array.from(
        new Set(parts.map(part => parseDayValue(part, oneBasedHint)).filter((d): d is number => d !== null))
      );
    }
  }
  return [];
}

function parseDayValue(v: unknown, oneBasedHint = false): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const n = Math.round(v);
    if (oneBasedHint) {
      if (n >= 1 && n <= 7) return n - 1;
      return null;
    }
    if (n >= 0 && n <= 6) return n;
    if (n === 7) return 6;
    return null;
  }
  if (typeof v === 'string') {
    const cleaned = v
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (cleaned in DAY_NAME_MAP) return DAY_NAME_MAP[cleaned];
    const asNum = Number(cleaned);
    if (Number.isFinite(asNum)) return parseDayValue(asNum, oneBasedHint);
  }
  return null;
}

function sanitizeTemporalities(raw: unknown): ScheduleTemporalities {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    morningFree:
      typeof obj.morningFree === 'string' && obj.morningFree.trim()
        ? obj.morningFree.trim()
        : DEFAULT_TEMPORALITIES.morningFree,
    afternoonFree:
      typeof obj.afternoonFree === 'string' && obj.afternoonFree.trim()
        ? obj.afternoonFree.trim()
        : DEFAULT_TEMPORALITIES.afternoonFree,
    eveningFree:
      typeof obj.eveningFree === 'string' && obj.eveningFree.trim()
        ? obj.eveningFree.trim()
        : DEFAULT_TEMPORALITIES.eveningFree,
    weekendFree:
      typeof obj.weekendFree === 'string' && obj.weekendFree.trim()
        ? obj.weekendFree.trim()
        : DEFAULT_TEMPORALITIES.weekendFree,
    freeCoverImage:
      typeof obj.freeCoverImage === 'string' && obj.freeCoverImage.trim()
        ? obj.freeCoverImage.trim()
        : undefined,
  };
}

function sanitizeBlock(raw: unknown, idx: number): ScheduleBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (!title) return null;
  const day = parseDayValue(b.day);
  if (day === null) return null;
  const [range] = scheduleRanges(day, b.startTime ?? b.start, b.endTime ?? b.end);
  if (!range) return null;
  const { startTime, endTime } = range;
  const color =
    typeof b.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(b.color.trim())
      ? b.color.trim()
      : SCHEDULE_BLOCK_COLORS[idx % SCHEDULE_BLOCK_COLORS.length];
  return {
    id:
      typeof b.id === 'string' && b.id.trim()
        ? b.id.trim()
        : `blk-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    day,
    startTime,
    endTime,
    color,
    room:
      typeof b.room === 'string' && b.room.trim()
        ? b.room.trim()
        : typeof b.subtitle === 'string' && b.subtitle.trim()
          ? b.subtitle.trim()
          : undefined,
    teacher: typeof b.teacher === 'string' && b.teacher.trim() ? b.teacher.trim() : undefined,
    courseId: typeof b.courseId === 'string' && b.courseId.trim() ? b.courseId.trim() : undefined,
    coverImage:
      typeof b.coverImage === 'string' && b.coverImage.trim() ? b.coverImage.trim() : undefined,
  };
}

export function sanitizeScheduleStore(raw: unknown): ScheduleStoreState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.profiles) || obj.profiles.length === 0) return null;
  const profiles: ScheduleProfile[] = [];
  for (let i = 0; i < Math.min(MAX_SCHEDULE_PROFILES, obj.profiles.length); i++) {
    const p = obj.profiles[i] as Record<string, unknown>;
    if (!p || typeof p !== 'object') continue;
    const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `sched-${i + 1}`;
    const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `Horario ${i + 1}`;
    const blocks: ScheduleBlock[] = [];
    if (Array.isArray(p.blocks)) {
      p.blocks.forEach((b, bi) => {
        const clean = sanitizeBlock(b, bi);
        if (clean) blocks.push(clean);
      });
    }
    profiles.push({
      id,
      name,
      startHour: typeof p.startHour === 'number' && p.startHour >= 0 && p.startHour <= 12 ? p.startHour : 6,
      endHour: typeof p.endHour === 'number' && p.endHour >= 13 && p.endHour <= 24 ? p.endHour : 22,
      blocks,
      temporalities: sanitizeTemporalities(p.temporalities),
      ...(typeof p.imageId === 'string' && p.imageId.trim() ? { imageId: p.imageId.trim() } : {}),
    });
  }
  if (profiles.length === 0) return null;
  const activeProfileId =
    typeof obj.activeProfileId === 'string' && profiles.some(p => p.id === obj.activeProfileId)
      ? obj.activeProfileId
      : profiles[0].id;
  return {
    activeProfileId,
    profiles,
    plannerProfileIds: Array.isArray(obj.plannerProfileIds)
      ? [...new Set(obj.plannerProfileIds.filter((id): id is string => typeof id === 'string' && profiles.some(p => p.id === id)))]
      : undefined,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : undefined,
  };
}

export type ParsedScheduleImportResult =
  | {
      ok: true;
      name?: string;
      blocks: ScheduleBlock[];
      temporalities?: ScheduleTemporalities;
      detectedCourses: DetectedScheduleCourse[];
      skipped: string[]; // Rows without a readable day or time, so the user can add them by hand
    }
  | { ok: false; error: string };

export function parseScheduleJsonImport(
  rawText: string,
  courses: readonly { id: string; name: string; color?: string }[] = []
): ParsedScheduleImportResult {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    return { ok: false, error: 'Pega el JSON generado antes de importar.' };
  }

  let candidate = cleaned;
  if (!candidate.startsWith('{') && !candidate.startsWith('[')) {
    const objStart = candidate.indexOf('{');
    const arrStart = candidate.indexOf('[');
    const start =
      objStart >= 0 && arrStart >= 0 ? Math.min(objStart, arrStart) : Math.max(objStart, arrStart);
    if (start >= 0) {
      const endChar = candidate[start] === '{' ? '}' : ']';
      const end = candidate.lastIndexOf(endChar);
      if (end > start) candidate = candidate.slice(start, end + 1);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return {
      ok: false,
      error: 'El texto no es un JSON válido. Asegúrate de copiar toda la respuesta JSON.',
    };
  }

  const rootObj = !Array.isArray(parsed) && parsed && typeof parsed === 'object'
    ? (parsed as Record<string, unknown>)
    : null;
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(rootObj?.blocks)
      ? rootObj!.blocks
      : Array.isArray(rootObj?.schedule)
        ? rootObj!.schedule
        : null;

  if (!rawList || rawList.length === 0) {
    return {
      ok: false,
      error: 'No se encontró una lista de "blocks" con bloques horarios en el JSON.',
    };
  }

  // Detect if numeric days are 1..7 (e.g. contains 7 and never 0)
  let sawZero = false;
  let sawSeven = false;
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const it = item as Record<string, unknown>;
    const ds = Array.isArray(it.days) ? it.days : it.day !== undefined ? [it.day] : [];
    for (const d of ds) {
      if (d === 0 || d === '0') sawZero = true;
      if (d === 7 || d === '7') sawSeven = true;
    }
  }
  const oneBased = sawSeven && !sawZero;

  const blocks: ScheduleBlock[] = [];
  const normalizeName = (name: string) => normalizeScheduleCourseName(name);
  const findCourseMatch = (rawName: string) => findBestCourseMatch(rawName, courses);

  const detectedByKey = new Map<string, DetectedScheduleCourse>();
  const registerDetectedCourse = (rawName: string, color: string, teacher?: string, code?: string) => {
    const cleanName = rawName.trim();
    const norm = normalizeName(cleanName);
    if (!cleanName || !norm) return { course: undefined, norm: '' };
    const existingCourse = findCourseMatch(cleanName);
    const prev = detectedByKey.get(norm);
    if (prev) {
      if (!prev.teacher && teacher) prev.teacher = teacher;
      if (!prev.code && code) prev.code = code;
      return { course: existingCourse, norm };
    }
    detectedByKey.set(norm, {
      name: existingCourse && normalizeName(existingCourse.name) === norm ? existingCourse.name : cleanName,
      color: existingCourse?.color || color,
      teacher,
      code,
      matchedCourseId: existingCourse?.id,
    });
    return { course: existingCourse, norm };
  };

  if (Array.isArray(rootObj?.detectedCourses)) {
    (rootObj.detectedCourses as unknown[]).forEach((rawCourse, idx) => {
      if (!rawCourse || typeof rawCourse !== 'object') return;
      const rc = rawCourse as Record<string, unknown>;
      const cName = typeof rc.name === 'string' ? rc.name.trim() : '';
      if (!cName) return;
      const cColor =
        typeof rc.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rc.color.trim())
          ? rc.color.trim()
          : SCHEDULE_BLOCK_COLORS[idx % SCHEDULE_BLOCK_COLORS.length];
      const cTeacher = typeof rc.teacher === 'string' && rc.teacher.trim() ? rc.teacher.trim() : undefined;
      const cCode = typeof rc.code === 'string' && rc.code.trim() ? rc.code.trim() : undefined;
      registerDetectedCourse(cName, cColor, cTeacher, cCode);
    });
  }

  const seen = new Set<string>();
  const skipped: string[] = [];
  rawList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const it = item as Record<string, unknown>;
    const title = String(it.title || it.name || it.subject || it.materia || '').trim();
    if (!title) return;
    const rawStart = it.startTime ?? it.start ?? it.inicio;
    const rawEnd = it.endTime ?? it.end ?? it.fin;
    const rawDays = it.days !== undefined
      ? it.days
      : it.dias !== undefined
        ? it.dias
        : it.day !== undefined
          ? it.day
          : it.dia !== undefined
            ? it.dia
            : [];
    const ranges = expandRawDays(rawDays, oneBased).flatMap(day => scheduleRanges(day, rawStart, rawEnd));
    if (ranges.length === 0) {
      skipped.push(title);
      return;
    }
    const color =
      typeof it.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(it.color.trim())
        ? it.color.trim()
        : SCHEDULE_BLOCK_COLORS[idx % SCHEDULE_BLOCK_COLORS.length];
    const room = String(it.room || it.subtitle || it.aula || it.place || '').trim() || undefined;
    const teacher = String(it.teacher || it.docente || it.profesor || '').trim() || undefined;
    const coverImage =
      typeof it.coverImage === 'string' && it.coverImage.trim() ? it.coverImage.trim() : undefined;
    const explicitCourse = typeof it.courseName === 'string' ? it.courseName.trim() : '';
    const reg = explicitCourse
      ? registerDetectedCourse(explicitCourse, color, teacher)
      : registerDetectedCourse(title, color, teacher);
    const course = reg.course;
    const courseKey = reg.norm || normalizeName(title);

    for (const { day, startTime, endTime } of ranges) {
      const blockKey = `${day}:${startTime}:${endTime}:${normalizeName(title)}`;
      if (seen.has(blockKey)) continue;
      seen.add(blockKey);
      blocks.push({
        id: `imp-${Date.now().toString(36)}-${idx}-${day}-${Math.random().toString(36).slice(2, 5)}`,
        title,
        day,
        startTime,
        endTime,
        color: course?.color || color,
        ...(course ? { courseId: course.id } : {}),
        ...(courseKey ? { detectedCourseKey: courseKey } : {}),
        room,
        ...(teacher ? { teacher } : {}),
        coverImage,
      });
    }
  });

  if (blocks.length === 0) {
    return {
      ok: false,
      error: 'Ningún bloque del JSON tenía título, día válido y horas HH:MM correctas.',
    };
  }

  // One colour per subject: AIs often repeat a colour, or leave it out on some rows.
  const detected = [...detectedByKey.values()];
  const taken = new Set(detected.filter(course => course.matchedCourseId).map(course => course.color.toLowerCase()));
  for (const course of detected) {
    if (course.matchedCourseId) continue;
    if (taken.has(course.color.toLowerCase())) {
      course.color = SCHEDULE_BLOCK_COLORS.find(color => !taken.has(color.toLowerCase())) ?? course.color;
    }
    taken.add(course.color.toLowerCase());
  }
  for (const block of blocks) block.color = detectedByKey.get(block.detectedCourseKey || '')?.color ?? block.color;

  const name =
    typeof rootObj?.name === 'string' && rootObj.name.trim() ? rootObj.name.trim() : undefined;
  const temporalities = rootObj?.temporalities
    ? sanitizeTemporalities(rootObj.temporalities)
    : undefined;

  return {
    ok: true,
    name,
    blocks,
    temporalities,
    detectedCourses: detected,
    skipped,
  };
}

/** Import target that adds a schedule next to the saved ones. */
export const NEW_SCHEDULE_ID = '__new__';

export function applyScheduleImportWithCourses(
  parsed: Extract<ParsedScheduleImportResult, { ok: true }>,
  opts: {
    createMissingCourses: boolean;
    fallbackProfileName?: string;
    targetProfileId?: string;
    imageId?: string;
    mode?: ScheduleImportMode;
    courses?: readonly { id: string; name: string; color?: string }[];
    courseAssignments?: Record<string, string>;
    addCourse?: (course: {
      name: string;
      color: string;
      progress: number;
      totalTasks: number;
      completedTasks: number;
      hoursStudied: number;
      studyTopics: [];
    }) => string;
  }
): { blocks: ScheduleBlock[]; createdCourseCount: number; savedStore: ScheduleStoreState; profileId: string } {
  let store = loadScheduleStore();
  let targetId = opts.targetProfileId ?? store.activeProfileId;
  if (targetId === NEW_SCHEDULE_ID) {
    if (!parsed.blocks.length) {
      return { blocks: [], createdCourseCount: 0, savedStore: store, profileId: store.activeProfileId };
    }
    const created = withNewSchedule(store, parsed.name || opts.fallbackProfileName);
    store = created.store;
    targetId = created.profile.id;
  }
  const target = store.profiles.find(p => p.id === targetId);
  if (!target) throw new Error('El horario de destino ya no existe. Selecciona otro horario.');

  const append = opts.mode === 'append';
  const blockSlot = (b: ScheduleBlock) => `${b.day}:${b.startTime}:${b.endTime}:${normalizeScheduleCourseName(b.title)}`;
  const existingSlots = new Set(target.blocks.map(blockSlot));
  const incoming = append ? parsed.blocks.filter(block => !existingSlots.has(blockSlot(block))) : parsed.blocks;
  if (incoming.length === 0) return { blocks: [], createdCourseCount: 0, savedStore: store, profileId: target.id };

  const incomingKeys = new Set(incoming.map(b => b.detectedCourseKey || normalizeScheduleCourseName(b.title)));
  const createdByKey = new Map<string, { id: string; color: string }>();
  const existingById = new Map((opts.courses || []).map(c => [c.id, c]));
  let createdCourseCount = 0;

  for (const dc of parsed.detectedCourses) {
    const key = normalizeScheduleCourseName(dc.name);
    if (!key || (append && !incomingKeys.has(key))) continue;
    const assigned = opts.courseAssignments?.[key];
    const shouldCreate = assigned === '__create__' || (assigned === undefined && !dc.matchedCourseId && opts.createMissingCourses);
    if (!shouldCreate || !opts.addCourse || createdByKey.has(key)) continue;
    const newId = opts.addCourse({
      name: dc.name,
      color: dc.color,
      progress: 0,
      totalTasks: 0,
      completedTasks: 0,
      hoursStudied: 0,
      studyTopics: [],
    });
    if (newId) {
      createdByKey.set(key, { id: newId, color: dc.color });
      createdCourseCount++;
    }
  }

  const finalBlocks: ScheduleBlock[] = incoming.map(({ detectedCourseKey, ...block }) => {
    const key = detectedCourseKey || normalizeScheduleCourseName(block.title);
    const assigned = key && opts.courseAssignments ? opts.courseAssignments[key] : undefined;
    if (assigned !== undefined) {
      if (assigned === '') {
        const { courseId: _drop, ...rest } = block;
        return rest;
      }
      if (assigned === '__create__') {
        const created = key ? createdByKey.get(key) : undefined;
        if (created) return { ...block, courseId: created.id, color: created.color };
      }
      const existing = existingById.get(assigned);
      if (existing) return { ...block, courseId: existing.id, color: existing.color || block.color };
      const { courseId: _drop, ...rest } = block;
      return rest;
    }
    if (block.courseId) return block;
    const match = key ? createdByKey.get(key) : undefined;
    return match ? { ...block, courseId: match.id, color: match.color } : block;
  });

  // A loaded schedule always reaches the calendar; disconnecting it is the user's choice.
  const savedStore = saveScheduleStore({
    ...withPlannerLink(store, target.id, true),
    profiles: store.profiles.map(p =>
      p.id === target.id
        ? {
            ...p,
            ...(opts.imageId ? { imageId: opts.imageId } : {}),
            name: append ? p.name : parsed.name || opts.fallbackProfileName || p.name,
            blocks: append ? [...p.blocks, ...finalBlocks] : finalBlocks,
            temporalities: append ? p.temporalities : parsed.temporalities || p.temporalities,
          }
        : p
    ),
  });

  return { blocks: finalBlocks, createdCourseCount, savedStore, profileId: target.id };
}

export function resolveFreeTimeTemporality(
  profile: ScheduleProfile | undefined,
  now: Date
): { period: string; message: string; coverImage?: string } {
  const temps = sanitizeTemporalities(profile?.temporalities);
  const dow = now.getDay(); // 0=Sun, 6=Sat
  const h = now.getHours();
  if (dow === 0 || dow === 6) {
    return {
      period: 'Fin de semana',
      message: temps.weekendFree,
      coverImage: temps.freeCoverImage,
    };
  }
  if (h >= 5 && h < 13) {
    return {
      period: 'Mañana libre',
      message: temps.morningFree,
      coverImage: temps.freeCoverImage,
    };
  }
  if (h >= 13 && h < 19) {
    return {
      period: 'Tarde libre',
      message: temps.afternoonFree,
      coverImage: temps.freeCoverImage,
    };
  }
  return {
    period: 'Noche libre',
    message: temps.eveningFree,
    coverImage: temps.freeCoverImage,
  };
}

const LEGACY_SCHEDULE_LS_KEYS = [
  SCHEDULE_STORE_KEY,
  'owa_frame_schedule_store_v1',
  'west_schedule_store',
  'owa_schedule_store_v1',
];

export function isDefaultDemoSchedule(store: ScheduleStoreState | null | undefined): boolean {
  if (!store || !Array.isArray(store.profiles) || store.profiles.length !== 1) return false;
  const p = store.profiles[0];
  if (p.id !== 'default' || p.name !== 'Horario Principal') return false;
  if (!Array.isArray(p.blocks) || p.blocks.length !== 3) return false;
  return (
    p.blocks[0]?.id === 'demo-1' &&
    p.blocks[1]?.id === 'demo-2' &&
    p.blocks[2]?.id === 'demo-3' &&
    !store.updatedAt
  );
}

function readStoredActiveProfileId(): string | null {
  try {
    const id = localStorage.getItem(SCHEDULE_ACTIVE_PROFILE_KEY);
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredActiveProfileId(profileId: string): void {
  try {
    if (profileId && profileId.trim()) {
      localStorage.setItem(SCHEDULE_ACTIVE_PROFILE_KEY, profileId.trim());
    }
  } catch {
    /* ignore */
  }
}

function applyStoredActiveProfile(store: ScheduleStoreState): ScheduleStoreState {
  const storedId = readStoredActiveProfileId();
  if (storedId && store.profiles.some(p => p.id === storedId) && store.activeProfileId !== storedId) {
    return { ...store, activeProfileId: storedId };
  }
  return store;
}

function readLocalScheduleCandidate(): { store: ScheduleStoreState; fromPrimary: boolean } | null {
  for (const key of LEGACY_SCHEDULE_LS_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const clean = sanitizeScheduleStore(JSON.parse(raw));
      if (clean && !isDefaultDemoSchedule(clean)) {
        return { store: applyStoredActiveProfile(clean), fromPrimary: key === SCHEDULE_STORE_KEY };
      }
    } catch {
      /* try next key */
    }
  }
  return null;
}

let scheduleLocalMutation = false;
let lastHydratedSchedule: ScheduleStoreState | null = null;
let scheduleHydrationPromise: Promise<ScheduleStoreState | null> | null = null;

export function loadScheduleStore(): ScheduleStoreState {
  const candidate = readLocalScheduleCandidate();
  if (lastHydratedSchedule && (!candidate || (lastHydratedSchedule.updatedAt || 0) >= (candidate.store.updatedAt || 0))) {
    // The primary copy may lack covers or still contain an older revision if storage was full.
    return applyStoredActiveProfile(lastHydratedSchedule);
  }
  if (candidate) {
    if (!candidate.fromPrimary) {
      try {
        localStorage.setItem(SCHEDULE_STORE_KEY, JSON.stringify(candidate.store));
      } catch {
        /* ignore */
      }
    }
    return candidate.store;
  }
  return createDefaultStore();
}

function stripHeavyCoversForLocalStorage(state: ScheduleStoreState): ScheduleStoreState & { _leanCovers?: boolean } {
  let stripped = false;
  const profiles = state.profiles.map(p => ({
    ...p,
    blocks: p.blocks.map(b => {
      if (b.coverImage && b.coverImage.startsWith('data:') && b.coverImage.length > 48_000) {
        stripped = true;
        const { coverImage: _c, ...rest } = b;
        return rest;
      }
      return b;
    }),
    temporalities: p.temporalities
      ? (() => {
          const t = { ...p.temporalities };
          if (t.freeCoverImage && t.freeCoverImage.startsWith('data:') && t.freeCoverImage.length > 48_000) {
            stripped = true;
            delete t.freeCoverImage;
          }
          return t;
        })()
      : undefined,
  }));
  return stripped ? { ...state, profiles, _leanCovers: true } : state;
}

function safeWriteScheduleLocalStorage(stamped: ScheduleStoreState): void {
  writeStoredActiveProfileId(stamped.activeProfileId);
  try {
    localStorage.setItem(SCHEDULE_STORE_KEY, JSON.stringify(stamped));
  } catch {
    try {
      const lean = stripHeavyCoversForLocalStorage(stamped);
      localStorage.setItem(SCHEDULE_STORE_KEY, JSON.stringify(lean));
    } catch {
      /* IndexedDB + disk mirror still hold the complete schedule */
    }
  }
}

export function saveScheduleStore(state: ScheduleStoreState): ScheduleStoreState {
  scheduleLocalMutation = true;
  const now = Math.max(Date.now(), (lastHydratedSchedule?.updatedAt || 0) + 1, (state.updatedAt || 0) + 1);
  const clean = sanitizeScheduleStore(state) || createDefaultStore();
  const stamped: ScheduleStoreState = { ...clean, updatedAt: now };
  lastHydratedSchedule = stamped;
  safeWriteScheduleLocalStorage(stamped);
  writeMirroredState(SCHEDULE_STORE_DISK_KEY, SCHEDULE_STORE_IDB_KEY, stamped, now);
  window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: stamped }));
  return stamped;
}

export function setActiveScheduleProfile(profileId: string): ScheduleStoreState {
  const current = loadScheduleStore();
  const validId = current.profiles.some(p => p.id === profileId)
    ? profileId
    : current.profiles[0]?.id || 'default';
  // Stores saved before connections existed follow the active schedule. Looking at
  // another one must not take the previous one off the calendar.
  const plannerProfileIds = current.plannerProfileIds ?? [...new Set([current.activeProfileId, validId])];
  return saveScheduleStore({ ...current, plannerProfileIds, activeProfileId: validId });
}

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
export const newBlockId = () => uid('blk');

function uniqueName(store: ScheduleStoreState, wanted: string): string {
  const taken = new Set(store.profiles.map(p => p.name.trim().toLowerCase()));
  if (!taken.has(wanted.toLowerCase())) return wanted;
  let n = 2;
  while (taken.has(`${wanted} ${n}`.toLowerCase())) n++;
  return `${wanted} ${n}`;
}

/** Adds a schedule, selects it and connects it to the calendar. Nothing is saved yet. */
export function withNewSchedule(
  store: ScheduleStoreState,
  name?: string,
  from?: Partial<ScheduleProfile>
): { store: ScheduleStoreState; profile: ScheduleProfile } {
  if (store.profiles.length >= MAX_SCHEDULE_PROFILES) {
    throw new Error(`Puedes guardar hasta ${MAX_SCHEDULE_PROFILES} horarios. Elimina uno para añadir otro.`);
  }
  const profile: ScheduleProfile = {
    startHour: 6,
    endHour: 22,
    temporalities: { ...DEFAULT_TEMPORALITIES },
    ...from,
    blocks: (from?.blocks || []).map(block => ({ ...block, id: newBlockId() })),
    id: uid('sched'),
    name: uniqueName(store, name?.trim() || 'Horario'),
  };
  // Keep an untouched first schedule from staying around as an empty tab.
  const [only] = store.profiles;
  const replaceEmpty = store.profiles.length === 1 && only.id === 'default' && !only.blocks.length && !only.imageId;
  const base = replaceEmpty ? { ...store, profiles: [], plannerProfileIds: [] } : store;
  return {
    profile,
    store: { ...withPlannerLink(base, profile.id, true), activeProfileId: profile.id, profiles: [...base.profiles, profile] },
  };
}

export function withoutSchedule(store: ScheduleStoreState, profileId: string): ScheduleStoreState {
  const index = store.profiles.findIndex(p => p.id === profileId);
  if (index < 0) return store;
  const profiles = store.profiles.filter(p => p.id !== profileId);
  if (!profiles.length) return createDefaultStore();
  const activeProfileId = store.activeProfileId === profileId
    ? profiles[Math.min(index, profiles.length - 1)].id
    : store.activeProfileId;
  return { ...withPlannerLink(store, profileId, false), activeProfileId, profiles };
}

export function withScheduleBlocks(
  store: ScheduleStoreState,
  profileId: string,
  update: (blocks: ScheduleBlock[]) => ScheduleBlock[]
): ScheduleStoreState {
  return { ...store, profiles: store.profiles.map(p => (p.id === profileId ? { ...p, blocks: update(p.blocks) } : p)) };
}

export function hydrateScheduleStoreFromBackup(): Promise<ScheduleStoreState | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (scheduleHydrationPromise) return scheduleHydrationPromise.then(initial => lastHydratedSchedule || initial);
  scheduleHydrationPromise = (async () => {
    try {
      const candidate = readLocalScheduleCandidate();
      const parsedLs = candidate?.store || null;
      const lsIsDemo = isDefaultDemoSchedule(parsedLs);
      let lsLeanCovers = false;
      try {
        const raw = localStorage.getItem(SCHEDULE_STORE_KEY);
        if (raw && raw.includes('"_leanCovers":true')) lsLeanCovers = true;
      } catch { /* ignore */ }
      const lsTime = parsedLs && !lsIsDemo
        ? (typeof parsedLs.updatedAt === 'number'
            ? (lsLeanCovers ? Math.max(0, parsedLs.updatedAt - 1) : parsedLs.updatedAt)
            : 1)
        : -1;

      const newer = await readNewestMirroredState<ScheduleStoreState>(
        SCHEDULE_STORE_DISK_KEY,
        SCHEDULE_STORE_IDB_KEY,
        lsTime
      );
      if (scheduleLocalMutation) return lastHydratedSchedule;
      if (newer && newer.data) {
        const clean = sanitizeScheduleStore(newer.data);
        if (clean && (!isDefaultDemoSchedule(clean) || !parsedLs)) {
          const isStrictlyNewer = !parsedLs || newer.updatedAt > (parsedLs.updatedAt || 0);
          const resolved = isStrictlyNewer ? clean : applyStoredActiveProfile(clean);
          const stamped: ScheduleStoreState = {
            ...resolved,
            updatedAt: newer.updatedAt || Date.now(),
          };
          lastHydratedSchedule = stamped;
          safeWriteScheduleLocalStorage(stamped);
          window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: stamped }));
          return stamped;
        }
      }
      if (parsedLs && !lsIsDemo) {
        const synced = applyStoredActiveProfile(parsedLs);
        const stamped: ScheduleStoreState = {
          ...synced,
          updatedAt: synced.updatedAt || Date.now(),
        };
        lastHydratedSchedule = stamped;
        if (!candidate?.fromPrimary || stamped.activeProfileId !== parsedLs.activeProfileId) {
          safeWriteScheduleLocalStorage(stamped);
        }
        writeMirroredState(
          SCHEDULE_STORE_DISK_KEY,
          SCHEDULE_STORE_IDB_KEY,
          stamped,
          stamped.updatedAt
        );
        return stamped;
      }
    } catch {
      /* ignore */
    }
    return null;
  })();
  return scheduleHydrationPromise;
}

export interface ActiveScheduleImageRef {
  index: number;
  id?: string;
  updatedAt: number;
}

export function readActiveScheduleImageRef(): ActiveScheduleImageRef {
  let index = 0;
  let id: string | undefined;
  try {
    const rawIdx = Number(localStorage.getItem(SCHEDULE_IMAGE_INDEX_KEY) || '0');
    if (Number.isFinite(rawIdx) && rawIdx >= 0) index = Math.floor(rawIdx);
    const rawId = localStorage.getItem(SCHEDULE_IMAGE_ID_KEY);
    if (rawId && rawId.trim()) id = rawId.trim();
  } catch {
    /* ignore */
  }
  return { index, id, updatedAt: 0 };
}

export function saveActiveScheduleImageRef(index: number, id?: string): ActiveScheduleImageRef {
  const safeIndex = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0;
  const cleanId = id && id.trim() ? id.trim() : undefined;
  const ref: ActiveScheduleImageRef = {
    index: safeIndex,
    ...(cleanId ? { id: cleanId } : {}),
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(SCHEDULE_IMAGE_INDEX_KEY, String(safeIndex));
    if (cleanId) localStorage.setItem(SCHEDULE_IMAGE_ID_KEY, cleanId);
    else localStorage.removeItem(SCHEDULE_IMAGE_ID_KEY);
  } catch {
    /* ignore */
  }
  writeMirroredState(SCHEDULE_IMAGE_MIRROR_KEY, SCHEDULE_IMAGE_MIRROR_KEY, ref, ref.updatedAt);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SCHEDULE_IMAGE_CHANGE_EVENT, { detail: ref }));
  }
  return ref;
}

export async function hydrateActiveScheduleImageRef(): Promise<ActiveScheduleImageRef | null> {
  if (typeof window === 'undefined') return null;
  try {
    const hasLocal =
      localStorage.getItem(SCHEDULE_IMAGE_INDEX_KEY) !== null ||
      localStorage.getItem(SCHEDULE_IMAGE_ID_KEY) !== null;
    if (hasLocal) return null;
    const saved = await readNewestMirroredState<ActiveScheduleImageRef>(
      SCHEDULE_IMAGE_MIRROR_KEY,
      SCHEDULE_IMAGE_MIRROR_KEY,
      0
    );
    if (!saved?.data || typeof saved.data.index !== 'number') return null;
    if (
      localStorage.getItem(SCHEDULE_IMAGE_INDEX_KEY) !== null ||
      localStorage.getItem(SCHEDULE_IMAGE_ID_KEY) !== null
    ) {
      return null;
    }
    const safeIndex = Number.isFinite(saved.data.index) && saved.data.index >= 0
      ? Math.floor(saved.data.index)
      : 0;
    const cleanId = saved.data.id && saved.data.id.trim() ? saved.data.id.trim() : undefined;
    try {
      localStorage.setItem(SCHEDULE_IMAGE_INDEX_KEY, String(safeIndex));
      if (cleanId) localStorage.setItem(SCHEDULE_IMAGE_ID_KEY, cleanId);
    } catch {
      /* ignore */
    }
    const ref: ActiveScheduleImageRef = {
      index: safeIndex,
      ...(cleanId ? { id: cleanId } : {}),
      updatedAt: saved.updatedAt || Date.now(),
    };
    window.dispatchEvent(new CustomEvent(SCHEDULE_IMAGE_CHANGE_EVENT, { detail: ref }));
    return ref;
  } catch {
    return null;
  }
}

export function resolveActiveScheduleImageIndex(
  items: ReadonlyArray<{ id: string }>,
  ref: { index: number; id?: string }
): number {
  if (!items.length) return 0;
  if (ref.id) {
    const byId = items.findIndex(item => item && item.id === ref.id);
    if (byId >= 0) return byId;
  }
  const idx = Number.isFinite(ref.index) && ref.index >= 0 ? Math.floor(ref.index) : 0;
  return Math.max(0, Math.min(idx, items.length - 1));
}

if (typeof window !== 'undefined') {
  void hydrateScheduleStoreFromBackup();
  window.addEventListener('storage', e => {
    if (e.key === SCHEDULE_ACTIVE_PROFILE_KEY) {
      const latest = loadScheduleStore();
      lastHydratedSchedule = latest;
      window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: latest }));
      return;
    }
    if ((e.key === SCHEDULE_IMAGE_INDEX_KEY || e.key === SCHEDULE_IMAGE_ID_KEY)) {
      window.dispatchEvent(new CustomEvent(SCHEDULE_IMAGE_CHANGE_EVENT, { detail: readActiveScheduleImageRef() }));
      return;
    }
    if (e.key && LEGACY_SCHEDULE_LS_KEYS.includes(e.key) && e.newValue) {
      try {
        const clean = sanitizeScheduleStore(JSON.parse(e.newValue));
        if (clean) {
          const synced = applyStoredActiveProfile(clean);
          lastHydratedSchedule = synced;
          window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: synced }));
        }
      } catch {
        /* ignore */
      }
    }
  });
}
