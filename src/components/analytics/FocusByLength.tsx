import { memo, useCallback, useMemo, type CSSProperties } from 'react';
import { byLength, focusShare, type StudyReport } from '../../lib/studyAnalytics';
import { Card } from '../ui/kit';
import { moveBetweenMarks, rememberMark } from './marks';
import { ratingText } from './Summary';
import { useTip, type TipContent } from './Tip';
import { count, percent, shortDay, timeText } from './text';

/** More dots than this only make a stain. The averages always use every session. */
const DOTS = 100;
const NAMES = ['< 25 min', '25 – 45', '45 – 75', '> 75 min'];
const PHRASES = ['menos de 25 min', '25 a 45 min', '45 a 75 min', 'más de 75 min'];

/** Focus of each session, grouped by how long it was. */
export const FocusByLength = memo(function FocusByLength({ report, music, onPickDay }: {
  report: StudyReport;
  /** Seconds of music in the period. */
  music: number;
  onPickDay: (day: number) => void;
}) {
  const { rows, now } = report;
  const { groups, best } = useMemo(() => byLength(rows), [rows]);
  const recent = useMemo(() => new Set(rows.filter(row => !row.distraction).slice(0, DOTS)), [rows]);
  // Oldest on the left. Rows arrive newest first.
  const dots = useMemo(() => groups.map(group => group.rows.filter(row => recent.has(row)).reverse()), [groups, recent]);
  const flat = useMemo(() => dots.flat(), [dots]);
  const floor = Math.min(0.8, Math.floor(Math.min(1, ...flat.map(row => focusShare(row.seconds, row.paused)!)) * 10) / 10);
  const height = (focus: number) => (focus - floor) / (1 - floor);

  useTip('sesion', useCallback((index: number): TipContent | null => {
    const row = flat[index];
    return row ? {
      title: `${row.mode === 'chrono' ? 'Cronómetro' : 'Pomodoro'}, ${shortDay(row.day)}`,
      value: timeText(row.seconds),
      rows: [
        { label: 'Enfoque', value: percent(focusShare(row.seconds, row.paused)!) },
        { label: 'En pausa', value: timeText(row.paused) },
        { label: 'Nota', value: row.rating === null ? 'Sin evaluar' : ratingText(row.rating, row.session) },
      ],
    } : null;
  }, [flat]));

  const facts = [
    now.rating !== null && ['Nota media', `${(now.rating * 20).toLocaleString('es', { maximumFractionDigits: 1 })} de 20`],
    now.unbroken !== null && ['Sin pausas', percent(now.unbroken)],
    now.distractions > 0 && ['Distracciones', `${now.distractions}, ${timeText(now.distractedSeconds)}`],
    music >= 60 && ['Música', timeText(music)],
  ].filter(item => item !== false);

  let index = 0;
  return (
    <Card className="an-card an-focus" aria-label="Duración y enfoque" data-analytics-scatter-model="">
      <header className="an-head"><h2>Duración y enfoque</h2></header>
      <p className="an-note">{!flat.length ? 'Completa una sesión para ver cuánto te concentras.'
        : best >= 0 ? <>Te concentras mejor en sesiones de <b>{PHRASES[best]}</b>.</>
          : groups.filter(group => group.rows.length >= 3).length < 2 ? 'Faltan sesiones de distinta duración para comparar.' : 'La duración casi no cambia tu enfoque.'}</p>
      {flat.length > 0 && (
        <div className="an-lengths" role="group" aria-label={`Enfoque de ${now.sessions > DOTS ? `las últimas ${DOTS} sesiones` : count(flat.length, 'sesión', 'sesiones')}. Flechas para recorrer, Intro para ver su día`} onKeyDown={event => moveBetweenMarks(event)} onFocus={rememberMark}>
          <div className="an-lengths-scale" aria-hidden="true"><small>100 %</small><small>{percent(floor)}</small></div>
          {groups.map((group, column) => (
            <div key={column} className="an-length" data-best={column === best ? '' : undefined}>
              <div className="an-dots">
                {group.focus !== null && <u style={{ '--y': height(group.focus) } as CSSProperties} />}
                {dots[column].map((row, order) => {
                  const at = index++, focus = focusShare(row.seconds, row.paused)!;
                  return <button key={row.session.id} type="button" className="unstyled-btn" data-mark="" data-analytics-point={row.mode} data-tip={`sesion:${at}`} tabIndex={at === 0 ? 0 : -1}
                    aria-label={`${shortDay(row.day)}, ${row.mode === 'chrono' ? 'Cronómetro' : 'Pomodoro'}, ${timeText(row.seconds)}, ${percent(focus)} de enfoque`}
                    style={{ '--x': (order + 0.5) / dots[column].length, '--y': height(focus) } as CSSProperties} onClick={() => onPickDay(row.day)} />;
                })}
              </div>
              <b>{group.focus === null ? '—' : percent(group.focus)}</b>
              <small>{NAMES[column]}</small>
            </div>
          ))}
        </div>
      )}
      {facts.length > 0 && <dl className="an-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    </Card>
  );
});
