import { memo, useCallback, useMemo, useState, type CSSProperties } from 'react';
import { CalendarDays, Table2 } from 'lucide-react';
import { weekdayOf, type Range, type StudyBucket, type StudyReport } from '../../lib/studyAnalytics';
import { capitalize } from '../home/data/format';
import { IconButton } from '../ui/kit';
import { moveBetweenMarks, rememberMark } from './marks';
import { useTip, type TipContent } from './Tip';
import { count, dayTitle, dateOf, monthName, percent, rangeText, timeText, timeTicks, WEEKDAYS } from './text';

/** A course as the charts paint it. `id` '' is no course and OTHERS is the rest. */
export interface Series { id: string; name: string; color: string }
export const OTHERS = 'otros';

export const bucketTitle = (bucket: Range) => (bucket.from === bucket.to ? dayTitle(bucket.from) : `Semana del ${rangeText(bucket)}`);

/** Study per day, stacked by course, over the goal line; under it, the focus of the same days. */
export const StudyChart = memo(function StudyChart({ report, series, showGoal, selected, onSelect, animation }: {
  report: StudyReport;
  /** From the bottom of the bar up. */
  series: Series[];
  showGoal: boolean;
  selected: Range | null;
  onSelect: (range: Range | null) => void;
  /** Changes when the bars have to grow again. */
  animation: string;
}) {
  const [table, setTable] = useState(false);
  const { buckets, period } = report;
  const goal = showGoal ? Math.max(...buckets.map(bucket => bucket.goal)) : 0;
  const ticks = timeTicks(Math.max(goal, ...buckets.map(bucket => bucket.seconds)));
  const top = ticks[ticks.length - 1];

  const parts = useMemo(() => {
    const known = new Set(series.map(item => item.id));
    return buckets.map(bucket => {
      const amounts = new Map<string, number>();
      for (const [id, amount] of bucket.courses) {
        const key = known.has(id) ? id : OTHERS;
        amounts.set(key, (amounts.get(key) ?? 0) + amount);
      }
      return series.map((item, index) => ({ ...item, index, seconds: amounts.get(item.id) ?? 0 })).filter(item => item.seconds >= 1);
    });
  }, [buckets, series]);

  const tip = useCallback((index: number): TipContent | null => {
    const bucket = buckets[index];
    if (!bucket) return null;
    const met = showGoal && bucket.goal > 0;
    return {
      title: bucketTitle(bucket),
      value: bucket.seconds ? timeText(bucket.seconds) : 'Sin estudio',
      of: met ? `de ${timeText(bucket.goal)}` : undefined,
      rows: [...parts[index]].reverse().map(item => ({ label: item.name, value: timeText(item.seconds), color: item.color })),
      note: bucket.sessions ? `${count(bucket.sessions, 'sesión', 'sesiones')}, ${percent(bucket.focus ?? 0)} de enfoque` : undefined,
    };
  }, [buckets, parts, showGoal]);
  useTip('dia', tip);

  const lastReal = buckets.reduce((last, bucket, index) => (bucket.future ? last : index), 0);
  const isSelected = (bucket: StudyBucket) => selected !== null && selected.from === bucket.from && selected.to === bucket.to;

  // One step per bucket, because the goal may have changed inside the period.
  const goalPath = showGoal && goal > 0
    ? buckets.map((bucket, index) => (bucket.goal ? `${index && buckets[index - 1].goal ? 'V' : `M${index} `}${1 - bucket.goal / top}H${index + 1}` : '')).join('')
    : '';
  const lastGoal = buckets[buckets.length - 1].goal;

  const focused = buckets.flatMap((bucket, index) => (bucket.focus === null ? [] : [{ index, focus: bucket.focus }]));
  const floor = Math.min(0.8, Math.floor(Math.min(1, ...focused.map(item => item.focus)) * 10) / 10);
  const height = (focus: number) => (focus - floor) / (1 - floor);
  const unit = period.unit === 'year' ? 'semana' : 'día';

  return (
    <section className="an-study" data-unit={period.unit} aria-label={`Estudio por ${unit}`}>
      <header className="an-head">
        <h2>Estudio por {unit}</h2>
        <IconButton label={table ? 'Ver gráfico' : 'Ver tabla'} variant="ghost" size={28} onClick={() => setTable(value => !value)}>
          {table ? <CalendarDays size={15} /> : <Table2 size={15} />}
        </IconButton>
      </header>
      {table ? <StudyTable buckets={buckets} parts={parts} series={series} showGoal={showGoal} /> : (
        <div className="an-chart" style={{ '--n': buckets.length } as CSSProperties}>
          <div className="an-scale" aria-hidden="true">
            {ticks.map(value => <span key={value} style={{ bottom: `${value / top * 100}%` }}><small>{value ? timeText(value) : '0'}</small></span>)}
          </div>
          {goalPath && (
            <>
              <svg className="an-goal" viewBox={`0 0 ${buckets.length} 1`} preserveAspectRatio="none" aria-hidden="true"><path d={goalPath} /></svg>
              {lastGoal > 0 && <span className="an-goal-name" aria-hidden="true" style={{ '--g': lastGoal / top } as CSSProperties}>Meta<b>{timeText(lastGoal)}</b></span>}
            </>
          )}
          <div className="an-focus-line" aria-hidden="true">
            {focused.length > 0 && <small><b>{percent(focused[focused.length - 1].focus)}</b>Enfoque</small>}
            <svg viewBox={`0 0 ${buckets.length} 1`} preserveAspectRatio="none">
              <path d={focused.map((item, index) => `${index ? 'L' : 'M'}${item.index + 0.5} ${1 - height(item.focus)}`).join('')} />
            </svg>
          </div>
          <div className="an-bars" role="group" aria-label={`Estudio por ${unit}. Flechas para recorrer, Intro para filtrar`} onKeyDown={moveBetweenMarks} onFocus={rememberMark}>
            {buckets.map((bucket, index) => {
              const content = bucket.future ? null : tip(index)!;
              return (
                <button key={bucket.from} type="button" className="unstyled-btn an-bar-slot" disabled={bucket.future}
                  data-mark={bucket.future ? undefined : ''} data-tip={bucket.future ? undefined : `dia:${index}`} tabIndex={index === lastReal ? 0 : -1}
                  aria-pressed={isSelected(bucket)} data-day={bucket.from}
                  aria-label={content ? [content.title, content.value, content.of, ...content.rows!.map(row => `${row.label} ${row.value}`), content.note].filter(Boolean).join(', ') : bucketTitle(bucket)}
                  onClick={() => onSelect(isSelected(bucket) ? null : { from: bucket.from, to: bucket.to })}>
                  <span className="an-column">
                    <span key={animation} className="an-stack" data-anchor="" style={{ height: `${bucket.seconds / top * 100}%` }}>
                      {parts[index].map(item => <i key={item.id} data-series={item.index} style={{ flexGrow: item.seconds, '--c': item.color || undefined } as CSSProperties} />)}
                    </span>
                  </span>
                  {bucket.focus !== null && <span className="an-focus-dot" style={{ '--y': height(bucket.focus) } as CSSProperties} />}
                </button>
              );
            })}
          </div>
          <div className="an-axis" aria-hidden="true">
            {buckets.map((bucket, index) => <span key={bucket.from} data-now={bucket.from <= report.elapsed.to && bucket.to >= report.elapsed.to && report.inProgress ? '' : undefined} {...axisLabel(report, index)} />)}
          </div>
        </div>
      )}
    </section>
  );
});

