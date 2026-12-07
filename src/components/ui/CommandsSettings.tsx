import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Command, Keyboard, Play, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  COMMAND_SHORTCUT_EVENT,
  buildShortcutString,
  findShortcutConflict,
  formatShortcutDisplay,
  isModifierKey,
  keyTokenFromEvent,
  markShortcutCommitted,
  readCommandShortcuts,
  saveCommandShortcut,
  validateShortcut,
} from '../../lib/commandShortcuts';
import { APP_COMMANDS, APP_COMMAND_EVENT, COMMAND_META } from './AppCommandsPanel';
import {
  readScheduleShortcut,
  saveScheduleShortcut,
  SCHEDULE_COMMAND_EVENT,
  SCHEDULE_SHORTCUT_EVENT,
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

function KbdCombo({ combo, accent = false }: { combo: string | string[]; accent?: boolean }) {
  const parts = Array.isArray(combo) ? combo : formatShortcutDisplay(combo);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, flexWrap: 'wrap' }}>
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
            border: accent ? '1px solid var(--accent)' : '1px solid var(--line-strong)',
            background: accent ? 'color-mix(in srgb, var(--accent) 16%, var(--canvas))' : 'var(--surface-1)',
            color: accent ? 'var(--ink)' : 'var(--ink)',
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

/**
 * Interactive chord recorder:
 * - Click to begin capturing.
 * - Hold modifiers + key on the keyboard OR click Ctrl/Mayús/Alt pills and press a letter/number (or F1–F12).
 * - Stages the peak valid combination while held and saves automatically as soon as all keys are released
 *   (or immediately on Enter / clicking "Guardar").
 * - Shows validation or conflict reasons inline immediately below the row.
 */
