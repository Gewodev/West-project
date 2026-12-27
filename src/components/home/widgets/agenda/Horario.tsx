import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { addDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { get as idbGet } from 'idb-keyval';
import {
  DEFAULT_TEMPORALITIES,
  SCHEDULE_IMAGE_CHANGE_EVENT,
  resolveFreeTimeTemporality,
  setActiveScheduleProfile,
} from '../../../../lib/scheduleProfiles';
import { openScheduleEditor } from '../../../../lib/scheduleShortcut';
import { fmtClock, useAppSlice } from '../../../../store/AppContext';
import { Button, IconButton } from '../../../ui/kit';
import WestSelect from '../../../ui/WestSelect';
import { useAgenda, useDaySchedule, type AgendaSlot } from '../../data/agenda';
import { useToday } from '../../data/clock';
import { dayKey, durationText, parseMinutes } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { occurrences } from './occurrences';
import { tone, useCardSize, useTimeFormat } from './shared';

type Mode = 'solo' | 'row' | 'split' | 'stack';
type Entry = { id: string; kind: 'gap' | 'now'; text: string } | { id: string; kind: 'slot'; slot: AgendaSlot; past?: boolean };
interface DayStart { title: string; start: string; color: string }
const SLOT = 44, GAP = 26;

const freeText = (minutes: number) => `${durationText(minutes)} ${minutes === 60 || minutes === 1 ? 'libre' : 'libres'}`;

function modeFor(width: number, height: number): Mode {
  if (height < 140) return width < 520 ? 'solo' : 'row';
  if (width < 420) return 'stack';
  return height < 200 ? 'row' : 'split';
}

/** What is left of the day, with the free time between blocks and after them. */
function timeline(slots: AgendaSlot[], current: AgendaSlot | undefined, minute: number, clock: (time: string) => string): Entry[] {
  const entries: Entry[] = [];
  let last = current;
  for (const slot of slots) {
    if (slot === current || slot.endMin <= minute) continue;
    const gap = last ? slot.startMin - last.endMin : 0;
    if (gap >= 15) entries.push({ kind: 'gap', id: `gap-${slot.id}`, text: freeText(gap) });
    entries.push({ kind: 'slot', id: slot.id, slot });
    if (!last || slot.endMin > last.endMin) last = slot;
  }
  if (last) entries.push({ kind: 'gap', id: 'end', text: `Libre desde las ${clock(last.end)}` });
  return entries;
}

/** Entries that fit whole in `room`. A gap is only left at the end when it closes the day. */
function fitEntries(entries: Entry[], room: number, slotSize = SLOT, gapSize = GAP) {
  let used = 0, count = 0, size = 0;
  for (const [index, entry] of entries.entries()) {
    used += entry.kind === 'slot' ? slotSize : gapSize;
    if (used > room) break;
    if (entry.kind === 'slot' || index === entries.length - 1) { count = index + 1; size = used; }
  }
  return { shown: entries.slice(0, count), left: room - size };
}

/** Pictures of a timetable saved in the planner. Only read when the day has no blocks. */
function useSavedImages(enabled: boolean): boolean {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const check = async () => {
      let images: unknown = await idbGet('owa_sched_images_v3').catch(() => null);
      if (!Array.isArray(images) || !images.length) {
        try { images = JSON.parse(localStorage.getItem('owa_sched_images_v3') || localStorage.getItem('owa_sched_images_v2') || '[]'); } catch { images = []; }
      }
      if (alive) setSaved(Array.isArray(images) && images.length > 0);
    };
    void check();
    window.addEventListener(SCHEDULE_IMAGE_CHANGE_EVENT, check);
    return () => { alive = false; window.removeEventListener(SCHEDULE_IMAGE_CHANGE_EVENT, check); };
  }, [enabled]);
  return enabled && saved;
}

function useTomorrow(): DayStart[] {
  const { profile, events } = useAgenda();
  const { courses = [] } = useAppSlice(['courses']);
  const today = useToday();
  return useMemo(() => {
    const date = addDays(parseISO(today), 1), weekday = (date.getDay() + 6) % 7;
    return [
      ...(profile?.blocks ?? []).filter(block => block.day === weekday)
        .map(block => ({ title: block.title, start: block.startTime, color: courses.find(course => course.id === block.courseId)?.color || block.color })),
      ...occurrences(events, dayKey(date), dayKey(date)).filter(event => event.startTime && !event.allDay)
        .map(event => ({ title: event.title, start: event.startTime!, color: event.color })),
    ].sort((a, b) => parseMinutes(a.start) - parseMinutes(b.start));
  }, [profile, events, courses, today]);
}

