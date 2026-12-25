import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { addDays, parseISO } from 'date-fns';
import { useAppSlice, type Task } from '../../../../store/AppContext';
import { Button } from '../../../ui/kit';
import { useToday } from '../../data/clock';
import { dayKey, dueText } from '../../data/format';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { byUrgency, Check, courseName, tone, useCardSize, useRowMotion, useTasks } from './shared';

const UNDO_MS = 4500;
interface Held { status: Task['status']; leaving?: boolean }

/** Keeps a task that was just completed in its place for a moment, with its previous status. */
function useHeld() {
  const [held, setHeld] = useState<Record<string, Held>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const release = (id: string) => {
    clearTimeout(timers.current.get(id));
    setHeld(({ [id]: _, ...rest }) => rest);
  };
  const hold = (id: string, status: Task['status']) => {
    setHeld(old => ({ ...old, [id]: { status } }));
    timers.current.set(id, setTimeout(() => {
      setHeld(old => (old[id] ? { ...old, [id]: { status, leaving: true } } : old));
      timers.current.set(id, setTimeout(() => release(id), 200));
    }, UNDO_MS));
  };
  return { held, hold, release };
}

function QuickAdd({ onClose }: { onClose: () => void }) {
  const { addTask } = useAppSlice(['addTask']);
  const today = useToday();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState(0);
  const dates = [undefined, today, dayKey(addDays(parseISO(today), 1))];
  const label = ['Sin fecha', 'Hoy', 'Mañana'][when];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    addTask({ title: title.trim(), course: 'Sin curso', courseColor: '#888888', priority: 'medium', urgent: false, important: false, estimatedMinutes: 30, dueDate: dates[when] });
    setTitle('');
  };
  return (
    <form className="wa-add" onSubmit={submit} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      <input autoFocus value={title} onChange={event => setTitle(event.target.value)} placeholder="Nueva tarea" aria-label="Título de tarea rápida" enterKeyHint="done" />
      <button type="button" className="wa-add-when unstyled-btn" data-set={when > 0 || undefined} aria-label={`Fecha de entrega: ${label}. Cambiar`} title="Cambiar la fecha de entrega" onClick={() => setWhen((when + 1) % 3)}>{label}</button>
      <Button type="submit" size="sm" variant={title.trim() ? 'primary' : 'plain'} disabled={!title.trim()}>Añadir</Button>
    </form>
  );
}

export const Tareas = memo(function Tareas(_: WidgetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { height } = useCardSize(ref);
  const { updateTask, setFocusedTaskId, setNavigateTo } = useAppSlice(['updateTask', 'setFocusedTaskId', 'setNavigateTo']);
  const tasks = useTasks();
  const today = useToday();
  const { held, hold, release } = useHeld();
  /** When the form was opened. Tasks created since then stay on top while it is open. */
  const [adding, setAdding] = useState<string | null>(null);

  const rows = useMemo(() => {
    const compare = byUrgency(today);
    const isNew = (task: Task) => Number(Boolean(adding && task.createdAt >= adding));
    return tasks.filter(task => task.status !== 'completado' || held[task.id])
      .sort((a, b) => isNew(b) - isNew(a) || (isNew(a) ? b.createdAt.localeCompare(a.createdAt) : compare(a, b)));
  }, [tasks, held, adding, today]);
  const pending = tasks.reduce((sum, task) => sum + Number(task.status !== 'completado'), 0);
  useRowMotion(ref, rows.map(task => task.id).join());

  const compact = height > 0 && height < 200;
  const open = (task: Task) => { setFocusedTaskId(task.id); setNavigateTo('tareas'); };
  const toggle = (task: Task) => {
    if (task.status !== 'completado') { hold(task.id, task.status); updateTask(task.id, { status: 'completado' }); return; }
    updateTask(task.id, { status: held[task.id]?.status ?? 'inicio' });
    release(task.id);
  };

  return (
    <WidgetCard title="Tareas" className="wa-tasks"
      aside={pending > 0 && <button type="button" className="wa-link unstyled-btn" title="Ver todas" onClick={() => setNavigateTo('tareas')}>{pending} {pending === 1 ? 'pendiente' : 'pendientes'}</button>}
      action={{ label: adding ? 'Cerrar' : 'Añadir tarea rápida', 'aria-expanded': Boolean(adding), onClick: () => setAdding(adding ? null : new Date().toISOString()), children: adding ? <X size={16} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" /> }}>
      <div ref={ref} className="wa-tasks-body">
        {adding && <QuickAdd onClose={() => setAdding(null)} />}
        {rows.length > 0 ? (
          <FitList items={rows} row={compact ? 32 : 46} columnWidth={330} label="Tareas por urgencia" className={compact ? 'wa-task-compact' : ''}
            more={hidden => <button type="button" className="wa-link unstyled-btn" onClick={() => setNavigateTo('tareas')}>{hidden} más</button>}
            render={task => {
              const done = task.status === 'completado', due = dueText(task.dueDate, today), course = courseName(task);
              const steps = task.subtasks?.length ?? 0, ready = task.subtasks?.filter(step => step.done).length ?? 0;
              const details = [task.priority === 'high' && 'Prioridad alta', steps > 0 && `${ready} de ${steps} pasos`].filter(Boolean).join(', ');
              return (
                <li key={task.id} className="wa-task" data-row={task.id} data-done={done || undefined} data-leaving={held[task.id]?.leaving || undefined} data-new={adding && task.createdAt >= adding ? '' : undefined}>
                  <Check checked={done} high={task.priority === 'high'} progress={steps ? ready / steps : task.status === 'progreso' ? .5 : 0}
                    label={`Completar ${task.title}`} title={details || undefined} onChange={() => toggle(task)} />
                  <button type="button" className="wa-task-open unstyled-btn" title={task.title} onClick={() => open(task)}>
                    <span className="wh-row-text">
                      <b><span>{task.title}</span></b>
                      {!compact && course && <small><i className="wh-dot" style={tone(task.courseColor)} />{course}</small>}
                    </span>
                    {compact && course && <i className="wh-dot" style={tone(task.courseColor)} title={course} />}
                    {task.priority === 'high' && <span className="wa-sr">Prioridad alta</span>}
                    {!done && due && <span className="wa-due" data-tone={due.tone}>{due.text}</span>}
                  </button>
                  {done && <Button size="sm" variant="ghost" className="wa-undo" aria-label={`Deshacer: ${task.title}`} onClick={() => toggle(task)}>Deshacer</Button>}
                </li>
              );
            }} />
        ) : (
          <WidgetEmpty action={!adding && <Button size="sm" onClick={() => setAdding(new Date().toISOString())}>Añadir tarea</Button>}>
            {tasks.length ? 'Terminaste todo lo pendiente.' : 'Aquí verás tus tareas, primero las más urgentes.'}
          </WidgetEmpty>
        )}
      </div>
    </WidgetCard>
  );
});
