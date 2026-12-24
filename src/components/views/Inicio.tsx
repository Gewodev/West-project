import SongArtwork from '../music/SongArtwork';
import './home-layout.css';
import { habitMetrics } from '../../lib/habitMetrics';
import { openScheduleEditor } from '../../lib/scheduleShortcut';
import { homeSnapshot, sameHomeSnapshot } from '../../lib/viewSnapshots';
import { fmtClock, useAppSelector, useAppSlice } from '../../store/AppContext';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { get as idbGet } from 'idb-keyval';
import LiveClock from '../ui/LiveClock';
import WestSelect from '../ui/WestSelect';
import VoiceActionAgentModal from '../ui/VoiceActionAgentModal';
import { calculateStreak, getGoalForDay } from '../../lib/studyStreak';
import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import {
  Music, FileText, Target, Star, X, Timer, CheckSquare,
  Sun, Moon, Cloud, CloudSun, CloudMoon, CloudRain, CloudSnow, CloudLightning,
  Wind, CalendarClock, Play, Pause, SkipBack, SkipForward,
  ArrowUpRight, Check, Droplets, Plus, Clock, TrendingUp,
  Grid2X2, RotateCcw, BookOpen, CheckCircle2, Zap, Send,
  SlidersHorizontal, Calendar, Dumbbell, Sparkles, Mic, Hourglass, MapPin,
} from 'lucide-react';
import { format, subDays, subWeeks, addDays, addWeeks, startOfWeek, parseISO, differenceInCalendarDays } from 'date-fns';
import { loadPlanner, peekPlanner, PLANNER_CHANGED } from '../../lib/plannerStore';
import { readFeatured, hydrateFeatured, setFeaturedEvent, FEATURED_CHANGED } from '../../lib/featuredEvent';
import { nextOccurrence } from '../../lib/eventOccurrence';
import { es } from 'date-fns/locale';
import { usePluginsStore } from '../../lib/pluginsStore';
import ErrorBoundary from '../ErrorBoundary';
import {
  SCHEDULE_STORE_EVENT,
  hydrateScheduleStoreFromBackup,
  loadScheduleStore,
  resolveFreeTimeTemporality,
  setActiveScheduleProfile,
  type ScheduleStoreState,
} from '../../lib/scheduleProfiles';
import {
  BENTO_WIDGET_CATALOG,
  GRID_COLS,
  GRID_ROW_HEIGHT,
  HOME_GRID_EDIT_EVENT,
  HOME_WIDGETS_EVENT,
  HOME_WIDGETS_STORAGE_KEY,
  WEATHER_CITIES,
  applyHomeLayoutMode,
  compactGridLayout,
  consumeHomeGridEditRequest,
  createPresetBento,
  getWidgetConstraints,
  hydrateHomeBentoFromBackup,
  loadHomeBento,
  projectLayoutToColumns,
  resolveGridLayout,
  resolveTimezoneFallbackCity,
  saveHomeBento,
  toggleHomeWidget,
  sortWidgetsByGrid,
  type BentoWidgetId,
  type BentoWidgetItem,
  type HeatmapMonths,
  type HomeBentoConfig,
  type HomeLayoutMode,
  type MusicWidgetStyle,
  type WeatherCityPreset,
} from '../../lib/homeWidgets';

const FrameMetricsAndReportsPlugin = lazy(() =>
  import('../ui/FrameEcosystemPlugins').then(m => ({ default: m.FrameMetricsAndReportsPlugin }))
);

interface GoalEvent {
  id: string;
  title: string;
  date: string;
  startTime?: string;
  allDay?: boolean;
  color: string;
  repeat?: string;
  repeatDays?: number[];
  repeatUntil?: string;
  exceptions?: string[];
  occurrenceOverrides?: Record<string, Partial<GoalEvent>>;
  _session?: boolean;
  durationMinutes?: number;
}

interface WeatherHourStep {
  label: string;
  temp: number;
  code: number;
  precip: number;
}

interface WeatherDayStep {
  label: string;
  code: number;
  max: number;
  min: number;
}

interface WeatherData {
  temp: number | null;
  apparent: number | null;
  humidity: number | null;
  code: number;
  isDay: number;
  wind: number | null;
  precipProb: number | null;
  hourly: WeatherHourStep[];
  daily: WeatherDayStep[];
  offline: boolean;
}

function mapSessionToGoal(s: any, courses: any[]): GoalEvent | null {
  if (!s || !s.date || s.completed) return null;
  const color = courses.find((c: any) => c.id === s.courseId)?.color || '#8B5CF6';
  return {
    id: s.id,
    title: s.title,
    date: s.date,
    startTime: s.startTime || undefined,
    allDay: false,
    color,
    repeat: s.repeat,
    repeatDays: s.repeatDays,
    repeatUntil: s.repeatUntil,
    exceptions: s.exceptions,
    _session: true,
    durationMinutes: s.durationMinutes,
  };
}

function loadGoalEvent(): GoalEvent | null {
  const selected = readFeatured();
  if (!selected.id) return null;
  const event = peekPlanner()?.events.find(e => e.id === selected.id) || selected.event;
  return event ? ((nextOccurrence(event) || event) as GoalEvent) : null;
}

const hl = (l: number) =>
  l === 0
    ? 'color-mix(in srgb,var(--text-primary) 7%,var(--bg-base))'
    : l === 1
      ? 'var(--accent-dim)'
      : l === 2
        ? 'color-mix(in srgb, var(--accent) 35%, transparent)'
        : l === 3
          ? 'color-mix(in srgb, var(--accent) 65%, transparent)'
          : 'var(--accent)';

const pc: Record<string, string> = {
  high: '#E11D48',
  medium: '#F59E0B',
  low: '#10B981',
  none: 'var(--ink-3)',
};
const pcl: Record<string, string> = {
  high: 'Alta',
  medium: 'Media',
  low: 'Baja',
  none: 'Normal',
};

function timeAgo(d: string): string {
  const diff = Date.now() - new Date(d).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'Ahora';
  if (min < 60) return `${min}m`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  try {
    return format(new Date(d), 'd MMM', { locale: es });
  } catch {
    return '';
  }
}

function parseMinutes(hhmm?: string): number {
  if (!hhmm) return -1;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h)) return -1;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

