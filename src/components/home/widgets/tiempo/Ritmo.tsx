import { memo } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAppSlice } from '../../../../store/AppContext';
import { dayKey, durationText } from '../../data/format';
import { useStudy } from '../../data/study';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { dayTitle } from './calc';
import { BigTime } from './parts';

/** The last seven days as columns, with the goal as the height they aim for. */
export const Ritmo = memo(function Ritmo({ h }: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { today, goalOf, secondsOf } = useStudy();
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = dayKey(addDays(parseISO(today), index - 6));
    return { day, seconds: secondsOf(day), goal: goalOf(day) * 60, letter: format(parseISO(day), 'EEEEE', { locale: es }) };
  });
  const total = days.reduce((sum, item) => sum + item.seconds, 0);
  const active = days.filter(item => item.seconds > 0).length;
  const top = Math.max(60, ...days.map(item => Math.max(item.seconds, item.goal)));
  return (
    <WidgetCard title="Ritmo semanal" aside={`${active}/7 días activos`} onOpen={() => setNavigateTo('estudio')} openLabel="Ritmo semanal. Abrir Estudio" className="wt-rhythm">
      <BigTime minutes={total / 60} />
      {h >= 2 && (
        <ol className="wt-bars" aria-label={`${durationText(total / 60)} en siete días`}>
          {days.map(item => (
            <li key={item.day} title={dayTitle(item.day, item.seconds, item.goal / 60)} data-today={item.day === today || undefined} data-met={(item.goal > 0 && item.seconds >= item.goal) || undefined}>
              <svg aria-hidden="true" preserveAspectRatio="none">
                <rect className="aim" width="100%" height={`${(item.goal / top) * 100}%`} y={`${100 - (item.goal / top) * 100}%`} rx="4" />
                <rect className="bar" width="100%" height={`${(item.seconds / top) * 100}%`} y={`${100 - (item.seconds / top) * 100}%`} rx="4" />
              </svg>
              <span>{item.letter}</span>
            </li>
          ))}
        </ol>
      )}
    </WidgetCard>
  );
});
