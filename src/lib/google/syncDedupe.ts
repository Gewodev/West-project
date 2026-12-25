/**
 * Helpers deterministas de deduplicación y huella para Calendar, Tasks y Classroom.
 * Evitan duplicados entre la nube y el almacén local y limpian clones previos
 * conservando siempre el registro original más rico (color, anexos, vínculos).
 */

export function normalizeSyncText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function eventFingerprint(ev: {
  title: string;
  date: string;
  startTime?: string;
  allDay?: boolean;
}): string {
  const title = normalizeSyncText(ev.title);
  const date = String(ev.date || '').slice(0, 10);
  const slot = ev.allDay ? 'allday' : String(ev.startTime || '09:00').slice(0, 5);
  return `${title}|${date}|${slot}`;
}

export function taskFingerprint(task: { title: string; dueDate?: string }): string {
  const title = normalizeSyncText(task.title);
  const due = task.dueDate ? String(task.dueDate).slice(0, 10) : '';
  return `${title}|${due}`;
}

type EventLike = {
  id: string;
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  color?: string;
  description?: string;
  googleEventId?: string;
  attachments?: unknown[];
  courseId?: string;
  taskId?: string;
  repeat?: string;
  exceptions?: unknown[];
  occurrenceOverrides?: object;
};

const known = (value: unknown) => Array.isArray(value) && value.length > 0;
const sameText = (a?: string, b?: string) => !a?.trim() || !b?.trim() || a.trim() === b.trim();

/** Une dos listas sin repetir: lo que tenía cualquiera de las copias se conserva. */
function union(a: unknown[] | undefined, b: unknown[] | undefined, identity: (item: any) => unknown): unknown[] | undefined {
  if (!known(a)) return b ?? a;
  if (!known(b)) return a;
  const seen = new Set(a!.map(identity));
  return [...a!, ...b!.filter(item => !seen.has(identity(item)))];
}

/** Cada subtarea de una copia empareja con una sola de la otra, así las que se llaman igual a propósito se conservan. */
function mergeSubtasks(a: unknown[] | undefined, b: unknown[] | undefined): unknown[] | undefined {
  if (!known(a)) return b ?? a;
  if (!known(b)) return a;
  const title = (item: any) => normalizeSyncText(item?.title ?? item?.id);
  const free = a!.map(title);
  return [...a!, ...b!.filter(item => {
    const index = free.indexOf(title(item));
    if (index < 0) return true;
    free.splice(index, 1);
    return false;
  })];
}

/** Une dos textos: si dicen cosas distintas se guardan los dos. */
function bothTexts(a?: string, b?: string): string | undefined {
  if (!b?.trim()) return a ?? b;
  if (!a?.trim()) return b;
  return a.includes(b.trim()) ? a : b.includes(a.trim()) ? b : `${a}\n\n${b}`;
}

function hasOwnEventData(ev: EventLike): boolean {
  return known(ev.attachments) || !!ev.courseId || !!ev.taskId || (!!ev.repeat && ev.repeat !== 'none') ||
    known(ev.exceptions) || Object.keys(ev.occurrenceOverrides || {}).length > 0;
}

function scoreEvent<T extends EventLike>(ev: T): number {
  let score = hasOwnEventData(ev) ? 10 : 0;
  if (!String(ev.id || '').startsWith('gcal_')) score += 4;
  if (ev.color && ev.color !== 'var(--accent)') score += 3;
  if (ev.description && ev.description.trim()) score += 1;
  return score;
}

