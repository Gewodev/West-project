import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Command, Keyboard, Play, Search, X } from 'lucide-react';
import {
  COMMAND_KEYS,
  COMMAND_SHORTCUT_EVENT,
  readCommandShortcuts,
  saveCommandShortcut,
} from '../../lib/commandShortcuts';
import { APP_COMMANDS, APP_COMMAND_EVENT, COMMAND_META } from './AppCommandsPanel';
import {
  readScheduleShortcut,
  saveScheduleShortcut,
  SCHEDULE_SHORTCUTS,
  SCHEDULE_COMMAND_EVENT,
} from '../../lib/scheduleShortcut';

const groupOf = (id: string) =>
  ['new-note', 'new-task', 'event'].includes(id)
    ? 'Crear'
    : id === 'open-note' || id === 'schedule'
      ? 'Consultar'
      : 'Navegar';

const WORKSPACE_SHORTCUTS: ReadonlyArray<{ label: string; keys: string[]; hint: string }> = [
  { label: 'Búsqueda y captura rápida', keys: ['Ctrl', 'K'], hint: 'Notas, tareas, música y comandos /' },
  { label: 'Centro de comandos', keys: ['Ctrl', 'Mayús', 'P'], hint: 'Ejecuta cualquier acción al instante' },
  { label: 'Abrir ajustes', keys: ['Ctrl', ','], hint: 'Preferencias del espacio de trabajo' },
  { label: 'Mostrar u ocultar barra lateral', keys: ['Ctrl', 'B'], hint: 'Alterna el panel de navegación' },
  { label: 'Navegación rápida de vistas', keys: ['Ctrl', '1–6'], hint: 'Inicio, Notas, Estudio, Tareas, Cursos, Planificador' },
  { label: 'Salir o cerrar ventana actual', keys: ['Esc'], hint: 'Cierra ajustes, diálogos, buscador y paneles' },
];