export const Horario = memo(function Horario(_: WidgetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useCardSize(ref);
  const { setNavigateTo, setFocusedEventId, navigateToCourse } = useAppSlice(['setNavigateTo', 'setFocusedEventId', 'navigateToCourse']);
  const { schedule } = useAgenda();
  const { slots, profile, minute, current, next } = useDaySchedule();
  const timeFormat = useTimeFormat();
  const today = useToday();
  const tomorrow = useTomorrow();
  const hasAnyBlocks = schedule.profiles.some(item => item.blocks.length > 0);
  const savedImages = useSavedImages(!slots.length && !hasAnyBlocks);

  const mode = modeFor(width, height);
  const over = !current && !next;
  const tight = mode === 'solo' || (mode === 'stack' && height < 200);
  const showTomorrow = tomorrow.length > 0 && (over ? height >= 240 : mode === 'split' && width >= 900);
  const several = schedule.profiles.length > 1;
  const openSchedule = () => openScheduleEditor(setNavigateTo);
  const openSlot = (slot: AgendaSlot) => {
    if (slot.courseId) navigateToCourse(slot.courseId);
    else if (slot.kind === 'class') openSchedule();
    else { setFocusedEventId(slot.id.replace(/^pl-/, '')); setNavigateTo('planificacion'); }
  };
  const clock = (time: string) => fmtClock(time, timeFormat);
  const entries = timeline(slots, current, minute, clock);

  const tools = (
    <span className="wa-tools">
      {several && (
        <WestSelect compact ariaLabel="Seleccionar horario activo" value={schedule.activeProfileId} className="wa-profile"
          options={schedule.profiles.map(item => ({ value: item.id, label: item.name }))} onChange={setActiveScheduleProfile} />
      )}
      <IconButton label="Ver horario completo" size={28} onClick={openSchedule}><ArrowUpRight size={15} aria-hidden="true" /></IconButton>
    </span>
  );

  const free = resolveFreeTimeTemporality(profile, new Date());
  // The default messages repeat the period before the dot.
  const message = Object.values(DEFAULT_TEMPORALITIES).includes(free.message) ? free.message.split(' · ').pop() : free.message;

  let hero: ReactNode;
  if (current) {
    const left = current.endMin - minute;
    hero = (
      <button type="button" key={current.id} className="wa-now west-home-schedule-slot unstyled-btn" data-live="true" data-cover={current.coverImage ? '' : undefined}
        style={{ '--fill': current.color, '--cover': current.coverImage && `url(${JSON.stringify(current.coverImage)})` } as CSSProperties}
        title={current.title} onClick={() => openSlot(current)}>
        <span className="wa-now-meta west-home-schedule-meta"><span>En curso</span><time>{clock(current.start)} – {clock(current.end)}</time>
          {current.kind !== 'event' && current.sub && <span className="wa-now-room">{current.sub}</span>}
        </span>
        <strong>{current.title}</strong>
        <small className="wa-now-left">Quedan <b>{durationText(left)}</b></small>
        <progress aria-label="Progreso del bloque en curso" value={minute - current.startMin} max={current.endMin - current.startMin} />
      </button>
    );
  } else if (next) {
    hero = (
      <div className="wa-free" key="free">
        <span>Libre hasta las {clock(next.start)}</span>
        <b className="wh-num">{durationText(next.startMin - minute)}</b>
        {height >= 240 && <p>{message}</p>}
      </div>
    );
  } else {
    const nothingYet = !slots.length && !schedule.profiles.some(item => item.blocks.length > 0);
    hero = (
      <div className="wa-free wa-over" key="over" data-cover={free.coverImage ? '' : undefined} style={{ '--cover': free.coverImage && `url(${JSON.stringify(free.coverImage)})` } as CSSProperties}>
        <strong>{free.period}</strong>
        <p>{savedImages ? 'Tienes horarios guardados como imagen.' : nothingYet ? 'Crea tu horario y aquí verás qué te toca y cuánto falta.' : message}</p>
        {savedImages || nothingYet
          ? <Button size="sm" onClick={openSchedule}>{savedImages ? 'Ver horario' : 'Crear horario'}</Button>
          : !showTomorrow && tomorrow[0] && <p>Mañana empiezas a las {clock(tomorrow[0].start)} con {tomorrow[0].title}</p>}
      </div>
    );
  }

  // Room for the list, from the card size and the fixed sizes in agenda.css.
  const plain = height > 0 && height < 140;
  const room = { width: Math.max(0, width - 36), height: Math.max(0, height - 74) };
  let shown: Entry[] = [];
  if (over) shown = [];
  else if (tight) shown = entries.filter(entry => entry.kind === 'slot').slice(0, 1);
  else if (mode === 'row') shown = fitEntries(entries, room.width - 24 - Math.max(250, (room.width - 24) * .34) - (plain ? several ? 170 : 40 : 0), 150, 80).shown;
  else {
    const source = mode === 'stack' ? entries.filter(entry => entry.kind === 'slot') : entries;
    const fit = mode === 'stack'
      ? fitEntries(source, room.height - (current ? 116 : 92), 38, 22)
      : fitEntries(source, room.height);
    shown = fit.shown;
    // With room to spare, the finished blocks go above a line that marks the current time.
    const past = slots.filter(slot => slot.endMin <= minute);
    const fits = shown.length === entries.length ? Math.floor((fit.left - GAP) / SLOT) : 0;
    if (mode === 'split' && past.length && fits > 0) {
      shown = [
        ...past.slice(-fits).map((slot): Entry => ({ kind: 'slot', id: slot.id, slot, past: true })),
        { kind: 'now', id: 'now', text: clock(format(new Date(), 'HH:mm')) },
        ...shown,
      ];
    }
  }
  
  const status = (slot: AgendaSlot) => (slot.endMin <= minute ? 'Terminado' : slot === next ? 'Siguiente' : slot.startMin <= minute ? 'También en curso' : 'Después');
  const detail = (slot: AgendaSlot) => {
    if (slot.endMin <= minute) return 'Terminado';
    if (slot.startMin <= minute) return `Quedan ${durationText(slot.endMin - minute)}`;
    if (slot === next && current) return `En ${durationText(slot.startMin - minute)}`;
    return slot.kind === 'class' && slot.sub ? slot.sub : durationText(slot.endMin - slot.startMin);
  };
  const list = shown.length > 0 && (
    <ol className="wa-line" aria-label="Tu día">
      {shown.map(entry => entry.kind !== 'slot'
        ? <li key={entry.id} className={entry.kind === 'now' ? 'wa-now-line' : 'wa-gap'}>{entry.text}</li>
        : (
          <li key={entry.id} style={tone(entry.slot.color)}>
            <button type="button" className="wa-slot unstyled-btn" data-past={entry.past || undefined} title={entry.slot.title} onClick={() => openSlot(entry.slot)}
              aria-label={`${status(entry.slot)}, ${clock(entry.slot.start)} a ${clock(entry.slot.end)}: ${entry.slot.title}`}>
              <time><b>{clock(entry.slot.start)}</b><span>{clock(entry.slot.end)}</span></time>
              <span className="wa-slot-text"><b>{entry.slot.title}</b><small>{detail(entry.slot)}</small></span>
            </button>
          </li>
        ))}
    </ol>
  );

  return (
    <WidgetCard title="Horario de hoy" plain={plain} className={`wa-day wa-day-${mode} ${plain ? 'wa-day-low' : ''} ${over ? 'wa-day-over' : tight ? 'wa-day-tight' : ''}`} fill={mode === 'solo' && current ? current.color : undefined}
      aside={<><time dateTime={today}>{format(parseISO(today), 'EEE d MMM', { locale: es }).replace(/\./g, '')}</time>{tools}</>}>
      <div ref={ref} className="wa-day-body">
        {hero}
        {list}
        {showTomorrow && (
          <section className="wa-tomorrow" aria-label="Mañana">
            <h4>Mañana</h4>
            <ul>
              {tomorrow.slice(0, Math.max(1, Math.floor((room.height - (over && mode === 'stack' ? 110 : 24)) / 30))).map(block => (
                <li key={block.start + block.title} style={tone(block.color)}><time>{clock(block.start)}</time><i className="wh-dot" /><span title={block.title}>{block.title}</span></li>
              ))}
            </ul>
          </section>
        )}
        {plain && tools}
      </div>
    </WidgetCard>
  );
});
