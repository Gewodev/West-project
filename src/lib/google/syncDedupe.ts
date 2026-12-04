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
};

function scoreEvent<T extends EventLike>(ev: T): number {
  let score = 0;
  if (!String(ev.id || '').startsWith('gcal_')) score += 4;
  if (ev.color && ev.color !== 'var(--accent)') score += 3;
  if (ev.courseId || ev.taskId) score += 3;
  if (Array.isArray(ev.attachments) && ev.attachments.length > 0) score += 2;
  if (ev.description && ev.description.trim()) score += 1;
  return score;
}

function mergeEventPair<T extends EventLike>(a: T, b: T): T {
  const winner = scoreEvent(b) > scoreEvent(a) ? b : a;
  const loser = winner === a ? b : a;
  const googleEventId = winner.googleEventId || loser.googleEventId;
  const description = winner.description?.trim() ? winner.description : loser.description;
  const courseId = winner.courseId || loser.courseId;
  const taskId = winner.taskId || loser.taskId;
  const attachments =
    Array.isArray(winner.attachments) && winner.attachments.length > 0
      ? winner.attachments
      : loser.attachments;
  return {
    ...winner,
    ...(googleEventId ? { googleEventId } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(courseId ? { courseId } : {}),
    ...(taskId ? { taskId } : {}),
    ...(attachments ? { attachments } : {}),
  };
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

  // Pass 2: collapse entries sharing the same (normalized title, date, time/allDay)
  // whenever at least one of the entries came from Google sync or uses default import styling.
  const isSyncCandidate = (ev: T) =>
    String(ev.id || '').startsWith('gcal_') ||
    !!ev.googleEventId ||
    !ev.color ||
    ev.color === 'var(--accent)';

  const pass2: T[] = [];
  const byFp = new Map<string, number>();

  for (const ev of pass1) {
    const fp = eventFingerprint(ev);
    const existingIdx = byFp.get(fp);
    if (existingIdx === undefined) {
      byFp.set(fp, pass2.length);
      pass2.push(ev);
      continue;
    }
    const existing = pass2[existingIdx];
    if (isSyncCandidate(existing) || isSyncCandidate(ev)) {
      pass2[existingIdx] = mergeEventPair(existing, ev);
    } else {
      pass2.push(ev);
    }
  }

  return { events: pass2, removed: Math.max(0, events.length - pass2.length) };
}

type TaskLike = {
  id: string;
  title: string;
  dueDate?: string;
  notes?: string;
  course?: string;
  googleTaskId?: string;
  subtasks?: unknown[];
  files?: unknown[];
  studyTime?: number;
};

function scoreTask<T extends TaskLike>(t: T): number {
  let score = 0;
  if (t.course && t.course !== 'Sin curso') score += 3;
  if (Array.isArray(t.subtasks) && t.subtasks.length > 0) score += 2;
  if (Array.isArray(t.files) && t.files.length > 0) score += 2;
  if (t.notes && t.notes.trim()) score += 1;
  if ((t.studyTime || 0) > 0) score += 2;
  if (t.googleTaskId) score += 1;
  return score;
}

function mergeTaskPair<T extends TaskLike>(a: T, b: T): T {
  const winner = scoreTask(b) > scoreTask(a) ? b : a;
  const loser = winner === a ? b : a;
  const googleTaskId = winner.googleTaskId || loser.googleTaskId;
  const notes = winner.notes?.trim() ? winner.notes : loser.notes;
  const course = winner.course || loser.course;
  const dueDate = winner.dueDate || loser.dueDate;
  return {
    ...winner,
    ...(googleTaskId ? { googleTaskId } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(course !== undefined ? { course } : {}),
    ...(dueDate ? { dueDate } : {}),
  };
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

  // Pass 2: collapse entries sharing the same (normalized title, dueDate)
  // whenever at least one of them is synced with Google Tasks.
  const pass2: T[] = [];
  const byFp = new Map<string, number>();

  for (const t of pass1) {
    const fp = taskFingerprint(t);
    const existingIdx = byFp.get(fp);
    if (existingIdx === undefined) {
      byFp.set(fp, pass2.length);
      pass2.push(t);
      continue;
    }
    const existing = pass2[existingIdx];
    if (existing.googleTaskId || t.googleTaskId) {
      pass2[existingIdx] = mergeTaskPair(existing, t);
    } else {
      pass2.push(t);
    }
  }

  return { tasks: pass2, removed: Math.max(0, tasks.length - pass2.length) };
}
