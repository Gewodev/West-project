import { memo, useEffect, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { focusShare, ratingScale, type Range, type StatTask, type StudyRow } from '../../lib/studyAnalytics';
import { Button, Card, IconButton, Switch } from '../ui/kit';
import { bucketTitle, type Series } from './StudyChart';
import { ratingText } from './Summary';
import { count, dateOf, percent, shortDay, timeText } from './text';

interface RatingChange { volmeter: number; evaluatedAt: string; isDistraction: boolean }
const STEP = 7;

/** The sessions behind the numbers, newest first, with their rating. */
export const SessionList = memo(function SessionList({ rows, selected, courses, tasks, hour12, onClear, onUpdate }: {
  rows: StudyRow[];
  /** Day or week picked in the chart. */
  selected: Range | null;
  courses: Map<string, Series>;
  tasks: StatTask[];
  hour12: boolean;
  onClear: () => void;
  onUpdate: (id: string, changes: RatingChange) => void;
}) {
  const [shown, setShown] = useState(STEP);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setShown(STEP); setOpen(null); }, [selected?.from, selected?.to]);
  const single = selected !== null && selected.from === selected.to;
  return (
    <Card className="an-card an-sessions" aria-label="Sesiones">
      <header className="an-head">
        <h2>{selected ? bucketTitle(selected) : 'Sesiones'}</h2>
        {selected
          ? <IconButton label="Quitar el día elegido" size={26} onClick={onClear}><X size={14} /></IconButton>
          : rows.length > 0 && <span className="an-aside">{rows.length.toLocaleString('es')}</span>}
      </header>
      {rows.length === 0 && <p className="an-none">{selected ? 'Ninguna sesión guardada.' : 'Ninguna sesión guardada en este periodo.'}</p>}
      <ul>
        {rows.slice(0, shown).map(row => {
          const { session } = row;
          const course = row.courses.map(id => courses.get(id)?.name).filter(Boolean).join(' y ');
          const title = session.taskTitle || tasks.find(task => task.id === session.taskId)?.title || session.title || course || 'Estudio libre';
          const time = dateOf(row.day) && new Date(row.start).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12 });
          const focus = focusShare(row.seconds, row.paused);
          const editing = open === session.id;
          return (
            <li key={session.id} data-off={row.distraction ? '' : undefined}>
              <div className="an-session">
                <i style={{ '--c': courses.get(row.courses[0])?.color || undefined } as CSSProperties} />
                <span className="an-session-text">
                  <b title={title}>{title}</b>
                  <small>{[single ? time : `${shortDay(row.day)}, ${time}`, title === course ? '' : course].filter(Boolean).join(', ')}</small>
                </span>
                <span className="an-session-time">
                  <b>{timeText(row.seconds)}</b>
                  <small>{row.distraction ? 'Distracción' : focus === null || !row.paused ? 'Sin pausas' : `${percent(focus)} enfoque`}</small>
                </span>
                <Button size="sm" variant={editing ? 'plain' : 'ghost'} aria-expanded={editing} aria-label={`${row.rating === null ? 'Evaluar' : `Nota ${ratingText(row.rating, session)}. Cambiar la de`} ${title}`}
                  onClick={() => setOpen(editing ? null : session.id)}>
                  {row.rating === null ? 'Evaluar' : `${Math.round(row.rating * ratingScale(session))}/${ratingScale(session)}`}
                </Button>
              </div>
              {editing && <RatingForm row={row} onCancel={() => setOpen(null)} onSave={changes => { onUpdate(session.id, changes); setOpen(null); }} />}
            </li>
          );
        })}
      </ul>
      {rows.length > shown && <Button variant="ghost" size="sm" onClick={() => setShown(value => value + STEP * 3)}>{`Ver ${count(Math.min(STEP * 3, rows.length - shown), 'más', 'más')}`}</Button>}
    </Card>
  );
});

function RatingForm({ row, onSave, onCancel }: { row: StudyRow; onSave: (changes: RatingChange) => void; onCancel: () => void }) {
  const scale = ratingScale(row.session);
  const [rating, setRating] = useState(Math.round((row.rating ?? 0.7) * scale));
  const [distraction, setDistraction] = useState(row.distraction);
  return (
    <form className="an-rating"
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } }}
      onSubmit={event => { event.preventDefault(); onSave({ volmeter: rating, evaluatedAt: new Date().toISOString(), isDistraction: distraction }); }}>
      <label>
        <span>¿Cómo te fue? <b>{rating} de {scale}</b></span>
        <input autoFocus type="range" className="w-slider" min={0} max={scale} value={rating} style={{ '--w-value': `${rating / scale * 100}%` } as CSSProperties}
          onChange={event => setRating(Number(event.target.value))} />
      </label>
      <div>
        <span>Fue una distracción</span>
        <Switch label="Fue una distracción" checked={distraction} onChange={setDistraction} />
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
        <Button size="sm" variant="primary" type="submit">Guardar</Button>
      </div>
    </form>
  );
}
