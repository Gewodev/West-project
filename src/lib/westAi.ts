import { invoke, isTauri } from '@tauri-apps/api/core';
import type {
  AppContextType,
  Course,
  Habit,
  NoteFolder,
  ScheduleEvent,
  SubjectMaterial,
  SubjectTopic,
  Task,
} from '../store/AppContext';
import {
  DEFAULT_TEMPORALITIES,
  loadScheduleStore,
  normalizeScheduleCourseName,
  saveScheduleStore,
  SCHEDULE_BLOCK_COLORS,
} from './scheduleProfiles';
import type { ToolDeckMode } from '../components/views/cursos/ToolDecks';
import { millilitersToGlasses } from './habitMetrics';

export interface AiScheduleBlockRaw {
  title: string;
  day: number;
  startTime: string;
  endTime: string;
  room?: string;
  teacher?: string;
  courseName?: string;
  color?: string;
}

export interface AiScheduleDetectedCourse {
  name: string;
  code?: string;
  teacher?: string;
  color?: string;
}

export interface AiScheduleImageResult {
  name?: string;
  detectedCourses?: AiScheduleDetectedCourse[];
  blocks: AiScheduleBlockRaw[];
}

export type VoiceAppAction =
  | {
      type: 'create_task';
      title: string;
      description?: string;
      dueDate?: string;
      priority?: 'low' | 'medium' | 'high';
      courseId?: string;
      courseName?: string;
    }
  | {
      type: 'update_task';
      taskId: string;
      title?: string;
      description?: string;
      dueDate?: string;
      priority?: 'low' | 'medium' | 'high';
      completed?: boolean;
    }
  | {
      type: 'create_note';
      title: string;
      content: string;
      courseName?: string;
      folderId?: string;
      folderName?: string;
      tags?: string[];
    }
  | {
      type: 'create_course_note';
      courseId?: string;
      courseName: string;
      title: string;
      content: string;
    }
  | {
      type: 'create_event';
      title: string;
      date: string;
      startTime?: string;
      endTime?: string;
      description?: string;
      courseId?: string;
      courseName?: string;
      eventType?: 'event' | 'exam' | 'deadline' | 'study';
    }
  | {
      type: 'create_folder';
      name: string;
      color?: string;
    }
  | {
      type: 'add_schedule_block';
      title: string;
      day: number; // 0=Lunes..6=Domingo
      startTime: string;
      endTime: string;
      room?: string;
      courseName?: string;
      color?: string;
    }
  | {
      type: 'start_study_session';
      title: string;
      durationMinutes: number;
      mode: 'pomodoro' | 'chrono';
      courseName?: string;
      autoStart?: boolean;
    }
  | {
      type: 'create_course';
      name: string;
      color?: string;
    }
  | {
      type: 'create_study_tool';
      courseId?: string;
      courseName: string;
      topicTitle: string;
      toolMode: ToolDeckMode;
      title: string;
      items: Record<string, unknown>[];
    }
  | {
      type: 'log_habit';
      habitName: string;
      done?: boolean;
      amount?: number;
      metricKind?: 'water' | 'exercise' | 'binary';
    };

export interface VoiceActionPlan {
  transcript?: string;
  summary: string;
  actions: VoiceAppAction[];
}

const ALLOWED_TYPES = new Set<VoiceAppAction['type']>([
  'create_task',
  'update_task',
  'create_note',
  'create_course_note',
  'create_event',
  'create_folder',
  'add_schedule_block',
  'start_study_session',
  'create_course',
  'create_study_tool',
  'log_habit',
]);

const VALID_TOOL_MODES = new Set<ToolDeckMode>([
  'flashcardsDeck',
  'quizDeck',
  'matchDeck',
  'clozeDeck',
  'feynmanDeck',
  'vfDeck',
  'seqDeck',
  'catDeck',
]);

const TOOL_MODE_COLORS: Record<ToolDeckMode, string> = {
  flashcardsDeck: '#8B5CF6',
  quizDeck: '#F59E0B',
  matchDeck: '#10B981',
  clozeDeck: '#3B82F6',
  feynmanDeck: '#EC4899',
  vfDeck: '#06B6D4',
  seqDeck: '#F97316',
  catDeck: '#A855F7',
};

const API_KEY_OVERRIDE_STORAGE = 'west_gemini_key_override_v1';

export function getStoredAiKeyOverride(): string | undefined {
  try {
    const val = localStorage.getItem(API_KEY_OVERRIDE_STORAGE)?.trim();
    return val || undefined;
  } catch {
    return undefined;
  }
}

