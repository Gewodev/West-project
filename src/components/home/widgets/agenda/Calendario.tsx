import { memo, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { addDays, addMonths, format, parseISO, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { fmtClock, useAppSlice } from '../../../../store/AppContext';
import { useAgenda } from '../../data/agenda';
import { useToday } from '../../data/clock';
import { capitalize, dayKey } from '../../data/format';
import { IconButton } from '../../../ui/kit';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { occurrences } from './occurrences';
import { courseName, dueDay, tone, usePendingTasks, useTimeFormat } from './shared';

interface Item { key: string; id: string; kind: 'task' | 'event'; title: string; color: string; note: string }
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export const Calendario = memo(function Calendario({ w, h }: WidgetProps) {
  const { setNavigateTo, setFocusedTaskId, setFocusedEventId } = useAppSlice(['setNavigateTo', 'setFocusedTaskId', 'setFocusedEventId']);
  const { events } = useAgenda();
  const tasks = usePendingTasks();
  const today = useToday();
  const timeFormat = useTimeFormat();
  const [picked, setPicked] = useState<string | null>(null);
  const [shown, setShown] = useState<{ month: string; from: number } | null>(null);
  const selected = picked ?? today;
  const month = shown?.month ?? today.slice(0, 7);

  const cells = useMemo(() => {
    const first = startOfMonth(parseISO(`${month}-01`));
    const start = addDays(first, -((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, index) => dayKey(addDays(start, index)));
    return days.slice(35).every(day => !day.startsWith(month)) ? days.slice(0, 35) : days;
  }, [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, Item[]>();
    const add = (day: string, item: Item) => { const list = map.get(day); if (list) list.push(item); else map.set(day, [item]); };
    for (const task of tasks) {
      const day = dueDay(task);
      if (day >= cells[0] && day <= cells[cells.length - 1]) add(day, { key: `t${task.id}`, id: task.id, kind: 'task', title: task.title, color: task.courseColor, note: courseName(task) || 'Entrega' });
    }
    for (const event of occurrences(events, cells[0], cells[cells.length - 1])) {
      add(event.date, { key: `e${event.id}`, id: event.id, kind: 'event', title: event.title, color: event.color, note: event.allDay || !event.startTime ? 'Todo el día' : fmtClock(event.startTime, timeFormat) });
    }
    return map;
  }, [events, tasks, cells, timeFormat]);

  const go = (step: number) => setShown({ month: format(addMonths(parseISO(`${month}-01`), step), 'yyyy-MM'), from: step });
  const pick = (day: string) => {
    setPicked(day);
    if (!day.startsWith(month)) setShown({ month: day.slice(0, 7), from: day < `${month}-01` ? -1 : 1 });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = STEP[event.key];
    if (!step) return;
    event.preventDefault();
    const day = dayKey(addDays(parseISO(selected), step)), root = event.currentTarget;
    pick(day);
    requestAnimationFrame(() => root.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus());
  };
  const open = (item: Item) => {
    if (item.kind === 'task') { setFocusedTaskId(item.id); setNavigateTo('tareas'); } else { setFocusedEventId(item.id); setNavigateTo('planificacion'); }
  };
  const items = byDay.get(selected) ?? [];
  const agenda = w >= 6 ? 'side' : h >= 6 ? 'below' : null;

  return (
    <WidgetCard plain title="Calendario" className="wa-cal">
      <div className="wa-cal-box" data-agenda={agenda ?? undefined}>
        <div className="wa-cal-month">
          <header>
            <button type="button" className="unstyled-btn" title="Volver a hoy" onClick={() => { setPicked(null); setShown(null); }}>
              <b>{capitalize(format(parseISO(`${month}-01`), 'LLLL', { locale: es }))}</b>{month.slice(0, 4) !== today.slice(0, 4) && <small>{month.slice(0, 4)}</small>}
            </button>
            <IconButton size={26} variant="ghost" label="Mes anterior" onClick={() => go(-1)}><ChevronLeft size={16} /></IconButton>
            <IconButton size={26} variant="ghost" label="Mes siguiente" onClick={() => go(1)}><ChevronRight size={16} /></IconButton>
            <IconButton size={26} variant="ghost" label="Abrir planificador" onClick={() => setNavigateTo('planificacion')}><ArrowUpRight size={15} /></IconButton>
          </header>
          <div key={month} className="wa-cal-grid" style={{ '--from': shown?.from ?? 0, '--weeks': cells.length / 7 } as CSSProperties} role="group" aria-label="Días del mes" onKeyDown={onKeyDown}>
            {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(letter => <span key={letter} aria-hidden="true">{letter}</span>)}
            {cells.map(day => {
              const marks = byDay.get(day) ?? [];
              return (
                <button key={day} type="button" className="unstyled-btn" data-day={day} tabIndex={day === selected || (day === cells[0] && !cells.includes(selected)) ? 0 : -1}
                  data-outside={!day.startsWith(month) || undefined} data-today={day === today || undefined} aria-pressed={day === selected}
                  aria-label={`${format(parseISO(day), "d 'de' MMMM", { locale: es })}${marks.length ? `, ${marks.length} ${marks.length === 1 ? 'pendiente' : 'pendientes'}` : ''}`}
                  onClick={() => pick(day)}>
                  <b>{Number(day.slice(8))}</b>
                  <span>{marks.slice(0, 3).map(mark => <i key={mark.key} style={tone(mark.color)} />)}</span>
                </button>
              );
            })}
          </div>
        </div>
        {agenda && (
          <div className="wa-cal-day">
            <h4>{selected === today ? 'Hoy' : capitalize(format(parseISO(selected), 'EEEE d', { locale: es }))}</h4>
            {items.length ? (
              <FitList items={items} row={42} label="Pendientes del día" more={hidden => `${hidden} más`} render={item => (
                <li key={item.key}><button type="button" className="unstyled-btn wh-row" onClick={() => open(item)}>
                  <i className="wa-bar" style={tone(item.color)} /><span className="wh-row-text"><b>{item.title}</b><small>{item.note}</small></span>
                </button></li>
              )} />
            ) : <p className="wh-note">Nada para este día</p>}
          </div>
        )}
      </div>
    </WidgetCard>
  );
});
