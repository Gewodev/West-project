import { memo, useMemo } from 'react';
import { homeSnapshot, sameHomeSnapshot } from '../../../../lib/viewSnapshots';
import { useAppSelector, useAppSlice } from '../../../../store/AppContext';
import { durationText } from '../../data/format';
import { useStudy } from '../../data/study';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { bestStreak, chainWeeks, type ChainDay } from './calc';

const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const days = (count: number) => (count === 1 ? 'día' : 'días');

export const Racha = memo(function Racha({ w, h }: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { streak, today, goalMinutes, todaySeconds, goalOf, secondsOf } = useStudy();
  const weeks = h >= 4 ? (w >= 5 ? 5 : 3) : h === 3 && w >= 5 ? 3 : 1;
  const chain = useMemo(() => chainWeeks(today, weeks, goalOf, secondsOf), [today, weeks, goalOf, secondsOf]);
  const missing = Math.ceil(goalMinutes - todaySeconds / 60);
  const note = goalMinutes <= 0 ? 'Ponte una meta diaria en Ajustes'
    : missing <= 0 ? 'Meta de hoy cumplida'
      : streak > 0 ? `Faltan ${durationText(missing)} hoy` : `Empieza hoy con ${durationText(missing)}`;
  return (
    <WidgetCard
      title="Racha"
      plain={h === 1}
      onOpen={() => setNavigateTo('estudio')}
      openLabel={`Racha de ${streak} ${days(streak)}. ${note}. Abrir Estudio`}
      className={`wt-streak ${h === 1 ? 'wt-low' : ''}`}
    >
      <div className="wt-streak-text">
        <strong className="wh-num">{streak}<small>{days(streak)}{h === 1 && <span> de racha</span>}</small></strong>
        {h > 1 && <p className="wt-note">{note}</p>}
        {h >= 4 && w >= 5 && <Best streak={streak} />}
      </div>
      <Chain weeks={chain} />
    </WidgetCard>
  );
});

function Best({ streak }: { streak: number }) {
  const { weeklyStudyTime } = useAppSelector(homeSnapshot, sameHomeSnapshot);
  const { goalOf } = useStudy();
  const best = useMemo(() => bestStreak(weeklyStudyTime, goalOf), [weeklyStudyTime, goalOf]);
  if (best <= 1) return null;
  return <p className="wt-note">{best > streak ? `Tu mejor racha fue de ${best} días` : 'Es tu mejor racha'}</p>;
}

function Chain({ weeks }: { weeks: ChainDay[][] }) {
  const single = weeks.length === 1;
  return (
    <div className="wt-chain-box"><div className="wt-chain" role="img" aria-label={`${weeks.flat().filter(day => day.met).length} metas cumplidas en ${single ? 'esta semana' : `${weeks.length} semanas`}`}>
      {!single && LETTERS.map((letter, index) => <small key={index}>{letter}</small>)}
      {weeks.flatMap(week => week.map((day, index) => (
        <span
          key={day.day}
          title={day.title}
          data-met={day.met || undefined}
          data-back={(day.met && week[index - 1]?.met) || undefined}
          data-ahead={(day.met && week[index + 1]?.met) || undefined}
          data-today={day.today || undefined}
          data-future={day.future || undefined}
        ><i>{single ? LETTERS[index] : Number(day.day.slice(8))}</i></span>
      )))}
    </div></div>
  );
}
