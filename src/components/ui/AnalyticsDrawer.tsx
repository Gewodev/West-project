import AnalyticsFocusScatter from './AnalyticsFocusScatter';
import { sameTaskPresentation } from '../../lib/viewSnapshots';
import './analytics-refined.css';
import React, { useState, useMemo, useEffect } from 'react';
import {
  X, BarChart3, Clock, Activity,
  TrendingUp, Target, AlertTriangle,
  ListTodo, Layers,
  Zap, CheckCircle,
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ComposedChart, Line, ReferenceLine,
} from 'recharts';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppSlice } from '../../store/AppContext';
import {
  computeLiveTotalStudySeconds,
  formatDurationLive,
  generateWeekData,
  generateHourData,
  productiveSessions,
  seconds,
} from '../../lib/studyAnalytics';

interface StudySession {
  id: string;
  type: string;
  startedAt: string;
  endedAt?: string;
  duration: number;
  taskId?: string;
  plannedSessionId?: string;
  pauseCount?: number;
  pauseDuration?: number;
  volmeter?: number;
  isDistraction?: boolean;
}

interface Task {
  id: string;
  title: string;
  course: string;
  courseColor: string;
  status: string;
  priority: string;
  dueDate?: string;
  estimatedMinutes?: number;
  studyTime?: number;
  [key: string]: any;
}

interface AnalyticsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  studySessions: StudySession[];
  tasks: Task[];
  settings?: any;
}

const tabs = [
  { id: 'time', label: 'Tiempo y Ritmo', icon: Clock },
  { id: 'tasks', label: 'Carga y Tareas', icon: ListTodo },
  { id: 'flow', label: 'Dispersión y Enfoque', icon: Activity },
];

const chartTextColor = 'var(--text-secondary)';
const tooltipStyle: React.CSSProperties = {
  background: 'var(--canvas, var(--bg-elevated))',
  color: 'var(--text-primary)',
  border: '1px solid var(--line, var(--border-default))',
  borderRadius: 9,
  padding: '8px 12px',
  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.28)',
  fontFamily: 'var(--font-primary)',
  fontSize: 11.5,
};

function generateCourseBreakdown(tasks: Task[]) {
  const courses = [...new Set(tasks.map(t => t.course))];
  return courses.map(c => {
    const ct = tasks.filter(t => t.course === c);
    return {
      course: (c || 'Sin curso').length > 14 ? c.slice(0, 14) + '…' : (c || 'Sin curso'),
      completadas: ct.filter(t => t.status === 'completado').length,
      progreso: ct.filter(t => t.status === 'progreso').length,
      pendientes: ct.filter(t => t.status === 'inicio').length,
      color: ct[0]?.courseColor || '#6B7280',
    };
  }).sort((a, b) => (b.completadas + b.progreso + b.pendientes) - (a.completadas + a.progreso + a.pendientes));
}

function generateFunnelData(tasks: Task[]) {
  return [
    { name: 'Creadas', value: tasks.length, color: '#6B7280' },
    { name: 'Pendientes', value: tasks.filter(t => t.status === 'inicio').length, color: '#F59E0B' },
    { name: 'En Progreso', value: tasks.filter(t => t.status === 'progreso').length, color: '#3B82F6' },
    { name: 'Completadas', value: tasks.filter(t => t.status === 'completado').length, color: '#10B981' },
  ];
}

function SectionTitle({ children, icon: Icon, right }: { children: React.ReactNode; icon: any; right?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <Icon size={13} style={{ color: 'var(--text-tertiary)' }} />
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '0.02em' }}>
          {children}
        </span>
      </div>
      {right}
    </div>
  );
}

