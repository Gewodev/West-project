import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseISO } from 'date-fns';
import { loadPlanner, peekPlanner, PLANNER_CHANGED } from '../../../lib/plannerStore';
import { FEATURED_CHANGED, hydrateFeatured, readFeatured } from '../../../lib/featuredEvent';
import { nextOccurrence, type OccurrenceEvent } from '../../../lib/eventOccurrence';
import {
  SCHEDULE_STORE_EVENT,
  hydrateScheduleStoreFromBackup,
  loadScheduleStore,
  type ScheduleProfile,
  type ScheduleStoreState,
} from '../../../lib/scheduleProfiles';
import { useAppSlice, type Course, type PlannedSession } from '../../../store/AppContext';
import { useNow, useToday } from './clock';
import { parseMinutes } from './format';

export interface AgendaEvent extends OccurrenceEvent {
  title: string;
  color: string;
  endTime?: string;
  _session?: boolean;
  durationMinutes?: number;
}
export interface AgendaSlot {
  id: string;
  title: string;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  color: string;
  sub?: string;
  courseId?: string;
  /** Picture the person set for the block in the schedule editor. */
  coverImage?: string;
  kind: 'class' | 'event' | 'session';
}
export interface Agenda {
  /** Every planner event and open study session, without expanding repeats. */
  events: AgendaEvent[];
  /** Occurrences of today, by start time. */
  today: AgendaEvent[];
  /** Next occurrences from now on, by date. Leaves the pinned event out. */
  upcoming: AgendaEvent[];
  /** Event the person pinned for the countdown. */
  featured: AgendaEvent | null;
  schedule: ScheduleStoreState;
  profile: ScheduleProfile | undefined;
  /** Classes of the active schedule plus today's timed events. */
  slots: AgendaSlot[];
}

const AgendaContext = createContext<Agenda | null>(null);

function sessionEvent(session: PlannedSession, courses: Course[]): AgendaEvent[] {
  if (!session?.date || session.completed) return [];
  return [{
    id: session.id,
    title: session.title,
    date: session.date,
    startTime: session.startTime || undefined,
    allDay: false,
    color: courses.find(course => course.id === session.courseId)?.color || 'var(--accent)',
    repeat: session.repeat,
    repeatDays: session.repeatDays,
    repeatUntil: session.repeatUntil,
    exceptions: session.exceptions,
    _session: true,
    durationMinutes: session.durationMinutes,
  }];
}

const byStart = (a: AgendaEvent, b: AgendaEvent) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || '');

