import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

export const COMMAND_SHORTCUT_EVENT = 'pohu:command-shortcuts';
const KEY = 'pohu_command_shortcuts';
const COMMAND_IDS = [
  'new-note',
  'open-note',
  'new-task',
  'event',
  'tasks',
  'study',
  'planner',
  'courses',
  'music',
  'settings',
];

export const COMMAND_KEYS = [
  'Desactivado',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(key => key !== 'H').map(key => 'Ctrl+Alt+' + key),
];

const RESERVED_SHORTCUTS: Record<string, string> = {
  'Ctrl+C': 'Copiar del sistema',
  'Ctrl+V': 'Pegar del sistema',
  'Ctrl+X': 'Cortar del sistema',
  'Ctrl+Z': 'Deshacer',
  'Ctrl+Y': 'Rehacer',
  'Ctrl+A': 'Seleccionar todo',
  'Alt+F4': 'Cerrar ventana del sistema',
  'Ctrl+K': 'Búsqueda rápida',
  'Ctrl+Space': 'Búsqueda rápida',
  'Ctrl+Shift+P': 'Centro de comandos',
  'Ctrl+,': 'Abrir ajustes',
  'Ctrl+B': 'Barra lateral',
  'Ctrl+1': 'Inicio',
  'Ctrl+2': 'Notas',
  'Ctrl+3': 'Estudio',
  'Ctrl+4': 'Tareas',
  'Ctrl+5': 'Cursos',
  'Ctrl+6': 'Planificador',
};

const MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

export function isModifierKey(event: Pick<KeyboardEvent, 'key' | 'code'>): boolean {
  return (
    MODIFIER_CODES.has(event.code) ||
    event.key === 'Control' ||
    event.key === 'Shift' ||
    event.key === 'Alt' ||
    event.key === 'Meta' ||
    event.key === 'AltGraph'
  );
}

/** Converts KeyboardEvent.code / key into a clean canonical key token. */
export function keyTokenFromEvent(event: Pick<KeyboardEvent, 'key' | 'code'>): string | null {
  if (isModifierKey(event)) return null;
  if (event.key === 'ñ' || event.key === 'Ñ') return 'Ñ';
  const code = event.code || '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad([0-9])$/.test(code)) return code.slice(6);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code === 'Space') return 'Space';
  if (code === 'ArrowUp') return 'Up';
  if (code === 'ArrowDown') return 'Down';
  if (code === 'ArrowLeft') return 'Left';
  if (code === 'ArrowRight') return 'Right';
  if (code === 'Tab') return 'Tab';
  if (code === 'Backquote') return '`';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code === 'Semicolon') return ';';
  if (code === 'Quote') return "'";
  if (code === 'Backslash' || code === 'IntlBackslash') return '\\';
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Slash') return '/';
  if (code === 'Home' || code === 'End' || code === 'PageUp' || code === 'PageDown' || code === 'Insert') {
    return code;
  }
  if (typeof event.key === 'string') {
    if (/^[a-z0-9]$/i.test(event.key)) return event.key.toUpperCase();
    if (/^F([1-9]|1[0-2])$/i.test(event.key)) return event.key.toUpperCase();
  }
  return null;
}

export interface ParsedShortcut {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  key: string;
}

export function buildShortcutString(mods: { ctrl: boolean; shift: boolean; alt: boolean; meta: boolean }, key: string): string {
  const parts: string[] = [];
  if (mods.ctrl) parts.push('Ctrl');
  if (mods.shift) parts.push('Shift');
  if (mods.alt) parts.push('Alt');
  if (mods.meta) parts.push('Meta');
  if (key) parts.push(key);
  return parts.join('+');
}

