import { homeSnapshot, sameHomeSnapshot } from '../../lib/viewSnapshots';
import { useAppSelector, useAppSlice } from '../../store/AppContext';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { get as idbGet } from 'idb-keyval';
import LiveClock from '../ui/LiveClock';
import { calculateStreak, getGoalForDay } from '../../lib/studyStreak';
import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import {
  Music, FileText, Target, Star, X, Timer, CheckSquare,
  Sun, Cloud, CloudRain, CloudSnow, CloudLightning,
  Wind, MapPin, CalendarClock, Play, Pause, SkipBack, SkipForward,
  ArrowUpRight, Check, Droplets, Plus, Clock, TrendingUp,
  Grid2X2, RotateCcw, BookOpen, CheckCircle2, Zap, Send,
  SlidersHorizontal, Calendar, Flame,
} from 'lucide-react';
import { format, subDays, subWeeks, addDays, addWeeks, startOfWeek, parseISO } from 'date-fns';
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
  saveScheduleStore,
  type ScheduleStoreState,
} from '../../lib/scheduleProfiles';
import {
  BENTO_WIDGET_CATALOG,
  DEFAULT_HOME_BENTO,
  GRID_COLS,
  GRID_ROW_HEIGHT,
  HOME_GRID_EDIT_EVENT,
  HOME_WIDGETS_EVENT,
  HOME_WIDGETS_STORAGE_KEY,
  WEATHER_CITIES,
  applyHomeLayoutMode,
  compactGridLayout,
  createPresetBento,
  findFirstFreeSlot,
  getWidgetConstraints,
  hydrateHomeBentoFromBackup,
  loadHomeBento,
  projectLayoutToColumns,
  resolveGridLayout,
  resolveTimezoneFallbackCity,
  saveHomeBento,
  sortWidgetsByGrid,
  type BentoWidgetId,
  type BentoWidgetItem,
  type DailyGoalWidgetStyle,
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
  wind: number | null;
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

function weatherCondition(code: number): { label: string; Icon: React.ComponentType<any>; color: string; bg: string } {
  if (code === 0) return { label: 'Despejado', Icon: Sun, color: 'var(--ink)', bg: 'var(--surface-2)' };
  if (code >= 1 && code <= 2) return { label: 'Parcialmente nublado', Icon: Cloud, color: 'var(--ink-2)', bg: 'var(--surface-2)' };
  if (code === 3) return { label: 'Nublado', Icon: Cloud, color: 'var(--ink-2)', bg: 'var(--surface-2)' };
  if (code === 45 || code === 48) return { label: 'Neblina', Icon: Wind, color: 'var(--ink-2)', bg: 'var(--surface-2)' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Lluvia', Icon: CloudRain, color: 'var(--accent)', bg: 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Nieve', Icon: CloudSnow, color: 'var(--accent)', bg: 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))' };
  if (code >= 95) return { label: 'Tormenta', Icon: CloudLightning, color: 'var(--accent)', bg: 'color-mix(in srgb, var(--accent) 12%, var(--surface-1))' };
  return { label: 'Nublado', Icon: Cloud, color: 'var(--ink-2)', bg: 'var(--surface-2)' };
}

function formatCityTime(date: Date, timeZone?: string): string {
  try {
    if (timeZone) {
      return new Intl.DateTimeFormat('es', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone,
      }).format(date);
    }
  } catch { /* fallback */ }
  return format(date, 'HH:mm');
}

/**
 * Progressive liquid-wave flame icon: animated rising liquid fills strictly inside the flame silhouette
 * from bottom (0%) to top (100%) according to daily study goal and active streak.
 */
