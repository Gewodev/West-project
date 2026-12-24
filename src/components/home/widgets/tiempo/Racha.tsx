import { memo } from 'react';
import { useAppSlice } from '../../../../store/AppContext';
import { useStudy } from '../../data/study';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export const Racha = memo(function Racha({ w, h }: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { streak, week } = useStudy();
  const showWeek = w >= 3 || h >= 3;
  return (
    <WidgetCard title="Racha" onOpen={() => setNavigateTo('estudio')} openLabel={`Racha de ${streak} ${streak === 1 ? 'día' : 'días'}. Abrir Estudio`} className="wt-racha">
      <strong className="wh-num">{streak}<small>{streak === 1 ? 'día' : 'días'}</small></strong>
      {showWeek && (
        <ol className="wt-week" aria-label="Metas de esta semana">
          {week.map((item, index) => {
            const met = item.goalMinutes > 0 && item.seconds >= item.goalMinutes * 60;
            return <li key={item.day} data-met={met || undefined} data-today={item.isToday || undefined} data-future={item.isFuture || undefined} aria-label={met ? 'Cumplida' : undefined}>{LETTERS[index]}</li>;
          })}
        </ol>
      )}
    </WidgetCard>
  );
});