export function setStoredAiKeyOverride(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) localStorage.setItem(API_KEY_OVERRIDE_STORAGE, trimmed);
    else localStorage.removeItem(API_KEY_OVERRIDE_STORAGE);
  } catch {
    /* ignore */
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function plainToRichHtml(text: string): string {
  const clean = String(text || '').trim();
  if (!clean) return '<p></p>';
  const paragraphs = clean
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean);
  return paragraphs
    .map(block => {
      const lines = block.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const isBulletList = lines.length > 1 && lines.every(l => /^[-•*]\s+/.test(l));
      if (isBulletList) {
        return `<ul>${lines.map(l => `<li>${escapeHtml(l.replace(/^[-•*]\s+/, ''))}</li>`).join('')}</ul>`;
      }
      return `<p>${lines.map(escapeHtml).join('<br/>')}</p>`;
    })
    .join('');
}

function normalizeMatch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function matchCourse(
  courses: Course[],
  courseId?: string,
  courseName?: string
): Course | undefined {
  if (courseId) {
    const byId = courses.find(c => c.id === courseId);
    if (byId) return byId;
  }
  if (!courseName) return undefined;
  const target = normalizeScheduleCourseName(courseName);
  if (!target || target === 'general') return undefined;
  return (
    courses.find(c => normalizeScheduleCourseName(c.name) === target) ||
    courses.find(c => {
      const cNorm = normalizeScheduleCourseName(c.name);
      return cNorm.length >= 4 && target.length >= 4 && (cNorm.includes(target) || target.includes(cNorm));
    })
  );
}

function matchFolder(
  folders: NoteFolder[],
  folderId?: string,
  folderName?: string
): NoteFolder | undefined {
  if (folderId) {
    const byId = folders.find(f => f.id === folderId);
    if (byId) return byId;
  }
  if (!folderName) return undefined;
  const target = normalizeMatch(folderName);
  if (!target) return undefined;
  return (
    folders.find(f => normalizeMatch(f.name) === target) ||
    folders.find(f => normalizeMatch(f.name).includes(target) || target.includes(normalizeMatch(f.name)))
  );
}

function normalizeHHMM(raw: unknown, fallback = '09:00'): string {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return fallback;
  const h = Math.max(0, Math.min(23, Number(m[1]) || 0));
  const min = Math.max(0, Math.min(59, Number(m[2]) || 0));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function todayIsoWithWeekday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const weekday = now.toLocaleDateString('es-ES', { weekday: 'long' });
  return `${y}-${m}-${d} (${weekday})`;
}