function ShortcutCaptureBox({
  ariaLabel,
  commandId,
  scheduleShortcut,
  onSave,
  onCancel,
  onInvalid,
  onPreviewChange,
}: {
  ariaLabel: string;
  commandId: string;
  scheduleShortcut: string;
  onSave: (shortcut: string) => void;
  onCancel: () => void;
  onInvalid: (msg: string) => void;
  onPreviewChange?: (combo: string | null) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const onSaveRef = useRef(onSave);
  const onCancelRef = useRef(onCancel);
  const onInvalidRef = useRef(onInvalid);
  const onPreviewRef = useRef(onPreviewChange);
  onSaveRef.current = onSave;
  onCancelRef.current = onCancel;
  onInvalidRef.current = onInvalid;
  onPreviewRef.current = onPreviewChange;
  const [liveMods, setLiveMods] = useState<string[]>([]);
  const [stagedCombo, setStagedCombo] = useState<string | null>(null);
  const [armedMods, setArmedMods] = useState({ ctrl: false, shift: false, alt: false });
  const armedRef = useRef(armedMods);
  armedRef.current = armedMods;
  const pressedCodesRef = useRef<Set<string>>(new Set());
  const heldKeyRef = useRef<{ code: string; token: string } | null>(null);
  const stagedRef = useRef<{ combo: string; lastCode: string } | null>(null);

  const modsFromFlags = (flags: { ctrl: boolean; shift: boolean; alt: boolean; meta?: boolean }) => {
    const parts: string[] = [];
    if (flags.ctrl) parts.push('Ctrl');
    if (flags.shift) parts.push('Mayús');
    if (flags.alt) parts.push('Alt');
    if (flags.meta) parts.push('Meta');
    return parts;
  };

  const commitStaged = (sourceCode = '') => {
    const staged = stagedRef.current;
    if (!staged) return false;
    stagedRef.current = null;
    setStagedCombo(null);
    setLiveMods([]);
    heldKeyRef.current = null;
    pressedCodesRef.current.clear();
    markShortcutCommitted(sourceCode || staged.lastCode);
    onInvalidRef.current('');
    onPreviewRef.current?.(staged.combo);
    onSaveRef.current(staged.combo);
    return true;
  };

  useEffect(() => {
    boxRef.current?.focus();
    document.body.dataset.capturingShortcut = 'true';

    const evaluateCandidate = (
      effMods: { ctrl: boolean; shift: boolean; alt: boolean; meta: boolean },
      token: string,
      code: string
    ) => {
      const candidate = buildShortcutString(effMods, token);
      const check = validateShortcut(candidate);
      if (!check.ok) {
        stagedRef.current = null;
        setStagedCombo(null);
        onPreviewRef.current?.(null);
        onInvalidRef.current(check.error);
        return;
      }
      const conflictId = findShortcutConflict(check.normalized, commandId, scheduleShortcut);
      if (conflictId) {
        const conflictLabel =
          conflictId === 'schedule'
            ? 'Horario rápido'
            : APP_COMMANDS.find(([cId]) => cId === conflictId)?.[1] || 'otro comando';
        stagedRef.current = null;
        setStagedCombo(null);
        onPreviewRef.current?.(null);
        onInvalidRef.current(`Ese atajo ya lo usa «${conflictLabel}». Elige otra combinación.`);
        return;
      }
      stagedRef.current = { combo: check.normalized, lastCode: code };
      setStagedCombo(check.normalized);
      onInvalidRef.current('');
      onPreviewRef.current?.(check.normalized);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();

      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
        stagedRef.current = null;
        heldKeyRef.current = null;
        pressedCodesRef.current.clear();
        setLiveMods([]);
        setStagedCombo(null);
        onPreviewRef.current?.(null);
        onCancelRef.current();
        return;
      }

      if (event.key === 'Enter' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && stagedRef.current) {
        commitStaged(event.code || '');
        return;
      }

      if (event.repeat) return;

      const physicalCode = event.code || event.key;
      if (physicalCode) pressedCodesRef.current.add(physicalCode);

      const armed = armedRef.current;
      const effMods = {
        ctrl: event.ctrlKey || armed.ctrl || pressedCodesRef.current.has('ControlLeft') || pressedCodesRef.current.has('ControlRight'),
        shift: event.shiftKey || armed.shift || pressedCodesRef.current.has('ShiftLeft') || pressedCodesRef.current.has('ShiftRight'),
        alt: event.altKey || armed.alt || pressedCodesRef.current.has('AltLeft') || pressedCodesRef.current.has('AltRight'),
        meta: event.metaKey || pressedCodesRef.current.has('MetaLeft') || pressedCodesRef.current.has('MetaRight'),
      };

      if (isModifierKey(event)) {
        setLiveMods(modsFromFlags(effMods));
        // Support key-first chords if user pressed the letter slightly before Ctrl/Alt
        if (heldKeyRef.current && pressedCodesRef.current.has(heldKeyRef.current.code)) {
          evaluateCandidate(effMods, heldKeyRef.current.token, heldKeyRef.current.code);
        }
        return;
      }

      const token = keyTokenFromEvent(event);
      if (!token) {
        stagedRef.current = null;
        setStagedCombo(null);
        onPreviewRef.current?.(null);
        onInvalidRef.current('Esa tecla no es compatible como atajo. Prueba Ctrl/Alt + letra, número o F1–F12.');
        return;
      }

      heldKeyRef.current = { code: physicalCode, token };
      setLiveMods(modsFromFlags(effMods));
      evaluateCandidate(effMods, token, physicalCode);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      const physicalCode = event.code || event.key;
      if (physicalCode) pressedCodesRef.current.delete(physicalCode);
      if (heldKeyRef.current?.code === physicalCode) heldKeyRef.current = null;

      if (!event.ctrlKey) {
        pressedCodesRef.current.delete('ControlLeft');
        pressedCodesRef.current.delete('ControlRight');
      }
      if (!event.shiftKey) {
        pressedCodesRef.current.delete('ShiftLeft');
        pressedCodesRef.current.delete('ShiftRight');
      }
      if (!event.altKey) {
        pressedCodesRef.current.delete('AltLeft');
        pressedCodesRef.current.delete('AltRight');
      }
      if (!event.metaKey) {
        pressedCodesRef.current.delete('MetaLeft');
        pressedCodesRef.current.delete('MetaRight');
      }

      const armed = armedRef.current;
      const anyModDown = event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
      setLiveMods(modsFromFlags({
        ctrl: event.ctrlKey || armed.ctrl,
        shift: event.shiftKey || armed.shift,
        alt: event.altKey || armed.alt,
        meta: event.metaKey,
      }));

      // Save cleanly once both/all pressed physical keys are released
      if (stagedRef.current && pressedCodesRef.current.size === 0 && !anyModDown) {
        commitStaged(physicalCode);
      }
    };

    const onBlur = () => {
      pressedCodesRef.current.clear();
      heldKeyRef.current = null;
      if (stagedRef.current) {
        commitStaged();
      } else {
        setLiveMods([]);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      delete document.body.dataset.capturingShortcut;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [commandId, scheduleShortcut]);

  const displayedMods = liveMods.length > 0 ? liveMods : modsFromFlags(armedMods);
  const toggleArm = (mod: 'ctrl' | 'shift' | 'alt') => {
    setArmedMods(prev => {
      const next = { ...prev, [mod]: !prev[mod] };
      armedRef.current = next;
      return next;
    });
    boxRef.current?.focus();
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
        {([
          ['ctrl', 'Ctrl'],
          ['shift', 'Mayús'],
          ['alt', 'Alt'],
        ] as const).map(([key, label]) => {
          const active = armedMods[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              title={`Combinar ${label} con una tecla`}
              onMouseDown={e => e.preventDefault()}
              onClick={() => toggleArm(key)}
              style={{
                height: 24,
                minHeight: 24,
                padding: '0 7px',
                borderRadius: 6,
                border: active ? '1px solid var(--accent)' : '1px solid var(--line)',
                background: active ? 'color-mix(in srgb, var(--accent) 18%, var(--canvas))' : 'var(--canvas)',
                color: active ? 'var(--ink)' : 'var(--ink-3)',
                fontSize: 10.5,
                fontWeight: active ? 620 : 500,
                fontFamily: 'var(--font-mono)',
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div
        ref={boxRef}
        tabIndex={0}
        role="textbox"
        aria-label={ariaLabel}
        data-editing="true"
        data-captured-combo={stagedCombo || undefined}
        onClick={() => boxRef.current?.focus()}
        style={{
          minHeight: 28,
          minWidth: 162,
          padding: '3px 9px',
          borderRadius: 7,
          border: stagedCombo ? '1px solid #10b981' : '1px solid var(--accent)',
          background: stagedCombo
            ? 'color-mix(in srgb, #10b981 12%, var(--canvas))'
            : 'color-mix(in srgb, var(--accent) 8%, var(--canvas))',
          boxShadow: stagedCombo
            ? '0 0 0 2px color-mix(in srgb, #10b981 22%, transparent)'
            : '0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          outline: 'none',
          cursor: 'pointer',
        }}
      >
        {stagedCombo ? (
          <KbdCombo combo={stagedCombo} accent />
        ) : displayedMods.length > 0 ? (
          <>
            <KbdCombo combo={displayedMods} accent />
            <span style={{ fontSize: 10, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
              + tecla…
            </span>
          </>
        ) : (
          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>
            Pulsa combinación…
          </span>
        )}
      </div>

      {stagedCombo && (
        <button
          type="button"
          className="btn-primary"
          aria-label="Guardar atajo"
          title="Guardar atajo"
          onClick={() => commitStaged()}
          style={{
            height: 26,
            minHeight: 26,
            padding: '0 9px',
            fontSize: 11,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <Check size={11.5} />
          <span>Guardar</span>
        </button>
      )}

      <button
        type="button"
        className="btn-secondary"
        aria-label="Cancelar cambio de atajo"
        title="Cancelar (Esc)"
        onClick={onCancel}
        style={{ width: 26, height: 26, minHeight: 26, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <X size={12.5} />
      </button>
    </div>
  );
}

export default function CommandsSettings() {
  const [shortcut, setShortcut] = useState(readScheduleShortcut);
  const [keys, setKeys] = useState(readCommandShortcuts);
  const [editing, setEditing] = useState<string | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [savedFeedbackId, setSavedFeedbackId] = useState<string | null>(null);
  const savedTimerRef = useRef<number | null>(null);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('Todos');
  const [error, setError] = useState('');

  useEffect(() => {
    const refresh = () => {
      setKeys(readCommandShortcuts());
      setShortcut(readScheduleShortcut());
    };
    window.addEventListener(COMMAND_SHORTCUT_EVENT, refresh);
    window.addEventListener(SCHEDULE_SHORTCUT_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      window.removeEventListener(COMMAND_SHORTCUT_EVENT, refresh);
      window.removeEventListener(SCHEDULE_SHORTCUT_EVENT, refresh);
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

  const startEditing = (targetKey: string) => {
    setEditing(targetKey);
    setPendingPreview(null);
    setError('');
  };

  const stopEditing = () => {
    setEditing(null);
    setPendingPreview(null);
    setError('');
  };

  const save = (id: string, key: string, targetFeedbackId = id) => {
    try {
      const normalizedId = id === 'schedule-top' ? 'schedule' : id;
      if (normalizedId === 'schedule') {
        saveScheduleShortcut(key);
        setShortcut(readScheduleShortcut());
      } else {
        saveCommandShortcut(normalizedId, key, [shortcut]);
        setKeys(readCommandShortcuts());
      }
      setEditing(null);
      setPendingPreview(null);
      setError('');
      setSavedFeedbackId(targetFeedbackId);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSavedFeedbackId(null), 2400);
      if (key === 'Desactivado') {
        toast.success('Atajo quitado');
      } else {
        toast.success(`Atajo guardado: ${formatShortcutDisplay(key).join(' + ')}`);
      }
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

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 8 }}>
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

      {/* ─── Quick Schedule Peek Shortcut (capture + Guardar) ─── */}
      <div
        className="bento-card"
        data-settings-title="Horario rápido"
        data-editing={editing === 'schedule-top' ? 'true' : undefined}
        style={{
          padding: '15px 20px',
          border: editing === 'schedule-top' ? '1px solid var(--accent)' : '1px solid var(--line)',
          borderRadius: 12,
          background: 'var(--canvas)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{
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
                Consulta tu horario flotante desde cualquier vista. Haz clic en el atajo, combina tus teclas y suéltalas para guardar.
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            {editing === 'schedule-top' ? (
              <ShortcutCaptureBox
                key="schedule-top"
                ariaLabel="Capturar atajo de Horario rápido"
                commandId="schedule"
                scheduleShortcut={shortcut}
                onSave={combo => save('schedule', combo, 'schedule-top')}
                onCancel={stopEditing}
                onInvalid={msg => setError(msg)}
                onPreviewChange={setPendingPreview}
              />
            ) : (
              <>
                {savedFeedbackId === 'schedule-top' && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 600, color: '#10b981' }} role="status">
                    <Check size={11} /> Guardado
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Personalizar atajo de Horario rápido"
                  onClick={() => startEditing('schedule-top')}
                  style={{
                    background: 'transparent',
                    border: shortcut !== 'Desactivado' ? 'none' : '1px dashed var(--line-strong)',
                    borderRadius: 7,
                    padding: shortcut !== 'Desactivado' ? 0 : '4px 9px',
                    cursor: 'pointer',
                    fontSize: 11.5,
                    color: 'var(--ink-3)',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  {shortcut !== 'Desactivado' ? <KbdCombo combo={shortcut} /> : <span>Asignar</span>}
                </button>
                {shortcut !== 'Desactivado' && (
                  <button
                    type="button"
                    className="btn-secondary"
                    aria-label="Quitar atajo de Horario rápido"
                    title="Quitar atajo"
                    onClick={() => save('schedule', 'Desactivado', 'schedule-top')}
                    style={{ width: 24, height: 24, minHeight: 24, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)' }}
                  >
                    <X size={11.5} />
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 28, padding: '0 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => window.dispatchEvent(new Event(SCHEDULE_COMMAND_EVENT))}
            >
              <Play size={11} strokeWidth={1.8} /> Abrir
            </button>
          </div>
        </div>
        {editing === 'schedule-top' && (
          error ? (
            <p role="alert" style={{ margin: 0, fontSize: 11.5, color: '#e5484d' }}>
              {error}
            </p>
          ) : (
            <p role="status" style={{ margin: 0, fontSize: 11.5, color: pendingPreview ? '#10b981' : 'var(--ink-3)' }}>
              {pendingPreview
                ? `Listo (${formatShortcutDisplay(pendingPreview).join(' + ')}) · Suelta las teclas para guardar o pulsa Guardar`
                : 'Pulsa tu combinación (Ctrl/Alt + letra, número o F1–F12) y suelta ambas teclas para guardar.'}
            </p>
          )
        )}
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
                Haz clic en un atajo, mantén tus teclas (o activa Ctrl/Alt) y suéltalas para guardar al instante.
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
            const currentVal = id === 'schedule' ? shortcut : keys[id];
            const key = currentVal && currentVal !== 'Desactivado' ? currentVal : null;
            const isEditing = editing === id;

            return (
              <article
                key={id}
                data-editing={isEditing ? 'true' : undefined}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: '9px 12px',
                  borderRadius: 9,
                  border: isEditing ? '1px solid var(--accent)' : '1px solid var(--line-soft)',
                  background: 'var(--surface-1)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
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
                      flex: '1 1 200px',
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

                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                    {isEditing ? (
                      <ShortcutCaptureBox
                        key={id}
                        ariaLabel={'Capturar atajo de ' + label}
                        commandId={id}
                        scheduleShortcut={shortcut}
                        onSave={combo => save(id, combo, id)}
                        onCancel={stopEditing}
                        onInvalid={msg => setError(msg)}
                        onPreviewChange={setPendingPreview}
                      />
                    ) : (
                      <>
                        {savedFeedbackId === id && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 600, color: '#10b981', marginRight: 2 }} role="status">
                            <Check size={11} /> Guardado
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={'Personalizar atajo de ' + label}
                          onClick={() => startEditing(id)}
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
                            onClick={() => save(id, 'Desactivado', id)}
                            style={{ width: 24, height: 24, minHeight: 24, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)' }}
                          >
                            <X size={11.5} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {isEditing && (
                  error ? (
                    <p role="alert" style={{ margin: 0, fontSize: 11.5, color: '#e5484d', paddingLeft: 38 }}>
                      {error}
                    </p>
                  ) : (
                    <p role="status" style={{ margin: 0, fontSize: 11.5, color: pendingPreview ? '#10b981' : 'var(--ink-3)', paddingLeft: 38 }}>
                      {pendingPreview
                        ? `Listo (${formatShortcutDisplay(pendingPreview).join(' + ')}) · Suelta las teclas para guardar o pulsa Guardar`
                        : 'Pulsa tu combinación (Ctrl/Alt + letra, número o F1–F12) y suelta ambas teclas para guardar.'}
                    </p>
                  )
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

        {error && !editing && (
          <p role="alert" style={{ margin: 0, fontSize: 11.5, color: '#e5484d' }}>
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
