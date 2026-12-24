import { memo } from 'react';
import { ratingScale, type StudyFilter, type StudyReport } from '../../lib/studyAnalytics';
import { Figure } from './Figure';
import { beforeNote, beforePhrase, count, headline, percent, timeText } from './text';

/** The sentence that opens the page, with the main figure in the middle of it, and the four or five figures that explain it. */
export const Summary = memo(function Summary({ report, filter, course, today, streak, best, whole }: {
  report: StudyReport;
  filter: StudyFilter;
  /** Name of the course of the filter. */
  course: string;
  today: number;
  streak: number;
  best: number;
  /** Study of the same days without filters, to say what part this is. */
  whole: number;
}) {
  const { now, previous, period } = report;
  const filtered = filter.course !== '' || filter.mode !== 'all';
  const words = headline(report, today, course);
  const before = beforePhrase(period, today);
  const note = (value: string, exists: boolean) => (exists ? beforeNote(period.unit, before, value) : '');
  const average = now.activeDays ? now.seconds / now.activeDays : 0;
  const averageBefore = previous.activeDays ? previous.seconds / previous.activeDays : 0;
  const length = report.elapsed.to - report.elapsed.from + 1;

  const figures = [
    filtered
      ? { label: 'Días con este estudio', value: `${now.activeDays} de ${length}`, note: note(String(previous.activeDays), previous.seconds > 0) }
      : now.goalDays > 0 && { label: 'Días con meta', value: `${now.metDays} de ${now.goalDays}`, note: note(String(previous.metDays), previous.seconds > 0) },
    filtered
      ? { label: 'Parte de tu estudio', value: whole > 0 ? percent(now.seconds / whole) : '—', note: whole > 0 ? `de ${timeText(whole)}` : '' }
      : { label: 'Racha actual', value: count(streak, 'día', 'días'), note: best > 0 ? `La mejor, ${count(best, 'día', 'días')}` : '' },
    { label: 'Por día de estudio', value: average ? timeText(average) : '—', note: note(timeText(averageBefore), averageBefore > 0) },
    { label: 'Sesiones', value: now.sessions.toLocaleString('es'), note: now.sessions ? `${timeText(now.meanSession)} de media` : '' },
    { label: 'Enfoque', value: now.focus === null ? '—' : percent(now.focus), note: note(percent(previous.focus ?? 0), previous.focus !== null), title: 'Parte de tus sesiones que no fue pausa' },
  ].filter(item => item !== false);

  return (
    <section className="an-summary" aria-label="Resumen">
      <h1>
        <span>{words.lead}{' '}</span>
        <Figure>{timeText(now.seconds)}</Figure>
        {(words.course || words.change) && <span>{' '}{[words.course, words.change].filter(Boolean).join(', ')}</span>}
      </h1>
      <dl>
        {figures.map(item => (
          <div key={item.label} title={'title' in item ? item.title : undefined}>
            <dt>{item.label}</dt>
            <dd><Figure>{item.value}</Figure>{item.note && <small>{item.note}</small>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
});

/** "14 de 20" */
export function ratingText(rating: number, session: Parameters<typeof ratingScale>[0]): string {
  const scale = ratingScale(session);
  return `${Math.round(rating * scale)} de ${scale}`;
}