export function parseShortcutString(raw: string): ParsedShortcut | null {
  if (!raw || raw === 'Desactivado') return null;
  const tokens = raw.split('+').map(s => s.trim()).filter(Boolean);
  if (!tokens.length) return null;
  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  let key = '';
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (low === 'ctrl' || low === 'control') ctrl = true;
    else if (low === 'shift' || low === 'mayús' || low === 'mayus') shift = true;
    else if (low === 'alt') alt = true;
    else if (low === 'meta' || low === 'cmd' || low === 'win') meta = true;
    else if (key) return null;
    else key = tok;
  }
  if (!key) return null;
  const named = ['Space', 'Up', 'Down', 'Left', 'Right', 'Tab', 'Home', 'End', 'PageUp', 'PageDown', 'Insert'];
  if (/^[a-z0-9ñ]$|^f(?:[1-9]|1[0-2])$/i.test(key)) key = key.toUpperCase();
  else if (!"`-=[];',.\\/".includes(key) || key.length !== 1) {
    key = named.find(name => name.toLowerCase() === key.toLowerCase()) || '';
    if (!key) return null;
  }
  return { ctrl, shift, alt, meta, key };
}

export function normalizeShortcutString(raw: string): string | null {
  if (raw === 'Desactivado') return 'Desactivado';
  const parsed = parseShortcutString(raw);
  if (!parsed) return null;
  return buildShortcutString(parsed, parsed.key);
}

/** Validates whether a shortcut chord is ergonomic and safe (never hijacks plain typing). */
export function validateShortcut(raw: string): { ok: true; normalized: string } | { ok: false; error: string } {
  if (raw === 'Desactivado') return { ok: true, normalized: 'Desactivado' };
  const parsed = parseShortcutString(raw);
  if (!parsed) {
    return { ok: false, error: 'Mantén al menos un modificador (Ctrl, Shift o Alt) y una tecla.' };
  }
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(parsed.key);
  const hasPrimaryMod = parsed.ctrl || parsed.alt || parsed.meta;
  // Standalone F1–F10 or Shift+F1–F12 are fine; any letter/digit/symbol needs Ctrl, Alt or Meta (never bare Shift+A).
  if (!hasPrimaryMod && !isFunctionKey) {
    return {
      ok: false,
      error: parsed.shift
        ? 'Shift solo con una letra interfiere al escribir. Añade Ctrl o Alt (ej. Ctrl + Shift + tecla).'
        : 'Combina al menos Ctrl o Alt con tu tecla (o usa F1–F12).',
    };
  }
  const normalized = buildShortcutString(parsed, parsed.key);
  if (RESERVED_SHORTCUTS[normalized]) {
    return {
      ok: false,
      error: `${formatShortcutDisplay(normalized).join(' + ')} está reservado para «${RESERVED_SHORTCUTS[normalized]}».`,
    };
  }
  return { ok: true, normalized };
}

export function formatShortcutDisplay(raw: string): string[] {
  if (!raw || raw === 'Desactivado') return ['Sin atajo'];
  const parsed = parseShortcutString(raw);
  if (!parsed) return [raw];
  const out: string[] = [];
  if (parsed.ctrl) out.push('Ctrl');
  if (parsed.shift) out.push('Mayús');
  if (parsed.alt) out.push('Alt');
  if (parsed.meta) out.push('Meta');
  const keyLabel =
    parsed.key === 'Space'
      ? 'Espacio'
      : parsed.key === 'Up'
        ? '↑'
        : parsed.key === 'Down'
          ? '↓'
          : parsed.key === 'Left'
            ? '←'
            : parsed.key === 'Right'
              ? '→'
              : parsed.key;
  out.push(keyLabel);
  return out;
}

export function matchesShortcutEvent(event: KeyboardEvent, shortcut: string): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing) return false;
  const parsed = parseShortcutString(shortcut);
  if (!parsed) return false;
  const isAltGr = event.getModifierState?.('AltGraph') ?? false;
  // On Spanish/ISO keyboards AltGr reports ctrlKey+altKey; allow explicit Ctrl+Alt combos when user binds them.
  const effCtrl = event.ctrlKey;
  const effAlt = event.altKey;
  if (isAltGr && !(parsed.ctrl && parsed.alt)) return false;
  if (effCtrl !== parsed.ctrl || event.shiftKey !== parsed.shift || effAlt !== parsed.alt || event.metaKey !== parsed.meta) {
    return false;
  }
  const token = keyTokenFromEvent(event);
  return token !== null && token.toLowerCase() === parsed.key.toLowerCase();
}

