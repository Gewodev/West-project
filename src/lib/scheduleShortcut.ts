import {
  matchesShortcutEvent,
  normalizeShortcutString,
  readCommandShortcuts,
  restoreShortcutMirror,
  validateShortcut,
} from './commandShortcuts';
import { writeMirroredState } from './persistentMirror';

export const SCHEDULE_COMMAND_EVENT = 'apheka:toggle-schedule-preview';
export const SCHEDULE_EDITOR_EVENT = 'apheka:open-schedule';
export const SCHEDULE_SHORTCUT_EVENT = 'apheka:schedule-shortcut';
export const SCHEDULE_SHORTCUTS = ['Ctrl+Shift+H', 'Ctrl+Alt+H', 'Alt+H', 'Desactivado'] as const;
const STORAGE_KEY = 'apheka_schedule_shortcut';

if (typeof window !== 'undefined') {
  void restoreShortcutMirror(STORAGE_KEY, SCHEDULE_SHORTCUT_EVENT, value => validateShortcut(value).ok);
}

export function openScheduleEditor(navigate: (view: 'planificacion') => void): void {
  try { localStorage.setItem('owa_show_schedule', 'true'); } catch { /* current view still navigates */ }
  navigate('planificacion');
  window.dispatchEvent(new Event(SCHEDULE_EDITOR_EVENT));
}

export function readScheduleShortcut(): string {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (!v) return 'Ctrl+Shift+H';
    if (v === 'Desactivado') return 'Desactivado';
    const check = validateShortcut(v);
    return check.ok ? check.normalized : 'Ctrl+Shift+H';
  } catch {
    return 'Ctrl+Shift+H';
  }
}

export function saveScheduleShortcut(value: string) {
  const check = validateShortcut(value);
  if (!check.ok) throw new Error(check.error);
  const normalized = check.normalized;
  if (normalized !== 'Desactivado') {
    const cmdBindings = readCommandShortcuts();
    if (Object.values(cmdBindings).some(v => v && v !== 'Desactivado' && normalizeShortcutString(v) === normalized)) {
      throw new Error('Ese atajo ya pertenece a otro comando.');
    }
  }
  localStorage.setItem(STORAGE_KEY, normalized);
  writeMirroredState(STORAGE_KEY, STORAGE_KEY, normalized);
  window.dispatchEvent(new Event(SCHEDULE_SHORTCUT_EVENT));
}

export function matchesScheduleShortcut(event: KeyboardEvent, value: string): boolean {
  if (!value || value === 'Desactivado') return false;
  return matchesShortcutEvent(event, value);
}
