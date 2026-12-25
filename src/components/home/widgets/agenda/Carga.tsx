import { memo, useMemo } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAppSlice } from '../../../../store/AppContext';
import { useAgenda } from '../../data/agenda';
import { useToday } from '../../data/clock';
import { dayKey, durationText, parseMinutes } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { occurrences } from './occurrences';
import { dueDay, usePendingTasks } from './shared';

/** A task without an estimate still takes time. */
const DEFAULT_TASK = 45;

/** Hours each of the next seven days asks for: fixed blocks below, work for deadlines on top. */
export const Carga = memo(function Carga({ h }: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { events, profile } = useAgenda();
  const tasks = usePendingTasks();
  const today = useToday();
  const days = useMemo(() => {
    const keys = Array.from({ length: 7 }, (_, index) => dayKey(addDays(parseISO(today), index)));
    const planned = occurrences(events, keys[0], keys[6]);
    return keys.map(day => {
      const weekday = (parseISO(day).getDay() + 6) % 7;
      const classes = (profile?.blocks ?? []).filter(block => block.day === weekday)
        .reduce((sum, block) => sum + Math.max(0, parseMinutes(block.endTime) - parseMinutes(block.startTime)), 0);
      const timed = planned.filter(event => event.date === day && !event.allDay && event.startTime)
        .reduce((sum, event) => { const span = parseMinutes(event.endTime) - parseMinutes(event.startTime); return sum + (event.endTime && span > 0 ? span : event.durationMinutes || 60); }, 0);
      const due = tasks.filter(task => dueDay(task) === day);
      return { day, blocks: classes + timed, work: due.reduce((sum, task) => sum + (task.estimatedMinutes || DEFAULT_TASK), 0), due: due.length };
    });
  }, [events, profile, tasks, today]);
  const total = (item: typeof days[number]) => item.blocks + item.work;
  const heaviest = days.reduce((best, item) => (total(item) > total(best) ? item : best));
  const top = Math.max(240, total(heaviest));
  const name = (day: string) => (day === today ? 'hoy' : format(parseISO(day), 'EEEE', { locale: es }));
  return (
    <WidgetCard title="Carga de la semana" className="wa-load" onOpen={() => setNavigateTo('planificacion')} openLabel="Carga de la semana. Abrir Planificador">
      {total(heaviest) ? (
        <>
          <p className="wa-load-text">El día más pesado es <b>{name(heaviest.day)}</b>, con {durationText(total(heaviest))}{heaviest.due ? ` y ${heaviest.due} ${heaviest.due === 1 ? 'entrega' : 'entregas'}` : ''}.</p>
          <ol className="wa-load-bars wh-above">
            {days.map(item => (
              <li key={item.day} data-top={item === heaviest || undefined} title={`${name(item.day)}: ${durationText(item.blocks)} en clases y eventos, ${durationText(item.work)} para entregas`}>
                <span className="wa-load-col">
                  <small>{total(item) ? `${Math.round(total(item) / 6) / 10} h`.replace('.', ',') : ''}</small>
                  {item.work > 0 && <i data-kind="work" style={{ height: `${(item.work / top) * 82}%` }} />}
                  {item.blocks > 0 && <i style={{ height: `${(item.blocks / top) * 82}%` }} />}
                </span>
                <span>{item.day === today ? 'Hoy' : format(parseISO(item.day), 'EEE', { locale: es }).replace('.', '')}</span>
              </li>
            ))}
          </ol>
          {h >= 4 && <p className="wa-load-key"><i /> Clases y eventos <i data-kind="work" /> Entregas</p>}
        </>
      ) : <WidgetEmpty>Semana libre: no hay clases, eventos ni entregas en los próximos siete días.</WidgetEmpty>}
    </WidgetCard>
  );
});
