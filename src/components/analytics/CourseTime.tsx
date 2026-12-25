import { memo, useCallback, useState, type CSSProperties } from 'react';
import type { CourseShare, StudyReport } from '../../lib/studyAnalytics';
import { Button } from '../ui/kit';
import { OTHERS, type Series } from './StudyChart';
import { useTip } from './Tip';
import { beforePhrase, timeText } from './text';

const SHOWN = 6;

/** Time per course with a mark where the period before ended. It is also the legend of the main chart. */
export const CourseTime = memo(function CourseTime({ report, series, courses, today, picked, onPick }: {
  report: StudyReport;
  series: Series[];
  courses: Map<string, Series>;
  today: number;
  /** Course of the filter. */
  picked: string;
  onPick: (course: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shares = report.courses;
  const long = shares.length > SHOWN + 1;
  const list = long && !all ? shares.slice(0, SHOWN) : shares;
  const max = Math.max(1, ...shares.map(share => Math.max(share.seconds, share.previous)));
  const before = beforePhrase(report.period, today);
  const look = (share: CourseShare): Series => courses.get(share.id) ?? { id: share.id, name: 'Sin curso', color: '' };
  const place = new Map(series.map((item, index) => [item.id, index]));

  useTip('curso', useCallback(index => {
    const share = shares[index];
    if (!share) return null;
    const total = shares.reduce((sum, item) => sum + item.seconds, 0);
    const { name } = courses.get(share.id) ?? { name: 'Sin curso' };
    return {
      title: name,
      value: timeText(share.seconds),
      of: total ? `, ${Math.round(share.seconds / total * 100)} % del total` : undefined,
      rows: [{ label: before.charAt(0).toUpperCase() + before.slice(1), value: timeText(share.previous) }],
      note: share.id === '' ? 'Tiempo del temporizador sin curso asignado' : undefined,
    };
  }, [shares, courses, before]));

  return (
    <section className="an-courses" aria-label="Tiempo por curso">
      <header className="an-head"><h2>Por curso</h2>{shares.some(share => share.previous >= 60) && <span className="an-key"><i />{before}</span>}</header>
      {shares.length === 0 && <p className="an-none">Sin estudio en este periodo.</p>}
      <ul>
        {list.map((share, index) => {
          const { name, color } = look(share);
          const body = (
            <>
              <span className="an-course-name"><i style={{ '--c': color || undefined } as CSSProperties} /><b>{name}</b><span>{timeText(share.seconds)}</span></span>
              <span className="an-track">
                <i style={{ '--v': share.seconds / max, '--c': color || undefined } as CSSProperties} />
                {share.previous >= 60 && <u style={{ '--v': share.previous / max } as CSSProperties} />}
              </span>
            </>
          );
          const mark = { 'data-tip': `curso:${index}`, 'data-series': place.get(share.id) ?? place.get(OTHERS) };
          return (
            <li key={share.id}>
              {share.id
                ? <button type="button" className="unstyled-btn an-course" aria-pressed={picked === share.id} {...mark} onClick={() => onPick(picked === share.id ? '' : share.id)}>{body}</button>
                : <div className="an-course" {...mark}>{body}</div>}
            </li>
          );
        })}
      </ul>
      {long && <Button variant="ghost" size="sm" onClick={() => setAll(value => !value)}>{all ? 'Ver menos' : `Ver los ${shares.length}`}</Button>}
    </section>
  );
});
