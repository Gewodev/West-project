import { memo } from 'react';
import { addDays, parseISO } from 'date-fns';
import { ArrowUpRight, Check, Plus } from 'lucide-react';
import { habitMetrics } from '../../../../lib/habitMetrics';
import { useAppSlice, type Habit } from '../../../../store/AppContext';
import { useToday } from '../../data/clock';
import { dayKey } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { FitGrid } from './FitGrid';

export const Habitos = memo(function Habitos({ w }: WidgetProps) {
  const { habits = [], updateHabit, recordHabitMetric, setNavigateTo } = useAppSlice(['habits', 'updateHabit', 'recordHabitMetric', 'setNavigateTo']);
  const today = useToday();
  const active = habits.filter(habit => !habit.isArchived);
  const done = active.filter(habit => habit.completedOn?.includes(today)).length;
  const trace = Array.from({ length: 6 }, (_, index) => dayKey(addDays(parseISO(today), index - 6)));
  const openHabits = () => { sessionStorage.setItem('apheka_open_habits', '1'); setNavigateTo('planificacion'); };
  const press = (habit: Habit) => {
    if (habit.metricKind) return recordHabitMetric(habit.metricKind, today, habit.metricKind === 'water' ? 1 : 10, habit.id);
    const days = habit.completedOn ?? [];
    updateHabit(habit.id, { completedOn: days.includes(today) ? days.filter(day => day !== today) : [...days, today] });
  };
  return (
    <WidgetCard title="Hábitos" aside={active.length ? `${done} de ${active.length}` : undefined} className="wv-habits" action={{ label: 'Abrir hábitos', children: <ArrowUpRight size={15} />, onClick: openHabits }}>
      {active.length ? (
        <FitGrid items={active} row={[30, 44]} columnWidth={190} label="Hábitos de hoy" more={hidden => `${hidden} más`} render={habit => {
          const checked = habit.completedOn?.includes(today) ?? false;
          const goal = habit.metricKind ? habit.dailyGoal || habitMetrics[habit.metricKind].goal : 0;
          const amount = habit.amountOn?.[today] || 0;
          return (
            <li key={habit.id}>
              <button type="button" className="unstyled-btn wv-btn wv-hover wv-habit" aria-pressed={checked} title={habit.metricKind ? `Sumar ${habit.metricKind === 'water' ? 'un vaso' : '10 minutos'}` : undefined} onClick={() => press(habit)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle className="t" cx="12" cy="12" r="10" />
                  {goal > 0 && !checked && amount > 0 && <circle className="v" cx="12" cy="12" r="10" pathLength={1} strokeDasharray={`${Math.min(1, amount / goal)} 1`} />}
                </svg>
                <i><Check size={13} strokeWidth={3} /></i>
                <span>{habit.name}</span>
                {goal > 0 ? <small>{amount.toLocaleString('es-PE')}/{goal}</small> : w >= 4 && <em aria-hidden="true">{trace.map(day => <b key={day} data-on={habit.completedOn?.includes(day) || undefined} />)}</em>}
              </button>
            </li>
          );
        }} />
      ) : <WidgetEmpty action={<button type="button" className="btn-secondary" onClick={openHabits}><Plus size={14} />Crear hábito</button>}>Aún no tienes hábitos. Empieza con uno pequeño.</WidgetEmpty>}
    </WidgetCard>
  );
});