export function readCommandShortcuts(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const clean: Record<string, string> = {};
    for (const [id, key] of Object.entries(v)) {
      if (!COMMAND_IDS.includes(id) || typeof key !== 'string') continue;
      const check = validateShortcut(key);
      if (check.ok) clean[id] = check.normalized;
    }
    return clean;
  } catch {
    return {};
  }
}

export function findShortcutConflict(
  normalized: string,
  excludeId: string,
  scheduleShortcut?: string
): string | null {
  if (!normalized || normalized === 'Desactivado') return null;
  if (
    excludeId !== 'schedule' &&
    scheduleShortcut &&
    scheduleShortcut !== 'Desactivado' &&
    normalizeShortcutString(scheduleShortcut) === normalized
  ) {
    return 'schedule';
  }
  const values = readCommandShortcuts();
  for (const [id, value] of Object.entries(values)) {
    if (
      id !== excludeId &&
      value &&
      value !== 'Desactivado' &&
      normalizeShortcutString(value) === normalized
    ) {
      return id;
    }
  }
  return null;
}

export function saveCommandShortcut(id: string, key: string, externalTaken?: string[]) {
  const values = readCommandShortcuts();
  if (!COMMAND_IDS.includes(id)) throw Error('Ese comando no está disponible.');
  const check = validateShortcut(key);
  if (!check.ok) throw Error(check.error);
  const normalized = check.normalized;
  if (normalized !== 'Desactivado') {
    const dupOwn = Object.entries(values).some(([other, value]) => other !== id && value === normalized);
    const dupExt = (externalTaken || []).some(v => v && v !== 'Desactivado' && normalizeShortcutString(v) === normalized);
    if (dupOwn || dupExt) {
      throw Error('Ese atajo ya pertenece a otro comando.');
    }
  }
  const serialized = JSON.stringify({ ...values, [id]: normalized });
  localStorage.setItem(KEY, serialized);
  if (readCommandShortcuts()[id] !== normalized) {
    throw Error('No se pudo guardar el atajo. Vuelve a intentarlo.');
  }
  writeMirroredState(KEY, KEY, serialized);
  window.dispatchEvent(new Event(COMMAND_SHORTCUT_EVENT));
}

export async function restoreShortcutMirror(key: string, event: string, isValid: (value: string) => boolean) {
  try {
    const current = localStorage.getItem(key);
    // Preserve explicit clears ("{}" or "Desactivado"); only recover when missing.
    if (current !== null) return;
    const saved = await readNewestMirroredState<string>(key, key, 0);
    if (typeof saved?.data !== 'string' || !isValid(saved.data)) return;
    if (localStorage.getItem(key) !== null) return;
    localStorage.setItem(key, saved.data);
    window.dispatchEvent(new Event(event));
  } catch { /* Use the existing defaults when storage is unavailable. */ }
}

if (typeof window !== 'undefined') {
  void restoreShortcutMirror(KEY, COMMAND_SHORTCUT_EVENT, value => {
    const data = JSON.parse(value);
    return Boolean(data) && typeof data === 'object' && !Array.isArray(data);
  });
}

let shortcutCommitGuard: { code: string; until: number } | null = null;

/** Marks a physical key code as just committed during shortcut capture so its release doesn't re-fire. */
export function markShortcutCommitted(code: string): void {
  shortcutCommitGuard = { code, until: performance.now() + 350 };
}

/** Returns true when a global shortcut event matches the active capture commit frame/key. */
export function isShortcutCapturingOrCommitted(code?: string): boolean {
  if (
    document.body.dataset.capturingShortcut === 'true' ||
    Boolean(document.activeElement?.closest?.('[data-editing="true"]'))
  ) {
    return true;
  }
  if (!shortcutCommitGuard || shortcutCommitGuard.until <= performance.now()) return false;
  return !code || !shortcutCommitGuard.code || shortcutCommitGuard.code === code;
}

export function shortcutCommand(event: KeyboardEvent, values: Record<string, string>): string | null {
  if (event.defaultPrevented || event.repeat || event.isComposing) return null;
  for (const [id, key] of Object.entries(values)) {
    if (key && key !== 'Desactivado' && matchesShortcutEvent(event, key)) {
      return id;
    }
  }
  return null;
}
