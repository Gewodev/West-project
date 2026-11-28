import { invoke, isTauri } from '@tauri-apps/api/core';
import type { AppContextType, Course, NoteFolder, ScheduleEvent, Task } from '../store/AppContext';

export interface AiScheduleBlockRaw {
  title: string;
  day: number;
  startTime: string;
  endTime: string;
  room?: string;
  courseName?: string;
  color?: string;
}

export interface AiScheduleImageResult {
  name?: string;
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
]);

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
  const target = normalizeMatch(courseName);
  if (!target || target === 'general') return undefined;
  return (
    courses.find(c => normalizeMatch(c.name) === target) ||
    courses.find(c => normalizeMatch(c.name).includes(target) || target.includes(normalizeMatch(c.name)))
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

function todayIsoWithWeekday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const weekday = now.toLocaleDateString('es-ES', { weekday: 'long' });
  return `${y}-${m}-${d} (${weekday})`;
}

function buildCompactContext(state: {
  courses: Course[];
  noteFolders: NoteFolder[];
  tasks: Task[];
  events: ScheduleEvent[];
}) {
  return {
    courses: state.courses.slice(0, 30).map(c => ({ id: c.id, name: c.name })),
    folders: state.noteFolders.slice(0, 30).map(f => ({ id: f.id, name: f.name, courseId: f.courseId })),
    activeTasks: state.tasks
      .filter(t => t.status !== 'completado')
      .slice(0, 25)
      .map(t => ({ id: t.id, title: t.title, course: t.course, dueDate: t.dueDate, priority: t.priority })),
    upcomingEvents: state.events
      .slice(-15)
      .map(e => ({ id: e.id, title: e.title, date: e.date, startTime: e.startTime, course: e.course })),
  };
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
      : 'Acciones detectadas listas para revisar.';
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
      const dateStr = typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.date)
        ? rec.date.slice(0, 10)
        : new Date().toISOString().slice(0, 10);
      actions.push({
        type: 'create_event',
        title: rec.title.trim(),
        date: dateStr,
        startTime: typeof rec.startTime === 'string' && /^\d{1,2}:\d{2}/.test(rec.startTime) ? rec.startTime.slice(0, 5) : undefined,
        endTime: typeof rec.endTime === 'string' && /^\d{1,2}:\d{2}/.test(rec.endTime) ? rec.endTime.slice(0, 5) : undefined,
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

export async function planVoiceActionsWithAi(
  transcript: string,
  state: {
    courses: Course[];
    noteFolders: NoteFolder[];
    tasks: Task[];
    events: ScheduleEvent[];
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

export function executeVoiceActions(
  actions: VoiceAppAction[],
  ctx: Pick<
    AppContextType,
    'courses' | 'noteFolders' | 'tasks' | 'addTask' | 'updateTask' | 'addNote' | 'addNoteFolder' | 'addEvent'
  >
): { applied: number; details: string[] } {
  let applied = 0;
  const details: string[] = [];

  // Create folders first so notes in the same batch can reference them if needed
  const ordered = [
    ...actions.filter(a => a.type === 'create_folder'),
    ...actions.filter(a => a.type !== 'create_folder'),
  ];

  for (const action of ordered) {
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
      const course = matchCourse(ctx.courses, action.courseId, action.courseName);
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
      const course = matchCourse(ctx.courses, undefined, action.courseName);
      const folder = matchFolder(ctx.noteFolders, action.folderId, action.folderName);
      ctx.addNote({
        title: action.title,
        content: plainToRichHtml(action.content || action.title),
        course: course?.name || action.courseName || 'General',
        courseColor: course?.color || folder?.color || '#5468d4',
        folderId: folder?.id,
        isPinned: false,
        tags: action.tags && action.tags.length > 0 ? action.tags : ['grabadora'],
      });
      applied++;
      details.push(`Nota «${action.title}»`);
      continue;
    }

    if (action.type === 'create_course_note') {
      const course = matchCourse(ctx.courses, action.courseId, action.courseName);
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
        tags: ['apunte', 'grabadora'],
      });
      applied++;
      details.push(`Apunte en ${course?.name || action.courseName} «${action.title}»`);
      continue;
    }

    if (action.type === 'create_event') {
      const course = matchCourse(ctx.courses, action.courseId, action.courseName);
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
        tags: action.eventType ? [action.eventType, 'grabadora'] : ['grabadora'],
        files: [],
        recurring: 'none',
      });
      applied++;
      details.push(`Evento «${action.title}» (${action.date})`);
    }
  }

  return { applied, details };
}