function formatDurationLabel(mins?: number): string {
  if (!mins || mins <= 0) return '';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

function formatHoursMinutes(totalSeconds: number): string {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDueBadge(dueDate?: string): { text: string; tone: 'overdue' | 'today' | 'tomorrow' | 'normal' } | null {
  if (!dueDate) return null;
  try {
    const clean = dueDate.includes('T') ? dueDate.slice(0, 10) : dueDate;
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const tomorrowStr = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    if (clean < todayStr) return { text: 'Vencida', tone: 'overdue' };
    if (clean === todayStr) return { text: 'Vence hoy', tone: 'today' };
    if (clean === tomorrowStr) return { text: 'Vence mañana', tone: 'tomorrow' };
    return { text: format(parseISO(clean), 'd MMM', { locale: es }), tone: 'normal' };
  } catch {
    return null;
  }
}

function weatherCondition(code: number, isDay = 1): { label: string; Icon: React.ComponentType<any>; color: string; bg: string; tone: 'sunny' | 'partly' | 'night' | 'cloudy' | 'rain' | 'snow' | 'storm' | 'fog' } {
  const night = isDay === 0;
  if (code === 0) {
    return night
      ? { label: 'Noche despejada', Icon: Moon, color: '#818cf8', bg: 'color-mix(in srgb, #818cf8 12%, var(--surface-1))', tone: 'night' }
      : { label: 'Despejado', Icon: Sun, color: '#f59e0b', bg: 'var(--surface-2)', tone: 'sunny' };
  }
  if (code >= 1 && code <= 2) {
    return night
      ? { label: 'Parcialmente nublado', Icon: CloudMoon, color: '#a5b4fc', bg: 'var(--surface-2)', tone: 'night' }
      : { label: 'Parcialmente nublado', Icon: CloudSun, color: '#fbbf24', bg: 'var(--surface-2)', tone: 'partly' };
  }
  if (code === 3) return { label: 'Nublado', Icon: Cloud, color: 'var(--ink-2)', bg: 'var(--surface-2)', tone: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Neblina', Icon: Wind, color: 'var(--ink-2)', bg: 'var(--surface-2)', tone: 'fog' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: code >= 61 ? 'Lluvia' : 'Llovizna', Icon: CloudRain, color: '#38bdf8', bg: 'color-mix(in srgb, #38bdf8 12%, var(--surface-1))', tone: 'rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Nieve', Icon: CloudSnow, color: '#bae6fd', bg: 'color-mix(in srgb, #bae6fd 12%, var(--surface-1))', tone: 'snow' };
  if (code >= 95) return { label: 'Tormenta', Icon: CloudLightning, color: '#a78bfa', bg: 'color-mix(in srgb, #a78bfa 12%, var(--surface-1))', tone: 'storm' };
  return { label: 'Nublado', Icon: Cloud, color: 'var(--ink-2)', bg: 'var(--surface-2)', tone: 'cloudy' };
}

function formatCityTime(date: Date, timeZone?: string, timeFormat: '12h' | '24h' = '24h'): string {
  try {
    if (timeZone) {
      const hhmm = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone,
      }).format(date);
      return fmtClock(hhmm, timeFormat);
    }
  } catch { /* fallback */ }
  return fmtClock(format(date, 'HH:mm'), timeFormat);
}

const DynamicFillFlame = React.memo(function DynamicFillFlame({ progress }: {progress: number}) {
  const clipId = React.useId();
  const fill = 20 * Math.min(100, Math.max(0, progress)) / 100;
  const shape = 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.1-2.15-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z';
  return (
    <svg className="west-home-streak-flame" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <defs><clipPath id={clipId}><path d={shape} /></clipPath></defs>
      <path d={shape} fill="none" stroke="currentColor" strokeWidth="1.4" />
      <g clipPath={`url(#${clipId})`}><rect x="0" y="2" width="24" height="20" fill="currentColor"
        transform={`translate(0 ${20-fill})`} /></g>
    </svg>
  );
});
const FeaturedCountdown = React.memo(function FeaturedCountdown({ event }: { event: GoalEvent }) {
  return (
    <LiveClock>
      {now => {
        const target = new Date(event.date + 'T' + (event.allDay ? '23:59:59' : event.startTime || '23:59:59')).getTime();
        const diff = Number.isFinite(target) ? Math.max(0, target - now.getTime()) : 0;
        const countdown = {
          days: Math.floor(diff / 86400000),
          hours: Math.floor((diff % 86400000) / 3600000),
          minutes: Math.floor((diff % 3600000) / 60000),
          seconds: Math.floor((diff % 60000) / 1000),
        };
        return (
          <div className="home-featured-countdown" style={{ display: 'flex', gap: 6, justifyContent: 'center', padding: '10px 0 12px' }}>
            {[
              { val: countdown.days, label: 'días' },
              { val: countdown.hours, label: 'hrs' },
              { val: countdown.minutes, label: 'min' },
              { val: countdown.seconds, label: 'seg' },
            ].map((u, i) => {
              const isZero = u.val === 0 && i < 3;
              return (
                <React.Fragment key={u.label}>
                  {i > 0 && (
                    <div aria-hidden="true" style={{ alignSelf: 'center', fontSize: 18, fontWeight: 500, color: `${event.color}45`, paddingBottom: 12 }}>
                      :
                    </div>
                  )}
                  <div style={{ textAlign: 'center', minWidth: 40 }}>
                    <div style={{ fontSize: 26, fontWeight: 560, lineHeight: 1, color: isZero ? 'var(--text-tertiary)' : event.color, letterSpacing: '-0.025em', fontVariantNumeric: 'tabular-nums' }}>
                      {String(u.val).padStart(2, '0')}
                    </div>
                    <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-tertiary)', letterSpacing: '0.06em', textTransform: 'uppercase', marginTop: 4 }}>
                      {u.label}
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        );
      }}
    </LiveClock>
  );
});

const PomodoroQuickWidget = React.memo(function PomodoroQuickWidget({
  setNavigateTo,
}: {
  setNavigateTo: (view: 'estudio') => void;
}) {
  const { isTimerActive, sessionTime, sessionType, isRest, pomodoroSessions, showRestPrompt, toggleTimer, resetTimer } = useAppSlice([
    'isTimerActive', 'sessionTime', 'sessionType', 'isRest', 'pomodoroSessions', 'showRestPrompt', 'toggleTimer', 'resetTimer',
  ]);
  const pomodoroSeconds = useAppSelector(state => state.settings.pomodoroTime || 1500);
  const shortBreak = useAppSelector(state => state.settings.shortBreakTime || 300);
  const longBreak = useAppSelector(state => state.settings.longBreakTime || 900);
  const pomodoroGoal = useAppSelector(state => state.settings.pomodoroGoal || 4);
  const longRest = pomodoroSessions > 0 && pomodoroSessions % pomodoroGoal === 0;
  const limit = isRest ? (longRest ? longBreak : shortBreak) : pomodoroSeconds;
  const countdown = isRest || sessionType === 'pomodoro';
  const seconds = countdown ? Math.max(0, limit - sessionTime) : sessionTime;
  const hours = Math.floor(seconds / 3600);
  const clockParts = [Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)];
  if (hours) clockParts.unshift(hours);
  const time = clockParts.map(value => String(value).padStart(2, '0')).join(':');
  const progress = countdown ? Math.max(0, Math.min(1, sessionTime / limit)) : 0;
  const modeLabel = isRest ? 'Descanso' : sessionType === 'chrono' ? 'Cronómetro' : 'Pomodoro';
  const completed = showRestPrompt && !isRest && sessionType === 'pomodoro';
  const timerLabel = completed ? 'Registrar sesión' : isTimerActive ? 'Pausar temporizador' : 'Iniciar temporizador';
  const status = completed ? 'Completado' : isTimerActive ? 'En curso' : sessionTime > 0 ? 'Pausado' : 'Listo';

  return (
    <div className="west-home-pomo" data-running={isTimerActive} data-complete={completed}>
      <header className="west-home-pomo-head">
        <span><Timer size={14} aria-hidden="true" />{modeLabel}</span>
        <button type="button" className="unstyled-btn west-bento-link" aria-label="Abrir Estudio" onClick={() => setNavigateTo('estudio')}>
          <span>Estudio</span><ArrowUpRight size={13} aria-hidden="true" />
        </button>
      </header>
      <div className="west-home-pomo-main">
        <div className="west-home-pomo-reading">
          <div className="west-home-pomo-clock" data-long={hours > 0} role="timer">{time}</div>
          <small>{status}</small>
        </div>
          <div className="west-home-pomo-actions">
            <button type="button" className="west-home-pomo-toggle unstyled-btn" aria-label={timerLabel} title={timerLabel}
              onClick={completed ? () => setNavigateTo('estudio') : toggleTimer}>
              {completed ? <Check size={13} aria-hidden="true" /> : isTimerActive ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
            </button>
            <button type="button" className="west-home-pomo-reset unstyled-btn" aria-label="Reiniciar contador"
              title="Reiniciar contador" onClick={resetTimer} disabled={isTimerActive || (sessionTime === 0 && !isRest)}>
              <RotateCcw size={13} aria-hidden="true" />
            </button>
          </div>
      </div>
      {countdown && <progress className="west-home-progress" aria-label="Progreso del temporizador" value={progress} max={1} />}
    </div>
  );
});

function resolveTrackThumb(track: any): string {
  if (!track) return '';
  const candidates = [track.coverImage, track.coverUrl];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const v = raw.trim();
    if (!v) continue;
    if (/^(?:data:|blob:|https?:\/\/|asset:|tauri:)/i.test(v)) return v;
    if (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(v)) {
      return isTauri() ? convertFileSrc(v) : v;
    }
    return v;
  }
  const ytRaw = String(track.catalogId || track.youtubeId || track.url || '');
  const ytMatch = ytRaw.match(/(?:v=|youtu\.be\/|^)([A-Za-z0-9_-]{11})(?:$|[&?#])/);
  if (ytMatch) return `https://i.ytimg.com/vi/${ytMatch[1]}/hqdefault.jpg`;
  return '';
}

const AUDIO_EXT_RE = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm|wma|mp4|aiff|ape)$/i;
function cleanDisplayTitle(raw: unknown, fallback = 'Sin título'): string {
  const s = String(raw || '').replace(AUDIO_EXT_RE, '').trim();
  return s || fallback;
}

function stripNotePreview(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RecentMusicCard = React.memo(function RecentMusicCard({
  recentTracks,
  allTracks,
  w,
  h,
  styleMode = 'carrusel',
  setNavigateTo,
}: {
  recentTracks: any[];
  allTracks: any[];
  w: number;
  h: number;
  styleMode?: MusicWidgetStyle;
  setNavigateTo?: (v: any) => void;
}) {
  const {
    tracks: sliceTracks,
    currentTrackId,
    isPlayingMusic,
    playTrack,
    toggleMusicPlayback,
    musicQueue,
    trackHistory: sliceHistory,
  } = useAppSlice([
    'tracks',
    'currentTrackId',
    'isPlayingMusic',
    'playTrack',
    'toggleMusicPlayback',
    'musicQueue',
    'trackHistory',
  ]);

  const effectivePool = useMemo(() => {
    if (!sliceTracks || sliceTracks.length === 0) return allTracks;
    const seen = new Set<string>();
    const merged: any[] = [];
    for (const t of sliceTracks) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    for (const t of allTracks) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    return merged;
  }, [sliceTracks, allTracks]);

  const tracksById = useMemo(
    () => new Map(effectivePool.map(t => [t.id, t])),
    [effectivePool],
  );

  const displayTracks = useMemo(() => {
    const out: any[] = [];
    const seen = new Set<string>();
    const pushTrack = (t: any) => {
      if (!t || !t.id || seen.has(t.id)) return;
      seen.add(t.id);
      out.push({ ...t, title: cleanDisplayTitle(t.title, 'Pista') });
    };
    const activeId =
      currentTrackId ||
      (() => { try { return localStorage.getItem('owa_current_track_id') || ''; } catch { return ''; } })();
    if (activeId) {
      const cur = tracksById.get(activeId);
      if (cur) pushTrack(cur);
    }
    if (Array.isArray(sliceHistory)) {
      for (const id of sliceHistory) {
        if (out.length >= 6) break;
        const hTrack = tracksById.get(id);
        if (hTrack) pushTrack(hTrack);
      }
    }
    for (const t of recentTracks) pushTrack(t);
    if (Array.isArray(musicQueue)) {
      for (const id of musicQueue) {
        if (out.length >= 6) break;
        const qTrack = tracksById.get(id);
        if (qTrack) pushTrack(qTrack);
      }
    }
    const listened = effectivePool
      .filter(t => (t.listenedTime || 0) > 0)
      .sort((a, b) => (b.listenedTime || 0) - (a.listenedTime || 0));
    for (const t of listened) {
      if (out.length >= 6) break;
      pushTrack(t);
    }
    const saved = effectivePool.filter(t => t.librarySaved !== false);
    for (const t of saved) {
      if (out.length >= 6) break;
      pushTrack(t);
    }
    for (const t of effectivePool) {
      if (out.length >= 6) break;
      pushTrack(t);
    }
    return out;
  }, [currentTrackId, effectivePool, musicQueue, recentTracks, sliceHistory, tracksById]);

  const featured = displayTracks[0] || null;
  const isPlayingFeatured = Boolean(featured && currentTrackId === featured.id && isPlayingMusic);
  const coverSrc = resolveTrackThumb(featured);

  const handleToggleTrack = (track: any) => {
    if (!track) {
      setNavigateTo?.('musica');
      return;
    }
    if (currentTrackId === track.id) {
      toggleMusicPlayback?.();
    } else {
      playTrack?.(track.id);
    }
  };

  // ── Style 1: Carrusel (when card is tall enough for artwork tiles) ──
  if (styleMode === 'carrusel' && h >= 3) {
    const colCount = w <= 2 ? 1 : w <= 3 ? 2 : w <= 5 ? 3 : 4;
    const cards = displayTracks.slice(0, colCount);
    const isShortCards = h <= 3;

    return (
      <div
        className="west-music-carousel-widget"
        style={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: isShortCards ? 10 : 14,
          padding: '16px 18px',
        }}
      >
        <div className="west-frame-card-head" style={{ gap: 8 }}>
          <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>
            MÚSICA RECIENTE
          </span>
          <button
            type="button"
            className="unstyled-btn west-bento-link"
            onClick={() => setNavigateTo?.('musica')}
          >
            Ir a Música <ArrowUpRight size={11} />
          </button>
        </div>

        {cards.length > 0 ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
              gap: 10,
            }}
          >
            {cards.map(track => {
              const isCurrent = currentTrackId === track.id;
              const isPlaying = isCurrent && isPlayingMusic;
              return (
                <button
                  key={track.id}
                  type="button"
                  className="unstyled-btn west-music-carousel-tile"
                  onClick={() => handleToggleTrack(track)}
                  title={`${track.title}${track.artist ? ` · ${track.artist}` : ''}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    alignItems: 'stretch',
                    padding: isShortCards ? '8px' : '10px',
                    borderRadius: 11,
                    background: isCurrent
                      ? 'color-mix(in srgb, var(--accent) 10%, var(--surface-1))'
                      : 'var(--surface-1)',
                    border: isCurrent
                      ? '1px solid color-mix(in srgb, var(--accent) 45%, var(--line))'
                      : '1px solid var(--line-soft)',
                    cursor: 'pointer',
                    textAlign: 'center',
                    minWidth: 0,
                    minHeight: 0,
                    overflow: 'hidden',
                    gap: isShortCards ? 6 : 10,
                    transition: 'border-color 140ms ease, background 140ms ease, transform 140ms ease',
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      minHeight: 0,
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        aspectRatio: '1 / 1',
                        height: '100%',
                        maxWidth: '100%',
                        maxHeight: '100%',
                        borderRadius: 9,
                        overflow: 'hidden',
                        position: 'relative',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: 'var(--surface-2)',
                        border: '1px solid var(--line-soft)',
                      }}
                    >
                      <SongArtwork track={track} size="fill" />
                      {isPlaying && (
                        <span
                          style={{
                            position: 'absolute',
                            right: 6,
                            bottom: 6,
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            background: 'var(--accent)',
                            color: 'var(--canvas)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.28)',
                          }}
                        >
                          <Pause size={10} />
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 620,
                        color: 'var(--ink)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {track.title}
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: 'var(--ink-3)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {track.artist || 'Artista desconocido'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="west-frame-empty-box" style={{ flex: 1 }}>
            <span>Sin canciones recientes todavía</span>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 28, fontSize: 11.5, padding: '0 12px' }}
              onClick={() => setNavigateTo?.('musica')}
            >
              Explorar Música
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── Style 2: Portada completa elegante con barra inferior al pasar el cursor ──
  const canBrowse = w >= 2 && displayTracks.length > 1;
  const move = (direction: number) => {
    if (displayTracks.length === 0) return;
    if (direction > 0 && Array.isArray(musicQueue) && musicQueue.length > 0) {
      const qIdx = featured ? musicQueue.indexOf(featured.id) : -1;
      const nextQueueId = qIdx >= 0 ? musicQueue[qIdx + 1] : musicQueue.find(id => id !== featured?.id);
      if (nextQueueId && tracksById.has(nextQueueId)) {
        playTrack?.(nextQueueId);
        return;
      }
    }
    if (direction < 0 && Array.isArray(sliceHistory) && sliceHistory.length > 0) {
      const hIdx = featured ? sliceHistory.indexOf(featured.id) : -1;
      const prevHistId = hIdx >= 0 ? sliceHistory[hIdx + 1] : sliceHistory.find(id => id !== featured?.id);
      if (prevHistId && tracksById.has(prevHistId)) {
        playTrack?.(prevHistId);
        return;
      }
    }
    const index = displayTracks.findIndex(track => track.id === featured?.id);
    const neighbor = displayTracks[(index + direction + displayTracks.length) % displayTracks.length];
    if (neighbor) playTrack?.(neighbor.id);
  };
  return (
    <section
      className="west-home-music west-home-music-cover"
      data-playing={isPlayingFeatured}
      data-featured={!!featured}
      data-empty={!featured}
      aria-label="Música"
    >
      <span className="west-home-music-art" aria-hidden="true">
        {featured ? <SongArtwork track={featured} size="fill" eager /> : <Music size={28} strokeWidth={1.5} />}
      </span>
      <span className="west-home-music-vignette" aria-hidden="true" />
      <div className="west-home-music-scrim">
        <button
          type="button"
          className="west-home-music-library unstyled-btn"
          aria-label="Abrir música"
          onClick={() => setNavigateTo?.('musica')}
        >
          <span className="west-home-music-label">
            <strong title={featured?.title}>{featured?.title || 'Explorar biblioteca'}</strong>
            <small className="west-home-music-subline">
              <span className="west-home-music-artist">{featured?.artist || (featured ? 'Artista desconocido' : 'Tu música')}</span>
            </small>
          </span>
          {!featured && <ArrowUpRight size={15} aria-hidden="true" />}
        </button>
        {featured && (
          <div className="west-home-music-controls">
            {canBrowse && (
              <button
                type="button"
                className="unstyled-btn west-home-music-step"
                aria-label="Canción anterior"
                onClick={() => move(-1)}
              >
                <SkipBack size={13} />
              </button>
            )}
            <button
              type="button"
              className="unstyled-btn west-home-music-playbtn"
              data-playing={isPlayingFeatured}
              aria-label={isPlayingFeatured ? `Pausar ${featured.title}` : `Reproducir ${featured.title}`}
              onClick={() => handleToggleTrack(featured)}
            >
              {isPlayingFeatured ? <Pause size={15} /> : <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />}
            </button>
            {canBrowse && (
              <button
                type="button"
                className="unstyled-btn west-home-music-step"
                aria-label="Siguiente canción"
                onClick={() => move(1)}
              >
                <SkipForward size={13} />
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
});

export default function Inicio() {
  const {
    tasks = [],
    notes = [],
    settings,
    dailyStudyTime = 0,
    weeklyStudyTime = {},
    tracks = [],
    trackHistory = [],
    updateSettings,
    setNavigateTo,
    setFocusedEventId,
    setFocusedTaskId,
    plannedSessions = [],
    courses = [],
  } = useAppSelector(homeSnapshot, sameHomeSnapshot);

  const { updateTask, addTask, navigateToCourse, habits = [], updateHabit, recordHabitMetric } = useAppSlice([
    'updateTask',
    'addTask',
    'navigateToCourse',
    'habits',
    'updateHabit',
    'recordHabitMetric',
  ]);
  const timeFormat: '12h' | '24h' = settings?.timeFormat === '12h' ? '12h' : '24h';
  const [dockPanel, setDockPanel] = useState<'blocks' | 'presets' | null>(null);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskText, setQuickTaskText] = useState('');
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);

  const [ct, setCt] = useState(() => new Date());
  const todayKey = format(ct, 'yyyy-MM-dd');
  type FocusItem = { id: string; text: string; done: boolean };
  const [top3, setTop3] = useState<{ date: string; items: FocusItem[] } | null>(null);
  const top3Items = useMemo<FocusItem[]>(() => {
    if (top3?.date === todayKey) return top3.items;
    try {
      const parsed = JSON.parse(localStorage.getItem(`west_home_top3_${todayKey}`) || '[]');
      return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
    } catch { return []; }
  }, [todayKey, top3]);
  const [top3Draft, setTop3Draft] = useState('');
  const commitTop3 = useCallback((next: FocusItem[]) => {
    const items = next.slice(0, 3);
    setTop3({ date: todayKey, items });
    try {
      localStorage.setItem(`west_home_top3_${todayKey}`, JSON.stringify(items));
    } catch { /* localStorage unavailable */ }
  }, [todayKey]);

  const [goalEvent, setGoalEvent] = useState<GoalEvent | null>(() => loadGoalEvent());
  const [upcomingEvents, setUpcomingEvents] = useState<GoalEvent[]>([]);
  const [todayPlannerEvents, setTodayPlannerEvents] = useState<GoalEvent[]>([]);
  const [bento, setBento] = useState<HomeBentoConfig>(loadHomeBento);
  const showWeather = bento.widgets.some(widget => widget.enabled && widget.id === 'clima_hora');
  const weatherRefresh = Math.floor(ct.getTime() / (10 * 60 * 1000));
  const [weatherOnlineTick, setWeatherOnlineTick] = useState(0);

  const [autoCity, setAutoCity] = useState<WeatherCityPreset>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('west_auto_geo_v2') || localStorage.getItem('west_auto_geo_v1') || 'null');
      if (saved && Date.now() - Number(saved.ts || 0) < 6 * 60 * 60 * 1000 && saved.city?.lat) {
        return saved.city as WeatherCityPreset;
      }
    } catch { /* fallback */ }
    return resolveTimezoneFallbackCity();
  });

  useEffect(() => {
    if (!showWeather || bento.weatherCityId !== 'auto') return;
    try {
      const saved = JSON.parse(localStorage.getItem('west_auto_geo_v2') || 'null');
      if (saved && Date.now() - Number(saved.ts || 0) < 6 * 60 * 60 * 1000 && saved.city?.lat) {
        return;
      }
    } catch { /* proceed */ }

    let alive = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 9000);

    const resolveFromNetwork = async (): Promise<WeatherCityPreset | null> => {
      const geoAllowed = async (): Promise<WeatherCityPreset | null> => {
        try {
          const perms = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
          if (perms?.state !== 'granted' || !navigator.geolocation) return null;
          const pos = await new Promise<GeolocationPosition>((res, rej) =>
            navigator.geolocation.getCurrentPosition(res, rej, { timeout: 4000, maximumAge: 600_000 })
          );
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          let city = resolveTimezoneFallbackCity().name;
          let country = '';
          try {
            const rev = await fetch(
              `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=10`,
              { signal: ctrl.signal }
            );
            if (rev.ok) {
              const rj = await rev.json();
              city = String(rj?.address?.city || rj?.address?.town || rj?.address?.state || city).trim();
              country = String(rj?.address?.country_code || '').toUpperCase();
            }
          } catch { /* keep timezone city name */ }
          return {
            id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
            name: city,
            country,
            lat,
            lon,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          };
        } catch {
          return null;
        }
      };

      const grantedGeo = await geoAllowed();
      if (grantedGeo) return grantedGeo;

      const providers: Array<() => Promise<WeatherCityPreset>> = [
        async () => {
          const r = await fetch('https://ipwho.is/', { signal: ctrl.signal });
          if (!r.ok) throw new Error('ipwho failed');
          const j = await r.json();
          if (j?.success === false) throw new Error('ipwho invalid');
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) throw new Error('coords');
          return {
            id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
            name: String(j?.city || j?.region || '').trim() || resolveTimezoneFallbackCity().name,
            country: String(j?.country_code || '').trim(),
            lat,
            lon,
            timezone: String(j?.timezone?.id || '').trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          };
        },
        async () => {
          const r = await fetch('https://get.geojs.io/v1/ip/geo.json', { signal: ctrl.signal });
          if (!r.ok) throw new Error('geojs failed');
          const j = await r.json();
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) throw new Error('coords');
          return {
            id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
            name: String(j?.city || '').trim() || resolveTimezoneFallbackCity().name,
            country: String(j?.country_code || '').trim(),
            lat,
            lon,
            timezone: String(j?.timezone || '').trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          };
        },
        async () => {
          const r = await fetch('https://ipapi.co/json/', { signal: ctrl.signal });
          if (!r.ok) throw new Error('ipapi failed');
          const j = await r.json();
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) throw new Error('coords');
          return {
            id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
            name: String(j?.city || j?.region || '').trim() || resolveTimezoneFallbackCity().name,
            country: String(j?.country_code || '').trim(),
            lat,
            lon,
            timezone: String(j?.timezone || '').trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          };
        },
      ];

      return await new Promise<WeatherCityPreset | null>(resolve => {
        let pending = providers.length;
        let settled = false;
        for (const attempt of providers) {
          void attempt()
            .then(res => {
              if (!settled && res) {
                settled = true;
                resolve(res);
              }
            })
            .catch(() => {})
            .finally(() => {
              pending -= 1;
              if (!settled && pending <= 0) {
                settled = true;
                resolve(null);
              }
            });
        }
      });
    };

    void resolveFromNetwork()
      .then(detected => {
        if (!alive || !detected) return;
        setAutoCity(detected);
        try {
          localStorage.setItem('west_auto_geo_v2', JSON.stringify({ ts: Date.now(), city: detected }));
          localStorage.setItem('west_auto_geo_v1', JSON.stringify({ ts: Date.now(), city: detected }));
        } catch { /* ignore */ }
      })
      .finally(() => window.clearTimeout(timer));

    return () => {
      alive = false;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [bento.weatherCityId, showWeather]);

  const selectedCityId = bento.customWeatherCity ? 'custom' : (bento.weatherCityId || 'auto');
  const weatherUnit = bento.weatherUnit === 'F' ? 'F' : 'C';
  const activeCity = useMemo<WeatherCityPreset>(() => {
    if (bento.customWeatherCity) {
      const c = bento.customWeatherCity;
      return {
        id: `custom_${Math.round(c.lat * 100)}_${Math.round(c.lon * 100)}`,
        name: c.name,
        country: c.country || '',
        lat: c.lat,
        lon: c.lon,
        timezone: c.timezone || '',
      };
    }
    if (selectedCityId === 'auto') return autoCity;
    return WEATHER_CITIES.find(c => c.id === selectedCityId) || autoCity;
  }, [bento.customWeatherCity, selectedCityId, autoCity]);
  const weatherClock = useMemo(() => {
    if (!showWeather) return null;
    const cityTime = formatCityTime(ct, activeCity.timezone, timeFormat);
    return cityTime === fmtClock(format(ct, 'HH:mm'), timeFormat) ? null : cityTime;
  }, [activeCity.timezone, ct, showWeather, timeFormat]);

  const [weather, setWeather] = useState<WeatherData>({
    temp: null,
    apparent: null,
    humidity: null,
    code: 1,
    isDay: 1,
    wind: null,
    precipProb: null,
    hourly: [],
    daily: [],
    offline: false,
  });

  useEffect(() => {
    const onOnline = () => setWeatherOnlineTick(v => v + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    let alive = true;
    void hydrateHomeBentoFromBackup().then(hydrated => {
      if (alive && hydrated && Array.isArray(hydrated.widgets)) {
        setBento(hydrated);
      }
    });
    const sync = (ev?: Event) => {
      const detail = ev && 'detail' in ev ? (ev as CustomEvent<HomeBentoConfig>).detail : null;
      if (detail && Array.isArray(detail.widgets)) {
        setBento(detail);
      } else {
        setBento(loadHomeBento());
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key && ev.key !== HOME_WIDGETS_STORAGE_KEY) return;
      setBento(loadHomeBento());
    };
    window.addEventListener(HOME_WIDGETS_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      alive = false;
      window.removeEventListener(HOME_WIDGETS_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const commitBento = useCallback((next: HomeBentoConfig) => {
    setBento(next);
    saveHomeBento(next);
  }, []);

  // Open-Meteo full forecast (current + 8 hourly steps + 5 day outlook, 15m session cache)
  const lastWeatherKey = useRef('');
  useEffect(() => {
    if (!showWeather) return;
    const cacheKey = `west_weather_v5_${weatherUnit}_${activeCity.id}_${activeCity.lat.toFixed(2)}_${activeCity.lon.toFixed(2)}`;
    const changedCity = lastWeatherKey.current !== cacheKey;
    lastWeatherKey.current = cacheKey;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
        setWeather(cached.data);
        return;
      }
    } catch { /* ignore */ }
    if (changedCity) setWeather({ temp:null, apparent:null, humidity:null, code:0, isDay:1, wind:null, precipProb:null, hourly:[], daily:[], offline:false });

    const unitParam = weatherUnit === 'F' ? '&temperature_unit=fahrenheit' : '';
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${activeCity.lat}&longitude=${activeCity.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=6&timezone=auto${unitParam}`;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 10000);
    let active = true;
    fetch(url, { signal: request.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(json => {
        if (!active || !json?.current) return;

        // Parse 8 hourly points (every 3h from next hour onward)
        const hourlySteps: WeatherHourStep[] = [];
        const times: string[] = Array.isArray(json.hourly?.time) ? json.hourly.time : [];
        const temps: number[] = Array.isArray(json.hourly?.temperature_2m) ? json.hourly.temperature_2m : [];
        const codes: number[] = Array.isArray(json.hourly?.weather_code) ? json.hourly.weather_code : [];
        const precips: number[] = Array.isArray(json.hourly?.precipitation_probability) ? json.hourly.precipitation_probability : [];
        if (times.length > 0) {
          const curTimeStr = String(json.current.time || '');
          let startIdx = times.findIndex(t => t >= curTimeStr);
          if (startIdx < 0) startIdx = 0;
          for (let i = startIdx + 1; i < times.length && hourlySteps.length < 8; i += 3) {
            const hh = times[i].slice(11, 16) || '00:00';
            hourlySteps.push({
              label: hh,
              temp: Math.round(Number(temps[i] ?? json.current.temperature_2m)),
              code: Number(codes[i] ?? 1),
              precip: Math.round(Number(precips[i] ?? 0)),
            });
          }
        }

        // Parse 5 daily outlook items
        const dailySteps: WeatherDayStep[] = [];
        const dDates: string[] = Array.isArray(json.daily?.time) ? json.daily.time : [];
        const dCodes: number[] = Array.isArray(json.daily?.weather_code) ? json.daily.weather_code : [];
        const dMax: number[] = Array.isArray(json.daily?.temperature_2m_max) ? json.daily.temperature_2m_max : [];
        const dMin: number[] = Array.isArray(json.daily?.temperature_2m_min) ? json.daily.temperature_2m_min : [];
        for (let i = 0; i < Math.min(5, dDates.length); i++) {
          let label = dDates[i].slice(5);
          try {
            const rawDay = format(parseISO(dDates[i]), 'EEE', { locale: es }).replace('.', '');
            label = rawDay.charAt(0).toUpperCase() + rawDay.slice(1, 3);
          } catch { /* fallback */ }
          dailySteps.push({
            label,
            code: Number(dCodes[i] ?? 1),
            max: Math.round(Number(dMax[i] ?? 0)),
            min: Math.round(Number(dMin[i] ?? 0)),
          });
        }

        const rawDayFlag = json.current.is_day;
        const data: WeatherData = {
          temp: Math.round(Number(json.current.temperature_2m)),
          apparent: Math.round(Number(json.current.apparent_temperature)),
          humidity: json.current.relative_humidity_2m !== undefined ? Math.round(Number(json.current.relative_humidity_2m)) : null,
          code: Number(json.current.weather_code ?? 1),
          isDay: rawDayFlag !== undefined ? Number(rawDayFlag) : 1,
          wind: Math.round(Number(json.current.wind_speed_10m ?? 0)),
          precipProb: json.daily?.precipitation_probability_max?.[0] !== undefined
            ? Math.round(Number(json.daily.precipitation_probability_max[0]))
            : null,
          hourly: hourlySteps,
          daily: dailySteps,
          offline: false,
        };
        setWeather(data);
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data }));
        } catch { /* ignore */ }
      })
      .catch(() => {
        if (!active) return;
        setWeather(prev => ({ ...prev, offline: true }));
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [activeCity.id, activeCity.lat, activeCity.lon, weatherUnit, showWeather, weatherRefresh, weatherOnlineTick]);

  useEffect(() => {
    let alive = true;
    let request = 0;
    let boundary: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const token = ++request;
      try {
        const { events } = await loadPlanner();
        if (!alive || token !== request) return;
        const sessions = (plannedSessions || []).map(s => mapSessionToGoal(s, courses)).filter(Boolean) as GoalEvent[];
        const all = [...events, ...sessions];
        const now = new Date();
        const dayStart = parseISO(todayKey);
        const todayOcc = all
          .map(e => nextOccurrence(e, dayStart))
          .filter((e): e is GoalEvent => Boolean(e && e.date === todayKey))
          .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
        setTodayPlannerEvents(old => JSON.stringify(old) === JSON.stringify(todayOcc) ? old : todayOcc);

        const selection = readFeatured();
        const upcoming = all.filter(e => e.id !== selection.id).map(e => nextOccurrence(e, now)).filter(Boolean) as GoalEvent[];
        const sorted = upcoming
          .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || ''))
          .slice(0, 5);
        setUpcomingEvents(old => (JSON.stringify(old) === JSON.stringify(sorted) ? old : sorted));
        const source = all.find(e => e.id === selection.id) || selection.event;
        const featuredOccurrence = source ? nextOccurrence(source, now) : null;
        const chosen = selection.id && source ? (featuredOccurrence || source) as GoalEvent : null;
        setGoalEvent(old => (JSON.stringify(old) === JSON.stringify(chosen) ? old : chosen));

        const nextStart = Math.min(...[...sorted, featuredOccurrence]
          .filter(event => event?.date === todayKey && event.startTime && !event.allDay)
          .map(event => new Date(`${event!.date}T${event!.startTime}`).getTime())
          .filter(time => Number.isFinite(time) && time >= now.getTime()));
        clearTimeout(boundary);
        if (Number.isFinite(nextStart)) {
          boundary = setTimeout(() => { void refresh(); }, Math.max(100, nextStart - Date.now() + 100));
        }
      } catch { /* preserve last displayed */ }
    };
    void hydrateFeatured().then(() => { if (alive) void refresh(); });
    window.addEventListener(FEATURED_CHANGED, refresh);
    window.addEventListener(PLANNER_CHANGED, refresh);
    return () => {
      alive = false;
      clearTimeout(boundary);
      window.removeEventListener(FEATURED_CHANGED, refresh);
      window.removeEventListener(PLANNER_CHANGED, refresh);
    };
  }, [plannedSessions, courses, todayKey]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = new Date();
      setCt(now);
      timer = setTimeout(tick, 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
    };
    tick();
    return () => clearTimeout(timer);
  }, []);

  const streak = useMemo(
    () =>
      calculateStreak(
        weeklyStudyTime,
        settings?.dailyGoal ?? 240,
        settings?.dailyGoalHistory,
        settings?.initialDailyGoal
      ),
    [weeklyStudyTime, settings?.dailyGoal, settings?.dailyGoalHistory, settings?.initialDailyGoal, todayKey]
  );

  useEffect(() => {
    if (settings && !settings.heatmapStartDate && updateSettings) {
      const today = new Date();
      const dayOfWeek = today.getDay();
      const daysToSub = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const mondayOfThisWeek = subDays(today, daysToSub);
      const startMon = subWeeks(mondayOfThisWeek, 15);
      updateSettings({ heatmapStartDate: format(startMon, 'yyyy-MM-dd') });
    }
  }, [settings, updateSettings]);

  const heatmapData = useMemo(() => {
    const today = new Date();
    const totalWeeks = 24;
    const grid: { level: number; tooltip: string }[][] = [];
    const dayOfWeekToday = today.getDay();
    const daysToSubToday = dayOfWeekToday === 0 ? 6 : dayOfWeekToday - 1;
    const mondayOfThisWeek = subDays(today, daysToSubToday);
    const baseMonday = subWeeks(mondayOfThisWeek, totalWeeks - 1);

    for (let r = 0; r < 7; r++) {
      const rowCells: { level: number; tooltip: string }[] = [];
      for (let c = 0; c < totalWeeks; c++) {
        const targetDate = addDays(addWeeks(baseMonday, c), r);
        const dayStr = format(targetDate, 'yyyy-MM-dd');
        const secondsStudied = weeklyStudyTime[dayStr] || 0;
        const isFuture = targetDate.getTime() > today.getTime();
        const goalForDay = getGoalForDay(dayStr, settings?.dailyGoal ?? 240, settings?.dailyGoalHistory, settings?.initialDailyGoal);
        const goalSeconds = goalForDay * 60;
        const met = secondsStudied >= goalSeconds && secondsStudied > 0;
        const pct = goalSeconds > 0 ? secondsStudied / goalSeconds : 0;
        const level = isFuture ? 0 : met ? 4 : pct >= 0.75 ? 3 : pct >= 0.25 ? 2 : pct > 0 ? 1 : 0;
        const dateFormatted = format(targetDate, "d 'de' MMM", { locale: es });
        const minutesStudied = Math.floor(secondsStudied / 60);
        const tooltip = isFuture
          ? `${dateFormatted}: Día futuro`
          : `${dateFormatted}: ${minutesStudied}m / ${goalForDay}m (${Math.round(pct * 100)}%) ${met ? '· Meta cumplida' : ''}`;
        rowCells.push({ level, tooltip });
      }
      grid.push(rowCells);
    }
    return grid;
  }, [weeklyStudyTime, settings?.dailyGoal, settings?.dailyGoalHistory, settings?.initialDailyGoal, format(ct, 'yyyy-MM-dd')]);

  const weeklyRhythm = useMemo(() => {
    const monday = startOfWeek(parseISO(todayKey), { weekStartsOn: 1 });
    const seconds = Array.from({ length: 7 }, (_, index) => weeklyStudyTime[format(addDays(monday, index), 'yyyy-MM-dd')] || 0);
    return { totalSec: seconds.reduce((sum, day) => sum + day, 0), activeDays: seconds.filter(day => day > 0).length };
  }, [weeklyStudyTime, todayKey]);

  const activeTasks = useMemo(() => tasks.filter(t => t.status !== 'completado'), [tasks]);
  const showDeadlines = bento.widgets.some(widget => widget.enabled && widget.id === 'entregas_semana');
  const upcomingDeadlines = useMemo(() => {
    if (!showDeadlines) return [];
    const end = format(addDays(parseISO(todayKey), 7), 'yyyy-MM-dd');
    return activeTasks.flatMap(task => {
      const date = task.dueDate?.slice(0, 10);
      return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= todayKey && date < end &&
        Number.isFinite(parseISO(date).getTime()) ? [{ task, date }] : [];
    }).sort((a,b) => a.date.localeCompare(b.date));
  }, [activeTasks, showDeadlines, todayKey]);
  const recentNotes = useMemo(
    () => notes.filter(n => !n.deletedAt && !n.isCoursePrivate && (n.title || n.content)).slice(0, 6),
    [notes]
  );

  const dailyGoalMinutes = settings?.dailyGoal ?? 240;
  const dailyPct = useMemo(() => {
    if (!dailyGoalMinutes || dailyGoalMinutes <= 0) return 0;
    return Math.min(100, Math.round((dailyStudyTime / (dailyGoalMinutes * 60)) * 100));
  }, [dailyStudyTime, dailyGoalMinutes]);
  const todayAchieved = dailyGoalMinutes > 0 && dailyStudyTime >= dailyGoalMinutes * 60;

  const recentTracks = useMemo(() => {
    const seen = new Set<string>();
    const result: typeof tracks = [];
    const byId = new Map(tracks.map(track => [track.id, track]));
    for (const id of trackHistory) {
      if (seen.has(id)) continue;
      seen.add(id);
      const t = byId.get(id);
      if (t) result.push(t);
      if (result.length >= 6) break;
    }
    return result;
  }, [trackHistory, tracks]);

  const [scheduleStore, setScheduleStore] = useState<ScheduleStoreState>(() => loadScheduleStore());
  const [savedScheduleImagesCount, setSavedScheduleImagesCount] = useState<number>(0);

  useEffect(() => {
    let alive = true;
    void hydrateScheduleStoreFromBackup().then(hydrated => {
      if (alive && hydrated && Array.isArray(hydrated.profiles)) {
        setScheduleStore(hydrated);
      }
    });
    const checkScheduleImages = async () => {
      try {
        const raw = await idbGet('owa_sched_images_v3');
        if (alive && Array.isArray(raw) && raw.length > 0) {
          setSavedScheduleImagesCount(raw.length);
          return;
        }
      } catch { /* ignore */ }
      try {
        const ls = localStorage.getItem('owa_sched_images_v3') || localStorage.getItem('owa_sched_images_v2');
        if (ls) {
          const parsed = JSON.parse(ls);
          if (alive && Array.isArray(parsed)) {
            setSavedScheduleImagesCount(parsed.length);
            return;
          }
        }
      } catch { /* ignore */ }
      if (alive) setSavedScheduleImagesCount(0);
    };
    void checkScheduleImages();
    const syncSchedule = (ev?: Event) => {
      const detail = ev && 'detail' in ev ? (ev as CustomEvent<ScheduleStoreState>).detail : null;
      if (detail && Array.isArray(detail.profiles)) {
        setScheduleStore(detail);
      } else {
        setScheduleStore(loadScheduleStore());
      }
      void checkScheduleImages();
    };
    window.addEventListener(SCHEDULE_STORE_EVENT, syncSchedule);
    window.addEventListener('storage', syncSchedule);
    return () => {
      alive = false;
      window.removeEventListener(SCHEDULE_STORE_EVENT, syncSchedule);
      window.removeEventListener('storage', syncSchedule);
    };
  }, []);

  // Real-time schedule blocks (combines Schedule Profiles + today's planner sessions/events)
  const scheduleData = useMemo(() => {
    const profile =
      scheduleStore.profiles.find(p => p.id === scheduleStore.activeProfileId) ||
      scheduleStore.profiles[0];
    const weekday = parseISO(todayKey).getDay();
    const dayIdx = (weekday + 6) % 7;

    type Slot = {
      id: string;
      title: string;
      start: string;
      end: string;
      startMin: number;
      endMin: number;
      color: string;
      sub?: string;
      coverImage?: string;
      courseId?: string;
    };
    const slots: Slot[] = [];

    for (const blk of profile?.blocks || []) {
      if (blk.day !== dayIdx) continue;
      const sm = parseMinutes(blk.startTime);
      const em = parseMinutes(blk.endTime);
      if (sm >= 0 && em > sm) {
        const linkedCourse = blk.courseId ? courses.find(c => c.id === blk.courseId) : undefined;
        slots.push({
          id: blk.id,
          title: blk.title,
          start: blk.startTime,
          end: blk.endTime,
          startMin: sm,
          endMin: em,
          color: linkedCourse?.color || blk.color || 'var(--accent)',
          sub: blk.room || linkedCourse?.name || profile?.name || 'Horario semanal',
          coverImage: blk.coverImage,
          courseId: linkedCourse?.id,
        });
      }
    }

    for (const ev of todayPlannerEvents) {
      if (ev.allDay || !ev.startTime) continue;
      const sm = parseMinutes(ev.startTime);
      const dur = ev.durationMinutes || 60;
      const em = sm + dur;
      if (sm >= 0) {
        const eh = String(Math.floor(em / 60) % 24).padStart(2, '0');
        const emin = String(em % 60).padStart(2, '0');
        slots.push({
          id: 'pl-' + ev.id,
          title: ev.title,
          start: ev.startTime,
          end: `${eh}:${emin}`,
          startMin: sm,
          endMin: em,
          color: ev.color || 'var(--accent)',
          sub: (ev as any)._session ? 'Sesión de estudio' : 'Evento',
        });
      }
    }

    slots.sort((a, b) => a.startMin - b.startMin);
    return { slots, profile };
  }, [todayKey, todayPlannerEvents, scheduleStore, courses]);
  const nowMin = ct.getHours() * 60 + ct.getMinutes();
  const activeSlot = scheduleData.slots.find(slot => nowMin >= slot.startMin && nowMin < slot.endMin);
  const nextSlot = scheduleData.slots.find(slot => slot.startMin > nowMin);

  const pluginsState = usePluginsStore();
  const hasMetricsPlugin = pluginsState.isInstalled('plugin_metricas_informes');

  const [editMode, setEditMode] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [activeCols, setActiveCols] = useState<number>(GRID_COLS);
  const activeColsRef = useRef(activeCols);
  activeColsRef.current = activeCols;
  const bentoRef = useRef(bento);
  bentoRef.current = bento;

  const [gridWidthPx, setGridWidthPx] = useState<number>(() => (typeof window !== 'undefined' ? Math.max(360, window.innerWidth - 110) : 1200));
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    let raf = 0;
    const measure = (width: number) => {
      if (!Number.isFinite(width) || width <= 0) return;
      const cols = width >= 960 ? 12 : width >= 640 ? 6 : width >= 420 ? 2 : 1;
      const snappedW = Math.round(width / 24) * 24;
      setActiveCols(prev => (prev === cols ? prev : cols));
      setGridWidthPx(prev => (prev === snappedW ? prev : snappedW));
    };
    measure(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') {
      const onWin = () => measure(el.getBoundingClientRect().width);
      window.addEventListener('resize', onWin);
      return () => window.removeEventListener('resize', onWin);
    }
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width ?? el.getBoundingClientRect().width;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => measure(w));
    });
    ro.observe(el);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const [dragState, setDragState] = useState<{
    mode: 'move' | 'resize' | 'resize-x' | 'resize-y';
    id: BentoWidgetId;
    startGridX: number;
    startGridY: number;
    orig: BentoWidgetItem;
    target: { x: number; y: number; w: number; h: number };
  } | null>(null);
  const latestTargetRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    const onToggle = (e: Event) => {
      const detail = (e as CustomEvent<{ force?: boolean }>).detail;
      const requested = consumeHomeGridEditRequest();
      setEditMode(prev => requested || (typeof detail?.force === 'boolean' ? detail.force : !prev));
      setContextMenu(null);
    };
    window.addEventListener(HOME_GRID_EDIT_EVENT, onToggle);
    if (consumeHomeGridEditRequest()) setEditMode(true);
    return () => window.removeEventListener(HOME_GRID_EDIT_EVENT, onToggle);
  }, []);

  useEffect(() => {
    if (!editMode && !contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null);
        else if (editMode) setEditMode(false);
      }
    };
    const onPointerDownOutside = () => {
      if (contextMenu) setContextMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDownOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDownOutside);
    };
  }, [editMode, contextMenu]);

  const gridGap = bento.density === 'tight' ? 12 : bento.density === 'airy' ? 20 : 15;

  useEffect(() => {
    if (!dragState) return;
    const activeId = dragState.id;
    const mode = dragState.mode;
    const orig = dragState.orig;
    const startGX = dragState.startGridX;
    const startGY = dragState.startGridY;
    latestTargetRef.current = dragState.target;

    const computeTarget = (clientX: number, clientY: number) => {
      const rect = gridRef.current?.getBoundingClientRect();
      const totalWidth = rect?.width || 1000;
      const cols = activeColsRef.current;

      const colScale = GRID_COLS / cols;
      const curGX = rect ? clientX - rect.left : clientX;
      const curGY = rect ? clientY - rect.top : clientY;
      const colWidth = Math.max(24, (totalWidth - gridGap * (cols - 1)) / cols);
      const colStep = colWidth + gridGap;
      const rowStep = GRID_ROW_HEIGHT + gridGap;
      const dColsVisual = Math.round((curGX - startGX) / colStep);
      const dCols = cols === 1 ? 0 : Math.round(dColsVisual * colScale);
      const dRows = Math.round((curGY - startGY) / rowStep);

      if (mode === 'move') {
        return {
          x: Math.max(0, Math.min(GRID_COLS - orig.w, orig.x + dCols)),
          y: Math.max(0, orig.y + dRows),
          w: orig.w,
          h: orig.h,
        };
      }
      const limits = getWidgetConstraints(activeId);
      const maxAvailableW = Math.min(limits.maxW, GRID_COLS - orig.x);
      const nextW = mode === 'resize-y'
        ? orig.w
        : Math.max(limits.minW, Math.min(maxAvailableW, orig.w + dCols));
      let nextH = mode === 'resize-x'
        ? orig.h
        : Math.max(limits.minH, Math.min(limits.maxH, orig.h + dRows));
      if (
        mode === 'resize' &&
        activeId === 'musica_reciente' &&
        bentoRef.current.musicWidgetStyle !== 'carrusel'
      ) {
        const pxW = nextW * colStep - gridGap;
        const sqH = Math.round((pxW + gridGap) / rowStep);
        nextH = Math.max(limits.minH, Math.min(limits.maxH, sqH));
      }
      return {
        x: orig.x,
        y: orig.y,
        w: nextW,
        h: nextH,
      };
    };

    let dragRaf = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    const applyMoveFrame = () => {
      dragRaf = 0;
      // Gentle auto-scroll when dragging near viewport top/bottom edges
      const scroller = gridRef.current?.closest('.page-container') as HTMLElement | null;
      if (scroller) {
        const sRect = scroller.getBoundingClientRect();
        if (lastClientY > sRect.bottom - 48) {
          scroller.scrollTop += 14;
        } else if (lastClientY < sRect.top + 48) {
          scroller.scrollTop -= 14;
        }
      }

      const nextTarget = computeTarget(lastClientX, lastClientY);
      const prev = latestTargetRef.current;
      if (
        prev &&
        prev.x === nextTarget.x &&
        prev.y === nextTarget.y &&
        prev.w === nextTarget.w &&
        prev.h === nextTarget.h
      ) {
        return;
      }
      latestTargetRef.current = nextTarget;
      setDragState(cur => (cur ? { ...cur, target: nextTarget } : null));
    };

    const onMove = (ev: PointerEvent) => {
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      if (dragRaf) return;
      dragRaf = requestAnimationFrame(applyMoveFrame);
    };

    const onUp = () => {
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
        latestTargetRef.current = computeTarget(lastClientX, lastClientY);
      }
      const finalTarget = latestTargetRef.current || dragState.target;
      latestTargetRef.current = null;
      setDragState(null);
      if (orig.x === finalTarget.x && orig.y === finalTarget.y && orig.w === finalTarget.w && orig.h === finalTarget.h) return;
      const curBento = bentoRef.current;
      const resolved = resolveGridLayout(
        curBento.widgets.map(w => (w.id === activeId ? { ...w, ...finalTarget } : w)),
        activeId,
        orig
      );
      commitBento({
        ...curBento,
        widgets: resolved,
        layoutMode: 'custom',
        customWidgets: resolved.map(item => ({ ...item })),
      });
    };
    const onCancel = () => {
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
      latestTargetRef.current = null;
      setDragState(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    return () => {
      if (dragRaf) cancelAnimationFrame(dragRaf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
    };
  }, [dragState?.id, dragState?.mode, gridGap, commitBento]);

  const effectiveWidgets = useMemo(() => {
    if (!dragState) return bento.widgets;
    return resolveGridLayout(
      bento.widgets.map(w => (w.id === dragState.id ? { ...w, ...dragState.target } : w)),
      dragState.id,
      dragState.orig
    );
  }, [bento.widgets, dragState]);

  const enabledWidgets = useMemo(
    () => sortWidgetsByGrid(effectiveWidgets.filter(w => w.enabled)),
    [effectiveWidgets]
  );
  const showSchedule = scheduleData.slots.length > 0 || savedScheduleImagesCount > 0 ||
    scheduleStore.profiles.some(profile => profile.blocks.length > 0);
  const renderedWidgets = useMemo(() => {
    let widgets = enabledWidgets;
    if (!editMode && !showSchedule && widgets.some(widget => widget.id === 'horario_tiempo_real')) {
      widgets = widgets.filter(widget => widget.id !== 'horario_tiempo_real');
      if (bento.layoutMode === 'balanced') {
        widgets = widgets.map(widget => {
          if (widget.id === 'pulso_dia') return { ...widget, x: 0, w: 6 };
          if (widget.id === 'clima_hora') return { ...widget, x: 6, y: 0 };
          if (widget.id === 'pomodoro_rapido') return { ...widget, x: 8, y: 0, w: 4 };
          return { ...widget, y: Math.max(0, widget.y - 2) };
        });
      }
    }
    if (!editMode && showSchedule && bento.layoutMode === 'balanced' && activeCols < GRID_COLS) {
      widgets = widgets.map(widget => widget.id === 'horario_tiempo_real' ? { ...widget, h: 3 } : widget);
    }
    return activeCols === GRID_COLS ? widgets : projectLayoutToColumns(widgets, activeCols);
  }, [enabledWidgets, activeCols, bento.layoutMode, editMode, showSchedule]);
  const disabledWidgets = useMemo(
    () => bento.widgets.filter(w => !w.enabled),
    [bento.widgets]
  );

  const startWidgetDrag = (
    e: React.PointerEvent,
    item: BentoWidgetItem,
    mode: 'move' | 'resize' | 'resize-x' | 'resize-y'
  ) => {
    if (!editMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic/non-capturable pointer events
    }
    // Always drag/resize against the canonical 12-column rect so custom shapes persist across resizes
    const canonical = bentoRef.current.widgets.find(w => w.id === item.id) || item;
    const rect = gridRef.current?.getBoundingClientRect();
    const startGridX = rect ? e.clientX - rect.left : e.clientX;
    const startGridY = rect ? e.clientY - rect.top : e.clientY;
    setDragState({
      mode,
      id: canonical.id,
      startGridX,
      startGridY,
      orig: { ...canonical },
      target: { x: canonical.x, y: canonical.y, w: canonical.w, h: canonical.h },
    });
  };

  const toggleWidgetInEdit = (id: BentoWidgetId) => {
    const current = bentoRef.current;
    const next = toggleHomeWidget(current, id);
    if (next !== current) commitBento(next);
  };

  const resizeWidgetStep = (id: BentoWidgetId, dw: number, dh: number) => {
    const current = bentoRef.current;
    const cur = current.widgets.find(w => w.id === id);
    if (!cur) return;
    const limits = getWidgetConstraints(id);
    const nextW = Math.max(limits.minW, Math.min(limits.maxW, cur.w + dw));
    const nextH = Math.max(limits.minH, Math.min(limits.maxH, cur.h + dh));
    const nextX = Math.max(0, Math.min(GRID_COLS - nextW, cur.x));
    const updated = current.widgets.map(w =>
      w.id === id ? { ...w, x: nextX, w: nextW, h: nextH } : w
    );
    const resolved = resolveGridLayout(updated, id, cur);
    commitBento({
      ...current,
      widgets: resolved,
      layoutMode: 'custom',
      customWidgets: resolved.map(item => ({ ...item })),
    });
  };

  const compactAllWidgets = () => {
    const current = bentoRef.current;
    const compacted = compactGridLayout(current.widgets);
    commitBento({
      ...current,
      widgets: compacted,
      layoutMode: 'custom',
      customWidgets: compacted.map(item => ({ ...item })),
    });
  };

  const allVisibleNotesCount = useMemo(
    () => notes.filter(n => !n.deletedAt && !n.isCoursePrivate).length,
    [notes]
  );

  const renderWidgetBody = (id: BentoWidgetId, w: number, h: number, widgetPx = 480) => {
    const maxTaskItems = h <= 4 ? 2 : h <= 5 ? 3 : h <= 7 ? 4 : Math.min(8, h - 2);
    const maxListItems = h <= 2 ? 1 : h <= 3 ? 2 : h <= 4 ? 3 : h <= 6 ? 4 : Math.min(7, h - 1);

    // ─── 0A. KPI TAREAS PENDIENTES (Exact Image #1 Top-Left Tile) ───
    if (id === 'stat_tareas') {
      const isTight = w <= 2;
      return (
        <button
          type="button"
          className="unstyled-btn west-home-kpi-card"
          onClick={() => setNavigateTo?.('tareas')}
          title="Ver tareas pendientes"
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: isTight ? 10 : 14,
            textAlign: 'left',
            cursor: 'pointer',
            minWidth: 0,
          }}
        >
          <span
            style={{
              width: isTight ? 32 : 36,
              height: isTight ? 32 : 36,
              borderRadius: 9,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'color-mix(in srgb, var(--accent) 13%, var(--surface-2))',
              color: 'var(--accent)',
              flexShrink: 0,
            }}
          >
            <CheckSquare size={isTight ? 16 : 18} strokeWidth={1.85} />
          </span>
          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
              <strong style={{ fontSize: isTight ? 24 : 28, fontWeight: 680, lineHeight: 1, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em' }}>
                {activeTasks.length}
              </strong>
              <span style={{ fontSize: 12.5, fontWeight: 540, color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Tareas
              </span>
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Pendientes
            </span>
          </div>
        </button>
      );
    }

    // ─── 0B. KPI NOTAS GUARDADAS (Exact Image #1 Top-Second Tile) ───
    if (id === 'stat_notas') {
      const isTight = w <= 2;
      return (
        <button
          type="button"
          className="unstyled-btn west-home-kpi-card"
          onClick={() => setNavigateTo?.('notas')}
          title="Abrir notas"
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: isTight ? 10 : 14,
            textAlign: 'left',
            cursor: 'pointer',
            minWidth: 0,
          }}
        >
          <span
            style={{
              width: isTight ? 32 : 36,
              height: isTight ? 32 : 36,
              borderRadius: 9,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'color-mix(in srgb, #10b981 14%, var(--surface-2))',
              color: '#10b981',
              flexShrink: 0,
            }}
          >
            <FileText size={isTight ? 16 : 18} strokeWidth={1.85} />
          </span>
          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
              <strong style={{ fontSize: isTight ? 24 : 28, fontWeight: 680, lineHeight: 1, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em' }}>
                {allVisibleNotesCount}
              </strong>
              <span style={{ fontSize: 12.5, fontWeight: 540, color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Notas
              </span>
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Guardadas
            </span>
          </div>
        </button>
      );
    }

    // ─── 1. HORARIO HORIZONTAL EN TIEMPO REAL (Smart Schedule Profiles) ───
    if (id === 'horario_tiempo_real') {
      const { slots, profile } = scheduleData;
      const maxSlots = widgetPx < 430 ? 1 : widgetPx < 655 ? 2 : widgetPx < 920 ? 3 : 4;
      const anchor = activeSlot || nextSlot || slots[slots.length - 1];
      const first = anchor ? slots.indexOf(anchor) : 0;
      const visibleSlots = slots.slice(first, first + maxSlots);
      const openSchedule = () => openScheduleEditor(setNavigateTo);
      const freeTime = resolveFreeTimeTemporality(profile, ct);
      const scheduleBackdrop = anchor?.coverImage || (!visibleSlots.length ? freeTime.coverImage : undefined);

      return (
        <section className="west-home-schedule" aria-label="Horario de hoy" data-section-cover={Boolean(scheduleBackdrop) || undefined}>
          {scheduleBackdrop && <span className="west-home-schedule-cover west-home-schedule-cover-full" style={{
            backgroundImage: `url(${JSON.stringify(scheduleBackdrop)})`,
          }} aria-hidden="true" />}
          <header className="west-home-schedule-head">
            <div>
              <h2>
                <span className="west-home-schedule-icon" aria-hidden="true">
                  <CalendarClock size={14} />
                </span>
                <span>Horario de hoy</span>
              </h2>
              {widgetPx >= 380 && <time dateTime={todayKey}>{format(ct, 'EEE d MMM', { locale: es })}</time>}
            </div>
            <div className="west-home-schedule-actions">
              {scheduleStore.profiles.length > 1 && (
                <WestSelect compact ariaLabel="Seleccionar horario activo" value={scheduleStore.activeProfileId}
                  style={{ minWidth: 0, maxWidth: 172, height: 25, minHeight: 25 }}
                  options={scheduleStore.profiles.map(p => ({ value: p.id, label: p.name }))}
                  onChange={val => {
                    const saved = setActiveScheduleProfile(val);
                    setScheduleStore(saved);
                  }} />
              )}
              <button type="button" className="west-frame-pill-btn unstyled-btn" aria-label="Ver horario completo" onClick={openSchedule}>
                <span>Ver horario</span><ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </div>
          </header>

          {visibleSlots.length > 0 ? (
            <div className="west-home-schedule-slots" style={{ gridTemplateColumns: `repeat(${visibleSlots.length}, minmax(0, 1fr))` }}>
              {visibleSlots.map(slot => {
                const live = slot === activeSlot;
                const status = live ? 'En curso' : slot === nextSlot ? 'Siguiente' : nowMin >= slot.endMin ? 'Terminado' : '';
                const elapsed = nowMin - slot.startMin;
                const duration = slot.endMin - slot.startMin;
                const exactElapsed = Math.max(0, Math.min(duration, elapsed + ct.getSeconds() / 60));
                const progressPct = live && duration > 0 ? Math.max(0, Math.min(100, (exactElapsed / duration) * 100)) : 0;
                const remaining = live ? slot.endMin - nowMin : slot.startMin - nowMin;
                const relative = remaining >= 60 ? `${Math.floor(remaining / 60)} h${remaining % 60 ? ` ${remaining % 60} min` : ''}` : `${remaining} min`;
                return (
                  <button type="button" key={slot.id} className="west-home-schedule-slot unstyled-btn" data-live={live}
                    data-next={slot === nextSlot || undefined}
                    data-has-cover={Boolean(slot.coverImage || scheduleBackdrop) || undefined}
                    style={{ '--slot-color': slot.color, '--slot-progress': progressPct / 100 } as React.CSSProperties} title={slot.title}
                    onClick={() => slot.courseId && navigateToCourse ? navigateToCourse(slot.courseId) : openSchedule()}>
                    {live && duration > 0 && <span className="west-home-schedule-fill" aria-hidden="true" />}
                    <span className="west-home-schedule-meta">
                      <span>{fmtClock(slot.start, timeFormat)} – {fmtClock(slot.end, timeFormat)}</span>
                      {status && (
                        <span
                          className="west-home-schedule-badge"
                          data-kind={live ? 'live' : slot === nextSlot ? 'next' : 'done'}
                        >
                          {status}
                        </span>
                      )}
                    </span>
                    <strong>{slot.title}</strong>
                    {live && duration > 0 ? (
                      <span className="west-home-schedule-foot">
                        {(remaining > 0 || progressPct > 0) && (
                          <span className="west-home-schedule-foot-row">
                            {remaining > 0 && <small>Quedan {relative}</small>}
                            <small className="west-home-schedule-pct">{Math.round(progressPct)}%</small>
                          </span>
                        )}
                        <progress className="west-home-progress" aria-label="Progreso del bloque en curso" value={exactElapsed} max={duration} />
                      </span>
                    ) : remaining > 0 && slot === nextSlot ? (
                      <small>En {relative}</small>
                    ) : (
                      h > 2 && <small>{slot.sub}</small>
                    )}
                    {slot.coverImage && slot.coverImage !== scheduleBackdrop && <span className="west-home-schedule-cover" style={{
                      backgroundImage: `url(${JSON.stringify(slot.coverImage)})`,
                    }} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="west-home-schedule-empty" data-has-cover={Boolean(freeTime.coverImage) || undefined}>
              <strong>{freeTime.period}</strong>
              <small>{savedScheduleImagesCount > 0 ? 'Hay horarios guardados' : freeTime.message}</small>
            </div>
          )}
        </section>
      );
    }

    if (id === 'clima_hora') {
      const condition = weatherCondition(weather.code, weather.isDay);
      const WeatherIcon = condition.Icon;
      const range = weather.daily[0];
      const showSecondaryDetails = h >= 2 && Boolean(range || weather.apparent !== null || weather.humidity !== null || weather.wind !== null);
      return (
        <section className="west-home-weather" data-tone={condition.tone} data-has-details={showSecondaryDetails || undefined} aria-label="Clima local">
          <header className="west-home-weather-place">
            <MapPin size={11} aria-hidden="true" />
            <span title={activeCity.name}>{activeCity.name}</span>
            {weatherClock && <time aria-label={`Hora en ${activeCity.name}`}>{weatherClock}</time>}
          </header>
          <div className="west-home-weather-current">
            <span className="west-home-weather-badge" aria-hidden="true">
              <WeatherIcon className="west-home-weather-icon" size={20} />
            </span>
            <div className="west-home-weather-value" title={weather.temp === null ? undefined : `${condition.label}${weather.apparent !== null ? ` · Sensación ${weather.apparent}°` : ''}`}>
              <strong>{weather.temp === null ? '—' : `${weather.temp}°${weatherUnit}`}</strong>
              <span>{weather.temp === null ? (weather.offline ? 'Sin conexión' : 'Cargando clima') : condition.label}</span>
            </div>
          </div>
          {showSecondaryDetails && (
            <div className="west-home-weather-details">
              {range ? (
                <span>Máx. <b>{range.max}°</b> · Mín. <b>{range.min}°</b></span>
              ) : weather.apparent !== null ? (
                <span>Sens. <b>{weather.apparent}°</b></span>
              ) : null}
              {weather.humidity !== null && (
                <span className="west-home-weather-extra" title="Humedad">
                  <Droplets size={10} aria-hidden="true" />{weather.humidity}%
                </span>
              )}
              {weather.wind !== null && (
                <span className="west-home-weather-extra" title="Viento">
                  <Wind size={10} aria-hidden="true" />{weather.wind} km/h
                </span>
              )}
              {weather.precipProb !== null && weather.precipProb > 0 && (
                <span className="west-home-weather-extra" title="Probabilidad de lluvia">
                  <CloudRain size={10} aria-hidden="true" />{weather.precipProb}%
                </span>
              )}
            </div>
          )}
          {h >= 3 && weather.daily.length > 1 && (
            <div className="west-home-weather-forecast" aria-label="Pronóstico">
              {weather.daily.slice(1, widgetPx < 330 ? 3 : 5).map(day => {
                const DayIcon = weatherCondition(day.code, 1).Icon;
                return (
                  <span key={day.label}>
                    <small>{day.label}</small>
                    <DayIcon size={12} aria-hidden="true" />
                    <strong>{day.max}°</strong>
                    <small>{day.min}°</small>
                  </span>
                );
              })}
            </div>
          )}
        </section>
      );
    }

    if (id === 'entregas_semana') {
      return (
        <section className="west-home-deadlines" aria-label="Entregas de la semana">
          <header><h2><CalendarClock size={14} aria-hidden="true"/>Entregas de la semana</h2>
            <button type="button" className="unstyled-btn west-bento-link" onClick={()=>setNavigateTo('tareas')}>Ver tareas <ArrowUpRight size={12}/></button>
          </header>
          {upcomingDeadlines.length ? upcomingDeadlines.slice(0,h===2?1:Math.min(5,h)).map(({task,date})=>(
            <button type="button" key={task.id} className="west-home-deadline unstyled-btn"
              onClick={()=>{setFocusedTaskId(task.id);setNavigateTo('tareas');}}>
              <span><strong>{task.title}</strong>{task.course&&<small>{task.course}</small>}</span>
              <time dateTime={date}>{date===todayKey?'Hoy':format(parseISO(date),'EEE d', {locale:es})}</time>
            </button>
          )) : <p>Sin entregas en los próximos siete días.</p>}
        </section>
      );
    }

    if (id === 'tareas_pendientes') {
      const visibleTasks = activeTasks.slice(0, maxTaskItems);
      const isCompactCard = w <= 5;
      const submitQuickTask = () => {
        const clean = quickTaskText.trim();
        if (!clean) return;
        addTask?.({
          title: clean,
          course: 'Sin curso',
          courseColor: '#888888',
          priority: 'medium',
          urgent: false,
          important: false,
          estimatedMinutes: 30,
        });
        setQuickTaskText('');
        setQuickTaskOpen(false);
      };
      return (
        <div className="west-frame-tasks" style={{ gap: isCompactCard ? 10 : 12 }}>
          <div className="west-frame-card-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>TAREAS</span>
              {activeTasks.length > 0 && (
                <span
                  style={{
                    fontSize: 10,
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 620,
                    padding: '1px 6px',
                    borderRadius: 999,
                    background: 'var(--surface-2)',
                    color: 'var(--ink-2)',
                    border: '1px solid var(--line-soft)',
                  }}
                >
                  {activeTasks.length}
                </span>
              )}
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="unstyled-btn"
                title={quickTaskOpen ? 'Cerrar entrada rápida' : 'Añadir tarea rápida'}
                aria-label="Añadir tarea rápida"
                onClick={() => setQuickTaskOpen(prev => !prev)}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  border: quickTaskOpen ? '1px solid var(--accent)' : '1px solid var(--line)',
                  background: quickTaskOpen ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--surface-1)',
                  color: quickTaskOpen ? 'var(--accent)' : 'var(--ink-2)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Plus size={12} />
              </button>
              <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('tareas')}>
                Ver todas
              </button>
            </div>
          </div>

          {quickTaskOpen && (
            <form
              onSubmit={e => {
                e.preventDefault();
                submitQuickTask();
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
            >
              <input
                type="text"
                value={quickTaskText}
                onChange={e => setQuickTaskText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    setQuickTaskOpen(false);
                    setQuickTaskText('');
                  }
                }}
                placeholder="Nueva tarea rápida y Enter..."
                aria-label="Título de tarea rápida"
                autoFocus
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink)',
                  fontSize: 12,
                  outline: 'none',
                }}
              />
              <button
                type="submit"
                className="unstyled-btn"
                disabled={!quickTaskText.trim()}
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: 'none',
                  background: 'var(--accent)',
                  color: '#fff',
                  fontSize: 11.5,
                  fontWeight: 620,
                  cursor: quickTaskText.trim() ? 'pointer' : 'default',
                  opacity: quickTaskText.trim() ? 1 : 0.45,
                  flexShrink: 0,
                }}
              >
                Añadir
              </button>
            </form>
          )}

          <div className="west-frame-task-list" style={{ gap: isCompactCard ? 7 : 8 }}>
            {visibleTasks.map(t => {
              const due = formatDueBadge(t.dueDate);
              const doneSub = (t.subtasks || []).filter(s => s.done).length;
              const totalSub = (t.subtasks || []).length;
              const pct = totalSub > 0
                ? Math.round((doneSub / totalSub) * 100)
                : t.status === 'progreso'
                  ? 50
                  : 0;
              const durLabel = formatDurationLabel(t.estimatedMinutes);
              const accent = t.courseColor || 'var(--accent)';

              const taskStatusKey = t.status === 'progreso' ? 'progreso' : 'inicio';

              if (isCompactCard) {
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    className="west-frame-task-row"
                    data-course-block="true"
                    data-task-status={taskStatusKey}
                    style={{ '--task-course': accent, padding: '9px 11px', gap: 6, flexDirection: 'row', alignItems: 'center' } as React.CSSProperties}
                    onClick={() => {
                      setFocusedTaskId?.(t.id);
                      setNavigateTo?.('tareas');
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setFocusedTaskId?.(t.id);
                        setNavigateTo?.('tareas');
                      }
                    }}
                  >
                    <button
                      type="button"
                      className="unstyled-btn west-frame-task-check"
                      data-task-status={taskStatusKey}
                      style={{ width: 17, height: 17, borderRadius: 5 }}
                      aria-label={`Completar ${t.title}`}
                      title="Marcar como completada"
                      onClick={e => {
                        e.stopPropagation();
                        updateTask?.(t.id, { status: 'completado' });
                      }}
                    >
                      <Check size={10} strokeWidth={2.5} />
                    </button>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 580, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.title}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--ink-3)', minWidth: 0 }}>
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: accent, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.course || 'General'}
                        </span>
                        <span>· {taskStatusKey === 'progreso' ? 'En progreso' : 'Sin iniciar'}</span>
                      </div>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      {due && (
                        <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: due.tone === 'overdue' ? '#e11d48' : 'var(--ink-3)', whiteSpace: 'nowrap' }}>
                          {due.text}
                        </span>
                      )}
                      {t.priority && t.priority !== 'none' && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 600,
                            padding: '2px 6px',
                            borderRadius: 5,
                            background: `color-mix(in srgb, ${pc[t.priority]} 14%, transparent)`,
                            color: pc[t.priority],
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {pcl[t.priority]}
                        </span>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  className="west-frame-task-row"
                  data-course-block="true"
                  data-task-status={taskStatusKey}
                  style={{ '--task-course': accent } as React.CSSProperties}
                  onClick={() => {
                    setFocusedTaskId?.(t.id);
                    setNavigateTo?.('tareas');
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFocusedTaskId?.(t.id);
                      setNavigateTo?.('tareas');
                    }
                  }}
                >
                  <div className="west-frame-task-top">
                    <div className="west-frame-task-info">
                      <div className="west-frame-task-badges">
                        <span className="west-frame-task-course">
                          <span className="west-frame-prio-dot" style={{ background: accent }} />
                          {t.course || 'General'}
                        </span>
                        <span className="west-frame-task-status" data-status={taskStatusKey}>
                          {taskStatusKey === 'progreso' ? 'En progreso' : 'Sin iniciar'}
                        </span>
                      </div>
                      <div className="west-frame-task-title">{t.title}</div>
                      <div className="west-frame-task-meta">
                        {due && (
                          <span className={`west-frame-task-due is-${due.tone}`}>
                            {due.text}
                          </span>
                        )}
                        <span className="west-frame-task-prio" style={{ color: pc[t.priority] }}>
                          <span className="west-frame-prio-dot" style={{ background: pc[t.priority] }} />
                          {pcl[t.priority]}
                        </span>
                        {durLabel && (
                          <span className="west-frame-task-dur">
                            <Clock size={10.5} />
                            {durLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="unstyled-btn west-frame-task-check"
                      data-task-status={taskStatusKey}
                      aria-label={`Completar ${t.title}`}
                      title="Marcar como completada"
                      onClick={e => {
                        e.stopPropagation();
                        updateTask?.(t.id, { status: 'completado' });
                      }}
                    >
                      <Check size={11} strokeWidth={2.4} />
                    </button>
                  </div>

                  <div className="west-frame-task-progress-row">
                    <div className="west-frame-task-bar">
                      <div style={{ width: `${Math.max(pct > 0 ? 6 : 0, pct)}%`, background: accent }} />
                    </div>
                    <span className="west-frame-task-pct">{pct}%</span>
                  </div>
                </div>
              );
            })}

            {activeTasks.length === 0 && (
              <div className="west-frame-empty-box" style={{ flex: 1 }}>
                <span>Sin tareas pendientes en este momento</span>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 28, fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  onClick={() => setNavigateTo?.('tareas')}
                >
                  <Plus size={12.5} /> Crear tarea
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }

    // ─── 4. POMODORO RÁPIDO ───
    if (id === 'pomodoro_rapido') {
      return (
        <PomodoroQuickWidget setNavigateTo={setNavigateTo} />
      );
    }

    // ─── 5. MÚSICA RECIENTE (Estilos configurables: carrusel / reproductor / compacto) ───
    if (id === 'musica_reciente') {
      return (
        <RecentMusicCard
          recentTracks={recentTracks}
          allTracks={tracks}
          w={w}
          h={h}
          styleMode={bento.musicWidgetStyle || 'carrusel'}
          setNavigateTo={setNavigateTo}
        />
      );
    }

    if (id === 'racha') {
      const thisWeek = heatmapData.map(row => row[row.length - 1]);
      return (
        <section className="west-home-streak" aria-label="Racha de estudio">
          <header>
            <h2><DynamicFillFlame progress={dailyPct} />Racha</h2>
            <strong>{streak} <span>{streak === 1 ? 'día' : 'días'}</span></strong>
          </header>
          <div className="west-home-streak-week" role="list" aria-label="Metas de esta semana">
            {thisWeek.map((day, index) => (
              <span key={index} role="listitem" title={day.tooltip} aria-label={day.tooltip} data-level={day.level} />
            ))}
          </div>
        </section>
      );
    }
    // ─── 7. ACTIVIDAD (Solo Mapa de Calor con rango persistente 2m / 4m / 6m) ───
    if (id === 'constancia') {
      const heatmapMonths: HeatmapMonths = bento.heatmapMonths === 2 || bento.heatmapMonths === 6 ? bento.heatmapMonths : 4;
      const setHeatmapRange = (months: HeatmapMonths) => {
        if (months === heatmapMonths) return;
        commitBento({ ...bento, heatmapMonths: months });
      };
      const isCompactW = w <= 4 || (widgetPx > 0 && widgetPx < 340);
      const isShortMap = h <= 2;
      const visibleCols = heatmapMonths === 2 ? 8 : heatmapMonths === 6 ? 24 : 16;
      const colStart = Math.max(0, 24 - visibleCols);
      const slicedRows = heatmapData.map(row => row.slice(colStart));
      const dayLetters = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
      const weekTotalMin = Math.round(weeklyRhythm.totalSec / 60);
      const todayStudyMin = Math.round(dailyStudyTime / 60);
      const todayStudyLabel = dailyStudyTime > 0 && dailyStudyTime < 60
        ? `${Math.round(dailyStudyTime)} s`
        : `${todayStudyMin} min`;
      const weekTotalLabel = weeklyRhythm.totalSec > 0 && weeklyRhythm.totalSec < 60
        ? `${Math.round(weeklyRhythm.totalSec)} s`
        : `${weekTotalMin} min`;
      const rangeOptions: { value: HeatmapMonths; label: string }[] = [
        { value: 2, label: '2m' },
        { value: 4, label: '4m' },
        { value: 6, label: '6m' },
      ];

      return (
        <section
          aria-label="Actividad de estudio"
          className={`west-home-activity west-frame-rhythm-card ${isCompactW ? 'is-narrow' : ''} ${isShortMap ? 'is-short' : ''}`}
          data-months={heatmapMonths}
        >
          <div className="west-frame-card-head west-home-activity-head">
            <span className="west-bento-label west-home-activity-title">
              ACTIVIDAD
            </span>
            <div
              role="radiogroup"
              aria-label="Rango del mapa de calor"
              className="west-home-activity-ranges"
            >
              {rangeOptions.map(opt => {
                const active = heatmapMonths === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`unstyled-btn west-home-activity-range ${active ? 'is-active' : ''}`}
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => {
                      e.stopPropagation();
                      setHeatmapRange(opt.value);
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="west-home-activity-body">
            {!isShortMap && (
              <div className="west-home-activity-days" aria-hidden="true">
                {dayLetters.map((lbl, idx) => (
                  <span key={idx}>{lbl}</span>
                ))}
              </div>
            )}
            <div
              role="grid"
              aria-label={`Mapa de calor de actividad (${heatmapMonths} meses)`}
              data-months={heatmapMonths}
              data-cols={visibleCols}
              className="west-home-activity-grid"
              style={
                {
                  '--hm-cols': visibleCols,
                  '--hm-gap': visibleCols >= 20 ? '2px' : visibleCols >= 14 ? '2.5px' : '3.5px',
                  '--hm-radius': visibleCols >= 20 ? '2px' : '3px',
                } as React.CSSProperties
              }
            >
              {slicedRows.flatMap((r, ri) =>
                r.map((cell, ci) => (
                  <div
                    key={`${ri}-${ci}`}
                    role="gridcell"
                    className="west-home-activity-cell"
                    data-level={cell.level}
                    title={cell.tooltip}
                    style={{
                      background: hl(cell.level),
                      border: cell.level === 0 ? '1px solid var(--line-soft)' : 'none',
                    }}
                  />
                ))
              )}
            </div>
          </div>

          {!isShortMap && (
            <div className="west-home-activity-foot">
              <span className="west-home-activity-summary">
                Hoy: <strong>{todayStudyLabel}</strong> · Sem: {weekTotalLabel} · {weeklyRhythm.activeDays}/7 d
              </span>
              <div className="west-home-activity-legend" aria-hidden="true">
                <span>Menos</span>
                {[0, 1, 2, 3, 4].map(lvl => (
                  <span
                    key={lvl}
                    className="west-home-activity-legend-dot"
                    style={{
                      background: hl(lvl),
                      border: lvl === 0 ? '1px solid var(--line-soft)' : 'none',
                    }}
                  />
                ))}
                <span>Más</span>
              </div>
            </div>
          )}
        </section>
      );
    }

    // ─── 8. META DIARIA (Configurable: anillo / barra / minimal) ───
    if (id === 'meta_diaria') {
      const minutes = Math.floor(Math.max(0, dailyStudyTime) / 60);
      const goal = Math.max(1, dailyGoalMinutes);
      const goalStyle = bento.dailyGoalWidgetStyle || 'minimal';
      return (
        <button type="button" className="west-home-goal unstyled-btn" data-style={goalStyle} data-met={todayAchieved}
          aria-label="Meta diaria, abrir Estudio" onClick={() => setNavigateTo('estudio')}>
          <div className="west-home-goal-row">
            {goalStyle === 'anillo' && <span className="west-home-goal-ring"
              style={{ '--goal-percent': `${dailyPct}%` } as React.CSSProperties} aria-hidden="true">{dailyPct}%</span>}
            <div className="west-home-goal-copy"><strong>Meta diaria</strong>
              {h >= 2 && <span>{todayAchieved ? 'Completada' : `Faltan ${Math.max(0, goal - minutes)} min`}</span>}
            </div>
            <b>{minutes}<small> / {goal} min</small></b>
          </div>
          {goalStyle !== 'anillo' && <progress className="west-home-progress" aria-label="Progreso de estudio de hoy" max={goal} value={Math.min(goal, minutes)} />}
          {h >= 2 && w >= 3 && <small className="west-home-goal-week">Semana · {Math.round(weeklyRhythm.totalSec / 60)} min · {weeklyRhythm.activeDays}/7 días</small>}
        </button>
      );
    }

    if (id === 'destacado_eventos') {
      const isShortDest = h <= 2;
      const tomorrowKey = format(addDays(ct, 1), 'yyyy-MM-dd');
      const eventsVisibleCount = h <= 2 ? 2 : h === 3 ? 2 : h === 4 ? 3 : 4;
      if (goalEvent) {
        return (
          <div className="west-home-event-featured" data-short={isShortDest}>
            <div className="west-home-event-featured-head">
              <Star size={14} fill={goalEvent.color} style={{ color: goalEvent.color, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 620, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {goalEvent.title}
                </div>
              </div>
              <button
                type="button"
                className="unstyled-btn"
                title="Quitar destacado"
                aria-label="Quitar destacado"
                onClick={() => { void setFeaturedEvent(null).catch(console.error); }}
                style={{ color: 'var(--ink-3)', cursor: 'pointer', display: 'flex', flexShrink: 0 }}
              >
                <X size={13.5} />
              </button>
            </div>
            <FeaturedCountdown event={goalEvent} />
            {!isShortDest && (
              <div className="west-home-event-featured-date">
                {(() => {
                  try {
                    const d = new Date(goalEvent.date + 'T' + (goalEvent.allDay ? '23:59:59' : goalEvent.startTime || '23:59'));
                    return format(d, "EEEE d 'de' MMM", { locale: es as any }) + (goalEvent.startTime && !goalEvent.allDay ? ` · ${fmtClock(goalEvent.startTime, timeFormat)}` : '');
                  } catch {
                    return goalEvent.date;
                  }
                })()}
              </div>
            )}
          </div>
        );
      }

      const visibleEvents = upcomingEvents.slice(0, eventsVisibleCount);
      return (
        <section className="west-home-events" aria-label="Próximos eventos">
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Calendar size={11.5} style={{ color: 'var(--accent)' }} />
              PRÓXIMOS EVENTOS
            </span>
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('planificacion')}>
              {upcomingEvents.length > visibleEvents.length ? `Ver todo (${upcomingEvents.length})` : 'Ver todo'} <ArrowUpRight size={10.5} />
            </button>
          </div>
          <div className="west-home-events-list" data-empty={visibleEvents.length === 0}>
            {visibleEvents.map(ev => {
              let monthAbbr = '';
              let dayNum = '';
              let dayLabel = ev.date;
              let relLabel = '';
              let relUrgent: 'today' | 'soon' | undefined;
              try {
                const parsed = parseISO(ev.date);
                monthAbbr = format(parsed, 'MMM', { locale: es }).replace('.', '').toUpperCase();
                dayNum = format(parsed, 'd');
                dayLabel = ev.date === todayKey ? 'Hoy' : ev.date === tomorrowKey ? 'Mañana' : format(parsed, 'd MMM', { locale: es });
                const diffDays = differenceInCalendarDays(parsed, parseISO(todayKey));
                if (diffDays <= 0) {
                  relLabel = 'Hoy';
                  relUrgent = 'today';
                } else if (diffDays === 1) {
                  relLabel = 'Mañana';
                  relUrgent = 'soon';
                } else if (diffDays < 30) {
                  relLabel = `En ${diffDays} d`;
                } else if (diffDays < 365) {
                  relLabel = `En ${Math.round(diffDays / 30)} m`;
                } else {
                  relLabel = `En ${Math.max(1, Math.round(diffDays / 365))} a`;
                }
              } catch { /* fallback */ }
              const whenLabel = ev.startTime && !ev.allDay ? `${dayLabel} · ${fmtClock(ev.startTime, timeFormat)}` : `${dayLabel} · Todo el día`;
              return (
                <button
                  key={ev.id}
                  type="button"
                  className="west-home-event-row"
                  style={{ '--event-color': ev.color || 'var(--accent)' } as React.CSSProperties}
                  onClick={() => {
                    setFocusedEventId(ev.id);
                    setNavigateTo('planificacion');
                  }}
                >
                  <span className="west-home-event-date">
                    <small>{monthAbbr || 'EV'}</small>
                    <strong>{dayNum || '•'}</strong>
                  </span>
                  <span className="west-home-event-copy">
                    <strong>{ev.title}</strong>
                    <span>{whenLabel}</span>
                  </span>
                  {relLabel && (
                    <span className="west-home-event-countdown" data-urgent={relUrgent}>
                      {relLabel}
                    </span>
                  )}
                </button>
              );
            })}
            {visibleEvents.length === 0 && (
              <div className="west-frame-empty-box" style={{ flex: 1, minHeight: 42, padding: '6px 10px' }}>
                <span>Sin eventos próximos</span>
              </div>
            )}
          </div>
        </section>
      );
    }

    // ─── 10. HÁBITOS DEL DÍA ───
    if (id === 'habitos_hoy') {
      const todayKey = format(ct, 'yyyy-MM-dd');
      const activeHabits = habits.filter(hb => !hb.isArchived);
      const doneCount = activeHabits.filter(hb => (hb.completedOn || []).includes(todayKey)).length;
      const maxRows = h <= 2 ? 2 : Math.min(6, h + 1);
      const toggleHabitToday = (hb: typeof activeHabits[number]) => {
        const list = hb.completedOn || [];
        const hasToday = list.includes(todayKey);
        const nextCompleted = hasToday ? list.filter(d => d !== todayKey) : [...list, todayKey];
        updateHabit(hb.id, { completedOn: nextCompleted });
      };
      return (
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%', gap: 8 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              HÁBITOS
              {activeHabits.length > 0 && (
                <span style={{ color: doneCount === activeHabits.length ? '#10B981' : 'var(--ink-2)', fontWeight: 650 }}>
                  {doneCount}/{activeHabits.length}
                </span>
              )}
            </span>
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => {
              sessionStorage.setItem('apheka_open_habits', '1');
              setNavigateTo?.('planificacion');
            }}>
              Abrir <ArrowUpRight size={10.5} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minHeight: 0, overflowY: 'auto', justifyContent: activeHabits.length === 0 ? 'center' : 'flex-start' }}>
            {activeHabits.slice(0, maxRows).map(hb => {
              const isDone = (hb.completedOn || []).includes(todayKey);
              return (
                <button
                  key={hb.id}
                  type="button"
                  className="west-bento-list-row" aria-pressed={isDone} title={hb.name}
                  style={{ padding: widgetPx < 320 ? '4px 6px' : '6px 8px', gap: 9, borderRadius: 8 }}
                  onClick={() => toggleHabitToday(hb)}
                >
                  <span
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 5,
                      border: `1.5px solid ${isDone ? '#10B981' : 'var(--line-strong)'}`,
                      background: isDone ? '#10B981' : 'transparent',
                      color: '#fff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      transition: 'all 140ms var(--ease)',
                    }}
                  >
                    {isDone && <Check size={11} strokeWidth={2.6} />}
                  </span>
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      fontSize: 12.5,
                      fontWeight: 540,
                      color: isDone ? 'var(--ink-3)' : 'var(--ink)',
                      textDecoration: isDone ? 'line-through' : 'none',
                    }}
                  >
                    {hb.name}
                  </span>
                  {hb.dailyGoal ? (
                    <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', flexShrink: 0 }}>
                      {(hb.amountOn?.[todayKey] || 0)}/{hb.dailyGoal}
                    </span>
                  ) : null}
                </button>
              );
            })}
            {activeHabits.length === 0 && (
              <div className="west-frame-empty-box" style={{ flex: 1, minHeight: 42, padding: '6px 10px' }}>
                <span>Sin hábitos activos</span>
              </div>
            )}
          </div>
        </div>
      );
    }

    // ─── 11. CURSOS ACTIVOS ───
    if (id === 'cursos_progreso') {
      const maxRows = h <= 2 ? 2 : Math.min(5, h + 1);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%', gap: 8 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>
              CURSOS ({courses.length})
            </span>
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('cursos')}>
              Ver todos <ArrowUpRight size={10.5} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minHeight: 0, overflow: 'hidden', justifyContent: courses.length === 0 ? 'center' : 'flex-start' }}>
            {courses.slice(0, maxRows).map(c => {
              const cTasks = tasks.filter(t => t.course === c.name);
              const done = cTasks.filter(t => t.status === 'completado').length;
              const pending = cTasks.length - done;
              const pct = cTasks.length > 0 ? Math.round((done / cTasks.length) * 100) : 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  className="west-bento-list-row"
                  style={{ padding: '7px 10px', flexDirection: 'column', alignItems: 'stretch', gap: 5, borderRadius: 8 }}
                  onClick={() => setNavigateTo?.('cursos')}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                      <span style={{ width: 7, height: 7, borderRadius: '50%', background: c.color || 'var(--accent)', flexShrink: 0 }} />
                      <span style={{ fontSize: 12.5, fontWeight: 560, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.name}
                      </span>
                    </span>
                    <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', flexShrink: 0 }}>
                      {pending > 0 ? `${pending} pend.` : cTasks.length > 0 ? 'Al día' : 'Sin tareas'}
                    </span>
                  </div>
                  <div style={{ width: '100%', height: 3.5, borderRadius: 999, background: 'var(--surface-2)', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: c.color || 'var(--accent)', transition: 'width 260ms var(--ease)' }} />
                  </div>
                </button>
              );
            })}
            {courses.length === 0 && (
              <div className="west-frame-empty-box" style={{ flex: 1, minHeight: 42, padding: '6px 10px' }}>
                <span>Aún no tienes cursos</span>
              </div>
            )}
          </div>
        </div>
      );
    }

    // ─── 12. ACCESOS RÁPIDOS ───
    if (id === 'accesos_rapidos') {
      const quickItems = [
        { key: 'estudio', label: 'Estudio', Icon: Timer },
        { key: 'cursos', label: 'Cursos', Icon: BookOpen },
        { key: 'planificacion', label: 'Agenda', Icon: Calendar },
        { key: 'tareas', label: 'Tareas', Icon: CheckSquare },
        { key: 'notas', label: 'Notas', Icon: FileText },
        { key: 'musica', label: 'Música', Icon: Music },
      ];
      const cols = widgetPx >= 640 ? 6 : widgetPx >= 380 ? 3 : 2;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Zap size={10.5} /> ACCESOS RÁPIDOS
            </span>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 5, overflowY: 'auto' }}>
            {quickItems.map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                className="unstyled-btn west-quick-launch-tile"
                onClick={() => setNavigateTo?.(key as any)}
              >
                <Icon size={15} strokeWidth={1.7} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    // ─── 13A. PULSO DEL DÍA (4 indicadores en vivo) ───
    if (id === 'pulso_dia') {
      const todayKey = format(ct, 'yyyy-MM-dd');
      const doneMin = Math.floor(dailyStudyTime / 60);
      const studyDisplay = dailyStudyTime > 0 && dailyStudyTime < 60
        ? `${dailyStudyTime}s`
        : `${doneMin}m`;
      const completedToday = tasks.filter(t => t.status === 'completado' && String(t.completedAt || '').startsWith(todayKey)).length;
      const activeHabits = habits.filter(hb => !hb.isArchived);
      const habitsDone = activeHabits.filter(hb => (hb.completedOn || []).includes(todayKey)).length;
      const classesToday = scheduleData.slots.length;
      const metrics = [
        { label: 'Estudio', value: studyDisplay, sub: `Meta ${dailyGoalMinutes}m`, color: 'var(--accent)', nav: 'estudio' },
        { label: 'Tareas', value: `${completedToday}/${completedToday + activeTasks.length}`, sub: `${activeTasks.length} pend.`, color: '#10B981', nav: 'tareas' },
        { label: 'Clases hoy', value: String(classesToday), sub: classesToday > 0 ? 'En horario' : 'Día libre', color: '#3B82F6', nav: 'planificacion' },
        { label: 'Hábitos', value: activeHabits.length ? `${Math.round((habitsDone / activeHabits.length) * 100)}%` : '—', sub: `${habitsDone}/${activeHabits.length}`, color: '#F59E0B', nav: 'planificacion' },
      ];
      return (
        <div className="west-home-pulse">
          <div className="west-home-pulse-grid" data-narrow={widgetPx < 360 || undefined}>
            {metrics.map(m => (
              <button
                key={m.label}
                type="button"
                className="unstyled-btn west-home-pulse-tile"
                style={{ '--pulse-color': m.color } as React.CSSProperties}
                onClick={() => setNavigateTo?.(m.nav as any)}
              >
                <span>{m.label}</span>
                <strong>{m.value}</strong>
                <small>{m.sub}</small>
              </button>
            ))}
          </div>
        </div>
      );
    }

    // ─── 13B. PRÓXIMA ENTREGA / CUENTA REGRESIVA AUTOMÁTICA ───
    if (id === 'cuenta_regresiva') {
      const todayIso = format(ct, 'yyyy-MM-dd');
      const datedTasks = activeTasks
        .filter(t => t.dueDate && t.dueDate >= todayIso)
        .map(t => ({
          id: t.id,
          kind: 'task' as const,
          title: t.title,
          date: t.dueDate!,
          subtitle: t.course || 'Tarea',
          color: t.courseColor || 'var(--accent)',
        }));
      const datedEvents = upcomingEvents.map(ev => ({
        id: ev.id,
        kind: 'event' as const,
        title: ev.title,
        date: ev.date,
        subtitle: ev.startTime && !ev.allDay ? fmtClock(ev.startTime, timeFormat) : 'Evento',
        color: ev.color || '#EC4899',
      }));
      const nearest = [...datedTasks, ...datedEvents].sort((a, b) => a.date.localeCompare(b.date))[0];
      const daysLeft = nearest
        ? Math.max(0, Math.round((new Date(`${nearest.date}T12:00:00`).getTime() - new Date(`${todayIso}T12:00:00`).getTime()) / 86400_000))
        : null;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%', gap: 8, minHeight: 0 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Hourglass size={11} style={{ color: 'var(--accent)' }} /> PRÓXIMA ENTREGA
            </span>
            {nearest && (
              <button
                type="button"
                className="unstyled-btn west-bento-link"
                onClick={() => {
                  if (nearest.kind === 'task') {
                    setFocusedTaskId?.(nearest.id);
                    setNavigateTo?.('tareas');
                  } else {
                    setFocusedEventId?.(nearest.id);
                    setNavigateTo?.('planificacion');
                  }
                }}
              >
                Abrir <ArrowUpRight size={10.5} />
              </button>
            )}
          </div>
          {nearest ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minWidth: 0, flex: 1 }}>
              <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--ink-3)' }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: nearest.color }} />
                  {nearest.subtitle}
                </span>
                <strong style={{ fontSize: 15, fontWeight: 640, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {nearest.title}
                </strong>
                <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                  {(() => {
                    try { return format(parseISO(nearest.date), "EEEE d 'de' MMM", { locale: es }); } catch { return nearest.date; }
                  })()}
                </span>
              </div>
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 11,
                  border: `1px solid color-mix(in srgb, ${daysLeft === 0 ? '#ef4444' : daysLeft === 1 ? '#f59e0b' : 'var(--accent)'} 34%, var(--line))`,
                  background: `color-mix(in srgb, ${daysLeft === 0 ? '#ef4444' : daysLeft === 1 ? '#f59e0b' : 'var(--accent)'} 10%, var(--surface-1))`,
                  textAlign: 'center',
                  flexShrink: 0,
                  minWidth: 64,
                }}
              >
                <strong style={{ display: 'block', fontSize: 20, fontWeight: 720, lineHeight: 1, fontFamily: 'var(--font-mono)', color: daysLeft === 0 ? '#ef4444' : daysLeft === 1 ? '#f59e0b' : 'var(--accent)' }}>
                  {daysLeft === 0 ? 'HOY' : daysLeft === 1 ? '1d' : `${daysLeft}d`}
                </strong>
                <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                  {daysLeft === 0 ? 'Vence hoy' : 'restantes'}
                </span>
              </div>
            </div>
          ) : (
            <div className="west-frame-empty-box" style={{ flex: 1 }}>
              <span>Sin entregas ni exámenes próximos</span>
            </div>
          )}
        </div>
      );
    }

    // ─── 13C. ENFOQUE DEL DÍA (Top 3 prioridades diarias) ───
    if (id === 'enfoque_dia') {
      const doneN = top3Items.filter(it => it.done).length;
      const addTop3 = () => {
        const clean = top3Draft.trim();
        if (!clean || top3Items.length >= 3) return;
        commitTop3([...top3Items, { id: `f3-${Date.now()}`, text: clean, done: false }]);
        setTop3Draft('');
      };
      return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8, minHeight: 0 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Target size={11} style={{ color: 'var(--accent)' }} /> ENFOQUE HOY ({doneN}/{Math.max(top3Items.length, 3)})
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {top3Items.map(item => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 9px',
                  borderRadius: 8,
                  border: '1px solid var(--line-soft)',
                  background: 'var(--surface-1)',
                }}
              >
                <button
                  type="button"
                  className="unstyled-btn"
                  aria-label={`Marcar ${item.text}`}
                  onClick={() => commitTop3(top3Items.map(x => (x.id === item.id ? { ...x, done: !x.done } : x)))}
                  style={{
                    width: 17,
                    height: 17,
                    borderRadius: 5,
                    border: `1.5px solid ${item.done ? '#10B981' : 'var(--line-strong)'}`,
                    background: item.done ? '#10B981' : 'transparent',
                    color: '#fff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {item.done && <Check size={10.5} strokeWidth={2.6} />}
                </button>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.2, fontWeight: 540, color: item.done ? 'var(--ink-3)' : 'var(--ink)', textDecoration: item.done ? 'line-through' : 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.text}
                </span>
                <button
                  type="button"
                  className="unstyled-btn"
                  aria-label="Quitar prioridad"
                  onClick={() => commitTop3(top3Items.filter(x => x.id !== item.id))}
                  style={{ color: 'var(--ink-3)', cursor: 'pointer', display: 'inline-flex' }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            {top3Items.length < 3 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto' }}>
                <input
                  className="input-base"
                  value={top3Draft}
                  onChange={e => setTop3Draft(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') addTop3(); }}
                  placeholder={`Prioridad ${top3Items.length + 1} de 3…`}
                  style={{ flex: 1, height: 30, fontSize: 12, padding: '0 9px', minWidth: 0 }}
                />
                <button type="button" className="btn-secondary" onClick={addTop3} style={{ height: 30, minHeight: 30, padding: '0 9px' }}>
                  <Plus size={13} />
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }

    // ─── 13D. RITMO SEMANAL (7 días vs meta diaria) ───
    if (id === 'progreso_semanal') {
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = subDays(ct, 6 - i);
        const key = format(d, 'yyyy-MM-dd');
        return { key, day: format(d, 'EEE', { locale: es }), minutes: Math.round((weeklyStudyTime[key] || 0) / 60) };
      });
      const total = days.reduce((sum, day) => sum + day.minutes, 0);
      const activeDays = days.filter(day => day.minutes > 0).length;
      const maximum = Math.max(1, ...days.map(day => day.minutes));
      const points = days.map((day, index) => [8 + 29 * index, 30 - 24 * day.minutes / maximum]);
      return (
        <section className="west-home-week-summary" aria-label="Ritmo semanal">
          <header><h2>Ritmo semanal</h2><small>{activeDays}/7 días activos</small></header>
          <div className="west-home-week-summary-main">
            <strong>{total} <small>min</small></strong>
            {h >= 2 && <svg viewBox="0 0 190 34" role="img" aria-label={days.map(day => `${day.day} ${day.minutes} minutos`).join(', ')}>
              <path d="M8 30H182" className="west-home-week-baseline" />
              <polyline points={points.map(point => point.join(',')).join(' ')} />
              {points.map(([x,y], index) => <circle key={days[index].key} cx={x} cy={y} r={index === 6 ? 2.8 : 1.5}><title>{days[index].day}, {days[index].minutes} min</title></circle>)}
            </svg>}
          </div>
          {h >= 2 && widgetPx >= 280 && <dl>{days.map(day => <div key={day.key}><dt>{day.day}</dt><dd>{day.minutes}m</dd></div>)}</dl>}
        </section>
      );
    }

    // ─── 13E. AGUA Y MOVIMIENTO (Registro rápido sincronizado con Hábitos) ───
    if (id === 'agua_ejercicio') {
      return (
        <section className="west-home-metrics" aria-label="Agua y movimiento">
          <span className="west-bento-label">Agua y movimiento</span>
          <div className="west-home-metrics-grid">
            {(['water', 'exercise'] as const).map(kind => {
              const metric = habitMetrics[kind];
              const habit = habits.find(item => !item.isArchived && item.metricKind === kind);
              const amount = habit?.amountOn?.[todayKey] || 0;
              const goal = Number(habit?.dailyGoal) > 0 ? habit!.dailyGoal! : metric.goal;
              const pct = Math.min(100, Math.round((amount / Math.max(1, goal)) * 100));
              const water = kind === 'water';
              return (
                <div key={kind} className="west-home-metric" data-kind={kind} data-complete={amount >= goal} style={{ '--metric-fill': `${pct}%` } as React.CSSProperties}>
                  <div className="west-home-metric-copy">
                    <span>{water ? <Droplets size={13} /> : <Dumbbell size={13} />}{metric.name}</span>
                    <small><strong>{amount.toLocaleString('es-PE')}</strong> / {goal} {metric.unit}</small>
                  </div>
                  <button type="button" className="unstyled-btn" onClick={() => recordHabitMetric(kind, todayKey, water ? 1 : 10)}
                    aria-label={water ? 'Registrar un vaso de agua' : 'Registrar diez minutos de ejercicio'}>
                    {water ? '+1 vaso' : '+10 min'}
                  </button>
                  <progress aria-label={`Meta de ${metric.name.toLowerCase()}`} max={goal} value={Math.min(amount, goal)} />
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (id === 'orden_rapida') {
      return (
        <button
          type="button"
          className="unstyled-btn"
          onClick={() => setQuickOrderOpen(true)}
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, flex: 1 }}>
            <span
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                background: 'color-mix(in srgb, var(--accent) 14%, var(--surface-2))',
                border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--line-soft))',
                color: 'var(--accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles size={17} />
            </span>
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <strong style={{ fontSize: 13.5, fontWeight: 640, color: 'var(--ink)' }}>Orden rápida</strong>
              <span style={{ fontSize: 11.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Habla o escribe para crear tareas, horario, flashcards o iniciar Pomodoro
              </span>
            </div>
          </div>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 11px',
              borderRadius: 999,
              background: 'var(--accent)',
              color: 'var(--accent-text, #fff)',
              fontSize: 11.5,
              fontWeight: 620,
              flexShrink: 0,
            }}
          >
            <Mic size={12.5} /> Abrir
          </span>
        </button>
      );
    }

    // ─── 14. NOTAS RECIENTES (Máximo 4 tarjetas equilibradas sin recortes verticales) ───
    const isShortNotes = h <= 2;
    const notesTwoCols = w >= 5 && h >= 3 && recentNotes.length >= 2;
    const notesVisibleCount = h <= 2 ? 2 : h === 3 ? (notesTwoCols ? 4 : 2) : 4;
    const visibleNotes = recentNotes.slice(0, notesVisibleCount);
    const hasLeadNote = notesTwoCols && visibleNotes.length === 3;
    return (
      <section className="west-home-notes" aria-label="Notas recientes">
        <div className="west-frame-card-head" style={{ flexShrink: 0 }}>
          <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <FileText size={11.5} style={{ color: 'var(--accent)' }} />
            NOTAS
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="unstyled-btn"
              title="Nueva nota"
              aria-label="Nueva nota"
              onClick={() => {
                setNavigateTo?.('notas');
                window.setTimeout(() => window.dispatchEvent(new Event('apheka:new-note')), 80);
              }}
              style={{
                width: 22,
                height: 22,
                borderRadius: 6,
                border: '1px solid var(--line)',
                background: 'var(--surface-1)',
                color: 'var(--ink-2)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Plus size={12} />
            </button>
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('notas')}>
              Ver todas <ArrowUpRight size={10.5} />
            </button>
          </div>
        </div>
        <div className="west-home-notes-grid" data-cols={notesTwoCols ? '2' : '1'} data-empty={visibleNotes.length === 0}>
          {visibleNotes.map((n, idx) => {
            const plain = stripNotePreview(n.content);
            const title = (n.title || '').trim() || plain.slice(0, 44) || 'Sin título';
            const excerpt = !isShortNotes && plain && plain !== title ? plain.slice(0, 120) : '';
            const tone = n.courseColor || 'var(--accent)';
            const isLead = hasLeadNote && idx === 0;
            return (
              <button
                key={n.id}
                type="button"
                className="west-home-note-card"
                data-lead={isLead || undefined}
                style={{ '--note-color': tone } as React.CSSProperties}
                onClick={() => {
                  try {
                    localStorage.setItem('owa_focused_note_id', n.id);
                    sessionStorage.setItem('apheka_open_note', n.id);
                  } catch { /* ignore */ }
                  setNavigateTo?.('notas');
                  window.dispatchEvent(new Event('apheka:open-note'));
                }}
              >
                <span className="west-home-note-head">
                  <span className="west-home-note-title">
                    <i className="west-home-note-dot" aria-hidden="true" />
                    <strong>{title}</strong>
                  </span>
                  <time>{timeAgo(n.updatedAt)}</time>
                </span>
                {!isShortNotes && (excerpt || n.course) && (
                  <p className="west-home-note-excerpt">
                    {excerpt || n.course}
                  </p>
                )}
                {h >= 4 && n.course && excerpt && (
                  <span className="west-home-note-course">{n.course}</span>
                )}
              </button>
            );
          })}
          {visibleNotes.length === 0 && (
            <div className="west-frame-empty-box" style={{ gridColumn: '1 / -1', flex: 1, minHeight: 42, padding: '6px 10px' }}>
              <span>Sin notas guardadas</span>
            </div>
          )}
        </div>
      </section>
    );
  };

  return (
    <div
      className={`page-container flex flex-col h-full overflow-y-auto custom-scroll ${editMode ? 'is-grid-editing' : ''}`}
      style={{ gap: gridGap, position: 'relative' }}
      onContextMenu={e => {
        e.preventDefault();
        setContextMenu({
          x: Math.min(e.clientX, window.innerWidth - 220),
          y: Math.min(e.clientY, window.innerHeight - 160),
        });
      }}
    >
      {hasMetricsPlugin && (
        <div className="bento-card" style={{ padding: '16px 18px' }}>
          <ErrorBoundary inline title="Informes y Calificación">
            <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>Cargando informes…</div>}>
              <FrameMetricsAndReportsPlugin />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {editMode && (
        <div
          className="west-grid-edit-dock"
          role="region"
          aria-label="Editor de cuadrícula de Inicio"
          onClick={e => e.stopPropagation()}
        >
          {dockPanel === 'blocks' && (
            <div className="west-grid-dock-popover" role="menu" aria-label="Añadir bloques">
              {disabledWidgets.length > 0 ? (
                disabledWidgets.map(dw => {
                  const meta = BENTO_WIDGET_CATALOG.find(c => c.id === dw.id);
                  return (
                    <button
                      key={dw.id}
                      type="button"
                      className="unstyled-btn west-grid-dock-pop-item"
                      onClick={() => {
                        toggleWidgetInEdit(dw.id);
                        if (disabledWidgets.length <= 1) setDockPanel(null);
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="west-grid-dock-pop-title">{meta?.title || dw.id}</div>
                        {meta?.description && <div className="west-grid-dock-pop-desc">{meta.description}</div>}
                      </div>
                      <Plus size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    </button>
                  );
                })
              ) : (
                <div style={{ padding: '10px 12px', fontSize: 11.5, color: 'var(--ink-3)', textAlign: 'center' }}>
                  Todos los bloques están visibles en Inicio
                </div>
              )}
            </div>
          )}

          {dockPanel === 'presets' && (
            <div className="west-grid-dock-popover" role="menu" aria-label="Diseños predefinidos" style={{ minWidth: 248 }}>
              {([
                { id: 'balanced', title: 'Predeterminado', desc: 'Equilibrio entre horario, clima, tareas y música' },
                { id: 'focus', title: 'Enfoque', desc: 'Máximo espacio para tareas y sesión actual' },
                { id: 'academic', title: 'Académico', desc: 'Horario, tareas, notas y próximos eventos' },
                { id: 'essential', title: 'Esencial', desc: 'Solo pomodoro, racha, clima, actividad y tareas' },
                { id: 'custom', title: 'Personalizado', desc: 'Tu distribución guardada a medida' },
              ] as { id: HomeLayoutMode; title: string; desc: string }[]).map(p => {
                const isActive = (bento.layoutMode || 'custom') === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="unstyled-btn west-grid-dock-pop-item"
                    style={
                      isActive
                        ? {
                            background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--accent) 34%, transparent)',
                          }
                        : undefined
                    }
                    onClick={() => {
                      commitBento(applyHomeLayoutMode(bento, p.id));
                      setDockPanel(null);
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="west-grid-dock-pop-title">{p.title}</div>
                      <div className="west-grid-dock-pop-desc">{p.desc}</div>
                    </div>
                    {isActive && <Check size={13.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          )}

          <span className="west-grid-dock-title">
            <Grid2X2 size={13.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>Editar</span>
          </span>
          <span className="west-grid-dock-sep" aria-hidden="true" />
          <button
            type="button"
            className={`unstyled-btn west-grid-dock-btn ${dockPanel === 'blocks' ? 'is-open' : ''}`}
            onClick={() => setDockPanel(prev => (prev === 'blocks' ? null : 'blocks'))}
            title="Añadir bloques a Inicio"
          >
            <Plus size={12.5} />
            <span>Bloques</span>
            {disabledWidgets.length > 0 && (
              <span className="west-grid-dock-badge">{disabledWidgets.length}</span>
            )}
          </button>
          <button
            type="button"
            className={`unstyled-btn west-grid-dock-btn ${dockPanel === 'presets' ? 'is-open' : ''}`}
            onClick={() => setDockPanel(prev => (prev === 'presets' ? null : 'presets'))}
            title="Elegir un diseño predefinido"
          >
            <SlidersHorizontal size={12} />
            <span>Diseños</span>
          </button>
          <button
            type="button"
            className="unstyled-btn west-grid-dock-btn"
            onClick={() => { compactAllWidgets(); setDockPanel(null); }}
            title="Compactar huecos vacíos hacia arriba"
          >
            <span>Compactar</span>
          </button>
          <button
            type="button"
            className="unstyled-btn west-grid-dock-btn"
            onClick={() => {
              commitBento(applyHomeLayoutMode(bento, 'balanced'));
              setDockPanel(null);
            }}
            title="Restablecer diseño predeterminado"
            aria-label="Restablecer diseño predeterminado"
            style={{ padding: '0 8px' }}
          >
            <RotateCcw size={12.5} />
          </button>
          <span className="west-grid-dock-sep" aria-hidden="true" />
          <button
            type="button"
            className="btn-primary"
            style={{ height: 30, padding: '0 14px', fontSize: 11.5, borderRadius: 999 }}
            onClick={() => { setDockPanel(null); setEditMode(false); }}
          >
            Listo
          </button>
        </div>
      )}

      <div
        ref={gridRef}
        data-cols={activeCols}
        className={`west-bento-grid ${editMode ? 'is-editing' : ''} ${dragState ? 'is-dragging' : ''}`}
        style={{
          gap: gridGap,
          gridTemplateColumns: `repeat(${activeCols}, minmax(0, 1fr))`,
          '--grid-gap': `${gridGap}px`,
          '--grid-row': `${GRID_ROW_HEIGHT}px`,
          '--grid-cols': activeCols,
        } as React.CSSProperties}
        onClick={() => { if (dockPanel) setDockPanel(null); }}
      >
        <div className={`west-grid-backdrop ${editMode ? 'is-editing' : ''}`} aria-hidden="true">
          {editMode && (
            <div
              className="west-grid-col-guides"
              style={{ gridTemplateColumns: `repeat(${activeCols}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: activeCols }).map((_, idx) => {
                const draggedRendered = dragState
                  ? renderedWidgets.find(rw => rw.id === dragState.id)
                  : null;
                const isColActive = Boolean(
                  draggedRendered &&
                  idx >= draggedRendered.x &&
                  idx < draggedRendered.x + draggedRendered.w
                );
                return (
                  <div
                    key={idx}
                    className={`west-grid-col-track ${isColActive ? 'is-active-track' : ''}`}
                  >
                    <span className="west-grid-col-num">{idx + 1}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {dragState && (() => {
          const ghostRect =
            activeCols === GRID_COLS
              ? dragState.target
              : renderedWidgets.find(rw => rw.id === dragState.id) || dragState.target;
          return (
            <div
              className="west-grid-drop-ghost"
              aria-hidden="true"
              style={{
                '--gx': ghostRect.x + 1,
                '--gy': ghostRect.y + 1,
                '--gw': ghostRect.w,
                '--gh': ghostRect.h,
              } as React.CSSProperties}
            >
              <span>
                {dragState.target.w}×{dragState.target.h}
              </span>
            </div>
          );
        })()}

        {renderedWidgets.map(widget => {
          const canonical = enabledWidgets.find(ew => ew.id === widget.id) || widget;
          const meta = BENTO_WIDGET_CATALOG.find(c => c.id === widget.id);
          const isBeingDragged = dragState?.id === widget.id;
          const cardVariant =
            widget.id === 'racha'
              ? 'is-racha-card'
              : widget.id === 'musica_reciente'
                ? 'is-music-card'
                : widget.id === 'clima_hora' && (widget.w >= 8 || (activeCols < GRID_COLS && widget.w >= activeCols))
                  ? 'is-weather-strip'
                  : widget.id === 'horario_tiempo_real'
                    ? 'is-schedule-strip'
                    : '';

          const isFullMusicCover = widget.id === 'musica_reciente' && (bento.musicWidgetStyle !== 'carrusel' || widget.h <= 2);

          return (
            <article
              key={widget.id}
              data-widget-id={widget.id}
              data-widget-w={widget.w}
              data-widget-h={widget.h}
              data-music-cover={isFullMusicCover || undefined}
              onPointerDown={editMode ? e => { if (dockPanel) setDockPanel(null); startWidgetDrag(e, canonical, 'move'); } : undefined}
              className={`bento-card west-bento-card ${cardVariant} ${editMode ? 'is-editable' : ''} ${isBeingDragged ? 'is-active-drag' : ''}`}
              style={{
                '--gx': widget.x + 1,
                '--gy': widget.y + 1,
                '--gw': widget.w,
                '--gh': widget.h,
              } as React.CSSProperties}
            >
              {editMode && enabledWidgets.length > 1 && (
                <button
                  type="button"
                  className="west-widget-corner-hide unstyled-btn"
                  aria-label={`Ocultar ${meta?.title || widget.id}`}
                  title={`Ocultar ${meta?.title || widget.id}`}
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    toggleWidgetInEdit(widget.id);
                  }}
                >
                  <X size={11.5} />
                </button>
              )}

              <div className="west-bento-inner">
                {(() => {
                  const colW = Math.max(40, (gridWidthPx - gridGap * (activeCols - 1)) / Math.max(1, activeCols));
                  const widgetPx = Math.round(colW * widget.w + gridGap * Math.max(0, widget.w - 1));
                  const effW = activeCols === GRID_COLS
                    ? widget.w
                    : Math.max(1, Math.min(12, Math.round(widgetPx / 96)));
                  return renderWidgetBody(widget.id, effW, widget.h, widgetPx);
                })()}
              </div>

              {editMode && (
                <>
                  <div
                    className="west-widget-edge-handle is-right"
                    aria-hidden="true"
                    title="Arrastra para ajustar ancho"
                    onPointerDown={e => startWidgetDrag(e, canonical, 'resize-x')}
                  />
                  <div
                    className="west-widget-edge-handle is-bottom"
                    aria-hidden="true"
                    title="Arrastra para ajustar alto"
                    onPointerDown={e => startWidgetDrag(e, canonical, 'resize-y')}
                  />
                  <button
                    type="button"
                    className="west-widget-resize-handle unstyled-btn"
                    aria-label={`Cambiar tamaño de ${meta?.title || widget.id}`}
                    title="Arrastra para redimensionar"
                    onPointerDown={e => startWidgetDrag(e, canonical, 'resize')}
                  >
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <path d="M9.5 3.5L3.5 9.5M9.5 7L7 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                </>
              )}
            </article>
          );
        })}
      </div>

      {contextMenu && (
        <div
          className="west-menu-surface west-home-context-menu"
          style={{
            position: 'fixed',
            top: contextMenu.y,
            left: contextMenu.x,
            zIndex: 9970,
          }}
          onPointerDown={e => e.stopPropagation()}
        >
          <button
            type="button"
            className="west-menu-item"
            onClick={() => {
              setEditMode(v => !v);
              setContextMenu(null);
            }}
          >
            <span>{editMode ? 'Salir de edición' : 'Personalizar cuadrícula'}</span>
            <Grid2X2 size={13} />
          </button>
          <div className="west-menu-sep" />
          <button
            type="button"
            className="west-menu-item"
            onClick={() => {
              commitBento(applyHomeLayoutMode(bento, 'balanced'));
              setContextMenu(null);
            }}
          >
            <span>Restablecer cuadrícula</span>
            <RotateCcw size={12.5} />
          </button>
        </div>
      )}
      {quickOrderOpen && (
        <VoiceActionAgentModal
          mode="quick_order"
          onClose={() => setQuickOrderOpen(false)}
        />
      )}
    </div>
  );
}

