import { createStore, get, set } from 'idb-keyval';
import { catalogFetch } from './musicNetwork';

export type LyricsTranslateTarget = 'auto' | 'es' | 'en';

export interface LyricsTranslationResult {
  sourceLang: string;
  targetLang: 'es' | 'en';
  /** One entry per lyric line. Empty when the line reads the same in both languages. */
  lines: string[];
  translatedAt: number;
}

/* ── The switch: once on, it stays on across songs and restarts ── */

const ON_KEY = 'west_lyrics_translate_on_v1';
const listeners = new Set<() => void>();

export const translationSwitch = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  isOn() {
    try { return localStorage.getItem(ON_KEY) === '1'; } catch { return false; }
  },
  set(on: boolean) {
    try { localStorage.setItem(ON_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    listeners.forEach(listener => listener());
  },
};

/* ── Cache ── */

const store = createStore('apheka-music-services', 'cache');
const CACHE_KEY = 'lyrics_translations_v3';
const CACHE_SONGS = 300;

let memCache: Record<string, LyricsTranslationResult> = {};
let cacheLoaded: Promise<void> | null = null;

const ensureCache = () =>
  cacheLoaded ||
  (cacheLoaded = get<Record<string, LyricsTranslationResult>>(CACHE_KEY, store)
    .then(value => {
      if (value && typeof value === 'object') memCache = value;
    })
    .catch(() => {}));

function hashLines(lines: string[]): string {
  let h = 2166136261;
  for (const line of lines) {
    for (let j = 0; j < line.length; j++) {
      h ^= line.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
    h ^= 10;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + '_' + lines.length;
}

/** First guess for 'auto'. The service's own detection corrects it afterwards. */
export function guessTargetLang(lines: string[]): 'es' | 'en' {
  const sample = lines.slice(0, 24).join(' ').toLowerCase();
  const esHints =
    (sample.match(/[áéíóúñ¿¡]/g) || []).length * 2 +
    (sample.match(/\b(que|de|la|el|en|por|para|con|una|los|las|pero|como|cuando|corazón|quiero|eres|estoy|siempre|nunca|contigo|amor|noche|vida)\b/g) || []).length;
  const enHints =
    (sample.match(/\b(the|and|you|that|with|have|this|from|your|just|know|love|don't|can't|won't|i'm|it's|when|never|always|heart|night)\b/g) || []).length;
  return esHints >= 6 && esHints > enHints * 1.4 ? 'en' : 'es';
}

/* ── Services ── */

type Translated = { text: string; source: string };

const REQUEST_CHARS = 3000;
const SINGLE_REQUEST_CHARS = 1200;
const SINGLE_SEP = '\n§WEST§\n';

function withTimeoutSignal(signal: AbortSignal, ms: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', onAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    },
  };
}

/** One result per text, in order. Line breaks inside a text are kept, so a stanza keeps its context. */
async function google(texts: string[], target: 'es' | 'en', signal: AbortSignal): Promise<Translated[]> {
  const out: Translated[] = [];
  for (let start = 0; start < texts.length;) {
    const body = new URLSearchParams();
    let size = 0;
    let end = start;
    while (end < texts.length && end - start < 60 && (end === start || size + texts[end].length <= REQUEST_CHARS)) {
      size += texts[end].length;
      body.append('q', texts[end++]);
    }
    const { signal: reqSignal, cleanup } = withTimeoutSignal(signal, 12000);
    let response: Response;
    try {
      response = await catalogFetch(
        `https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=${target}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: body.toString(),
          signal: reqSignal,
        }
      );
    } finally {
      cleanup();
    }
    if (!response.ok) throw new Error('Google Translate unavailable');
    let payload: unknown = await response.json();
    const count = end - start;
    // A single text may come back unwrapped as [translated, source] or [translated].
    if (
      count === 1 &&
      Array.isArray(payload) &&
      typeof payload[0] === 'string' &&
      (payload.length === 1 || (payload.length === 2 && typeof payload[1] === 'string'))
    ) {
      payload = [payload];
    }
    if (!Array.isArray(payload) || payload.length !== count) throw new Error('Google Translate answer');
    for (const item of payload) {
      if (typeof item === 'string') {
        out.push({ text: item, source: '' });
        continue;
      }
      const [text, source] = Array.isArray(item) ? item : [item, ''];
      if (typeof text !== 'string') throw new Error('Google Translate answer');
      out.push({ text, source: typeof source === 'string' ? source : '' });
    }
    start = end;
  }
  return out;
}

/** Second fast Google endpoint already allowlisted in Tauri. */
async function googleSingle(texts: string[], target: 'es' | 'en', signal: AbortSignal): Promise<Translated[]> {
  const out: Translated[] = [];
  for (let start = 0; start < texts.length;) {
    const batch: string[] = [];
    let size = 0;
    let end = start;
    while (end < texts.length && (end === start || size + texts[end].length + SINGLE_SEP.length <= SINGLE_REQUEST_CHARS)) {
      size += texts[end].length + SINGLE_SEP.length;
      batch.push(texts[end++]);
    }
    const joined = batch.join(SINGLE_SEP);
    const { signal: reqSignal, cleanup } = withTimeoutSignal(signal, 10000);
    let response: Response;
    try {
      response = await catalogFetch(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${target}&dt=t&q=${encodeURIComponent(joined)}`,
        { signal: reqSignal }
      );
    } finally {
      cleanup();
    }
    if (!response.ok) throw new Error('Google single unavailable');
    const payload = (await response.json()) as unknown;
    const segments = Array.isArray(payload) && Array.isArray(payload[0]) ? payload[0] : null;
    if (!segments) throw new Error('Google single answer');
    const full = segments.map(part => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : '')).join('');
    const source = Array.isArray(payload) && typeof payload[2] === 'string' ? payload[2] : '';
    const parts = full.split(/\s*§\s*WEST\s*§\s*/i);
    if (parts.length !== batch.length) {
      if (batch.length === 1) {
        out.push({ text: full.trim(), source });
        start = end;
        continue;
      }
      throw new Error('Google single split mismatch');
    }
    for (const part of parts) out.push({ text: part.trim(), source });
    start = end;
  }
  return out;
}

/** Backup service. Runs up to 3 blocks concurrently with short timeouts. */
async function myMemory(texts: string[], target: 'es' | 'en', signal: AbortSignal): Promise<Translated[]> {
  const source = target === 'es' ? 'en' : 'es';
  const out: Translated[] = new Array(texts.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < texts.length) {
      const index = cursor++;
      const text = texts[index];
      const { signal: reqSignal, cleanup } = withTimeoutSignal(signal, 8000);
      let response: Response;
      try {
        response = await catalogFetch(
          `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${source}%7C${target}`,
          { signal: reqSignal }
        );
      } finally {
        cleanup();
      }
      const payload = response.ok ? await response.json() : null;
      const translated = payload?.responseData?.translatedText;
      // The free quota answers with a warning in place of the text.
      if (typeof translated !== 'string' || !translated.trim() || payload.responseStatus !== 200) {
        throw new Error('MyMemory unavailable');
      }
      out[index] = { text: translated, source };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, texts.length) }, () => worker()));
  return out;
}

async function translate(texts: string[], target: 'es' | 'en', signal: AbortSignal) {
  try {
    return { items: await google(texts, target, signal), reliable: true };
  } catch {
    if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
    try {
      return { items: await googleSingle(texts, target, signal), reliable: true };
    } catch {
      if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
      try {
        return { items: await myMemory(texts, target, signal), reliable: false };
      } catch {
        if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
        throw new Error('No se pudo traducir la letra en este momento.');
      }
    }
  }
}

/** Loose words, for the study list. */
export async function translateWords(words: string[], target: 'es' | 'en', signal: AbortSignal): Promise<string[]> {
  return (await translate(words, target, signal)).items.map(item => item.text.trim().toLocaleLowerCase());
}

/* ── Lyrics ── */

const BLOCK_LINES = 6;
const BLOCK_CHARS = 420;
const NOT_SUNG = /^[\[(].*[\])]$|^(?:instrumental|música|music)$|^[♪♫\s.…-]*$/i;

const bare = (value: string) => value.toLocaleLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');

/** A translated line, ready to sit beside the original. */
function dress(original: string, translated: string): string {
  const text = translated.trim();
  if (!text || bare(text) === bare(original)) return '';
  return /^[^\p{L}]*\p{Lu}/u.test(original)
    ? text.replace(/^([^\p{L}]*)(\p{Ll})/u, (_, pre, letter) => pre + letter.toLocaleUpperCase())
    : text;
}

/** Neighbouring lines travel together so a sentence split across them keeps its meaning. */
function stanzas(lines: string[]): number[][] {
  const blocks: number[][] = [];
  let block: number[] = [];
  let size = 0;
  const close = () => {
    if (block.length) blocks.push(block);
    block = [];
    size = 0;
  };
  lines.forEach((line, index) => {
    const text = line.trim();
    if (!text || NOT_SUNG.test(text)) return close();
    if (block.length >= BLOCK_LINES || size + text.length > BLOCK_CHARS) close();
    block.push(index);
    size += text.length + 1;
  });
  close();
  return blocks;
}

/**
 * Translates lyric lines one to one, so they stay in step with the timing.
 * Kept on disk: a song translated once shows instantly, also without a connection.
 */
export async function translateLyricsLines(
  trackKey: string,
  lines: string[],
  targetPref: LyricsTranslateTarget,
  signal: AbortSignal,
  online = true
): Promise<LyricsTranslationResult> {
  if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
  const cacheId = `${trackKey}::${targetPref}::${hashLines(lines)}`;
  await ensureCache();
  const cached = memCache[cacheId];
  if (cached && cached.lines.length === lines.length) return cached;
  if (!online) throw new Error('Sin conexión: esta letra aún no se había traducido.');

  const blocks = stanzas(lines);
  const textOf = (block: number[]) => block.map(i => lines[i].trim()).join('\n');
  // A chorus is asked once, so it reads the same every time.
  const unique = [...new Set(blocks.map(textOf))];

  let target: 'es' | 'en' = targetPref === 'auto' ? guessTargetLang(lines) : targetPref;
  let answer = await translate(unique, target, signal);
  const weight: Record<string, number> = {};
  answer.items.forEach((item, i) => {
    weight[item.source] = (weight[item.source] || 0) + unique[i].length;
  });
  const sourceLang = Object.entries(weight).sort((a, b) => b[1] - a[1])[0]?.[0] || 'auto';
  if (targetPref === 'auto' && sourceLang === target) {
    target = target === 'es' ? 'en' : 'es';
    answer = await translate(unique, target, signal);
  }

  const byBlock = new Map(unique.map((text, i) => [text, answer.items[i].text.split(/\r?\n/)]));
  const result = lines.map(() => '');
  const loose: number[] = [];
  for (const block of blocks) {
    const parts = byBlock.get(textOf(block))!;
    if (parts.length === block.length) block.forEach((line, i) => { result[line] = dress(lines[line].trim(), parts[i]); });
    else loose.push(...block);
  }
  // Rarely two lines come back merged; those are asked one by one.
  if (loose.length) {
    const retry = await translate(loose.map(i => lines[i].trim()), target, signal);
    loose.forEach((line, i) => { result[line] = dress(lines[line].trim(), retry.items[i].text); });
  }

  const value: LyricsTranslationResult = { sourceLang, targetLang: target, lines: result, translatedAt: Date.now() };
  if (answer.reliable) {
    memCache = Object.fromEntries(
      Object.entries({ ...memCache, [cacheId]: value })
        .sort((a, b) => b[1].translatedAt - a[1].translatedAt)
        .slice(0, CACHE_SONGS)
    );
    await set(CACHE_KEY, memCache, store).catch(() => {});
  }
  return value;
}
