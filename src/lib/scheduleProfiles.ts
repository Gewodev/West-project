import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

export const SCHEDULE_STORE_KEY = 'west_schedule_store_v1';
export const SCHEDULE_STORE_DISK_KEY = 'west-schedule-profiles';
export const SCHEDULE_STORE_IDB_KEY = 'west_schedule_profiles_idb_v1';
export const SCHEDULE_STORE_EVENT = 'west:schedule-store-changed';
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
  courseId?: string;
  coverImage?: string;
}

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
}

export interface ScheduleStoreState {
  activeProfileId: string;
  profiles: ScheduleProfile[];
  updatedAt?: number;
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
  "blocks": [
    {
      "title": "Nombre de la clase o bloque",
      "days": [0, 2, 4],
      "startTime": "08:00",
      "endTime": "10:00",
      "room": "Aula o lugar (opcional)",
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
- "startTime" y "endTime" en formato 24h "HH:MM" (ej. "09:30", "14:00").
- Usa colores hex distintos por materia (#3B82F6, #8B5CF6, #10B981, #F59E0B, #EC4899, #06B6D4, #EF4444, #6366F1).
- Si una materia se repite varios días a la misma hora, agrúpala en "days" o sepárala en bloques individuales.

Aquí está mi horario:
[PEGA O ADJUNTA TU HORARIO AQUÍ]`;

function createDefaultStore(): ScheduleStoreState {
  const todayIdx = new Date().getDay() === 0 ? 6 : new Date().getDay() - 1;
  return {
    activeProfileId: 'default',
    profiles: [
      {
        id: 'default',
        name: 'Horario Principal',
        startHour: 6,
        endHour: 22,
        blocks: [
          {
            id: 'demo-1',
            title: 'Estudio Profundo / Bloque 1',
            day: todayIdx,
            startTime: '08:00',
            endTime: '11:00',
            color: '#3B82F6',
            room: 'Escritorio Principal',
          },
          {
            id: 'demo-2',
            title: 'Práctica & Revisión',
            day: todayIdx,
            startTime: '11:30',
            endTime: '14:00',
            color: '#8B5CF6',
            room: 'Sala de Estudio',
          },
          {
            id: 'demo-3',
            title: 'Proyecto & Lectura',
            day: todayIdx,
            startTime: '16:00',
            endTime: '18:30',
            color: '#10B981',
            room: 'Laboratorio',
          },
        ],
        temporalities: { ...DEFAULT_TEMPORALITIES },
      },
    ],
  };
}

export function normalizeHHMM(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  // Support 24h "8:00", "08:30", "14:00", or 12h "2:30 pm"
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
  const m24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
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
  const startTime = normalizeHHMM(b.startTime ?? b.start);
  const endTime = normalizeHHMM(b.endTime ?? b.end);
  if (!startTime || !endTime) return null;
  if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) return null;
  const day = parseDayValue(b.day);
  if (day === null) return null;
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
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : undefined,
  };
}

export function parseScheduleJsonImport(
  rawText: string
):
  | { ok: true; name?: string; blocks: ScheduleBlock[]; temporalities?: ScheduleTemporalities }
  | { ok: false; error: string } {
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
  rawList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const it = item as Record<string, unknown>;
    const title = String(it.title || it.name || it.subject || it.materia || '').trim();
    if (!title) return;
    const startTime = normalizeHHMM(it.startTime ?? it.start ?? it.inicio);
    const endTime = normalizeHHMM(it.endTime ?? it.end ?? it.fin);
    if (!startTime || !endTime) return;
    if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) return;
    const rawDays = Array.isArray(it.days)
      ? it.days
      : Array.isArray(it.dias)
        ? it.dias
        : it.day !== undefined
          ? [it.day]
          : it.dia !== undefined
            ? [it.dia]
            : [];
    const parsedDays = Array.from(
      new Set(
        rawDays
          .map(d => parseDayValue(d, oneBased))
          .filter((d): d is number => d !== null)
      )
    );
    if (parsedDays.length === 0) return;
    const color =
      typeof it.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(it.color.trim())
        ? it.color.trim()
        : SCHEDULE_BLOCK_COLORS[idx % SCHEDULE_BLOCK_COLORS.length];
    const room = String(it.room || it.subtitle || it.aula || it.place || '').trim() || undefined;
    const coverImage =
      typeof it.coverImage === 'string' && it.coverImage.trim() ? it.coverImage.trim() : undefined;

    for (const d of parsedDays) {
      blocks.push({
        id: `imp-${Date.now().toString(36)}-${idx}-${d}-${Math.random().toString(36).slice(2, 5)}`,
        title,
        day: d,
        startTime,
        endTime,
        color,
        room,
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

  const name =
    typeof rootObj?.name === 'string' && rootObj.name.trim() ? rootObj.name.trim() : undefined;
  const temporalities = rootObj?.temporalities
    ? sanitizeTemporalities(rootObj.temporalities)
    : undefined;

  return { ok: true, name, blocks, temporalities };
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

function readLocalScheduleCandidate(): { store: ScheduleStoreState; fromPrimary: boolean } | null {
  for (const key of LEGACY_SCHEDULE_LS_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const clean = sanitizeScheduleStore(JSON.parse(raw));
      if (clean) {
        return { store: clean, fromPrimary: key === SCHEDULE_STORE_KEY };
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
  if (lastHydratedSchedule) return lastHydratedSchedule;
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
  const now = Date.now();
  const clean = sanitizeScheduleStore(state) || createDefaultStore();
  const stamped: ScheduleStoreState = { ...clean, updatedAt: now };
  lastHydratedSchedule = stamped;
  safeWriteScheduleLocalStorage(stamped);
  writeMirroredState(SCHEDULE_STORE_DISK_KEY, SCHEDULE_STORE_IDB_KEY, stamped, now);
  window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: stamped }));
  return stamped;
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
          const stamped: ScheduleStoreState = {
            ...clean,
            updatedAt: newer.updatedAt || Date.now(),
          };
          lastHydratedSchedule = stamped;
          safeWriteScheduleLocalStorage(stamped);
          window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: stamped }));
          return stamped;
        }
      }
      if (parsedLs && !lsIsDemo) {
        const stamped: ScheduleStoreState = {
          ...parsedLs,
          updatedAt: parsedLs.updatedAt || Date.now(),
        };
        lastHydratedSchedule = stamped;
        if (!candidate?.fromPrimary) {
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

if (typeof window !== 'undefined') {
  void hydrateScheduleStoreFromBackup();
  window.addEventListener('storage', e => {
    if (e.key && LEGACY_SCHEDULE_LS_KEYS.includes(e.key) && e.newValue) {
      try {
        const clean = sanitizeScheduleStore(JSON.parse(e.newValue));
        if (clean) {
          lastHydratedSchedule = clean;
          window.dispatchEvent(new CustomEvent(SCHEDULE_STORE_EVENT, { detail: clean }));
        }
      } catch {
        /* ignore */
      }
    }
  });
}
