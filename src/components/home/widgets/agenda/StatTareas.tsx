import { memo } from 'react';
import { useAppSlice } from '../../../../store/AppContext';
import { addDays, parseISO } from 'date-fns';
import { useToday } from '../../data/clock';
import { dayKey } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { dueDay, usePendingTasks } from './shared';

export const StatTareas = memo(function StatTareas(_: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const pending = usePendingTasks();
  const today = useToday();
  const end = dayKey(addDays(parseISO(today), 6));
  const days = pending.map(dueDay).filter(Boolean);
  const overdue = days.filter(day => day < today).length;
  const dueToday = days.filter(day => day === today).length;
  const week = days.filter(day => day > today && day <= end).length;
  const note = [overdue && `${overdue} ${overdue === 1 ? 'vencida' : 'vencidas'}`, dueToday && `${dueToday} para hoy`].filter(Boolean).join(', ')
    || (pending.length ? 'Nada vence hoy' : 'Todo al día');

  return (
    <WidgetCard title="Tareas" className="wa-stat" onOpen={() => setNavigateTo('tareas')} openLabel={`${pending.length} tareas pendientes, ${note}. Abrir Tareas`}>
      <strong className="wh-num">{pending.length}<small>{pending.length === 1 ? 'pendiente' : 'pendientes'}</small></strong>
      <p className="wa-stat-note">{note}</p>
      <dl>
        <div data-tone={overdue ? 'overdue' : undefined}><dt>Vencidas</dt><dd>{overdue}</dd></div>
        <div><dt>Para hoy</dt><dd>{dueToday}</dd></div>
        <div><dt>Próximos días</dt><dd>{week}</dd></div>
      </dl>
    </WidgetCard>
  );
});
