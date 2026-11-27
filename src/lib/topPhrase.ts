import { readNewestMirroredState, writeMirroredState } from './persistentMirror';

export const TOP_PHRASE_EVENT = 'west:phrase-changed';
const CUSTOM_KEY = 'owa_phrase_custom';
const LOCKED_KEY = 'owa_phrase_locked';
const OFFSET_KEY = 'owa_phrase_offset';
const UPDATED_AT_KEY = 'owa_phrase_updated_at';
const MIRROR_FILE = 'top_phrase';
const MIRROR_IDB = 'west_top_phrase_v1';

const DAILY_PHRASES = [
  'Piensa con calma, ejecuta con precisión.',
  'Tu atención es el recurso más valioso del día.',
  'Avanza hoy lo que tu yo de mañana agradecerá.',
  'La profundidad vence a la velocidad sin rumbo.',
  'Domina lo fundamental antes de buscar lo complejo.',
  'Una hora sin distracciones vale más que una tarde fragmentada.',
  'La excelencia nace de los detalles que repites en silencio.',
  'Convierte la intención en sistema y el sistema en hábito.',
  'Estudia para comprender, no solo para terminar.',
  'Quien protege su enfoque multiplica su tiempo.',
  'Empieza por el reto más importante mientras tu mente está fresca.',
  'El progreso real rara vez hace ruido, pero siempre deja huella.',
  'Claridad en el objetivo, serenidad en el proceso.',
  'Cada página bien entendida es una ventaja permanente.',
  'Haz menos cosas, pero hazlas con presencia absoluta.',
  'La constancia tranquila supera cualquier impulso pasajero.',
  'Aprender bien hoy ahorra horas mañana.',
  'Tu entorno ordenado refleja una mente despejada.',
  'Un paso deliberado vale más que diez pasos apresurados.',
  'Construye el hábito de terminar lo que empiezas.',
];

export interface TopPhraseState {
  phrase: string;
  customPhrase: string;
  locked: boolean;
}

interface PersistedPhrasePayload {
  customPhrase: string;
  locked: boolean;
  offset: number;
}

export function getDailyDefaultPhrase(offset = 0): string {
  const now = new Date();
  const dayOfYear = Math.floor(
    (now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86400000
  );
  const idx = Math.abs(dayOfYear + offset) % DAILY_PHRASES.length;
  return DAILY_PHRASES[idx];
}

export function getTopPhraseState(): TopPhraseState {
  try {
    const customPhrase = (localStorage.getItem(CUSTOM_KEY) || '').trim();
    const locked = localStorage.getItem(LOCKED_KEY) === 'true';
    const offset = Number(localStorage.getItem(OFFSET_KEY) || '0') || 0;
    const phrase = customPhrase || getDailyDefaultPhrase(offset);
    return { phrase, customPhrase, locked };
  } catch {
    return { phrase: DAILY_PHRASES[0], customPhrase: '', locked: false };
  }
}

function readLocalPayload(): { payload: PersistedPhrasePayload; updatedAt: number } {
  try {
    const customPhrase = (localStorage.getItem(CUSTOM_KEY) || '').trim();
    const locked = localStorage.getItem(LOCKED_KEY) === 'true';
    const offset = Number(localStorage.getItem(OFFSET_KEY) || '0') || 0;
    const updatedAt = Number(localStorage.getItem(UPDATED_AT_KEY) || '0') || (customPhrase ? 1 : 0);
    return { payload: { customPhrase, locked, offset }, updatedAt };
  } catch {
    return { payload: { customPhrase: '', locked: false, offset: 0 }, updatedAt: 0 };
  }
}

function emitChange() {
  window.dispatchEvent(new CustomEvent(TOP_PHRASE_EVENT, { detail: getTopPhraseState() }));
}

function persistMirror(payload: PersistedPhrasePayload) {
  const now = Date.now();
  try {
    localStorage.setItem(UPDATED_AT_KEY, String(now));
  } catch { /* ignore */ }
  writeMirroredState<PersistedPhrasePayload>(MIRROR_FILE, MIRROR_IDB, payload, now);
}

// Hydrate custom phrase from disk/IndexedDB mirror on startup so custom phrases
// survive updates and WebView refreshes without ever overwriting a newer local edit.
if (typeof window !== 'undefined') {
  const { payload: localPayload, updatedAt: localTs } = readLocalPayload();
  void readNewestMirroredState<PersistedPhrasePayload>(MIRROR_FILE, MIRROR_IDB, localTs)
    .then(mirrored => {
      if (!mirrored?.data) {
        if (localPayload.customPhrase) {
          persistMirror(localPayload);
        }
        return;
      }
      const nextCustom = String(mirrored.data.customPhrase || '').trim();
      // Never wipe a user's existing custom phrase with an empty default from mirror
      if (!nextCustom && localPayload.customPhrase) return;
      try {
        if (nextCustom) localStorage.setItem(CUSTOM_KEY, nextCustom);
        else localStorage.removeItem(CUSTOM_KEY);
        localStorage.setItem(LOCKED_KEY, String(Boolean(mirrored.data.locked)));
        localStorage.setItem(OFFSET_KEY, String(Number(mirrored.data.offset || 0) || 0));
        localStorage.setItem(UPDATED_AT_KEY, String(mirrored.updatedAt));
      } catch { /* ignore */ }
      emitChange();
    })
    .catch(() => {});
}

export function setTopPhraseText(text: string): void {
  const clean = text.trim();
  let offset = 0;
  let locked = false;
  try {
    if (clean) {
      localStorage.setItem(CUSTOM_KEY, clean);
      localStorage.setItem(LOCKED_KEY, 'true');
      locked = true;
    } else {
      localStorage.removeItem(CUSTOM_KEY);
      locked = localStorage.getItem(LOCKED_KEY) === 'true';
    }
    offset = Number(localStorage.getItem(OFFSET_KEY) || '0') || 0;
  } catch { /* ignore quota */ }
  persistMirror({ customPhrase: clean, locked, offset });
  emitChange();
}

export function toggleTopPhraseLock(): boolean {
  let next = false;
  let customPhrase = '';
  let offset = 0;
  try {
    const cur = localStorage.getItem(LOCKED_KEY) === 'true';
    next = !cur;
    localStorage.setItem(LOCKED_KEY, String(next));
    customPhrase = (localStorage.getItem(CUSTOM_KEY) || '').trim();
    offset = Number(localStorage.getItem(OFFSET_KEY) || '0') || 0;
  } catch { /* ignore */ }
  persistMirror({ customPhrase, locked: next, offset });
  emitChange();
  return next;
}

export function cycleDailyPhrase(): void {
  let nextOffset = 0;
  try {
    localStorage.removeItem(CUSTOM_KEY);
    localStorage.setItem(LOCKED_KEY, 'false');
    const prev = Number(localStorage.getItem(OFFSET_KEY) || '0') || 0;
    nextOffset = (prev + 1) % DAILY_PHRASES.length;
    localStorage.setItem(OFFSET_KEY, String(nextOffset));
  } catch { /* ignore */ }
  persistMirror({ customPhrase: '', locked: false, offset: nextOffset });
  emitChange();
}
