import { isShortcutCapturingOrCommitted, readCommandShortcuts, shortcutCommand, formatShortcutDisplay, COMMAND_SHORTCUT_EVENT } from '../../lib/commandShortcuts';
import { readScheduleShortcut, SCHEDULE_SHORTCUT_EVENT } from '../../lib/scheduleShortcut';
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  X, ChevronLeft, Search, FilePlus, NotebookPen, ListPlus, CalendarPlus,
  CalendarDays, ClipboardList, Timer, LayoutGrid, BookOpen, Music, Settings,
} from 'lucide-react';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { WorkspaceView } from '../../lib/desktopWorkspace';
import WestSelect from './WestSelect';

export const APP_COMMANDS = [
  ['new-note', 'Crear nota o apunte'],
  ['open-note', 'Abrir nota por curso'],
  ['new-task', 'Crear tarea'],
  ['event', 'Nuevo evento'],
  ['schedule', 'Consultar horario'],
  ['tasks', 'Abrir tareas'],
  ['study', 'Ir a Estudio'],
  ['planner', 'Abrir planificador'],
  ['courses', 'Abrir cursos'],
  ['music', 'Abrir música'],
  ['settings', 'Abrir ajustes'],
] as const;

export const COMMAND_META: Record<string, { icon: typeof Search; description: string }> = {
  'new-note': { icon: FilePlus, description: 'Captura una idea y elige su curso.' },
  'open-note': { icon: NotebookPen, description: 'Encuentra tus apuntes sin cambiar de vista.' },
  'new-task': { icon: ListPlus, description: 'Nombre, curso y prioridad en una ventana propia.' },
  event: { icon: CalendarPlus, description: 'Reserva una fecha y configura sus detalles.' },
  schedule: { icon: CalendarDays, description: 'Abre solo la imagen de tu horario.' },
  tasks: { icon: ClipboardList, description: 'Revisa pendientes y entregas.' },
  study: { icon: Timer, description: 'Continúa tu bloque de concentración.' },
  planner: { icon: LayoutGrid, description: 'Consulta eventos y sesiones.' },
  courses: { icon: BookOpen, description: 'Accede a temas, materiales y apuntes.' },
  music: { icon: Music, description: 'Abre tu biblioteca y reproducción.' },
  settings: { icon: Settings, description: 'Personaliza tu espacio de trabajo.' },
};

export const APP_COMMAND_EVENT = 'apheka:app-command';

type Props = {
  onNavigate: (view: WorkspaceView) => void;
  onOpenNote: (id: string) => void;
  onOpenTask: (id: string) => void;
};

