/**
 * Lleva el resultado de una sincronización al estado ACTUAL, no al que había
 * al empezar: la red tarda y mientras tanto la persona sigue trabajando.
 * Lo que editó o borró en ese rato se respeta y viaja en la siguiente pasada.
 */
import type { PlanEvent } from '../../components/views/planificacion/EventModal';
import type { Task } from '../../store/AppContext';
import type { CalendarSyncResult } from './calendar';
import type { TasksSyncResult } from './tasks';
import { dedupeAppTasks, dedupePlannerEvents, taskFingerprint } from './syncDedupe';

const newId = () => crypto.randomUUID();

const sameEvent = (a: PlanEvent, b: PlanEvent) =>
  a.title === b.title && (a.description || '') === (b.description || '') && a.date === b.date &&
  (a.startTime || '') === (b.startTime || '') && (a.endTime || '') === (b.endTime || '') && !!a.allDay === !!b.allDay;

export function applyCalendarSync(current: PlanEvent[], sent: PlanEvent[], res: CalendarSyncResult): PlanEvent[] {
  const localId = (id: string) => (id.startsWith('plan:') ? id.slice(5) : id);
  const sentById = new Map(sent.map(ev => [ev.id, ev]));
  const mappings = new Map(res.newMappings.map(m => [localId(m.appEventId), m.googleEventId]));
  const updates = new Map(res.updates.map(u => [localId(u.id), u]));

  const next = dedupePlannerEvents(current).events.map(ev => {
    const googleEventId = mappings.get(ev.id) || updates.get(ev.id)?.googleEventId || ev.googleEventId;
    const before = sentById.get(ev.id);
    const changes = before && sameEvent(ev, before) ? updates.get(ev.id)?.changes : undefined;
    if (!changes && googleEventId === ev.googleEventId) return ev;
    return {
      ...ev,
      ...(changes ? {
        title: changes.title, description: changes.description, date: changes.date,
        startTime: changes.startTime, endTime: changes.endTime, allDay: changes.allDay,
      } : {}),
      googleEventId,
    };
  });

  const here = new Set(next.map(ev => ev.googleEventId).filter(Boolean));
  for (const ev of res.imported) {
    if (ev.googleEventId && here.has(ev.googleEventId)) continue;
    here.add(ev.googleEventId);
    next.push({
      id: ev.googleEventId ? `gcal_${ev.googleEventId}` : newId(),
      title: ev.title, date: ev.date, allDay: !!ev.allDay, startTime: ev.startTime, endTime: ev.endTime,
      color: ev.color, description: ev.description, googleEventId: ev.googleEventId, repeat: 'none', attachments: [],
    });
  }
  return dedupePlannerEvents(next).events;
}

const sameTask = (a: Task, b: Task) =>
  a.title === b.title && (a.notes || '') === (b.notes || '') && a.dueDate === b.dueDate && a.status === b.status;

export function applyTasksSync(current: Task[], sent: Task[], res: TasksSyncResult): Task[] {
  const now = new Date().toISOString();
  const sentById = new Map(sent.map(task => [task.id, task]));
  const mappings = new Map(res.newMappings.map(m => [m.appTaskId, m.googleTaskId]));
  const updates = new Map(res.updates.map(u => [u.id, u.changes]));

  const next = dedupeAppTasks(current).tasks.map(task => {
    const googleTaskId = mappings.get(task.id) || task.googleTaskId;
    const before = sentById.get(task.id);
    const changes = before && sameTask(task, before) ? updates.get(task.id) : undefined;
    if (!changes) return googleTaskId === task.googleTaskId ? task : { ...task, googleTaskId };
    // Google no distingue "en progreso": una tarea pendiente allí conserva su estado de aquí.
    const status: Task['status'] = changes.status === 'completed' ? 'completado' : task.status === 'completado' ? 'inicio' : task.status;
    return {
      ...task, googleTaskId, title: changes.title, notes: changes.notes, dueDate: changes.dueDate, status,
      ...(status === task.status ? {} : { completedAt: status === 'completado' ? now : undefined }),
    };
  });

  const here = new Set(next.map(task => task.googleTaskId).filter(Boolean));
  const names = new Set(next.map(task => taskFingerprint(task)));
  for (const task of res.imported) {
    if (here.has(task.googleTaskId) || names.has(taskFingerprint(task))) continue;
    here.add(task.googleTaskId);
    names.add(taskFingerprint(task));
    const done = task.status === 'completed';
    next.push({
      id: newId(), title: task.title, course: '', courseColor: '', priority: 'medium', urgent: false, important: false,
      dueDate: task.dueDate, notes: task.notes || '', apuntes: '', files: [], subtasks: [], studyTime: 0, createdAt: now,
      status: done ? 'completado' : 'inicio', ...(done ? { completedAt: now } : {}), googleTaskId: task.googleTaskId,
    });
  }
  return dedupeAppTasks(next).tasks;
}