const DynamicFillFlame = React.memo(function DynamicFillFlame({
  fillPct,
  size = 24,
  active = false,
  streak = 0,
}: {
  fillPct: number;
  size?: number;
  active?: boolean;
  streak?: number;
}) {
  const uid = React.useId().replace(/:/g, '');
  const rawPct = Math.max(0, Math.min(100, Number.isFinite(fillPct) ? fillPct : 0));
  const visualPct =
    rawPct >= 100
      ? 100
      : rawPct > 0
        ? Math.max(26, Math.min(96, rawPct))
        : streak > 0 || active
          ? 38
          : 24;

  // Flame body spans y=2..22 in 24×24 viewBox (20px height).
  const surfaceY = 22 - (visualPct / 100) * 20.5;
  const flamePath = 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z';
  const isWarm = rawPct > 0 || streak > 0 || active;
  const strokeColor = rawPct >= 100 ? '#EA580C' : isWarm ? '#F97316' : '#FB923C';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-fill-pct={rawPct}
      data-visual-pct={visualPct}
      className={`west-racha-flame-svg ${rawPct >= 100 ? 'is-complete' : ''} ${isWarm ? 'is-warm' : ''}`}
      style={{
        display: 'block',
        flexShrink: 0,
        overflow: 'visible',
        filter: isWarm ? 'drop-shadow(0 2px 6px rgba(249, 115, 22, 0.34))' : 'none',
      }}
    >
      <defs>
        <clipPath id={`flame-clip-${uid}`}>
          <path d={flamePath} />
        </clipPath>
        <linearGradient id={`flame-grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FACC15" />
          <stop offset="48%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>
      {/* Subtle tinted silhouette track */}
      <path
        d={flamePath}
        fill="color-mix(in srgb, #F97316 14%, transparent)"
      />
      {/* Vivid rising liquid level clipped strictly inside the flame icon */}
      <g clipPath={`url(#flame-clip-${uid})`}>
        <g
          className="west-racha-liquid-level"
          style={{
            transform: `translateY(${surfaceY.toFixed(2)}px)`,
            transition: 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <path
            className="west-racha-wave-back"
            d="M -24 0.4 Q -18 -1.2 -12 0.4 T 0 0.4 T 12 0.4 T 24 0.4 T 36 0.4 T 48 0.4 L 48 26 L -24 26 Z"
            fill="#FDBA74"
            fillOpacity={0.62}
          />
          <path
            className="west-racha-wave-front"
            d="M -24 0 Q -18 1.3 -12 0 T 0 0 T 12 0 T 24 0 T 36 0 T 48 0 L 48 26 L -24 26 Z"
            fill={`url(#flame-grad-${uid})`}
            fillOpacity={0.98}
          />
        </g>
      </g>
      {/* Crisp colored flame outline */}
      <path
        d={flamePath}
        stroke={strokeColor}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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
  dailyStudyTime,
  dailyGoalMinutes,
  pomodoroSeconds,
  w,
  h,
}: {
  setNavigateTo?: (v: any) => void;
  dailyStudyTime: number;
  dailyGoalMinutes: number;
  pomodoroSeconds: number;
  w: number;
  h: number;
}) {
  const { isTimerActive, sessionTime, sessionType, isRest, setIsTimerActive } = useAppSlice([
    'isTimerActive',
    'sessionTime',
    'sessionType',
    'isRest',
    'setIsTimerActive',
  ]);
  const totalSec = Math.max(60, pomodoroSeconds || 1500);
  const displaySec = sessionType === 'pomodoro' && !isRest
    ? Math.max(0, totalSec - sessionTime)
    : sessionTime;
  const progressRatio = sessionType === 'pomodoro' && !isRest
    ? Math.min(1, Math.max(0, sessionTime / totalSec))
    : isTimerActive
      ? ((sessionTime % 60) / 60)
      : 0;
  const mins = Math.floor(displaySec / 60);
  const secs = displaySec % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const doneM = Math.floor(Math.max(0, dailyStudyTime) / 60);
  const isCompactH = h <= 2;
  const isVeryNarrow = w <= 3;

  const ringSize = isCompactH ? 66 : 86;
  const strokeW = isCompactH ? 3 : 3.5;
  const r = (ringSize - strokeW * 2) / 2;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - progressRatio);
  const modeLabel = isRest ? 'Descanso' : sessionType === 'chrono' ? 'Cronómetro' : 'Pomodoro';

  return (
    <div
      className="west-frame-pomodoro is-circular"
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: isCompactH ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: isCompactH ? 'space-between' : 'center',
        gap: isCompactH ? 12 : 10,
        padding: isCompactH ? '10px 14px' : '14px 16px',
        position: 'relative',
      }}
    >
      {/* Circular minimal ring */}
      <div
        style={{
          position: 'relative',
          width: ringSize,
          height: ringSize,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          width={ringSize}
          height={ringSize}
          viewBox={`0 0 ${ringSize} ${ringSize}`}
          style={{ transform: 'rotate(-90deg)', display: 'block' }}
          aria-hidden="true"
        >
          <circle
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={r}
            fill="none"
            stroke="var(--line)"
            strokeWidth={strokeW}
          />
          <circle
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={r}
            fill="none"
            stroke={isTimerActive ? 'var(--accent)' : 'var(--ink-2)'}
            strokeWidth={strokeW}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 450ms ease, stroke 200ms ease' }}
          />
        </svg>
        <span
          style={{
            position: 'absolute',
            fontFamily: 'var(--font-mono)',
            fontSize: isCompactH ? 13.5 : 17,
            fontWeight: 650,
            letterSpacing: '-0.02em',
            color: 'var(--ink)',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1,
          }}
        >
          {formatted}
        </span>
      </div>

      {/* Info & Controls */}
      <div
        style={{
          flex: isCompactH ? 1 : undefined,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: isCompactH ? 'flex-start' : 'center',
          gap: isCompactH ? 5 : 6,
          textAlign: isCompactH ? 'left' : 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', justifyContent: isCompactH ? 'space-between' : 'center' }}>
          <span
            className="west-bento-label"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, letterSpacing: '0.07em' }}
          >
            {isTimerActive && <span className="west-pomo-live-dot" aria-hidden="true" />}
            {modeLabel}
          </span>
          {!isVeryNarrow && (
            <button
              type="button"
              className="unstyled-btn west-bento-link"
              onClick={() => setNavigateTo?.('estudio')}
              title="Abrir Estudio"
              style={{ fontSize: 10.5 }}
            >
              Estudio <ArrowUpRight size={10.5} />
            </button>
          )}
        </div>

        <span style={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
          Hoy {doneM}m / {dailyGoalMinutes}m
        </span>

        <button
          type="button"
          className={`west-frame-pomo-pill unstyled-btn ${isTimerActive ? 'is-active' : ''}`}
          style={{
            height: 26,
            padding: '0 12px',
            fontSize: 11.5,
            marginTop: 1,
          }}
          onClick={() => setIsTimerActive(!isTimerActive)}
        >
          {isTimerActive ? <Pause size={11.5} /> : <Play size={11.5} fill="currentColor" />}
          <span>{isTimerActive ? 'Pausar' : 'Iniciar'}</span>
        </button>
      </div>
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
  const { currentTrackId, isPlayingMusic, playTrack, toggleMusicPlayback } = useAppSlice([
    'currentTrackId',
    'isPlayingMusic',
    'playTrack',
    'toggleMusicPlayback',
  ]);

  const effectivePool = allTracks;

  const displayTracks = useMemo(() => {
    const out: any[] = [];
    const seen = new Set<string>();
    const byId = new Map(effectivePool.map(t => [t.id, t]));
    const pushTrack = (t: any) => {
      if (!t || !t.id || seen.has(t.id)) return;
      seen.add(t.id);
      out.push({ ...t, title: cleanDisplayTitle(t.title, 'Pista') });
    };
    const activeId =
      currentTrackId ||
      (() => { try { return localStorage.getItem('owa_current_track_id') || ''; } catch { return ''; } })();
    if (activeId) {
      const cur = byId.get(activeId);
      if (cur) pushTrack(cur);
    }
    for (const t of recentTracks) pushTrack(t);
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
  }, [currentTrackId, effectivePool, recentTracks]);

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
    const colCount = w <= 3 ? 2 : w <= 5 ? 3 : 4;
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
              const thumb = resolveTrackThumb(track);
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
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center', display: 'block' }}
                          onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                        />
                      ) : (
                        <Music size={isShortCards ? 17 : 20} strokeWidth={1.6} style={{ color: 'var(--ink-3)', opacity: 0.7 }} />
                      )}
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

  // ── Style 3: Compacto / Atmospheric Mini-Player (used at h <= 2 or compacto mode) ──
  if (styleMode === 'compacto' || (styleMode === 'carrusel' && h <= 2)) {
    return (
      <div
        className="west-frame-music-card"
        style={{
          height: '100%',
          padding: '13px 16px',
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        {coverSrc ? (
          <img
            key={`bg:${featured?.id || 'none'}:${coverSrc}`}
            src={coverSrc}
            alt=""
            aria-hidden="true"
            className="west-frame-music-backdrop"
            style={{ opacity: 0.22, filter: 'blur(14px) saturate(1.05)', transform: 'scale(1.12)' }}
            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        ) : (
          <div className="west-frame-music-nebula" aria-hidden="true" />
        )}
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
          <div
            onClick={() => setNavigateTo?.('musica')}
            style={{
              width: 46,
              height: 46,
              borderRadius: 10,
              overflow: 'hidden',
              background: 'var(--surface-2)',
              border: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              cursor: 'pointer',
            }}
          >
            {coverSrc ? (
              <img
                key={`art:${featured?.id || 'none'}:${coverSrc}`}
                src={coverSrc}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <Music size={18} strokeWidth={1.65} style={{ color: 'var(--ink-3)' }} />
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="west-frame-music-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {isPlayingFeatured && (
                <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} />
              )}
              {isPlayingFeatured ? 'Sonando ahora' : 'Música'}
            </span>
            <button
              type="button"
              className="unstyled-btn west-frame-music-title"
              style={{ fontSize: 13.5, fontWeight: 620 }}
              onClick={() => setNavigateTo?.('musica')}
              title={featured ? featured.title : 'Abrir música'}
            >
              {featured ? featured.title : 'Tu música'}
            </button>
            <span className="west-frame-music-sub" style={{ fontSize: 11.5 }}>
              {featured ? (featured.artist || `${allTracks.length} canciones`) : 'Explora tu biblioteca'}
            </span>
          </div>
        </div>
        <div style={{ position: 'relative', zIndex: 2, display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {w >= 5 && displayTracks.length > 1 && (
            <button
              type="button"
              className="unstyled-btn west-frame-music-nav"
              aria-label="Canción anterior"
              title="Anterior"
              onClick={() => {
                const idx = featured ? displayTracks.findIndex(t => t.id === featured.id) : 0;
                const prev = displayTracks[(idx - 1 + displayTracks.length) % displayTracks.length];
                if (prev) playTrack?.(prev.id);
              }}
            >
              <SkipBack size={13} />
            </button>
          )}
          <button
            type="button"
            className="unstyled-btn west-frame-music-play"
            style={{
              width: 36,
              height: 36,
              background: isPlayingFeatured ? 'var(--accent)' : undefined,
              color: isPlayingFeatured ? 'var(--accent-text, var(--canvas))' : undefined,
              borderColor: isPlayingFeatured ? 'var(--accent)' : undefined,
            }}
            aria-label={featured ? (isPlayingFeatured ? `Pausar ${featured.title}` : `Reproducir ${featured.title}`) : 'Abrir música'}
            onClick={() => handleToggleTrack(featured)}
          >
            {featured ? (
              isPlayingFeatured ? <Pause size={14} /> : <Play size={14} fill="currentColor" style={{ marginLeft: 1.5 }} />
            ) : (
              <Music size={14} />
            )}
          </button>
          {w >= 5 && displayTracks.length > 1 && (
            <button
              type="button"
              className="unstyled-btn west-frame-music-nav"
              aria-label="Siguiente canción"
              title="Siguiente"
              onClick={() => {
                const idx = featured ? displayTracks.findIndex(t => t.id === featured.id) : 0;
                const next = displayTracks[(idx + 1) % displayTracks.length];
                if (next) playTrack?.(next.id);
              }}
            >
              <SkipForward size={13} />
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Style 2: Reproductor ──
  const isCompact = w <= 3 || h <= 2;
  const showThumb = !!coverSrc && w >= 4 && h >= 3;

  return (
    <div className="west-frame-music-card" style={{ padding: isCompact ? '12px 14px' : '16px 18px', justifyContent: h >= 4 ? 'space-between' : 'center' }}>
      {coverSrc ? (
        <img
          src={coverSrc}
          alt=""
          aria-hidden="true"
          className="west-frame-music-backdrop"
          onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
        />
      ) : null}

      <div className="west-frame-music-content" style={{ gap: isCompact ? 10 : 12 }}>
        {showThumb && (
          <div
            onClick={() => setNavigateTo?.('musica')}
            style={{
              width: 46,
              height: 46,
              borderRadius: 9,
              overflow: 'hidden',
              border: '1px solid var(--line-strong)',
              flexShrink: 0,
              cursor: 'pointer',
              background: 'var(--surface-1)',
            }}
          >
            <img src={coverSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </div>
        )}

        <div className="west-frame-music-copy">
          <span className="west-frame-music-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {isPlayingFeatured && (
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} />
            )}
            {isPlayingFeatured ? 'Sonando ahora' : featured ? 'Música reciente' : 'Tu música'}
          </span>
          {featured ? (
            <>
              <button
                type="button"
                className="unstyled-btn west-frame-music-title"
                style={{ fontSize: isCompact ? 14 : 15.5 }}
                onClick={() => setNavigateTo?.('musica')}
                title={featured.title}
              >
                {featured.title}
              </button>
              <span className="west-frame-music-sub">
                {featured.artist || `${allTracks.length} pistas`}
              </span>
            </>
          ) : (
            <>
              <button
                type="button"
                className="unstyled-btn west-frame-music-title"
                style={{ fontSize: isCompact ? 14 : 15.5 }}
                onClick={() => setNavigateTo?.('musica')}
              >
                Concentración
              </button>
              <span className="west-frame-music-sub">Sin reproducciones recientes</span>
            </>
          )}
        </div>

        <button
          type="button"
          className="unstyled-btn west-frame-music-play"
          style={{ width: isCompact ? 32 : 36, height: isCompact ? 32 : 36 }}
          aria-label={
            featured
              ? isPlayingFeatured
                ? `Pausar ${featured.title}`
                : `Reproducir ${featured.title}`
              : 'Abrir música'
          }
          title={featured ? (isPlayingFeatured ? 'Pausar' : 'Reproducir') : 'Abrir música'}
          onClick={() => handleToggleTrack(featured)}
        >
          {featured ? (
            isPlayingFeatured ? <Pause size={isCompact ? 13.5 : 15} /> : <Play size={isCompact ? 13.5 : 15} fill="currentColor" style={{ marginLeft: 1 }} />
          ) : (
            <Music size={isCompact ? 13.5 : 15} />
          )}
        </button>
      </div>

      {((w >= 5 && h >= 3) || h >= 4) && displayTracks.length > 1 && (
        <div className="west-frame-music-extra">
          {displayTracks.slice(1, w >= 8 ? 4 : w >= 5 ? 3 : 2).map(track => (
            <button
              key={track.id}
              type="button"
              className="unstyled-btn west-frame-music-pill"
              onClick={() => playTrack?.(track.id)}
              title={`Reproducir ${track.title}`}
            >
              <Play size={10} fill="currentColor" />
              <span>{track.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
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

  const { updateTask, habits = [], updateHabit, addNote } = useAppSlice([
    'updateTask',
    'habits',
    'updateHabit',
    'addNote',
  ]);
  const [quickNoteText, setQuickNoteText] = useState('');
  const [quickNoteSaved, setQuickNoteSaved] = useState(false);
  const [dockPanel, setDockPanel] = useState<'blocks' | 'presets' | null>(null);

  const [ct, setCt] = useState(() => new Date());
  const [goalEvent, setGoalEvent] = useState<GoalEvent | null>(() => loadGoalEvent());
  const [upcomingEvents, setUpcomingEvents] = useState<GoalEvent[]>([]);
  const [todayPlannerEvents, setTodayPlannerEvents] = useState<GoalEvent[]>([]);
  const [bento, setBento] = useState<HomeBentoConfig>(loadHomeBento);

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
    if (bento.weatherCityId !== 'auto') return;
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
      const providers: Array<() => Promise<WeatherCityPreset | null>> = [
        async () => {
          const r = await fetch('https://ipwho.is/', { signal: ctrl.signal });
          if (!r.ok) return null;
          const j = await r.json();
          if (j?.success === false) return null;
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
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
          const r = await fetch('https://ipapi.co/json/', { signal: ctrl.signal });
          if (!r.ok) return null;
          const j = await r.json();
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
          return {
            id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
            name: String(j?.city || j?.region || '').trim() || resolveTimezoneFallbackCity().name,
            country: String(j?.country_code || '').trim(),
            lat,
            lon,
            timezone: String(j?.timezone || '').trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          };
        },
        async () => {
          const r = await fetch('https://get.geojs.io/v1/ip/geo.json', { signal: ctrl.signal });
          if (!r.ok) return null;
          const j = await r.json();
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
          return {
            id: `auto_${Math.round(lat * 100)}_${Math.round(lon * 100)}`,
            name: String(j?.city || '').trim() || resolveTimezoneFallbackCity().name,
            country: String(j?.country_code || '').trim(),
            lat,
            lon,
            timezone: String(j?.timezone || '').trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          };
        },
      ];

      for (const attempt of providers) {
        if (!alive) return null;
        try {
          const result = await attempt();
          if (result) return result;
        } catch {
          // Try next geolocation provider
        }
      }
      return null;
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
  }, [bento.weatherCityId]);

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

  const [weather, setWeather] = useState<WeatherData>({
    temp: null,
    apparent: null,
    humidity: null,
    code: 1,
    wind: null,
    hourly: [],
    daily: [],
    offline: false,
  });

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
  useEffect(() => {
    let alive = true;
    const cacheKey = `west_weather_v4_${weatherUnit}_${activeCity.id}_${activeCity.lat.toFixed(2)}_${activeCity.lon.toFixed(2)}`;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
        setWeather(cached.data);
        return;
      }
    } catch { /* ignore */ }

    const unitParam = weatherUnit === 'F' ? '&temperature_unit=fahrenheit' : '';
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${activeCity.lat}&longitude=${activeCity.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=6&timezone=auto${unitParam}`;
    fetch(url)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(json => {
        if (!alive || !json?.current) return;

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

        const data: WeatherData = {
          temp: Math.round(Number(json.current.temperature_2m)),
          apparent: Math.round(Number(json.current.apparent_temperature)),
          humidity: json.current.relative_humidity_2m !== undefined ? Math.round(Number(json.current.relative_humidity_2m)) : null,
          code: Number(json.current.weather_code ?? 1),
          wind: Math.round(Number(json.current.wind_speed_10m ?? 0)),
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
        if (!alive) return;
        setWeather(prev => ({ ...prev, offline: true }));
      });
    return () => {
      alive = false;
    };
  }, [activeCity.id, activeCity.lat, activeCity.lon, weatherUnit]);

  useEffect(() => {
    let alive = true;
    let request = 0;
    const refresh = async () => {
      const token = ++request;
      try {
        const { events } = await loadPlanner();
        if (!alive || token !== request) return;
        const sessions = (plannedSessions || []).map(s => mapSessionToGoal(s, courses)).filter(Boolean) as GoalEvent[];
        const all = [...events, ...sessions];
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const todayOcc = all
          .map(e => nextOccurrence(e))
          .filter((e): e is any => Boolean(e && e.date === todayStr))
          .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
        setTodayPlannerEvents(todayOcc);

        const selection = readFeatured();
        const upcoming = all.filter(e => e.id !== selection.id).map(e => nextOccurrence(e)).filter(Boolean) as GoalEvent[];
        const sorted = upcoming
          .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || ''))
          .slice(0, 5);
        setUpcomingEvents(old => (JSON.stringify(old) === JSON.stringify(sorted) ? old : sorted));
        const source = all.find(e => e.id === selection.id) || selection.event;
        const chosen = selection.id && source ? ((nextOccurrence(source) || source) as GoalEvent) : null;
        setGoalEvent(old => (JSON.stringify(old) === JSON.stringify(chosen) ? old : chosen));
      } catch { /* preserve last displayed */ }
    };
    void hydrateFeatured().then(refresh);
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 60000);
    window.addEventListener(FEATURED_CHANGED, refresh);
    window.addEventListener(PLANNER_CHANGED, refresh);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener(FEATURED_CHANGED, refresh);
      window.removeEventListener(PLANNER_CHANGED, refresh);
    };
  }, [plannedSessions, courses]);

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
    [weeklyStudyTime, settings?.dailyGoal, settings?.dailyGoalHistory, settings?.initialDailyGoal, format(ct, 'yyyy-MM-dd')]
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

  // Current week 7-day study rhythm (Mon..Sun)
  const weeklyRhythm = useMemo(() => {
    const mon = startOfWeek(ct, { weekStartsOn: 1 });
    const labels = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
    const days = labels.map((lbl, i) => {
      const d = addDays(mon, i);
      const str = format(d, 'yyyy-MM-dd');
      const sec = weeklyStudyTime[str] || 0;
      const mins = Math.round(sec / 60);
      return { lbl, str, sec, mins, isToday: str === format(ct, 'yyyy-MM-dd') };
    });
    const totalSec = days.reduce((sum, d) => sum + d.sec, 0);
    const activeDays = days.filter(d => d.sec > 0).length;
    const weeklyGoalMin = (settings?.dailyGoal ?? 240) * 7;
    const weekPct = weeklyGoalMin > 0 ? Math.min(999, Math.round(((totalSec / 60) / weeklyGoalMin) * 100)) : 0;
    const weekRange = `${format(mon, "d 'de' MMMM", { locale: es })} — ${format(addDays(mon, 6), "d 'de' MMMM", { locale: es })}`;
    return { days, totalSec, activeDays, weeklyGoalMin, weekPct, weekRange };
  }, [weeklyStudyTime, settings?.dailyGoal, ct]);

  const activeTasks = useMemo(() => tasks.filter(t => t.status !== 'completado'), [tasks]);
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
  const scheduleTimeline = useMemo(() => {
    const profile =
      scheduleStore.profiles.find(p => p.id === scheduleStore.activeProfileId) ||
      scheduleStore.profiles[0];
    const dayIdx = ct.getDay() === 0 ? 6 : ct.getDay() - 1;
    const nowMin = ct.getHours() * 60 + ct.getMinutes();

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
      courseName?: string;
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
          color: blk.color || linkedCourse?.color || 'var(--accent)',
          sub: blk.room || linkedCourse?.name || profile?.name || 'Horario semanal',
          coverImage: blk.coverImage,
          courseName: linkedCourse?.name,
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
    const currentIdx = slots.findIndex(s => nowMin >= s.startMin && nowMin < s.endMin);
    const nextIdx = slots.findIndex(s => s.startMin > nowMin);
    const current = currentIdx >= 0 ? slots[currentIdx] : null;
    const next = nextIdx >= 0 ? slots[nextIdx] : null;

    // Context window of up to 4 cards (previous + current/next + upcoming)
    let windowSlots = slots.slice(0, 4);
    if (slots.length > 4) {
      const anchor = currentIdx >= 0 ? currentIdx : nextIdx >= 0 ? nextIdx : slots.length - 1;
      const startSlice = Math.max(0, Math.min(slots.length - 4, anchor - 1));
      windowSlots = slots.slice(startSlice, startSlice + 4);
    }

    const freeTemp = resolveFreeTimeTemporality(profile, ct);
    return { slots, windowSlots, current, next, nowMin, activeProfile: profile, freeTemp };
  }, [ct, todayPlannerEvents, scheduleStore, courses]);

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

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = (width: number) => {
      if (!Number.isFinite(width) || width <= 0) return;
      const cols = width >= 840 ? 12 : width >= 500 ? 6 : 2;
      setActiveCols(prev => (prev === cols ? prev : cols));
    };
    measure(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') {
      const onWin = () => measure(el.getBoundingClientRect().width);
      window.addEventListener('resize', onWin);
      return () => window.removeEventListener('resize', onWin);
    }
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width ?? el.getBoundingClientRect().width;
      measure(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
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
      setEditMode(prev => (typeof detail?.force === 'boolean' ? detail.force : !prev));
      setContextMenu(null);
    };
    window.addEventListener(HOME_GRID_EDIT_EVENT, onToggle);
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
      const cols = Math.max(2, activeColsRef.current || GRID_COLS);
      const colScale = GRID_COLS / cols;
      const curGX = rect ? clientX - rect.left : clientX;
      const curGY = rect ? clientY - rect.top : clientY;
      const colWidth = Math.max(24, (totalWidth - gridGap * (cols - 1)) / cols);
      const colStep = colWidth + gridGap;
      const rowStep = GRID_ROW_HEIGHT + gridGap;
      const dColsVisual = Math.round((curGX - startGX) / colStep);
      const dCols = Math.round(dColsVisual * colScale);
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
      const nextH = mode === 'resize-x'
        ? orig.h
        : Math.max(limits.minH, Math.min(limits.maxH, orig.h + dRows));
      return {
        x: orig.x,
        y: orig.y,
        w: nextW,
        h: nextH,
      };
    };

    const onMove = (ev: PointerEvent) => {
      // Gentle auto-scroll when dragging near viewport top/bottom edges
      const scroller = gridRef.current?.closest('.page-container') as HTMLElement | null;
      if (scroller) {
        const sRect = scroller.getBoundingClientRect();
        if (ev.clientY > sRect.bottom - 48) {
          scroller.scrollTop += 14;
        } else if (ev.clientY < sRect.top + 48) {
          scroller.scrollTop -= 14;
        }
      }

      const nextTarget = computeTarget(ev.clientX, ev.clientY);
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

    const onUp = () => {
      const finalTarget = latestTargetRef.current || dragState.target;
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
      latestTargetRef.current = null;
      setDragState(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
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
  const renderedWidgets = useMemo(
    () => (activeCols === GRID_COLS ? enabledWidgets : projectLayoutToColumns(enabledWidgets, activeCols)),
    [enabledWidgets, activeCols]
  );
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
    const enabledCount = current.widgets.filter(w => w.enabled).length;
    const cur = current.widgets.find(w => w.id === id);
    if (!cur) return;
    if (cur.enabled && enabledCount <= 1) return;
    const meta = BENTO_WIDGET_CATALOG.find(c => c.id === id);
    let next = current.widgets.map(w => {
      if (w.id !== id) return w;
      if (w.enabled) return { ...w, enabled: false };
      const tw = w.w || meta?.defaultRect.w || 4;
      const th = w.h || meta?.defaultRect.h || 3;
      const slot = findFirstFreeSlot(current.widgets.filter(x => x.enabled), tw, th);
      return { ...w, enabled: true, x: slot.x, y: slot.y, w: tw, h: th };
    });
    next = resolveGridLayout(next, !cur.enabled ? id : undefined);
    commitBento({
      ...current,
      widgets: next,
      layoutMode: 'custom',
      customWidgets: next.map(item => ({ ...item })),
    });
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

  const renderWidgetBody = (id: BentoWidgetId, w: number, h: number) => {
    const maxTaskItems = h <= 3 ? 2 : h <= 4 ? 3 : h <= 6 ? 4 : Math.min(8, h - 1);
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
      const { slots, nowMin, freeTemp } = scheduleTimeline;
      const nowLabel = format(ct, 'HH:mm');
      const maxSlots = w <= 5 ? 1 : w <= 7 ? 2 : w <= 9 ? 3 : 4;
      const currentIdx = slots.findIndex(s => nowMin >= s.startMin && nowMin < s.endMin);
      const nextIdx = slots.findIndex(s => s.startMin > nowMin);
      const anchor = currentIdx >= 0 ? currentIdx : nextIdx >= 0 ? nextIdx : Math.max(0, slots.length - 1);
      const visibleSlots = (() => {
        if (slots.length <= maxSlots) return slots;
        const leftPad = maxSlots >= 3 ? 1 : 0;
        const start = Math.max(0, Math.min(slots.length - maxSlots, anchor - leftPad));
        return slots.slice(start, start + maxSlots);
      })();
      const isShort = h <= 2;

      return (
        <div className={`west-frame-schedule ${isShort ? 'is-short' : ''}`}>
          <div className="west-frame-schedule-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flexWrap: 'wrap' }}>
              <h2 className="west-frame-section-h2" style={isShort ? { fontSize: 14.5 } : undefined}>Horario</h2>
              {w >= 6 && !isShort && (
                <span className="west-frame-schedule-day">
                  {(() => {
                    const s = format(ct, "EEEE, d 'de' MMMM", { locale: es });
                    return s.charAt(0).toUpperCase() + s.slice(1);
                  })()}
                </span>
              )}
              {scheduleStore.profiles.length > 1 && (
                scheduleStore.profiles.length > 4 ? (
                  <select
                    aria-label="Seleccionar horario activo"
                    value={scheduleStore.activeProfileId}
                    onChange={e => {
                      const next = { ...scheduleStore, activeProfileId: e.target.value };
                      setScheduleStore(next);
                      saveScheduleStore(next);
                    }}
                    style={{
                      height: 24,
                      padding: '0 8px',
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 560,
                      border: '1px solid var(--line)',
                      background: 'var(--surface-1)',
                      color: 'var(--ink)',
                      cursor: 'pointer',
                    }}
                  >
                    {scheduleStore.profiles.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                ) : (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {scheduleStore.profiles.map(p => {
                      const active = p.id === scheduleStore.activeProfileId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className="unstyled-btn"
                          onClick={() => {
                            const next = { ...scheduleStore, activeProfileId: p.id };
                            setScheduleStore(next);
                            saveScheduleStore(next);
                          }}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 10.5,
                            fontWeight: active ? 620 : 500,
                            border: active ? '1px solid var(--accent)' : '1px solid var(--line-soft)',
                            background: active ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--surface-1)',
                            color: active ? 'var(--ink)' : 'var(--ink-3)',
                            cursor: 'pointer',
                          }}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                )
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
              <button
                type="button"
                className="west-frame-pill-btn unstyled-btn"
                onClick={() => window.dispatchEvent(new Event('apheka:toggle-schedule-preview'))}
              >
                <CalendarClock size={12.5} />
                <span>{w <= 5 || isShort ? 'Horario' : 'Ver horario'}</span>
              </button>
            </div>
          </div>

          {visibleSlots.length > 0 ? (
            <div className="west-frame-timeline-track">
              {visibleSlots.map(slot => {
                const isLive = nowMin >= slot.startMin && nowMin < slot.endMin;
                const isPast = nowMin >= slot.endMin;
                const isNext = !isLive && scheduleTimeline.next?.id === slot.id;
                const pct = isLive
                  ? Math.min(96, Math.max(4, Math.round(((nowMin - slot.startMin) / Math.max(1, slot.endMin - slot.startMin)) * 100)))
                  : 0;
                const hideStartForNow = isLive && pct < 24;
                const hideEndForNow = isLive && pct > 76;

                return (
                  <div
                    key={slot.id}
                    className={`west-frame-timeline-item ${isLive ? 'is-live' : ''} ${isPast ? 'is-past' : ''} ${isNext ? 'is-next' : ''}`}
                    style={{ '--slot-color': slot.color } as React.CSSProperties}
                  >
                    {!isShort && (
                      <div className="west-frame-timeline-axis">
                        <span style={{ opacity: hideStartForNow ? 0 : 1, transition: 'opacity 140ms' }}>{slot.start}</span>
                        {isLive && (
                          <span
                            className="west-frame-now-pill"
                            style={{ left: `clamp(24px, ${pct}%, calc(100% - 24px))` }}
                          >
                            {nowLabel}
                          </span>
                        )}
                        <span style={{ opacity: hideEndForNow ? 0 : 1, transition: 'opacity 140ms' }}>{slot.end}</span>
                      </div>
                    )}
                    <div
                      className="west-frame-timeline-card"
                      style={
                        slot.coverImage
                          ? {
                              backgroundImage: `linear-gradient(135deg, color-mix(in srgb, var(--canvas) 84%, transparent) 0%, color-mix(in srgb, var(--canvas) 62%, transparent) 100%), url("${slot.coverImage}")`,
                              backgroundSize: 'cover',
                              backgroundPosition: 'center',
                            }
                          : undefined
                      }
                    >
                      {isLive && (
                        <div className="west-frame-live-cursor" style={{ left: `${pct}%` }} aria-hidden="true" />
                      )}
                      <div className="west-frame-timeline-meta">
                        <span className="west-frame-timeline-dot" />
                        <span>{isShort ? `${slot.start}–${slot.end}` : `Hoy · ${slot.start}–${slot.end}`}</span>
                        {isLive && (
                          <span className="west-frame-ahora-badge">
                            Ahora · {Math.max(1, slot.endMin - nowMin)}m
                          </span>
                        )}
                        {isNext && <span className="west-frame-next-badge">Próximo</span>}
                      </div>
                      <div className="west-frame-timeline-title" title={slot.title}>{slot.title}</div>
                      {!isShort && (
                        <div className="west-frame-timeline-sub">
                          {slot.sub || 'Bloque de estudio'}
                        </div>
                      )}
                      {isLive && (
                        <div className="west-frame-timeline-progress">
                          <div style={{ width: `${pct}%` }} />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="west-frame-timeline-empty"
              style={{
                ...(isShort ? { padding: '8px 12px', gap: 10 } : {}),
                ...(freeTemp.coverImage
                  ? {
                      backgroundImage: `linear-gradient(135deg, color-mix(in srgb, var(--canvas) 82%, transparent), color-mix(in srgb, var(--canvas) 62%, transparent)), url("${freeTemp.coverImage}")`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                      borderStyle: 'solid',
                    }
                  : {}),
              }}
            >
              <div style={{ minWidth: 0 }}>
                <strong>{freeTemp.period}</strong>
                {!isShort && (
                  <span>
                    {savedScheduleImagesCount > 0
                      ? `${freeTemp.message} · ${savedScheduleImagesCount === 1 ? '1 horario guardado' : `${savedScheduleImagesCount} horarios guardados`}`
                      : freeTemp.message}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ height: isShort ? 26 : 30, fontSize: 11.5, flexShrink: 0 }}
                onClick={() => window.dispatchEvent(new Event('apheka:toggle-schedule-preview'))}
              >
                {savedScheduleImagesCount > 0 ? 'Abrir horario' : 'Ver horario'}
              </button>
            </div>
          )}
        </div>
      );
    }

    // ─── 2. CLIMA LOCAL (Rediseño minimalista West: limpio, equilibrado y legible) ───
    if (id === 'clima_hora') {
      const cond = weatherCondition(weather.code);
      const CondIcon = cond.Icon;
      const cityLocalTime = formatCityTime(ct, activeCity.timezone);
      const todayRange = weather.daily[0];
      const handleQuickCityChange = (val: string) => {
        if (val === 'custom') return;
        commitBento({ ...bento, weatherCityId: val, customWeatherCity: null });
      };
      const renderCityOptions = () => (
        <>
          {bento.customWeatherCity && (
            <option value="custom">
              {bento.customWeatherCity.name}
              {bento.customWeatherCity.country ? ` (${bento.customWeatherCity.country})` : ''}
            </option>
          )}
          {WEATHER_CITIES.map(c => (
            <option key={c.id} value={c.id}>
              {c.id === 'auto' ? `${autoCity.name} (Auto)` : c.name}
            </option>
          ))}
        </>
      );

      // Compact calm card (default w <= 7)
      if (w <= 7) {
        return (
          <div
            style={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              height: '100%',
              gap: h <= 2 ? 6 : 10,
              minHeight: 0,
            }}
          >
            {/* Top row: quiet location pill + crisp live clock */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  minWidth: 0,
                  flex: '0 1 auto',
                  maxWidth: '72%',
                }}
              >
                <MapPin size={11.5} style={{ color: 'var(--accent)', flexShrink: 0, opacity: 0.9 }} />
                <select
                  aria-label="Ciudad del clima"
                  className="unstyled-input west-weather-city-select"
                  style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)' }}
                  value={selectedCityId}
                  onChange={e => handleQuickCityChange(e.target.value)}
                >
                  {renderCityOptions()}
                </select>
              </div>
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10.5,
                  fontWeight: 560,
                  color: 'var(--ink-3)',
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--line-soft)',
                  flexShrink: 0,
                  letterSpacing: '0.02em',
                  whiteSpace: 'nowrap',
                }}
              >
                {cityLocalTime}
              </span>
            </div>

            {/* Center: prominent temperature + clear condition + range pill */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <div
                  style={{
                    width: h <= 2 ? 36 : 44,
                    height: h <= 2 ? 36 : 44,
                    borderRadius: 12,
                    background: 'color-mix(in srgb, var(--accent) 10%, var(--surface-2))',
                    border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--line-soft))',
                    color: 'var(--ink)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <CondIcon size={h <= 2 ? 18 : 22} strokeWidth={1.65} />
                </div>
                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <strong
                    style={{
                      fontSize: h <= 2 ? 25 : 32,
                      fontWeight: 680,
                      color: 'var(--ink)',
                      lineHeight: 0.96,
                      letterSpacing: '-0.035em',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {weather.temp !== null ? `${weather.temp}°${weatherUnit}` : '—°'}
                  </strong>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      color: 'var(--ink-2)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {weather.offline && weather.temp === null ? 'Sin conexión' : cond.label}
                  </span>
                </div>
              </div>

              {todayRange && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    gap: 2,
                    padding: '4px 8px',
                    borderRadius: 8,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--line-soft)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 10,
                    color: 'var(--ink-3)',
                    flexShrink: 0,
                  }}
                >
                  <span style={{ color: 'var(--ink)', fontWeight: 620 }}>↑ {todayRange.max}°</span>
                  <span>↓ {todayRange.min}°</span>
                </div>
              )}
            </div>

            {/* Bottom telemetry strip (calm single line when h >= 3) */}
            {h >= 3 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingTop: 8,
                  borderTop: '1px solid var(--line-soft)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10.5,
                  color: 'var(--ink-3)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title="Humedad">
                  <Droplets size={11} style={{ opacity: 0.8 }} />
                  {weather.humidity !== null ? `${weather.humidity}%` : '—%'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title="Viento">
                  <Wind size={11} style={{ opacity: 0.8 }} />
                  {weather.wind !== null ? `${weather.wind} km/h` : '— km/h'}
                </span>
                <span title="Sensación térmica">
                  {weather.apparent !== null ? `Sens. ${weather.apparent}°` : activeCity.country || 'Local'}
                </span>
              </div>
            )}
          </div>
        );
      }

      // Wide calm strip if user manually expands Clima to w >= 8
      const forecastDays = activeCols <= 6 ? weather.daily.slice(0, 2) : weather.daily.slice(0, 3);
      return (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            height: '100%',
            gap: activeCols <= 6 ? 10 : 18,
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 auto' }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: 'color-mix(in srgb, var(--accent) 10%, var(--surface-2))',
                border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--line-soft))',
                color: 'var(--ink)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <CondIcon size={21} strokeWidth={1.65} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: '1 1 auto' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 9, whiteSpace: 'nowrap' }}>
                <strong style={{ fontSize: 28, fontWeight: 680, color: 'var(--ink)', lineHeight: 0.98, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                  {weather.temp !== null ? `${weather.temp}°${weatherUnit}` : '—°'}
                </strong>
                <span style={{ fontSize: 12, fontWeight: 520, color: 'var(--ink-2)' }}>
                  {weather.offline && weather.temp === null ? 'Sin conexión' : cond.label}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, whiteSpace: 'nowrap' }}>
                <MapPin size={11} style={{ color: 'var(--accent)', flexShrink: 0, opacity: 0.9 }} />
                <select
                  aria-label="Ciudad del clima"
                  className="unstyled-input west-weather-city-select"
                  style={{ minWidth: 0, maxWidth: 165, flexShrink: 1, fontWeight: 560 }}
                  value={selectedCityId}
                  onChange={e => handleQuickCityChange(e.target.value)}
                >
                  {renderCityOptions()}
                </select>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--ink-3)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  · {cityLocalTime}
                </span>
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: activeCols <= 6 ? 8 : 12,
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              color: 'var(--ink-3)',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Droplets size={11.5} /> {weather.humidity !== null ? `${weather.humidity}%` : '—%'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Wind size={11.5} /> {weather.wind !== null ? `${weather.wind} km/h` : '— km/h'}
            </span>
            {forecastDays.map((d, i) => (
              <span
                key={`${d.label}-${i}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '4px 8px',
                  borderRadius: 8,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--line-soft)',
                }}
              >
                <span>{d.label}</span>
                <strong style={{ color: 'var(--ink)' }}>{d.max}°</strong>
                <span>{d.min}°</span>
              </span>
            ))}
          </div>
        </div>
      );
    }

    // ─── 3. TAREAS PENDIENTES (Exact Image #1 compact cards when w <= 5, rich cards when wider) ───
    if (id === 'tareas_pendientes') {
      const visibleTasks = activeTasks.slice(0, maxTaskItems);
      const isCompactCard = w <= 5;
      return (
        <div className="west-frame-tasks" style={{ gap: isCompactCard ? 10 : 12 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>TAREAS</span>
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('tareas')}>
              Ver todas
            </button>
          </div>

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

              if (isCompactCard) {
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    className="west-frame-task-row"
                    style={{ padding: '9px 11px', gap: 6, flexDirection: 'row', alignItems: 'center' }}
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
                      style={{ borderColor: accent, width: 17, height: 17, borderRadius: 5 }}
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
                      <span className="west-frame-task-course">{t.course || 'General'}</span>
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
        <PomodoroQuickWidget
          setNavigateTo={setNavigateTo}
          dailyStudyTime={dailyStudyTime}
          dailyGoalMinutes={dailyGoalMinutes}
          pomodoroSeconds={settings?.pomodoroTime || 1500}
          w={w}
          h={h}
        />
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

    // ─── 6. RACHA DIARIA (Anillo circular SVG minimalista con progreso diario) ───
    if (id === 'racha') {
      const fillPct = todayAchieved ? 100 : Math.max(0, Math.min(100, dailyPct));
      const isTiny = w === 1 && h === 1;
      const isRow = h === 1 && w >= 2;
      const ringSize = isTiny ? 52 : isRow ? 54 : Math.min(92, h >= 3 ? 88 : 74);
      const strokeW = isTiny ? 3.5 : 4.5;
      const radius = (ringSize - strokeW * 2) / 2;
      const circumference = 2 * Math.PI * radius;
      const dashOffset = circumference * (1 - fillPct / 100);
      const ringColor = todayAchieved ? '#10B981' : 'var(--accent)';

      return (
        <div
          className="west-racha-icon-card"
          title={`Racha: ${streak} ${streak === 1 ? 'día' : 'días'} · ${fillPct}% de tu meta hoy`}
          style={{
            height: '100%',
            padding: isRow ? '8px 14px' : '10px',
            display: 'flex',
            flexDirection: isRow || w >= 3 ? 'row' : 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: isRow ? 12 : w >= 3 ? 14 : 6,
            textAlign: isRow || w >= 3 ? 'left' : 'center',
          }}
        >
          <div
            style={{
              position: 'relative',
              width: ringSize,
              height: ringSize,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg width={ringSize} height={ringSize} style={{ transform: 'rotate(-90deg)', display: 'block' }}>
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke="var(--surface-2)"
                strokeWidth={strokeW}
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth={strokeW}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 400ms var(--ease)' }}
              />
            </svg>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 1,
              }}
            >
              <Flame
                size={isTiny ? 11 : 13}
                strokeWidth={2}
                style={{
                  color: streak > 0 || fillPct > 0 ? ringColor : 'var(--ink-3)',
                  opacity: streak > 0 || fillPct > 0 ? 0.95 : 0.45,
                }}
              />
              <strong
                style={{
                  fontSize: isTiny ? 15 : isRow ? 17 : 21,
                  fontWeight: 700,
                  lineHeight: 1,
                  color: 'var(--ink)',
                  fontVariantNumeric: 'tabular-nums',
                  letterSpacing: '-0.03em',
                }}
              >
                {streak}
              </strong>
            </div>
          </div>

          {(w >= 3 || isRow) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 12.5, fontWeight: 620, color: 'var(--ink)', lineHeight: 1.2 }}>
                {streak === 1 ? '1 día seguido' : `${streak} días seguidos`}
              </span>
              <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                {todayAchieved ? 'Meta de hoy cumplida' : `${fillPct}% de hoy`}
              </span>
            </div>
          )}
        </div>
      );
    }

    // ─── 7. ACTIVIDAD (Solo Mapa de Calor con rango persistente 2m / 4m / 6m) ───
    if (id === 'constancia') {
      const heatmapMonths: HeatmapMonths = bento.heatmapMonths === 2 || bento.heatmapMonths === 6 ? bento.heatmapMonths : 4;
      const setHeatmapRange = (months: HeatmapMonths) => {
        if (months === heatmapMonths) return;
        commitBento({ ...bento, heatmapMonths: months });
      };
      const isCompactW = w <= 4;
      const isShortMap = h <= 2;
      const desiredWeeks = heatmapMonths === 2 ? 8 : heatmapMonths === 6 ? 24 : 16;
      const visibleCols = isCompactW ? Math.min(desiredWeeks, 10) : desiredWeeks;
      const colStart = Math.max(0, 24 - visibleCols);
      const slicedRows = heatmapData.map(row => row.slice(colStart));
      const dayLetters = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
      const weekTotalMin = Math.round(weeklyRhythm.totalSec / 60);
      const rangeOptions: { value: HeatmapMonths; label: string }[] = [
        { value: 2, label: '2m' },
        { value: 4, label: '4m' },
        { value: 6, label: '6m' },
      ];

      return (
        <div
          className={`west-frame-rhythm-card ${isCompactW ? 'is-narrow' : ''} ${isShortMap ? 'is-short' : ''}`}
          style={{ gap: isShortMap ? 8 : 11, justifyContent: 'space-between', height: '100%' }}
        >
          <div className="west-frame-card-head" style={{ gap: 8, minWidth: 0 }}>
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              ACTIVIDAD
            </span>
            <div
              role="radiogroup"
              aria-label="Rango del mapa de calor"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 2,
                padding: 2,
                borderRadius: 7,
                background: 'var(--surface-2)',
                border: '1px solid var(--line-soft)',
                flexShrink: 0,
              }}
            >
              {rangeOptions.map(opt => {
                const active = heatmapMonths === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className="unstyled-btn"
                    onClick={() => setHeatmapRange(opt.value)}
                    style={{
                      padding: '2px 7px',
                      borderRadius: 5,
                      fontSize: 10.5,
                      fontFamily: 'var(--font-mono)',
                      fontWeight: active ? 650 : 500,
                      color: active ? 'var(--ink)' : 'var(--ink-3)',
                      background: active ? 'var(--canvas)' : 'transparent',
                      border: active ? '1px solid var(--line-soft)' : '1px solid transparent',
                      cursor: 'pointer',
                      lineHeight: 1.35,
                      transition: 'background 140ms ease, color 140ms ease',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'stretch', gap: 8 }}>
            {!isShortMap && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
                  gap: visibleCols >= 20 ? 3 : 4,
                  fontSize: 9.5,
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--ink-3)',
                  alignItems: 'center',
                  userSelect: 'none',
                  paddingRight: 2,
                }}
                aria-hidden="true"
              >
                {dayLetters.map((lbl, idx) => (
                  <span key={idx}>{lbl}</span>
                ))}
              </div>
            )}
            <div
              role="grid"
              aria-label={`Mapa de calor de actividad (${heatmapMonths} meses)`}
              style={{
                flex: 1,
                display: 'grid',
                gridTemplateColumns: `repeat(${visibleCols}, minmax(0, 1fr))`,
                gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
                gap: isShortMap || visibleCols >= 20 ? 3 : 4,
                minHeight: 0,
              }}
            >
              {slicedRows.flatMap((r, ri) =>
                r.map((cell, ci) => (
                  <div
                    key={`${ri}-${ci}`}
                    data-level={cell.level}
                    title={cell.tooltip}
                    style={{
                      borderRadius: visibleCols >= 20 ? 2.5 : 3.5,
                      background: hl(cell.level),
                      border: cell.level === 0 ? '1px solid var(--line-soft)' : 'none',
                    }}
                  />
                ))
              )}
            </div>
          </div>
          {!isShortMap && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 10.5,
                color: 'var(--ink-3)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              <span>Semana: {weekTotalMin} min · {weeklyRhythm.activeDays}/7 d</span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>Menos</span>
                {[0, 1, 2, 3, 4].map(lvl => (
                  <span
                    key={lvl}
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 2,
                      background: hl(lvl),
                      border: lvl === 0 ? '1px solid var(--line-soft)' : 'none',
                    }}
                  />
                ))}
                <span>Más</span>
              </div>
            </div>
          )}
        </div>
      );
    }

    // ─── 8. META DIARIA (Configurable: anillo / barra / minimal) ───
    if (id === 'meta_diaria') {
      const doneM = Math.floor(Math.max(0, dailyStudyTime) / 60);
      const rem = Math.max(0, Math.ceil((dailyGoalMinutes * 60 - dailyStudyTime) / 60));
      const a = todayAchieved ? '#10B981' : (settings?.accentColor || 'var(--accent)');
      const goalStyle: DailyGoalWidgetStyle = bento.dailyGoalWidgetStyle || 'anillo';
      const maxWeekMin = Math.max(dailyGoalMinutes, ...weeklyRhythm.days.map(d => d.mins), 30);

      const renderWeeklyMiniBars = () => {
        const goalPct = Math.max(8, Math.min(92, Math.round((dailyGoalMinutes / maxWeekMin) * 100)));
        return (
          <div
            style={{
              flex: 1,
              minHeight: 74,
              display: 'grid',
              gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
              gap: 7,
              paddingTop: 10,
              borderTop: '1px solid var(--line-soft)',
              alignItems: 'stretch',
            }}
          >
            {weeklyRhythm.days.map(d => {
              const hPct = d.mins > 0 ? Math.max(12, Math.min(100, Math.round((d.mins / maxWeekMin) * 100))) : 0;
              const met = d.mins >= dailyGoalMinutes && dailyGoalMinutes > 0;
              return (
                <div
                  key={d.str}
                  title={`${d.lbl}: ${d.mins} min (meta ${dailyGoalMinutes} min)`}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 0, height: '100%' }}
                >
                  <div
                    style={{
                      position: 'relative',
                      width: '100%',
                      maxWidth: 26,
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 6,
                      background: 'color-mix(in srgb, var(--ink) 5%, transparent)',
                      display: 'flex',
                      alignItems: 'flex-end',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: `${goalPct}%`,
                        borderTop: '1px dashed color-mix(in srgb, var(--ink) 22%, transparent)',
                        pointerEvents: 'none',
                      }}
                    />
                    <div
                      style={{
                        width: '100%',
                        height: hPct > 0 ? `${hPct}%` : 3,
                        borderRadius: hPct > 0 ? '6px 6px 3px 3px' : 2,
                        background: met
                          ? '#10B981'
                          : d.isToday
                            ? a
                            : d.mins > 0
                              ? 'color-mix(in srgb, var(--ink) 40%, transparent)'
                              : 'color-mix(in srgb, var(--ink) 12%, transparent)',
                        transition: 'height 300ms var(--ease)',
                      }}
                    />
                  </div>
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', fontWeight: d.isToday ? 700 : 500, color: d.isToday ? 'var(--ink)' : 'var(--ink-3)' }}>
                    {d.lbl}
                  </span>
                </div>
              );
            })}
          </div>
        );
      };

      if (goalStyle === 'barra') {
        const isNarrowBar = w <= 4;
        return (
          <div
            onClick={() => setNavigateTo?.('estudio')}
            role="button"
            tabIndex={0}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setNavigateTo?.('estudio'); } }}
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
              cursor: 'pointer',
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minWidth: 0 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 7,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'color-mix(in srgb, var(--accent) 12%, var(--surface-2))',
                    border: '1px solid var(--line-soft)',
                    color: a,
                    flexShrink: 0,
                  }}
                >
                  <Target size={13} strokeWidth={1.85} />
                </span>
                <span className="west-bento-label" style={{ letterSpacing: '0.07em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  META DIARIA
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 3, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                <strong style={{ fontSize: isNarrowBar ? 19 : 23, fontWeight: 680, color: 'var(--ink)', lineHeight: 1, letterSpacing: '-0.03em' }}>
                  {doneM}
                </strong>
                <span style={{ fontSize: 11.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                  /{dailyGoalMinutes} min
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div
                style={{
                  width: '100%',
                  height: 7,
                  borderRadius: 999,
                  background: 'color-mix(in srgb, var(--ink) 10%, transparent)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.max(dailyPct > 0 ? 4 : 0, dailyPct)}%`,
                    height: '100%',
                    borderRadius: 999,
                    background: a,
                    transition: 'width 420ms var(--ease)',
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 11.5 }}>
                <span style={{ fontWeight: 560, color: todayAchieved ? '#10B981' : 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {todayAchieved ? 'Meta diaria cumplida' : `Restan ${rem} min hoy`}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 620, color: 'var(--ink-2)', flexShrink: 0 }}>
                  {dailyPct}%
                </span>
              </div>
            </div>

            {h >= 3 && renderWeeklyMiniBars()}
          </div>
        );
      }

      if (goalStyle === 'minimal') {
        return (
          <div
            onClick={() => setNavigateTo?.('estudio')}
            role="button"
            tabIndex={0}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setNavigateTo?.('estudio'); } }}
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 8,
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <span className="west-bento-label">META DIARIA</span>
              <span style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                {doneM} / {dailyGoalMinutes} min
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <strong style={{ fontSize: 30, fontWeight: 680, color: 'var(--ink)', lineHeight: 1, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                {dailyPct}%
              </strong>
              <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
                {todayAchieved ? 'Completada' : `Faltan ${rem} min`}
              </span>
            </div>
            <div style={{ width: '100%', height: 4, borderRadius: 999, background: 'var(--line-soft)', overflow: 'hidden' }}>
              <div style={{ width: `${dailyPct}%`, height: '100%', background: a, transition: 'width 420ms var(--ease)' }} />
            </div>
            {h >= 4 && renderWeeklyMiniBars()}
          </div>
        );
      }

      // Style: 'anillo' (refined default for balanced 6x4 Meta Diaria)
      const isUltraCompact = w <= 3 || h <= 2;
      const isRowRing = !isUltraCompact && (h <= 3 || w >= 5);
      const isCompactRing = isUltraCompact || h <= 3 || w <= 4;
      const svgSize = isUltraCompact ? 50 : isCompactRing ? 68 : 88;
      const radius = isUltraCompact ? 19 : isCompactRing ? 27 : 35;
      const strokeW = isUltraCompact ? 4.5 : isCompactRing ? 5.5 : 7;
      const circumference = 2 * Math.PI * radius;
      const dashOffset = circumference - (dailyPct / 100) * circumference;

      return (
        <div className={`west-frame-goal-ring-card ${isCompactRing ? 'is-compact' : ''}`} style={{ gap: isUltraCompact ? 6 : 10 }}>
          <div className="west-frame-card-head" style={{ gap: 6, minWidth: 0 }}>
            <span className="west-bento-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, letterSpacing: '0.07em', minWidth: 0, overflow: 'hidden' }}>
              <Target size={12.5} strokeWidth={1.85} style={{ color: a, flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                META DIARIA
              </span>
            </span>
            {w >= 3 && (
              <button type="button" className="unstyled-btn west-bento-link" style={{ flexShrink: 0 }} onClick={() => setNavigateTo?.('estudio')}>
                {w <= 4 ? 'Ir' : 'Estudiar'} <ArrowUpRight size={11.5} />
              </button>
            )}
          </div>

          <div
            className="west-frame-ring-center"
            style={{
              flexDirection: isRowRing || isUltraCompact ? 'row' : 'column',
              textAlign: isRowRing || isUltraCompact ? 'left' : 'center',
              justifyContent: isRowRing || isUltraCompact ? 'flex-start' : 'center',
              gap: isUltraCompact ? 10 : isCompactRing ? 14 : 18,
              padding: 0,
              minWidth: 0,
            }}
          >
            <div className="west-frame-ring-svg-wrap" style={{ width: svgSize, height: svgSize, flexShrink: 0 }}>
              <svg width={svgSize} height={svgSize} viewBox={`0 0 ${svgSize} ${svgSize}`}>
                <circle
                  cx={svgSize / 2}
                  cy={svgSize / 2}
                  r={radius}
                  fill="none"
                  stroke="color-mix(in srgb, var(--ink) 9%, transparent)"
                  strokeWidth={strokeW}
                />
                <circle
                  cx={svgSize / 2}
                  cy={svgSize / 2}
                  r={radius}
                  fill="none"
                  stroke={a}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  transform={`rotate(-90 ${svgSize / 2} ${svgSize / 2})`}
                  style={{ transition: 'stroke-dashoffset 500ms var(--ease)' }}
                />
              </svg>
              <strong className="west-frame-ring-pct" style={{ fontSize: isUltraCompact ? 12 : isCompactRing ? 15 : 18 }}>
                {dailyPct}%
              </strong>
            </div>

            <div className="west-frame-ring-meta" style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, justifyContent: isRowRing || isUltraCompact ? 'flex-start' : 'center' }}>
                <strong style={{ fontSize: isUltraCompact ? 15 : 22, fontWeight: 680, color: 'var(--ink)', lineHeight: 1, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.025em' }}>
                  {doneM}
                </strong>
                <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                  / {dailyGoalMinutes} min
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: isRowRing || isUltraCompact ? 'flex-start' : 'center' }}>
                <span
                  style={{
                    fontSize: 10.5,
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 600,
                    padding: '2.5px 7px',
                    borderRadius: 999,
                    background: todayAchieved ? 'color-mix(in srgb, #10B981 14%, var(--surface-1))' : 'var(--surface-1)',
                    border: todayAchieved ? '1px solid color-mix(in srgb, #10B981 32%, transparent)' : '1px solid var(--line-soft)',
                    color: todayAchieved ? '#10B981' : 'var(--ink-2)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {todayAchieved ? 'Objetivo cumplido' : `Restan ${rem} min`}
                </span>
                <span className="west-frame-ring-sub" style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {weeklyRhythm.activeDays}/7 días
                </span>
              </div>
            </div>
          </div>

          {h >= 4 && w >= 5 && renderWeeklyMiniBars()}
        </div>
      );
    }

    // ─── 9. PRÓXIMOS EVENTOS / DESTACADO (Exact Image #1 Date Badge Style) ───
    if (id === 'destacado_eventos') {
      const isShortDest = h <= 2;
      if (goalEvent) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%', gap: isShortDest ? 4 : 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: isShortDest ? 4 : 8, borderBottom: '1px solid var(--line-soft)' }}>
              <Star size={14} fill={goalEvent.color} style={{ color: goalEvent.color, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
              <div style={{ fontSize: 11, color: 'var(--ink-3)', textAlign: 'center', fontFamily: 'var(--font-mono)' }}>
                {(() => {
                  try {
                    const d = new Date(goalEvent.date + 'T' + (goalEvent.allDay ? '23:59:59' : goalEvent.startTime || '23:59'));
                    return format(d, "EEEE d 'de' MMM", { locale: es as any }) + (goalEvent.startTime && !goalEvent.allDay ? ` · ${goalEvent.startTime}` : '');
                  } catch {
                    return goalEvent.date;
                  }
                })()}
              </div>
            )}
          </div>
        );
      }

      return (
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%', gap: isShortDest ? 6 : 10 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>
              PRÓXIMOS EVENTOS
            </span>
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('planificacion')}>
              Ver todo <ArrowUpRight size={10.5} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minHeight: 0, overflow: 'hidden', justifyContent: upcomingEvents.length === 0 ? 'center' : 'flex-start' }}>
            {upcomingEvents.slice(0, isShortDest ? 2 : maxListItems).map(ev => {
              let monthAbbr = '';
              let dayNum = '';
              let dateText = ev.date;
              try {
                const parsed = parseISO(ev.date);
                monthAbbr = format(parsed, 'MMM', { locale: es }).replace('.', '').toUpperCase();
                dayNum = format(parsed, 'd');
                dateText = format(parsed, 'd MMM', { locale: es });
              } catch { /* fallback */ }
              return (
                <button
                  key={ev.id}
                  type="button"
                  className="west-bento-list-row"
                  style={{ padding: '6px 9px', gap: 10, borderRadius: 8 }}
                  onClick={() => {
                    setFocusedEventId(ev.id);
                    setNavigateTo('planificacion');
                  }}
                >
                  <span
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 7,
                      background: 'var(--surface-2)',
                      border: '1px solid var(--line-soft)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      lineHeight: 1.05,
                    }}
                  >
                    <span style={{ fontSize: 7.5, fontWeight: 650, color: 'var(--ink-3)', letterSpacing: '0.04em' }}>
                      {monthAbbr || 'EV'}
                    </span>
                    <strong style={{ fontSize: 11.5, fontWeight: 680, color: 'var(--ink)' }}>
                      {dayNum || '•'}
                    </strong>
                  </span>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: ev.color || 'var(--accent)', flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, fontWeight: 560, color: 'var(--ink)' }}>
                        {ev.title}
                      </span>
                    </span>
                    <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', flexShrink: 0 }}>
                      {ev.startTime ? ev.startTime : dateText}
                    </span>
                  </div>
                </button>
              );
            })}
            {upcomingEvents.length === 0 && (
              <div className="west-frame-empty-box" style={{ flex: 1, minHeight: 42, padding: '6px 10px' }}>
                <span>Sin eventos próximos</span>
              </div>
            )}
          </div>
        </div>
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
            <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('planificacion')}>
              Abrir <ArrowUpRight size={10.5} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minHeight: 0, overflow: 'hidden', justifyContent: activeHabits.length === 0 ? 'center' : 'flex-start' }}>
            {activeHabits.slice(0, maxRows).map(hb => {
              const isDone = (hb.completedOn || []).includes(todayKey);
              return (
                <button
                  key={hb.id}
                  type="button"
                  className="west-bento-list-row"
                  style={{ padding: '7px 10px', gap: 9, borderRadius: 8 }}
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

    // ─── 12. NOTA EXPRÉS ───
    if (id === 'nota_rapida') {
      const saveQuickNote = () => {
        const trimmed = quickNoteText.trim();
        if (!trimmed) return;
        const lines = trimmed.split(/\r?\n/);
        const title = lines[0].slice(0, 60) || 'Nota rápida';
        const html = lines.map(l => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || '<br>'}</p>`).join('');
        addNote({ title, content: html, course: '', courseColor: '#71717A', isPinned: false });
        setQuickNoteText('');
        setQuickNoteSaved(true);
        window.setTimeout(() => setQuickNoteSaved(false), 1800);
      };
      return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>
              NOTA EXPRÉS
            </span>
            <button
              type="button"
              className="unstyled-btn west-bento-link"
              disabled={!quickNoteText.trim()}
              onClick={saveQuickNote}
              style={{ color: quickNoteSaved ? '#10B981' : quickNoteText.trim() ? 'var(--accent)' : 'var(--ink-3)', opacity: quickNoteText.trim() || quickNoteSaved ? 1 : 0.5 }}
            >
              {quickNoteSaved ? <><Check size={11} /> Guardada</> : <><Send size={10.5} /> Guardar</>}
            </button>
          </div>
          <textarea
            className="west-quick-note-input"
            value={quickNoteText}
            onChange={e => setQuickNoteText(e.target.value)}
            onKeyDown={e => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                saveQuickNote();
              }
            }}
            placeholder="Captura una idea rápida… (Ctrl+Enter para guardar)"
            aria-label="Nota exprés"
          />
        </div>
      );
    }

    // ─── 13. ACCESOS RÁPIDOS ───
    if (id === 'accesos_rapidos') {
      const quickItems = [
        { key: 'estudio', label: 'Estudio', Icon: Timer },
        { key: 'cursos', label: 'Cursos', Icon: BookOpen },
        { key: 'planificacion', label: 'Agenda', Icon: Calendar },
        { key: 'tareas', label: 'Tareas', Icon: CheckSquare },
        { key: 'notas', label: 'Notas', Icon: FileText },
        { key: 'musica', label: 'Música', Icon: Music },
      ];
      const cols = w >= 8 ? 6 : w >= 5 ? 3 : 2;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8 }}>
          <div className="west-frame-card-head">
            <span className="west-bento-label" style={{ letterSpacing: '0.07em', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Zap size={10.5} /> ACCESOS RÁPIDOS
            </span>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 6 }}>
            {quickItems.slice(0, h <= 2 && cols === 2 ? 4 : 6).map(({ key, label, Icon }) => (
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

    // ─── 14. NOTAS RECIENTES (Minimalista, sin cortes verticales de texto) ───
    const isShortNotes = h <= 2;
    const notesVisibleCount = Math.max(1, Math.min(7, h <= 2 ? 2 : h === 3 ? 3 : h + 1));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: isShortNotes ? 6 : 9, overflow: 'hidden' }}>
        <div className="west-frame-card-head" style={{ flexShrink: 0 }}>
          <span className="west-bento-label" style={{ letterSpacing: '0.07em' }}>
            NOTAS
          </span>
          <button type="button" className="unstyled-btn west-bento-link" onClick={() => setNavigateTo?.('notas')}>
            Ver todas <ArrowUpRight size={10.5} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: isShortNotes ? 4 : 5, flex: 1, minHeight: 0, overflow: 'hidden', justifyContent: recentNotes.length === 0 ? 'center' : 'flex-start' }}>
          {recentNotes.slice(0, notesVisibleCount).map(n => (
            <button
              key={n.id}
              type="button"
              className="west-bento-list-row"
              style={{
                padding: isShortNotes ? '5px 9px' : '7px 10px',
                gap: 9,
                borderRadius: 8,
                flexShrink: 0,
                lineHeight: 1.25,
              }}
              onClick={() => {
                try {
                  localStorage.setItem('owa_focused_note_id', n.id);
                  sessionStorage.setItem('apheka_open_note', n.id);
                } catch { /* ignore */ }
                setNavigateTo?.('notas');
                window.dispatchEvent(new Event('apheka:open-note'));
              }}
            >
              <FileText size={13} strokeWidth={1.7} style={{ color: 'var(--ink-3)', flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, fontWeight: 550, color: 'var(--ink)', textAlign: 'left' }}>
                {n.title || n.content.replace(/<[^>]*>/g, ' ').trim().slice(0, 40) || 'Sin título'}
              </span>
              <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', flexShrink: 0 }}>
                {timeAgo(n.updatedAt)}
              </span>
            </button>
          ))}
          {recentNotes.length === 0 && (
            <div className="west-frame-empty-box" style={{ flex: 1, minHeight: 42, padding: '6px 10px' }}>
              <span>Sin notas guardadas</span>
            </div>
          )}
        </div>
      </div>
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
              commitBento({
                ...DEFAULT_HOME_BENTO,
                density: bento.density,
                weatherCityId: bento.weatherCityId,
                customWeatherCity: bento.customWeatherCity,
                weatherUnit: bento.weatherUnit,
                musicWidgetStyle: bento.musicWidgetStyle,
                dailyGoalWidgetStyle: bento.dailyGoalWidgetStyle,
                statsWidgetMode: bento.statsWidgetMode,
              });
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

          return (
            <article
              key={widget.id}
              data-widget-id={widget.id}
              data-widget-w={canonical.w}
              data-widget-h={canonical.h}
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
                {renderWidgetBody(widget.id, activeCols === GRID_COLS ? widget.w : Math.min(12, Math.round(widget.w * (GRID_COLS / activeCols))), widget.h)}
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

      {!editMode && (
        <button
          type="button"
          className="west-grid-trigger-pill"
          onClick={() => setEditMode(true)}
          title="Personalizar cuadrícula de Inicio"
        >
          <Grid2X2 size={12.5} />
          <span>Editar cuadrícula</span>
        </button>
      )}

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
              commitBento({ ...DEFAULT_HOME_BENTO, density: bento.density, weatherCityId: bento.weatherCityId });
              setContextMenu(null);
            }}
          >
            <span>Restablecer cuadrícula</span>
            <RotateCcw size={12.5} />
          </button>
        </div>
      )}
    </div>
  );
}

