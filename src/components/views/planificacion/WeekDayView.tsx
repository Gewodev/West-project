import { useMemo, useState, useCallback, type CSSProperties } from 'react';
import { format, isToday } from 'date-fns';
import { es } from 'date-fns/locale';
import TimeGrid, { type GridColumn, type GridItem, type GridSpan } from './TimeGrid';
import type { PlanEvent } from './EventModal';
import type { ScheduleClass } from './ScheduleBuilder';
import { fmtClock, type PlannedSession, type StudySession, type Task } from '../../../store/AppContext';
import { eventsOn, sessionsOn, type EventOccurrence, type EventPatch } from '../../../lib/plannerOccurrences';
import { endMinutes, toClock, toMinutes } from '../../../lib/timeGrid';

export interface SessionPatch { date: string; startTime: string; durationMinutes: number }

interface Props {
  days: Date[];
  events: PlanEvent[];
  sessions: PlannedSession[] | undefined;
  logs: StudySession[];
  classesByDay: ScheduleClass[][];
  tasksByDate: Map<string, Task[]>;
  tasks: Task[];
  courses: { id: string; name: string; color: string }[];
  timeFormat?: '24h' | '12h';
  onOpenEvent: (event: EventOccurrence) => void;
  onOpenSession: (session: PlannedSession, iso: string) => void;
  onOpenTask: (task: Task) => void;
  onOpenClass: (block: ScheduleClass, date: Date) => void;
  onOpenDay: (date: Date) => void;
  onCreate: (iso: string, startTime: string, endTime: string) => void;
  onMoveEvent: (event: EventOccurrence, patch: EventPatch) => void;
  onMoveSession: (session: PlannedSession, iso: string, patch: SessionPatch) => void;
}

type Target =
  | { type: 'event'; event: EventOccurrence }
  | { type: 'session'; session: PlannedSession; iso: string }
  | { type: 'task'; task: Task }
  | { type: 'class'; block: ScheduleClass; date: Date };

interface Chip { key: string; title: string; color: string; kind: 'event' | 'task' | 'session'; done?: boolean; open: () => void }

const HOUR_KEY = 'west_planner_hour';
const clockEnd = (minutes: number) => (minutes >= 1440 ? '23:59' : toClock(minutes));

