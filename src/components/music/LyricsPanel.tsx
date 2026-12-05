/// <reference lib="es2022.intl" />
import LyricsPlaybackClock from './LyricsPlaybackClock';
import { useCoverPalette } from '../../hooks/useCoverPalette';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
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
  type Lyrics,
  type LyricsSearchCandidate,
} from '../../lib/lyrics';
import {
  translateLyricsLines,
  type LyricsTranslateTarget,
} from '../../lib/lyricsTranslate';
import './music-services.css';

const TRANSLATE_LANG_KEY = 'west_lyrics_translate_lang_v1';
const LYRICS_OVERRIDE_EVENT = 'west:lyrics-override-changed';
const graphemes = new Intl.Segmenter('es', { granularity: 'grapheme' });

const LyricLine = memo(function LyricLine({
  index,
  text,
  translated,
  showTranslation,
  time,
  state,
  highlightMode,
  distance,
  disabled,
  onSeek,
}: {
  index: number;
  text: string;
  translated?: string;
  showTranslation: boolean;
  time: number;
  state: 'past' | 'active' | 'upcoming';
  highlightMode: 'character' | 'word' | 'phrase';
  distance: number;
  disabled: boolean;
  onSeek: (time: number) => void;
}) {
  const handle = useCallback(() => onSeek(time), [onSeek, time]);
  const isActive = state === 'active';
  const tokens = useMemo(() => {
    if (!isActive || highlightMode === 'phrase') return null;
    if (highlightMode === 'word') return text.match(/\S+\s*/g);
    return Array.from(graphemes.segment(text), token => token.segment);
  }, [isActive, text, highlightMode]);
  const clampedDist = Math.min(4, Math.max(0, distance));
  return (
    <button
      type="button"
      data-line-index={index}
      data-active={isActive}
      data-state={state}
      data-dist={clampedDist}
      disabled={disabled}
      onClick={handle}
      className={`lyrics-row ${isActive ? 'lyrics-line-active' : 'lyrics-line'} ${showTranslation ? 'is-split' : ''}`}
    >
      <span className="lyrics-col-original">
        {tokens
          ? tokens.map((ch, ci) => (
              <span key={ci} className="lyric-char">
                {ch}
              </span>
            ))
          : text}
      </span>
      {showTranslation && (
        <span className="lyrics-col-translation" aria-label="Traducción">
          {translated || '\u00a0'}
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
              {results.map(cand => {
                const snippet = (cand.plainLyrics || cand.syncedLyrics || '')
                  .replace(/\[[^\]]*\]/g, '')
                  .split(/\r?\n/)
                  .map(s => s.trim())
                  .filter(Boolean)
                  .slice(0, 2)
                  .join(' · ');
                return (
                  <article key={cand.id || `${cand.trackName}-${cand.duration}`} className="lyrics-fix-result">
                    <div className="lyrics-fix-result-meta">
                      <div className="lyrics-fix-result-top">
                        <strong>{cand.trackName}</strong>
                        <span className={`lyrics-fix-badge ${cand.hasSynced ? 'is-synced' : ''}`}>
                          {cand.hasSynced ? 'Sincronizada' : cand.instrumental ? 'Instrumental' : 'Texto'}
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
  const highlightMode = a.settings.lyricsHighlightMode || 'character';
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [active, setActive] = useState(-1);

  // Side-by-side translation is session/track-transient (never persisted across reopen or track change)
  const [translateOn, setTranslateOn] = useState<boolean>(false);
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
      setTranslateOn(false);
      setTranslatedLines(null);
      setTranslateError('');
    }
    setError('');
    if (!track) {
      setBusy(false);
      return;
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
      track.id
    )
      .then(value => {
        if (!controller.signal.aborted) setLyrics(value);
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
    if (!online) {
      setTranslateError('Traducción sin conexión disponible solo para letras ya traducidas.');
    }
    const controller = new AbortController();
    setTranslating(true);
    setTranslateError('');
    void translateLyricsLines(track.id, sourceTextLines, translateTarget, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) {
          setTranslatedLines(res.lines);
          setTranslatedLangLabel(res.targetLang === 'en' ? 'EN' : 'ES');
          setTranslateError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTranslateError('No se pudo traducir ahora.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setTranslating(false);
      });
    return () => controller.abort();
  }, [translateOn, translateTarget, track?.id, sourceTextLines, online]);

  const userScrollingRef = useRef(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scrollAnimRef = useRef<number>(0);
  const charCacheRef = useRef<{
    index: number;
    nodes: HTMLElement[];
    values: Float32Array;
    cumWeights: Float32Array;
    totalWeight: number;
  }>({
    index: -1,
    nodes: [],
    values: new Float32Array(0),
    cumWeights: new Float32Array(0),
    totalWeight: 1,
  });

  // Reset cached active-line character nodes whenever active line or track/lyrics change
  useLayoutEffect(() => {
    charCacheRef.current = {
      index: -1,
      nodes: [],
      values: new Float32Array(0),
      cumWeights: new Float32Array(0),
      totalWeight: 1,
    };
  }, [active, lyrics, track?.id, highlightMode]);

  const lastCharPaintRef = useRef(0);
  const pendingLinePaint = useRef<{ index: number; progress: number } | undefined>(undefined);
  const handleLineProgress = useCallback((lineIdx: number, progress: number) => {
    const el = scroller.current;
    if (!el) return;
    let cache = charCacheRef.current;
    const lineSwitched = cache.index !== lineIdx || !cache.nodes.length;
    const now = performance.now();
    // Smooth 30fps character paint cadence (zero perceptible difference, half the DOM style mutations)
    if (!lineSwitched && progress > 0.01 && progress < 0.99 && now - lastCharPaintRef.current < 32) {
      return;
    }
    lastCharPaintRef.current = now;
    if (lineSwitched) {
      const row = el.querySelector<HTMLElement>(`button.lyrics-row[data-line-index="${lineIdx}"][data-active="true"]`);
      if (!row) {
        pendingLinePaint.current = { index: lineIdx, progress };
        return;
      }
      const nodes = Array.from(row.querySelectorAll<HTMLElement>('.lyric-char'));
      if (!nodes.length) return;
      const cumWeights = new Float32Array(nodes.length);
      let acc = 0;
      for (let i = 0; i < nodes.length; i++) {
        cumWeights[i] = acc;
        acc += nodes[i].textContent?.length || 1;
      }
      cache = {
        index: lineIdx,
        nodes,
        values: new Float32Array(nodes.length).fill(-1),
        cumWeights,
        totalWeight: Math.max(1, acc),
      };
      charCacheRef.current = cache;
    }
    pendingLinePaint.current = undefined;
    const total = cache.nodes.length;
    if (!total) return;
    const clampedProgress = Math.max(0, Math.min(1, progress));
    const head = clampedProgress * cache.totalWeight;
    for (let i = 0; i < total; i++) {
      const end = i + 1 < total ? cache.cumWeights[i + 1] : cache.totalWeight;
      const feather = Math.max(1, end - cache.cumWeights[i]);
      const raw = (head - cache.cumWeights[i]) / feather;
      const lit = raw <= 0 ? 0 : raw >= 1 ? 1 : raw * raw * (3 - 2 * raw); // smoothstep
      if (Math.abs(lit - cache.values[i]) > 0.006) {
        cache.values[i] = lit;
        cache.nodes[i].style.setProperty('--c', lit.toFixed(3));
      }
    }
  }, [highlightMode]);

  useLayoutEffect(() => {
    const pending = pendingLinePaint.current;
    if (pending?.index === active) handleLineProgress(active, pending.progress);
  }, [active, handleLineProgress]);

  const recenter = useCallback((smooth = false) => {
    const el = scroller.current;
    if (!el) return;
    el.style.setProperty('--lyrics-edge-space', Math.ceil(el.clientHeight * 0.42) + 'px');
    const line =
      el.querySelector<HTMLElement>('[data-active=true]') ||
      el.querySelector<HTMLElement>('button.lyrics-row');
    if (!line) return;
    const box = el.getBoundingClientRect();
    const verse = line.getBoundingClientRect();
    // Place active line at ~36% height so upcoming lines read effortlessly
    const focalOffset = el.clientHeight * 0.36;
    const targetTop = Math.max(0, el.scrollTop + verse.top - box.top - focalOffset + verse.height * 0.35);
    if (scrollAnimRef.current) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = 0;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
    if (!smooth || reduced || Math.abs(targetTop - el.scrollTop) < 2) {
      el.scrollTop = targetTop;
      return;
    }
    const startTop = el.scrollTop;
    const delta = targetTop - startTop;
    const durMs = Math.min(520, Math.max(280, Math.abs(delta) * 1.1));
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
    };
  }, [lyrics, busy, track?.id, showSplitTranslation, recenter]);

  const previousVerse = useRef({ track: '', index: -1 });
  useLayoutEffect(() => {
    if (userScrollingRef.current) return;
    const previous = previousVerse.current;
    const continuous = previous.track === track?.id && previous.index >= 0 && Math.abs(active - previous.index) <= 2;
    recenter(continuous);
    previousVerse.current = { track: track?.id || '', index: active };
  }, [active, busy, lyrics, track?.id, recenter]);

  const songTitle = track?.title || '';
  const songArtist = track?.artist || '';
  const handleSeekLine = useCallback(
    (t: number) => {
      userScrollingRef.current = false;
      if (videoPlayback) {
        videoPlayback.seek(Math.max(0, t + offset));
        return;
      }
      if (!seekDuration) return;
      a.setMusicProgress(Math.max(0, Math.min(1, (t + offset) / seekDuration)));
    },
    [a.setMusicProgress, offset, seekDuration, videoPlayback]
  );

  const nudgeOffset = useCallback(
    (delta: number) => {
      if (!track) return;
      const next = Math.max(
        -30,
        Math.min(30, Math.round((offset + delta) * 10) / 10)
      );
      setLocalOffset(next);
      savePersistedLyricsOffset(next, track.id, track.title, track.artist);
      void a.updateTrack(track.id, { lyricsOffsetSeconds: next }, true);
    },
    [track, offset, a.updateTrack]
  );

  const resetOffset = useCallback(() => {
    if (!track) return;
    setLocalOffset(0);
    savePersistedLyricsOffset(0, track.id, track.title, track.artist);
    void a.updateTrack(track.id, { lyricsOffsetSeconds: 0 }, true);
  }, [track, a.updateTrack]);

  const cycleTranslateLang = useCallback(() => {
    setTranslateTarget(prev => (prev === 'auto' ? 'es' : prev === 'es' ? 'en' : 'auto'));
  }, []);

  return (
    <section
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
      {track && !!lyrics?.lines.length && !suspended && (
        <LyricsPlaybackClock
          trackId={track.id}
          youtube={!!a.youtubeVideoUrl}
          enabled={visible && isPlaying && !fixModalOpen}
          lines={lyrics.lines}
          duration={videoPlayback?.duration || a.musicDuration || duration}
          externalTime={videoPlayback?.time}
          revision={videoPlayback?.revision}
          offset={offset}
          onActive={setActive}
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
        <div className="lyrics-sync-pill" role="group" aria-label="Sincronización fina de letra" style={{ margin: '0 0 8px' }}>
          <button type="button" onClick={() => nudgeOffset(-0.5)} title="Adelantar 0.5 s">-0.5s</button>
          <button type="button" onClick={() => nudgeOffset(-0.1)} title="Adelantar 0.1 s">-0.1s</button>
          <button type="button" className="lyrics-sync-readout" onClick={resetOffset} title="Clic para restablecer a 0.0 s">
            {offset === 0 ? '0.0s' : offset > 0 ? `+${offset.toFixed(1)}s` : `${offset.toFixed(1)}s`}
          </button>
          <button type="button" onClick={() => nudgeOffset(0.1)} title="Retrasar 0.1 s">+0.1s</button>
          <button type="button" onClick={() => nudgeOffset(0.5)} title="Retrasar 0.5 s">+0.5s</button>
        </div>
      ) : null}

      {track && (
        <div className="lyrics-track">
          <strong>{songTitle}</strong>
          <span>{songArtist}</span>
        </div>
      )}

      {showSplitTranslation && (
        <div className="lyrics-split-header" aria-hidden="true">
          <span>Original</span>
          <span className="lyrics-split-header-right">
            Traducción {translatedLangLabel ? `· ${translatedLangLabel}` : ''}
            {translating ? ' (traduciendo…)' : translateError ? ` · ${translateError}` : ''}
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
      ) : lyrics?.lines.length ? (
        <div
          ref={scroller}
          className={`lyrics-lines ${showSplitTranslation ? 'is-split' : ''}`}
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
            const state: 'past' | 'active' | 'upcoming' =
              active < 0 ? 'upcoming' : i < active ? 'past' : i === active ? 'active' : 'upcoming';
            const translated =
              showSplitTranslation && translatedLines && translatedLines[i] !== undefined
                ? translatedLines[i]
                : showSplitTranslation && translating
                  ? '…'
                  : undefined;
            return (
              <LyricLine
                key={i}
                index={i}
                text={text}
                translated={translated}
                showTranslation={showSplitTranslation}
                time={line.time}
                state={state}
                highlightMode={highlightMode}
                distance={active < 0 ? i : Math.abs(i - active)}
                disabled={!seekDuration}
                onSeek={handleSeekLine}
              />
            );
          })}
        </div>
      ) : lyrics?.plain ? (
        <div className={`lyrics-plain ${showSplitTranslation ? 'is-split' : ''}`}>
          {lyrics.plain.split(/\r?\n/).map((line, index) => (
            <div key={index} className={`lyrics-plain-row ${showSplitTranslation ? 'is-split' : ''}`}>
              <p>{line || '\u00a0'}</p>
              {showSplitTranslation && (
                <p className="lyrics-col-translation">
                  {translatedLines?.[index] ?? (translating ? '…' : '\u00a0')}
                </p>
              )}
            </div>
          ))}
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
          className={`lyrics-hover-dock-zone ${syncTrayOpen || fixModalOpen ? 'is-pinned' : ''}`}
          aria-label="Controles de letra"
        >
          {syncTrayOpen && lyrics?.lines.length ? (
            <div className="lyrics-sync-pill" role="group" aria-label="Sincronización fina de letra">
              <button type="button" onClick={() => nudgeOffset(-0.5)} title="Adelantar 0.5 s">
                -0.5s
              </button>
              <button type="button" onClick={() => nudgeOffset(-0.1)} title="Adelantar 0.1 s">
                -0.1s
              </button>
              <button
                type="button"
                className="lyrics-sync-readout"
                onClick={resetOffset}
                title="Clic para restablecer a 0.0 s"
              >
                {offset === 0 ? '0.0s' : offset > 0 ? `+${offset.toFixed(1)}s` : `${offset.toFixed(1)}s`}
              </button>
              <button type="button" onClick={() => nudgeOffset(0.1)} title="Retrasar 0.1 s">
                +0.1s
              </button>
              <button type="button" onClick={() => nudgeOffset(0.5)} title="Retrasar 0.5 s">
                +0.5s
              </button>
            </div>
          ) : null}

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
              className={`lyrics-dock-btn ${lyrics?.isOverride ? 'is-active' : ''}`}
              onClick={() => setFixModalOpen(true)}
              title="Buscar otra versión o pegar letra persistente"
            >
              <Wand2 size={14} />
              <span>Arreglar letra</span>
            </button>

            {lyrics && !lyrics.instrumental && (
              <div className="lyrics-dock-translate-group">
                <button
                  type="button"
                  className={`lyrics-dock-btn ${translateOn ? 'is-active' : ''}`}
                  aria-pressed={translateOn}
                  onClick={() => setTranslateOn(v => !v)}
                  title="Mostrar traducción sincronizada a la derecha"
                >
                  <Languages size={14} />
                  <span>Traducir</span>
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
          onClose={() => setFixModalOpen(false)}
        />
      )}
    </section>
  );
}

export default React.memo(LyricsPanel);