function KbdCombo({ combo }: { combo: string | string[] }) {
  const parts = Array.isArray(combo) ? combo : combo.split('+').map(s => s.trim()).filter(Boolean);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
      {parts.map((part, i) => (
        <kbd
          key={`${part}-${i}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: 22,
            height: 22,
            padding: '0 6px',
            borderRadius: 6,
            border: '1px solid var(--line-strong)',
            background: 'var(--surface-1)',
            color: 'var(--ink)',
            fontSize: 11,
            fontWeight: 560,
            fontFamily: 'var(--font-mono)',
            letterSpacing: '0.01em',
            lineHeight: 1,
          }}
        >
          {part}
        </kbd>
      ))}
    </span>
  );
}

export default function CommandsSettings() {
  const [shortcut, setShortcut] = useState(readScheduleShortcut);
  const [keys, setKeys] = useState(readCommandShortcuts);
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('Todos');
  const [error, setError] = useState('');

  useEffect(() => {
    const refresh = () => setKeys(readCommandShortcuts());
    window.addEventListener(COMMAND_SHORTCUT_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(COMMAND_SHORTCUT_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const commands = useMemo(
    () =>
      APP_COMMANDS.filter(
        ([id, label]) =>
          (group === 'Todos' || groupOf(id) === group) &&
          (label + ' ' + COMMAND_META[id].description).toLocaleLowerCase().includes(query.toLocaleLowerCase())
      ),
    [query, group]
  );

  const save = (id: string, key: string) => {
    try {
      saveCommandShortcut(id, key);
      setKeys(readCommandShortcuts());
      setEditing(null);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section
      className="settings-commands commands-refined"
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
    >
      {/* ─── Workspace Core Shortcuts Reference ─── */}
      <div
        className="bento-card"
        data-settings-title="Atajos del espacio de trabajo"
        style={{
          padding: '18px 20px',
          border: '1px solid var(--line)',
          borderRadius: 12,
          background: 'var(--canvas)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--surface-1)',
              color: 'var(--ink-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Command size={14.5} strokeWidth={1.65} />
          </span>
          <div>
            <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 610, color: 'var(--ink)' }}>
              Atajos esenciales
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--ink-3)' }}>
              Activos en todo el espacio de trabajo.
            </p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 8 }}>
          {WORKSPACE_SHORTCUTS.map(item => (
            <div
              key={item.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '9px 12px',
                borderRadius: 9,
                border: '1px solid var(--line-soft)',
                background: 'var(--surface-1)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 560, color: 'var(--ink)', lineHeight: 1.3 }}>
                  {item.label}
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.hint}
                </div>
              </div>
              <KbdCombo combo={item.keys} />
            </div>
          ))}
        </div>
      </div>

      {/* ─── Quick Schedule Peek Shortcut ─── */}
      <div
        className="bento-card"
        data-settings-title="Horario rápido"
        style={{
          padding: '15px 20px',
          border: '1px solid var(--line)',
          borderRadius: 12,
          background: 'var(--canvas)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--surface-1)',
              color: 'var(--ink-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CalendarDays size={14.5} strokeWidth={1.65} />
          </span>
          <div>
            <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 610, color: 'var(--ink)' }}>
              Horario rápido
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--ink-3)' }}>
              Consulta tu horario flotante desde cualquier vista.
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select
            aria-label="Atajo del horario"
            value={shortcut}
            onChange={e => {
              saveScheduleShortcut(e.target.value);
              setShortcut(e.target.value);
            }}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--surface-1)',
              color: 'var(--ink)',
              fontSize: 12,
              fontFamily: 'var(--font-mono)',
            }}
          >
            {SCHEDULE_SHORTCUTS.map(key => (
              <option key={key}>{key}</option>
            ))}
          </select>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 30, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            onClick={() => window.dispatchEvent(new Event(SCHEDULE_COMMAND_EVENT))}
          >
            <Play size={11.5} strokeWidth={1.8} /> Abrir
          </button>
        </div>
      </div>

      {/* ─── Customizable Actions & Shortcuts ─── */}
      <div
        className="bento-card"
        data-settings-title="Acciones y atajos"
        style={{
          padding: '18px 20px',
          border: '1px solid var(--line)',
          borderRadius: 12,
          background: 'var(--canvas)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                border: '1px solid var(--line)',
                background: 'var(--surface-1)',
                color: 'var(--ink-2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Keyboard size={14.5} strokeWidth={1.65} />
            </span>
            <div>
              <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 610, color: 'var(--ink)' }}>
                Acciones y atajos personalizados
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--ink-3)' }}>
                Ejecuta una acción o asígnale una combinación propia (Ctrl + Alt + letra).
              </p>
            </div>
          </div>
          <KbdCombo combo={['Ctrl', 'Mayús', 'P']} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <label
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              flex: '1 1 200px',
              maxWidth: 300,
            }}
          >
            <Search size={13.5} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)', pointerEvents: 'none' }} />
            <input
              aria-label="Buscar comandos en ajustes"
              placeholder="Filtrar acción…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={{
                width: '100%',
                height: 31,
                paddingLeft: 30,
                paddingRight: 10,
                borderRadius: 8,
                border: '1px solid var(--line)',
                background: 'var(--surface-1)',
                color: 'var(--ink)',
                fontSize: 12.5,
              }}
            />
          </label>

          <div
            role="group"
            aria-label="Tipo de comando"
            style={{
              display: 'inline-flex',
              gap: 3,
              padding: 3,
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--surface-1)',
            }}
          >
            {['Todos', 'Crear', 'Consultar', 'Navegar'].map(name => {
              const active = group === name;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGroup(name)}
                  style={{
                    height: 25,
                    padding: '0 10px',
                    borderRadius: 6,
                    fontSize: 11.5,
                    fontWeight: active ? 600 : 480,
                    cursor: 'pointer',
                    border: active ? '1px solid var(--line-strong)' : '1px solid transparent',
                    background: active ? 'var(--canvas)' : 'transparent',
                    color: active ? 'var(--ink)' : 'var(--ink-3)',
                  }}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {commands.map(([id, label]) => {
            const Icon = COMMAND_META[id].icon;
            const key = keys[id] && keys[id] !== 'Desactivado' ? keys[id] : null;
            const isEditing = editing === id;

            return (
              <article
                key={id}
                data-editing={isEditing}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '9px 12px',
                  borderRadius: 9,
                  border: isEditing ? '1px solid var(--accent)' : '1px solid var(--line-soft)',
                  background: 'var(--surface-1)',
                }}
              >
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent(APP_COMMAND_EVENT, { detail: id }))}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    textAlign: 'left',
                    minWidth: 0,
                    flex: 1,
                    color: 'inherit',
                  }}
                >
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 7,
                      border: '1px solid var(--line)',
                      background: 'var(--canvas)',
                      color: 'var(--ink-2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={14} strokeWidth={1.65} />
                  </span>
                  <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                    <strong style={{ fontSize: 12.5, fontWeight: 580, color: 'var(--ink)', lineHeight: 1.3 }}>
                      {label}
                    </strong>
                    <small style={{ fontSize: 11, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {COMMAND_META[id].description}
                    </small>
                  </span>
                </button>

                {id === 'schedule' ? (
                  <KbdCombo combo={shortcut === 'Desactivado' ? ['Sin atajo'] : shortcut} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                    {isEditing ? (
                      <>
                        <input
                          autoFocus
                          readOnly
                          aria-label={'Capturar atajo de ' + label}
                          value="Pulsa Ctrl + Alt + letra"
                          style={{
                            height: 27,
                            width: 158,
                            padding: '0 8px',
                            borderRadius: 7,
                            border: '1px solid var(--accent)',
                            background: 'var(--canvas)',
                            color: 'var(--ink)',
                            fontSize: 11.5,
                            fontFamily: 'var(--font-mono)',
                            textAlign: 'center',
                          }}
                          onKeyDown={event => {
                            event.stopPropagation();
                            event.preventDefault();
                            if (event.key === 'Escape') {
                              setEditing(null);
                              setError('');
                              return;
                            }
                            if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return;
                            const nextKey = 'Ctrl+Alt+' + event.code.slice(3);
                            if (
                              event.ctrlKey &&
                              event.altKey &&
                              !event.shiftKey &&
                              !event.metaKey &&
                              !event.getModifierState('AltGraph') &&
                              /^Key[A-Z]$/.test(event.code) &&
                              COMMAND_KEYS.includes(nextKey)
                            ) {
                              save(id, nextKey);
                            } else {
                              setError('Usa Ctrl + Alt y una letra. H está reservado para el horario.');
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          aria-label="Cancelar cambio de atajo"
                          onClick={() => {
                            setEditing(null);
                            setError('');
                          }}
                          style={{ width: 26, height: 26, minHeight: 26, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                          <X size={12.5} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-label={'Personalizar atajo de ' + label}
                          onClick={() => {
                            setEditing(id);
                            setError('');
                          }}
                          style={{
                            background: 'transparent',
                            border: key ? 'none' : '1px dashed var(--line-strong)',
                            borderRadius: 7,
                            padding: key ? 0 : '4px 9px',
                            cursor: 'pointer',
                            fontSize: 11.5,
                            color: 'var(--ink-3)',
                            display: 'inline-flex',
                            alignItems: 'center',
                          }}
                        >
                          {key ? <KbdCombo combo={key} /> : <span>Asignar</span>}
                        </button>
                        {key && (
                          <button
                            type="button"
                            className="btn-secondary"
                            aria-label={'Quitar atajo de ' + label}
                            title="Quitar atajo"
                            onClick={() => save(id, 'Desactivado')}
                            style={{ width: 24, height: 24, minHeight: 24, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)' }}
                          >
                            <X size={11.5} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {!commands.length && (
            <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--ink-3)' }}>
              No hay comandos que coincidan. Prueba otro nombre.
            </p>
          )}
        </div>

        {editing && (
          <p role="status" style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-2)' }}>
            Pulsa tu combinación (Ctrl + Alt + letra). Escape cancela; los atajos repetidos se rechazan.
          </p>
        )}
        {error && (
          <p role="alert" style={{ margin: 0, fontSize: 11.5, color: '#e5484d' }}>
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

