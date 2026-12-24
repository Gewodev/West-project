import { memo, useEffect, useState, type FormEvent } from 'react';
import { addDays, parseISO } from 'date-fns';
import { ArrowUp, Check } from 'lucide-react';
import { useAppSlice } from '../../../../store/AppContext';
import { Segmented } from '../../../ui/kit';
import { useToday } from '../../data/clock';
import { dayKey } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const KINDS = [{ value: 'task', label: 'Tarea' }, { value: 'note', label: 'Nota' }] as const;
const DUE = [['', 'Sin fecha'], [0, 'Hoy'], [1, 'Mañana'], [7, 'En 7 días']] as const;

export const Captura = memo(function Captura(_: WidgetProps) {
  const { addTask, addNote } = useAppSlice(['addTask', 'addNote']);
  const today = useToday();
  const [kind, setKind] = useState<'task' | 'note'>('task');
  const [due, setDue] = useState<(typeof DUE)[number][0]>('');
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(''), 2400);
    return () => clearTimeout(timer);
  }, [saved]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const title = text.trim();
    if (!title) return;
    if (kind === 'task') {
      addTask({ title, course: '', courseColor: '', priority: 'none', urgent: false, important: false, dueDate: due === '' ? undefined : dayKey(addDays(parseISO(today), due)) });
    } else {
      addNote({ title, content: '', course: '', courseColor: '', isPinned: false });
    }
    setText('');
    setSaved(kind === 'task' ? 'Tarea guardada' : 'Nota guardada');
  };
  return (
    <WidgetCard plain title="Captura rápida" className="wv-capture">
      <form onSubmit={submit}>
        <label className="wv-field">
          <input value={text} onChange={event => setText(event.target.value)} placeholder={kind === 'task' ? '¿Qué tienes que hacer?' : 'Título de la nota'} aria-label={kind === 'task' ? 'Tarea nueva' : 'Nota nueva'} autoComplete="off" />
          <button type="submit" className="unstyled-btn" aria-label="Guardar" disabled={!text.trim()}><ArrowUp size={16} strokeWidth={2.4} /></button>
        </label>
        <div className="wv-capture-row">
          <Segmented size="sm" label="Qué guardar" options={KINDS} value={kind} onChange={setKind} />
          {saved ? <span role="status" className="wv-saved"><Check size={14} strokeWidth={2.6} />{saved}</span>
            : kind === 'task' && <span className="w-chips" role="group" aria-label="Vence">{DUE.slice(1).map(([value, label]) => <button key={label} type="button" className="unstyled-btn" aria-pressed={due === value} onClick={() => setDue(due === value ? '' : value)}>{label}</button>)}</span>}
        </div>
      </form>
    </WidgetCard>
  );
});
