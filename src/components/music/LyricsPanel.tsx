/// <reference lib="es2022.intl" />
import LyricsPlaybackClock from './LyricsPlaybackClock';
import { useCoverPalette } from '../../hooks/useCoverPalette';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import {
  EyeOff,
  RefreshCw,
  Languages,
  SlidersHorizontal,
  Wand2,
  Search,
  X,
  Check,
  RotateCcw,
  FileText,
  Sparkles,
  Flag,
  Highlighter,
  Loader2,
} from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import { openQuickReport } from '../../lib/quickReport';
import {
  buildLyricsFromCandidate,
  buildLyricsFromManualInput,
  clearTrackLyricsOverride,
  getPersistedLyricsOffset,
  LYRICS_OFFSETS_CHANGED,
  loadLyrics,
  lyricsLookupIdentity,
  savePersistedLyricsOffset,
  saveTrackLyricsOverride,
  searchLyricsCandidates,
  type LyricWord,
  type Lyrics,
  type LyricsSearchCandidate,
} from '../../lib/lyrics';
import type { LyricGapState, DirectWordTiming } from '../../lib/lyricsTiming';
import { buildDirectWordTimings } from '../../lib/lyricsTiming';
import { placeLyrics } from '../../lib/lyricsPlacement';
import { youtubeVideoId } from '../../lib/youtubeRecording';
import {
  guessTargetLang,
  translateLyricsLines,
  translateWords,
  translationSwitch,
  type LyricsTranslateTarget,
} from '../../lib/lyricsTranslate';
import { lyricMarks, markKey } from '../../lib/lyricMarks';
import LyricStudyCard from './LyricStudyCard';
import './music-services.css';

const TRANSLATE_LANG_KEY = 'west_lyrics_translate_lang_v1';
const LYRICS_OVERRIDE_EVENT = 'west:lyrics-override-changed';
const graphemes = new Intl.Segmenter('es', { granularity: 'grapheme' });

type RenderToken = { text: string; isBg?: boolean };

function alignRenderTokens(text: string, words?: LyricWord[]): RenderToken[] | null {
  if (!words?.length) return null;
  const joined = words.map(w => w.text).join('').replace(/\s+/g, '');
  const raw = text.replace(/\s+/g, '');
  const normA = joined.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const normB = raw.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const minLen = Math.min(normA.length, normB.length);
  const maxLen = Math.max(normA.length, normB.length);
  const similar = maxLen > 0 && (normA === normB || (words.length >= 2 && minLen / maxLen >= 0.75 && (normA.includes(normB) || normB.includes(normA))));
  if (!similar) return null;
  const fallbackWords = (): RenderToken[] => {
    const anySpaced = words.some(w => /\s$/.test(w.text));
    const textHasSpaces = /\s/.test(text);
    return words.map((w, idx) => {
      const next = words[idx + 1];
      const needsSpace =
        !anySpaced &&
        textHasSpaces &&
        Boolean(next) &&
        !/\s$/.test(w.text) &&
        !/^[\s.,;:!?)'"’\]]/.test(next.text);
      return {
        text: needsSpace ? `${w.text} ` : w.text,
        isBg: w.isBackground,
      };
    });
  };
  if (normA !== normB) return fallbackWords();
  const normText = text.replace(/[’‘]/g, "'");
  const lowerText = normText.toLocaleLowerCase();
  const out: RenderToken[] = [];
  let cursor = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const core = w.text.trim() || w.text;
    const normCore = core.replace(/[’‘]/g, "'");
    const lowerCore = normCore.toLocaleLowerCase();
    let at = core ? text.indexOf(core, cursor) : -1;
    if (at < 0 && normCore) at = normText.indexOf(normCore, cursor);
    if (at < 0 && lowerCore) at = lowerText.indexOf(lowerCore, cursor);
    if (at < 0) return fallbackWords();
    const after = at + core.length;
    const nextCore = words[i + 1] ? (words[i + 1].text.trim() || words[i + 1].text) : '';
    const normNext = nextCore.replace(/[’‘]/g, "'");
    const lowerNext = normNext.toLocaleLowerCase();
    let nextAt = nextCore ? text.indexOf(nextCore, after) : -1;
    if (nextAt < 0 && normNext) nextAt = normText.indexOf(normNext, after);
    if (nextAt < 0 && lowerNext) nextAt = lowerText.indexOf(lowerNext, after);
    if (i < words.length - 1 && nextAt >= 0 && !text.slice(after, nextAt).trim()) {
      out.push({ text: text.slice(cursor, nextAt), isBg: w.isBackground });
      cursor = nextAt;
    } else if (i === words.length - 1) {
      out.push({ text: text.slice(cursor), isBg: w.isBackground });
      cursor = text.length;
    } else {
      out.push({ text: text.slice(cursor, after) + (/\s$/.test(w.text) ? ' ' : ''), isBg: w.isBackground });
      cursor = after;
    }
  }
  return out.length === words.length ? out : fallbackWords();
}

const isMarked = (text: string, marked: Set<string>) =>
  marked.size > 0 && text.split(/\s+/).some(part => marked.has(markKey(part)));

/** Plain text with every word addressable, so a right click knows which one it landed on. */
function words_(text: string, marked: Set<string>) {
  return text.split(/(\s+)/).map((part, index) =>
    !part || /^\s+$/.test(part) ? part : (
      <span key={index} data-w={part} data-mark={isMarked(part, marked) || undefined}>{part}</span>
    )
  );
}

