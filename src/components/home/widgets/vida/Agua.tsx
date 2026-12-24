import { memo, type CSSProperties } from 'react';
import { Minus, Plus } from 'lucide-react';
import { habitMetrics } from '../../../../lib/habitMetrics';
import { useAppSlice } from '../../../../store/AppContext';
import { useToday } from '../../data/clock';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const KINDS = [
  { kind: 'water', step: 1, add: 'Registrar un vaso de agua', undo: 'Quitar un vaso de agua', tone: 'var(--wv-water)' },
  { kind: 'exercise', step: 10, add: 'Registrar diez minutos de ejercicio', undo: 'Quitar diez minutos de ejercicio', tone: 'var(--success)' },
] as const;

/** Two halves of one card. Each fills from below as the day advances. */
export const Agua = memo(function Agua(_: WidgetProps) {
  const { habits = [], recordHabitMetric } = useAppSlice(['habits', 'recordHabitMetric']);
  const today = useToday();
  return (
    <WidgetCard plain flush title="Agua y movimiento" className="wv-metrics">
      {KINDS.map(({ kind, step, add, undo, tone }) => {
        const metric = habitMetrics[kind];
        const habit = habits.find(item => !item.isArchived && item.metricKind === kind);
        const amount = habit?.amountOn?.[today] || 0;
        const goal = Number(habit?.dailyGoal) > 0 ? habit!.dailyGoal! : metric.goal;
        return (
          <div key={kind} className="wv-metric" style={{ '--tone': tone, '--level': Math.min(1, amount / goal) } as CSSProperties}>
            <span className="wv-metric-fill" role="progressbar" aria-label={`Meta de ${metric.name.toLowerCase()}`} aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(amount, goal)} />
            <h3>{metric.name}</h3>
            <p><strong>{amount.toLocaleString('es-PE')}</strong> <span>/ {goal} {metric.unit}</span></p>
            <div>
              {amount > 0 && <button type="button" className="unstyled-btn" aria-label={undo} title={undo} onClick={() => recordHabitMetric(kind, today, -step, habit?.id)}><Minus size={14} strokeWidth={2.4} /></button>}
              <button type="button" className="unstyled-btn" data-main="" aria-label={add} title={add} onClick={() => recordHabitMetric(kind, today, step)}><Plus size={16} strokeWidth={2.4} /></button>
            </div>
          </div>
        );
      })}
    </WidgetCard>
  );
});
