import { createStore, get, set } from 'idb-keyval';
import { catalogFetch } from './musicNetwork';

export type LyricsTranslateTarget = 'auto' | 'es' | 'en';

export interface LyricsTranslationResult {
  sourceLang: string;
  targetLang: 'es' | 'en';
  lines: string[];
  translatedAt: number;
}

const store = createStore('apheka-music-services', 'cache');
const CACHE_KEY = 'lyrics_translations_v1';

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
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i] || '';
    for (let j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
    h ^= 10;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + '_' + lines.length;
}

/** Light heuristic to decide target language when set to 'auto': Spanish → EN, anything else → ES. */
export function guessTargetLang(lines: string[]): 'es' | 'en' {
  const sample = lines.slice(0, 24).join(' ').toLowerCase();
  if (!sample.trim()) return 'es';
  const esHints =
    (sample.match(/[áéíóúñ¿¡]/g) || []).length * 2 +
    (sample.match(/\b(que|de|la|el|en|por|para|con|una|los|las|pero|como|cuando|corazón|quiero|eres|estoy|siempre|nunca|contigo|amor|noche|vida)\b/g) || []).length;
  const enHints =
    (sample.match(/\b(the|and|you|that|with|have|this|from|your|just|know|love|don't|can't|won't|i'm|it's|when|never|always|heart|night)\b/g) || []).length;
  if (esHints >= 6 && esHints > enHints * 1.4) return 'en';
  return 'es';
}

async function translateBatchMyMemory(
  texts: string[],
  targetLang: 'es' | 'en',
  signal: AbortSignal
): Promise<{ translated: string[]; sourceLang: string }> {
  const sourceLang = targetLang === 'es' ? 'en' : 'es';
  const joined = texts.join('\n');
  const url =
    'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(joined.slice(0, 480)) +
    '&langpair=' +
    encodeURIComponent(`${sourceLang}|${targetLang}`);
  const response = await catalogFetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!response.ok) throw new Error('MyMemory unavailable');
  const payload = await response.json();
  const translatedText = typeof payload?.responseData?.translatedText === 'string'
    ? payload.responseData.translatedText
    : '';
  if (!translatedText.trim()) throw new Error('MyMemory empty');
  const split = translatedText.split(/\r?\n/).map((s: string) => s.trim());
  const out = texts.map((orig, i) => split[i] || orig);
  return { translated: out, sourceLang };
}

async function translateBatch(
  texts: string[],
  targetLang: 'es' | 'en',
  signal: AbortSignal
): Promise<{ translated: string[]; sourceLang: string }> {
  // Tag every non-empty line with a numeric marker so Google Translate cannot merge/drop lines.
  const tagged = texts.map((line, i) => `⟪${i}⟫ ${line}`).join('\n');
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' +
    encodeURIComponent(targetLang) +
    '&dt=t&q=' +
    encodeURIComponent(tagged);

  try {
    const response = await catalogFetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) {
      throw new Error('Google Translate unavailable');
    }
    const payload = await response.json();
    const segments = Array.isArray(payload?.[0]) ? payload[0] : [];
    const sourceLang = typeof payload?.[2] === 'string' ? payload[2] : 'auto';
    const joined = segments
      .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');

    const out = new Array<string>(texts.length).fill('');
    const markerRegex = /⟪\s*(\d+)\s*⟫\s*([\s\S]*?)(?=⟪\s*\d+\s*⟫|$)/g;
    let matchedCount = 0;
    let match: RegExpExecArray | null;
    while ((match = markerRegex.exec(joined)) !== null) {
      const idx = Number(match[1]);
      if (idx >= 0 && idx < texts.length) {
        out[idx] = match[2].replace(/\r?\n+$/g, '').trim();
        matchedCount++;
      }
    }

    if (matchedCount < Math.ceil(texts.length * 0.6)) {
      const split = joined
        .split(/\r?\n/)
        .map((s: string) => s.replace(/^⟪\s*\d+\s*⟫\s*/, '').trim());
      for (let i = 0; i < texts.length; i++) {
        out[i] = split[i] ?? texts[i];
      }
    } else {
      for (let i = 0; i < texts.length; i++) {
        if (!out[i] && texts[i]) out[i] = texts[i];
      }
    }

    return { translated: out, sourceLang };
  } catch (err) {
    if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
    try {
      return await translateBatchMyMemory(texts, targetLang, signal);
    } catch {
      throw new Error('No se pudo traducir la letra en este momento.');
    }
  }
}

/**
 * Translates lyric lines 1-to-1 preserving exact index alignment for synchronized display.
 * Persists results in IndexedDB so revisiting a song translates instantaneously.
 */
export async function translateLyricsLines(
  trackKey: string,
  lines: string[],
  targetPref: LyricsTranslateTarget,
  signal: AbortSignal
): Promise<LyricsTranslationResult> {
  if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
  const resolvedTarget: 'es' | 'en' =
    targetPref === 'auto' ? guessTargetLang(lines) : targetPref;
  const cacheId = `${trackKey}::${resolvedTarget}::${hashLines(lines)}`;

  await ensureCache();
  const cached = memCache[cacheId];
  if (cached && cached.lines.length === lines.length) {
    return cached;
  }

  const nonEmptyIndices: number[] = [];
  const nonEmptyTexts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const clean = (lines[i] || '').trim();
    if (clean && !/^[\[(]?(instrumental|música|music|♪+)[\])]?$/i.test(clean)) {
      nonEmptyIndices.push(i);
      nonEmptyTexts.push(clean);
    }
  }

  const resultLines = lines.slice();
  let detectedSource = 'auto';

  // Chunk into batches of <= 1200 chars to respect URL limits cleanly
  const MAX_CHUNK_CHARS = 1150;
  let cursor = 0;
  while (cursor < nonEmptyTexts.length) {
    if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
    const batchTexts: string[] = [];
    const batchTargetIndices: number[] = [];
    let charCount = 0;
    while (cursor < nonEmptyTexts.length) {
      const next = nonEmptyTexts[cursor];
      if (batchTexts.length > 0 && charCount + next.length + 10 > MAX_CHUNK_CHARS) break;
      batchTexts.push(next);
      batchTargetIndices.push(nonEmptyIndices[cursor]);
      charCount += next.length + 10;
      cursor++;
    }
    const { translated, sourceLang } = await translateBatch(batchTexts, resolvedTarget, signal);
    if (detectedSource === 'auto' && sourceLang) detectedSource = sourceLang;
    for (let i = 0; i < batchTargetIndices.length; i++) {
      resultLines[batchTargetIndices[i]] = translated[i] || batchTexts[i];
    }
  }

  const result: LyricsTranslationResult = {
    sourceLang: detectedSource,
    targetLang: resolvedTarget,
    lines: resultLines,
    translatedAt: Date.now(),
  };

  memCache[cacheId] = result;
  const trimmed = Object.fromEntries(
    Object.entries(memCache)
      .sort((a, b) => (b[1].translatedAt || 0) - (a[1].translatedAt || 0))
      .slice(0, 120)
  );
  memCache = trimmed;
  await set(CACHE_KEY, trimmed, store).catch(() => {});

  return result;
}