export default function WeekDayView(props: Props) {
  const { days, events, sessions, logs, classesByDay, tasksByDate, tasks, courses, timeFormat } = props;
  const [hour, setHour] = useState(() => {
    const saved = Number(localStorage.getItem(HOUR_KEY));
    return saved >= 36 && saved <= 128 ? saved : 56;
  });
  const zoom = useCallback((direction: 1 | -1) => setHour(current => {
    const next = Math.max(36, Math.min(128, current + direction * 8));
    try { localStorage.setItem(HOUR_KEY, String(next)); } catch { /* keeps this visit only */ }
    return next;
  }), []);

  const model = useMemo(() => {
    const columns: GridColumn[] = [];
    const items: GridItem[] = [];
    const chips: Chip[][] = [];
    const targets = new Map<string, Target>();
    const todayIso = format(new Date(), 'yyyy-MM-dd');
    const courseColor = new Map(courses.map(course => [course.id, course.color]));

    days.forEach((date, column) => {
      const iso = format(date, 'yyyy-MM-dd');
      const age = (new Date(todayIso + 'T12:00:00').getTime() - new Date(iso + 'T12:00:00').getTime()) / 864e5;
      columns.push({
        key: iso, label: format(date, 'EEE', { locale: es }), detail: format(date, 'd'),
        title: format(date, "EEEE d 'de' MMMM", { locale: es }), today: isToday(date), past: age > 4,
      });
      const dayChips: Chip[] = [];
      const add = (item: GridItem, target?: Target) => { items.push(item); if (target) targets.set(item.id, target); };

      const dayEvents = eventsOn(events, iso);
      for (const event of dayEvents) {
        if (event.allDay) {
          dayChips.push({ key: `e:${event.id}:${event.occurrence}`, title: event.title, color: event.color, kind: 'event', open: () => props.onOpenEvent(event) });
          continue;
        }
        const start = toMinutes(event.startTime);
        add({
          id: `e:${event.id}:${event.occurrence}`, column, start, end: endMinutes(event.endTime, start), title: event.title,
          detail: tasks.find(task => task.id === event.taskId)?.title, color: event.color, kind: 'event', movable: true, resizable: true,
        }, { type: 'event', event });
      }

      const dayStart = new Date(iso + 'T00:00:00').getTime();
      const logged = new Set<string>();
      for (const log of logs) {
        const from = Date.parse(log.startedAt);
        if (!Number.isFinite(from)) continue;
        // A session that crosses midnight is split between both days.
        const start = Math.max(0, (from - dayStart) / 60000);
        const end = Math.min(1440, (from + log.duration * 1000 - dayStart) / 60000);
        if (end <= start) continue;
        if (log.plannedSessionId) logged.add(log.plannedSessionId);
        const linked = tasks.find(task => task.id === log.taskId);
        const color = linked?.courseColor || courseColor.get(log.courseId || '') || 'var(--ink-3)';
        const name = linked?.title || log.title || courses.find(c => c.id === log.courseId)?.name || (log.type === 'pomodoro' ? 'Pomodoro' : 'Estudio');
        add({ id: `l:${log.id}:${iso}`, column, start, end, title: `${name} · ${Math.round(log.duration / 60)} min`, color, kind: 'log' });
      }

      for (const session of sessionsOn(sessions || [], iso)) {
        const color = courseColor.get(session.courseId) || 'var(--accent)';
        const done = session.completed || logged.has(session.id);
        const title = session.title || 'Sesión de estudio';
        const id = `s:${session.id}:${iso}`;
        if (!session.startTime) {
          dayChips.push({ key: id, title, color, kind: 'session', done, open: () => props.onOpenSession(session, iso) });
          continue;
        }
        const start = toMinutes(session.startTime);
        add({
          id, column, start, end: Math.min(1440, start + (session.durationMinutes || 30)), title,
          detail: courses.find(c => c.id === session.courseId)?.name, color, kind: 'session', done, movable: true, resizable: true,
        }, { type: 'session', session, iso });
      }

      const linkedTasks = new Set(dayEvents.map(event => event.taskId).filter(Boolean));
      for (const task of tasksByDate.get(iso) || []) {
        if (linkedTasks.has(task.id)) continue;
        const color = task.courseColor || 'var(--ink-3)';
        const done = task.status === 'completado';
        const time = task.dueDate?.includes('T') ? task.dueDate.slice(11, 16) : '';
        if (!time) {
          dayChips.push({ key: `t:${task.id}`, title: task.title, color, kind: 'task', done, open: () => props.onOpenTask(task) });
          continue;
        }
        const start = toMinutes(time);
        add({ id: `t:${task.id}`, column, start, end: Math.min(1440, start + 30), title: task.title, detail: 'Entrega', color, kind: 'task', done }, { type: 'task', task });
      }

      for (const block of classesByDay[(date.getDay() + 6) % 7] || []) {
        const start = toMinutes(block.startTime);
        add({
          id: `c:${block.id}:${iso}`, column, start, end: endMinutes(block.endTime, start), title: block.title,
          detail: [block.room, block.teacher].filter(Boolean).join(' · ') || undefined, color: block.color, kind: 'class',
        }, { type: 'class', block, date });
      }
      chips.push(dayChips);
    });
    return { columns, items, chips, targets };
    // The open callbacks only read the clicked element, so they do not rebuild the grid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, events, sessions, logs, classesByDay, tasksByDate, tasks, courses]);

  const open = (id: string) => {
    const target = model.targets.get(id);
    if (!target) return;
    if (target.type === 'event') props.onOpenEvent(target.event);
    else if (target.type === 'session') props.onOpenSession(target.session, target.iso);
    else if (target.type === 'task') props.onOpenTask(target.task);
    else props.onOpenClass(target.block, target.date);
  };
  const change = (id: string, span: GridSpan) => {
    const target = model.targets.get(id);
    const date = model.columns[span.column]?.key;
    if (!target || !date) return;
    if (target.type === 'event') props.onMoveEvent(target.event, { date, startTime: toClock(span.start), endTime: clockEnd(span.end) });
    else if (target.type === 'session') props.onMoveSession(target.session, target.iso, { date, startTime: toClock(span.start), durationMinutes: span.end - span.start });
  };

  const now = new Date();
  return (
    <TimeGrid
      label={days.length === 1 ? 'Agenda del día' : 'Agenda de la semana'}
      columns={model.columns}
      items={model.items}
      hourHeight={hour}
      showNow
      centerAt={days.some(day => isToday(day)) ? now.getHours() * 60 + now.getMinutes() : 9 * 60}
      centerKey={`${days.length}:${model.columns[0]?.key}`}
      formatTime={minutes => fmtClock(toClock(minutes === 1440 ? 0 : minutes), timeFormat)}
      onZoom={zoom}
      onOpen={open}
      onChange={change}
      onCreate={span => {
        const date = model.columns[span.column]?.key;
        if (date) props.onCreate(date, toClock(span.start), clockEnd(span.end));
      }}
      onHead={column => props.onOpenDay(days[column])}
      allDay={column => {
        const list = model.chips[column] || [];
        return <>
          {list.slice(0, 3).map(chip => (
            <button key={chip.key} type="button" className="wp-chip unstyled-btn" data-kind={chip.kind} data-done={chip.done || undefined}
              style={{ '--tone': chip.color } as CSSProperties} title={chip.title} onClick={chip.open}>
              <span>{chip.title}</span>
            </button>
          ))}
          {list.length > 3 && <button type="button" className="wp-more unstyled-btn" onClick={() => props.onOpenDay(days[column])}>+{list.length - 3} más</button>}
        </>;
      }}
    />
  );
}