/** Weeks name every day, months number them, and longer periods name each month where it starts. */
function axisLabel({ period, buckets }: StudyReport, index: number): { children?: string; 'data-minor'?: string } {
  const { from, to } = buckets[index];
  if (period.unit === 'week') return { children: `${capitalize(WEEKDAYS[weekdayOf(from)].slice(0, 3))} ${dateOf(from).getDate()}` };
  if (period.unit === 'month') {
    const date = dateOf(from).getDate();
    return { children: String(date), 'data-minor': date % 5 === 0 || date === 1 ? undefined : '' };
  }
  const first = Array.from({ length: to - from + 1 }, (_, step) => from + step).find(day => dateOf(day).getDate() === 1);
  return first === undefined ? {} : { children: capitalize(monthName(first)) };
}

/** The same numbers to read or copy. */
function StudyTable({ buckets, parts, series, showGoal }: { buckets: StudyBucket[]; parts: (Series & { seconds: number })[][]; series: Series[]; showGoal: boolean }) {
  return (
    <div className="an-table">
      <table>
        <thead>
          <tr><th scope="col">Fecha</th><th scope="col">Total</th>{showGoal && <th scope="col">Meta</th>}{series.map(item => <th key={item.id} scope="col">{item.name}</th>)}<th scope="col">Sesiones</th><th scope="col">Enfoque</th></tr>
        </thead>
        <tbody>
          {buckets.flatMap((bucket, index) => (bucket.future ? [] : [(
            <tr key={bucket.from}>
              <th scope="row">{bucketTitle(bucket)}</th>
              <td>{timeText(bucket.seconds)}</td>
              {showGoal && <td>{bucket.goal ? timeText(bucket.goal) : '—'}</td>}
              {series.map(item => <td key={item.id}>{timeText(parts[index].find(part => part.id === item.id)?.seconds ?? 0)}</td>)}
              <td>{bucket.sessions}</td>
              <td>{bucket.focus === null ? '—' : percent(bucket.focus)}</td>
            </tr>
          )]))}
        </tbody>
      </table>
    </div>
  );
}