const LyricLine = memo(function LyricLine({
  index,
  text,
  words,
  singer,
  translated,
  showTranslation,
  translating,
  marks,
  time,
  state,
  highlightMode,
  distance,
  disabled,
  onSeek,
}: {
  index: number;
  text: string;
  words?: LyricWord[];
  singer?: string;
  translated?: string;
  showTranslation: boolean;
  translating?: boolean;
  /** Highlighted words of this song, one per line of the string. */
  marks: string;
  time: number;
  state: 'past' | 'active' | 'upcoming';
  highlightMode: 'character' | 'word' | 'phrase';
  distance: number;
  disabled: boolean;
  onSeek: (time: number) => void;
}) {
  const handle = useCallback(() => onSeek(time), [onSeek, time]);
  const isActive = state === 'active';
  const wordClusters = useMemo(() => {
    if (!isActive || highlightMode === 'phrase') return null;
    if (highlightMode === 'word') {
      const pieces = alignRenderTokens(text, words);
      if (!pieces) return null;
      // Keep multi-syllable words ("e" + "nough") together so lines never break mid-word.
      const clusters: RenderToken[][] = [];
      let current: RenderToken[] = [];
      for (const piece of pieces) {
        current.push(piece);
        if (/\s$/.test(piece.text)) {
          clusters.push(current);
          current = [];
        }
      }
      if (current.length) clusters.push(current);
      return clusters;
    }
    const wordUnits = text.match(/\S+\s*/g) || [text];
    return wordUnits.map((unit): RenderToken[] =>
      Array.from(graphemes.segment(unit), token => ({ text: token.segment }))
    );
  }, [isActive, text, words, highlightMode]);
  const marked = useMemo(() => new Set(marks ? marks.split('\n') : []), [marks]);
  const clampedDist = Math.min(4, Math.max(0, distance));
  return (
    <button
      type="button"
      data-line-index={index}
      data-active={isActive}
      data-state={state}
      data-dist={clampedDist}
      data-singer={singer || undefined}
      data-line-text={text}
      disabled={disabled}
      onClick={handle}
      className={`lyrics-row ${isActive ? 'lyrics-line-active' : 'lyrics-line'} ${showTranslation ? 'is-split' : ''}`}
    >
      <span className="lyrics-col-original">
        {wordClusters
          ? wordClusters.map((cluster, gi) => {
              const whole = cluster.map(tok => tok.text).join('').trim();
              const mark = { 'data-w': whole, 'data-mark': isMarked(whole, marked) || undefined };
              const lastTok = cluster[cluster.length - 1];
              const hasSpaceAfter = Boolean(lastTok && /\s+$/.test(lastTok.text));
              const joined = cluster.length > 1 || highlightMode === 'character';
              const items = cluster.map((tok, ti) => {
                const displayText =
                  ti === cluster.length - 1 && hasSpaceAfter
                    ? tok.text.replace(/\s+$/, '')
                    : tok.text;
                return (
                  <span
                    key={ti}
                    className={`${highlightMode === 'word' ? 'lyric-char lyric-word' : 'lyric-char'}${tok.isBg ? ' is-bg' : ''}`}
                    data-word-state={highlightMode === 'word' ? 'idle' : undefined}
                    {...(joined ? {} : mark)}
                  >
                    {displayText}
                  </span>
                );
              });
              return joined ? (
                <React.Fragment key={gi}>
                  <span className="lyric-word-join" {...mark}>
                    {items}
                  </span>
                  {hasSpaceAfter ? ' ' : null}
                </React.Fragment>
              ) : (
                <React.Fragment key={gi}>
                  {items}
                  {hasSpaceAfter ? ' ' : null}
                </React.Fragment>
              );
            })
          : words_(text, marked)}
      </span>
      {showTranslation && (
        <span className="lyrics-col-translation" aria-label="Traducción">
          {translated ? translated : translating ? <span className="lyrics-trans-skeleton" aria-hidden="true" /> : '\u00a0'}
        </span>
      )}
    </button>
  );
});

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function LyricsFixModal({
  trackId,
  initialTitle,
  initialArtist,
  duration,
  currentLyrics,
  online,
  onApplied,
  onReset,
  onReport,
  onClose,
}: {
  trackId: string;
  initialTitle: string;
  initialArtist: string;
  duration: number;
  currentLyrics: Lyrics | null;
  online: boolean;
  onApplied: (next: Lyrics) => void;
  onReset: () => void;
  onReport?: () => void;
  onClose: () => void;
}) {
  const cleanId = useMemo(() => lyricsLookupIdentity(initialTitle, initialArtist), [initialTitle, initialArtist]);
  const [tab, setTab] = useState<'search' | 'manual'>('search');
  const [qTitle, setQTitle] = useState(cleanId.track || initialTitle);
  const [qArtist, setQArtist] = useState(cleanId.performer || initialArtist);
  const [results, setResults] = useState<LyricsSearchCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [manualText, setManualText] = useState(() => {
    if (currentLyrics?.lines.length) {
      return currentLyrics.lines
        .map(l => {
          const m = String(Math.floor(l.time / 60)).padStart(2, '0');
          const s = (l.time % 60).toFixed(2).padStart(5, '0');
          return `[${m}:${s}] ${l.text}`;
        })
        .join('\n');
    }
    return currentLyrics?.plain || '';
  });
  const abortRef = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  useDialogFocus(dialog, true, () => { if (!saving) onClose(); });

  const runSearch = useCallback(async (t: string, ar: string) => {
    if (!online) {
      setSearchError('Sin conexión para buscar en el catálogo. Puedes pegar tu letra manualmente.');
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSearching(true);
    setSearchError('');
    try {
      const list = await searchLyricsCandidates(t, ar, duration, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setResults(list);
        if (!list.length) setSearchError('No se encontraron versiones con esos términos. Prueba acortando el título o artista.');
      }
    } catch {
      if (!ctrl.signal.aborted) setSearchError('No se pudo consultar el catálogo de letras.');
    } finally {
      if (!ctrl.signal.aborted) setSearching(false);
    }
  }, [duration, online]);

  useEffect(() => {
    if (tab === 'search' && online) {
      void runSearch(qTitle, qArtist);
    }
    return () => abortRef.current?.abort();
  }, []); // initial search on open

  const save = async (next: Lyrics | null) => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      let saved: Lyrics | null = null;
      if (next) saved = await saveTrackLyricsOverride(trackId, next);
      else await clearTrackLyricsOverride(trackId);
      window.dispatchEvent(new CustomEvent(LYRICS_OVERRIDE_EVENT, { detail: { trackId, lyrics: saved } }));
      if (saved) onApplied(saved);
      else onReset();
      onClose();
    } catch {
      setSaveError('No se pudo guardar la letra. Conservamos tu texto para que puedas reintentar.');
      setSaving(false);
    }
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="lyrics-fix-backdrop"
      aria-modal="true"
      aria-busy={saving}
      aria-label="Arreglar letra de esta canción"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
      onMouseDown={e => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="lyrics-fix-modal">
        <header className="lyrics-fix-header">
          <div>
            <h4>Arreglar letra</h4>
            <p>El cambio se guarda de forma persistente para esta canción.</p>
          </div>
          <button type="button" className="lyrics-fix-close" disabled={saving} aria-label="Cerrar" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <div className="lyrics-fix-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'search'}
            className={tab === 'search' ? 'is-active' : ''}
            onClick={() => setTab('search')}
          >
            <Search size={13} /> Buscar versión
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manual'}
            className={tab === 'manual' ? 'is-active' : ''}
            onClick={() => setTab('manual')}
          >
            <FileText size={13} /> Pegar LRC o texto
          </button>
          {currentLyrics?.isOverride && (
            <button
              type="button"
              className="lyrics-fix-reset-btn"
              disabled={saving}
              onClick={() => void save(null)}
              title="Volver a la detección automática"
            >
              <RotateCcw size={12.5} /> Automática
            </button>
          )}
        </div>
        {saveError && <p className="lyrics-fix-save-error" role="alert">{saveError}</p>}

        {tab === 'search' ? (
          <div className="lyrics-fix-body">
            <form
              className="lyrics-fix-search-row"
              onSubmit={e => {
                e.preventDefault();
                void runSearch(qTitle, qArtist);
              }}
            >
              <input
                type="text"
                placeholder="Título de la canción"
                value={qTitle}
                onChange={e => setQTitle(e.target.value)}
              />
              <input
                type="text"
                placeholder="Artista"
                value={qArtist}
                onChange={e => setQArtist(e.target.value)}
              />
              <button type="submit" className="btn-primary" disabled={searching}>
                {searching ? 'Buscando…' : 'Buscar'}
              </button>
            </form>

            {searchError && <p className="lyrics-fix-status">{searchError}</p>}

            <div className="lyrics-fix-results custom-scroll">
              {results.map((cand, idx) => {
                const snippet = (cand.plainLyrics || cand.syncedLyrics || '')
                  .replace(/\[[^\]]*\]/g, '')
                  .split(/\r?\n/)
                  .map(s => s.trim())
                  .filter(Boolean)
                  .slice(0, 2)
                  .join(' · ');
                const isWordSynced = Boolean(cand.preparsedLines?.some(l => l.words && l.words.length >= 2));
                return (
                  <article key={`${cand.sourceName || 'lrc'}-${cand.id || idx}-${cand.trackName}-${cand.duration}`} className="lyrics-fix-result">
                    <div className="lyrics-fix-result-meta">
                      <div className="lyrics-fix-result-top">
                        <strong>{cand.trackName}</strong>
                        <span className={`lyrics-fix-badge ${cand.hasSynced ? 'is-synced' : ''}`}>
                          {isWordSynced ? 'Palabra por palabra' : cand.hasSynced ? 'Sincronizada' : cand.instrumental ? 'Instrumental' : 'Texto'}
                        </span>
                        {cand.duration > 0 && (
                          <span className="lyrics-fix-dur">{formatSec(cand.duration)}</span>
                        )}
                      </div>
                      <small>{cand.artistName}{cand.albumName ? ` · ${cand.albumName}` : ''}</small>
                      {snippet && <p className="lyrics-fix-snippet">{snippet}</p>}
                    </div>
                    <button
                      type="button"
                      className="btn-secondary lyrics-fix-pick-btn"
                      disabled={saving}
                      onClick={() => void save(buildLyricsFromCandidate(cand, duration))}
                    >
                      <Check size={13} /> Usar
                    </button>
                  </article>
                );
              })}
            </div>
            {onReport && (
              <div className="lyrics-fix-footer-actions">
                <button type="button" className="lyrics-fix-report-btn" disabled={saving} onClick={onReport} style={{ marginRight: 'auto' }}>
                  <Flag size={13.5} aria-hidden="true" />
                  <span>Reportar falla en esta letra</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="lyrics-fix-body">
            <p className="lyrics-fix-hint">
              Pega texto plano o formato sincronizado LRC (ejemplo: <code>[00:14.50] Primera línea</code>).
            </p>
            <textarea
              className="lyrics-fix-textarea custom-scroll"
              aria-label="Letra de reemplazo"
              value={manualText}
              onChange={e => setManualText(e.target.value)}
              placeholder="[00:12.00] Escribe o pega la letra aquí..."
              rows={11}
            />
            <div className="lyrics-fix-footer-actions">
              {onReport && (
                <button type="button" className="lyrics-fix-report-btn" disabled={saving} onClick={onReport} style={{ marginRight: 'auto' }}>
                  <Flag size={13.5} aria-hidden="true" />
                  <span>Reportar falla en esta letra</span>
                </button>
              )}
              <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={saving || !manualText.trim()}
                onClick={() => void save(buildLyricsFromManualInput(manualText, duration))}
              >
                <Sparkles size={13} /> Guardar letra
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>,
    document.fullscreenElement || document.body
  );
}

function LyricsPanel({
  onHide,
  suspended = false,
  fullscreen = false,
  dockTarget,
  onTranslationActiveChange,
  videoPlayback,
}: {
  onHide?: () => void;
  suspended?: boolean;
  fullscreen?: boolean;
  dockTarget?: HTMLElement | null;
  onTranslationActiveChange?: (active: boolean) => void;
  videoPlayback?: { time: () => number; seek: (seconds: number) => void; playing: boolean; duration: number; revision: number };
}) {
  const a = useAppSlice([
    'tracks',
    'currentTrackId',
    'musicDuration',
    'youtubeVideoUrl',
    'setMusicProgress',
    'settings',
    'updateSettings',
    'updateTrack',
    'isPlayingMusic',
  ]);
  const track = a.tracks.find(t => t.id === a.currentTrackId);
  const highlightMode = a.settings.lyricsHighlightMode || 'word';
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [active, setActive] = useState(-1);
  const [interlude, setInterlude] = useState<LyricGapState>({ active: false, beforeIndex: -1, progress: 0 });
  const paneRef = useRef<HTMLElement>(null);

  // Once on, translation stays on for every song until it is switched off.
  const translateOn = useSyncExternalStore(translationSwitch.subscribe, translationSwitch.isOn);
  const marks = useSyncExternalStore(lyricMarks.subscribe, () => lyricMarks.of(track?.id));
  const markedKeys = useMemo(() => marks.map(mark => mark.key).join('\n'), [marks]);
  const plainMarkedSet = useMemo(() => new Set(marks.map(mark => mark.key)), [marks]);
  const [translateTarget, setTranslateTarget] = useState<LyricsTranslateTarget>(() => {
    try {
      const saved = localStorage.getItem(TRANSLATE_LANG_KEY);
      if (saved === 'es' || saved === 'en' || saved === 'auto') return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [translatedLangLabel, setTranslatedLangLabel] = useState<'ES' | 'EN' | ''>('');
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [translateRetry, setTranslateRetry] = useState(0);
  const reducedMotionRef = useRef(
    typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion:reduce)').matches : false
  );
  const lastEnergyRef = useRef('');

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion:reduce)');
    const sync = () => { reducedMotionRef.current = mq.matches; };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const [syncTrayOpen, setSyncTrayOpen] = useState(false);
  const [fixModalOpen, setFixModalOpen] = useState(false);

  const palette = useCoverPalette(track?.coverImage || track?.coverUrl);
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(TRANSLATE_LANG_KEY, translateTarget);
    } catch {
      /* ignore */
    }
  }, [translateTarget]);

  const showSplitTranslation = Boolean(translateOn && lyrics && !lyrics.instrumental);
  useEffect(() => {
    onTranslationActiveChange?.(showSplitTranslation);
  }, [showSplitTranslation, onTranslationActiveChange]);

  const retryTrack = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const online = !a.settings.musicOffline;
  const duration = Math.round(a.musicDuration || track?.duration || 0);
  const [localOffset, setLocalOffset] = useState<number>(0);
  useEffect(() => {
    if (!track) {
      setLocalOffset(0);
      return;
    }
    const sync = () => {
      const resolved = typeof track.lyricsOffsetSeconds === 'number' && Number.isFinite(track.lyricsOffsetSeconds)
        ? track.lyricsOffsetSeconds
        : getPersistedLyricsOffset(track.id, track.title, track.artist);
      setLocalOffset(Math.max(-30, Math.min(30, Math.round(resolved * 10) / 10)));
    };
    sync();
    window.addEventListener(LYRICS_OFFSETS_CHANGED, sync);
    return () => window.removeEventListener(LYRICS_OFFSETS_CHANGED, sync);
  }, [track?.id, track?.title, track?.artist, track?.lyricsOffsetSeconds]);
  const offset = localOffset;
  const seekDuration = a.musicDuration || duration;
  const isPlaying = videoPlayback ? videoPlayback.playing : a.isPlayingMusic;
  const lookupIdentity = useRef('');
  const fetchedDurationRef = useRef<{ identity: string; duration: number; recordingDuration?: number; hasSynced: boolean; retry: number }>({
    identity: '',
    duration: 0,
    hasSynced: false,
    retry: -1,
  });

  // Keep synced with overrides saved from another mounted LyricsPanel
  useEffect(() => {
    const onOverride = (e: Event) => {
      const detail = (e as CustomEvent<{ trackId: string; lyrics: Lyrics | null }>).detail;
      if (!detail || detail.trackId !== track?.id) return;
      if (detail.lyrics) {
        setLyrics(detail.lyrics);
        setError('');
      } else {
        retryTrack.current = track.id;
        setRetry(v => v + 1);
      }
    };
    window.addEventListener(LYRICS_OVERRIDE_EVENT, onOverride);
    return () => window.removeEventListener(LYRICS_OVERRIDE_EVENT, onOverride);
  }, [track?.id]);

  useEffect(() => {
    const identity = JSON.stringify([track?.id, track?.title, track?.artist]);
    const changed = lookupIdentity.current !== identity;
    lookupIdentity.current = identity;
    if (changed) {
      setLyrics(null);
      setActive(-1);
      setInterlude({ active: false, beforeIndex: -1, progress: 0 });
      setTranslatedLines(null);
      setTranslateError('');
    }
    setError('');
    if (!track) {
      setBusy(false);
      return;
    }
    const prevFetch = fetchedDurationRef.current;
    const isDurationRefineOnly =
      !changed &&
      prevFetch.identity === identity &&
      prevFetch.retry === retry &&
      retryTrack.current !== track.id &&
      prevFetch.hasSynced &&
      !(prevFetch.duration <= 0 && duration > 15) &&
      (!duration || Math.abs((prevFetch.recordingDuration || prevFetch.duration) - duration) <= 2);
    if (isDurationRefineOnly) {
      return;
    }
    if (!changed && duration > 0 && prevFetch.recordingDuration && Math.abs(prevFetch.recordingDuration - duration) > 2) {
      setLyrics(value => value?.isOverride ? value : null);
    }
    const controller = new AbortController();
    setBusy(changed);
    void loadLyrics(
      track.title,
      track.artist,
      duration,
      online,
      controller.signal,
      retryTrack.current === track.id,
      track.id,
      youtubeVideoId(track)
    )
      .then(value => {
        if (!controller.signal.aborted) {
          fetchedDurationRef.current = {
            identity,
            duration,
            recordingDuration: value?.recordingDuration,
            hasSynced: Boolean(value?.lines?.length),
            retry,
          };
          setLyrics(value);
          // Another cut of the song is playing: listen to both and move the verses.
          if (value?.reference && !value.isOverride) {
            void placeLyrics(track, value)
              .then(placed => {
                if (!controller.signal.aborted) setLyrics(current => (current === value ? placed : current));
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('No se pudo consultar la letra. Vuelve a intentarlo cuando tengas conexión.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    retryTrack.current = null;
    return () => controller.abort();
  }, [track?.id, track?.title, track?.artist, duration, online, retry]);

  // Synchronized 1-to-1 translation loader
  const sourceTextLines = useMemo(() => {
    if (!lyrics || lyrics.instrumental) return [];
    if (lyrics.lines.length) return lyrics.lines.map(l => (l.text || '').trim());
    if (lyrics.plain) return lyrics.plain.split(/\r?\n/);
    return [];
  }, [lyrics]);

  useEffect(() => {
    if (!translateOn || !track || !sourceTextLines.length) {
      setTranslating(false);
      setTranslateError('');
      return;
    }
    const controller = new AbortController();
    setTranslating(true);
    setTranslateError('');
    setTranslatedLines(null);
    void translateLyricsLines(track.id, sourceTextLines, translateTarget, controller.signal, online)
      .then(res => {
        if (!controller.signal.aborted) {
          setTranslatedLines(res.lines);
          setTranslatedLangLabel(res.targetLang === 'en' ? 'EN' : 'ES');
          setTranslateError('');
        }
      })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setTranslateError(reason instanceof Error ? reason.message : 'No se pudo traducir ahora.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setTranslating(false);
      });
    return () => controller.abort();
  }, [translateOn, translateTarget, track?.id, sourceTextLines, online, translateRetry]);

  const userScrollingRef = useRef(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scrollAnimRef = useRef<number>(0);
  const charCacheRef = useRef<{
    index: number;
    nodes: HTMLElement[];
    values: Float32Array;
    states: Int8Array;
    cumWeights: Float32Array;
    totalWeight: number;
    wordTimings: DirectWordTiming[] | null;
  }>({
    index: -1,
    nodes: [],
    values: new Float32Array(0),
    states: new Int8Array(0),
    cumWeights: new Float32Array(0),
    totalWeight: 1,
    wordTimings: null,
  });

  // Reset cached active-line character nodes whenever active line or track/lyrics change
  useLayoutEffect(() => {
    charCacheRef.current = {
      index: -1,
      nodes: [],
      values: new Float32Array(0),
      states: new Int8Array(0),
      cumWeights: new Float32Array(0),
      totalWeight: 1,
      wordTimings: null,
    };
  }, [active, lyrics, track?.id, highlightMode]);

  const lyricsLinesRef = useRef(lyrics?.lines);
  lyricsLinesRef.current = lyrics?.lines;
  const lyricsDurRef = useRef(duration);
  lyricsDurRef.current = duration;

  const pendingLinePaint = useRef<{ index: number; progress: number; adjustedSeconds?: number } | undefined>(undefined);
  const handleLineProgress = useCallback((lineIdx: number, progress: number, adjustedSeconds?: number) => {
    const el = scroller.current;
    if (!el) return;
    let cache = charCacheRef.current;
    const lineSwitched = cache.index !== lineIdx || !cache.nodes.length;
    if (lineSwitched) {
      const row = el.querySelector<HTMLElement>(`button.lyrics-row[data-line-index="${lineIdx}"][data-active="true"]`);
      if (!row) {
        pendingLinePaint.current = { index: lineIdx, progress, adjustedSeconds };
        return;
      }
      const nodes = Array.from(row.querySelectorAll<HTMLElement>('.lyric-word, .lyric-char'));
      if (!nodes.length) return;
      const cumWeights = new Float32Array(nodes.length);
      let acc = 0;
      for (let i = 0; i < nodes.length; i++) {
        cumWeights[i] = acc;
        acc += nodes[i].textContent?.length || 1;
      }
      const lines = lyricsLinesRef.current;
      const lineObj = lines?.[lineIdx];
      const nextTime = lines?.[lineIdx + 1]?.time ?? lyricsDurRef.current;
      const candidateTimings = highlightMode === 'word' && lineObj?.words?.length === nodes.length
        ? buildDirectWordTimings(lineObj, nextTime)
        : null;
      cache = {
        index: lineIdx,
        nodes,
        values: new Float32Array(nodes.length).fill(-1),
        states: new Int8Array(nodes.length).fill(-1),
        cumWeights,
        totalWeight: Math.max(1, acc),
        wordTimings: candidateTimings,
      };
      charCacheRef.current = cache;
    }
    pendingLinePaint.current = undefined;
    const total = cache.nodes.length;
    if (!total) return;
    const clampedProgress = Math.max(0, Math.min(1, progress));
    const head = clampedProgress * cache.totalWeight;
    const hasDirectTime = Boolean(cache.wordTimings && typeof adjustedSeconds === 'number' && Number.isFinite(adjustedSeconds));
    for (let i = 0; i < total; i++) {
      let clamped: number;
      if (hasDirectTime && cache.wordTimings) {
        const { start, end } = cache.wordTimings[i];
        clamped = end <= start ? Number((adjustedSeconds as number) >= start)
          : Math.max(0, Math.min(1, ((adjustedSeconds as number) - start) / (end - start)));
      } else {
        const startW = cache.cumWeights[i];
        const endW = i + 1 < total ? cache.cumWeights[i + 1] : cache.totalWeight;
        const spanW = Math.max(1, endW - startW);
        clamped = Math.max(0, Math.min(1, (head - startW) / spanW));
      }
      const lit = highlightMode === 'word' ? clamped : (clamped <= 0 ? 0 : clamped >= 1 ? 1 : clamped * clamped * (3 - 2 * clamped));
      const node = cache.nodes[i];
      if (highlightMode === 'word') {
        const nextState = lit <= 0.002 ? 0 : lit >= 0.998 ? 2 : 1;
        if (cache.states[i] !== nextState) {
          cache.states[i] = nextState;
          node.dataset.wordState = nextState === 0 ? 'idle' : nextState === 2 ? 'done' : 'live';
          if (nextState !== 1) {
            node.style.removeProperty('--w');
            node.style.removeProperty('--w-lift');
            cache.values[i] = nextState === 0 ? 0 : 1;
          }
        }
        if (nextState === 1 && Math.abs(lit - cache.values[i]) > 0.004) {
          cache.values[i] = lit;
          node.style.setProperty('--w', lit.toFixed(3));
          const lift = Math.sin(lit * Math.PI);
          node.style.setProperty('--w-lift', lift.toFixed(3));
        }
      } else if (Math.abs(lit - cache.values[i]) > 0.004) {
        cache.values[i] = lit;
        node.style.setProperty('--c', lit.toFixed(3));
      }
    }
  }, [highlightMode]);

  useLayoutEffect(() => {
    const pending = pendingLinePaint.current;
    if (pending?.index === active) handleLineProgress(active, pending.progress, pending.adjustedSeconds);
  }, [active, handleLineProgress]);

  const recenter = useCallback((smooth = false) => {
    const el = scroller.current;
    if (!el) return;
    const viewportHeight = el.clientHeight;
    const edgeSpace = `${Math.ceil(viewportHeight * 0.42)}px`;
    if (el.style.getPropertyValue('--lyrics-edge-space') !== edgeSpace) el.style.setProperty('--lyrics-edge-space', edgeSpace);
    const line =
      el.querySelector<HTMLElement>('.lyrics-interlude') ||
      el.querySelector<HTMLElement>('[data-active=true]') ||
      el.querySelector<HTMLElement>('button.lyrics-row');
    if (!line) return;
    const box = el.getBoundingClientRect();
    const verse = line.getBoundingClientRect();
    // Place active line at ~36% height so upcoming lines read effortlessly
    const focalOffset = viewportHeight * 0.36;
    const targetTop = Math.max(0, el.scrollTop + verse.top - box.top - focalOffset + verse.height * 0.35);
    if (scrollAnimRef.current) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = 0;
    }
    const reduced = reducedMotionRef.current;
    if (!smooth || reduced || Math.abs(targetTop - el.scrollTop) < 2) {
      el.scrollTop = targetTop;
      return;
    }
    const startTop = el.scrollTop;
    const delta = targetTop - startTop;
    const durMs = Math.min(400, Math.max(200, Math.abs(delta) * 1.1));
    const started = performance.now();
    const step = (now: number) => {
      if (userScrollingRef.current) {
        scrollAnimRef.current = 0;
        return;
      }
      const u = Math.min(1, (now - started) / durMs);
      // Smooth quintic ease-out (silky Apple Music lyric glide)
      const eased = 1 - Math.pow(1 - u, 4);
      el.scrollTop = startTop + delta * eased;
      if (u < 1) {
        scrollAnimRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimRef.current = 0;
      }
    };
    scrollAnimRef.current = requestAnimationFrame(step);
  }, []);

  const resumeFollowing = useCallback(() => {
    userScrollingRef.current = true;
    if (scrollAnimRef.current) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = 0;
    }
    clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => {
      userScrollingRef.current = false;
      recenter(true);
    }, 1800);
  }, [recenter]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let live = true;
    let frame = 0;
    const align = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (live && !userScrollingRef.current) recenter(false);
      });
    };
    recenter(false);
    const observer = new ResizeObserver(align);
    observer.observe(el, { box: 'border-box' });
    window.addEventListener('resize', align);
    document.fonts?.addEventListener('loadingdone', align);
    void document.fonts?.ready.then(() => {
      if (live) align();
    });
    return () => {
      live = false;
      observer.disconnect();
      window.removeEventListener('resize', align);
      document.fonts?.removeEventListener('loadingdone', align);
      cancelAnimationFrame(frame);
      if (scrollAnimRef.current) {
        cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = 0;
      }
      clearTimeout(resumeTimer.current);
      userScrollingRef.current = false;
    };
  }, [lyrics, busy, track?.id, showSplitTranslation, recenter]);

  const previousVerse = useRef({ track: '', index: -1, gap: false });
  useLayoutEffect(() => {
    if (userScrollingRef.current) return;
    const previous = previousVerse.current;
    const continuous =
      previous.track === track?.id &&
      (interlude.active || (previous.index >= 0 && Math.abs(active - previous.index) <= 2));
    recenter(continuous);
    previousVerse.current = { track: track?.id || '', index: active, gap: interlude.active };
  }, [active, interlude.active, interlude.beforeIndex, busy, lyrics, track?.id, recenter]);

  const songTitle = track?.title || '';
  const songArtist = track?.artist || '';
  const playbackTime = useRef<(() => number) | null>(null);
  const applyOffset = useCallback(
    (value: number) => {
      if (!track) return;
      const next = Math.max(-30, Math.min(30, Math.round(value * 10) / 10));
      setLocalOffset(next);
      savePersistedLyricsOffset(next, track.id, track.title, track.artist);
      void a.updateTrack(track.id, { lyricsOffsetSeconds: next }, true);
    },
    [track, a.updateTrack]
  );
  const handleSeekLine = useCallback(
    (t: number) => {
      userScrollingRef.current = false;
      if (syncTrayOpen && playbackTime.current) {
        // People press a moment after they hear the verse start.
        applyOffset(playbackTime.current() - 0.15 - t);
        return;
      }
      if (videoPlayback) {
        videoPlayback.seek(Math.max(0, t + offset));
        return;
      }
      if (!seekDuration) return;
      a.setMusicProgress(Math.max(0, Math.min(1, (t + offset) / seekDuration)));
    },
    [a.setMusicProgress, applyOffset, offset, seekDuration, syncTrayOpen, videoPlayback]
  );

  const syncTray = (
    <div className="lyrics-sync-pill" role="group" aria-label="Sincronización fina de letra">
      <button type="button" onClick={() => applyOffset(offset - 0.1)} title="Adelantar la letra 0,1 s" aria-label="Adelantar la letra">−</button>
      <button
        type="button"
        className="lyrics-sync-readout"
        disabled={!offset}
        onClick={() => applyOffset(0)}
        title={offset ? 'Volver a la sincronización original' : 'Sincronización original'}
      >
        {offset > 0 ? '+' : ''}{offset.toFixed(1)} s
      </button>
      <button type="button" onClick={() => applyOffset(offset + 0.1)} title="Retrasar la letra 0,1 s" aria-label="Retrasar la letra">+</button>
      <span className="lyrics-sync-hint">Toca el verso que suena ahora</span>
    </div>
  );

  const handleAudioEnergy = useCallback((rms: number, bass: number, db = rms, vocalIntensity = rms) => {
    const pane = paneRef.current;
    if (!pane) return;
    const energy = Math.min(1, Math.max(0, vocalIntensity * 0.5 + db * 0.3 + bass * 0.2));
    const q = energy.toFixed(2);
    if (q === lastEnergyRef.current) return;
    lastEnergyRef.current = q;
    pane.style.setProperty('--lyric-energy', q);
  }, []);

  const reportLyricsIssue = useCallback((missing = false) => {
    if (!track) return;
    const hasWordSync = Boolean(lyrics?.lines?.some(l => l.words && l.words.length >= 2));
    const activeSample = active >= 0 && lyrics?.lines?.[active]?.text ? lyrics.lines[active].text : '';
    void openQuickReport({
      kind: missing ? 'suggestion' : 'problem',
      area: 'Música',
      title: missing ? 'Sugerir letra' : 'Reportar falla en la letra',
      summary: missing
        ? `Letra faltante: ${track.title} — ${track.artist || 'artista desconocido'}`
        : `Falla de letra o sincronización en "${track.title}"`,
      detail: missing
        ? `Sugiero agregar letra sincronizada para "${track.title}" de ${track.artist || 'artista desconocido'}.`
        : `La letra de "${track.title}" (${track.artist || 'artista desconocido'}) presenta desfase, palabras incorrectas o mala sincronización.`,
      metadata: {
        Canción: track.title,
        Artista: track.artist || 'Artista desconocido',
        Duración: formatSec(duration),
        Fuente: track.source,
        Proveedor: lyrics?.source || 'Sin letra',
        'Palabra a palabra': hasWordSync ? 'Sí' : 'No',
        Modo: highlightMode,
        Desfase: `${offset}s`,
        ...(activeSample ? { 'Línea actual': activeSample.slice(0, 80) } : {}),
      },
    });
  }, [track, lyrics, active, duration, highlightMode, offset]);

  const cycleHighlightMode = useCallback(() => {
    const next = highlightMode === 'word' ? 'character' : highlightMode === 'character' ? 'phrase' : 'word';
    a.updateSettings({ lyricsHighlightMode: next });
  }, [highlightMode, a.updateSettings]);

  const cycleTranslateLang = useCallback(() => {
    setTranslateTarget(prev => (prev === 'auto' ? 'es' : prev === 'es' ? 'en' : 'auto'));
  }, []);

  // Right click highlights a word; its meaning is looked up so the list is ready to study.
  const markWord = (event: React.MouseEvent) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-w]');
    if (!target || !track) return;
    event.preventDefault();
    event.stopPropagation();
    const line = target.closest<HTMLElement>('[data-line-text]')?.dataset.lineText || '';
    const word = lyricMarks.toggle(track.id, { title: track.title, artist: track.artist }, target.dataset.w || '', line);
    if (!word || !online) return;
    const trackId = track.id;
    const into = translateTarget === 'auto' ? guessTargetLang(sourceTextLines) : translateTarget;
    void translateWords([word], into, AbortSignal.timeout(15000))
      .then(([meaning]) => lyricMarks.setMeanings(trackId, { [word]: meaning }))
      .catch(() => {});
  };

  // The study list is offered once the last line has been reached.
  const lastReached = Boolean(lyrics?.lines.length && active >= lyrics.lines.length - 1);
  useEffect(() => {
    if (lastReached && track && lyricMarks.of(track.id).length) lyricMarks.offer(track.id);
  }, [lastReached, track?.id]);

  const syncedMismatch = Boolean(
    lyrics &&
    !lyrics.isOverride &&
    lyrics.lines.length >= 3 &&
    seekDuration > 25 &&
    lyrics.lines[lyrics.lines.length - 1].time > seekDuration + 6
  );
  const plainFallbackText = useMemo(() => {
    if (!lyrics) return '';
    return (lyrics.plain || '').trim() || lyrics.lines.map(l => l.text).filter(Boolean).join('\n');
  }, [lyrics]);

  return (
    <section
      ref={paneRef}
      className={`lyrics-pane ${fullscreen ? 'is-fullscreen' : ''} ${showSplitTranslation ? 'has-translation' : ''}`}
      data-ambient={!suspended && visible && isPlaying}
      data-translated={showSplitTranslation}
      style={
        {
          '--lyrics-solid':
            'oklch(32% .055 ' +
            [...(track?.id || '')].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 0) +
            ')',
          '--album-surface': palette?.surfaceColor,
          '--album-accent': palette?.accentColor,
          '--album-secondary': palette?.secondaryColor,
          '--lyrics-wash':
            'oklch(65% .09 ' +
            ([...(track?.id || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360) +
            ')',
        } as React.CSSProperties
      }
      aria-label="Letra de la canción"
      data-highlight-mode={highlightMode}
    >
      {track && !!lyrics?.lines.length && !syncedMismatch && !suspended && (
        <LyricsPlaybackClock
          trackId={track.id}
          youtube={!!a.youtubeVideoUrl}
          enabled={visible && isPlaying && !fixModalOpen}
          lines={lyrics.lines}
          duration={videoPlayback?.duration || a.musicDuration || duration}
          externalTime={videoPlayback?.time}
          revision={videoPlayback?.revision}
          timeRef={playbackTime}
          offset={offset}
          onActive={setActive}
          onGapChange={setInterlude}
          onAudioEnergy={handleAudioEnergy}
          onLineProgress={highlightMode === 'phrase' ? undefined : handleLineProgress}
        />
      )}

      {/* Compact header for side inspector view */}
      <header>
        <div>
          <h3>Letra</h3>
          {lyrics?.isOverride && <span className="lyrics-custom-tag">Personalizada</span>}
        </div>
        <div className="lyrics-header-actions">
          {!fullscreen && track && lyrics?.lines.length ? (
            <button
              type="button"
              className={`btn-ghost ${syncTrayOpen || offset !== 0 ? 'is-active' : ''}`}
              title={offset !== 0 ? `Sincronización (${offset > 0 ? '+' : ''}${offset.toFixed(1)}s)` : 'Ajustar sincronización'}
              aria-label="Ajustar sincronización"
              onClick={() => setSyncTrayOpen(v => !v)}
            >
              <SlidersHorizontal size={14} />
            </button>
          ) : null}
          {!fullscreen && track && (!lyrics || !lyrics.instrumental) && (
            <button
              type="button"
              className={`btn-ghost ${translateOn ? 'is-active' : ''}`}
              title={translating ? 'Traduciendo letra…' : translateOn ? 'Quitar traducción' : 'Traducir la letra'}
              aria-label="Traducir la letra"
              aria-pressed={translateOn}
              aria-busy={translating}
              onClick={() => translationSwitch.set(!translateOn)}
            >
              {translating ? <Loader2 size={14} className="spin" /> : <Languages size={14} />}
            </button>
          )}
          {!fullscreen && marks.length > 0 && track && (
            <button
              type="button"
              className="btn-ghost"
              title={`Palabras resaltadas (${marks.length})`}
              aria-label="Palabras resaltadas"
              onClick={() => lyricMarks.offer(track.id)}
            >
              <Highlighter size={14} />
            </button>
          )}
          {!fullscreen && track && (
            <button
              type="button"
              className="btn-ghost"
              title="Buscar otra versión o pegar letra"
              aria-label="Arreglar letra"
              onClick={() => setFixModalOpen(true)}
            >
              <Wand2 size={14} />
            </button>
          )}
          {!fullscreen && track && (
            <button
              type="button"
              className="btn-ghost"
              title="Reportar error o desfase en esta letra"
              aria-label="Reportar falla en la letra"
              onClick={() => reportLyricsIssue(!lyrics || !!error)}
            >
              <Flag size={13.5} />
            </button>
          )}
          {!lyrics && !busy && (
            <button
              type="button"
              className="btn-ghost"
              title="Volver a buscar la letra"
              aria-label="Volver a buscar la letra"
              disabled={!track || busy || !online}
              onClick={() => {
                retryTrack.current = track?.id || null;
                setRetry(v => v + 1);
              }}
            >
              <RefreshCw size={15} />
            </button>
          )}
        </div>
      </header>

      {!fullscreen && syncTrayOpen && track && lyrics?.lines.length ? (
        <div className="lyrics-sync-inline">{syncTray}</div>
      ) : null}

      {track && (
        <div className="lyrics-track">
          <strong>{songTitle}</strong>
          <span>{songArtist}</span>
        </div>
      )}

      {showSplitTranslation && (
        <div className="lyrics-split-header">
          <span>Original</span>
          <span className="lyrics-split-header-right">
            <span>Traducción{translatedLangLabel ? ` · ${translatedLangLabel}` : ''}</span>
            {translating && (
              <span className="lyrics-split-status" role="status">
                <Loader2 size={11} className="spin" aria-hidden="true" />
                Traduciendo…
              </span>
            )}
            {!translating && translateError && (
              <span className="lyrics-split-status is-error" role="alert">
                {translateError}
                <button
                  type="button"
                  className="lyrics-split-retry"
                  onClick={() => setTranslateRetry(v => v + 1)}
                >
                  Reintentar
                </button>
              </span>
            )}
          </span>
        </div>
      )}

      {!track ? (
        <p className="music-service-message">Elige una canción. Su letra aparecerá aquí si está disponible.</p>
      ) : busy ? (
        <p className="music-service-message" role="status">
          Buscando la letra…
        </p>
      ) : error ? (
        <p role="alert" className="music-service-message">
          {error}
        </p>
      ) : lyrics?.instrumental ? (
        <div className="lyrics-plain lyrics-placeholder">
          <p className="lyrics-placeholder-line">(Instrumental)</p>
          <p className="music-service-message">Esta grabación no tiene letra.</p>
        </div>
      ) : lyrics?.lines.length && !syncedMismatch ? (
        <div
          ref={scroller}
          className={`lyrics-lines ${showSplitTranslation ? 'is-split' : ''}`}
          onContextMenu={markWord}
          onWheel={resumeFollowing}
          onTouchMove={resumeFollowing}
          onKeyDown={event => {
            if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key)) {
              resumeFollowing();
            }
          }}
        >
          {lyrics.lines.map((line, i) => {
            const text = (line.text || '').trim() || '♪';
            const inBreak = interlude.active;
            const effectiveRef = inBreak ? interlude.beforeIndex : active;
            const state: 'past' | 'active' | 'upcoming' = inBreak
              ? i < interlude.beforeIndex
                ? 'past'
                : 'upcoming'
              : active < 0
                ? 'upcoming'
                : i < active
                  ? 'past'
                  : i === active
                    ? 'active'
                    : 'upcoming';
            const translated =
              showSplitTranslation && translatedLines && translatedLines[i] !== undefined
                ? translatedLines[i]
                : undefined;
            return (
              <React.Fragment key={i}>
                {inBreak && interlude.beforeIndex === i && (
                  <div
                    className="lyrics-interlude"
                    role="status"
                    aria-label={interlude.kind === 'intro' ? 'Introducción instrumental' : 'Pasaje instrumental'}
                  >
                    <span className={interlude.progress >= 0.08 ? 'is-on' : ''} />
                    <span className={interlude.progress >= 0.42 ? 'is-on' : ''} />
                    <span className={interlude.progress >= 0.76 ? 'is-on' : ''} />
                  </div>
                )}
                <LyricLine
                  index={i}
                  text={text}
                  words={line.words}
                  singer={line.singer}
                  translated={translated}
                  showTranslation={showSplitTranslation}
                  translating={showSplitTranslation && translating && !translatedLines}
                  marks={markedKeys}
                  time={line.time}
                  state={state}
                  highlightMode={line.words?.length ? highlightMode : 'phrase'}
                  distance={effectiveRef < 0 ? i : Math.abs(i - effectiveRef)}
                  disabled={!seekDuration}
                  onSeek={handleSeekLine}
                />
              </React.Fragment>
            );
          })}
          {interlude.active && interlude.beforeIndex >= lyrics.lines.length && (
            <div
              className="lyrics-interlude"
              role="status"
              aria-label="Cierre instrumental"
            >
              <span className={interlude.progress >= 0.08 ? 'is-on' : ''} />
              <span className={interlude.progress >= 0.42 ? 'is-on' : ''} />
              <span className={interlude.progress >= 0.76 ? 'is-on' : ''} />
            </div>
          )}
        </div>
      ) : plainFallbackText ? (
        <div className={`lyrics-plain ${showSplitTranslation ? 'is-split' : ''}`} onContextMenu={markWord}>
          {plainFallbackText.split(/\r?\n/).map((line, index) => {
            const sectionMatch = line.match(/^\s*\[([^\]]{2,36})\]\s*$/);
            return (
              <div key={index} className={`lyrics-plain-row ${showSplitTranslation ? 'is-split' : ''}`}>
                {sectionMatch ? (
                  <p className="lyrics-plain-section">{sectionMatch[1].trim()}</p>
                ) : (
                  <p data-line-text={line}>{line ? words_(line, plainMarkedSet) : '\u00a0'}</p>
                )}
                {showSplitTranslation && (
                  <p className={`lyrics-col-translation ${sectionMatch ? 'lyrics-plain-section' : ''}`}>
                    {translatedLines?.[index]
                      ? translatedLines[index]
                      : translating && !translatedLines && line.trim() && !sectionMatch
                        ? <span className="lyrics-trans-skeleton" aria-hidden="true" />
                        : '\u00a0'}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="lyrics-empty-stage">
          <div className="lyrics-empty-card">
            <span className="lyrics-empty-badge">{online ? 'Sin letra detectada' : 'Sin conexión'}</span>
            <p className="lyrics-empty-msg">
              {online
                ? 'No se encontró una letra automáticamente para esta grabación.'
                : 'La letra se buscará automáticamente cuando vuelva la conexión.'}
            </p>
            {track && !busy && (
              <div className="lyrics-recovery is-centered">
                <button type="button" className="is-primary" onClick={() => setFixModalOpen(true)}>
                  <Wand2 size={14} /> Buscar o pegar letra
                </button>
                {online && (
                  <button
                    type="button"
                    onClick={() => {
                      retryTrack.current = track.id;
                      setRetry(value => value + 1);
                    }}
                  >
                    Reintentar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => reportLyricsIssue(true)}
                >
                  <Flag size={13.5} /> Sugerir letra
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void a.updateTrack(track.id, { lyricsHidden: true }, true);
                    onHide?.();
                  }}
                >
                  <EyeOff size={14} /> Ocultar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {track && !busy && (lyrics?.instrumental || !!error) && (
        <div className="lyrics-recovery is-centered">
          <button type="button" onClick={() => setFixModalOpen(true)}>
            <Wand2 size={14} /> Arreglar o buscar letra
          </button>
          <button type="button" onClick={() => reportLyricsIssue(true)}>
            <Flag size={13.5} /> Sugerir letra
          </button>
          {online && (
            <button
              type="button"
              onClick={() => {
                retryTrack.current = track.id;
                setRetry(value => value + 1);
              }}
            >
              Volver a buscar
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void a.updateTrack(track.id, { lyricsHidden: true }, true);
              onHide?.();
            }}
          >
            <EyeOff size={14} /> Ocultar
          </button>
        </div>
      )}

      {/* Fullscreen hover-revealed bottom dock (Sync + Fix + Translate) */}
      {fullscreen && track && dockTarget && createPortal(
        <div
          className={`lyrics-hover-dock-zone ${syncTrayOpen || fixModalOpen || translating || !!translateError ? 'is-pinned' : ''}`}
          aria-label="Controles de letra"
        >
          {syncTrayOpen && lyrics?.lines.length ? syncTray : null}

          <div className="lyrics-hover-dock">
            {lyrics?.lines.length ? (
              <button
                type="button"
                className={`lyrics-dock-btn ${syncTrayOpen || offset !== 0 ? 'is-active' : ''}`}
                onClick={() => setSyncTrayOpen(v => !v)}
                title="Ajustar sincronización de esta canción"
              >
                <SlidersHorizontal size={14} />
                <span>Sincronizar{offset !== 0 ? ` (${offset > 0 ? '+' : ''}${offset.toFixed(1)}s)` : ''}</span>
              </button>
            ) : null}

            <button
              type="button"
              className="lyrics-dock-btn"
              onClick={cycleHighlightMode}
              title="Cambiar animación de lectura (Palabra / Carácter / Frase)"
            >
              <Sparkles size={14} />
              <span>{highlightMode === 'word' ? 'Palabra' : highlightMode === 'character' ? 'Carácter' : 'Frase'}</span>
            </button>

            <button
              type="button"
              className={`lyrics-dock-btn ${lyrics?.isOverride ? 'is-active' : ''}`}
              onClick={() => setFixModalOpen(true)}
              title="Buscar otra versión o pegar letra persistente"
            >
              <Wand2 size={14} />
              <span>Arreglar letra</span>
            </button>

            <button
              type="button"
              className="lyrics-dock-btn"
              onClick={() => reportLyricsIssue(!lyrics || !!error)}
              title="Reportar error o desfase en esta letra"
              aria-label="Reportar falla en la letra"
            >
              <Flag size={13.5} />
              <span>Reportar</span>
            </button>

            {marks.length > 0 && (
              <button type="button" className="lyrics-dock-btn" onClick={() => lyricMarks.offer(track.id)} title="Copiar las palabras resaltadas">
                <Highlighter size={14} />
                <span>Palabras ({marks.length})</span>
              </button>
            )}

            {(!lyrics || !lyrics.instrumental) && (
              <div className="lyrics-dock-translate-group">
                <button
                  type="button"
                  className={`lyrics-dock-btn ${translateOn ? 'is-active' : ''}`}
                  aria-pressed={translateOn}
                  aria-busy={translating}
                  onClick={() => translationSwitch.set(!translateOn)}
                  title={translating ? 'Traduciendo letra…' : 'Mostrar traducción sincronizada a la derecha'}
                >
                  {translating ? <Loader2 size={14} className="spin" /> : <Languages size={14} />}
                  <span>{translating ? 'Traduciendo…' : 'Traducir'}</span>
                </button>
                {translateOn && (
                  <button
                    type="button"
                    className="lyrics-dock-lang-btn"
                    onClick={cycleTranslateLang}
                    title="Cambiar idioma de traducción (Auto / ES / EN)"
                  >
                    {translateTarget === 'auto'
                      ? translatedLangLabel || 'AUTO'
                      : translateTarget.toUpperCase()}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>, dockTarget
      )}

      <LyricStudyCard />

      {fixModalOpen && track && (
        <LyricsFixModal
          key={track.id}
          trackId={track.id}
          initialTitle={track.title}
          initialArtist={track.artist}
          duration={duration}
          currentLyrics={lyrics}
          online={online}
          onApplied={saved => {
            setLyrics(saved);
            setError('');
          }}
          onReset={() => {
            retryTrack.current = track.id;
            setRetry(v => v + 1);
          }}
          onReport={() => {
            setFixModalOpen(false);
            requestAnimationFrame(() => reportLyricsIssue(!lyrics || !!error));
          }}
          onClose={() => setFixModalOpen(false)}
        />
      )}
    </section>
  );
}

export default React.memo(LyricsPanel);

