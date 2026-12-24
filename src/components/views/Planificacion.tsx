import StudySessionControls from '../ui/StudySessionControls';
import {useTaskPresentationSlice} from "../../store/AppContext";
import TimeControl from '../ui/TimeControl';
import DurationControl from '../ui/DurationControl';
import {clockMinutes,clockFromMinutes,sessionTimingError} from '../../lib/timeControl';
import PlanSelectDropdown from '../ui/PlanSelectDropdown';
import WestDatePicker from '../ui/WestDatePicker';
import WorkspaceHeader from '../ui/WorkspaceHeader';
/**
 * Planificacion.tsx — Enterprise Academic Planner (v2 Revamp)
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import toast from 'react-hot-toast';
import LiveClock from '../ui/LiveClock';
import { createPortal } from 'react-dom';
import {
  ChevronLeft, ChevronRight, ChevronUp, ChevronDown, FolderOpen, Plus, Minus, Calendar, CalendarDays, CalendarRange, CalendarClock, LayoutGrid, Clock, X, Trash2, Check, CheckSquare, CheckCircle2, Pencil, BookOpen
} from 'lucide-react';
import { useApp, fmtClock, fmtTimeRange, type PlannedSession } from '../../store/AppContext';
import {
  format, addMonths, subMonths, startOfMonth, endOfMonth,
  startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth,
  isSameDay, isToday, addDays, subDays, addWeeks, subWeeks,
  isBefore,
} from 'date-fns';
import { es } from 'date-fns/locale';
import NotificationBell from '../ui/NotificationBell';
import {
  DndContext, DragOverlay,
  useDraggable, useDroppable,
  PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core';

import EventModal, { PlanEvent } from './planificacion/EventModal';
import ScheduleBuilder, { ScheduleClass } from './planificacion/ScheduleBuilder';
import { SCHEDULE_EDITOR_EVENT } from '../../lib/scheduleShortcut';
import { getPlannerScheduleProfileIds } from '../../lib/scheduleProfiles';
import { useScheduleStore } from '../../hooks/useScheduleStore';
import HabitsView from './planificacion/HabitsView';
import LateralPanel, { SelectedItem } from './planificacion/LateralPanel';
import WeekDayView, { type SessionPatch } from './planificacion/WeekDayView';
import { eventsOn, isRecurring, moveSeries, overrideOccurrence, removeOccurrence, type EventOccurrence, type EventPatch } from '../../lib/plannerOccurrences';
import { fuzzyMatch } from '../../lib/fuzzy';
import { safeSet } from '../../lib/safeStorage';
import { loadPlanner as loadStore, peekPlanner as peekStore, PLANNER_CHANGED, savePlanner as saveStore } from '../../lib/plannerStore';
import { dedupePlannerEvents } from '../../lib/google/syncDedupe';
import {holdAmbientMotion} from '../../lib/ambientMotion';
import { clearFeaturedEvent } from '../../lib/featuredEvent';

const H_START = 0;
const H_END   = 23;
const H_PX    = 64; 
const DAY_LABELS = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
const REVIEW_LEVEL_COLORS = ['#EF4444', '#F97316', '#F59E0B', '#FBBF24', '#EAB308', '#A3E635', '#84CC16', '#4ADE80', '#22C55E', '#10B981'];


type PlanView = 'week' | 'day' | 'month' | 'year';
const VIEW_ICONS = {week:CalendarDays,day:CalendarClock,month:CalendarRange,year:LayoutGrid};
const VIEW_LABELS: Record<PlanView, string> = {
  week: 'Vista Semanal',
  day: 'Vista Diaria',
  month: 'Vista Mensual',
  year: 'Vista Anual',
};
const VIEW_LABELS_SHORT: Record<PlanView, string> = {
  week: 'Semana',
  day: 'Día',
  month: 'Mes',
  year: 'Año',
};

function timeToFrac(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h + m / 60;
}
function fracToTime(f: number): string {
  const h = Math.floor(f), m = Math.round((f - h) * 60);
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
}
function nowFrac() { const n = new Date(); return n.getHours() + n.getMinutes()/60 + n.getSeconds()/3600; }

function eventTop(ev: PlanEvent | ScheduleClass): number { return (timeToFrac(ev.startTime) - H_START) * H_PX; }
function eventHeight(ev: PlanEvent | ScheduleClass): number {
  const d = timeToFrac(ev.endTime) - timeToFrac(ev.startTime);
  return Math.max(d * H_PX, 24); // Remove -2 to make blocks flush and sharp
}

const HOURS = Array.from({ length: H_END - H_START + 1 }, (_, i) => H_START + i);

function getLayout(events: (PlanEvent | ScheduleClass)[], overlays: { id: string; start: number; end: number }[]) {
  const sorted = [...events.map(event => ({ id: event.id, start: timeToFrac(event.startTime), end: timeToFrac(event.endTime) })), ...overlays]
    .sort((a, b) => a.start - b.start);
  let groups: (typeof sorted)[] = [];
  let currentGroup: typeof sorted = [];
  let groupEnd = 0;
  
  for (const ev of sorted) {
    const s = ev.start;
    const e = ev.end;
    if (currentGroup.length === 0) {
      currentGroup.push(ev);
      groupEnd = e;
    } else if (s < groupEnd) {
      currentGroup.push(ev);
      groupEnd = Math.max(groupEnd, e);
    } else {
      groups.push(currentGroup);
      currentGroup = [ev];
      groupEnd = e;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);
  
  const layout = new Map<string, { left: number, width: number }>();
  for (const g of groups) {
    const cols: (typeof sorted)[] = [];
    for (const ev of g) {
      let placed = false;
      for (let i=0; i<cols.length; i++) {
        const last = cols[i][cols[i].length - 1];
        if (last.end <= ev.start) {
          cols[i].push(ev);
          placed = true;
          break;
        }
      }
      if (!placed) cols.push([ev]);
    }
    for (let i=0; i<cols.length; i++) {
      for (const ev of cols[i]) {
        layout.set(ev.id, { left: (i / cols.length) * 100, width: (1 / cols.length) * 100 });
      }
    }
  }
  return layout;
}

// Function to visually merge consecutive schedule classes of the same type
function getMergedClasses(classes: ScheduleClass[]) {
  const sorted = [...classes].sort((a, b) => timeToFrac(a.startTime) - timeToFrac(b.startTime));
  const merged: ScheduleClass[] = [];
  let current: ScheduleClass | null = null;

  for (const cls of sorted) {
    if (!current) {
      current = { ...cls };
    } else {
      // If consecutive, same day, same class title and type, merge them
      if (!current.source && !cls.source && current.dayOfWeek === cls.dayOfWeek && current.endTime === cls.startTime && current.title === cls.title && current.type === cls.type && current.courseId === cls.courseId) {
        current.endTime = cls.endTime;
      } else {
        merged.push(current);
        current = { ...cls };
      }
    }
  }
  if (current) merged.push(current);
  return merged;
}

export default function Planificacion() {
  const { tasks, courses, setNavigateTo, setFocusedTaskId, addNotification, settings, studySessions, plannedSessions, addPlannedSession, updatePlannedSession, deletePlannedSession, focusedEventId, setFocusedEventId,
    planEvents, setPlanEvents, planSyncTick, planSyncImports, syncPlanEventToGoogle, deletePlanEventFromGoogle,
    googleConnected, calendarSyncEnabled } = useTaskPresentationSlice(["tasks","courses","setNavigateTo","setFocusedTaskId","addNotification","settings","studySessions","plannedSessions","addPlannedSession","updatePlannedSession","deletePlannedSession","focusedEventId","setFocusedEventId","planEvents","setPlanEvents","planSyncTick","planSyncImports","syncPlanEventToGoogle","deletePlanEventFromGoogle","googleConnected","calendarSyncEnabled"]);

  const [planView, setPlanView] = useState<PlanView>(() => {
    try { return (localStorage.getItem('owa_planner_view') as PlanView) || 'week'; }
    catch { return 'week'; }
  });
  const [navDate, setNavDate]   = useState(new Date());

  const [events, setEvents]    = useState<PlanEvent[]>([]);
  const [classes, setClasses]  = useState<ScheduleClass[]>([]);
  const scheduleStore = useScheduleStore();

  const classesByDay = useMemo(() => {
    const courseColors = new Map(courses.map(course => [course.id, course.color]));
    const linkedProfiles = getPlannerScheduleProfileIds(scheduleStore);
    const recurring: ScheduleClass[] = scheduleStore.profiles.filter(profile => linkedProfiles.includes(profile.id))
      .flatMap(profile => profile.blocks.map(block => ({
        ...block,
        id: `schedule:${profile.id}:${block.id}`,
        source: { profileId: profile.id, blockId: block.id },
        dayOfWeek: block.day,
        color: courseColors.get(block.courseId || '') || block.color,
      })));
    const combined = [...classes.map(block => ({ ...block, color: courseColors.get(block.courseId || '') || block.color })), ...recurring];
    return Array.from({ length: 7 }, (_, day) => getMergedClasses(combined.filter(block => block.dayOfWeek === day)));
  }, [classes, courses, scheduleStore]);

  const [showEventModal, setShowEventModal]   = useState(false);
  const [modalDefaults, setModalDefaults]     = useState<Partial<PlanEvent>>({});
  const [editingEvent, setEditingEvent]       = useState<PlanEvent | null>(null);
  const [occurrenceDate, setOccurrenceDate]   = useState<string | null>(null);
  
  const [selectedItem, setSelectedItem] = useState<SelectedItem | null>(null);

  // Plan session modal (study blocks)
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planEditId, setPlanEditId] = useState<string | null>(null);
  const [planDate, setPlanDate] = useState('');
  const [planStartTime, setPlanStartTime] = useState('09:00');
  const [planTitle, setPlanTitle] = useState('');
  const [planCourseId, setPlanCourseId] = useState('');
  const [planGroupId, setPlanGroupId] = useState('');
  const [planTopicId, setPlanTopicId] = useState('');
  const [planType, setPlanType] = useState('estudio');
  const [planDuration, setPlanDuration] = useState(30);
  const [planIntensity, setPlanIntensity] = useState(5);
  const [planRepeat, setPlanRepeat] = useState<'none' | 'daily' | 'weekly' | 'custom_days'>('none');
  const [planRepeatDays, setPlanRepeatDays] = useState<number[]>([]);
  const [planRepeatUntil, setPlanRepeatUntil] = useState('');
  const [planOccurrenceDate, setPlanOccurrenceDate] = useState<string | null>(null);
  const [planScope, setPlanScope] = useState<'all' | 'one'>('all');
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(false);
  useEffect(()=>{if(selectedItem||showEventModal||showPlanModal)return holdAmbientMotion();},[!!selectedItem,showEventModal,showPlanModal]);
  useEffect(()=>{if(!showPlanModal)return;const dismiss=(event:KeyboardEvent)=>{if(event.key==='Escape')setShowPlanModal(false);};document.addEventListener('keydown',dismiss);return()=>document.removeEventListener('keydown',dismiss);},[showPlanModal]);

  const allCourseGroups = useMemo(() => (courses || []).flatMap(c => (c.groups || []).map(g => ({ ...g, courseId: c.id }))), [courses]);
  const allCourseTopics = useMemo(() => (courses || []).flatMap(c => (c.studyTopics || []).map(t => ({ ...t, courseId: c.id }))), [courses]);

  const openNewPlanSession = (date?: string) => {
    setPlanEditId(null);
    const fallbackDate = (() => {
      if (date) return date;
      // Sin fecha explícita: HOY si cae dentro de la semana visible (semana/día);
      // si el usuario navegó a otra semana, el día visible actual. Así la sesión
      // nueva SIEMPRE cae en una fecha que la vista actual muestra.
      if (planView === 'week' || planView === 'day') {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const ws = startOfWeek(navDate, { weekStartsOn: 1 });
        const we = addDays(ws, 6);
        if (todayStr >= format(ws, 'yyyy-MM-dd') && todayStr <= format(we, 'yyyy-MM-dd')) return todayStr;
        return format(navDate, 'yyyy-MM-dd');
      }
      return format(new Date(), 'yyyy-MM-dd');
    })();
    setPlanDate(fallbackDate);
    setPlanStartTime('09:00');
    setPlanTitle('');
    setPlanCourseId('');
    setPlanGroupId('');
    setPlanTopicId('');
    setPlanType('estudio');
    setPlanDuration(30);
    setPlanIntensity(5);
    setPlanRepeat('none');
    setPlanRepeatDays([]);
    setPlanRepeatUntil('');
    setPlanOccurrenceDate(null);
    setPlanScope('all');
    setConfirmDeleteSession(false);
    setShowPlanModal(true);
  };

  const openEditPlanSession = (ps: { id: string; date: string; startTime?: string; title: string; courseId: string; type: string; durationMinutes: number; intensity?: number; repeat?: 'none' | 'daily' | 'weekly' | 'custom_days'; repeatDays?: number[]; repeatUntil?: string; groupId?: string; topicId?: string }) => {
    setPlanEditId(ps.id);
    setPlanDate(ps.date);
    setPlanStartTime(ps.startTime || '09:00');
    setPlanTitle(ps.title || '');
    setPlanCourseId(ps.courseId || '');
    setPlanGroupId(ps.groupId || '');
    setPlanTopicId(ps.topicId || '');
    setPlanType(ps.type || 'estudio');
    setPlanDuration(ps.durationMinutes || 30);
    setPlanIntensity(ps.intensity || 5);
    setPlanRepeat(ps.repeat || 'none');
    setPlanRepeatDays(Array.isArray(ps.repeatDays) ? ps.repeatDays : []);
    setPlanRepeatUntil(ps.repeatUntil || '');
    setPlanScope('all');
    setConfirmDeleteSession(false);
    setShowPlanModal(true);
  };

  const [activeDragPlanId, setActiveDragPlanId] = useState<string | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<{ dayIdx: number; hour: number } | null>(null);

  const planSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 200, tolerance: 6 } })
  );

  const [showScheduleBuilder, setShowScheduleBuilder] = useState(() => {
    try { return localStorage.getItem('owa_show_schedule') === 'true'; } catch { return false; }
  });
  const [showHabits, setShowHabits] = useState(() => {
    try { return localStorage.getItem('owa_show_habits') === 'true' && localStorage.getItem('owa_show_schedule') !== 'true'; } catch { return false; }
  });

  try { useEffect(() => { localStorage.setItem('owa_planner_view', planView); }, [planView]); } catch { /* cuota */ }
  useEffect(() => { localStorage.setItem('owa_show_schedule', String(showScheduleBuilder)); }, [showScheduleBuilder]);
  useEffect(() => {
    const open = () => { setShowScheduleBuilder(true); setShowHabits(false); };
    window.addEventListener(SCHEDULE_EDITOR_EVENT, open);
    return () => window.removeEventListener(SCHEDULE_EDITOR_EVENT, open);
  }, []);
  useEffect(()=>{const open=()=>{try{sessionStorage.removeItem('apheka_create_event');}catch{}setModalDefaults({date:format(new Date(),'yyyy-MM-dd')});setEditingEvent(null);setOccurrenceDate(null);setShowEventModal(true);};if(sessionStorage.getItem('apheka_create_event')==='1')open();window.addEventListener('apheka:create-event',open);return()=>window.removeEventListener('apheka:create-event',open);},[]);
  useEffect(() => { localStorage.setItem('owa_show_habits', String(showHabits)); }, [showHabits]);

  // Compuerta anti-borrado: bloquea todo guardado hasta que la primera carga
  // termina. Sin esto, el estado inicial vacío podía pisar el almacén real
  // cuando IndexedDB tardaba más que el retardo de guardado (400 ms).
  useEffect(()=>{const open=()=>{if(sessionStorage.getItem('apheka_open_habits')){sessionStorage.removeItem('apheka_open_habits');setShowHabits(true);setShowScheduleBuilder(false);}};open();window.addEventListener('apheka:open-habits',open);return()=>window.removeEventListener('apheka:open-habits',open);},[]);
  const loadedRef = useRef(false);
  const savingOwnRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void loadStore().then(d => {
      if (!alive) return;
      const cleaned = dedupePlannerEvents(d.events);
      setEvents(cleaned.events);
      setClasses(d.classes);
      loadedRef.current = true;
      if (cleaned.removed > 0) {
        savingOwnRef.current = true;
        void saveStore(cleaned.events, d.classes).catch(() => {});
        savingOwnRef.current = false;
      }
    }).catch(() => { toast.error('No se pudo cargar el planificador. Vuelve a abrirlo para reintentar; tus datos no se han sobrescrito.'); });
    return () => { alive = false; };
  }, []);

  // Registra los eventos del planificador en el contexto para referencia rápida
  useEffect(() => {
    if (!loadedRef.current) return;
    setPlanEvents(events.map(e => ({
      id: e.id, title: e.title, description: e.description || '', date: e.date,
      startTime: e.startTime || '', endTime: e.endTime || '', allDay: !!e.allDay,
      color: e.color || 'var(--accent)', googleEventId: e.googleEventId,
    })));
  }, [events, setPlanEvents]);

  // Refresca cuando la sincronización en segundo plano actualiza owa_planner_v3
  useEffect(() => {
    const onPlannerChanged = () => {
      if (!loadedRef.current || savingOwnRef.current) return;
      const snap = peekStore();
      if (!snap) return;
      const cleaned = dedupePlannerEvents(snap.events);
      setEvents(cleaned.events);
      setClasses(snap.classes);
    };
    window.addEventListener(PLANNER_CHANGED, onPlannerChanged);
    return () => window.removeEventListener(PLANNER_CHANGED, onPlannerChanged);
  }, []);

  useEffect(() => {
    if (!focusedEventId) return;
    const session=plannedSessions.find(s=>s.id===focusedEventId),event=events.find(e=>e.id===focusedEventId);
    if(!session&&!event)return;
    const occurrence=sessionStorage.getItem('apheka_planner_focus_date');sessionStorage.removeItem('apheka_planner_focus_date');
    const iso=occurrence&&/^\d{4}-\d{2}-\d{2}$/.test(occurrence)?occurrence:(session?.date||event?.date);
    if(iso){setNavDate(new Date(iso+'T12:00:00'));if(session)setPlanOccurrenceDate(iso);else setOccurrenceDate(iso);}
    setSelectedItem(session?{type:'plansession',session}:{type:'event',event:event!});setFocusedEventId(null);
  },[focusedEventId,events,plannedSessions]);
  useEffect(() => {
    if (!loadedRef.current) return; // nada se guarda antes de la primera carga
    savingOwnRef.current = true;
    void saveStore(events, classes).catch(() => {
      toast.error('No se pudo guardar el planificador. Exporta un respaldo antes de cerrar la aplicación.');
    });
    savingOwnRef.current = false;
  }, [events, classes]);

  const dayCache=useMemo(()=>new Map<string,any[]>(),[events,classes,plannedSessions,studySessions]);
  const studyDates=useMemo(()=>studySessions.flatMap(s=>{if(!s.startedAt||!Number.isFinite(Date.parse(s.startedAt)))return [];const start=format(new Date(s.startedAt),'yyyy-MM-dd'),end=s.endedAt&&Number.isFinite(Date.parse(s.endedAt))?format(new Date(s.endedAt),'yyyy-MM-dd'):start;return [{s,start,end}];}),[studySessions]);
  const tasksByDate=useMemo(()=>{const index=new Map<string,typeof tasks>();for(const task of tasks){if(!task.dueDate)continue;const day=task.dueDate.slice(0,10);const bucket=index.get(day);if(bucket)bucket.push(task);else index.set(day,[task]);}return index;},[tasks]);
  const {weekDays,monthStart,weekRows}=useMemo(()=>{
    const weekStart=startOfWeek(navDate,{weekStartsOn:1});
    const weekDays=eachDayOfInterval({start:weekStart,end:addDays(weekStart,6)});
    const monthStart=startOfMonth(navDate),calStart=startOfWeek(monthStart,{weekStartsOn:1}),calEnd=endOfWeek(endOfMonth(monthStart),{weekStartsOn:1});
    const calDays=eachDayOfInterval({start:calStart,end:calEnd});
    const weekRows=calDays.reduce<Date[][]>((rows,day,i)=>{if(i%7===0)rows.push([]);rows[rows.length-1].push(day);return rows;},[]);
    return {weekDays,monthStart,weekRows};
  },[navDate]);
  const gridDays=useMemo(()=>planView==='day'?[navDate]:weekDays,[planView,navDate,weekDays]);

  const nav = (dir: 1 | -1) => {
    if (planView === 'year') setNavDate(dir===1 ? addMonths(navDate,12) : subMonths(navDate,12));
    else if (planView === 'month') setNavDate(dir===1 ? addMonths(navDate,1) : subMonths(navDate,1));
    else if (planView === 'week') setNavDate(dir===1 ? addWeeks(navDate,1) : subWeeks(navDate,1));
    else if (planView === 'day') setNavDate(dir===1 ? addDays(navDate,1) : subDays(navDate,1));
  };

  const navLabel = useMemo(() => {
    if (planView==='year')  return format(navDate,'yyyy',{locale:es as any});
    if (planView==='month') return format(navDate,'MMMM yyyy',{locale:es as any});
    if (planView==='week')  return `${format(weekDays[0],'d MMM',{locale:es as any})} - ${format(weekDays[6],'d MMM yyyy',{locale:es as any})}`;
    if (planView==='day')   return format(navDate,"EEEE d 'de' MMMM yyyy",{locale:es as any});
    return '';
  }, [planView, navDate, weekDays]);

  function getEventsForDate(iso: string): EventOccurrence[] {
    const key='events:'+iso;if(dayCache.has(key))return dayCache.get(key) as EventOccurrence[];
    const result=eventsOn(events,iso);dayCache.set(key,result);return result;
  }

  function openEvent(occurrence: EventOccurrence) {
    setOccurrenceDate(isRecurring(occurrence) ? occurrence.occurrence : null);
    setSelectedItem({ type: 'event', event: occurrence, base: events.find(e => e.id === occurrence.id) });
  }

  function openDay(date: Date) {
    const iso = format(date, 'yyyy-MM-dd');
    const dayEvents = getEventsForDate(iso);
    const linked = new Set(dayEvents.map(ev => ev.taskId).filter(Boolean));
    setSelectedItem({ type: 'day', date, events: dayEvents, tasks: (tasksByDate.get(iso) || []).filter(t => !linked.has(t.id)), sessions: getPlannedSessionsForDate(iso), classes: classesByDay[(date.getDay() + 6) % 7] });
  }

  function getPlannedSessionsForDate(iso: string) {
    const key='planned:'+iso;if(dayCache.has(key))return dayCache.get(key) as typeof plannedSessions;const result=(plannedSessions || []).filter(s => {
      if (s.exceptions && s.exceptions.includes(iso)) return false;
      if (s.repeatUntil && isBefore(new Date(s.repeatUntil + 'T23:59:59'), new Date(iso + 'T00:00:00'))) return false;
      if (s.date === iso) return true;
      if (s.repeat === 'daily') return !isBefore(new Date(iso + 'T12:00:00'), new Date(s.date + 'T12:00:00'));
      if (s.repeat === 'weekly') {
        const orig = new Date(s.date + 'T12:00:00');
        const tgt = new Date(iso + 'T12:00:00');
        return orig.getDay() === tgt.getDay() && !isBefore(tgt, orig);
      }
      if (s.repeat === 'custom_days' && s.repeatDays) {
        const orig = new Date(s.date + 'T12:00:00');
        const tgt = new Date(iso + 'T12:00:00');
        const mappedDay = (tgt.getDay() + 6) % 7;
        return s.repeatDays.includes(mappedDay) && !isBefore(tgt, orig);
      }
      return false;
    });dayCache.set(key,result);return result;
  }

  function saveOnePlanSession(originalId: string, occurrenceDate: string) {
    const original = (plannedSessions || []).find(s => s.id === originalId);
    if (!original) return;
    updatePlannedSession(original.id, { exceptions: [...(original.exceptions || []), occurrenceDate] });
    const payload = {
      courseId: planCourseId || '', date: occurrenceDate, startTime: planStartTime || undefined,
      title: planTitle.trim(), groupId: planGroupId || undefined, topicId: planTopicId || undefined,
      durationMinutes: planDuration, type: planType, intensity: planIntensity, completed: false,
      repeat: 'none' as const, repeatDays: undefined, repeatUntil: undefined,
    };
    addPlannedSession(payload);
  }

  function syncEvent(ev: PlanEvent) {
    if (!googleConnected || !calendarSyncEnabled) return;
    void syncPlanEventToGoogle({ ...ev, description: ev.description || '' }).then(gid => {
      if (gid && gid !== ev.googleEventId) setEvents(p => p.map(e => e.id === ev.id ? { ...e, googleEventId: gid } : e));
    });
  }

  const putEvent = (ev: PlanEvent) => setEvents(p => p.some(e => e.id === ev.id) ? p.map(e => e.id === ev.id ? ev : e) : [...p, ev]);

  const undoToast = (text: string, actions: [string, () => void][]) => toast(t => (
    <span className="wp-undo">{text}
      {actions.map(([label, run]) => <button key={label} type="button" onClick={() => { run(); toast.dismiss(t.id); }}>{label}</button>)}
    </span>
  ), { duration: 7000 });

  function deleteSeries(target: PlanEvent) {
    clearFeaturedEvent(target.id);
    setEvents(p => p.filter(e => e.id !== target.id));
    if (googleConnected && target.googleEventId) void deletePlanEventFromGoogle(target.googleEventId);
  }

  function deleteEvent(id: string) {
    const target = events.find(e => e.id === id);
    setEditingEvent(null);
    setShowEventModal(false);
    setSelectedItem(null);
    if (!target) return;
    if (isRecurring(target) && occurrenceDate) {
      putEvent(removeOccurrence(target, occurrenceDate));
      undoToast('Se quitó solo ese día', [['Eliminar toda la serie', () => deleteSeries(target)], ['Deshacer', () => putEvent(target)]]);
      return;
    }
    deleteSeries(target);
  }

  function saveEvent(ev: PlanEvent) {
    putEvent(ev);
    setShowScheduleBuilder(false);setShowHabits(false);
    if(!editingEvent){const target=new Date(ev.date+'T12:00:00');if(Number.isFinite(target.getTime()))setNavDate(planView==='week'?startOfWeek(target,{weekStartsOn:1}):target);}
    setShowEventModal(false);
    setEditingEvent(null);
    setSelectedItem(null);
    syncEvent(ev);
  }

  function moveEvent(occurrence: EventOccurrence, patch: EventPatch) {
    const before = events.find(e => e.id === occurrence.id);
    if (!before) return;
    if (!isRecurring(before)) {
      const next = { ...before, ...patch };
      putEvent(next);
      syncEvent(next);
      return;
    }
    putEvent(overrideOccurrence(before, occurrence.occurrence, patch));
    undoToast('Se movió solo ese día', [
      ['Mover todos', () => { const next = moveSeries(before, occurrence.occurrence, patch); putEvent(next); syncEvent(next); }],
      ['Deshacer', () => putEvent(before)],
    ]);
  }

  function moveSession(session: PlannedSession, iso: string, patch: SessionPatch) {
    if (!isRecurring(session)) { updatePlannedSession(session.id, patch); return; }
    const { id: _id, createdAt: _createdAt, exceptions, repeat: _repeat, repeatDays: _days, repeatUntil: _until, ...rest } = session;
    updatePlannedSession(session.id, { exceptions: [...(exceptions || []), iso] });
    addPlannedSession({ ...rest, ...patch, repeat: 'none', completed: false });
    toast.success('Se movió solo ese día');
  }

  return (
    <div className="page-container" style={{ display:'flex', flexDirection:'column', height:'100%', minHeight:0, overflow:'hidden' }}>

      {/* HEADER — Title + Date | Bell + Clock */}
      <WorkspaceHeader title="Planificador" />

      {/* TOOLBAR — View Selector + Nav | Horario + Nuevo Evento */}
      <div className="planner-workspace-toolbar" style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:12, marginBottom:14, flexShrink:0 }}>
        <div className="planner-view-controls" style={{ display:'flex', alignItems:'center', gap:10 }}>
          {/* Segmented view tabs — exclusive */}
          <div className="workspace-segmented planner-view-tabs" role="group" aria-label="Vista del calendario" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: 3, height: 32, borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line)' }}>
            {(['week', 'day', 'month', 'year'] as PlanView[]).map(v => {
              const active = !showScheduleBuilder && !showHabits && planView === v;
              return (
                <button data-ui-control="" key={v} title={VIEW_LABELS[v]} aria-label={VIEW_LABELS[v]} aria-pressed={active} onClick={() => { setShowScheduleBuilder(false); setShowHabits(false); setPlanView(v); }}
                  style={{ height: 24, minHeight: 24, padding: '0 9px', borderRadius: 6, fontSize: 12, fontWeight: active ? 550 : 500, border: active ? '1px solid var(--line-strong)' : '1px solid transparent', cursor: 'pointer', transition: 'background-color 140ms, border-color 140ms, color 140ms', background: active ? 'var(--canvas)' : 'transparent', color: active ? 'var(--ink)' : 'var(--ink-3)', fontFamily: 'var(--font-primary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  {React.createElement(VIEW_ICONS[v],{size:13,strokeWidth:1.7})}
                  <span>{VIEW_LABELS_SHORT[v]}</span>
                </button>
              );
            })}
          </div>

          {!showScheduleBuilder && !showHabits && (
            <div className="planner-date-nav" style={{ display:'flex', alignItems:'center', gap:6 }}>
              <button data-ui-control="" aria-label="Periodo anterior" onClick={()=>nav(-1)}
                style={{
                  height:32, minHeight:32, width:32, borderRadius:8, border:'1px solid var(--line)',
                  background:'var(--surface-1)', color:'var(--ink-2)', cursor:'pointer',
                  display:'flex', alignItems:'center', justifyContent:'center',
                  transition:'border-color 140ms, color 140ms, background-color 140ms',
                }}
                onMouseEnter={e=>{e.currentTarget.style.borderColor='var(--line-strong)';e.currentTarget.style.color='var(--ink)';e.currentTarget.style.background='var(--surface-2)';}}
                onMouseLeave={e=>{e.currentTarget.style.borderColor='var(--line)';e.currentTarget.style.color='var(--ink-2)';e.currentTarget.style.background='var(--surface-1)';}}
              ><ChevronLeft size={14}/></button>
              <button data-app-action="secondary" data-ui-control="" onClick={()=>setNavDate(new Date())}
                style={{
                  height:32, minHeight:32, borderRadius:8, border:'1px solid var(--line)',
                  background:'var(--surface-1)', color:'var(--ink-2)', cursor:'pointer',
                  fontSize:12, fontWeight:520, padding:'0 12px', fontFamily:'var(--font-primary)',
                  transition:'border-color 140ms, color 140ms, background-color 140ms',
                }}
                onMouseEnter={e=>{e.currentTarget.style.borderColor='var(--line-strong)';e.currentTarget.style.color='var(--ink)';e.currentTarget.style.background='var(--surface-2)';}}
                onMouseLeave={e=>{e.currentTarget.style.borderColor='var(--line)';e.currentTarget.style.color='var(--ink-2)';e.currentTarget.style.background='var(--surface-1)';}}
              >Hoy</button>
              <button data-ui-control="" aria-label="Periodo siguiente" onClick={()=>nav(1)}
                style={{
                  height:32, minHeight:32, width:32, borderRadius:8, border:'1px solid var(--line)',
                  background:'var(--surface-1)', color:'var(--ink-2)', cursor:'pointer',
                  display:'flex', alignItems:'center', justifyContent:'center',
                  transition:'border-color 140ms, color 140ms, background-color 140ms',
                }}
                onMouseEnter={e=>{e.currentTarget.style.borderColor='var(--line-strong)';e.currentTarget.style.color='var(--ink)';e.currentTarget.style.background='var(--surface-2)';}}
                onMouseLeave={e=>{e.currentTarget.style.borderColor='var(--line)';e.currentTarget.style.color='var(--ink-2)';e.currentTarget.style.background='var(--surface-1)';}}
              ><ChevronRight size={14}/></button>
              <span className="planner-period-label" style={{ fontSize:13, fontWeight:550, color:'var(--ink)', textTransform:'capitalize', minWidth:0, marginLeft:6, fontFamily: 'var(--font-primary)', textAlign: 'left', letterSpacing: '-0.01em', display:'inline-flex', alignItems:'baseline', gap:5 }} title={navLabel} aria-label={navLabel}><span>{planView==='week'?(isSameMonth(weekDays[0],weekDays[6])?`${format(weekDays[0],'d')}–${format(weekDays[6],'d MMM',{locale:es})}`:`${format(weekDays[0],'d MMM',{locale:es})}–${format(weekDays[6],'d MMM',{locale:es})}`):planView==='month'?format(navDate,'MMMM',{locale:es}):format(navDate,'EEE d',{locale:es})}</span><small style={{ color:'var(--ink-3)', fontFamily:'var(--font-mono)', fontSize:11.5 }}>{planView==='day'?format(navDate,'MMM yyyy',{locale:es}):format(navDate,'yyyy')}</small></span>
            </div>
          )}
        </div>

        <div className="planner-create-controls" style={{ display:'flex', alignItems:'center', gap:7 }}>
          <button data-ui-control="" aria-label={showScheduleBuilder ? "Cerrar Horario" : "Horario"} title={showScheduleBuilder ? "Cerrar Horario" : "Horario"} aria-pressed={showScheduleBuilder} onClick={() => {setShowScheduleBuilder(!showScheduleBuilder);setShowHabits(false);}}
            style={{
              height:32, minHeight:32, borderRadius:8, padding:'0 12px',
              fontSize:12, fontWeight: showScheduleBuilder ? 580 : 500, fontFamily:'var(--font-primary)',
              display:'inline-flex', alignItems:'center', gap:6,
              border: showScheduleBuilder ? '1px solid color-mix(in srgb, var(--accent) 45%, var(--line-strong))' : '1px solid var(--line)',
              background: showScheduleBuilder ? 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))' : 'var(--surface-1)',
              color: showScheduleBuilder ? 'var(--accent)' : 'var(--ink-2)',
              cursor:'pointer', transition:'border-color 140ms, background-color 140ms, color 140ms',
            }}
          >
            <Calendar size={13} /><span className="planner-action-label">{showScheduleBuilder ? 'Cerrar Horario' : 'Horario'}</span>
          </button>
          <button data-ui-control="" aria-label={showHabits ? "Cerrar Hábitos" : "Hábitos"} title={showHabits ? "Cerrar Hábitos" : "Hábitos"} aria-pressed={showHabits} onClick={() => {setShowHabits(!showHabits);setShowScheduleBuilder(false);}}
            style={{
              height:32, minHeight:32, borderRadius:8, padding:'0 12px',
              fontSize:12, fontWeight: showHabits ? 580 : 500, fontFamily:'var(--font-primary)',
              display:'inline-flex', alignItems:'center', gap:6,
              border: showHabits ? '1px solid color-mix(in srgb, var(--accent) 45%, var(--line-strong))' : '1px solid var(--line)',
              background: showHabits ? 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))' : 'var(--surface-1)',
              color: showHabits ? 'var(--accent)' : 'var(--ink-2)',
              cursor:'pointer', transition:'border-color 140ms, background-color 140ms, color 140ms',
            }}
          >
            <CheckSquare size={13} /><span className="planner-action-label">{showHabits ? 'Cerrar Hábitos' : 'Hábitos'}</span>
          </button>
          <button data-ui-control="" className="btn-secondary" aria-label="Nueva sesión" title="Nueva sesión"
            onClick={() => openNewPlanSession()}
            style={{
              display:'inline-flex', alignItems:'center', gap:6,
              height:32, minHeight:32, borderRadius:8, padding:'0 12px',
              fontSize:12, fontWeight:520, fontFamily: 'var(--font-primary)',
            }}
          >
            <Clock size={13} /><span className="planner-action-label">Nueva sesión</span>
          </button>
          <button data-ui-control="" className="btn-primary" aria-label="Nuevo Evento" title="Nuevo Evento"
            onClick={() => { setModalDefaults({ date: format(new Date(), 'yyyy-MM-dd') }); setEditingEvent(null); setOccurrenceDate(null); setShowEventModal(true); }}
            style={{
              display:'inline-flex', alignItems:'center', gap:6,
              height:32, minHeight:32, borderRadius:8, padding:'0 13px',
              fontSize:12, fontWeight:580, fontFamily: 'var(--font-primary)',
            }}
          >
            <Plus size={14} strokeWidth={2}/><span className="planner-action-label">Nuevo Evento</span>
          </button>
        </div>
      </div>

      {/* MAIN GRID */}
      {showScheduleBuilder || showHabits ? (
        <div style={{ display:'flex', flex:1, gap:16, minHeight:0, overflow:'hidden' }}>
          {showScheduleBuilder && (
            <div className="wp-fill">
              <ScheduleBuilder />
            </div>
          )}
          {showHabits && (
            <div className="bento-card" style={{ flex: showScheduleBuilder ? '1 1 50%' : 1, minWidth: 0, minHeight: 0, padding: 0, border: '1px solid var(--line)', boxShadow: 'none', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <HabitsView />
            </div>
          )}
        </div>
      ) : (
      <div style={{ display:'flex', flex:1, gap:16, minHeight:0, overflow:'hidden' }}>
        <div
          className="bento-card"
          onWheel={e => {
            const scroller = e.currentTarget.querySelector('.planner-scroll-body') as HTMLElement | null;
            if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1) return;
            if (!scroller.contains(e.target as Node)) {
              scroller.scrollTop += e.deltaY;
            }
          }}
          style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, minHeight:0, overflow:'hidden', padding:0, border:'1px solid var(--line)', boxShadow: 'none', background: 'var(--canvas)' }}
        >

          {(planView === 'week' || planView === 'day') && (
            <WeekDayView
              days={gridDays}
              events={events}
              sessionsFor={getPlannedSessionsForDate}
              logs={studySessions}
              classesByDay={classesByDay}
              tasksByDate={tasksByDate}
              tasks={tasks}
              courses={courses}
              timeFormat={settings?.timeFormat}
              onOpenEvent={openEvent}
              onOpenSession={(session, iso) => { setPlanOccurrenceDate(iso); setSelectedItem({ type: 'plansession', session }); }}
              onOpenTask={task => setSelectedItem({ type: 'task', task })}
              onOpenClass={(block, date) => setSelectedItem({ type: 'schedule', block, date })}
              onOpenDay={openDay}
              onCreate={(date, startTime, endTime) => { setModalDefaults({ date, startTime, endTime }); setEditingEvent(null); setOccurrenceDate(null); setShowEventModal(true); }}
              onMoveEvent={moveEvent}
              onMoveSession={moveSession}
            />
          )}

          {/* MONTH VIEW */}
          {planView === 'month' && (
            <>
              <div
                data-planner-month-header=""
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                  borderBottom: '1px solid var(--border-soft)',
                  flexShrink: 0,
                  background: 'var(--surface-1)',
                  width: '100%',
                  boxSizing: 'border-box',
                }}
              >
                {DAY_LABELS.map((d, di) => (
                  <div
                    key={d}
                    style={{
                      padding: '10px 6px',
                      textAlign: 'center',
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: di >= 5 ? 'var(--text-muted)' : 'var(--text-tertiary)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      minWidth: 0,
                      borderRight: di < 6 ? '1px solid var(--border-soft)' : 'none',
                    }}
                  >
                    {d}
                  </div>
                ))}
              </div>
              <div
                className="planner-scroll-body"
                data-planner-month-grid=""
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  touchAction: 'pan-y',
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr)',
                  gridTemplateRows: `repeat(${Math.max(1, weekRows.length)}, minmax(114px, 1fr))`,
                  width: '100%',
                  boxSizing: 'border-box',
                }}
              >
                {weekRows.map((week, wi) => (
                  <div
                    key={wi}
                    data-planner-month-row=""
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                      borderBottom: wi < weekRows.length - 1 ? '1px solid var(--border-soft)' : 'none',
                      minHeight: 114,
                      width: '100%',
                      boxSizing: 'border-box',
                    }}
                  >
                    {week.map((day, di) => {
                      const inc = isSameMonth(day, monthStart), tod = isToday(day);
                      const isWeekend = di >= 5;
                      const isFirstOfMonth = day.getDate() === 1;
                      const iso = format(day, 'yyyy-MM-dd');
                      const dayEvs = getEventsForDate(iso);
                      const linkedTaskIds = new Set(dayEvs.map(ev => (ev as PlanEvent).taskId).filter(Boolean));
                      const dayTasks = (tasksByDate.get(iso) || []).filter(t => !linkedTaskIds.has(t.id));
                      const daySessions = getPlannedSessionsForDate(iso);
                      const maxChips = 3;
                      const shownSessions = daySessions.slice(0, maxChips);
                      const shownEvents = dayEvs.slice(0, Math.max(0, maxChips - shownSessions.length));
                      const shownTasks = dayTasks.slice(0, Math.max(0, maxChips - shownSessions.length - shownEvents.length));
                      const totalCount = daySessions.length + dayEvs.length + dayTasks.length;
                      const hiddenItems = totalCount - shownSessions.length - shownEvents.length - shownTasks.length;
                      const pastDay = !tod && Date.now() - new Date(iso + 'T12:00:00').getTime() > 4 * 864e5;
                      const cellBg = tod
                        ? 'color-mix(in srgb, var(--accent) 5%, var(--canvas))'
                        : !inc
                          ? 'color-mix(in srgb, var(--surface-1) 68%, transparent)'
                          : isWeekend
                            ? 'color-mix(in srgb, var(--surface-1) 36%, transparent)'
                            : 'transparent';
                      return (
                        <div
                          key={di}
                          className="planner-month-day"
                          data-date={iso}
                          data-in-month={inc ? 'true' : 'false'}
                          onClick={() => openDay(day)}
                          style={{
                            minWidth: 0,
                            width: '100%',
                            height: '100%',
                            padding: '7px 8px 6px',
                            cursor: 'pointer',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                            boxSizing: 'border-box',
                            borderRight: di < 6 ? '1px solid var(--border-soft)' : 'none',
                            background: cellBg,
                            transition: 'background 140ms ease',
                            position: 'relative',
                          }}
                          onMouseEnter={e => { if (!tod) e.currentTarget.style.boxShadow = 'inset 0 0 0 1px var(--border-strong)'; }}
                          onMouseLeave={e => { if (!tod) e.currentTarget.style.boxShadow = 'none'; }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, flexShrink: 0, minWidth: 0 }}>
                            <button
                              type="button"
                              className="planner-month-date"
                              aria-label={`${format(day, 'd MMMM yyyy', { locale: es })}: ${totalCount} elementos`}
                              style={{
                                minWidth: 24,
                                height: 24,
                                padding: isFirstOfMonth && !tod ? '0 5px' : '0 4px',
                                borderRadius: 6,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 4,
                                fontSize: 11.5,
                                fontWeight: tod ? 700 : (inc ? 560 : 450),
                                background: tod ? 'var(--accent)' : 'transparent',
                                color: tod ? '#fff' : (!inc ? 'var(--text-muted)' : pastDay ? 'var(--text-tertiary)' : 'var(--text-primary)'),
                                fontFamily: 'var(--font-primary)',
                                border: 0,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <span>{format(day, 'd')}</span>
                              {isFirstOfMonth && (
                                <span style={{ fontSize: 10, fontWeight: 600, opacity: tod ? 0.9 : 0.72, textTransform: 'capitalize' }}>
                                  {format(day, 'MMM', { locale: es })}
                                </span>
                              )}
                            </button>
                            {totalCount > 0 && (
                              <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', opacity: inc ? 0.75 : 0.45 }}>
                                {totalCount}
                              </span>
                            )}
                          </div>

                          <div
                            className="planner-month-entries"
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 3,
                              minWidth: 0,
                              width: '100%',
                              overflow: 'hidden',
                              flex: 1,
                              opacity: !inc ? 0.48 : pastDay ? 0.62 : 1,
                            }}
                          >
                            {shownSessions.map(s => (
                              <button
                                type="button"
                                className="month-study-session"
                                key={s.id}
                                title={s.title}
                                style={{
                                  '--session-color': courses.find(c => c.id === s.courseId)?.color || 'var(--accent)',
                                  width: '100%',
                                  minWidth: 0,
                                  boxSizing: 'border-box',
                                  overflow: 'hidden',
                                } as React.CSSProperties}
                                onClick={e => { e.stopPropagation(); setSelectedItem({ type: 'plansession', session: s }); }}
                              >
                                <span aria-hidden="true" style={{ flexShrink: 0 }}>◷</span>
                                <strong style={{ minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>{s.title || 'Sesión de estudio'}</strong>
                                <small style={{ flexShrink: 0 }}>{s.startTime || s.durationMinutes + 'm'}</small>
                              </button>
                            ))}
                            {shownEvents.map((ev, ei) => {
                              const evTask = (ev as PlanEvent).taskId ? tasks.find(t => t.id === (ev as PlanEvent).taskId) : null;
                              return (
                                <button
                                  type="button"
                                  key={ei}
                                  className="month-event-entry"
                                  title={ev.title}
                                  onClick={event => { event.stopPropagation(); openEvent(ev); }}
                                  style={{
                                    display: 'block',
                                    width: '100%',
                                    minWidth: 0,
                                    boxSizing: 'border-box',
                                    textAlign: 'left',
                                    fontSize: 10,
                                    lineHeight: 1.35,
                                    padding: '3px 7px',
                                    borderRadius: 5,
                                    border: 'none',
                                    background: `${ev.color}16`,
                                    borderLeft: `2px solid ${ev.color}`,
                                    color: ev.color,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {ev.title}{evTask ? <span style={{ opacity: 0.62, fontWeight: 500 }}> · {evTask.title}</span> : ''}
                                </button>
                              );
                            })}
                            {shownTasks.map(t => (
                              <button
                                type="button"
                                className="month-task-entry"
                                key={t.id}
                                title={t.title}
                                onClick={event => { event.stopPropagation(); setSelectedItem({ type: 'task', task: t }); }}
                                style={{
                                  display: 'block',
                                  width: '100%',
                                  minWidth: 0,
                                  boxSizing: 'border-box',
                                  textAlign: 'left',
                                  fontSize: 10,
                                  lineHeight: 1.35,
                                  padding: '3px 7px',
                                  borderRadius: 5,
                                  border: 'none',
                                  background: `${t.courseColor || 'var(--text-muted)'}16`,
                                  borderLeft: `2px dashed ${t.courseColor || 'var(--text-muted)'}`,
                                  color: t.courseColor || 'var(--text-secondary)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  fontWeight: 600,
                                  opacity: t.status === 'completado' ? 0.55 : 1,
                                  textDecoration: t.status === 'completado' ? 'line-through' : 'none',
                                  cursor: 'pointer',
                                }}
                              >
                                {t.status === 'completado' ? '✓ ' : ''}{t.title}
                              </button>
                            ))}
                            {hiddenItems > 0 && (
                              <span
                                className="planner-month-overflow"
                                aria-label={`${hiddenItems} elementos adicionales; pulsa el día para verlos`}
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: 650,
                                  fontFamily: 'var(--font-mono)',
                                  color: 'var(--text-tertiary)',
                                  padding: '1px 5px',
                                  alignSelf: 'flex-start',
                                }}
                              >
                                +{hiddenItems} más
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </>
          )}

          {/* YEAR VIEW */}
          {planView === 'year' && (
            <div className="planner-scroll-body" style={{ flex:1, minHeight:0, overflowY:'auto', overscrollBehavior:'contain', touchAction:'pan-y', padding:16 }}>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:16 }}>
                {Array.from({ length: 12 }, (_, mi) => {
                  const monthDate = new Date(navDate.getFullYear(), mi, 1);
                  const mStart = startOfMonth(monthDate);
                  const mEnd = endOfMonth(monthDate);
                  const calStart2 = startOfWeek(mStart, { weekStartsOn: 1 });
                  const calEnd2 = endOfWeek(mEnd, { weekStartsOn: 1 });
                  const days = eachDayOfInterval({ start: calStart2, end: calEnd2 });
                  const weeks: Date[][] = [];
                  days.forEach((d, i) => { if (i % 7 === 0) weeks.push([]); weeks[weeks.length - 1].push(d); });
                  const thisMonth = mi === new Date().getMonth() && navDate.getFullYear() === new Date().getFullYear();
                  return (
                    <div key={mi}
                      style={{
                        borderRadius:'var(--radius-lg)',
                        border:'1px solid var(--border-soft)',
                        background: thisMonth ? 'rgba(225,29,72,0.04)' : 'transparent',
                        padding:12, cursor:'default',
                        transition:'all 200ms',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--border-strong)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-soft)'; }}
                    >
                      <div
                        onClick={() => { setNavDate(new Date(navDate.getFullYear(), mi, 1)); setPlanView('month'); }}
                        style={{ fontSize:14, fontWeight:600, color:'var(--text-primary)', fontFamily:'var(--font-primary)', marginBottom:12, letterSpacing:'-0.01em', textTransform:'uppercase', cursor:'pointer' }}
                        onMouseEnter={e => e.currentTarget.style.color = 'var(--accent)'}
                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-primary)'}
                      >
                        {format(monthDate, 'MMMM', { locale: es as any })}
                      </div>
                      <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:2, marginBottom:4 }}>
                        {['L','M','X','J','V','S','D'].map(l => (
                          <div key={l} style={{ fontSize:8, fontWeight:700, color:'var(--text-tertiary)', textAlign:'center', textTransform:'uppercase', letterSpacing:'0.04em' }}>{l}</div>
                        ))}
                      </div>
                      {weeks.map((week, wi) => (
                        <div key={wi} style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:2 }}>
                          {week.map((day, di) => {
                            const inc = isSameMonth(day, monthDate);
                            const tod = isToday(day);
                            const iso = format(day, 'yyyy-MM-dd');
                            const dayEvs2 = getEventsForDate(iso);
                            const dayLinkedIds2 = new Set(dayEvs2.map(ev => (ev as PlanEvent).taskId).filter(Boolean));
                            const dayTasks2 = (tasksByDate.get(iso)||[]).filter(t=>!dayLinkedIds2.has(t.id));
                            return (
                              <div key={di}
                                onClick={(e) => { e.stopPropagation(); if (inc) openDay(day); }}
                                style={{
                                  width:'100%', aspectRatio:'1', borderRadius:4,
                                  display:'flex', alignItems:'center', justifyContent:'center',
                                  fontSize: inc ? 10 : 8,
                                  fontWeight: tod ? 800 : (inc ? 500 : 300),
                                  color: tod ? '#fff' : (inc ? 'var(--text-primary)' : 'var(--text-muted)'),
                                  background: tod ? 'var(--accent)' : 'transparent',
                                  opacity: inc ? 1 : 0.3,
                                  cursor: inc ? 'pointer' : 'default',
                                  transition:'background 150ms',
                                }}
                                onMouseEnter={e => { if (inc && !tod) e.currentTarget.style.outline = '1px solid var(--border-strong)'; }}
                                onMouseLeave={e => { if (inc && !tod) e.currentTarget.style.outline = 'none'; }}
                              >
                                {format(day, 'd')}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      )}
      <LateralPanel 
        item={selectedItem} 
        onClose={() => setSelectedItem(null)} 
        onSelectEvent={(ev) => openEvent(ev as EventOccurrence)}
        onEditEvent={(ev) => { setEditingEvent(events.find(e => e.id === ev.id) ?? ev); setShowEventModal(true); setSelectedItem(null); }}
        onDeleteEvent={(id) => { deleteEvent(id); }}
        onViewTask={(id) => { setSelectedItem(null); setFocusedTaskId(id); setNavigateTo('tareas'); }}
        onAddEvent={(date) => { setModalDefaults({ date: format(date, 'yyyy-MM-dd') }); setEditingEvent(null); setOccurrenceDate(null); setShowEventModal(true); setSelectedItem(null); }}
        onAddPlanSession={(date) => { openNewPlanSession(format(date, 'yyyy-MM-dd')); setSelectedItem(null); }}
        onEditPlanSession={(session) => { setSelectedItem(null); openEditPlanSession(session); }}
        onSelectSession={(session) => setSelectedItem({ type: 'plansession', session })}
        onFileMoved={(evId, oldUrl, newPath) => {
          setEvents(p => p.map(e => e.id === evId ? { ...e, attachments: (e.attachments || []).map(f => f.url === oldUrl ? { ...f, url: newPath } : f) } : e));
          setSelectedItem(prev => prev?.type === 'event' && prev.event.id === evId ? { type: 'event', event: { ...prev.event, attachments: (prev.event.attachments || []).map(f => f.url === oldUrl ? { ...f, url: newPath } : f) } } : prev);
          addNotification('Archivo actualizado a su nueva ubicación', 'success');
        }}
      />

      {showEventModal && (
        <EventModal
          event={editingEvent}
          defaults={modalDefaults}
          courses={courses}
          tasks={tasks}
          occurrenceDate={occurrenceDate}
          onClose={()=>{ setShowEventModal(false); setEditingEvent(null); }}
          onSave={saveEvent}
          onDelete={id=>{ deleteEvent(id); }}
          addNotification={addNotification}
        />
      )}

      {showPlanModal && createPortal(
        <div style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}
          onClick={e => { if (e.target === e.currentTarget) setShowPlanModal(false); }}>
          <div onClick={()=>setShowPlanModal(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.48)', backdropFilter: 'blur(5px)' }} />
          {(() => {
            const modalDate = planDate;
            const selCourse = courses.find(c => c.id === planCourseId);
            const courseColor = selCourse?.color || 'var(--accent)';
            const selGroups = allCourseGroups.filter(g => g.courseId === planCourseId);
            const selTopics = allCourseTopics.filter(t => t.groupId === planGroupId);
            return (
              <div style={{ position: 'relative', width: 520, maxWidth: 'calc(100vw - 28px)', maxHeight: '88vh', background: 'var(--canvas)', borderRadius: 16, border: '1px solid var(--line)', boxShadow: '0 24px 56px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.04)', overflow: 'hidden', display: 'flex', flexDirection: 'column', animation: 'modalDrop 240ms cubic-bezier(0.16, 1, 0.3, 1)' }} className="bento-card modal-opaque workspace-dialog planner-session-dialog" role="dialog" aria-modal="true" aria-label={planEditId?"Editar sesión de estudio":"Nueva sesión de estudio"}>
                <div className="event-accent-bar" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2.5, background: `linear-gradient(90deg, ${courseColor}, color-mix(in srgb, ${courseColor} 32%, transparent), transparent)`, pointerEvents: 'none' }} />
                <div style={{ padding: '16px 22px 14px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--ink-1)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>{planEditId ? 'Editar sesión' : 'Nueva sesión de estudio'}</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-2)', fontFamily: 'var(--font-heading)', textTransform: 'capitalize', letterSpacing: '-0.01em' }}>
                        {modalDate ? format(new Date(modalDate + 'T12:00:00'), 'EEEE', { locale: es }) : 'Selecciona una fecha'}
                        <span style={{ color: 'var(--ink-3)', fontWeight: 500 }}> · {modalDate ? format(new Date(modalDate + 'T12:00:00'), "d 'de' MMMM", { locale: es }) : ''}</span>
                      </span>
                      <span style={{ width: 3, height: 3, borderRadius: '50%', background: 'var(--ink-3)', flexShrink: 0, opacity: 0.7 }} />
                      <span title={selCourse ? `Vinculado al curso ${selCourse.name}` : 'Sesión de estudio libre'}
                        style={{ fontSize: 11, fontWeight: 700, color: courseColor, fontFamily: 'var(--font-heading)', background: `color-mix(in srgb, ${courseColor} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${courseColor} 24%, transparent)`, padding: '2px 9px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', textTransform: 'uppercase', letterSpacing: '0.07em', lineHeight: 1.4, maxWidth: 220, overflow: 'hidden' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selCourse ? selCourse.name : 'Estudio libre'}</span>
                      </span>
                    </div>
                  </div>
                  <button data-ui-control="" aria-label="Cerrar sesión de estudio" onClick={() => setShowPlanModal(false)}
                    style={{ width: 30, height: 30, borderRadius: 8, border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--ink-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 150ms', flexShrink: 0 }}
                    onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface-1)'; e.currentTarget.style.color = 'var(--ink-1)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--ink-3)'; }}>
                    <X size={16} />
                  </button>
                </div>

                <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 14 }} className="planner-session-fields custom-scroll">
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6, letterSpacing: '0.06em', textTransform: 'uppercase', fontFamily: 'var(--font-heading)' }}>Curso</label>
                    <PlanSelectDropdown label="Curso de la sesión" value={planCourseId} onChange={value=>{setPlanCourseId(value);setPlanGroupId('');setPlanTopicId('');}} options={courses.map(course=>({id:course.id,label:course.name,color:course.color}))} noneLabel="Estudio libre (sin curso)" color="var(--accent)"/>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6, letterSpacing: '0.06em', textTransform: 'uppercase', fontFamily: 'var(--font-heading)' }}>Título</label>
                    <input aria-label="Título de la sesión" value={planTitle} onChange={e => setPlanTitle(e.target.value)}
                      placeholder="Ej: Repasar capítulo 3"
                      autoFocus
                      style={{ width: '100%', height: 40, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface-1)', color: 'var(--ink-1)', padding: '0 13px', fontSize: 13.5, outline: 'none', fontFamily: 'var(--font-primary)' }}
                      className="input-base" />
                  </div>

                  <div className="session-date-row" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'end' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6, letterSpacing: '0.06em', textTransform: 'uppercase', fontFamily: 'var(--font-heading)' }}>Fecha de la sesión</span>
                      <WestDatePicker
                        ariaLabel="Fecha de la sesión"
                        value={modalDate}
                        onChange={v => { if (v) setPlanDate(v); }}
                        allowClear={false}
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div className="session-end-summary" style={{ minHeight: 40, padding: '5px 14px', borderRadius: 10, background: 'var(--surface-1)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, minWidth: 92, boxSizing: 'border-box' }}>
                      <span style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.07em', lineHeight: 1.1 }}>Finaliza</span>
                      <strong style={{ fontSize: 13.5, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--ink-1)', lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{clockFromMinutes(((clockMinutes(planStartTime)??540)+planDuration)%1440)}</strong>
                    </div>
                  </div>
                  <StudySessionControls startTime={planStartTime} duration={planDuration} intensity={planIntensity} onStart={setPlanStartTime} onDuration={setPlanDuration} onIntensity={setPlanIntensity}/>

                  {(selGroups.length>0||planGroupId||planTopicId)&&(
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.06em', textTransform: 'uppercase', fontFamily: 'var(--font-heading)' }}>Vincular a (opcional)</label>
                    <PlanSelectDropdown value={planGroupId}
                      onChange={v => { setPlanGroupId(v); setPlanTopicId(''); }}
                      options={selGroups.map(g => ({ id: g.id, label: g.name }))}
                      noneLabel="Sin agrupación" color={courseColor} />
                    {planGroupId ? (
                      selTopics.length > 0 ? (
                        <div style={{ animation: 'fadeIn 200ms ease' }}>
                          <PlanSelectDropdown value={planTopicId}
                            onChange={setPlanTopicId}
                            options={selTopics.map(t => ({ id: t.id, label: t.title }))}
                            noneLabel="Sin tema" color={courseColor} />
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 38, borderRadius: 10, border: '1px dashed var(--line)', background: 'var(--surface-1)', padding: '0 13px', animation: 'fadeIn 200ms ease' }}>
                          <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-3)', fontFamily: 'var(--font-primary)' }}>Esta agrupación no tiene temas</span>
                        </div>
                      )
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 38, borderRadius: 10, border: '1px dashed var(--line)', background: 'var(--surface-1)', padding: '0 13px' }}>
                        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-3)', fontFamily: 'var(--font-primary)' }}>Elige una agrupación para vincular un tema</span>
                      </div>
                    )}
                  </div>
                  )}

                  {/* ── Repetir (misma lógica que los eventos) ── */}
                  <div style={{ borderRadius: 11, border: '1px solid var(--line)', background: 'var(--surface-1)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 9 }}>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.06em', textTransform: 'uppercase', fontFamily: 'var(--font-heading)' }}>Repetir</label>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {([['none', 'No repite'], ['daily', 'Cada día'], ['weekly', 'Cada semana'], ['custom_days', 'Días propios']] as const).map(([v, lbl]) => (
                        <button data-ui-control="" key={v} onClick={() => setPlanRepeat(v)}
                          style={{ flex: 1, minWidth: 78, padding: '6px 0', borderRadius: 8, fontSize: 12, fontWeight: 600, fontFamily: 'var(--font-heading)', cursor: 'pointer', border: planRepeat === v ? '1px solid color-mix(in srgb, ' + courseColor + ' 45%, transparent)' : '1px solid var(--line)', background: planRepeat === v ? 'color-mix(in srgb, ' + courseColor + ' 10%, transparent)' : 'transparent', color: planRepeat === v ? courseColor : 'var(--ink-2)', transition: 'all 150ms' }}>
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {planRepeat === 'custom_days' && (
                      <div style={{ display: 'flex', gap: 4, animation: 'fadeIn 200ms ease' }}>
                        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d, i) => {
                          const on = planRepeatDays.includes(i);
                          return (
                            <button data-ui-control="" key={d} onClick={() => setPlanRepeatDays(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i])}
                              title={['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'][i]}
                              style={{ flex: 1, height: 30, borderRadius: 8, fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-heading)', cursor: 'pointer', border: on ? 'none' : '1px solid var(--line)', background: on ? courseColor : 'transparent', color: on ? '#fff' : 'var(--ink-2)', transition: 'all 150ms' }}>
                              {d}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {planRepeat !== 'none' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, animation: 'fadeIn 200ms ease' }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>Hasta</span>
                        <WestDatePicker
                          ariaLabel="Final de la repetición"
                          value={planRepeatUntil}
                          onChange={setPlanRepeatUntil}
                          placeholder="Elegir fecha límite"
                          style={{ flex: 1 }}
                        />
                      </div>
                    )}
                  </div>


                </div>

                <div style={{ padding: '14px 22px', borderTop: '1px solid var(--line)', display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center', flexShrink: 0, background: 'var(--canvas)' }}>
                  {planEditId && (
                    <button data-ui-control="" onClick={() => setConfirmDeleteSession(true)} title="Eliminar sesión"
                      style={{ marginRight: 'auto', width: 38, height: 38, borderRadius: 9, border: '1px solid var(--line)', background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 150ms' }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.1)'; e.currentTarget.style.color = '#EF4444'; e.currentTarget.style.borderColor = 'rgba(239,68,68,0.4)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--ink-3)'; e.currentTarget.style.borderColor = 'var(--line)'; }}>
                      <Trash2 size={15} />
                    </button>
                  )}
                  <button data-app-action="secondary" data-ui-control="" onClick={() => setShowPlanModal(false)}
                    style={{ height: 38, borderRadius: 9, border: '1px solid var(--line)', background: 'var(--surface-1)', color: 'var(--ink-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: '0 18px', transition: 'all 150ms' }}
                    onMouseEnter={e => { e.currentTarget.style.background = 'var(--surface-2)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface-1)'; }}>
                    Cancelar
                  </button>
                  <button data-ui-control="" onClick={() => {
                      if (!planTitle.trim()) { addNotification('Ponle un título a la sesión.', 'info'); return; }
                      const timingError=sessionTimingError(modalDate,planStartTime,planDuration,planRepeat!=='none'?planRepeatUntil:undefined);
                      if(timingError){addNotification(timingError,'info');return;}
                      if(planCourseId&&!courses.some(course=>course.id===planCourseId)){addNotification('El curso ya no está disponible. Elige otro curso o estudio libre.','info');return;}

                      if(planGroupId&&!selGroups.some(group=>group.id===planGroupId)){addNotification('La agrupación ya no está disponible. Elige otra o quita el vínculo.','info');return;}
                      if(planTopicId&&!selTopics.some(topic=>topic.id===planTopicId)){addNotification('El tema ya no está disponible. Elige otro o quita el vínculo.','info');return;}
                      if (planRepeat === 'custom_days' && planRepeatDays.length === 0) { addNotification('Elige al menos un día para la repetición.', 'info'); return; }
                      const payload = { courseId: planCourseId || '', date: modalDate, startTime: planStartTime || undefined, title: planTitle.trim(), groupId: planGroupId || undefined, topicId: planTopicId || undefined, durationMinutes: planDuration, type: planType, intensity: planIntensity, completed: planEditId ? !!plannedSessions.find(session=>session.id===planEditId)?.completed : false, repeat: planRepeat, repeatDays: planRepeat === 'custom_days' && planRepeatDays.length ? [...planRepeatDays].sort() : undefined, repeatUntil: planRepeat !== 'none' && planRepeatUntil ? planRepeatUntil : undefined };
                      if (planEditId) {
                        // "Para todos": la serie comparte un solo registro — editar aquí
                        // actualiza la definición y la expansión la aplica en todas las fechas.
                        const orig = (plannedSessions || []).find(s => s.id === planEditId);
                        updatePlannedSession(planEditId, { ...payload, exceptions: orig?.exceptions });
                      } else addPlannedSession(payload);
                      // La sesión guardada debe verse AL INSTANTE: si la vista no la
                      // muestra (mes/año no renderizan sesiones), saltar a la semana
                      // de la fecha de la sesión recién creada/editada.
                      const targetDate = new Date(modalDate + 'T12:00:00');
                      if (planView !== 'week') setPlanView('week');
                      setNavDate(startOfWeek(targetDate, { weekStartsOn: 1 }));
                      setShowScheduleBuilder(false);setShowHabits(false);
                      setShowPlanModal(false);
                    }}
                    style={{ height: 38, borderRadius: 9, border: 'none', background: courseColor, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: '0 22px', transition: 'all 150ms', boxShadow: selCourse ? `0 4px 14px ${selCourse.color}2e` : '0 4px 14px var(--accent-dim)' }}
                    onMouseEnter={e => { e.currentTarget.style.opacity = '0.92'; }}
                    onMouseLeave={e => { e.currentTarget.style.opacity = '1'; }}>
                    {planEditId ? 'Guardar cambios' : 'Planificar'}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>, document.body
      )}


      {confirmDeleteSession && showPlanModal && createPortal(
        <div style={{
          position: 'fixed', inset: 0, zIndex: 99996,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
        }} onClick={() => setConfirmDeleteSession(false)}>
          <div className="bento-card" style={{ padding: 26, width: 350, maxWidth: '90vw' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8, fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 26, height: 26, borderRadius: 8, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Trash2 size={13} />
              </span>
              Eliminar sesión
            </h3>
            <p style={{ fontSize: 12.5, color: 'var(--text-tertiary)', marginBottom: 20, lineHeight: 1.5 }}>
              {planTitle.trim()
                ? `Se eliminará "${planTitle.trim()}"${(() => { const os = (plannedSessions || []).find(s => s.id === planEditId); return os?.repeat && os.repeat !== 'none' ? ' y todas sus repeticiones' : ''; })()}. Esta acción no se puede deshacer.`
                : 'Se eliminará esta sesión. Esta acción no se puede deshacer.'}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button data-app-action="secondary" data-ui-control="" onClick={() => setConfirmDeleteSession(false)} style={{ height: 36, padding: '0 16px', borderRadius: 8, border: '1px solid var(--border-soft)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                Cancelar
              </button>
              <button data-ui-control="" onClick={() => { deletePlannedSession(planEditId!); setShowPlanModal(false); setConfirmDeleteSession(false); }} style={{ height: 36, padding: '0 16px', borderRadius: 8, border: 'none', background: '#EF4444', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Trash2 size={13} /> Sí, eliminar
              </button>
            </div>
          </div>
        </div>, document.body
      )}
    </div>
  );
}