function MiniStat({ label, value, color, icon: Icon }: { label: string; value: string; color: string; icon: any }) {
  return (
    <div className="jarvis-kpi-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 5 }}>
        <Icon size={11} style={{ color }} />
        <span style={{ fontSize: 10, fontWeight: 560, color: 'var(--text-tertiary)', letterSpacing: '0.03em' }}>
          {label}
        </span>
      </div>
      <span style={{ fontSize: 22, fontWeight: 560, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' }}>
        {value}
      </span>
    </div>
  );
}

function ChartContainer({ children, height = 186 }: { children: React.ReactNode; height?: number }) {
  return (
    <div style={{ width: '100%', height, borderRadius: 8, overflow: 'hidden' }}>
      {children}
    </div>
  );
}

const TAB_SPRING = { type: 'spring' as const, stiffness: 320, damping: 30 };

function TabContent({ children, tabId }: { children: React.ReactNode; tabId: string }) {
  return (
    <motion.div
      key={tabId}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      {children}
    </motion.div>
  );
}

function AnalyticsLiveBody({
  onClose,
  studySessions,
  tasks,
  settings,
}: Omit<AnalyticsDrawerProps, 'isOpen'>) {
  const [activeTab, setActiveTab] = useState('time');
  const [flowModeFilter, setFlowModeFilter] = useState<'all' | 'pomodoro' | 'chrono'>('all');
  const {
    weeklyStudyTime,
    dailyStudyTime,
    dailyMusicTime,
    isTimerActive,
    isRest,
    sessionTime,
  } = useAppSlice([
    'weeklyStudyTime',
    'dailyStudyTime',
    'dailyMusicTime',
    'isTimerActive',
    'isRest',
    'sessionTime',
  ]);

  useEffect(() => {
    window.dispatchEvent(new Event('west:stats-flush-now'));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const now = new Date();
  const today = now.toDateString();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todayMusicSecs = seconds(dailyMusicTime?.[todayKey]);
  const liveStudyActive = Boolean(isTimerActive && !isRest);
  const focusSessions = useMemo(() => productiveSessions(studySessions), [studySessions]);
  const weekData = useMemo(
    () => generateWeekData(studySessions, new Date(), weeklyStudyTime, dailyStudyTime),
    [studySessions, today, weeklyStudyTime, dailyStudyTime],
  );
  const hourData = useMemo(() => generateHourData(studySessions), [studySessions]);
  const funnelData = useMemo(() => generateFunnelData(tasks), [tasks]);
  const courseData = useMemo(() => generateCourseBreakdown(tasks), [tasks]);

  // Modelo estadístico coherente para Dispersión y Enfoque (filtrable por modo)
  const focusAnalytics = useMemo(() => {
    const filtered = focusSessions.filter(s => {
      if (flowModeFilter === 'all') return true;
      const mode: 'pomodoro' | 'chrono' = s.type === 'chrono' ? 'chrono' : 'pomodoro';
      return mode === flowModeFilter;
    });
    const ordered = [...filtered]
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime())
      .slice(-60);

    const points = ordered.map((s, idx) => {
      const durSec = Math.max(60, seconds(s.duration));
      const pauseSec = Math.max(0, seconds(s.pauseDuration || 0));
      const totalSec = durSec + pauseSec;
      const minutes = Math.round((durSec / 60) * 10) / 10;
      const pauseMin = Math.round((pauseSec / 60) * 10) / 10;
      const activeRatio = totalSec > 0 ? durSec / totalSec : 1;
      const pausePct = totalSec > 0 ? Math.round((pauseSec / totalSec) * 100) : 0;
      const hasRating = s.volmeter !== undefined && s.volmeter !== null;
      const ratingRatio = hasRating
        ? Math.max(0.05, Math.min(1, (s.volmeter ?? 10) / (s.plannedSessionId ? 10 : 20)))
        : activeRatio;
      const focusPct = Math.max(
        5,
        Math.min(100, Math.round(100 * (hasRating ? 0.65 * activeRatio + 0.35 * ratingRatio : activeRatio)))
      );
      const dt = new Date(s.startedAt);
      const validDt = !Number.isNaN(dt.getTime());
      const dateShort = validDt
        ? dt.toLocaleDateString('es', { day: 'numeric', month: 'short' })
        : `S${idx + 1}`;
      const timeShort = validDt
        ? dt.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: settings?.timeFormat === '12h' })
        : '';
      const mode: 'pomodoro' | 'chrono' = s.type === 'chrono' ? 'chrono' : 'pomodoro';
      return {
        idx,
        id: s.id || `s-${idx}`,
        minutes,
        pauseMin,
        pausePct,
        pauseCount: s.pauseCount || 0,
        focusPct,
        mode,
        modeLabel: mode === 'chrono' ? 'Cronómetro' : 'Pomodoro',
        dateShort,
        timeShort,
        label: `S${idx + 1}`,
      };
    });

    const n = points.length;
    const meanMin = n > 0 ? points.reduce((a, p) => a + p.minutes, 0) / n : 0;
    const meanFocus = n > 0 ? points.reduce((a, p) => a + p.focusPct, 0) / n : 0;
    const varianceFocus =
      n > 1
        ? points.reduce((a, p) => a + Math.pow(p.focusPct - meanFocus, 2), 0) / (n - 1)
        : 0;
    const stdDevFocus = Math.round(Math.sqrt(varianceFocus));
    const uninterruptedPct =
      n > 0
        ? Math.round((points.filter(p => p.pauseMin === 0 && p.pauseCount === 0).length / n) * 100)
        : 0;

    // Regresión lineal OLS (duración → enfoque) + correlación de Pearson r
    let slope = 0;
    let intercept = meanFocus;
    let pearsonR: number | null = null;
    if (n >= 3) {
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (const p of points) {
        const dx = p.minutes - meanMin;
        const dy = p.focusPct - meanFocus;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
      }
      if (sxx > 1e-6) {
        slope = sxy / sxx;
        intercept = meanFocus - slope * meanMin;
        pearsonR = syy > 1e-6 ? Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))) : 0;
      }
    }

    // Rango de duración con mayor enfoque promedio
    const buckets = [
      { key: '<25m', min: 0, max: 25 },
      { key: '25–45m', min: 25, max: 45 },
      { key: '45–75m', min: 45, max: 75 },
      { key: '>75m', min: 75, max: Infinity },
    ];
    let bestBucket = '—';
    let bestBucketScore = -1;
    for (const b of buckets) {
      const items = points.filter(p => p.minutes >= b.min && p.minutes < b.max);
      if (items.length === 0) continue;
      const avg = items.reduce((a, p) => a + p.focusPct, 0) / items.length;
      if (avg > bestBucketScore) {
        bestBucketScore = avg;
        bestBucket = b.key;
      }
    }

    // Serie cronológica (últimas 24 sesiones) con media móvil SMA-3
    const recent = points.slice(-24);
    const evolution = recent.map((p, i) => {
      const winStart = Math.max(0, i - 2);
      const slice = recent.slice(winStart, i + 1);
      const sma3 = Math.round(slice.reduce((a, it) => a + it.focusPct, 0) / slice.length);
      return {
        ...p,
        seq: i + 1,
        xLabel: recent.length <= 10 ? p.dateShort : `S${i + 1}`,
        sma3,
      };
    });

    return {
      points,
      evolution,
      meanMin: Math.round(meanMin),
      meanFocus: Math.round(meanFocus),
      stdDevFocus,
      uninterruptedPct,
      bestBucket,
      slope,
      intercept,
      pearsonR,
    };
  }, [focusSessions, flowModeFilter]);

  const courseWorkloadData = useMemo(() => {
    const groups = new Map<string, { estimado: number; dedicado: number; done: number; total: number }>();
    for (const t of tasks) {
      const rawName = (t.course || 'General').trim() || 'General';
      const key = rawName.length > 12 ? rawName.slice(0, 12) + '…' : rawName;
      const cur = groups.get(key) || { estimado: 0, dedicado: 0, done: 0, total: 0 };
      cur.estimado += Math.max(0, Math.round(t.estimatedMinutes || 0));
      cur.dedicado += Math.max(0, Math.round((t.studyTime || 0) / 60));
      cur.total += 1;
      if (t.status === 'completado') cur.done += 1;
      groups.set(key, cur);
    }
    return [...groups.entries()]
      .map(([course, v]) => ({
        course,
        estimado: v.estimado,
        dedicado: v.dedicado,
        avance: v.total > 0 ? Math.round((v.done / v.total) * 100) : 0,
      }))
      .sort((a, b) => (b.estimado + b.dedicado) - (a.estimado + a.dedicado))
      .slice(0, 7);
  }, [tasks]);

  const totalStudySecs = useMemo(
    () => computeLiveTotalStudySeconds(studySessions, weeklyStudyTime, dailyStudyTime),
    [studySessions, weeklyStudyTime, dailyStudyTime],
  );
  const completedToday = useMemo(() => tasks.filter(t => t.status === 'completado').length, [tasks]);
  const avgSessionSecs = useMemo(
    () =>
      focusSessions.length > 0
        ? Math.round(focusSessions.reduce((a, s) => a + seconds(s.duration), 0) / focusSessions.length)
        : (totalStudySecs > 0 ? totalStudySecs : 0),
    [focusSessions, totalStudySecs]
  );

  const weekSecondsTotal = useMemo(
    () => weekData.reduce((a, d) => a + d.productiveSecs, 0),
    [weekData]
  );

  return (
        <motion.div
          className="jarvis-hud-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Estadísticas detalladas de estudio"
        >
          <motion.div
            className="jarvis-hud-modal"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: 'spring', stiffness: 340, damping: 30 }}
            onClick={e => e.stopPropagation()}
          >
            {/* Executive Minimalist Header & Summary KPIs */}
            <div className="jarvis-hud-header">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 9,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'var(--surface-1)',
                      border: '1px solid var(--line)',
                      color: 'var(--accent)',
                    }}
                  >
                    <BarChart3 size={15} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.015em' }}>
                        Estadísticas de Estudio
                      </span>
                      {liveStudyActive && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 10,
                            fontWeight: 600,
                            fontFamily: 'var(--font-mono)',
                            color: '#10B981',
                            background: 'color-mix(in srgb, #10B981 14%, transparent)',
                            border: '1px solid color-mix(in srgb, #10B981 30%, transparent)',
                          }}
                        >
                          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10B981' }} />
                          En vivo · {formatDurationLive(sessionTime)}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
                      {focusSessions.length} sesiones registradas · {formatDurationLive(weekSecondsTotal)} últimos 7 días
                      {todayMusicSecs > 0 ? ` · Música hoy ${formatDurationLive(todayMusicSecs)}` : ''}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  data-ui-control=""
                  aria-label="Cerrar estadísticas"
                  onClick={onClose}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    background: 'var(--surface-1)',
                    border: '1px solid var(--line-soft)',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={14} />
                </button>
              </div>

              <div className="jarvis-kpi-grid">
                {[
                  { label: 'Tiempo de estudio', value: formatDurationLive(totalStudySecs), color: 'var(--accent)', icon: Clock },
                  { label: 'Sesiones Focus', value: String(focusSessions.length), color: '#8B5CF6', icon: Activity },
                  { label: 'Completadas', value: String(completedToday), color: '#10B981', icon: CheckCircle },
                  { label: 'Media por sesión', value: formatDurationLive(avgSessionSecs), color: '#F59E0B', icon: Zap },
                ].map((m, idx) => (
                  <motion.div
                    key={m.label}
                    className="jarvis-kpi-card"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: idx * 0.03 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                      <m.icon size={11} style={{ color: m.color }} />
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 560,
                          color: 'var(--text-tertiary)',
                          letterSpacing: '0.02em',
                        }}
                      >
                        {m.label}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: 20,
                        fontWeight: 560,
                        color: 'var(--text-primary)',
                        fontFamily: 'var(--font-mono)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {m.value}
                    </span>
                  </motion.div>
                ))}
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="jarvis-hud-tabs">
              {tabs.map(tab => {
                const active = activeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    type="button"
                    data-ui-control=""
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    style={{
                      padding: '9px 14px 8px',
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      letterSpacing: '-0.01em',
                      cursor: 'pointer',
                      border: 'none',
                      background: 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      position: 'relative',
                      transition: 'color 150ms',
                    }}
                  >
                    <Icon size={12.5} style={{ color: active ? 'var(--accent)' : 'currentColor' }} />
                    {tab.label}
                    {active && (
                      <motion.div
                        layoutId="hud-tab-underline"
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          left: 8,
                          right: 8,
                          height: 2,
                          background: 'var(--accent)',
                          borderRadius: 2,
                        }}
                        transition={TAB_SPRING}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* HUD Body */}
            <div className="jarvis-hud-body">
              <AnimatePresence mode="wait">
                {activeTab === 'time' && (
                  <TabContent tabId="time">
                    <div className="jarvis-hud-two-col">
                      <div className="jarvis-hud-panel">
                        <SectionTitle
                          icon={BarChart3}
                          right={
                            <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>
                              {formatDurationLive(weekSecondsTotal)} total
                            </span>
                          }
                        >
                          Últimos 7 días · min
                        </SectionTitle>
                        <ChartContainer>
                          <ResponsiveContainer debounce={60} width="100%" height={186}>
                            <BarChart data={weekData} margin={{ top: 8, right: 6, bottom: 0, left: -14 }}>
                              <defs>
                                <linearGradient id="hudBarGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.95} />
                                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.35} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                              <XAxis dataKey="day" tick={{ fontSize: 10.5, fill: chartTextColor }} axisLine={false} tickLine={false} />
                              <YAxis tick={{ fontSize: 10, fill: chartTextColor }} axisLine={false} tickLine={false} />
                              <Tooltip
                                contentStyle={tooltipStyle}
                                cursor={{ fill: 'color-mix(in srgb, var(--accent) 11%, transparent)', radius: 6 }}
                              />
                              <Bar
                                isAnimationActive={!liveStudyActive}
                                animationDuration={480}
                                dataKey="productive"
                                name="Minutos de estudio"
                                fill="url(#hudBarGrad)"
                                radius={[5, 5, 0, 0]}
                                maxBarSize={28}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </ChartContainer>
                      </div>

                      <div className="jarvis-hud-panel">
                        <SectionTitle
                          icon={TrendingUp}
                          right={
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--accent)', opacity: 0.72 }} />
                                Min
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span style={{ width: 7, height: 2, borderRadius: 2, background: '#8B5CF6' }} />
                                Enfoque
                              </span>
                            </span>
                          }
                        >
                          Ritmo por hora · enfoque
                        </SectionTitle>
                        <ChartContainer>
                          <ResponsiveContainer debounce={60} width="100%" height={186}>
                            <ComposedChart data={hourData} margin={{ top: 10, right: 6, bottom: 0, left: -14 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                              <XAxis dataKey="hour" tick={{ fontSize: 10, fill: chartTextColor }} axisLine={false} tickLine={false} interval={3} />
                              <YAxis yAxisId="minutes" tick={{ fontSize: 10, fill: chartTextColor }} axisLine={false} tickLine={false} unit="m" />
                              <YAxis yAxisId="focus" orientation="right" domain={[0, 100]} tick={{ fontSize: 10, fill: chartTextColor }} axisLine={false} tickLine={false} unit="%" width={34} />
                              <Tooltip
                                contentStyle={tooltipStyle}
                                cursor={{ fill: 'color-mix(in srgb, var(--accent) 8%, transparent)' }}
                                formatter={(value: any, name: any) => {
                                  if (value == null) return ['—', name];
                                  return name === 'Enfoque %' ? [`${value}%`, name] : [`${value} min`, name];
                                }}
                              />
                              <Bar
                                isAnimationActive
                                animationDuration={460}
                                yAxisId="minutes"
                                dataKey="avgDuration"
                                name="Duración prom."
                                fill="color-mix(in srgb, var(--accent) 52%, transparent)"
                                radius={[4, 4, 0, 0]}
                                maxBarSize={14}
                              />
                              <Line
                                isAnimationActive
                                animationDuration={520}
                                connectNulls
                                dot={{ r: 2.8, fill: '#8B5CF6', strokeWidth: 0 }}
                                activeDot={{ r: 4.8, fill: '#8B5CF6', stroke: 'var(--bg-elevated)', strokeWidth: 2 }}
                                yAxisId="focus"
                                type="monotone"
                                dataKey="efficiency"
                                name="Enfoque %"
                                stroke="#8B5CF6"
                                strokeWidth={2}
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </ChartContainer>
                      </div>
                    </div>

                    <div className="jarvis-hud-panel">
                      <SectionTitle
                        icon={Target}
                        right={
                          <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>
                            {weekData.filter(d => {
                              const wd = new Date(d.date + 'T12:00:00').getDay();
                              const gm = Math.max(1, settings?.studyGoals?.[['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][wd]] ?? settings?.dailyGoal ?? 240);
                              return d.productive >= gm;
                            }).length}/7 metas logradas
                          </span>
                        }
                      >
                        Cumplimiento de meta diaria
                      </SectionTitle>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                          gap: 8,
                        }}
                      >
                        {weekData.map((d, idx) => {
                          const weekday = new Date(d.date + 'T12:00:00').getDay();
                          const goalMin = Math.max(
                            1,
                            settings?.studyGoals?.[['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][weekday]] ??
                              settings?.dailyGoal ??
                              240
                          );
                          const pct = Math.min(100, Math.round((d.productive / goalMin) * 100));
                          const reached = pct >= 100;
                          const ringColor = reached ? '#10B981' : pct > 0 ? 'var(--accent)' : 'var(--border-default)';
                          const r = 21;
                          const circ = 2 * Math.PI * r;
                          const dashOffset = circ * (1 - pct / 100);
                          return (
                            <motion.div
                              key={d.day}
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.32, delay: 0.03 * idx }}
                              title={`${d.day}: ${d.productive}m / ${goalMin}m (${pct}%) · ${d.sessions} sesiones`}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 5,
                                padding: '9px 6px 8px',
                                borderRadius: 10,
                                background: reached
                                  ? 'color-mix(in srgb, #10B981 7%, var(--bg-deep))'
                                  : 'var(--bg-deep)',
                                border: `1px solid ${reached ? 'color-mix(in srgb, #10B981 30%, var(--border-subtle))' : 'var(--border-subtle)'}`,
                              }}
                            >
                              <span style={{ fontSize: 10, fontWeight: 650, color: reached ? '#10B981' : 'var(--text-secondary)', fontFamily: 'var(--font-mono)', letterSpacing: '0.04em' }}>
                                {d.day}
                              </span>
                              <div style={{ position: 'relative', width: 52, height: 52, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <svg width="52" height="52" viewBox="0 0 52 52" style={{ transform: 'rotate(-90deg)' }}>
                                  <circle cx="26" cy="26" r={r} fill="none" stroke="var(--bg-surface)" strokeWidth="4.2" />
                                  <circle
                                    cx="26"
                                    cy="26"
                                    r={r}
                                    fill="none"
                                    stroke={ringColor}
                                    strokeWidth="4.2"
                                    strokeLinecap="round"
                                    strokeDasharray={circ}
                                    strokeDashoffset={dashOffset}
                                    style={{ transition: 'stroke-dashoffset 520ms cubic-bezier(0.16, 1, 0.3, 1)' }}
                                  />
                                </svg>
                                <span style={{ position: 'absolute', fontSize: 10.5, fontWeight: 700, fontFamily: 'var(--font-mono)', color: reached ? '#10B981' : 'var(--text-primary)' }}>
                                  {pct}%
                                </span>
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.2 }}>
                                <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                                  {d.productive}m
                                </span>
                                <span style={{ fontSize: 9, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                                  {d.sessions} ses.
                                </span>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    </div>
                  </TabContent>
                )}

                {activeTab === 'tasks' && (
                  <TabContent tabId="tasks">
                    <div className="jarvis-hud-panel">
                      <SectionTitle icon={Target}>Estado general de tareas</SectionTitle>
                      <div className="analytics-status-summary">
                        <header>
                          <strong>{tasks.length}</strong>
                          <span>tareas registradas</span>
                        </header>
                        <div
                          className="analytics-status-track"
                          role="img"
                          aria-label={funnelData.slice(1).map(s => `${s.name}: ${s.value}`).join(', ')}
                        >
                          {funnelData
                            .slice(1)
                            .filter(s => s.value)
                            .map(s => (
                              <span
                                key={s.name}
                                style={{ width: `${(s.value / Math.max(1, tasks.length)) * 100}%`, background: s.color }}
                                title={`${s.name}: ${s.value}`}
                              />
                            ))}
                        </div>
                        <dl>
                          {funnelData.slice(1).map(s => (
                            <div key={s.name}>
                              <dt>
                                <i style={{ background: s.color }} />
                                {s.name}
                              </dt>
                              <dd>
                                {s.value}
                                <small>{Math.round((s.value / Math.max(1, tasks.length)) * 100)}%</small>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    </div>

                    <div className="jarvis-hud-two-col">
                      <div className="jarvis-hud-panel">
                        <SectionTitle icon={Layers}>Distribución por curso</SectionTitle>
                        <ChartContainer height={Math.max(140, courseData.length * 30 + 20)}>
                          <ResponsiveContainer debounce={60} width="100%" height={Math.max(140, courseData.length * 30 + 20)}>
                            <BarChart data={courseData} layout="vertical" margin={{ top: 4, right: 10, bottom: 0, left: -4 }} barCategoryGap={5}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" horizontal={false} />
                              <XAxis type="number" tick={{ fontSize: 10, fill: chartTextColor }} axisLine={false} tickLine={false} />
                              <YAxis dataKey="course" type="category" tick={{ fontSize: 10.5, fill: chartTextColor }} axisLine={false} tickLine={false} width={82} />
                              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'color-mix(in srgb, var(--accent) 9%, transparent)' }} />
                              <Bar isAnimationActive animationDuration={420} dataKey="completadas" name="Completadas" stackId="a" fill="#10B981" maxBarSize={16} />
                              <Bar isAnimationActive animationDuration={420} dataKey="progreso" name="En Progreso" stackId="a" fill="#3B82F6" maxBarSize={16} />
                              <Bar isAnimationActive animationDuration={420} dataKey="pendientes" name="Pendientes" stackId="a" fill="#F59E0B" radius={[0, 4, 4, 0]} maxBarSize={16} />
                            </BarChart>
                          </ResponsiveContainer>
                        </ChartContainer>
                      </div>

                      <div className="jarvis-hud-panel">
                        <SectionTitle icon={AlertTriangle}>Carga pendiente</SectionTitle>
                        {courseData.filter(c => c.pendientes > 0).length > 0 ? (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(148px, 1fr))', gap: 8 }}>
                            {courseData
                              .filter(c => c.pendientes > 0)
                              .map(c => {
                                const totalCourse = Math.max(1, c.completadas + c.progreso + c.pendientes);
                                const pendingPct = Math.round((c.pendientes / totalCourse) * 100);
                                const r = 13;
                                const circ = 2 * Math.PI * r;
                                const dashOffset = circ * (1 - pendingPct / 100);
                                return (
                                  <div
                                    key={c.course}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 9,
                                      padding: '8px 10px',
                                      borderRadius: 10,
                                      background: 'var(--bg-deep)',
                                      border: '1px solid var(--border-subtle)',
                                    }}
                                  >
                                    <div style={{ position: 'relative', width: 32, height: 32, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                      <svg width="32" height="32" viewBox="0 0 32 32" style={{ transform: 'rotate(-90deg)' }}>
                                        <circle cx="16" cy="16" r={r} fill="none" stroke="var(--bg-surface)" strokeWidth="3.2" />
                                        <circle
                                          cx="16"
                                          cy="16"
                                          r={r}
                                          fill="none"
                                          stroke="#F59E0B"
                                          strokeWidth="3.2"
                                          strokeLinecap="round"
                                          strokeDasharray={circ}
                                          strokeDashoffset={dashOffset}
                                        />
                                      </svg>
                                      <span style={{ position: 'absolute', fontSize: 10, fontWeight: 700, color: '#F59E0B', fontFamily: 'var(--font-mono)' }}>
                                        {c.pendientes}
                                      </span>
                                    </div>
                                    <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: c.color, flexShrink: 0 }} />
                                        <span style={{ fontSize: 11.5, fontWeight: 560, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {c.course}
                                        </span>
                                      </div>
                                      <span style={{ fontSize: 9.5, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                                        {pendingPct}% pendiente · {totalCourse} tot.
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        ) : (
                          <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-tertiary)', fontSize: 12 }}>
                            Sin carga pendiente
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="jarvis-hud-panel">
                      <SectionTitle icon={TrendingUp}>Carga estimada vs dedicado por curso</SectionTitle>
                      {courseWorkloadData.length > 0 ? (
                        <ChartContainer height={192}>
                          <ResponsiveContainer debounce={60} width="100%" height={192}>
                            <ComposedChart data={courseWorkloadData} margin={{ top: 10, right: 10, bottom: 4, left: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                              <XAxis
                                dataKey="course"
                                tick={{ fontSize: 10, fill: chartTextColor }}
                                axisLine={{ stroke: 'var(--border-default)' }}
                                tickLine={false}
                              />
                              <YAxis
                                yAxisId="min"
                                tick={{ fontSize: 10, fill: chartTextColor }}
                                axisLine={false}
                                tickLine={false}
                                unit="m"
                                width={40}
                              />
                              <YAxis
                                yAxisId="pct"
                                orientation="right"
                                domain={[0, 100]}
                                tick={{ fontSize: 10, fill: chartTextColor }}
                                axisLine={false}
                                tickLine={false}
                                unit="%"
                                width={34}
                              />
                              <Tooltip
                                contentStyle={tooltipStyle}
                                cursor={{ fill: 'color-mix(in srgb, var(--accent) 9%, transparent)' }}
                              />
                              <Bar yAxisId="min" dataKey="estimado" name="Estimado (m)" fill="color-mix(in srgb, var(--accent) 32%, var(--border-default))" radius={[4, 4, 0, 0]} maxBarSize={18} />
                              <Bar yAxisId="min" dataKey="dedicado" name="Dedicado (m)" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                              <Line yAxisId="pct" type="monotone" dataKey="avance" name="Avance %" stroke="#10B981" strokeWidth={2} dot={{ r: 3, fill: '#10B981' }} activeDot={{ r: 5, fill: '#10B981', stroke: 'var(--bg-elevated)', strokeWidth: 2 }} />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </ChartContainer>
                      ) : (
                        <p className="analytics-empty">Añade tareas con curso y duración estimada para comparar carga y dedicación.</p>
                      )}
                    </div>
                  </TabContent>
                )}

                {activeTab === 'flow' && (
                  <TabContent tabId="flow">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                        Relación entre duración del bloque, estabilidad y pausas
                      </span>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 2,
                          padding: 2,
                          borderRadius: 8,
                          background: 'var(--surface-1)',
                          border: '1px solid var(--line-soft)',
                        }}
                      >
                        {(
                          [
                            { id: 'all', label: 'Todos' },
                            { id: 'pomodoro', label: 'Pomodoro' },
                            { id: 'chrono', label: 'Cronómetro' },
                          ] as const
                        ).map(opt => {
                          const active = flowModeFilter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              data-ui-control=""
                              aria-pressed={active}
                              onClick={() => {
                                setFlowModeFilter(opt.id);
                              }}
                              style={{
                                height: 24,
                                padding: '0 9px',
                                borderRadius: 6,
                                border: 'none',
                                background: active ? 'var(--canvas)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
                                fontSize: 11,
                                fontWeight: active ? 600 : 500,
                                cursor: 'pointer',
                                transition: 'all 120ms ease',
                              }}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="jarvis-hud-two-col analytics-flow-charts">
                      <div className="jarvis-hud-panel" data-analytics-scatter-model="">
                        <SectionTitle icon={Activity} right={<span className="analytics-scatter-count">{focusAnalytics.points.length} sesiones</span>}>
                          Duración y enfoque
                        </SectionTitle>
                        <AnalyticsFocusScatter key={flowModeFilter} {...focusAnalytics}/>
                      </div>

                      {/* CHART 2: Evolución temporal del enfoque + media móvil SMA-3 + impacto de pausas */}
                      <div className="jarvis-hud-panel" data-analytics-focus-evolution="">
                        <SectionTitle
                          icon={TrendingUp}
                          right={
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 10.5, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span style={{ width: 7, height: 2, borderRadius: 2, background: 'var(--accent)' }} />
                                Sesión
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span style={{ width: 7, height: 2, borderRadius: 2, background: '#10B981' }} />
                                Media móvil
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span style={{ width: 6, height: 6, borderRadius: 1.5, background: '#b18639' }} />
                                Pausas
                              </span>
                            </div>
                          }
                        >
                          Enfoque por sesión
                        </SectionTitle>
                        {focusAnalytics.evolution.length > 0 ? (
                          <ChartContainer height={224}>
                            <ResponsiveContainer debounce={60} width="100%" height={224}>
                              <ComposedChart data={focusAnalytics.evolution} margin={{ top: 10, right: 10, bottom: 4, left: 2 }}>
                                <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                                <ReferenceLine
                                  y={focusAnalytics.meanFocus}
                                  stroke="var(--text-tertiary)"
                                  strokeDasharray="4 3"
                                  strokeOpacity={0.65}
                                  label={{
                                    value: `Ø ${focusAnalytics.meanFocus}%`,
                                    position: 'insideTopRight',
                                    fill: 'var(--text-tertiary)',
                                    fontSize: 9,
                                    fontFamily: 'var(--font-mono)',
                                  }}
                                />
                                <XAxis
                                  dataKey="xLabel"
                                  tick={{ fontSize: 9.5, fill: chartTextColor }}
                                  axisLine={{ stroke: 'var(--border-default)' }}
                                  tickLine={false}
                                />
                                <YAxis
                                  domain={[0, 100]}
                                  ticks={[0, 25, 50, 75, 100]}
                                  tick={{ fontSize: 10, fill: chartTextColor }}
                                  axisLine={false}
                                  tickLine={false}
                                  unit="%"
                                  width={40}
                                />
                                <Tooltip
                                  cursor={{ fill: 'color-mix(in srgb, var(--accent) 8%, transparent)' }}
                                  content={({ active, payload }) => {
                                    if (!active || !payload || !payload.length) return null;
                                    const row = payload[0]?.payload as (typeof focusAnalytics.evolution)[number] | undefined;
                                    if (!row) return null;
                                    return (
                                      <div style={tooltipStyle}>
                                        <div style={{ fontWeight: 620, marginBottom: 3 }}>
                                          {row.dateShort}{row.timeShort ? ` · ${row.timeShort}` : ''} ({row.modeLabel})
                                        </div>
                                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-secondary)' }}>
                                          Enfoque: <strong style={{ color: 'var(--text-primary)' }}>{row.focusPct}%</strong> · Media de 3: <strong style={{ color: '#10B981' }}>{row.sma3}%</strong>
                                        </div>
                                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2 }}>
                                          Duración: {row.minutes}m · Pausas: {row.pauseMin}m ({row.pausePct}%)
                                        </div>
                                      </div>
                                    );
                                  }}
                                />
                                <Line
                                  isAnimationActive={false}
                                  type="linear"
                                  dataKey="pausePct"
                                  name="Pausas"
                                  stroke="#b18639"
                                  strokeDasharray="3 4"
                                  strokeWidth={1.2}
                                  dot={false}
                                />
                                <Line
                                  isAnimationActive={false}
                                  type="linear"
                                  dataKey="focusPct"
                                  name="Enfoque %"
                                  stroke="var(--accent)"
                                  strokeWidth={1.6}
                                  strokeOpacity={0.78}
                                  dot={{ r: 3, fill: 'var(--accent)', strokeWidth: 0 }}
                                  activeDot={{ r: 5, fill: 'var(--accent)', stroke: 'var(--bg-elevated)', strokeWidth: 2 }}
                                />
                                <Line
                                  isAnimationActive={false}
                                  type="linear"
                                  dataKey="sma3"
                                  name="Media de 3 sesiones"
                                  stroke="#10B981"
                                  strokeWidth={2.3}
                                  dot={false}
                                  activeDot={{ r: 4.5, fill: '#10B981', stroke: 'var(--bg-elevated)', strokeWidth: 2 }}
                                />
                              </ComposedChart>
                            </ResponsiveContainer>
                          </ChartContainer>
                        ) : (
                          <p className="analytics-empty">Registra sesiones para seguir la estabilidad de tu enfoque y el impacto de las pausas.</p>
                        )}
                      </div>
                    </div>

                    <div className="jarvis-hud-panel">
                      <SectionTitle icon={Activity}>Indicadores de dispersión y enfoque</SectionTitle>
                      <div className="jarvis-kpi-grid" style={{ marginTop: 0 }}>
                        <MiniStat
                          label="Enfoque medio"
                          value={focusAnalytics.points.length > 0 ? `${focusAnalytics.meanFocus}%` : '—'}
                          color={focusAnalytics.meanFocus >= 80 ? '#10B981' : focusAnalytics.meanFocus >= 60 ? '#F59E0B' : 'var(--accent)'}
                          icon={Target}
                        />
                        <MiniStat
                          label="Desv. estándar"
                          value={focusAnalytics.points.length > 1 ? `±${focusAnalytics.stdDevFocus}%` : '—'}
                          color={focusAnalytics.stdDevFocus <= 12 ? '#10B981' : focusAnalytics.stdDevFocus <= 22 ? '#F59E0B' : '#EF4444'}
                          icon={Activity}
                        />
                        <MiniStat
                          label="Duración óptima"
                          value={focusAnalytics.bestBucket}
                          color="#8B5CF6"
                          icon={Clock}
                        />
                        <MiniStat
                          label="Sin pausas"
                          value={focusAnalytics.points.length > 0 ? `${focusAnalytics.uninterruptedPct}%` : '—'}
                          color="#10B981"
                          icon={CheckCircle}
                        />
                      </div>
                    </div>
                  </TabContent>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
  );
}

const AnalyticsDrawer = React.memo(function AnalyticsDrawer({
  isOpen,
  onClose,
  studySessions,
  tasks,
  settings,
}: AnalyticsDrawerProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <AnalyticsLiveBody
          key="analytics-live-body"
          onClose={onClose}
          studySessions={studySessions}
          tasks={tasks}
          settings={settings}
        />
      )}
    </AnimatePresence>
  );
}, (previous, next) =>
  previous.isOpen === next.isOpen &&
  previous.onClose === next.onClose &&
  previous.studySessions === next.studySessions &&
  previous.settings === next.settings &&
  sameTaskPresentation(previous.tasks, next.tasks)
);

export default AnalyticsDrawer;