function todayYmd(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function buildCompactContext(state: {
  courses: Course[];
  noteFolders: NoteFolder[];
  tasks: Task[];
  events: ScheduleEvent[];
  habits?: Habit[];
}) {
  const sched = loadScheduleStore();
  const activeProfile = sched.profiles.find(p => p.id === sched.activeProfileId) || sched.profiles[0];
  return {
    courses: state.courses.slice(0, 30).map(c => ({ id: c.id, name: c.name })),
    folders: state.noteFolders.slice(0, 30).map(f => ({ id: f.id, name: f.name, courseId: f.courseId })),
    activeTasks: state.tasks
      .filter(t => t.status !== 'completado')
      .slice(0, 22)
      .map(t => ({ id: t.id, title: t.title, course: t.course, dueDate: t.dueDate, priority: t.priority })),
    upcomingEvents: state.events
      .slice(-12)
      .map(e => ({ id: e.id, title: e.title, date: e.date, startTime: e.startTime, course: e.course })),
    habits: (state.habits || [])
      .filter(h => !h.isArchived)
      .slice(0, 15)
      .map(h => ({ id: h.id, name: h.name, metricKind: h.metricKind || 'binary', dailyGoal: h.dailyGoal })),
    scheduleBlocks: (activeProfile?.blocks || []).slice(0, 18).map(b => ({
      title: b.title,
      day: b.day,
      startTime: b.startTime,
      endTime: b.endTime,
    })),
  };
}

function buildDeckPayload(toolMode: ToolDeckMode, rawItems: Record<string, unknown>[]): { key: string; entries: Record<string, unknown>[] } {
  const cleanText = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const cleanStrings = (v: unknown) =>
    Array.isArray(v) ? v.map(x => cleanText(x)).filter(Boolean) : [];

  if (toolMode === 'flashcardsDeck') {
    const entries = rawItems
      .map(it => ({ q: cleanText(it.q || it.question || it.front), a: cleanText(it.a || it.answer || it.back) }))
      .filter(it => it.q && it.a);
    return { key: 'cards', entries };
  }
  if (toolMode === 'quizDeck') {
    const entries = rawItems
      .map(it => {
        const q = cleanText(it.q || it.question);
        const options = cleanStrings(it.options).slice(0, 4);
        const correct = Math.max(0, Math.min(Math.max(0, options.length - 1), Number(it.correct) || 0));
        return { q, options, correct };
      })
      .filter(it => it.q && it.options.length >= 2);
    return { key: 'questions', entries };
  }
  if (toolMode === 'matchDeck') {
    const entries = rawItems
      .map(it => ({ a: cleanText(it.a || it.term || it.left), b: cleanText(it.b || it.definition || it.right) }))
      .filter(it => it.a && it.b);
    return { key: 'pairs', entries };
  }
  if (toolMode === 'clozeDeck') {
    const entries = rawItems
      .map(it => {
        const text = cleanText(it.text || it.sentence);
        const bracketed = [...text.matchAll(/\[([^\]]+)\]/g)].map(m => m[1].trim()).filter(Boolean);
        const answers = bracketed.length > 0 ? bracketed : cleanStrings(it.answers);
        return { text, answers };
      })
      .filter(it => it.text && it.answers.length > 0);
    return { key: 'items', entries };
  }
  if (toolMode === 'feynmanDeck') {
    const entries = rawItems
      .map(it => ({
        concept: cleanText(it.concept || it.title),
        source: cleanText(it.source || it.explanation),
        points: cleanStrings(it.points),
      }))
      .filter(it => it.concept && it.points.length > 0);
    return { key: 'concepts', entries };
  }
  if (toolMode === 'vfDeck') {
    const entries = rawItems
      .map(it => ({ text: cleanText(it.text || it.statement), answer: Boolean(it.answer) }))
      .filter(it => it.text);
    return { key: 'items', entries };
  }
  if (toolMode === 'seqDeck') {
    const entries = rawItems
      .map(it => ({ name: cleanText(it.name || it.title), steps: cleanStrings(it.steps) }))
      .filter(it => it.steps.length >= 2);
    return { key: 'seqs', entries };
  }
  // catDeck
  const entries = rawItems
    .map(it => ({ item: cleanText(it.item || it.name), cat: cleanText(it.cat || it.category) }))
    .filter(it => it.item && it.cat);
  return { key: 'items', entries };
}

