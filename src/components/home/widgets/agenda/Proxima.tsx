import { memo } from 'react';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { fmtClock, useAppSlice } from '../../../../store/AppContext';
import { useAgenda } from '../../data/agenda';
import { useNow, useToday } from '../../data/clock';
import { capitalize, parseMinutes } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { courseName, dueDay, tone, usePendingTasks, useTimeFormat } from './shared';

/** Countdown to whatever comes first: a deadline or a planned event. */
export const Proxima = memo(function Proxima(_: WidgetProps) {
  const { setNavigateTo, setFocusedTaskId, setFocusedEventId } = useAppSlice(['setNavigateTo', 'setFocusedTaskId', 'setFocusedEventId']);
  const { upcoming, featured } = useAgenda();
  const tasks = usePendingTasks();
  const today = useToday();
  const now = useNow();
  const timeFormat = useTimeFormat();
  const candidates = [
    ...tasks.filter(task => dueDay(task) >= today).map(task => ({ kind: 'task' as const, id: task.id, title: task.title, date: dueDay(task), start: '', color: task.courseColor, sub: courseName(task) })),
    ...[...upcoming, ...(featured && featured.date >= today ? [featured] : [])].filter(event => !event._session)
      .map(event => ({ kind: 'event' as const, id: event.id, title: event.title, date: event.date, start: event.allDay ? '' : event.startTime || '', color: event.color, sub: '' })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.start || '99').localeCompare(b.start || '99'));
  const item = candidates[0];
  if (!item) {
    return <WidgetCard title="Próxima entrega"><WidgetEmpty>No hay entregas ni eventos a la vista.</WidgetEmpty></WidgetCard>;
  }
  const days = differenceInCalendarDays(parseISO(item.date), parseISO(today));
  // A deadline ends with its day; an event, when it starts.
  const left = Math.max(0, days * 1440 + (item.start ? parseMinutes(item.start) : 1440) - (now.getHours() * 60 + now.getMinutes()));
  const [value, unit] = days >= 2 ? [days, 'días'] : left >= 60 ? [Math.floor(left / 60), left < 120 ? 'hora' : 'horas'] : [left, 'min'];
  const when = `${days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : capitalize(format(parseISO(item.date), "EEEE d 'de' MMMM", { locale: es }))}${item.start ? `, ${fmtClock(item.start, timeFormat)}` : ''}`;
  const open = () => {
    if (item.kind === 'task') { setFocusedTaskId(item.id); setNavigateTo('tareas'); } else { setFocusedEventId(item.id); setNavigateTo('planificacion'); }
  };
  return (
    <WidgetCard title={item.kind === 'task' ? 'Próxima entrega' : 'Próximo evento'} className="wa-next" onOpen={open} openLabel={`${item.title}: faltan ${value} ${unit}. Abrir`}>
      <div className="wa-next-body">
        <strong className="wh-num">{value}<small>{unit}</small></strong>
        <div className="wa-next-text">
          <b>{item.title}</b>
          <small><i className="wh-dot" style={tone(item.color)} />{[when, item.sub].filter(Boolean).join(', ')}</small>
        </div>
      </div>
    </WidgetCard>
  );
});
