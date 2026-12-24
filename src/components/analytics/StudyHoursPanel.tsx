import { memo, useCallback, type CSSProperties } from 'react';
import { weekdayOf, type StudyReport } from '../../lib/studyAnalytics';
import { capitalize } from '../home/data/format';
import { Card } from '../ui/kit';
import { moveBetweenMarks, rememberMark } from './marks';
import { useTip, type TipContent } from './Tip';
import { percent, timeText, WEEKDAYS } from './text';

/** When you study: weekday by hour, with the total of each hour on top. */
export const StudyHoursPanel = memo(function StudyHoursPanel({ report, from, to }: {
  report: StudyReport;
  /** Hours to show. They come from all the data, so the map keeps its shape between periods. */
  from: number;
  to: number;
}) {
  const { cells, hours, max, best } = report.hours;
  const list = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const topHour = Math.max(1, ...hours.map(hour => hour.seconds));
  const today = report.inProgress ? weekdayOf(report.elapsed.to) : -1;

  const cellTip = useCallback((index: number): TipContent | null => {
    const weekday = Math.floor(index / 24), hour = index % 24;
    return { title: `${capitalize(WEEKDAYS[weekday])}, ${hour} a ${hour + 1} h`, value: cells[weekday][hour] ? timeText(cells[weekday][hour]) : 'Sin estudio' };
  }, [cells]);
  const hourTip = useCallback((hour: number): TipContent | null => ({
    title: `De ${hour} a ${hour + 1} h`,
    value: hours[hour].seconds ? timeText(hours[hour].seconds) : 'Sin estudio',
    note: hours[hour].focus === null ? undefined : `${percent(hours[hour].focus!)} de enfoque en las sesiones que empiezan aquí`,
  }), [hours]);
  useTip('celda', cellTip);
  useTip('hora', hourTip);

  return (
    <Card className="an-card an-hours" aria-label="Cuándo estudias">
      <header className="an-head"><h2>Cuándo estudias</h2></header>
      <p className="an-note">{best
        ? <>Sobre todo los <b>{WEEKDAYS[best.weekday].replace(/([^s])$/, '$1s')}</b> y de <b>{best.from} a {best.from + 3} h</b>.</>
        : 'Sin estudio en este periodo.'}</p>
      <div className="an-hour-map" style={{ '--n': list.length } as CSSProperties} role="grid" aria-label="Estudio por día de la semana y hora" onKeyDown={event => moveBetweenMarks(event, list.length)} onFocus={rememberMark}>
        <div className="an-hour-totals" aria-hidden="true">
          {list.map(hour => <span key={hour} data-tip={`hora:${hour}`}><i data-anchor="" style={{ height: `${hours[hour].seconds / topHour * 100}%` }} /></span>)}
        </div>
        {cells.map((line, weekday) => (
          <div key={weekday} role="row" className="an-hour-row">
            <small role="rowheader" data-now={weekday === today ? '' : undefined} aria-label={WEEKDAYS[weekday]}>{capitalize(WEEKDAYS[weekday].slice(0, 3))}</small>
            {list.map(hour => {
              const value = line[hour];
              return <i key={hour} role="gridcell" data-mark="" data-tip={`celda:${weekday * 24 + hour}`} tabIndex={!weekday && hour === from ? 0 : -1} data-on={value > 0 ? '' : undefined}
                aria-label={`${WEEKDAYS[weekday]}, ${hour} h: ${value ? timeText(value) : 'sin estudio'}`} style={value > 0 ? { '--v': value / max } as CSSProperties : undefined} />;
            })}
          </div>
        ))}
        <div className="an-hour-axis" aria-hidden="true">{list.map(hour => <small key={hour}>{hour % 3 === 0 ? hour : ''}</small>)}</div>
      </div>
    </Card>
  );
});
