import { memo, useCallback, useMemo, type CSSProperties } from 'react';
import { studyLevel, weekdayOf, type GoalOfDay, type Range, type StudyDays } from '../../lib/studyAnalytics';
import { capitalize } from '../home/data/format';
import { Card } from '../ui/kit';
import { moveBetweenMarks, rememberMark } from './marks';
import { useTip, type TipContent } from './Tip';
import { count, dateOf, longDay, monthName, dayTitle, timeText, WEEKDAYS, yearOf } from './text';

const WEEKS = 53;

/** Twelve months of days. Picking one takes the page to it. */
export const YearMap = memo(function YearMap({ days, goalOf, end, today, period, filtered, onPickDay }: {
  days: StudyDays;
  goalOf: GoalOfDay;
  /** Last day of the map. */
  end: number;
  today: number;
  period: Range;
  filtered: boolean;
  onPickDay: (day: number) => void;
}) {
  const start = end - weekdayOf(end) - (WEEKS - 1) * 7;
  const map = useMemo(() => {
    let total = 0, active = 0, most = 0, day = -1;
    const months = new Map<string, { name: string; seconds: number }>();
    const heads: { name: string; week: number }[] = [];
    for (let at = start; at <= end; at++) {
      const studied = days.get(at)?.seconds ?? 0;
      const date = dateOf(at);
      if (date.getDate() === 1) heads.push({ name: capitalize(monthName(at)), week: Math.floor((at - start) / 7) });
      if (studied < 60) continue;
      total += studied;
      active++;
      if (studied > most) { most = studied; day = at; }
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      const month = months.get(key) ?? { name: monthName(at), seconds: 0 };
      month.seconds += studied;
      months.set(key, month);
    }
    const month = [...months.values()].sort((a, b) => b.seconds - a.seconds)[0];
    return { total, active, most, day, month, heads };
  }, [days, start, end]);
  // With a filter the goal says nothing, so the best day is the measure.
  const reference = useCallback((day: number) => (filtered ? map.most : goalOf(day) * 60), [filtered, map.most, goalOf]);

  useTip('mapa', useCallback((index: number): TipContent | null => {
    const day = start + index, studied = days.get(day)?.seconds ?? 0, goal = goalOf(day) * 60;
    return { title: dayTitle(day), value: studied ? timeText(studied) : 'Sin estudio', of: goal && !filtered ? `de ${timeText(goal)}` : undefined };
  }, [start, days, goalOf, filtered]));

  const pick = (target: EventTarget) => {
    const index = (target as HTMLElement).closest<HTMLElement>('[data-tip]')?.dataset.tip?.split(':')[1];
    if (index) onPickDay(start + Number(index));
  };
  const first = Math.max(0, Math.floor((period.from - start) / 7)), last = Math.min(WEEKS - 1, Math.floor((period.to - start) / 7));
  return (
    <Card className="an-card an-year" aria-label="Actividad de doce meses">
      <header className="an-head">
        <h2>{end === today ? 'Los últimos doce meses' : `Doce meses hasta ${monthName(end)} de ${yearOf(end)}`}</h2>
        <span className="an-levels" aria-hidden="true">{filtered ? 'Menos' : 'Sin estudio'}{[0, 1, 2, 3, 4].map(level => <i key={level} data-level={level} />)}{filtered ? 'Más' : 'Meta cumplida'}</span>
      </header>
      <div className="an-year-body">
        <div className="an-year-map" role="grid" aria-label="Estudio por día. Flechas para recorrer, Intro para ir al día" onFocus={rememberMark} onClick={event => pick(event.target)}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return moveBetweenMarks(event, WEEKS);
            event.preventDefault();
            pick(event.target);
          }}>
          <div className="an-year-months" aria-hidden="true">
            {map.heads.map(head => <small key={head.week} style={{ gridColumn: head.week + 1 }}>{head.name}</small>)}
            {last >= first && <u style={{ gridColumn: `${first + 1} / ${last + 2}` }} />}
          </div>
          {WEEKDAYS.map((name, weekday) => (
            <div key={name} role="row" className="an-year-row">
              <small role="rowheader" aria-label={name}>{weekday % 2 === 0 && weekday < 6 ? capitalize(name.slice(0, 3)) : ''}</small>
              {Array.from({ length: WEEKS }, (_, week) => {
                const day = start + week * 7 + weekday;
                if (day > end) return <i key={week} />;
                const studied = days.get(day)?.seconds ?? 0;
                return <i key={week} role="gridcell" data-mark="" data-tip={`mapa:${day - start}`} data-level={studyLevel(studied, reference(day))} data-now={day === today ? '' : undefined}
                  tabIndex={day === end ? 0 : -1} aria-label={`${dayTitle(day)}: ${studied ? timeText(studied) : 'sin estudio'}`} />;
              })}
            </div>
          ))}
        </div>
        <dl className="an-facts">
          <div><dt>En doce meses</dt><dd>{timeText(map.total)}</dd></div>
          <div><dt>Días con estudio</dt><dd>{count(map.active, 'día', 'días')}</dd></div>
          {map.month && <div><dt>Mejor mes</dt><dd>{capitalize(map.month.name)}, {timeText(map.month.seconds)}</dd></div>}
          {map.day >= 0 && <div><dt>Mejor día</dt><dd>{longDay(map.day, today)}, {timeText(map.most)}</dd></div>}
        </dl>
      </div>
    </Card>
  );
});
