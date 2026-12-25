import { memo, useMemo } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowUpRight } from 'lucide-react';
import { useAppSlice, type Task } from '../../../../store/AppContext';
import { useToday } from '../../data/clock';
import { capitalize, dayKey } from '../../data/format';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { byUrgency, dueDay, tone, usePendingTasks } from './shared';

/** What is due in the next seven days: a strip that shows where it piles up, then the list. */
export const Entregas = memo(function Entregas({ w, h }: WidgetProps) {
  const { setNavigateTo, setFocusedTaskId } = useAppSlice(['setNavigateTo', 'setFocusedTaskId']);
  const pending = usePendingTasks();
  const today = useToday();
  const { days, list } = useMemo(() => {
    const keys = Array.from({ length: 7 }, (_, index) => dayKey(addDays(parseISO(today), index)));
    const list = pending.filter(task => keys.includes(dueDay(task))).sort((a, b) => dueDay(a).localeCompare(dueDay(b)) || byUrgency(today)(a, b));
    return { days: keys.map(day => ({ day, tasks: list.filter(task => dueDay(task) === day) })), list };
  }, [pending, today]);
  const open = (task: Task) => { setFocusedTaskId(task.id); setNavigateTo('tareas'); };
  const name = (day: string) => (day === today ? 'Hoy' : capitalize(format(parseISO(day), 'EEE', { locale: es }).replace('.', '')));
  return (
    <WidgetCard title="Entregas de la semana" aside={list.length || undefined} className="wa-due" action={{ label: 'Abrir Tareas', children: <ArrowUpRight size={15} />, onClick: () => setNavigateTo('tareas') }}>
      {list.length ? (
        <>
          {h >= 4 && w >= 3 && (
            <ol className="wa-strip" aria-hidden="true">
              {days.map(({ day, tasks }) => (
                <li key={day} data-today={day === today || undefined}>
                  <small>{format(parseISO(day), 'EEEEE', { locale: es })}</small><b>{Number(day.slice(8))}</b>
                  <span>{tasks.slice(0, 3).map(task => <i key={task.id} className="wh-dot" style={tone(task.courseColor)} />)}</span>
                </li>
              ))}
            </ol>
          )}
          <FitList items={list} row={32} columnWidth={340} label="Entregas" more={hidden => `${hidden} más`} render={(task, index) => (
            <li key={task.id}>
              <button type="button" className="unstyled-btn wh-row wa-due-row" onClick={() => open(task)}>
                <small data-today={dueDay(task) === today || undefined}>{index && dueDay(list[index - 1]) === dueDay(task) ? '' : name(dueDay(task))}</small>
                <i className="wh-dot" style={tone(task.courseColor)} /><b>{task.title}</b>
              </button>
            </li>
          )} />
        </>
      ) : <WidgetEmpty>No hay entregas en los próximos siete días.</WidgetEmpty>}
    </WidgetCard>
  );
});