/** Loads the planner and the schedule once for the page. Widgets read it with `useAgenda`. */
export function AgendaProvider({ children }: { children: ReactNode }) {
  const { plannedSessions = [], courses = [] } = useAppSlice(['plannedSessions', 'courses']);
  const today = useToday();
  const [planner, setPlanner] = useState<AgendaEvent[]>(() => (peekPlanner()?.events ?? []) as unknown as AgendaEvent[]);
  const [featuredVersion, setFeaturedVersion] = useState(0);
  const [schedule, setSchedule] = useState<ScheduleStoreState>(loadScheduleStore);
  /** Bumped when an event of today starts, so it leaves "upcoming". */
  const [boundary, setBoundary] = useState(0);

  useEffect(() => {
    let alive = true;
    const refresh = () => void loadPlanner()
      .then(({ events }) => { if (alive) setPlanner(events as unknown as AgendaEvent[]); })
      .catch(() => { /* Keep what is on screen. */ });
    const onFeatured = () => setFeaturedVersion(version => version + 1);
    refresh();
    void hydrateFeatured().then(() => { if (alive) onFeatured(); });
    window.addEventListener(PLANNER_CHANGED, refresh);
    window.addEventListener(FEATURED_CHANGED, onFeatured);
    return () => {
      alive = false;
      window.removeEventListener(PLANNER_CHANGED, refresh);
      window.removeEventListener(FEATURED_CHANGED, onFeatured);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void hydrateScheduleStoreFromBackup().then(saved => {
      if (alive && Array.isArray(saved?.profiles)) setSchedule(saved);
    });
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<ScheduleStoreState>).detail;
      setSchedule(Array.isArray(detail?.profiles) ? detail : loadScheduleStore());
    };
    window.addEventListener(SCHEDULE_STORE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      alive = false;
      window.removeEventListener(SCHEDULE_STORE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const events = useMemo(
    () => [...planner, ...plannedSessions.flatMap(session => sessionEvent(session, courses))],
    [planner, plannedSessions, courses],
  );

  const occurrences = useMemo(() => {
    const now = new Date();
    const dayStart = parseISO(today);
    const selection = readFeatured();
    const source = (events.find(event => event.id === selection.id) || selection.event) as AgendaEvent | null;
    return {
      today: events.map(event => nextOccurrence(event, dayStart)).filter((event): event is AgendaEvent => event?.date === today).sort(byStart),
      upcoming: events.filter(event => event.id !== selection.id).map(event => nextOccurrence(event, now)).filter((event): event is AgendaEvent => Boolean(event)).sort(byStart),
      featured: selection.id && source ? nextOccurrence(source, now) || source : null,
    };
  }, [events, today, featuredVersion, boundary]);

  useEffect(() => {
    const next = Math.min(...[...occurrences.upcoming, occurrences.featured]
      .filter(event => event?.date === today && event.startTime && !event.allDay)
      .map(event => new Date(`${event!.date}T${event!.startTime}`).getTime() - Date.now())
      .filter(delay => delay >= 0));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setBoundary(value => value + 1), next + 100);
    return () => clearTimeout(timer);
  }, [occurrences, today]);

  const value = useMemo<Agenda>(() => {
    const profile = schedule.profiles.find(item => item.id === schedule.activeProfileId) || schedule.profiles[0];
    const weekday = (parseISO(today).getDay() + 6) % 7;
    const classes = (profile?.blocks || []).flatMap((block): AgendaSlot[] => {
      const startMin = parseMinutes(block.startTime), endMin = parseMinutes(block.endTime);
      if (block.day !== weekday || startMin < 0 || endMin <= startMin) return [];
      const course = courses.find(item => item.id === block.courseId);
      return [{
        id: block.id, title: block.title, start: block.startTime, end: block.endTime, startMin, endMin,
        color: course?.color || block.color || 'var(--accent)', sub: block.room || course?.name, courseId: course?.id,
        coverImage: block.coverImage, kind: 'class',
      }];
    });
    const timed = occurrences.today.flatMap((event): AgendaSlot[] => {
      const startMin = parseMinutes(event.startTime);
      if (event.allDay || startMin < 0) return [];
      const planned = parseMinutes(event.endTime);
      const endMin = planned > startMin ? planned : startMin + (event.durationMinutes || 60);
      const end = `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
      return [{
        id: `pl-${event.id}`, title: event.title, start: event.startTime!, end, startMin, endMin,
        color: event.color || 'var(--accent)', sub: event._session ? 'Sesión de estudio' : 'Evento', kind: event._session ? 'session' : 'event',
      }];
    });
    return { events, ...occurrences, schedule, profile, slots: [...classes, ...timed].sort((a, b) => a.startMin - b.startMin) };
  }, [events, occurrences, schedule, courses, today]);

  return <AgendaContext.Provider value={value}>{children}</AgendaContext.Provider>;
}

export function useAgenda(): Agenda {
  const value = useContext(AgendaContext);
  if (!value) throw new Error('useAgenda needs AgendaProvider');
  return value;
}

/** Today's schedule against the clock. Renders once a minute. */
export function useDaySchedule() {
  const { slots, profile } = useAgenda();
  const now = useNow();
  const minute = now.getHours() * 60 + now.getMinutes();
  return {
    slots,
    profile,
    minute,
    current: slots.find(slot => minute >= slot.startMin && minute < slot.endMin),
    next: slots.find(slot => slot.startMin > minute),
  };
}