function mergeEventPair<T extends EventLike>(a: T, b: T): T {
  const winner = scoreEvent(b) > scoreEvent(a) ? b : a;
  const loser = winner === a ? b : a;
  const googleEventId = winner.googleEventId || loser.googleEventId;
  const description = bothTexts(winner.description, loser.description);
  const courseId = winner.courseId || loser.courseId;
  const taskId = winner.taskId || loser.taskId;
  const attachments = union(winner.attachments, loser.attachments, item => item?.url ?? item?.id ?? JSON.stringify(item));
  return {
    ...winner,
    ...(googleEventId ? { googleEventId } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(courseId ? { courseId } : {}),
    ...(taskId ? { taskId } : {}),
    ...(attachments ? { attachments } : {}),
  };
}

/** Un clon es una copia importada de Google sin nada propio. Dos eventos de la persona no lo son. */
function isEventClone(a: EventLike, b: EventLike): boolean {
  const imported = (ev: EventLike) => String(ev.id || '').startsWith('gcal_') && !hasOwnEventData(ev);
  return (imported(a) || imported(b)) && sameText(a.description, b.description);
}

export function dedupePlannerEvents<T extends EventLike>(
  events: T[],
): { events: T[]; removed: number } {
  const byGoogleId = new Map<string, T>();
  const pass1: T[] = [];

  // Pass 1: collapse entries sharing the exact same googleEventId.
  for (const ev of events) {
    const gid = ev.googleEventId?.trim();
    if (!gid) {
      pass1.push(ev);
      continue;
    }
    const existing = byGoogleId.get(gid);
    if (!existing) {
      byGoogleId.set(gid, ev);
      pass1.push(ev);
    } else {
      const merged = mergeEventPair(existing, ev);
      byGoogleId.set(gid, merged);
      const idx = pass1.indexOf(existing);
      if (idx >= 0) pass1[idx] = merged;
    }
  }

  // Pass 2: collapse clones that Google sync imported for an event already here.
  // Two events the person created stay apart even if title, date and time match.
  const pass2: T[] = [];
  const byFp = new Map<string, number[]>();

  for (const ev of pass1) {
    const fp = eventFingerprint(ev);
    const bucket = byFp.get(fp) || [];
    const twin = bucket.find(index => isEventClone(pass2[index], ev));
    if (twin === undefined) {
      byFp.set(fp, [...bucket, pass2.length]);
      pass2.push(ev);
    } else {
      pass2[twin] = mergeEventPair(pass2[twin], ev);
    }
  }

  return { events: pass2, removed: Math.max(0, events.length - pass2.length) };
}

type TaskLike = {
  id: string;
  title: string;
  dueDate?: string;
  notes?: string;
  apuntes?: string;
  course?: string;
  status?: string;
  sourceNoteId?: string;
  googleTaskId?: string;
  subtasks?: unknown[];
  files?: unknown[];
  studyTime?: number;
  completedAt?: string;
};

function hasOwnTaskData(t: TaskLike): boolean {
  return (!!t.course && t.course !== 'Sin curso') || known(t.subtasks) || known(t.files) ||
    !!t.apuntes?.trim() || (t.studyTime || 0) > 0 || !!t.sourceNoteId;
}

function scoreTask<T extends TaskLike>(t: T): number {
  let score = hasOwnTaskData(t) ? 10 : 0;
  if (t.notes && t.notes.trim()) score += 2;
  if (t.googleTaskId) score += 1;
  return score;
}

function mergeTaskPair<T extends TaskLike>(a: T, b: T): T {
  const winner = scoreTask(b) > scoreTask(a) ? b : a;
  const loser = winner === a ? b : a;
  const googleTaskId = winner.googleTaskId || loser.googleTaskId;
  const notes = bothTexts(winner.notes, loser.notes);
  const apuntes = bothTexts(winner.apuntes, loser.apuntes);
  const course = winner.course || loser.course;
  const dueDate = winner.dueDate || loser.dueDate;
  const subtasks = mergeSubtasks(winner.subtasks, loser.subtasks);
  const files = union(winner.files, loser.files, item => item?.path ?? item?.url ?? item?.id ?? JSON.stringify(item));
  // Si una de las copias ya estaba hecha, la tarea está hecha.
  const done = winner.status !== 'completado' && loser.status === 'completado';
  return {
    ...winner,
    ...(done ? { status: loser.status, completedAt: loser.completedAt } : {}),
    ...(googleTaskId ? { googleTaskId } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(apuntes !== undefined ? { apuntes } : {}),
    ...(course !== undefined ? { course } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(subtasks ? { subtasks } : {}),
    ...(files ? { files } : {}),
    ...(winner.studyTime || loser.studyTime ? { studyTime: Math.max(winner.studyTime || 0, loser.studyTime || 0) } : {}),
  };
}

/** Un clon es una copia de Google sin nada propio y en el mismo estado que la otra. */
function isTaskClone(a: TaskLike, b: TaskLike): boolean {
  const imported = (t: TaskLike) => !!t.googleTaskId && !hasOwnTaskData(t);
  return (imported(a) || imported(b)) && sameText(a.notes, b.notes) &&
    (a.status === 'completado') === (b.status === 'completado');
}

export function dedupeAppTasks<T extends TaskLike>(
  tasks: T[],
): { tasks: T[]; removed: number } {
  const byGoogleId = new Map<string, number>();
  const pass1: T[] = [];

  // Pass 1: collapse entries sharing the exact same googleTaskId.
  for (const t of tasks) {
    const gid = t.googleTaskId?.trim();
    if (!gid) {
      pass1.push(t);
      continue;
    }
    const existingIdx = byGoogleId.get(gid);
    if (existingIdx === undefined) {
      byGoogleId.set(gid, pass1.length);
      pass1.push(t);
    } else {
      pass1[existingIdx] = mergeTaskPair(pass1[existingIdx], t);
    }
  }

  // Pass 2: collapse clones left by Google sync. "Leer" for History and "Leer" for
  // Biology are two tasks: whatever the person added to each one keeps them apart.
  const pass2: T[] = [];
  const byFp = new Map<string, number[]>();

  for (const t of pass1) {
    const fp = taskFingerprint(t);
    const bucket = byFp.get(fp) || [];
    const twin = bucket.find(index => isTaskClone(pass2[index], t));
    if (twin === undefined) {
      byFp.set(fp, [...bucket, pass2.length]);
      pass2.push(t);
    } else {
      pass2[twin] = mergeTaskPair(pass2[twin], t);
    }
  }

  return { tasks: pass2, removed: Math.max(0, tasks.length - pass2.length) };
}
