import { memo, useMemo, useState } from 'react';
import { useAppSlice, type Course } from '../../../../store/AppContext';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';

const DAY = 86_400_000;
/** Same steps as the review in Cursos. */
const GRADES = [
  { id: 'again', label: 'Otra vez', delay: 10 * 60_000 },
  { id: 'hard', label: 'Difícil', delay: DAY },
  { id: 'good', label: 'Bien', delay: 3 * DAY },
  { id: 'easy', label: 'Fácil', delay: 7 * DAY },
] as const;

function dueCards(courses: Course[], now: number) {
  return courses.flatMap(course => (Array.isArray(course.studyTopics) ? course.studyTopics : []).flatMap(topic =>
    (Array.isArray(topic.flashcards) ? topic.flashcards : []).filter(card => card?.question && (card.nextReview || 0) <= now).map(card => ({ course, topic, card }))))
    .sort((a, b) => (a.card.nextReview || 0) - (b.card.nextReview || 0));
}

export const Tarjetas = memo(function Tarjetas(_: WidgetProps) {
  const { courses = [], updateCourse, setNavigateTo } = useAppSlice(['courses', 'updateCourse', 'setNavigateTo']);
  const [turned, setTurned] = useState<string | null>(null);
  // Cards that come due while the widget is open join after the next answer.
  const due = useMemo(() => dueCards(courses, Date.now()), [courses]);
  const total = useMemo(() => courses.some(course => course.studyTopics?.some(topic => topic.flashcards?.length)), [courses]);
  const item = due[0];
  if (!item) {
    return (
      <WidgetCard title="Tarjetas"><WidgetEmpty action={!total && <button type="button" className="btn-secondary" onClick={() => setNavigateTo('cursos')}>Ir a Cursos</button>}>
        {total ? 'Estás al día. Te avisaremos aquí cuando toque repasar.' : 'Crea tarjetas en un tema de tus cursos y repásalas desde aquí.'}
      </WidgetEmpty></WidgetCard>
    );
  }
  const { course, topic, card } = item;
  const shown = turned === card.id;
  const grade = (delay: number) => {
    const now = Date.now();
    updateCourse(course.id, {
      studyTopics: course.studyTopics!.map(entry => (entry.id !== topic.id ? entry : {
        ...entry, flashcards: entry.flashcards!.map(other => (other.id === card.id ? { ...other, lastReviewed: now, nextReview: now + delay } : other)),
      })),
    });
    setTurned(null);
  };
  return (
    <WidgetCard title="Tarjetas" aside={`${due.length} por repasar`} className="wv-cards">
      <button key={card.id} type="button" className="unstyled-btn wv-card" data-turned={shown || undefined} onClick={() => setTurned(shown ? null : card.id)} aria-label={shown ? 'Ver la pregunta' : 'Ver la respuesta'}>
        <span className="wv-card-side" aria-hidden={shown}><b>{card.question}</b></span>
        <span className="wv-card-side" data-back="" aria-hidden={!shown}><b>{card.answer}</b></span>
      </button>
      {shown ? (
        <div className="wv-grades" role="group" aria-label="¿Qué tal te fue?">
          {GRADES.map(({ id, label, delay }) => <button key={id} type="button" className="unstyled-btn" onClick={() => grade(delay)}>{label}</button>)}
        </div>
      ) : <p className="wv-card-foot"><i className="wh-dot" style={{ background: course.color }} />{course.name}<span>Toca para ver la respuesta</span></p>}
    </WidgetCard>
  );
});
