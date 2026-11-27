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
import { useApp, fmtClock, fmtTimeRange } from '../../store/AppContext';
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
import HabitsView from './planificacion/HabitsView';
import LateralPanel, { SelectedItem } from './planificacion/LateralPanel';
import { fuzzyMatch } from '../../lib/fuzzy';
import { safeSet } from '../../lib/safeStorage';
import { loadPlanner as loadStore, savePlanner as saveStore } from '../../lib/plannerStore';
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

function getLayout(events: (PlanEvent | ScheduleClass)[]) {
  const sorted = [...events].sort((a,b) => timeToFrac(a.startTime) - timeToFrac(b.startTime));
  let groups: (PlanEvent | ScheduleClass)[][] = [];
  let currentGroup: (PlanEvent | ScheduleClass)[] = [];
  let groupEnd = 0;
  
  for (const ev of sorted) {
    const s = timeToFrac(ev.startTime);
    const e = timeToFrac(ev.endTime);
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
    const cols: (PlanEvent | ScheduleClass)[][] = [];
    for (const ev of g) {
      let placed = false;
      for (let i=0; i<cols.length; i++) {
        const last = cols[i][cols[i].length - 1];
        if (timeToFrac(last.endTime) <= timeToFrac(ev.startTime)) {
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
      if (current.dayOfWeek === cls.dayOfWeek && current.endTime === cls.startTime && current.title === cls.title && current.type === cls.type) {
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

  const imgInputRef = useRef<HTMLInputElement>(null);
  const [scheduleImageUrl, setScheduleImageUrl] = useState<string | null>(null);
  const [showScheduleBuilder, setShowScheduleBuilder] = useState(() => {
    try { return localStorage.getItem('owa_show_schedule') === 'true'; } catch { return false; }
  });
  const [showHabits, setShowHabits] = useState(() => {
    try { return localStorage.getItem('owa_show_habits') === 'true' && localStorage.getItem('owa_show_schedule') !== 'true'; } catch { return false; }
  });

  try { useEffect(() => { localStorage.setItem('owa_planner_view', planView); }, [planView]); } catch { /* cuota */ }
  useEffect(() => { localStorage.setItem('owa_show_schedule', String(showScheduleBuilder)); }, [showScheduleBuilder]);
  useEffect(()=>{const open=()=>setShowScheduleBuilder(true);window.addEventListener('apheka:open-schedule',open);return()=>window.removeEventListener('apheka:open-schedule',open);},[]);
  useEffect(()=>{const open=()=>{try{sessionStorage.removeItem('apheka_create_event');}catch{}setModalDefaults({date:format(new Date(),'yyyy-MM-dd')});setEditingEvent(null);setOccurrenceDate(null);setShowEventModal(true);};if(sessionStorage.getItem('apheka_create_event')==='1')open();window.addEventListener('apheka:create-event',open);return()=>window.removeEventListener('apheka:create-event',open);},[]);
  useEffect(() => { localStorage.setItem('owa_show_habits', String(showHabits)); }, [showHabits]);

  // Compuerta anti-borrado: bloquea todo guardado hasta que la primera carga
  // termina. Sin esto, el estado inicial vacío podía pisar el almacén real
  // cuando IndexedDB tardaba más que el retardo de guardado (400 ms).
  useEffect(()=>{const open=()=>{if(sessionStorage.getItem('apheka_open_habits')){sessionStorage.removeItem('apheka_open_habits');setShowHabits(true);setShowScheduleBuilder(false);}};open();window.addEventListener('apheka:open-habits',open);return()=>window.removeEventListener('apheka:open-habits',open);},[]);
  const loadedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void loadStore().then(d => {
      if (!alive) return;
      setEvents(d.events);
      setClasses(d.classes);
      loadedRef.current = true;
    }).catch(() => { toast.error('No se pudo cargar el planificador. Vuelve a abrirlo para reintentar; tus datos no se han sobrescrito.'); });
    return () => { alive = false; };
  }, []);

  // Registra los eventos del planificador en el contexto para el sync con Google Calendar
  useEffect(() => {
    if (!loadedRef.current) return;
    setPlanEvents(events.map(e => ({
      id: e.id, title: e.title, description: e.description || '', date: e.date,
      startTime: e.startTime || '', endTime: e.endTime || '', allDay: !!e.allDay,
      color: e.color || 'var(--accent)', googleEventId: e.googleEventId,
    })));
  }, [events, setPlanEvents]);

  // Aplica resultados del sync: googleEventIds nuevos + eventos creados en Google
  useEffect(() => {
    if (planSyncTick === 0) return;
    setEvents(prev => {
      let changed = false;
      const bridgeIds = new Map(planEvents.map(p => [p.id, p.googleEventId]));
      let next = prev.map(e => {
        const gid = bridgeIds.get(e.id);
        if (gid && !e.googleEventId) { changed = true; return { ...e, googleEventId: gid }; }
        return e;
      });
      const known = new Set(next.map(e => e.googleEventId).filter(Boolean) as string[]);
      const toAdd = planSyncImports.filter(imp => !!imp.googleEventId && !known.has(imp.googleEventId));
      if (toAdd.length) {
        changed = true;
        next = [...next, ...toAdd.map(imp => ({
          id: imp.id, title: imp.title, date: imp.date, allDay: !!imp.allDay,
          startTime: imp.startTime, endTime: imp.endTime, color: imp.color,
          description: imp.description, googleEventId: imp.googleEventId,
          repeat: 'none' as const, attachments: [],
        }))];
      }
      return changed ? next : prev;
    });
  }, [planSyncTick, planEvents, planSyncImports]);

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
    void saveStore(events, classes).catch(() => {
      toast.error('No se pudo guardar el planificador. Exporta un respaldo antes de cerrar la aplicación.');
    });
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

  const handleDragEndPlan = useCallback((event: any) => {
    const { active, over } = event;
    setActiveDragPlanId(null);
    setDragOverSlot(null);
    if (!over || !active) return;
    const overId = over.id as string;
    if (!overId.startsWith('plan-slot-')) return;
    const parts = overId.replace('plan-slot-', '').split('-');
    if (parts.length !== 2) return;
    const dayIdx = parseInt(parts[0], 10);
    const hour = parseInt(parts[1], 10);
    if (isNaN(dayIdx) || isNaN(hour)) return;
    const evId = active.id as string;
    const ev = events.find(e => e.id === evId);
    if (!ev) return;
    const dur = timeToFrac(ev.endTime) - timeToFrac(ev.startTime);
    const newStart = Math.max(H_START, Math.min(H_END - dur, hour));
    const newEnd = newStart + dur;
    const newDate = format(weekDays[dayIdx], 'yyyy-MM-dd');
    setEvents(p => p.map(e => e.id === evId
      ? { ...e, date: newDate, startTime: fracToTime(newStart), endTime: fracToTime(newEnd) }
      : e));
  }, [events, weekDays]);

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

  function getEventsForDate(iso: string): PlanEvent[] {
    const key='events:'+iso;if(dayCache.has(key))return dayCache.get(key) as PlanEvent[];const result=events.filter(e => {
      // Excluded occurrence (edited as "only this event")
      if (e.exceptions && e.exceptions.includes(iso)) return false;
      // Check repeat bounds
      if (e.repeatUntil && isBefore(new Date(e.repeatUntil+'T23:59:59'), new Date(iso+'T00:00:00'))) return false;

      if (e.date === iso) return true;
      if (e.repeat === 'daily') return !isBefore(new Date(iso+'T12:00:00'), new Date(e.date+'T12:00:00'));
      if (e.repeat === 'weekly') {
        const orig = new Date(e.date + 'T12:00:00');
        const tgt  = new Date(iso + 'T12:00:00');
        return orig.getDay() === tgt.getDay() && !isBefore(tgt, orig);
      }
      if (e.repeat === 'custom_days' && e.repeatDays) {
        const orig = new Date(e.date + 'T12:00:00');
        const tgt  = new Date(iso + 'T12:00:00');
        const jsDay = tgt.getDay();
        const mappedDay = (jsDay + 6) % 7; 
        return e.repeatDays.includes(mappedDay) && !isBefore(tgt, orig);
      }
      return false;
    }).map(e => {
      const ov = e.occurrenceOverrides?.[iso];
      return ov ? { ...e, ...ov } : e;
    });dayCache.set(key,result);return result;
  }

  function getTimedEventsForDate(iso: string): PlanEvent[] { return getEventsForDate(iso).filter(e => !e.allDay); }
  function getAllDayEventsForDate(iso: string): PlanEvent[] { return getEventsForDate(iso).filter(e => e.allDay); }
  function getClassesForDay(di: number): ScheduleClass[] { return getMergedClasses(classes.filter(c => c.dayOfWeek === di)); }

  function isValidDateStr(d: string | undefined | null): d is string {
    if (!d) return false;
    const t = new Date(d).getTime();
    return !isNaN(t);
  }

  function getStudySessionsForDate(iso:string){const key='study:'+iso;if(dayCache.has(key))return dayCache.get(key) as typeof studySessions;const result=studyDates.filter(row=>row.start<=iso&&row.end>=iso).map(row=>row.s);dayCache.set(key,result);return result;}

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

  /* Distribuye bloques de tiempo (sesiones registradas + planificadas) en
     carriles SIN superposición: dos bloques que se pisan en el horario se
     muestran lado a lado en vez de apilarse uno encima del otro. Se agrupan
     por componentes conexas de solape para que un bloque aislado conserve su
     ancho completo. */
  function layoutTimeLanes<T extends { id: string; start: number; end: number }>(blocks: T[]): Map<string, { col: number; cols: number }> {
    const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
    const res = new Map<string, { col: number; cols: number }>();
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      let gEnd = sorted[i].end;
      while (j + 1 < sorted.length && sorted[j + 1].start < gEnd) {
        j++;
        gEnd = Math.max(gEnd, sorted[j].end);
      }
      const colEnd: number[] = [];
      let maxCols = 1;
      for (let k = i; k <= j; k++) {
        const b = sorted[k];
        let c = 0;
        while (colEnd[c] !== undefined && colEnd[c] > b.start) c++;
        colEnd[c] = b.end;
        maxCols = Math.max(maxCols, c + 1);
        res.set(b.id, { col: c, cols: 0 });
      }
      for (let k = i; k <= j; k++) {
        const a = res.get(sorted[k].id);
        if (a) res.set(sorted[k].id, { ...a, cols: maxCols });
      }
      i = j + 1;
    }
    return res;
  }

  const isOld = (dateStr: string) => {
    const diff = (new Date().getTime() - new Date(dateStr + 'T12:00:00').getTime()) / 86400000;
    return diff > 4;
  };

  const studyBlock = (s: { id: string; type: string; startedAt: string; duration: number; title?: string; taskId?: string; courseId?: string; plannedSessionId?: string }) => {
    const linkedPlan = s.plannedSessionId ? (plannedSessions || []).find(p => p.id === s.plannedSessionId) : null;
    const linkedTask = s.taskId ? tasks.find(t => t.id === s.taskId) : null;
    const linkedCourse = s.courseId ? courses.find(c => c.id === s.courseId) : null;
    const fallback = s.type === 'pomodoro' ? 'Pomodoro' : 'Cronómetro';
    let color: string;
    let label: string;
    if (linkedPlan) {
      const psInt = Math.max(0, Math.min(10, linkedPlan.intensity || 0));
      color = psInt > 0 ? REVIEW_LEVEL_COLORS[psInt - 1] : '#9CA3AF';
      label = linkedPlan.title || fallback;
    } else if (linkedTask) {
      color = linkedTask.courseColor || '#9CA3AF';
      label = linkedTask.title;
    } else if (linkedCourse) {
      color = linkedCourse.color || '#9CA3AF';
      label = linkedCourse.name;
    } else {
      color = '#9CA3AF';
      label = s.title || fallback;
    }
    return { color, label, mins: Math.round(s.duration / 60), isPlan: !!linkedPlan };
  };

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

  function deleteEvent(id: string) {
    const target = events.find(e => e.id === id);
    clearFeaturedEvent(id);
    setEvents(p => p.filter(e => e.id !== id));
    setEditingEvent(null);
    setShowEventModal(false);
    setSelectedItem(null);
    if (googleConnected && target?.googleEventId) {
      void deletePlanEventFromGoogle(target.googleEventId);
    }
  }

  function saveEvent(ev: PlanEvent) {
    setEvents(p => {
      const idx = p.findIndex(x => x.id === ev.id);
      if (idx >= 0) { const n = [...p]; n[idx] = ev; return n; }
      return [...p, ev];
    });
    setShowScheduleBuilder(false);setShowHabits(false);
    if(!editingEvent){const target=new Date(ev.date+'T12:00:00');if(Number.isFinite(target.getTime()))setNavDate(planView==='week'?startOfWeek(target,{weekStartsOn:1}):target);}
    setShowEventModal(false);
    setEditingEvent(null);
    setSelectedItem(null);
    if (googleConnected && calendarSyncEnabled) {
      void syncPlanEventToGoogle({ ...ev, description: ev.description || '' }).then(gid => {
        if (gid && gid !== ev.googleEventId) {
          setEvents(p => p.map(e => e.id === ev.id ? { ...e, googleEventId: gid } : e));
        }
      });
    }
  }

  function saveOneEvent(override: Partial<PlanEvent>, originalId: string, occDate: string) {
    const baseEvent = events.find(x => x.id === originalId);
    const movedTo = override.date && override.date !== occDate ? override.date : null;
    setEvents(p => p.map(e => {
      if (e.id !== originalId) return e;
      const overrides = { ...(e.occurrenceOverrides || {}) };
      const merged = { ...(overrides[occDate] || {}), ...override };
      const clean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(merged)) {
        if (JSON.stringify(v) !== JSON.stringify((e as unknown as Record<string, unknown>)[k])) clean[k] = v;
      }
      if (Object.keys(clean).length) overrides[occDate] = clean as Partial<PlanEvent>;
      else delete overrides[occDate];
      const exceptions = movedTo && !(e.exceptions || []).includes(occDate) ? [...(e.exceptions || []), occDate] : e.exceptions;
      return { ...e, exceptions, occurrenceOverrides: Object.keys(overrides).length ? overrides : undefined };
    }));
    setShowEventModal(false);
    setEditingEvent(null);
    setSelectedItem(null);
    if (googleConnected && calendarSyncEnabled && movedTo && baseEvent?.googleEventId) {
      void syncPlanEventToGoogle({ ...baseEvent, description: baseEvent.description || '' });
    }
  }

  const nowH  = nowFrac();
  const nowPx = (nowH - H_START) * H_PX;

  const timelineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    const viewH = el.clientHeight;
    const target = nowPx - viewH / 2 + H_PX;
    el.scrollTop = Math.max(0, target);
  }, [planView, navDate]);

  return (
    <div className="page-container" style={{ display:'flex', flexDirection:'column', height:'100%', minHeight:0, overflow:'hidden' }}>

      {/* HEADER — Title + Date | Bell + Clock */}
      <WorkspaceHeader title="Planificador" />

      {/* TOOLBAR — View Selector + Nav | Horario + Nuevo Evento */}
      <div className="planner-workspace-toolbar" style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:12, marginBottom:14, flexShrink:0 }}>
        <div className="planner-view-controls" style={{ display:'flex', alignItems:'center', gap:10 }}>
          {/* Segmented view tabs — exclusive */}
          <div className="workspace-segmented planner-view-tabs" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: 3, height: 32, borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line)', opacity: (showScheduleBuilder || showHabits) ? 0.45 : 1, pointerEvents: (showScheduleBuilder || showHabits) ? 'none' : 'auto', transition: 'opacity 160ms' }}>
            {(['week', 'day', 'month', 'year'] as PlanView[]).map(v => {
              const active = planView === v;
              return (
                <button data-ui-control="" key={v} title={VIEW_LABELS[v]} aria-label={VIEW_LABELS[v]} aria-pressed={active} disabled={showScheduleBuilder || showHabits} onClick={() => setPlanView(v)}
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
            <div style={{ flex: showHabits ? '1 1 50%' : 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
              <ScheduleBuilder
                scheduleImageUrl={scheduleImageUrl}
                onSetScheduleImage={setScheduleImageUrl}
                imgInputRef={imgInputRef}
              />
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

          {/* WEEK VIEW */}
          {planView === 'week' && (
            <>
              <div style={{ display:'grid', gridTemplateColumns:`60px repeat(7,1fr)`, borderBottom:'1px solid var(--line-soft)', flexShrink:0 }}>
                <div style={{ borderRight:'1px solid var(--line-soft)' }}/>
                {weekDays.map((d,i) => {
                  const tod = isToday(d);
                  return (
                    <div key={i}
                      onClick={() => { const dIso = format(d, 'yyyy-MM-dd'); const dEvs = getEventsForDate(dIso); const dLinkedIds = new Set(dEvs.map(ev => (ev as PlanEvent).taskId).filter(Boolean)); setSelectedItem({ type: 'day', date: d, events: dEvs, tasks: tasks.filter(t => { if (!t.dueDate) return false; if (dLinkedIds.has(t.id)) return false; return (t.dueDate || '').slice(0, 10) === dIso; }), sessions: getPlannedSessionsForDate(dIso) }); }}
                      style={{ padding:'10px 0', textAlign:'center', cursor:'pointer', borderLeft: i > 0 ? '1px solid var(--line-soft)' : 'none', background:tod?'color-mix(in srgb, var(--accent) 5%, transparent)':'transparent', position:'relative', transition:'background 140ms' }}
                      onMouseEnter={e=>!tod && (e.currentTarget.style.background='var(--surface-1)')}
                      onMouseLeave={e=>!tod && (e.currentTarget.style.background='transparent')}
                    >
                      {tod && <div style={{ position:'absolute', top:0, left:0, right:0, height:2, background:'var(--accent)' }}/>}
                      <div style={{ fontSize:10.5, fontWeight:600, color:tod?'var(--accent)':'var(--ink-3)', fontFamily:'var(--font-mono)', textTransform:'uppercase', letterSpacing:'0.06em' }}>{DAY_LABELS[i]}</div>
                      <div style={{
                        width:28, height:28, borderRadius:7, display:'inline-flex', alignItems:'center', justifyContent:'center', margin: '4px 0',
                        fontSize:14, fontWeight:tod?600:500,
                        background:tod?'var(--accent)':'transparent',
                        color:tod?'#fff':'var(--ink)',
                        fontFamily:'var(--font-mono)',
                      }}>{format(d,'d')}</div>
                      <AllDayBar onSelectEvent={ev => { setOccurrenceDate(format(d,'yyyy-MM-dd')); setSelectedItem({ type: 'event', event: ev }); }} events={getAllDayEventsForDate(format(d,'yyyy-MM-dd'))} plannedSessions={getPlannedSessionsForDate(format(d,'yyyy-MM-dd'))} />
                    </div>
                  );
                })}
              </div>
              <DndContext sensors={planSensors} onDragStart={e => { if (!('dayOfWeek' in (events.find(ev => ev.id === e.active.id) || {} as any))) setActiveDragPlanId(e.active.id as string); }} onDragEnd={handleDragEndPlan}>
              <div ref={timelineRef} className="planner-scroll-body" style={{ flex:1, minHeight:0, overflowY:'auto', overscrollBehavior:'contain', touchAction:'pan-y', paddingBottom:24 }}>
                <div style={{ display:'grid', gridTemplateColumns:`60px repeat(7,1fr)`, minHeight:(H_END-H_START+1)*H_PX }}>
                  <div style={{ borderRight:'1px solid var(--border-soft)' }}>
                    {HOURS.map(h => (
                      <div key={h} style={{ height:H_PX, display:'flex', alignItems:'flex-start', justifyContent:'flex-end', paddingRight:12, paddingTop:6, borderBottom:'1px solid var(--border-soft)' }}>
                        <span style={{ fontSize:10, fontWeight:600, color:'var(--text-muted)', fontFamily:"var(--font-mono)", letterSpacing:'0.04em' }}>
                          {fmtClock(String(h).padStart(2,'0') + ':00', settings?.timeFormat)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {weekDays.map((d,di) => {
                    const iso = format(d,'yyyy-MM-dd');
                    const tod = isToday(d);
                    const timedEvs = getTimedEventsForDate(iso);
                    const schedCls = getClassesForDay(di);
                    const layout = getLayout([...timedEvs, ...schedCls]);
                    const opacity = isOld(iso) ? 0.35 : 1;

                    return (
                      <div key={di} style={{ position:'relative', borderLeft: di > 0 ? '1px solid var(--border-soft)' : 'none', background:tod?'rgba(225,29,72,0.02)':'transparent', opacity }}>
                        {HOURS.map(h => {
                          const slotId = `plan-slot-${di}-${h}`;
                          const isOver = dragOverSlot?.dayIdx===di && dragOverSlot?.hour===h;
                          return (
                            <DroppablePlanSlot key={h} id={slotId}>
                              {({ setNodeRef, isOver: isOverDnd }) => (
                                <div ref={setNodeRef}
                                  onClick={()=>{ setModalDefaults({ date:iso, startTime:fracToTime(h), endTime:fracToTime(h+1) }); setEditingEvent(null); setOccurrenceDate(null); setShowEventModal(true); }}
                                  style={{ height:H_PX, borderBottom:'1px dashed var(--border-soft)', background:isOver||isOverDnd?'rgba(225,29,72,0.08)':'transparent', transition:'background 100ms', cursor:'cell' }}
                                />
                              )}
                            </DroppablePlanSlot>
                          );
                        })}
                        {[...schedCls, ...timedEvs].map(item => {
                          const isClass = 'dayOfWeek' in item;
                          const top = eventTop(item);
                          const hpx = eventHeight(item);
                          const pos = layout.get(item.id) || { left: 0, width: 100 };
                          const itemColor = isClass && item.type === 'break' ? 'var(--text-muted)' : isClass && item.type === 'meal' ? '#f59e0b' : item.color;
                          
                          if (isClass) {
                            return (
                              <div key={item.id}
                                onClick={e => { e.stopPropagation(); setSelectedItem({ type: 'day', date: d, events: timedEvs, tasks: [], sessions: getPlannedSessionsForDate(iso) }); }}
                                style={{
                                  position:'absolute', top, left: `${pos.left}%`, width: `${pos.width}%`, height: hpx,
                                  borderRadius: '4px',
                                  background: `color-mix(in srgb, ${itemColor} 4%, transparent)`,
                                  zIndex: 0, cursor: 'pointer', display:'flex', flexDirection:'column', padding: '4px 8px', overflow: 'hidden',
                                  opacity: 0.55,
                                }}
                              >
                                <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--text-muted)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.title}</span>
                              </div>
                            );
                          }
                          
                          return (
                            <DraggablePlanEvent key={item.id} id={item.id}>
                              {({ attributes, listeners, setNodeRef, isDragging }) => (
                                <div ref={setNodeRef} {...attributes} {...listeners}
                                  onClick={e => { e.stopPropagation(); setOccurrenceDate(iso); setSelectedItem({ type: 'event', event: item as PlanEvent }); }}
                                  style={{
                                    position:'absolute', top, left: `${pos.left}%`, width: `${pos.width}%`, height: hpx,
                                    borderLeft: `3px solid ${itemColor}`,
                                    borderRadius: '4px',
                                    background: `color-mix(in srgb, ${itemColor} 12%, var(--bg-base))`,
                                    boxShadow: `inset 0 1px 0 ${itemColor}10, 0 2px 8px rgba(0,0,0,0.08)`,
                                    zIndex: 3, cursor: isDragging ? 'grabbing' : 'pointer', display:'flex', flexDirection:'column', padding: hpx <= 30 ? '3px 8px' : '6px 10px', overflow: 'hidden',
                                    opacity: isDragging ? 0.4 : 1,
                                    transition: 'opacity 150ms',
                                  }}
                                  onMouseEnter={e=>{ e.currentTarget.style.outline = `1px solid ${itemColor}59`; e.currentTarget.style.outlineOffset = '-1px'; e.currentTarget.style.zIndex='4'; }}
                                  onMouseLeave={e=>{ e.currentTarget.style.outline = 'none'; e.currentTarget.style.zIndex='3'; }}
                                  >
                                  {hpx <= 62 ? (
                                    <div title={item.title} style={{ display:'flex', flexDirection:'column', justifyContent:'center', minWidth:0, height:'100%' }}>
                                      <span style={{ fontSize: hpx <= 30 ? 10 : 11, fontWeight:600, color:itemColor, lineHeight:1.2, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.title}</span>
                                      {hpx > 30 && pos.width > 40 && (
                                        <span style={{ fontFamily:"var(--font-mono)", fontSize:8, fontWeight:700, color:'var(--text-muted)', lineHeight:1.3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:1 }}>{fmtTimeRange(item.startTime, item.endTime, settings?.timeFormat)}</span>
                                      )}
                                    </div>
                                  ) : (
                                  <>
                                  <span title={item.title} style={{ flexShrink:0, fontSize: hpx <= 40 ? 10 : 11, fontWeight: 600, color: itemColor, lineHeight: 1.25, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.title}</span>
                                  {hpx > 40 && pos.width > 35 && (item as PlanEvent).taskId && (() => { const lt = tasks.find(t => t.id === (item as PlanEvent).taskId); return lt ? (
                                    <div style={{ display:'flex', alignItems:'center', gap:3, marginTop:1 }}>
                                      <CheckCircle2 size={9} style={{ color:'var(--text-muted)', flexShrink:0 }} />
                                      <span style={{ fontSize:9, color:'var(--text-muted)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{lt.title}</span>
                                    </div>
                                  ) : null; })()}
                                  <div title={fmtTimeRange(item.startTime, item.endTime, settings?.timeFormat)} style={{ display: 'flex', alignItems:'center', gap:4, marginTop: hpx <= 40 ? 1 : 2, flexShrink:0 }}>
                                    <Clock size={9} style={{ color:'var(--text-muted)', flexShrink:0 }} />
                                    <span style={{ fontSize: hpx <= 40 ? 9 : 10, color:'var(--text-muted)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{fmtTimeRange(item.startTime, item.endTime, settings?.timeFormat)}</span>
                                  </div>
                                  </>
                                  )}
                                </div>
                              )}
                            </DraggablePlanEvent>
                          );
                        })}
                        {(() => {
                          const dayStudy = getStudySessionsForDate(iso).filter(s => isValidDateStr(s.startedAt)).map(s => {
                            const stD = new Date(s.startedAt);
                            const stH = stD.getHours() + stD.getMinutes() / 60 + stD.getSeconds() / 3600;
                            return { id: s.id, kind: 'study' as const, start: stH, end: stH + s.duration / 3600, sTop: (stH - H_START) * H_PX, sH: Math.max((s.duration / 3600) * H_PX, 26), s };
                          });
                          const dayPlanned = getPlannedSessionsForDate(iso).filter(ps => !!ps.startTime && !dayStudy.some(x => x.s.plannedSessionId === ps.id)).map(ps => {
                            const [sh, sm] = (ps.startTime as string).split(':').map(Number);
                            const stH = sh + sm / 60;
                            const sH = Math.max((ps.durationMinutes / 60) * H_PX, 22);
                            const sTop = (stH - H_START) * H_PX;
                            if (sTop < -sH) return null;
                            return { id: `planned-${ps.id}`, kind: 'planned' as const, start: stH, end: stH + ps.durationMinutes / 60, sTop, sH, ps };
                          }).filter((x): x is NonNullable<typeof x> => !!x);
                          const evLinkedIds = new Set(timedEvs.map(e => (e as PlanEvent).taskId).filter(Boolean));
                          const dayTasksTimed = (tasksByDate.get(iso)||[]).filter(t=>!evLinkedIds.has(t.id)).map(t => {
                            const hasT = (t.dueDate as string).includes('T');
                            const hhmm = hasT ? (t.dueDate as string).slice(11, 16) : '';
                            const [th, tm] = (hasT ? hhmm.split(':').map(Number) : [H_START, 0]);
                            if (!isFinite(th) || !isFinite(tm)) return null;
                            const durMin = hasT ? 30 : 60;
                            const stH = th + tm / 60;
                            const sH = Math.max((durMin / 60) * H_PX, 22);
                            const sTop = (stH - H_START) * H_PX;
                            if (sTop < -sH) return null;
                            return { id: `task-${t.id}`, kind: 'task' as const, start: stH, end: stH + durMin / 60, sTop, sH, t, hasT };
                          }).filter((x): x is NonNullable<typeof x> => !!x);
                          const lanes = layoutTimeLanes([...dayStudy, ...dayPlanned, ...dayTasksTimed]);
                          return (
                            <>
                              {dayStudy.map(x => {
                                const b = studyBlock(x.s);
                                const ln = lanes.get(x.id) || { col: 0, cols: 1 };
                                const wPct = 96 / ln.cols;
                                return (
                                  <div key={x.id} title={`${b.label} — ${b.mins} min registrados${b.isPlan ? ' · sesión planificada' : ''}`}
                                    style={{
                                      position:'absolute', top: x.sTop, left: `${2 + ln.col * wPct}%`, width: `${wPct}%`, height: x.sH,
                                      borderRadius: 6, zIndex: 1, pointerEvents: 'none',
                                      background: `linear-gradient(135deg, ${b.color}1c, ${b.color}06)`,
                                      borderLeft: `3px ${b.isPlan ? 'dashed' : 'solid'} ${b.color}99`,
                                      boxShadow: b.isPlan ? `inset 0 0 0 1px ${b.color}33, inset 0 1px 0 rgba(255,255,255,0.04)` : 'inset 0 1px 0 rgba(255,255,255,0.04)',
                                      display:'flex', flexDirection:'column', justifyContent:'center', padding: '4px 9px 4px 10px', overflow: 'hidden',
                                    }}>
                                    <span style={{ fontSize: 11, fontWeight: 800, color: b.color, textTransform: 'uppercase', letterSpacing: '0.03em', fontFamily: 'var(--font-heading)', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {b.label}
                                    </span>
                                    {x.sH > 30 && (
                                      <span style={{ fontSize: 11, fontWeight: 500, color: b.color, opacity: 0.75, fontFamily: "var(--font-mono)", marginTop: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                                        {b.isPlan && (
                                          <span style={{ fontSize: 7.5, fontWeight: 800, letterSpacing: '0.08em', padding: '1px 4px', borderRadius: 4, border: `1px solid ${b.color}55`, color: b.color, opacity: 1, lineHeight: 1 }}>SESIÓN</span>
                                        )}
                                        <Check size={8} strokeWidth={3} style={{ flexShrink: 0 }} /> {b.mins} min registrados
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                              {dayPlanned.map(x => {
                                const ps = x.ps;
                                const ln = lanes.get(x.id) || { col: 0, cols: 1 };
                                const wPct = 96 / ln.cols;
                                const courseInfo = courses.find(c => c.id === ps.courseId);
                                const pCol = courseInfo?.color || '#9CA3AF';
                                const psInt = Math.max(0, Math.min(10, ps.intensity || 0));
                                const done = !!ps.completed;
                                const [sh, sm] = (ps.startTime as string).split(':').map(Number);
                                return (
                                  <div key={`planned-${ps.id}`} title={`${ps.title || 'Sesión'} — ${ps.durationMinutes}m · intensidad ${psInt}/10${done ? ' · completada' : ''}`}
                                    onClick={e => { e.stopPropagation(); setPlanOccurrenceDate(iso); setSelectedItem({ type: 'plansession', session: ps }); }}
                                    style={{
                                      position:'absolute', top: x.sTop, left: `${2 + ln.col * wPct}%`, width: `${wPct}%`, height: x.sH,
                                      borderRadius: 6, zIndex: 2, cursor: 'pointer',
                                      background: `linear-gradient(135deg, ${pCol}16, ${pCol}05)`,
                                      borderLeft: `3px solid ${pCol}66`,
                                      display: 'flex', flexDirection: 'column', alignItems: 'flex-start', padding: '5px 9px',
                                      transition: 'background 150ms ease, outline-color 150ms ease', opacity: done ? 0.72 : 1,
                                    }}
                                    onMouseEnter={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${pCol}22, ${pCol}0a)`; e.currentTarget.style.outline = `1px solid ${pCol}59`; e.currentTarget.style.outlineOffset = '-1px'; }}
                                    onMouseLeave={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${pCol}16, ${pCol}05)`; e.currentTarget.style.outline = 'none'; }}
                                  >
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: pCol, fontFamily: 'var(--font-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                                      {done && <span style={{ color: '#10B981', fontWeight: 800, marginRight: 4 }}>✓</span>}
                                      {ps.title || 'Sesión de estudio'}
                                    </span>
                                    {x.sH > 30 && (
                                      <span style={{ fontSize: 8.5, fontWeight: 500, color: pCol, opacity: 0.75, fontFamily: "var(--font-mono)", overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%', marginTop: 1 }}>
                                        {fmtTimeRange(ps.startTime!, (() => { const m = Math.round(sh * 60 + sm + ps.durationMinutes); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; })(), settings?.timeFormat)} · {ps.durationMinutes}m
                                      </span>
                                    )}
                                    {x.sH > 44 && (
                                      <div style={{ display: 'flex', gap: 1.5, marginTop: 'auto', width: '100%', paddingTop: 2 }}>
                                        {REVIEW_LEVEL_COLORS.map((col, i) => (
                                          <div key={i} style={{ flex: 1, height: 4, borderRadius: 1, background: i < psInt ? col : 'var(--bg-deep)', opacity: i < psInt ? 0.9 : 0.5, boxShadow: i === psInt - 1 ? `0 0 6px ${col}88` : 'none' }} />
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                              {dayTasksTimed.map(x => {
                                const t = x.t;
                                const ln = lanes.get(x.id) || { col: 0, cols: 1 };
                                const wPct = 96 / ln.cols;
                                const col = t.courseColor || '#9CA3AF';
                                const done = t.status === 'completado';
                                const hhmm = (t.dueDate as string).slice(11, 16);
                                return (
                                  <div key={x.id} title={`${t.title} — entrega ${x.hasT ? hhmm : 'sin hora'}`}
                                    onClick={e => { e.stopPropagation(); setSelectedItem({ type: 'task', task: t }); }}
                                    style={{
                                      position:'absolute', top: x.sTop, left: `${2 + ln.col * wPct}%`, width: `${wPct}%`, height: x.sH,
                                      borderRadius: 6, zIndex: 2, cursor: 'pointer',
                                      background: `linear-gradient(135deg, ${col}14, ${col}05)`,
                                      borderLeft: `3px dashed ${col}99`,
                                      display:'flex', flexDirection:'column', justifyContent:'center', padding:'4px 9px', overflow:'hidden',
                                      transition:'background 150ms ease, border-color 150ms ease, box-shadow 150ms ease', opacity: done ? 0.65 : 1,
                                    }}
                                    onMouseEnter={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${col}24, ${col}0e)`; e.currentTarget.style.borderLeft = `3px solid ${col}`; e.currentTarget.style.boxShadow = `inset 0 0 0 1px ${col}2e`; }}
                                    onMouseLeave={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${col}14, ${col}05)`; e.currentTarget.style.borderLeft = `3px dashed ${col}99`; e.currentTarget.style.boxShadow = 'none'; }}
                                  >
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: col, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%', textDecoration: done ? 'line-through' : 'none' }}>
                                      {done && <span style={{ color:'#10B981', fontWeight:800, marginRight:4 }}>✓</span>}
                                      {t.title}
                                    </span>
                                    <span style={{ fontSize: 11, fontWeight: 500, color: col, opacity: 0.75, fontFamily:"var(--font-mono)", marginTop: 1 }}>{x.hasT ? `Entrega ${fmtClock(hhmm, settings?.timeFormat)}` : 'Sin hora · 1 h'}</span>
                                  </div>
                                );
                              })}
                            </>
                          );
                        })()}
                        {tod && nowH>=H_START && nowH<=H_END && (
                          <div style={{ position:'absolute', top:nowPx, left:0, right:0, height:2, background:'var(--accent)', zIndex:10, pointerEvents:'none', boxShadow:'0 0 12px var(--accent-glow)' }}>
                            <div style={{ position:'absolute', left:-4, top:-4, width:10, height:10, borderRadius:'50%', background:'var(--accent)', boxShadow:'0 0 16px var(--accent-glow)' }}/>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <DragOverlay dropAnimation={null}>
                {activeDragPlanId ? (() => {
                  const ev = events.find(e => e.id === activeDragPlanId);
                  if (!ev) return null;
                  return (
                    <div style={{
                      padding: '6px 12px', borderRadius: 6, borderLeft: `3px solid ${ev.color}`,
                      background: `color-mix(in srgb, ${ev.color} 15%, var(--bg-base))`,
                      boxShadow: '0 6px 24px rgba(0,0,0,0.35)',
                      fontSize: 12, fontWeight: 600, color: ev.color,
                      maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {ev.title}
                    </div>
                  );
                })() : null}
              </DragOverlay>
              </DndContext>
            </>
          )}

          {/* DAY VIEW */}
          {planView === 'day' && (
            <>
              <div style={{ padding:'20px 28px', borderBottom:'1px solid var(--border-soft)', flexShrink:0, background:'transparent' }}>
                <div style={{ fontSize:24, fontWeight:300, color:isToday(navDate)?'var(--accent)':'var(--text-primary)', fontFamily:'var(--font-primary)', textTransform:'capitalize', display: 'flex', alignItems: 'center', gap: 12 }}>
                  {format(navDate,"EEEE d 'de' MMMM yyyy",{locale:es as any})}
                  {isToday(navDate) && <span style={{ fontSize:10, fontWeight:700, color:'var(--accent)', background:'var(--accent-glow)', padding:'4px 12px', borderRadius:20 }}>HOY</span>}
                </div>
                <div style={{ marginTop:16, display:'flex', flexWrap:'wrap', gap:8 }}>
                  {getAllDayEventsForDate(format(navDate,'yyyy-MM-dd')).map(ev => (
                    <span key={ev.id} onClick={()=>{ setOccurrenceDate(format(navDate,'yyyy-MM-dd')); setSelectedItem({ type: 'event', event: ev }); }} style={{ fontSize:12, fontWeight:600, padding:'6px 16px', borderRadius:10, background:`${ev.color}15`, border:`1px solid ${ev.color}30`, color:ev.color, cursor:'pointer' }}>{ev.title}</span>
                  ))}
                </div>
              </div>
              <div ref={timelineRef} className="planner-scroll-body" style={{ flex:1, minHeight:0, overflowY:'auto', overscrollBehavior:'contain', touchAction:'pan-y', paddingBottom:24 }}>
                <div style={{ display:'grid', gridTemplateColumns:'80px 1fr', minHeight:(H_END-H_START+1)*H_PX }}>
                  <div style={{ borderRight:'1px solid var(--border-soft)', background: 'color-mix(in srgb, var(--bg-elevated) 40%, transparent)' }}>
                    {HOURS.map(h=>(
                      <div key={h} style={{ height:H_PX, display:'flex', alignItems:'flex-start', justifyContent:'flex-end', paddingRight:12, paddingTop:6, borderBottom:'1px solid var(--border-soft)' }}>
                        <span style={{ fontSize:11, fontWeight:600, color:'var(--text-muted)', fontFamily:"var(--font-mono)" }}>{fmtClock(String(h).padStart(2,'0') + ':00', settings?.timeFormat)}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ position:'relative' }}>
                    {HOURS.map(h=>(
                      <div key={h}
                        onClick={()=>{ setModalDefaults({ date:format(navDate,'yyyy-MM-dd'), startTime:fracToTime(h), endTime:fracToTime(h+1) }); setEditingEvent(null); setOccurrenceDate(null); setShowEventModal(true); }}
                        style={{ height:H_PX, borderBottom:'1px dashed var(--border-soft)', cursor:'cell' }}/>
                    ))}
                    {(()=>{
                      const timedEvs = getTimedEventsForDate(format(navDate,'yyyy-MM-dd'));
                      const schedCls = getClassesForDay((navDate.getDay()+6)%7);
                      const layout = getLayout([...timedEvs, ...schedCls]);
                      
                      return [...schedCls, ...timedEvs].map(item => {
                        const isClass = 'dayOfWeek' in item;
                        const top=eventTop(item), hpx=eventHeight(item);
                        const pos = layout.get(item.id) || { left: 0, width: 100 };
                        return (
                          <div key={item.id} onClick={e=>{e.stopPropagation(); if (!isClass) { setOccurrenceDate(format(navDate,'yyyy-MM-dd')); setSelectedItem({ type: 'event', event: item as PlanEvent }); }}} 
                            style={{ 
                              position:'absolute', top, left:`${pos.left}%`, width:`${pos.width}%`, height:hpx, 
                              borderLeft: isClass ? 'none' : `3px solid ${item.color}`,
                              background: isClass ? `color-mix(in srgb, ${item.color} 3%, transparent)` : `color-mix(in srgb, ${item.color} 18%, var(--bg-base))`, 
                              zIndex: isClass ? 0 : 3, cursor: isClass ? 'default' : 'pointer', display:'flex', flexDirection:'column', padding: isClass ? '4px 10px' : (hpx <= 34 ? '3px 10px' : '12px 16px'), overflow:'hidden',
                              opacity: isClass ? 0.5 : 1,
                              pointerEvents: isClass ? 'none' : 'auto',
                              borderRight: isClass ? 'none' : '1px solid var(--border-soft)', borderTop: isClass ? 'none' : '1px solid var(--border-soft)', borderBottom: isClass ? 'none' : '1px solid var(--border-soft)',
                              transition: 'filter 150ms'
                            }}
                            onMouseEnter={e => !isClass && (e.currentTarget.style.filter = 'brightness(1.2)')}
                            onMouseLeave={e => !isClass && (e.currentTarget.style.filter = 'none')}
                          >
                             {!isClass && hpx <= 62 ? (
                               <div title={item.title} style={{ display:'flex', flexDirection:'column', justifyContent:'center', minWidth:0, height:'100%' }}>
                                 <span style={{ fontSize: hpx <= 30 ? 11 : 12, fontWeight:600, color:item.color, lineHeight:1.25, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.title}</span>
                                 {hpx > 30 && pos.width > 40 && (
                                   <span style={{ fontFamily:"var(--font-mono)", fontSize:8, fontWeight:700, color:'var(--text-muted)', lineHeight:1.3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:1 }}>{fmtTimeRange(item.startTime, item.endTime, settings?.timeFormat)}</span>
                                 )}
                               </div>
                             ) : (
                             <>
                             <div title={item.title} style={{ fontSize: isClass ? 11 : (hpx <= 34 ? 13 : 15), fontWeight: isClass ? 500 : 600, color: isClass ? 'var(--text-muted)' : item.color, lineHeight: 1.3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', flexShrink:0 }}>{item.title}</div>
                             {!isClass && <div title={fmtTimeRange(item.startTime, item.endTime, settings?.timeFormat)} style={{ fontSize: hpx <= 34 ? 11 : 12, color:'var(--text-muted)', marginTop: hpx <= 34 ? 1 : 4, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', flexShrink:0 }}>{fmtTimeRange(item.startTime, item.endTime, settings?.timeFormat)}</div>}
                             {!isClass && hpx > 40 && (item as PlanEvent).taskId && (() => { const lt = tasks.find(t => t.id === (item as PlanEvent).taskId); return lt ? (
                               <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:6, padding:'4px 8px', borderRadius:6, background:`${lt.courseColor||'var(--text-muted)'}10`, borderLeft:`2px solid ${lt.courseColor||'var(--text-muted)'}` }}>
                                 <CheckCircle2 size={10} style={{ color: lt.courseColor||'var(--text-muted)', flexShrink:0 }} />
                                 <span style={{ fontSize:11, color: lt.courseColor||'var(--text-secondary)', fontWeight:500, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{lt.title}</span>
                               </div>
                             ) : null; })()}
                             {!isClass && (item as PlanEvent).description && <div style={{ fontSize:13, color:'var(--text-secondary)', marginTop:8, overflow:'hidden', textOverflow:'ellipsis', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>{(item as PlanEvent).description}</div>}
                             </>
                             )}
                          </div>
                        );
                      });
                    })()}
                    {(() => {
                      const isoD = format(navDate, 'yyyy-MM-dd');
                      const dayStudy = getStudySessionsForDate(isoD).filter(s => isValidDateStr(s.startedAt)).map(s => {
                        const stD = new Date(s.startedAt);
                        const stH = stD.getHours() + stD.getMinutes() / 60 + stD.getSeconds() / 3600;
                        return { id: s.id, kind: 'study' as const, start: stH, end: stH + s.duration / 3600, sTop: (stH - H_START) * H_PX, sH: Math.max((s.duration / 3600) * H_PX, 28), s };
                      });
                      const dayPlanned = getPlannedSessionsForDate(isoD).filter(ps => !!ps.startTime && !dayStudy.some(x => x.s.plannedSessionId === ps.id)).map(ps => {
                        const [sh, sm] = (ps.startTime as string).split(':').map(Number);
                        const stH = sh + sm / 60;
                        const sH = Math.max((ps.durationMinutes / 60) * H_PX, 22);
                        const sTop = (stH - H_START) * H_PX;
                        if (sTop < -sH) return null;
                        return { id: `planned-${ps.id}`, kind: 'planned' as const, start: stH, end: stH + ps.durationMinutes / 60, sTop, sH, ps };
                      }).filter((x): x is NonNullable<typeof x> => !!x);
                      const evLinkedIds2 = new Set(getTimedEventsForDate(isoD).map(e => (e as PlanEvent).taskId).filter(Boolean));
                      const dayTasksTimed = (tasksByDate.get(isoD)||[]).filter(t=>!evLinkedIds2.has(t.id)).map(t => {
                        const hasT = (t.dueDate as string).includes('T');
                        const hhmm = hasT ? (t.dueDate as string).slice(11, 16) : '';
                        const [th, tm] = (hasT ? hhmm.split(':').map(Number) : [H_START, 0]);
                        if (!isFinite(th) || !isFinite(tm)) return null;
                        const durMin = hasT ? 30 : 60;
                        const stH = th + tm / 60;
                        const sH = Math.max((durMin / 60) * H_PX, 22);
                        const sTop = (stH - H_START) * H_PX;
                        if (sTop < -sH) return null;
                        return { id: `task-${t.id}`, kind: 'task' as const, start: stH, end: stH + durMin / 60, sTop, sH, t, hasT };
                      }).filter((x): x is NonNullable<typeof x> => !!x);
                      const lanes = layoutTimeLanes([...dayStudy, ...dayPlanned, ...dayTasksTimed]);
                      return (
                        <>
                      {dayStudy.map(x => {
                        const b = studyBlock(x.s);
                        const ln = lanes.get(x.id) || { col: 0, cols: 1 };
                        const wPct = 95 / ln.cols;
                        return (
                          <div key={x.id} title={`${b.label} — ${b.mins} min registrados${b.isPlan ? ' · sesión planificada' : ''}`}
                            style={{
                              position:'absolute', top: x.sTop, left: `${2.5 + ln.col * wPct}%`, width: `${wPct}%`, height: x.sH,
                              borderRadius: 6, zIndex: 1, pointerEvents: 'none',
                              background: `linear-gradient(135deg, ${b.color}1c, ${b.color}06)`,
                              borderLeft: `3px ${b.isPlan ? 'dashed' : 'solid'} ${b.color}99`,
                              boxShadow: b.isPlan ? `inset 0 0 0 1px ${b.color}33, inset 0 1px 0 rgba(255,255,255,0.04)` : 'inset 0 1px 0 rgba(255,255,255,0.04)',
                              display:'flex', flexDirection:'column', justifyContent:'center', padding: '5px 11px', overflow:'hidden',
                            }}>
                            <span style={{ fontSize: 13, fontWeight: 800, color: b.color, textTransform: 'uppercase', letterSpacing: '0.03em', fontFamily: 'var(--font-heading)', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {b.label}
                            </span>
                            {x.sH > 32 && (
                              <span style={{ fontSize: 9.5, fontWeight: 600, color: b.color, opacity: 0.75, fontFamily: "var(--font-mono)", marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                                {b.isPlan && (
                                  <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.08em', padding: '1px 5px', borderRadius: 4, border: `1px solid ${b.color}55`, color: b.color, opacity: 1, lineHeight: 1 }}>SESIÓN</span>
                                )}
                                <Check size={9} strokeWidth={3} style={{ flexShrink: 0 }} /> {b.mins} min registrados
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {dayPlanned.map(x => {
                        const ps = x.ps;
                        const ln = lanes.get(x.id) || { col: 0, cols: 1 };
                        const wPct = 95 / ln.cols;
                        const courseInfo = courses.find(c => c.id === ps.courseId);
                        const pCol = courseInfo?.color || '#9CA3AF';
                        const psInt = Math.max(0, Math.min(10, ps.intensity || 0));
                        const done = !!ps.completed;
                        const [sh, sm] = (ps.startTime as string).split(':').map(Number);
                        return (
                          <div key={`planned-${ps.id}`} title={`${ps.title || 'Sesión'} — ${ps.durationMinutes}m · intensidad ${psInt}/10${done ? ' · completada' : ''}`}
                            onClick={e => { e.stopPropagation(); setPlanOccurrenceDate(isoD); setSelectedItem({ type: 'plansession', session: ps }); }}
                            style={{
                              position:'absolute', top: x.sTop, left: `${2.5 + ln.col * wPct}%`, width: `${wPct}%`, height: x.sH,
                              borderRadius: 6, zIndex: 2, cursor: 'pointer',
                              background: `linear-gradient(135deg, ${pCol}18, ${pCol}06)`,
                              borderLeft: `3px solid ${pCol}66`,
                              display: 'flex', flexDirection: 'column', alignItems: 'flex-start', padding: '6px 11px',
                              transition: 'background 150ms ease, outline-color 150ms ease', opacity: done ? 0.72 : 1,
                            }}
                            onMouseEnter={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${pCol}26, ${pCol}0c)`; e.currentTarget.style.outline = `1px solid ${pCol}59`; e.currentTarget.style.outlineOffset = '-1px'; }}
                            onMouseLeave={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${pCol}18, ${pCol}06)`; e.currentTarget.style.outline = 'none'; }}
                          >
                            <span style={{ fontSize: 12, fontWeight: 700, color: pCol, fontFamily: 'var(--font-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                              {done && <span style={{ color: '#10B981', fontWeight: 800, marginRight: 4 }}>✓</span>}
                              {ps.title || 'Sesión de estudio'}
                            </span>
                            {x.sH > 34 && (
                              <span style={{ fontSize: 10, fontWeight: 500, color: pCol, opacity: 0.75, fontFamily: "var(--font-mono)", marginTop: 1 }}>
                                {fmtTimeRange(ps.startTime!, (() => { const m = Math.round(sh * 60 + sm + ps.durationMinutes); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; })(), settings?.timeFormat)} · {ps.durationMinutes}m
                              </span>
                            )}
                            {x.sH > 48 && (
                              <div style={{ display: 'flex', gap: 1.5, marginTop: 'auto', width: '100%', paddingTop: 3 }}>
                                {REVIEW_LEVEL_COLORS.map((col, i) => (
                                  <div key={i} style={{ flex: 1, height: 5, borderRadius: 1, background: i < psInt ? col : 'var(--bg-deep)', opacity: i < psInt ? 0.9 : 0.5, boxShadow: i === psInt - 1 ? `0 0 6px ${col}88` : 'none' }} />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {dayTasksTimed.map(x => {
                        const t = x.t;
                        const ln = lanes.get(x.id) || { col: 0, cols: 1 };
                        const wPct = 95 / ln.cols;
                        const col = t.courseColor || '#9CA3AF';
                        const done = t.status === 'completado';
                        const hhmm = (t.dueDate as string).slice(11, 16);
                        return (
                          <div key={x.id} title={`${t.title} — entrega ${x.hasT ? hhmm : 'sin hora'}`}
                            onClick={e => { e.stopPropagation(); setSelectedItem({ type: 'task', task: t }); }}
                            style={{
                              position:'absolute', top: x.sTop, left: `${2.5 + ln.col * wPct}%`, width: `${wPct}%`, height: x.sH,
                              borderRadius: 6, zIndex: 2, cursor: 'pointer',
                              background: `linear-gradient(135deg, ${col}14, ${col}05)`,
                              borderLeft: `3px dashed ${col}99`,
                              display:'flex', flexDirection:'column', justifyContent:'center', padding:'5px 11px', overflow:'hidden',
                              transition:'background 150ms ease, border-color 150ms ease, box-shadow 150ms ease', opacity: done ? 0.65 : 1,
                            }}
                            onMouseEnter={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${col}24, ${col}0e)`; e.currentTarget.style.borderLeft = `3px solid ${col}`; e.currentTarget.style.boxShadow = `inset 0 0 0 1px ${col}2e`; }}
                            onMouseLeave={e => { e.currentTarget.style.background = `linear-gradient(135deg, ${col}14, ${col}05)`; e.currentTarget.style.borderLeft = `3px dashed ${col}99`; e.currentTarget.style.boxShadow = 'none'; }}
                          >
                            <span style={{ fontSize: 12, fontWeight: 700, color: col, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%', textDecoration: done ? 'line-through' : 'none' }}>
                              {done && <span style={{ color:'#10B981', fontWeight:800, marginRight:4 }}>✓</span>}
                              {t.title}
                            </span>
                            <span style={{ fontSize: 9.5, fontWeight: 600, color: col, opacity: 0.75, fontFamily:"var(--font-mono)", marginTop: 1 }}>{x.hasT ? `Entrega ${fmtClock(hhmm, settings?.timeFormat)}` : 'Sin hora · 1 h'}</span>
                          </div>
                        );
                      })}
                    {isToday(navDate) && nowH>=H_START && nowH<=H_END && (
                      <div style={{ position:'absolute', top:nowPx, left:0, right:0, height:2, background:'var(--accent)', zIndex:10, pointerEvents:'none', boxShadow:'0 0 16px var(--accent-glow)' }}>
                        <div style={{ position:'absolute', left:-4, top:-4, width:10, height:10, borderRadius:'50%', background:'var(--accent)', boxShadow:'0 0 20px var(--accent-glow)' }}/>
                      </div>
                    )}
                        </>
                      );
                    })()}

                  </div>
                </div>
              </div>
            </>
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
                      const dayEvs = [...getAllDayEventsForDate(iso), ...getTimedEventsForDate(iso)];
                      const linkedTaskIds = new Set(dayEvs.map(ev => (ev as PlanEvent).taskId).filter(Boolean));
                      const dayTasks = (tasksByDate.get(iso) || []).filter(t => !linkedTaskIds.has(t.id));
                      const daySessions = getPlannedSessionsForDate(iso);
                      const maxChips = 3;
                      const shownSessions = daySessions.slice(0, maxChips);
                      const shownEvents = dayEvs.slice(0, Math.max(0, maxChips - shownSessions.length));
                      const shownTasks = dayTasks.slice(0, Math.max(0, maxChips - shownSessions.length - shownEvents.length));
                      const totalCount = daySessions.length + dayEvs.length + dayTasks.length;
                      const hiddenItems = totalCount - shownSessions.length - shownEvents.length - shownTasks.length;
                      const pastDay = isOld(iso) && !tod;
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
                          onClick={() => { setSelectedItem({ type: 'day', date: day, events: dayEvs, tasks: dayTasks, sessions: daySessions }); }}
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
                                  onClick={event => { event.stopPropagation(); setOccurrenceDate(iso); setSelectedItem({ type: 'event', event: ev }); }}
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
                                onClick={(e) => { e.stopPropagation(); if (inc) setSelectedItem({ type: 'day', date: day, events: dayEvs2, tasks: dayTasks2, sessions: getPlannedSessionsForDate(iso) }); }}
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
        onSelectEvent={(ev) => setSelectedItem({ type: 'event', event: ev })}
        onEditEvent={(ev) => { setEditingEvent(ev); setShowEventModal(true); setSelectedItem(null); }}
        onDeleteEvent={(id) => { deleteEvent(id); }}
        onViewTask={(id) => { setSelectedItem(null); setFocusedTaskId(id); setNavigateTo('tareas'); }}
        onAddEvent={(date) => { setModalDefaults({ date: format(date, 'yyyy-MM-dd') }); setEditingEvent(null); setShowEventModal(true); setSelectedItem(null); }}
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
          onSaveOne={saveOneEvent}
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
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2.5, background: `linear-gradient(90deg, ${courseColor}, color-mix(in srgb, ${courseColor} 32%, transparent), transparent)`, pointerEvents: 'none' }} />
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

      <input ref={imgInputRef} type="file" accept="image/*" style={{ display:'none' }}
        onChange={e=>{ const f=e.target.files?.[0]; if(f){const url=URL.createObjectURL(f);setScheduleImageUrl(url);} }}/>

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

function DraggablePlanEvent({ id, children }: { id: string; children: (props: { attributes: any; listeners: any; setNodeRef: any; isDragging: boolean }) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  return <>{children({ attributes, listeners, setNodeRef, isDragging })}</>;
}

function DroppablePlanSlot({ id, children }: { id: string; children: (props: { setNodeRef: any; isOver: boolean }) => React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <>{children({ setNodeRef, isOver })}</>;
}

function AllDayBar({ events, plannedSessions, onSelectEvent }: { onSelectEvent: (event: PlanEvent) => void; events: PlanEvent[]; plannedSessions?: { id: string; title: string; durationMinutes: number; type: string; courseId?: string; startTime?: string }[] }) {
  const ps = (plannedSessions || []).filter(s => !s.startTime);
  if (!events.length && !ps.length) return <div style={{ minHeight:8 }}/>;
  return (
    <div style={{ display:'flex', flexWrap:'wrap', gap:4, padding:'4px 8px', justifyContent:'center', flexDirection: 'column', alignItems: 'center' }}>
      {events.map(ev=>(
        <button data-ui-control="" type="button" key={ev.id} onClick={e => { e.stopPropagation(); onSelectEvent(ev); }} title={ev.title} style={{ cursor:'pointer', border:'none', textAlign:'left', fontSize:11, padding:'4px 6px', borderRadius:4, background:`${ev.color}15`, borderLeft:`2px solid ${ev.color}`, color:ev.color, maxWidth:80, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', fontWeight:600 }}>{ev.title}</button>
      ))}
      {ps.slice(0, 4).map(s => (
        <div key={s.id} style={{ fontSize: 8, padding: '1px 5px', borderRadius: 3, background: 'rgba(139,92,246,0.08)', borderLeft: '2px solid rgba(139,92,246,0.3)', color: 'rgba(139,92,246,0.7)', maxWidth: 80, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}>
          {s.title || s.type}
        </div>
      ))}
      {ps.length > 4 && <div style={{ fontSize: 8, color: 'rgba(139,92,246,0.5)', fontWeight: 500 }}>+{ps.length - 4}</div>}
    </div>
  );
}