function sanitizeClientPlan(raw: unknown): VoiceActionPlan {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const transcript =
    typeof obj.transcript === 'string' && obj.transcript.trim()
      ? obj.transcript.trim()
      : undefined;
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : 'Acciones listas para confirmar en West.';
  const rawActions = Array.isArray(obj.actions) ? obj.actions : [];
  const actions: VoiceAppAction[] = [];

  for (const item of rawActions) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const kind = String(rec.type || '').trim() as VoiceAppAction['type'];
    if (!ALLOWED_TYPES.has(kind)) continue;

    if (kind === 'create_task' && typeof rec.title === 'string' && rec.title.trim()) {
      actions.push({
        type: 'create_task',
        title: rec.title.trim(),
        description: typeof rec.description === 'string' ? rec.description.trim() : undefined,
        dueDate: typeof rec.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.dueDate) ? rec.dueDate.slice(0, 10) : undefined,
        priority: rec.priority === 'high' || rec.priority === 'low' || rec.priority === 'medium' ? rec.priority : 'medium',
        courseId: typeof rec.courseId === 'string' ? rec.courseId : undefined,
        courseName: typeof rec.courseName === 'string' ? rec.courseName.trim() : undefined,
      });
    } else if (kind === 'update_task' && typeof rec.taskId === 'string' && rec.taskId.trim()) {
      actions.push({
        type: 'update_task',
        taskId: rec.taskId.trim(),
        title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : undefined,
        description: typeof rec.description === 'string' ? rec.description.trim() : undefined,
        dueDate: typeof rec.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.dueDate) ? rec.dueDate.slice(0, 10) : undefined,
        priority: rec.priority === 'high' || rec.priority === 'low' || rec.priority === 'medium' ? rec.priority : undefined,
        completed: typeof rec.completed === 'boolean' ? rec.completed : undefined,
      });
    } else if (kind === 'create_note' && typeof rec.title === 'string' && rec.title.trim()) {
      actions.push({
        type: 'create_note',
        title: rec.title.trim(),
        content: typeof rec.content === 'string' ? rec.content.trim() : '',
        courseName: typeof rec.courseName === 'string' ? rec.courseName.trim() : undefined,
        folderId: typeof rec.folderId === 'string' ? rec.folderId : undefined,
        folderName: typeof rec.folderName === 'string' ? rec.folderName.trim() : undefined,
        tags: Array.isArray(rec.tags) ? rec.tags.map(String).filter(Boolean).slice(0, 6) : undefined,
      });
    } else if (kind === 'create_course_note' && typeof rec.title === 'string' && rec.title.trim()) {
      actions.push({
        type: 'create_course_note',
        courseId: typeof rec.courseId === 'string' ? rec.courseId : undefined,
        courseName: typeof rec.courseName === 'string' && rec.courseName.trim() ? rec.courseName.trim() : 'General',
        title: rec.title.trim(),
        content: typeof rec.content === 'string' ? rec.content.trim() : '',
      });
    } else if (kind === 'create_event' && typeof rec.title === 'string' && rec.title.trim()) {
      const dateStr = typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.date) ? rec.date : '';
      const date = new Date(`${dateStr}T00:00:00Z`);
      if (!dateStr || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateStr) continue;
      actions.push({
        type: 'create_event',
        title: rec.title.trim(),
        date: dateStr,
        startTime: typeof rec.startTime === 'string' && /^\d{1,2}:\d{2}/.test(rec.startTime) ? normalizeHHMM(rec.startTime) : undefined,
        endTime: typeof rec.endTime === 'string' && /^\d{1,2}:\d{2}/.test(rec.endTime) ? normalizeHHMM(rec.endTime) : undefined,
        description: typeof rec.description === 'string' ? rec.description.trim() : undefined,
        courseId: typeof rec.courseId === 'string' ? rec.courseId : undefined,
        courseName: typeof rec.courseName === 'string' ? rec.courseName.trim() : undefined,
        eventType:
          rec.eventType === 'exam' || rec.eventType === 'deadline' || rec.eventType === 'study'
            ? rec.eventType
            : 'event',
      });
    } else if (kind === 'create_folder' && typeof rec.name === 'string' && rec.name.trim()) {
      actions.push({
        type: 'create_folder',
        name: rec.name.trim(),
        color: typeof rec.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(rec.color) ? rec.color : '#5468d4',
      });
    } else if (kind === 'add_schedule_block' && typeof rec.title === 'string' && rec.title.trim()) {
      const dayNum = Math.max(0, Math.min(6, Math.round(Number(rec.day) || 0)));
      const startTime = normalizeHHMM(rec.startTime, '08:00');
      let endTime = normalizeHHMM(rec.endTime, '09:30');
      if (endTime <= startTime) {
        const [h, m] = startTime.split(':').map(Number);
        endTime = `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      }
      actions.push({
        type: 'add_schedule_block',
        title: rec.title.trim(),
        day: dayNum,
        startTime,
        endTime,
        room: typeof rec.room === 'string' && rec.room.trim() ? rec.room.trim() : undefined,
        courseName: typeof rec.courseName === 'string' && rec.courseName.trim() ? rec.courseName.trim() : undefined,
        color: typeof rec.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(rec.color) ? rec.color : SCHEDULE_BLOCK_COLORS[dayNum % SCHEDULE_BLOCK_COLORS.length],
      });
    } else if (kind === 'start_study_session') {
      const dur = Math.max(1, Math.min(180, Math.round(Number(rec.durationMinutes) || 25)));
      const mode = rec.mode === 'chrono' ? 'chrono' : 'pomodoro';
      actions.push({
        type: 'start_study_session',
        title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : mode === 'chrono' ? 'Sesión con cronómetro' : `Pomodoro de ${dur} min`,
        durationMinutes: dur,
        mode,
        courseName: typeof rec.courseName === 'string' && rec.courseName.trim() ? rec.courseName.trim() : undefined,
        autoStart: rec.autoStart !== false,
      });
    } else if (kind === 'create_course' && typeof rec.name === 'string' && rec.name.trim()) {
      actions.push({
        type: 'create_course',
        name: rec.name.trim(),
        color: typeof rec.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(rec.color) ? rec.color : '#5468d4',
      });
    } else if (kind === 'create_study_tool') {
      const toolMode = VALID_TOOL_MODES.has(rec.toolMode as ToolDeckMode)
        ? (rec.toolMode as ToolDeckMode)
        : 'flashcardsDeck';
      const rawItems = Array.isArray(rec.items) ? rec.items.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object')) : [];
      const built = buildDeckPayload(toolMode, rawItems);
      if (built.entries.length > 0) {
        actions.push({
          type: 'create_study_tool',
          courseId: typeof rec.courseId === 'string' ? rec.courseId : undefined,
          courseName: typeof rec.courseName === 'string' && rec.courseName.trim() ? rec.courseName.trim() : 'General',
          topicTitle: typeof rec.topicTitle === 'string' && rec.topicTitle.trim() ? rec.topicTitle.trim() : 'Repaso rápido',
          toolMode,
          title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : 'Mazo de estudio',
          items: built.entries,
        });
      }
    } else if (kind === 'log_habit' && typeof rec.habitName === 'string' && rec.habitName.trim()) {
      actions.push({
        type: 'log_habit',
        habitName: rec.habitName.trim(),
        done: typeof rec.done === 'boolean' ? rec.done : true,
        amount: typeof rec.amount === 'number' && Number.isFinite(rec.amount) && rec.amount > 0 ? Math.round(rec.amount) : undefined,
        metricKind: rec.metricKind === 'water' || rec.metricKind === 'exercise' ? rec.metricKind : 'binary',
      });
    }
  }

  return { transcript, summary, actions };
}

export async function parseScheduleImageWithAi(
  imageDataUrl: string,
  existingCourses: Course[] = []
): Promise<AiScheduleImageResult> {
  if (!isTauri()) {
    throw new Error('La extracción automática de horario desde imagen requiere West de escritorio.');
  }
  const mimeMatch = imageDataUrl.match(/^data:([^;]+);base64,/i);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';
  const raw = await invoke<AiScheduleImageResult>('west_ai_parse_schedule_image', {
    imageBase64: imageDataUrl,
    imagePath: null,
    mimeType,
    existingCourses: existingCourses.map(c => c.name).slice(0, 40),
    apiKeyOverride: getStoredAiKeyOverride() ?? null,
  });
  if (!raw || !Array.isArray(raw.blocks) || raw.blocks.length === 0) {
    throw new Error('No se encontraron bloques de clases en la imagen.');
  }
  return raw;
}

export async function parseScheduleImagePathWithAi(
  imagePath: string,
  existingCourses: Course[] = []
): Promise<AiScheduleImageResult> {
  if (!isTauri()) {
    throw new Error('La extracción automática de horario desde imagen requiere West de escritorio.');
  }
  const raw = await invoke<AiScheduleImageResult>('west_ai_parse_schedule_image', {
    imageBase64: null,
    imagePath,
    mimeType: null,
    existingCourses: existingCourses.map(c => c.name).slice(0, 40),
    apiKeyOverride: getStoredAiKeyOverride() ?? null,
  });
  if (!raw || !Array.isArray(raw.blocks) || raw.blocks.length === 0) {
    throw new Error('No se encontraron bloques de clases en la imagen.');
  }
  return raw;
}

export async function transcribeVoiceAudioWithAi(audioDataUrl: string): Promise<string> {
  if (!isTauri()) {
    throw new Error('La transcripción directa por IA requiere West de escritorio.');
  }
  const mimeMatch = audioDataUrl.match(/^data:([^;]+);base64,/i);
  const mimeType = mimeMatch?.[1] || 'audio/webm';
  const raw = await invoke<{ transcript?: string }>('west_ai_transcribe_voice', {
    audioBase64: audioDataUrl,
    mimeType,
    apiKeyOverride: getStoredAiKeyOverride() ?? null,
  });
  return String(raw?.transcript || '').trim();
}

export async function planVoiceActionsWithAi(
  transcript: string,
  state: {
    courses: Course[];
    noteFolders: NoteFolder[];
    tasks: Task[];
    events: ScheduleEvent[];
    habits?: Habit[];
  },
  mode: 'audio_analysis' | 'quick_order'
): Promise<VoiceActionPlan> {
  if (!isTauri()) {
    throw new Error('El procesamiento de acciones desde audio requiere West de escritorio.');
  }
  const raw = await invoke<unknown>('west_ai_plan_voice_actions', {
    transcript: transcript.trim(),
    contextJson: JSON.stringify(buildCompactContext(state)),
    todayIso: todayIsoWithWeekday(),
    mode,
    apiKeyOverride: getStoredAiKeyOverride() ?? null,
  });
  return sanitizeClientPlan(raw);
}

export async function planVoiceAudioWithAi(
  audioDataUrl: string,
  state: {
    courses: Course[];
    noteFolders: NoteFolder[];
    tasks: Task[];
    events: ScheduleEvent[];
    habits?: Habit[];
  },
  mode: 'audio_analysis' | 'quick_order'
): Promise<VoiceActionPlan> {
  if (!isTauri()) {
    throw new Error('El análisis directo de voz requiere West de escritorio.');
  }
  const mimeMatch = audioDataUrl.match(/^data:([^;]+);base64,/i);
  const mimeType = mimeMatch?.[1] || 'audio/webm';
  const raw = await invoke<unknown>('west_ai_plan_voice_audio', {
    audioBase64: audioDataUrl,
    mimeType,
    contextJson: JSON.stringify(buildCompactContext(state)),
    todayIso: todayIsoWithWeekday(),
    mode,
    apiKeyOverride: getStoredAiKeyOverride() ?? null,
  });
  return sanitizeClientPlan(raw);
}

export type VoiceActionExecutionContext = Pick<
  AppContextType,
  | 'courses'
  | 'noteFolders'
  | 'tasks'
  | 'habits'
  | 'addTask'
  | 'updateTask'
  | 'addNote'
  | 'addNoteFolder'
  | 'addEvent'
  | 'addCourse'
  | 'updateCourse'
  | 'addHabit'
  | 'recordHabitMetric'
  | 'updateHabit'
  | 'updateSettings'
  | 'setSessionType'
  | 'setSessionTime'
  | 'setIsTimerActive'
  | 'setNavigateTo'
>;

export function executeVoiceActions(
  actions: VoiceAppAction[],
  ctx: VoiceActionExecutionContext
): { applied: number; details: string[]; navigateTo?: string } {
  let applied = 0;
  const details: string[] = [];
  let navigateTo: string | undefined;

  // Local working clone of courses so newly created courses in the same batch can receive notes/tools/blocks immediately
  const workingCourses: Course[] = [...ctx.courses];
  const createdScheduleBlocks: Array<Extract<VoiceAppAction, { type: 'add_schedule_block' }>> = [];

  // Order: courses → folders → everything else
  const ordered = [
    ...actions.filter(a => a.type === 'create_course'),
    ...actions.filter(a => a.type === 'create_folder'),
    ...actions.filter(a => a.type !== 'create_course' && a.type !== 'create_folder'),
  ];

  for (const action of ordered) {
    if (action.type === 'create_course') {
      const existing = matchCourse(workingCourses, undefined, action.name);
      if (!existing) {
        const newId = ctx.addCourse({
          name: action.name,
          color: action.color || '#5468d4',
          progress: 0,
          totalTasks: 0,
          completedTasks: 0,
          hoursStudied: 0,
          studyTopics: [],
        });
        workingCourses.push({
          id: newId,
          name: action.name,
          color: action.color || '#5468d4',
          sortOrder: workingCourses.length,
          progress: 0,
          totalTasks: 0,
          completedTasks: 0,
          hoursStudied: 0,
          studyTopics: [],
        });
        applied++;
        details.push(`Curso «${action.name}»`);
      }
      continue;
    }

    if (action.type === 'create_folder') {
      const exists = ctx.noteFolders.some(f => normalizeMatch(f.name) === normalizeMatch(action.name));
      if (!exists) {
        ctx.addNoteFolder({
          name: action.name,
          color: action.color || '#5468d4',
          isManual: true,
        });
        applied++;
        details.push(`Carpeta «${action.name}»`);
      }
      continue;
    }

    if (action.type === 'create_task') {
      const course = matchCourse(workingCourses, action.courseId, action.courseName);
      const priority = action.priority || 'medium';
      ctx.addTask({
        title: action.title,
        course: course?.name || action.courseName || 'General',
        courseColor: course?.color || '#5468d4',
        priority,
        urgent: priority === 'high',
        important: priority === 'high' || priority === 'medium',
        dueDate: action.dueDate,
        notes: action.description ? plainToRichHtml(action.description) : '',
        apuntes: action.description || '',
      });
      applied++;
      details.push(`Tarea «${action.title}»`);
      continue;
    }

    if (action.type === 'update_task') {
      const existing = ctx.tasks.find(t => t.id === action.taskId);
      if (!existing) continue;
      const updates: Partial<Task> = {};
      if (action.title) updates.title = action.title;
      if (action.description) {
        updates.apuntes = existing.apuntes
          ? `${existing.apuntes}\n\n${action.description}`
          : action.description;
      }
      if (action.dueDate) updates.dueDate = action.dueDate;
      if (action.priority) updates.priority = action.priority;
      if (typeof action.completed === 'boolean') {
        updates.status = action.completed ? 'completado' : 'progreso';
        if (action.completed) updates.completedAt = new Date().toISOString();
      }
      ctx.updateTask(existing.id, updates);
      applied++;
      details.push(`Actualizada «${updates.title || existing.title}»`);
      continue;
    }

    if (action.type === 'create_note') {
      const course = matchCourse(workingCourses, undefined, action.courseName);
      const folder = matchFolder(ctx.noteFolders, action.folderId, action.folderName);
      ctx.addNote({
        title: action.title,
        content: plainToRichHtml(action.content || action.title),
        course: course?.name || action.courseName || 'General',
        courseColor: course?.color || folder?.color || '#5468d4',
        folderId: folder?.id,
        isPinned: false,
        tags: action.tags && action.tags.length > 0 ? action.tags : ['orden-rapida'],
      });
      applied++;
      details.push(`Nota «${action.title}»`);
      continue;
    }

    if (action.type === 'create_course_note') {
      const course = matchCourse(workingCourses, action.courseId, action.courseName);
      const courseFolder = course
        ? ctx.noteFolders.find(f => f.courseId === course.id || normalizeMatch(f.name) === normalizeMatch(course.name))
        : undefined;
      ctx.addNote({
        title: action.title,
        content: plainToRichHtml(action.content || action.title),
        course: course?.name || action.courseName || 'General',
        courseColor: course?.color || '#5468d4',
        folderId: courseFolder?.id,
        isPinned: false,
        isCoursePrivate: Boolean(course),
        tags: ['apunte', 'orden-rapida'],
      });
      applied++;
      details.push(`Apunte en ${course?.name || action.courseName} «${action.title}»`);
      continue;
    }

    if (action.type === 'create_event') {
      const course = matchCourse(workingCourses, action.courseId, action.courseName);
      const startTime = action.startTime || '09:00';
      let endTime = action.endTime;
      if (!endTime) {
        const [h, m] = startTime.split(':').map(Number);
        const endH = Math.min(23, (Number.isFinite(h) ? h : 9) + 1);
        endTime = `${String(endH).padStart(2, '0')}:${String(Number.isFinite(m) ? m : 0).padStart(2, '0')}`;
      }
      ctx.addEvent({
        title: action.title,
        description: action.description || '',
        date: action.date,
        startTime,
        endTime,
        allDay: !action.startTime,
        course: course?.name || action.courseName,
        color:
          course?.color ||
          (action.eventType === 'exam'
            ? '#ef4444'
            : action.eventType === 'deadline'
              ? '#f59e0b'
              : '#5468d4'),
        tags: action.eventType ? [action.eventType, 'orden-rapida'] : ['orden-rapida'],
        files: [],
        recurring: 'none',
      });
      applied++;
      details.push(`Evento «${action.title}» (${action.date})`);
      continue;
    }

    if (action.type === 'add_schedule_block') {
      createdScheduleBlocks.push(action);
      continue;
    }

    if (action.type === 'create_study_tool') {
      let targetCourse: Course | undefined = matchCourse(workingCourses, action.courseId, action.courseName);
      if (!targetCourse) {
        const createdId = ctx.addCourse({
          name: action.courseName || 'General',
          color: TOOL_MODE_COLORS[action.toolMode] || '#5468d4',
          progress: 0,
          totalTasks: 0,
          completedTasks: 0,
          hoursStudied: 0,
          studyTopics: [],
        });
        const createdCourse: Course = {
          id: createdId,
          name: action.courseName || 'General',
          color: TOOL_MODE_COLORS[action.toolMode] || '#5468d4',
          sortOrder: workingCourses.length,
          progress: 0,
          totalTasks: 0,
          completedTasks: 0,
          hoursStudied: 0,
          studyTopics: [],
        };
        workingCourses.push(createdCourse);
        targetCourse = createdCourse;
      }
      const courseObj: Course = targetCourse;

      const built = buildDeckPayload(action.toolMode, action.items);
      if (built.entries.length === 0) continue;

      const mat: SubjectMaterial = {
        id: `tool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'concept',
        createdAt: Date.now(),
        columnIndex: 0,
        name: action.title,
        title: action.title,
        toolMode: action.toolMode,
        color: TOOL_MODE_COLORS[action.toolMode] || courseObj.color,
        content: JSON.stringify({ [built.key]: built.entries }),
      };

      const topics = Array.isArray(courseObj.studyTopics) ? [...courseObj.studyTopics] : [];
      const topicMatchIdx = topics.findIndex(t => normalizeMatch(t.title) === normalizeMatch(action.topicTitle));
      if (topicMatchIdx >= 0) {
        const existingTopic = topics[topicMatchIdx];
        topics[topicMatchIdx] = {
          ...existingTopic,
          materials: [...(existingTopic.materials || []), mat],
        };
      } else {
        const newTopic: SubjectTopic = {
          id: `topic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          title: action.topicTitle,
          status: 'studying',
          createdAt: Date.now(),
          reviewLevel: 1,
          nextReview: Date.now() + 86400_000,
          materials: [mat],
        };
        topics.push(newTopic);
      }
      courseObj.studyTopics = topics;
      ctx.updateCourse(courseObj.id, { studyTopics: topics });
      applied++;
      details.push(`Herramienta «${action.title}» en ${courseObj.name}`);
      continue;
    }

    if (action.type === 'log_habit') {
      const today = todayYmd();
      const targetName = normalizeMatch(action.habitName);
      const requestedMetric = action.metricKind === 'water' || action.metricKind === 'exercise'
        ? action.metricKind
        : undefined;
      const found = ctx.habits.find(h => {
        if (h.isArchived) return false;
        if (requestedMetric) return h.metricKind === requestedMetric;
        const hn = normalizeMatch(h.name);
        return hn === targetName || hn.includes(targetName) || targetName.includes(hn);
      });
      const metric = requestedMetric || found?.metricKind;
      if (metric) {
        if (action.done === false) continue;
        const amount = metric === 'water'
          ? (action.amount ? millilitersToGlasses(action.amount) : 1)
          : (action.amount || 5);
        if (!amount) continue;
        ctx.recordHabitMetric(metric, today, amount, found?.id, action.habitName);
        applied++;
        details.push(`Hábito «${found?.name || action.habitName}» registrado hoy`);
        continue;
      }
      if (found) {
        const prevDays = Array.isArray(found.completedOn) ? found.completedOn : [];
        const nextDays = action.done === false ? prevDays.filter(day => day !== today) : [...new Set([...prevDays, today])];
        ctx.updateHabit(found.id, { completedOn: nextDays });
        applied++;
        details.push(
          action.amount
            ? `Hábito «${found.name}» (+${action.amount})`
            : `Hábito «${found.name}» registrado hoy`
        );
      } else {
        ctx.addHabit(action.habitName);
        applied++;
        details.push(`Hábito «${action.habitName}» creado`);
      }
      continue;
    }

    if (action.type === 'start_study_session') {
      ctx.setSessionType(action.mode);
      if (action.mode === 'pomodoro') {
        ctx.updateSettings({ pomodoroTime: action.durationMinutes * 60, pomodoroEndAt: undefined });
      }
      ctx.setSessionTime(0);
      if (action.autoStart !== false) {
        ctx.setIsTimerActive(true);
      }
      navigateTo = 'estudio';
      applied++;
      details.push(
        action.mode === 'chrono'
          ? `Cronómetro iniciado (${action.title})`
          : `Pomodoro ${action.durationMinutes} min iniciado`
      );
      continue;
    }
  }

  // Persist schedule blocks cleanly in one atomic store write
  if (createdScheduleBlocks.length > 0) {
    const store = loadScheduleStore();
    const activeId = store.profiles.some(p => p.id === store.activeProfileId)
      ? store.activeProfileId
      : store.profiles[0]?.id;
    const nextProfiles = store.profiles.map(p => {
      if (p.id !== activeId) return p;
      const added = createdScheduleBlocks.map((b, i) => {
        const matchedCourse = matchCourse(workingCourses, undefined, b.courseName);
        return {
          id: `blk-${Date.now().toString(36)}-${i}`,
          title: b.title,
          day: b.day,
          startTime: b.startTime,
          endTime: b.endTime,
          room: b.room || '',
          color: matchedCourse?.color || b.color || SCHEDULE_BLOCK_COLORS[b.day % SCHEDULE_BLOCK_COLORS.length],
          courseId: matchedCourse?.id,
        };
      });
      return {
        ...p,
        temporalities: p.temporalities || { ...DEFAULT_TEMPORALITIES },
        blocks: [...p.blocks, ...added],
      };
    });
    saveScheduleStore({ ...store, profiles: nextProfiles });
    applied += createdScheduleBlocks.length;
    details.push(
      createdScheduleBlocks.length === 1
        ? `Bloque horario «${createdScheduleBlocks[0].title}»`
        : `${createdScheduleBlocks.length} bloques en Horario`
    );
  }

  if (navigateTo) {
    ctx.setNavigateTo(navigateTo as any);
  }

  return { applied, details, navigateTo };
}