function Panel({ initial, onClose, ...p }: Props & { initial: string; onClose: () => void }) {
  const snapshot = useAppSnapshot();
  const a = useAppSlice(['courses', 'notes', 'addNote', 'addTask']);
  const [action, setAction] = useState(initial);
  const [course, setCourse] = useState('');
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('medium');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const [bindings, setBindings] = useState<Record<string, string>>(() => ({
    ...readCommandShortcuts(),
    schedule: readScheduleShortcut(),
  }));
  useEffect(() => {
    const sync = () => setBindings({ ...readCommandShortcuts(), schedule: readScheduleShortcut() });
    window.addEventListener(COMMAND_SHORTCUT_EVENT, sync);
    window.addEventListener(SCHEDULE_SHORTCUT_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(COMMAND_SHORTCUT_EVENT, sync);
      window.removeEventListener(SCHEDULE_SHORTCUT_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const handleEscape = () => {
    if (action !== 'menu' && initial === 'menu') {
      setAction('menu');
      setError('');
      return;
    }
    onClose();
  };
  useDialogFocus(ref, true, handleEscape);

  const choose = (id: string) => {
    if (['new-note', 'open-note', 'new-task'].includes(id)) {
      setAction(id);
      setError('');
      return;
    }
    onClose();
    if (id === 'schedule') window.dispatchEvent(new Event('apheka:toggle-schedule-preview'));
    else if (id === 'event') {
      try { sessionStorage.setItem('apheka_create_event', '1'); } catch { /* ignore */ }
      p.onNavigate('planificacion');
      window.dispatchEvent(new Event('apheka:create-event'));
    } else {
      p.onNavigate(
        ({
          tasks: 'tareas',
          study: 'estudio',
          planner: 'planificacion',
          courses: 'cursos',
          music: 'musica',
          settings: 'ajustes',
        } as Record<string, WorkspaceView>)[id] || 'inicio'
      );
    }
  };

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    try {
      const c = a.courses.find(item => item.id === course);
      window.dispatchEvent(new Event('apheka:flush-editors'));
      if (action === 'new-task') {
        const before = new Set(snapshot().tasks.map(t => t.id));
        flushSync(() => {
          a.addTask({
            title: title.trim(),
            course: c?.name || 'Sin curso',
            courseColor: c?.color || '#8998a4',
            priority,
            urgent: false,
            important: false,
          });
        });
        const created = snapshot().tasks.find(t => !before.has(t.id));
        onClose();
        if (created) p.onOpenTask(created.id);
        else p.onNavigate('tareas');
      } else {
        let id = '';
        flushSync(() => {
          id = a.addNote({
            title: title.trim(),
            content: '',
            course: c?.name || '',
            courseColor: c?.color || '#8998a4',
            isCoursePrivate: !!c,
            isPinned: false,
            tags: [],
          });
        });
        onClose();
        p.onOpenNote(id);
      }
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const deferredQuery = useDeferredValue(query);
  const courseName = a.courses.find(c => c.id === course)?.name;
  const noteIndex = useMemo(
    () =>
      action === 'open-note'
        ? a.notes
            .filter(n => !n.deletedAt)
            .map(note => ({
              note,
              text: `${note.title} ${note.course} ${note.content.replace(/<[^>]*>/g, ' ')}`.toLocaleLowerCase(),
            }))
        : [],
    [a.notes, action]
  );
  const notes = useMemo(
    () =>
      noteIndex
        .filter(row => (!course || row.note.course === courseName) && row.text.includes(deferredQuery.toLocaleLowerCase()))
        .slice(0, 30)
        .map(row => row.note),
    [noteIndex, course, courseName, deferredQuery]
  );
  const commands = useMemo(
    () =>
      APP_COMMANDS.filter(([id, label]) =>
        (label + ' ' + COMMAND_META[id].description).toLocaleLowerCase().includes(query.toLocaleLowerCase())
      ),
    [query]
  );

  return createPortal(
    <div className="app-command-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="app-command-panel west-command-panel" role="dialog" aria-modal="true" aria-label="Comandos de West" ref={ref} tabIndex={-1}>
        <header>
          <div>
            {action !== 'menu' && (
              <button aria-label="Volver a comandos" onClick={() => setAction('menu')}>
                <ChevronLeft size={18} />
              </button>
            )}
            <div className="command-dialog-title">
              <small>{action === 'menu' ? 'Centro de comandos · West' : 'Acción rápida'}</small>
              <h2>{action === 'menu' ? '¿Qué quieres hacer ahora?' : APP_COMMANDS.find(c => c[0] === action)?.[1]}</h2>
              {action !== 'menu' && <p>{COMMAND_META[action]?.description}</p>}
            </div>
          </div>
          <button aria-label="Cerrar comandos" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        {action === 'menu' ? (
          <>
            <label className="command-palette-search">
              <Search size={16} />
              <input
                autoFocus
                aria-label="Buscar comando"
                placeholder="Buscar una acción o atajo…"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={event => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    ref.current?.querySelector<HTMLButtonElement>('.app-command-grid button')?.focus();
                  } else if (event.key === 'Enter' && commands.length) {
                    event.preventDefault();
                    choose(commands[0][0]);
                  }
                }}
              />
              <kbd>Esc</kbd>
            </label>

            <div
              className="app-command-grid west-command-grid"
              onKeyDown={event => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
                const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
                const at = buttons.indexOf(event.target as HTMLButtonElement);
                if (at < 0) return;
                event.preventDefault();
                buttons[
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? buttons.length - 1
                      : (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
                ]?.focus();
              }}
            >
              {commands.map(([id, label]) => {
                const Icon = COMMAND_META[id].icon;
                const sc = bindings[id];
                const showKbd = Boolean(sc && sc !== 'Desactivado');
                return (
                  <button key={id} type="button" onClick={() => choose(id)} className="west-command-card">
                    <span className="west-command-card-icon">
                      <Icon size={17} strokeWidth={1.65} />
                    </span>
                    <span className="west-command-card-copy">
                      <strong>{label}</strong>
                      <small>{COMMAND_META[id].description}</small>
                    </span>
                    {showKbd && <kbd className="west-command-card-kbd">{formatShortcutDisplay(sc).join(' + ')}</kbd>}
                  </button>
                );
              })}
              {!commands.length && <p className="command-empty">No hay acciones con ese nombre.</p>}
            </div>
          </>
        ) : (
          <form onSubmit={create}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>Curso</span>
              <WestSelect
                ariaLabel="Curso del comando"
                value={course}
                onChange={setCourse}
                options={[
                  { value: '', label: action === 'open-note' ? 'Todos los cursos' : 'Sin curso' },
                  ...a.courses.map(c => ({ value: c.id, label: c.name, color: c.color })),
                ]}
                style={{ width: '100%' }}
              />
            </div>
            {action === 'open-note' ? (
              <>
                <label>
                  <span><Search size={14} /> Buscar nota</span>
                  <input aria-label="Buscar nota del comando" value={query} onChange={e => setQuery(e.target.value)} />
                </label>
                <div className="app-command-results">
                  {notes.length ? (
                    notes.map(n => (
                      <button
                        type="button"
                        key={n.id}
                        onClick={() => {
                          onClose();
                          p.onOpenNote(n.id);
                        }}
                      >
                        <strong>{n.title || n.content.replace(/<[^>]*>/g, ' ').trim().slice(0, 90) || 'Apunte vacío'}</strong>
                        <small>{n.course || 'Nota personal'}</small>
                      </button>
                    ))
                  ) : (
                    <p>No hay notas que coincidan con este curso y búsqueda.</p>
                  )}
                </div>
              </>
            ) : (
              <>
                <label>
                  {action === 'new-task' ? 'Nombre de la tarea' : 'Nombre de la nota'}
                  <input aria-label="Nombre del comando" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
                </label>
                {action === 'new-task' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>Prioridad</span>
                    <WestSelect
                      ariaLabel="Prioridad del comando"
                      value={priority}
                      onChange={val => setPriority(val as typeof priority)}
                      options={[
                        { value: 'high', label: 'Alta', color: '#E11D48' },
                        { value: 'medium', label: 'Media', color: '#F59E0B' },
                        { value: 'low', label: 'Baja', color: '#10B981' },
                      ]}
                      style={{ width: '100%' }}
                    />
                  </div>
                )}
                <footer>
                  <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
                  <button type="submit" className="btn-primary" disabled={busy || !title.trim()}>
                    {action === 'new-task' ? 'Crear tarea' : 'Crear nota'}
                  </button>
                </footer>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </form>
        )}
      </section>
    </div>,
    document.body
  );
}

export default function AppCommandsPanel(p: Props) {
  const [action, setAction] = useState<string | null>(null);
  useEffect(() => {
    let bindings = readCommandShortcuts();
    const refreshBindings = () => { bindings = readCommandShortcuts(); };
    const storageBindings = (event: StorageEvent) => { if (event.key === 'pohu_command_shortcuts') refreshBindings(); };
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail || 'menu';
      if (['menu', 'new-note', 'open-note', 'new-task'].includes(id)) setAction(id);
      else {
        setAction(null);
        if (id === 'schedule') window.dispatchEvent(new Event('apheka:toggle-schedule-preview'));
        else if (id === 'event') {
          sessionStorage.setItem('apheka_create_event', '1');
          p.onNavigate('planificacion');
          window.dispatchEvent(new Event('apheka:create-event'));
        } else {
          p.onNavigate(
            ({
              tasks: 'tareas',
              study: 'estudio',
              planner: 'planificacion',
              courses: 'cursos',
              music: 'musica',
              settings: 'ajustes',
            } as Record<string, WorkspaceView>)[id] || 'inicio'
          );
        }
      }
    };
    const key = (e: KeyboardEvent) => {
      if (isShortcutCapturingOrCommitted(e.code)) {
        return;
      }
      const hasBlockingModal = Boolean(
        document.querySelector('[role=dialog][aria-modal=true]:not(.angu-settings-backdrop)')
      );
      const custom = shortcutCommand(e, bindings);
      if (
        custom &&
        !(e.target as Element)?.closest?.('input,textarea,select,[contenteditable=true]') &&
        !hasBlockingModal
      ) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(APP_COMMAND_EVENT, { detail: custom }));
        return;
      }
      if (
        e.defaultPrevented ||
        e.repeat ||
        !e.ctrlKey ||
        !e.shiftKey ||
        e.altKey ||
        e.metaKey ||
        e.code !== 'KeyP' ||
        (e.target as Element)?.closest?.('input,textarea,select,[contenteditable=true]') ||
        hasBlockingModal
      ) {
        return;
      }
      e.preventDefault();
      setAction('menu');
    };
    window.addEventListener(APP_COMMAND_EVENT, open);
    window.addEventListener('keydown', key);
    window.addEventListener(COMMAND_SHORTCUT_EVENT, refreshBindings);
    window.addEventListener('storage', storageBindings);
    return () => {
      window.removeEventListener(COMMAND_SHORTCUT_EVENT, refreshBindings);
      window.removeEventListener('storage', storageBindings);
      window.removeEventListener(APP_COMMAND_EVENT, open);
      window.removeEventListener('keydown', key);
    };
  }, [p.onNavigate]);
  return action ? <Panel key={action} {...p} initial={action} onClose={() => setAction(null)} /> : null;
}
