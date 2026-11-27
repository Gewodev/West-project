import {playStudyAlarm} from '../../lib/studyAlarm';
import {useAppSlice} from "../../store/AppContext";
import SessionFinishControl from '../ui/SessionFinishControl';
import {clockValue} from '../../lib/analogClock';
import WorkspaceClock from '../ui/WorkspaceClock';
import { deadlineForClock } from '../../lib/timerSchedule';
import DurationControl from '../ui/DurationControl';
import { taskLinkUnavailable } from '../../lib/linkEligibility';
import { calculateStreak, getGoalForDay } from '../../lib/studyStreak';
import { seconds } from '../../lib/studyAnalytics';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  Play, Pause, RotateCcw, Zap, Clock,
  CheckCircle, Trophy, Sparkles, Flame,
  Coffee, X, Timer, BarChart3, Plus,
  AlertTriangle, Link2, Eye, Focus, PictureInPicture2,
  Check, Minus, Brain, Volume2, BookOpen, ArrowUpRight, Trash2
} from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { useApp, StudySession } from '../../store/AppContext';
import { useTimer } from '../../hooks/useTimer';
import { format, subDays } from 'date-fns';
import { es } from 'date-fns/locale';
import { notifySessionComplete, notifyBreakOver, sendNativeNotification, STUDY_NOTICE_KEY, STUDY_NOTICE_PENDING } from '../../lib/notifications';
import NotificationBell from '../ui/NotificationBell';
import AnalyticsDrawer from '../ui/AnalyticsDrawer';
import PlanSelectDropdown from '../ui/PlanSelectDropdown';
import { StudyClockFace, ClockVisualStyle } from '../ui/StudyClockFace';
import StudyForestRPG from '../ui/StudyForestRPG';

const REVIEW_LEVEL_COLORS = ['#EF4444', '#F97316', '#F59E0B', '#FBBF24', '#EAB308', '#A3E635', '#84CC16', '#4ADE80', '#22C55E', '#10B981'];

/** Convert a UTC ISO timestamp to local YYYY-MM-DD (avoids UTC vs local date mismatch) */
function toLocalDate(iso: string): string {
  try { return format(new Date(iso), 'yyyy-MM-dd'); } catch { return String(iso || '').slice(0, 10); }
}



const TomatoIcon = ({ size = 24, color = 'currentColor', style }: { size?: number; color?: string; style?: React.CSSProperties }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" style={style}>
    <ellipse cx="12" cy="14.5" rx="7.5" ry="7" fill={color} fillOpacity="0.12" />
    <ellipse cx="12" cy="14.5" rx="7.5" ry="7" stroke={color} fill="none" />
    <ellipse cx="12" cy="14.5" rx="7.5" ry="7" fill={color} fillOpacity="0.05" transform="translate(0, -0.5)" />
    <path d="M12 3.5C12 3.5 10.5 5 10 6c-.3.6-.5 1.2-.5 1.8" stroke={color} strokeWidth="1.2" fill="none" />
    <path d="M12 3.5c1.8 0 3 1.5 3 3.2" stroke={color} strokeWidth="1" fill="none" opacity="0.3" />
    <path d="M12 3.5c-1.8 0-3 1.5-3 3.2" stroke={color} strokeWidth="1" fill="none" opacity="0.15" />
    <path d="M12 3.5c0 0 1.2 1.3 1.8 2.5" stroke={color} strokeWidth="1" fill="none" opacity="0.25" />
    <path d="M9.8 6.2c-1.2.8-2.5 2-3.2 3.8" stroke={color} strokeWidth="0.8" fill="none" opacity="0.15" />
    <path d="M12 3l1.5 1.2" stroke={color} strokeWidth="1" opacity="0.5" />
    <path d="M12 3L9.5 4" stroke={color} strokeWidth="1" opacity="0.4" />
    <path d="M11 2.5l1 .5 1-.5" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

interface ActivityEntry {
  id: string;
  type: 'pomodoro' | 'corto' | 'largo' | 'chrono' | 'break';
  label: string;
  startedAt: string;
  endedAt?: string;
  duration: number;
  status: 'completado' | 'mitad' | 'interrumpido' | 'ronda';
  meta?: string;
  pauseCount?: number;
  pauseDuration?: number;
  sessionEff?: number;
  sessionIre?: number;
  evaluated?: boolean;
  volmeter?: number;
  perception?: number;
  discomfort?: number;
  mode?: string;
  isDistraction?: boolean;
  plannedSessionId?: string;
}

function detectPerformanceSuggestion(opts: {
  sessionType: string;
  durationSec: number;
  targetSec: number;
  distractionCount?: number;
  pauseDurationSec?: number;
  plannedIntensity?: number;
  scale: 10 | 20;
}): number {
  const scale = opts.scale;
  const ratio = opts.targetSec > 0 ? opts.durationSec / opts.targetSec : 1;
  // 1) Base por cumplimiento del objetivo con curva suave: antes con la mitad del
  //    tiempo ya se saturaba la escala y todo daba el máximo (datos falsos).
  //    25% suelo por asistir; cumplir el objetivo llega a ~93%; el exceso cuenta poco.
  const eff = Math.min(1.15, ratio);
  let score = scale * (0.25 + 0.68 * eff);
  if (ratio >= 1.1) score += scale * 0.07;
  // 2) Distracciones: penalización progresiva y proporcional a la escala
  const dist = opts.distractionCount || 0;
  score -= Math.min(scale * 0.35, dist * scale * 0.06);
  // 3) Pausas largas dentro de la sesión
  const pauseMin = (opts.pauseDurationSec || 0) / 60;
  if (pauseMin > 5) score -= Math.min(scale * 0.15, Math.floor((pauseMin - 5) / 5) * scale * 0.04);
  // 4) Intensidad planificada: mezcla 40% cumplimiento real + 60% expectativa;
  //    antes ignoraba las distracciones de la sesión planificada.
  if (opts.plannedIntensity && opts.plannedIntensity >= 1) {
    const expected = scale === 10 ? opts.plannedIntensity : Math.min(scale, opts.plannedIntensity * 2);
    const distPen = Math.min(scale * 0.35, dist * scale * 0.06);
    score = (score - distPen * 0.5) * 0.4 + expected * Math.max(0.45, Math.min(1.05, ratio)) * 0.6;
  }
  return Math.max(1, Math.min(scale, Math.round(score)));
}


export default function Estudio() {
  const {
    tasks, hydrated, courses, addSubTask, settings, updateSettings, dailyStudyTime, activeTaskId, activeSubtaskId, linkTaskToTimer,
    pomodoroSessions, incrementPomodoroSessions, studySessions,
    addStudySession, updateStudySession, weeklyStudyTime,
    dailyPerformances,
    focusPomodoroTime, focusChronoTime, breakTime, dailyBreakTime, dailyFocusPomodoro, dailyFocusChrono,
    accumulatedPauseTime, distractionCount,
    addNotification, updateTask, setAccumulatedPauseTime, setIsTimerActive,
    setDistractionCount, setShowRestPrompt,
    plannedSessions, updatePlannedSession,
    activePlannedSessionId, linkPlannedSessionToTimer, unlinkPlannedSessionFromTimer, unlinkTaskFromTimer,
    navigateToCourse, setNavigateTo,
  } = useAppSlice(["tasks","hydrated","courses","addSubTask","settings","updateSettings","dailyStudyTime","activeTaskId","activeSubtaskId","linkTaskToTimer","pomodoroSessions","incrementPomodoroSessions","studySessions","addStudySession","updateStudySession","weeklyStudyTime","dailyPerformances","focusPomodoroTime","focusChronoTime","breakTime","dailyBreakTime","dailyFocusPomodoro","dailyFocusChrono","accumulatedPauseTime","distractionCount","addNotification","updateTask","setAccumulatedPauseTime","setIsTimerActive","setDistractionCount","setShowRestPrompt","plannedSessions","updatePlannedSession","activePlannedSessionId","linkPlannedSessionToTimer","unlinkPlannedSessionFromTimer","unlinkTaskFromTimer","navigateToCourse","setNavigateTo"]);

  const {
    sessionType, setSessionType, chronoRounds, setChronoRounds, chronoGoal,
    isTimerActive, isRest, setIsRest, sessionTime, setSessionTime,
    displayTime, pomodoroProgress, pomodoroGoal,
    handleToggle, handleReset, handleTypeChange,
  } = useTimer();

  const [showAllActivity, setShowAllActivity] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);
  const statsChartRef = useRef<HTMLDivElement | null>(null);
  const [statsChartW, setStatsChartW] = useState<number>(460);
  useEffect(() => {
    const el = statsChartRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 180) setStatsChartW(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const toggleAnalytics=useCallback(()=>setShowAnalytics(value=>!value),[]);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showSessionEval, setShowSessionEval] = useState(false);
  const [showFreeStudyPrompt, setShowFreeStudyPrompt] = useState(false);
  const floatingToggleBusy = useRef(false);
  const [headerMenu, setHeaderMenu] = useState<{ x: number; y: number } | null>(null);
  const [customMinutes, setCustomMinutes] = useState<number>(() => Math.max(1,Math.ceil((settings.pomodoroTime || 1500) / 60)));
  const [targetTime, setTargetTime] = useState('');
  useEffect(()=>{setCustomMinutes(Math.max(1,Math.ceil(settings.pomodoroTime/60)));},[settings.pomodoroTime]);
  useEffect(() => {
    if (!headerMenu) return;
    const escape = (event: KeyboardEvent) => {if(event.key==='Escape')setHeaderMenu(null);};
    window.addEventListener('keydown',escape);
    const close = () => setHeaderMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('wheel', close, { passive: true });
    return () => { window.removeEventListener('click', close); window.removeEventListener('wheel', close); window.removeEventListener('keydown',escape); };
  }, [headerMenu]);
  const [evalSessionId, setEvalSessionId] = useState<string | null>(null);
  const [showSessionDetail, setShowSessionDetail] = useState(false);
  const [detailSession, setDetailSession] = useState<StudySession | null>(null);
  const [evalPerception, setEvalPerception] = useState(7);
  const [evalDiscomfort, setEvalDiscomfort] = useState(2);
  const [evalVolmeter, setEvalVolmeter] = useState(10);
  const [evalMode, setEvalMode] = useState<'rendimiento' | 'tiempo'>('rendimiento');
  const [evalSubjects, setEvalSubjects] = useState<string[]>([]);
  const [evalTaskAction, setEvalTaskAction] = useState<'progress' | 'complete' | 'not_finished' | null>(null);
  const [evalPlanOutcome, setEvalPlanOutcome] = useState<'logrado' | 'no_logrado'>('logrado');
  const [evalStudyMode, setEvalStudyMode] = useState<'free' | 'task'>('free');
  const [evalLinkedTaskId, setEvalLinkedTaskId] = useState<string | null>(null);
  const [evalFreeText, setEvalFreeText] = useState('');
  const [planBlockHover, setPlanBlockHover] = useState(false);
  const [taskBlockHover, setTaskBlockHover] = useState(false);
  const [winW, setWinW] = useState(window.innerWidth);
  useEffect(() => {
    const h = () => setWinW(window.innerWidth);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);

  const isNarrow = winW < 1024;
  const dw = isNarrow ? 58 : 82;
  const dh = isNarrow ? 96 : 136;
  const cw = isNarrow ? 18 : 26;
  const dotStep = isNarrow ? 2 : 1;
  const controlSize = isNarrow ? 52 : 58;
  const controlIcon = isNarrow ? 20 : 22;
  const resetSize = isNarrow ? 38 : 42;
  const resetIcon = isNarrow ? 15 : 16;

  const hasTriggeredRef = useRef(false);
  const breakNotifiedRef = useRef(false);

  const handleEvalAndStartRest = useCallback((saveData?: Partial<StudySession>) => {
    if (saveData) {
      if (evalSessionId) {
        updateStudySession(evalSessionId, saveData);
      } else if (pendingSessionRef.current) {
        addStudySession({ ...pendingSessionRef.current, ...saveData });
        pendingSessionRef.current = null;
      }
    }
    setShowSessionEval(false);
    setShowFreeStudyPrompt(false);
    setShowRestPrompt(false);
    if (isRest) {
      return;
    }
    if (sessionType === 'pomodoro') {
      incrementPomodoroSessions();
      setIsRest(true);
      setIsTimerActive(true);
    } else {
      setIsTimerActive(false);
    }
    setSessionTime(0);
  }, [evalSessionId, sessionType, isRest, updateStudySession, addStudySession, incrementPomodoroSessions, setIsRest, setSessionTime, setIsTimerActive, setShowRestPrompt]);

  // A toast can execute once, only while the exact phase it describes is still valid.
  const noticeHandlerRef=useRef<()=>void>(()=>{});
  noticeHandlerRef.current=()=>{try{
    const raw=sessionStorage.getItem(STUDY_NOTICE_PENDING);if(!raw)return;
    sessionStorage.removeItem(STUDY_NOTICE_PENDING);
    const target=JSON.parse(raw),expected=JSON.parse(sessionStorage.getItem(STUDY_NOTICE_KEY)||'null');
    if(!expected||expected.id!==target.id||expected.action!==target.action)return;
    sessionStorage.removeItem(STUDY_NOTICE_KEY);
    if(sessionType!=='pomodoro'||isRest||isTimerActive)return;
    if(target.action==='start-break'&&sessionTime>=settings.pomodoroTime)handleEvalAndStartRest({});
    else if(target.action==='start-session'&&sessionTime===0)setIsTimerActive(true);
  }catch{}};
  useEffect(()=>{const run=()=>noticeHandlerRef.current();run();window.addEventListener('apheka:study-notice',run);return()=>window.removeEventListener('apheka:study-notice',run);},[]);

  // No restStartRef needed — sessionTime is always reset to 0 when rest starts

  // Persistent chrono round tracking (survives unmount/remount)
  const CHRONO_KEY_EST = 'owa_chrono_last_round'; // shared key with useTimer
  function loadChronoRound(): number {
    try { return parseInt(localStorage.getItem(CHRONO_KEY_EST) || '0', 10) || 0; } catch { return 0; }
  }
  function saveChronoRound(r: number) {
    try { localStorage.setItem(CHRONO_KEY_EST, String(r)); } catch {}
  }
  const lastChronoRoundRef = useRef(loadChronoRound());
  const mountedRef = useRef(false);
  const lastPauseTimeRef = useRef(0);
  const pendingSessionRef = useRef<Omit<StudySession, 'id'> | null>(null);

  const activeTask = tasks.find(t => t.id === activeTaskId);
  const activeSubtask = activeTask?.subtasks.find(s=>s.id===activeSubtaskId);
  const activeTaskTitle = activeSubtask ? `${activeSubtask.title} | ${activeTask?.title}` : activeTask?.title;
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const weekAgoStr = format(subDays(new Date(), 6), 'yyyy-MM-dd');
  const monthStartStr = format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), 'yyyy-MM-dd');

  // Semana actual (resetea lunes) — misma lógica que todayDistractionCount/racha
  const weekStartStr = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const mondayOffset = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - mondayOffset);
    weekStart.setHours(0, 0, 0, 0);
    return format(weekStart, 'yyyy-MM-dd');
  }, [todayStr]);

  // Monthly study seconds
  const monthlyStudySecs = useMemo(() => {
    let total = 0;
    for (const [day, secs] of Object.entries(weeklyStudyTime)) {
      if (day >= monthStartStr) total += secs;
    }
    return total;
  }, [weeklyStudyTime, monthStartStr]);
  const monthlyStudyFormatted = monthlyStudySecs > 0
    ? `${Math.floor(monthlyStudySecs / 3600)}h ${Math.floor((monthlyStudySecs % 3600) / 60)}m`
    : '0m';

  // Estudio Puro SEMANAL (lunes→hoy) para el Resumen Operativo
  const weeklyStudySecs = useMemo(() => {
    let total = 0;
    for (const [day, secs] of Object.entries(weeklyStudyTime)) {
      if (day >= weekStartStr) total += secs;
    }
    return total;
  }, [weeklyStudyTime, weekStartStr]);
  const weeklyStudyFormatted = weeklyStudySecs > 0
    ? `${Math.floor(weeklyStudySecs / 3600)}h ${Math.floor((weeklyStudySecs % 3600) / 60)}m`
    : '0m';

  // Sesiones productivas de la SEMANA actual (lunes→hoy) para el Resumen Operativo
  const weeklySessions = useMemo(() =>
    studySessions.filter(s => s && !s.isDistraction && s.type !== 'break' && toLocalDate(s.startedAt) >= weekStartStr),
  [studySessions, weekStartStr]);

  // Sessiones de la ultima semana para el feed (reseteo semanal visual)
  const recentSessions = useMemo(() => 
    studySessions.filter(s => toLocalDate(s.startedAt) >= weekAgoStr),
  [studySessions, weekAgoStr]);

  const streak = useMemo(() => calculateStreak(weeklyStudyTime, settings?.dailyGoal ?? 240, settings?.dailyGoalHistory, settings?.initialDailyGoal), [weeklyStudyTime, settings?.dailyGoal, settings?.dailyGoalHistory, settings?.initialDailyGoal, format(new Date(), 'yyyy-MM-dd')]);




  const openPomodoroOptions = (event: React.MouseEvent) => {
    if(sessionType!=='pomodoro'||isRest||isTimerActive)return;
    event.preventDefault();
    setCustomMinutes(Math.max(1,Math.ceil(settings.pomodoroTime/60)));
    setTargetTime(clockValue(new Date(settings.pomodoroEndAt && settings.pomodoroEndAt>Date.now() ? settings.pomodoroEndAt : Date.now()+settings.pomodoroTime*1000)));
    setHeaderMenu({x:Math.max(12,Math.min(event.clientX,innerWidth-276)),y:Math.max(12,Math.min(event.clientY,innerHeight-216))});
  };
  const applyPomodoroMinutes = (mins: number) => {
    const m = Math.max(1, Math.min(120, Math.round(mins)));
    setCustomMinutes(m);
    setTargetTime(clockValue(new Date(Date.now()+m*60000)));
    updateSettings({ pomodoroTime: m * 60 });
    setSessionTime(0);
    toast.success(`Pomodoro ajustado a ${m} min`);
  };
  const previewTargetTime=(time:string)=>{
    setTargetTime(time);
    const result=deadlineForClock(time);
    if(!result.error)setCustomMinutes(Math.max(1,Math.ceil(result.seconds/60)));
  };
  const applyTargetTime = () => {
    const result = deadlineForClock(targetTime);
    if (result.error) { toast.error(result.error); return; }
    updateSettings({ pomodoroTime: result.seconds, pomodoroEndAt: result.deadline! });
    setSessionTime(0);
    setHeaderMenu(null);
    toast.success(`Pomodoro configurado hasta las ${targetTime}`);
  };
  const fmt = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`;
  };

  // Determine if current break should be long
  const pomoGoal2 = (settings.pomodoroGoal || 4) || 1;
  const isLongBreak = isRest && pomodoroSessions > 0 && pomodoroSessions % pomoGoal2 === 0;
  const currentBreakLimit = isLongBreak ? (settings.longBreakTime || 900) : (settings.shortBreakTime || 300);
  const restElapsed = isRest ? sessionTime : 0;
  const computedRest = Math.max(0, currentBreakLimit - restElapsed);
  const computedDisplay = sessionType === 'pomodoro' ? Math.max(0, (settings.pomodoroTime || 1500) - sessionTime) : sessionTime;

  useEffect(() => {
    if (isTimerActive && !isRest && sessionTime >= settings.pomodoroTime && !hasTriggeredRef.current && sessionType === 'pomodoro') {
      hasTriggeredRef.current = true;
      if(settings.soundEffects)playStudyAlarm('focus');
      setIsTimerActive(false);
      if (settings.notifications !== false && (settings as any).event_pomodoro !== false) {
        notifySessionComplete(settings.pomodoroTime / 60);
      }
      pendingSessionRef.current = {
        type: 'pomodoro',
        startedAt: new Date(Date.now() - sessionTime * 1000).toISOString(),
        endedAt: new Date().toISOString(),
        duration: sessionTime,
        taskId: activeTaskId || undefined,
                  subtaskId: activeSubtaskId || undefined,
                  taskTitle: activeTaskTitle,
        courseId: undefined,
        pauseCount: distractionCount,
        pauseDuration: accumulatedPauseTime - lastPauseTimeRef.current,
        plannedSessionId: activePlannedSessionId || undefined,
      };
      setEvalSessionId(null);
      setEvalPerception(7);
      setEvalDiscomfort(Math.min(10, distractionCount));
      setEvalMode('rendimiento');
      setEvalFreeText('');
      const ps = activePlannedSessionId ? (plannedSessions || []).find(p => p.id === activePlannedSessionId) : undefined;
      if (ps) setEvalPlanOutcome(ps.completed ? 'logrado' : 'no_logrado');
      setEvalVolmeter(detectPerformanceSuggestion({
        sessionType: 'pomodoro',
        durationSec: sessionTime,
        targetSec: settings.pomodoroTime || 1500,
        distractionCount,
        pauseDurationSec: accumulatedPauseTime - lastPauseTimeRef.current,
        plannedIntensity: ps?.intensity,
        scale: ps ? 10 : 20,
      }));
      if (activeTask) {
        setEvalTaskAction(activeTask.status === 'inicio' ? null : (activeTask.status === 'progreso' ? 'not_finished' : 'complete'));
        setEvalSubjects(courses.filter(c => activeTask.course === c.name).map(c => c.id));
        setShowSessionEval(true);
      } else if (ps) {
        // Sesión de estudio vinculada — mismo flujo de registro (eval con volmeter,
        // updatePlannedSession + unlink) pero con el recuadro personalizado 1-10
        setEvalSubjects([]);
        setShowSessionEval(true);
      } else {
        // Sin vínculo real (o vínculo perdido) → registro libre: nombre + materia opcional
        setEvalSubjects([]);
        setShowFreeStudyPrompt(true);
      }
      // Mark previous unevaluated session as distraction
      const prevPomodoros = studySessions
        .filter((s: StudySession) => s.type === 'pomodoro')
        .sort((a: StudySession, b: StudySession) => new Date(b.endedAt || b.startedAt).getTime() - new Date(a.endedAt || a.startedAt).getTime());
      if (prevPomodoros.length > 0) {
        const prev = prevPomodoros[0];
        if (prev.perception === undefined && prev.volmeter === undefined && !prev.isDistraction) {
          updateStudySession(prev.id, { isDistraction: true });
        }
      }
      setShowRestPrompt(false);
      lastPauseTimeRef.current = accumulatedPauseTime;
    }
    if (isRest || sessionType !== 'pomodoro') hasTriggeredRef.current = false;
  }, [sessionTime, isTimerActive, sessionType, isRest, settings.pomodoroTime, distractionCount, activeTaskId, tasks, updateTask]);

  useEffect(() => {
    if (isTimerActive && sessionType === 'chrono' && chronoGoal > 0) {
      const r = Math.floor(sessionTime / chronoGoal);
      if (r > 0 && r > lastChronoRoundRef.current) {
        lastChronoRoundRef.current = r;
        saveChronoRound(r);
        setChronoRounds(r);
      }
    }
  }, [sessionTime, isTimerActive, sessionType, chronoGoal, distractionCount]);

  useEffect(() => {
    if (sessionType === 'chrono' && !isTimerActive && sessionTime === 0) { lastChronoRoundRef.current = 0; saveChronoRound(0); }
  }, [sessionType, isTimerActive, sessionTime]);

  // Read linked task from localStorage (set by Tareas "Estudiar esta tarea").
  // Espera a la hidratación y consume el ID SIEMPRE que exista: sin ref de
  // "ya consumido" — ese ref era la dependencia invisible que impedía
  // vincular otra tarea después de desvincular con la X. La propia clave se
  // autolimpia al consumirla, así que no hay doble procesamiento posible.
  useEffect(() => {
    if (!hydrated) return;
    try {
      const taskId = localStorage.getItem('owa_study_task_id');
      if (!taskId) return;
      const found = (tasks || []).find(t => t && t.id === taskId);
      if (found && !taskLinkUnavailable(found)) {
        linkTaskToTimer(taskId);
        addNotification(`Estudiando: ${found.title}`, 'success');
      } else {
        addNotification(taskLinkUnavailable(found) || 'La tarea vinculada ya no existe.', 'info');
      }
      localStorage.removeItem('owa_study_task_id');
      localStorage.removeItem('owa_study_task_title');
    } catch (e) {
      console.error(e);
    }
  }, [hydrated, tasks]);

  useEffect(() => {
    if (isRest && restElapsed >= currentBreakLimit && !breakNotifiedRef.current) {
      breakNotifiedRef.current = true;
      addStudySession({
        type: 'break',
        startedAt: new Date(Date.now() - restElapsed * 1000).toISOString(),
        endedAt: new Date().toISOString(),
        duration: restElapsed,
        taskId: undefined,
        courseId: undefined,
        pauseCount: 0,
        pauseDuration: 0,
      });
      setIsRest(false);
      setSessionTime(0);
      setIsTimerActive(false);
      if (settings.notifications !== false && (settings as any).event_break !== false) {
        notifyBreakOver();
      }
      if(settings.soundEffects)playStudyAlarm('break');
      addNotification(isLongBreak ? 'Descanso largo completado' : 'Descanso completado', 'success');
    }
    if (!isRest) breakNotifiedRef.current = false;
  }, [sessionTime, isRest, currentBreakLimit, isLongBreak, addStudySession]);

  const unlinkTask = () => { 
    if (isTimerActive) return;
    unlinkTaskFromTimer();
    addNotification('Sesion completada', 'success'); 
  };

  // Linked planned session (plannedSessions + activePlannedSessionId via context)
  const linkedPlanSession = useMemo(
    () => (plannedSessions || []).find(s => s.id === activePlannedSessionId) || null,
    [plannedSessions, activePlannedSessionId]
  );
  const linkedPlanCourse = useMemo(
    () => (linkedPlanSession ? courses.find(c => c.id === linkedPlanSession.courseId) : null) || null,
    [linkedPlanSession, courses]
  );
  const [showUnlinkPlanConfirm, setShowUnlinkPlanConfirm] = useState(false);
  const [showUnlinkTaskConfirm, setShowUnlinkTaskConfirm] = useState(false);

  const handleReopenEval = (entryId: string) => {
    const session = studySessions.find(s => s.id === entryId);
    if (!session || (session.type !== 'pomodoro' && session.type !== 'chrono')) return;
    setEvalSessionId(entryId);
    const psReopen = session.plannedSessionId ? (plannedSessions || []).find(p => p.id === session.plannedSessionId) : undefined;
    setEvalVolmeter(session.volmeter ?? detectPerformanceSuggestion({
      sessionType: session.type,
      durationSec: session.duration,
      targetSec: session.type === 'chrono' ? (chronoGoal || 3600) : (settings.pomodoroTime || 1500),
      distractionCount: session.pauseCount,
      pauseDurationSec: session.pauseDuration,
      plannedIntensity: psReopen?.intensity,
      scale: session.plannedSessionId ? 10 : 20,
    }));
    setEvalFreeText('');
    setEvalPerception(session.perception ?? 7);
    setEvalDiscomfort(session.discomfort ?? Math.min(10, session.pauseCount || 0));
    setEvalMode(session.mode || 'rendimiento');
    const task = tasks.find(t => t.id === session.taskId);
    if (task) {
      setEvalTaskAction(task.status === 'inicio' ? null : (task.status === 'progreso' ? 'not_finished' : 'complete'));
      setEvalSubjects(courses.filter(c => task?.course === c.name).map(c => c.id));
      setShowSessionEval(true);
    } else {
      setEvalSubjects(session.subjects || []);
      setShowFreeStudyPrompt(true);
    }
  };

  const handleViewSession = (entryId: string) => {
    const session = studySessions.find(s => s.id === entryId);
    if (!session) return;
    setDetailSession(session);
    setShowSessionDetail(true);
  };

  const isBreakTime = isRest;
  const focusColor = settings.timerFocusColor || '#E11D48';
  const breakColor = settings.timerBreakColor || '#10B981';
  const longBreakColor = settings.timerLongBreakColor || '#F59E0B';
  const chronoColor = settings.timerChronoColor || '#3B82F6';
  const statusColor = isBreakTime ? (isLongBreak ? longBreakColor : breakColor) : (sessionType === 'chrono' ? chronoColor : focusColor);
  const statusText = !isTimerActive ? 'PAUSADO' : (isBreakTime ? 'DESCANSO' : 'ENFOQUE');
  const chronoRoundsNow = sessionType === 'chrono' && chronoGoal > 0 ? Math.floor(sessionTime / chronoGoal) : 0;

  const configuredDailyGoal = settings?.dailyGoal ?? 240;
  const dailyGoalMet = configuredDailyGoal > 0 && dailyStudyTime >= configuredDailyGoal * 60;
  const dailyGoalPercent = configuredDailyGoal > 0 ? Math.min(100, Math.max(0, dailyStudyTime / (configuredDailyGoal * 60) * 100)) : 0;

  const studyTotalSecs = focusPomodoroTime + focusChronoTime;
  const studyH = Math.floor(studyTotalSecs / 3600);
  const studyM = Math.floor((studyTotalSecs % 3600) / 60);
  const studyFormatted = studyH > 0 ? `${studyH}h ${studyM}m` : `${studyM}m`;

  const efficiencyPct = useMemo(() => {
    const weekAll = (studySessions || []).filter(s => s && toLocalDate(s.startedAt) >= weekStartStr && toLocalDate(s.startedAt) <= todayStr);
    let weekSessions = weekAll.filter(s => !s.isDistraction && s.type !== 'break');
    if (weekSessions.length === 0) {
      weekSessions = (recentSessions || []).filter(s => s && !s.isDistraction && s.type !== 'break');
    }
    const distSessions = weekAll.filter(s => s.isDistraction);
    const clamp = (v: number, mn: number, mx: number) => Math.max(mn, Math.min(v, mx));

    const focusSecs = weekSessions.reduce((acc, s) => acc + seconds(s.duration), 0);
    const pauseSecs = weekSessions.reduce((acc, s) => acc + seconds(s.pauseDuration), 0);
    const distSecs = distSessions.reduce((acc, s) => acc + seconds(s.duration), 0);
    const breakSecs = weekAll.filter(s => s.type === 'break')
      .reduce((acc, s) => acc + seconds(s.duration), 0);

    const dailyGoalSecs = (settings?.dailyGoal ?? 240) * 60;

    if (focusSecs <= 0 && weekSessions.length === 0) {
      if (weeklyStudySecs > 0) {
        return clamp(Math.round((weeklyStudySecs / Math.max(60, dailyGoalSecs)) * 75), 15, 95);
      }
      return 0;
    }

    const focusMin = focusSecs / 60;

    // ScoreMeta (tolerancia 95%, piso seguro para media geométrica)
    const scoreMeta = dailyGoalSecs > 0
      ? clamp(focusSecs / (dailyGoalSecs * 0.95), 0.12, 1)
      : 0.8;

    // ScoreEnfoque = eficiencia × penalización por distracciones REALES
    const totalOp = focusSecs + pauseSecs + distSecs;
    const eficiencia = totalOp > 0 ? focusSecs / totalOp : 1;
    const hoursStudy = focusMin / 60;
    const distPerHour = hoursStudy > 0 ? distSessions.length / hoursStudy : 0;
    const scoreEnfoque = clamp(eficiencia * Math.exp(-0.05 * distPerHour), 0.12, 1);

    // ScoreFlujo según duración promedio de bloques de estudio
    const studyBlocks = weekSessions.filter(s => s.type !== 'break');
    const avgBlockMin = studyBlocks.length > 0
      ? studyBlocks.reduce((acc, s) => acc + seconds(s.duration), 0) / studyBlocks.length / 60
      : 0;
    const longestBlock = Math.max(...studyBlocks.map(s => seconds(s.duration)), 0) / 60;
    const effectiveBlock = Math.max(avgBlockMin, longestBlock * 0.6);
    let scoreFlujo = 0.3;
    if (effectiveBlock <= 0) scoreFlujo = 0.3;
    else if (effectiveBlock < 5) scoreFlujo = clamp(0.3 + (effectiveBlock / 5) * 0.3, 0.3, 0.6);
    else if (effectiveBlock < 15) scoreFlujo = 0.6 + ((effectiveBlock - 5) / 10) * 0.35;
    else if (effectiveBlock <= 60) scoreFlujo = 0.95;
    else if (effectiveBlock <= 90) scoreFlujo = 0.85;
    else scoreFlujo = 0.7;

    // ScoreDescanso (ratio ideal 0.20)
    const ratioDescanso = focusMin > 0 ? (breakSecs / 60) / focusMin : 0;
    const scoreDescanso = focusMin > 0
      ? clamp(1 - Math.abs(ratioDescanso - 0.20) / 0.25, 0.2, 1)
      : 0.5;

    // ScorePercepcion — autoevaluación 1-20 (planificadas 1-10) con piso seguro
    const evaluatedSessions = weekSessions.filter(s => s.volmeter !== undefined && s.volmeter !== null);
    const scorePercepcion = evaluatedSessions.length > 0
      ? clamp(
          evaluatedSessions.reduce((sum, s) => sum + ((s.volmeter ?? 10) / (s.plannedSessionId ? 10 : 20)), 0) / evaluatedSessions.length,
          0.12,
          1
        )
      : 0.5;

    // IRE compuesto
    const hasRating = evaluatedSessions.length > 0;
    const ire = 100 *
      Math.pow(scoreMeta, hasRating ? 0.25 : 0.35) *
      Math.pow(scoreEnfoque, hasRating ? 0.25 : 0.35) *
      Math.pow(scoreFlujo, hasRating ? 0.15 : 0.20) *
      Math.pow(scoreDescanso, hasRating ? 0.08 : 0.10) *
      Math.pow(scorePercepcion, hasRating ? 0.27 : 0);

    return clamp(Math.round(ire), 0, 100);
  }, [studySessions, recentSessions, weeklyStudySecs, settings?.dailyGoal, weekStartStr, todayStr]);

  // Daily trend: compare today vs yesterday
  const yesterdayStr = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const yesterdayStudySecs = weeklyStudyTime[yesterdayStr] || 0;
  const yesterdaySessions = studySessions.filter(s => toLocalDate(s.startedAt) === yesterdayStr).length;
  // Compute this week's distraction count (resets Monday) from persisted studySessions
  const todayDistractionCount = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const mondayOffset = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - mondayOffset);
    weekStart.setHours(0, 0, 0, 0);
    const weekStartStr = format(weekStart, 'yyyy-MM-dd');
    return studySessions.filter(s => s.isDistraction && toLocalDate(s.startedAt) >= weekStartStr).length;
  }, [studySessions]);


  const activityFeed: ActivityEntry[] = useMemo(() => {
    const entries: ActivityEntry[] = [];
    const sortedSessions = [...recentSessions]
      .filter(s => !s.isDistraction)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, 15);
    
    for (const s of sortedSessions) {
      const isPomo = s.type === 'pomodoro';
      const pomGoal = settings.pomodoroTime;
      const isFull = isPomo ? s.duration >= pomGoal : s.duration > 0;
      const isHalf = isPomo ? s.duration >= pomGoal / 2 : true;
      let status: ActivityEntry['status'] = 'interrumpido';
      if (isFull) status = 'completado';
      else if (isHalf) status = 'mitad';
      
      let label = s.taskTitle || (s.type === 'pomodoro' ? 'Pomodoro' : (s.type === 'chrono' ? 'Cronómetro' : 'Descanso'));
      
      const completionTime = s.endedAt ? (() => { try { return format(new Date(s.endedAt), 'HH:mm'); } catch { return '—'; } })() : '—';
      
      entries.push({
        id: s.id,
        type: s.type as any,
        label,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        duration: s.duration,
        status: status as any,
        meta: completionTime,
        pauseCount: s.pauseCount || 0,
        pauseDuration: s.pauseDuration || 0,
        sessionEff: seconds(s.duration) + seconds(s.pauseDuration) > 0
          ? Math.round(100 * seconds(s.duration) / (seconds(s.duration) + seconds(s.pauseDuration)))
          : 100,
        sessionIre: (() => {
          const clamp = (v: number, mn: number, mx: number) => Math.max(mn, Math.min(v, mx));
          const dur = seconds(s.duration);
          const focusMin = dur / 60;
          const eff = dur + seconds(s.pauseDuration) > 0
            ? dur / (dur + seconds(s.pauseDuration)) : 1;
          // Pause clicks are not measured distractions.
          const pomGoal = settings.pomodoroTime;
          const sm = pomGoal > 0 ? clamp(dur / (pomGoal * 0.95), 0, 1) : 0.5;
          const se = clamp(eff, 0, 1);
          let sf = 0;
          if (focusMin < 5) sf = clamp(focusMin / 10, 0, 0.5);
          else if (focusMin < 15) sf = 0.5 + ((focusMin - 5) / 10) * 0.4;
          else if (focusMin <= 60) sf = 1;
          else if (focusMin <= 90) sf = 0.9;
          else sf = 0.7;
          const hasVol = s.volmeter !== undefined && s.volmeter !== null;
          const sp = hasVol ? ((s.volmeter ?? 10) / (s.plannedSessionId ? 10 : 20)) : 0.5;
          return Math.round(100 *
            Math.pow(sm, hasVol ? 0.30 : 0.40) *
            Math.pow(se, hasVol ? 0.28 : 0.35) *
            Math.pow(sf, hasVol ? 0.14 : 0.15) *
            Math.pow(clamp(sp, 0, 1), hasVol ? 0.28 : 0));
        })(),
        evaluated: s.perception !== undefined,
        volmeter: s.volmeter,
        perception: s.perception,
        discomfort: s.discomfort,
        mode: s.mode,
        isDistraction: s.isDistraction,
        plannedSessionId: s.plannedSessionId,
      });
    }
    return entries;
  }, [studySessions, settings.pomodoroTime]);

  const todayForestSessions = useMemo(
    () => (studySessions || []).filter(s => s && toLocalDate(s.startedAt) === todayStr),
    [studySessions, todayStr]
  );

  const [minuteTick, setMinuteTick] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const id = window.setInterval(() => setMinuteTick(Math.floor(Date.now() / 60000)), 30000);
    return () => window.clearInterval(id);
  }, []);

  const donutDataRaw = useMemo(() => [
    { name: 'Pomodoro', value: focusPomodoroTime, color: focusColor },
    { name: 'Cronómetro', value: focusChronoTime, color: chronoColor },
    { name: 'Descanso', value: breakTime, color: breakColor },
  ], [focusPomodoroTime, focusChronoTime, breakTime, focusColor, chronoColor, breakColor]);
  const totalDonut = focusPomodoroTime + focusChronoTime + breakTime;
  const donutGradient = useMemo(() => {
    if (totalDonut === 0) return 'conic-gradient(from -90deg, var(--bg-hover) 0deg 360deg)';
    const active = donutDataRaw.filter(d => d.value > 0);
    const N = active.length;
    if (N === 0) return 'conic-gradient(from -90deg, var(--bg-hover) 0deg 360deg)';
    const GAP_DEG = 2;
    if (N === 1) return `conic-gradient(from -90deg, ${active[0].color} 0deg 360deg)`;
    const available = 360 - N * GAP_DEG;
    let currentDeg = GAP_DEG / 2;
    const stops = [`transparent 0deg ${currentDeg}deg`];
    for (let i = 0; i < N; i++) {
      const segDeg = (active[i].value / totalDonut) * available;
      stops.push(`${active[i].color} ${currentDeg}deg ${currentDeg + segDeg}deg`);
      currentDeg += segDeg;
      if (i < N - 1) {
        stops.push(`transparent ${currentDeg}deg ${currentDeg + GAP_DEG}deg`);
        currentDeg += GAP_DEG;
      } else {
        stops.push(`transparent ${currentDeg}deg 360deg`);
      }
    }
    return `conic-gradient(from -90deg, ${stops.join(', ')})`;
  }, [donutDataRaw, totalDonut]);
  const studyClockStyle = (settings.studyClockStyle as ClockVisualStyle) || 'circular';
  const dailyGoalSecs = Math.max(900, (settings?.dailyGoal ?? 120) * 60);
  const weeklyBars = useMemo(() => {
    const out: { label: string; fullDay: string; dateKey: string; secs: number; isToday: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = subDays(new Date(), i);
      const key = format(d, 'yyyy-MM-dd');
      const dayLbl = format(d, 'EEEEE', { locale: es }).toUpperCase();
      const fullDay = format(d, 'EEE d MMM', { locale: es });
      out.push({ label: dayLbl, fullDay, dateKey: key, secs: weeklyStudyTime[key] || 0, isToday: i === 0 });
    }
    return out;
  }, [weeklyStudyTime, todayStr]);
  const maxWeeklyBarSecs = useMemo(
    () => Math.max(dailyGoalSecs, 1800, ...weeklyBars.map(b => b.secs)),
    [weeklyBars, dailyGoalSecs]
  );
  const weeklyAvgMins = useMemo(() => {
    const total = weeklyBars.reduce((acc, b) => acc + b.secs, 0);
    return Math.round(total / 7 / 60);
  }, [weeklyBars]);

  type UpcomingLinkableItem = {
    kind: 'session' | 'task';
    id: string;
    title: string;
    color?: string;
    meta: string;
    completed: boolean;
    isNow: boolean;
    sortKey: string;
  };

  const upcomingLinkables = useMemo<UpcomingLinkableItem[]>(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const parseHHMM = (str?: string) => {
      if (!str || !str.includes(':')) return null;
      const [h, m] = str.split(':').map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
    };

    const items: UpcomingLinkableItem[] = [];
    for (const ps of plannedSessions || []) {
      const isCurrent = activePlannedSessionId === ps.id;
      const dateStr = ps.date || todayStr;
      if (!isCurrent) {
        if (ps.completed) continue;
        if (dateStr < todayStr) continue;
      }
      const startM = parseHHMM(ps.startTime);
      const durM = Math.max(15, Number(ps.durationMinutes) || 30);
      const endM = startM !== null ? startM + durM : null;
      const isToday = dateStr === todayStr;
      // Exclude sessions scheduled earlier today whose time window already passed (vencidas)
      if (!isCurrent && isToday && endM !== null && nowMinutes > endM + 10) {
        continue;
      }
      const fmtHHMM = (mins: number) => {
        const mNorm = ((mins % 1440) + 1440) % 1440;
        return `${String(Math.floor(mNorm / 60)).padStart(2, '0')}:${String(mNorm % 60).padStart(2, '0')}`;
      };
      const isNow = Boolean(
        isToday &&
        !ps.completed &&
        startM !== null &&
        (endM !== null ? nowMinutes >= startM - 15 && nowMinutes <= endM + 10 : Math.abs(nowMinutes - startM) <= 30)
      );
      const course = courses.find(c => c.id === ps.courseId);
      const timeRange = ps.startTime && endM !== null ? `${ps.startTime}–${fmtHHMM(endM)}` : (ps.startTime || `${durM}m`);
      items.push({
        kind: 'session',
        id: ps.id,
        title: ps.title || course?.name || 'Sesión planificada',
        color: course?.color || '#3B82F6',
        meta: isToday ? `Hoy · ${timeRange}` : `${dateStr.slice(5)} · ${timeRange}`,
        completed: Boolean(ps.completed),
        isNow,
        sortKey: `${isCurrent ? '0' : ps.completed ? '3' : isNow ? '1' : '2'}-${dateStr}-${ps.startTime || '99:99'}`,
      });
    }

    for (const t of tasks) {
      const isCurrent = activeTaskId === t.id;
      if (!isCurrent && t.status === 'completado') continue;
      const due = t.dueDate ? t.dueDate.slice(0, 10) : '';
      // Exclude overdue tasks (vencidas) unless already linked
      if (!isCurrent && due) {
        if (due < todayStr) continue;
        if (due === todayStr && t.dueDate && t.dueDate.includes('T')) {
          const dueTs = new Date(t.dueDate).getTime();
          if (Number.isFinite(dueTs) && dueTs < nowMs) continue;
        }
      }
      const isDueToday = due === todayStr;
      items.push({
        kind: 'task',
        id: t.id,
        title: t.title,
        color: t.courseColor || '#8B5CF6',
        meta: due ? (isDueToday ? 'Entrega hoy' : `Entrega ${due.slice(5)}`) : (t.course || 'Tarea activa'),
        completed: t.status === 'completado',
        isNow: isDueToday && t.status !== 'completado',
        sortKey: `${isCurrent ? '0' : t.status === 'completado' ? '3' : isDueToday ? '1' : '2'}-${due || '9999-99-99'}-${t.title}`,
      });
    }

    items.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    return items.slice(0, 8);
  }, [plannedSessions, tasks, courses, todayStr, activeTaskId, activePlannedSessionId, minuteTick]);

  const handleUpcomingLinkAction = useCallback((item: UpcomingLinkableItem) => {
    const isCurrent = item.kind === 'session'
      ? activePlannedSessionId === item.id
      : activeTaskId === item.id;

    if (isCurrent) {
      if (item.kind === 'session') setShowUnlinkPlanConfirm(true);
      else setShowUnlinkTaskConfirm(true);
      return;
    }

    if (activePlannedSessionId || activeTaskId) {
      addNotification('Primero desvincula la sesión o tarea activa antes de vincular otra.', 'info');
      return;
    }

    if (item.completed) {
      addNotification('Este bloque ya está completado. Reábrelo para volver a vincularlo.', 'info');
      return;
    }

    if (item.kind === 'session') {
      linkPlannedSessionToTimer(item.id);
      addNotification(`Sesión vinculada: ${item.title}`, 'success');
    } else {
      linkTaskToTimer(item.id);
      addNotification(`Tarea vinculada: ${item.title}`, 'success');
    }
  }, [activePlannedSessionId, activeTaskId, linkPlannedSessionToTimer, linkTaskToTimer, addNotification]);

  return (
    <div className="page-container h-full flex flex-col study-workspace custom-scroll" style={{ position: 'relative', overflowY: 'auto', overflowX: 'hidden', minHeight: 0 }}>
      <div className="no-scrollbar" style={{ flex: 1, overflowY: 'auto', gap: 0, padding: '6px 0 16px 0' }}>

      {headerMenu && (
        <div
          className="pomodoro-options-menu"
          role="dialog"
          aria-label="Duración del pomodoro"
          style={{
            position: 'fixed',
            left: Math.max(12, Math.min(headerMenu.x, innerWidth - 292)),
            top: Math.max(12, Math.min(headerMenu.y, innerHeight - 256)),
            width: 276,
            zIndex: 100050,
          }}
          onClick={e => e.stopPropagation()}
        >
          <SessionFinishControl
            seconds={settings.pomodoroTime}
            onClose={() => setHeaderMenu(null)}
            onApply={timing => {
              updateSettings({ pomodoroTime: timing.seconds, pomodoroEndAt: timing.fixedEnd ? timing.deadline : undefined });
              setSessionTime(0);
              setHeaderMenu(null);
            }}
          />
        </div>
      )}

      {/* MAIN TWO-COLUMN DASHBOARD LAYOUT */}
      <div className="flex flex-col lg:flex-row gap-4 flex-1 min-h-0">

        {/* LEFT COLUMN: Timer & Bottom Statistics */}
        <div className="lg:flex-[1.6]" style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, minHeight: 0 }}>
          
          {/* TIMER PANEL — right-click opens Pomodoro duration customization */}
          <div
            className="bento-card pomodoro-timer-panel"
            onContextMenu={openPomodoroOptions}
            title={sessionType === 'pomodoro' && !isRest && !isTimerActive ? 'Clic derecho para personalizar duración del Pomodoro' : undefined}
            style={{
              flex: '0 0 auto',
              padding: isNarrow ? '14px 16px 14px' : '16px 22px 16px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              background: 'var(--canvas)',
              border: '1px solid var(--line)',
              borderRadius: 12,
              boxShadow: 'none',
            }}
          >
            {/* Top-right action buttons: General Stats panel icon + Emergente */}
            <div
              style={{
                position: 'absolute',
                top: isNarrow ? 12 : 14,
                right: isNarrow ? 12 : 16,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                zIndex: 2,
              }}
            >
              <button
                type="button"
                data-ui-control=""
                data-estudio-panel-btn=""
                onClick={toggleAnalytics}
                aria-label="Abrir panel completo de estadísticas"
                title="Abrir panel completo de estadísticas"
                style={{
                  width: 30,
                  height: 30,
                  padding: 0,
                  borderRadius: 8,
                  border: `1px solid ${showAnalytics ? 'color-mix(in srgb, var(--accent) 44%, var(--line))' : 'var(--line)'}`,
                  background: showAnalytics ? 'color-mix(in srgb, var(--accent) 14%, var(--surface-1))' : 'var(--surface-1)',
                  color: showAnalytics ? 'var(--accent)' : 'var(--ink-2)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  transition: 'all 140ms ease',
                }}
              >
                <BarChart3 size={14} />
              </button>
              <button
                type="button"
                data-ui-control=""
                data-estudio-floating-btn=""
                onClick={async () => {
                  if (floatingToggleBusy.current) return;
                  floatingToggleBusy.current = true;
                  try {
                    await invoke<boolean>('toggle_floating_timer');
                  } catch {
                    addNotification('No se pudo abrir o cerrar el contador. Vuelve a intentarlo.', 'error');
                  } finally {
                    floatingToggleBusy.current = false;
                  }
                }}
                aria-label="Contador emergente"
                title="Abrir o cerrar ventana emergente del contador"
                style={{
                  height: 30,
                  padding: isNarrow ? '0 8px' : '0 10px',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink-2)',
                  fontSize: 11.5,
                  fontWeight: 540,
                  letterSpacing: '-0.01em',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  transition: 'all 140ms ease',
                }}
              >
                <PictureInPicture2 size={13} />
                {!isNarrow && <span>Emergente</span>}
              </button>
            </div>

            {/* Mode Type Switcher */}
            <div style={{
              display: 'inline-flex',
              gap: 3,
              padding: 3,
              borderRadius: 10,
              background: 'var(--surface-1)',
              border: '1px solid var(--line)',
              marginBottom: 4,
            }}>
              {[
                { id: 'pomodoro', label: 'Pomodoro', icon: TomatoIcon },
                { id: 'chrono', label: 'Cronómetro', icon: Timer },
              ].map(mode => {
                const active = sessionType === mode.id && !isBreakTime;
                const blocked = (isTimerActive || isBreakTime || sessionTime > 0) && !active;
                const Icon = mode.icon;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => handleTypeChange(mode.id as any)}
                    style={{
                      padding: isNarrow ? '5px 11px' : '5px 14px',
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: active ? 580 : 470,
                      letterSpacing: '-0.01em',
                      cursor: blocked ? 'not-allowed' : 'pointer',
                      border: active ? `1px solid color-mix(in srgb, ${statusColor} 38%, var(--line-strong))` : '1px solid transparent',
                      background: active ? 'var(--canvas)' : 'transparent',
                      color: active ? 'var(--ink)' : 'var(--ink-3)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      transition: 'all 150ms ease',
                      opacity: blocked ? 0.38 : 1,
                    }}
                  >
                    <Icon size={isNarrow ? 12.5 : 13.5} color={active ? statusColor : 'currentColor'} />
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Dynamic Clock Face (Circular, Wall, Minimal, LED) */}
            <div className="study-timer-face" style={{ position: 'relative', margin: '4px 0 4px', height: 228, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <StudyClockFace
                styleType={studyClockStyle}
                timeStr={isBreakTime ? fmt(computedRest) : fmt(computedDisplay)}
                displaySeconds={isBreakTime ? computedRest : computedDisplay}
                totalSeconds={isBreakTime ? currentBreakLimit : (settings.pomodoroTime || 1500)}
                isPomodoro={sessionType === 'pomodoro'}
                isBreak={isBreakTime}
                isActive={isTimerActive}
                color={statusColor}
                fontKey={settings.floatingFont || 'led'}
                subLabel={statusText}
              />

              {/* Edge-to-edge progress dots for non-circular styles */}
              {(studyClockStyle === 'led' || studyClockStyle === 'minimal') && sessionType === 'pomodoro' && !isBreakTime && (
                <div style={{ position: 'absolute', top: '100%', left: '10%', right: '10%', marginTop: 4, display: 'flex', gap: dotStep > 1 ? 1 : 2, justifyContent: 'space-between', pointerEvents: 'none' }}>
                  {Array.from({ length: Math.ceil(60 / dotStep) }, (_, i) => {
                    const idx = i * dotStep;
                    const nextIdx = Math.min(idx + dotStep - 1, 59);
                    const filled = sessionTime >= ((settings.pomodoroTime || 1500) / 60) * (nextIdx + 1);
                    return (
                      <div key={i} style={{
                        flex: 1, height: 3, borderRadius: 1.5,
                        background: filled ? statusColor : 'var(--surface-2)',
                        transition: 'background 200ms',
                      }} />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Unified Connection Strip: Sesión · Tarea · Subtarea */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8, minHeight: 26 }}>
              {linkedPlanSession && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    maxWidth: 270,
                    padding: '4px 6px 4px 10px',
                    borderRadius: 999,
                    border: `1px solid color-mix(in srgb, ${linkedPlanCourse?.color || statusColor} 35%, var(--line))`,
                    background: 'var(--surface-1)',
                  }}
                >
                  <button
                    type="button"
                    className="unstyled-btn"
                    onClick={() => { if (linkedPlanSession.groupId || linkedPlanSession.topicId) navigateToCourse(linkedPlanSession.courseId, linkedPlanSession.groupId || undefined, linkedPlanSession.topicId || undefined); }}
                    title={linkedPlanSession.groupId || linkedPlanSession.topicId ? 'Ir al tema o agrupación' : 'Sesión vinculada'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      minWidth: 0,
                      cursor: (linkedPlanSession.groupId || linkedPlanSession.topicId) ? 'pointer' : 'default',
                    }}
                  >
                    <span style={{ width: 5.5, height: 5.5, borderRadius: '50%', background: linkedPlanCourse?.color || statusColor, flexShrink: 0 }} />
                    <span style={{ fontSize: 9.5, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.07em', color: linkedPlanCourse?.color || statusColor, fontFamily: 'var(--font-mono)', flexShrink: 0 }}>Sesión</span>
                    <span style={{ fontSize: 11.5, fontWeight: 540, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linkedPlanSession.title || 'Sesión'}</span>
                  </button>
                  <button
                    type="button"
                    className="unstyled-btn"
                    onClick={() => setShowUnlinkPlanConfirm(true)}
                    title="Desvincular sesión"
                    aria-label="Desvincular sesión"
                    style={{
                      width: 18, height: 18, borderRadius: '50%',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      color: 'var(--ink-3)', cursor: 'pointer', flexShrink: 0,
                    }}
                  >
                    <X size={11} strokeWidth={2.2} />
                  </button>
                </div>
              )}

              {activeTask && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    maxWidth: 300,
                    padding: '4px 6px 4px 10px',
                    borderRadius: 999,
                    background: 'var(--surface-1)',
                    border: `1px solid color-mix(in srgb, ${activeTask.courseColor || statusColor} 30%, var(--line))`,
                  }}
                >
                  <span style={{ width: 5.5, height: 5.5, borderRadius: '50%', background: activeTask.courseColor || statusColor, flexShrink: 0 }} />
                  <span style={{ fontSize: 9.5, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                    {activeSubtask ? 'Subtarea' : 'Tarea'}
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 530, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {activeSubtask ? `${activeSubtask.title} · ${activeTask.title}` : activeTask.title}
                  </span>
                  <button
                    type="button"
                    className="unstyled-btn"
                    onClick={() => setShowUnlinkTaskConfirm(true)}
                    title="Desvincular tarea"
                    aria-label="Desvincular tarea"
                    style={{
                      width: 18, height: 18, borderRadius: '50%',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      color: 'var(--ink-3)', cursor: 'pointer', flexShrink: 0,
                    }}
                  >
                    <X size={11} strokeWidth={2.2} />
                  </button>
                </div>
              )}

              {activeTask?.sourceNoteId && (
                <button
                  type="button"
                  className="btn-secondary"
                  aria-label="Abrir apunte de la tarea"
                  onClick={() => { sessionStorage.setItem('apheka_open_note', activeTask.sourceNoteId!); window.dispatchEvent(new Event('apheka:open-note')); setNavigateTo('apuntes'); }}
                  style={{ padding: '4px 10px', fontSize: 11, minHeight: 26 }}
                >
                  Abrir apunte
                </button>
              )}

              {!activeTask && !linkedPlanSession && (
                <span style={{ fontSize: 11, fontWeight: 450, color: 'var(--ink-3)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Link2 size={11.5} style={{ opacity: 0.7 }} />
                  Sin tarea ni sesión vinculada
                </span>
              )}
            </div>

            {/* Primary Transport Controls */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: isNarrow ? 18 : 24, marginTop: 14, marginBottom: 2 }}>
              <div style={{ position: 'relative', width: resetSize, height: resetSize }}>
                {isBreakTime && isTimerActive && (() => {
                  const totalBreak = isLongBreak && settings.longBreakTime ? settings.longBreakTime : (settings.shortBreakTime || 300);
                  const pct = Math.min(100, Math.max(0, Math.round((sessionTime / totalBreak) * 100)));
                  const r = resetSize / 2 - 3;
                  const circ = 2 * Math.PI * r;
                  const offset = circ - (pct / 100) * circ;
                  return (
                    <svg width={resetSize} height={resetSize} style={{ position: 'absolute', top: 0, left: 0, transform: 'rotate(-90deg)' }}>
                      <circle cx={resetSize / 2} cy={resetSize / 2} r={r} fill="none" stroke="rgba(245,158,11,0.15)" strokeWidth={2.5} />
                      <circle cx={resetSize / 2} cy={resetSize / 2} r={r} fill="none" stroke="#F59E0B" strokeWidth={2.5} strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round" style={{ transition: 'stroke-dashoffset 400ms ease' }} />
                    </svg>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => { if (isTimerActive && !isBreakTime) return; setShowResetConfirm(true); }}
                  style={{
                    width: resetSize, height: resetSize, borderRadius: '50%',
                    cursor: isTimerActive && !isBreakTime ? 'not-allowed' : 'pointer',
                    border: isBreakTime && isTimerActive ? '1px solid #F59E0B50' : '1px solid var(--line)',
                    background: isBreakTime && isTimerActive ? '#F59E0B10' : 'var(--surface-1)',
                    color: isTimerActive && !isBreakTime ? 'var(--ink-3)' : (isBreakTime && isTimerActive ? '#F59E0B' : 'var(--ink-2)'),
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    transition: 'all 160ms',
                    opacity: isTimerActive && !isBreakTime ? 0.35 : 1,
                    position: 'relative',
                  }}
                  title={isTimerActive && !isBreakTime ? 'No puedes reiniciar mientras el temporizador está corriendo' : 'Reiniciar'}
                >
                  <RotateCcw size={resetIcon} />
                </button>
              </div>
              
              <button
                type="button"
                aria-label={isTimerActive ? 'Pausar temporizador' : 'Iniciar temporizador'}
                onClick={handleToggle}
                style={{
                  width: controlSize,
                  height: controlSize,
                  borderRadius: '50%',
                  cursor: 'pointer',
                  border: `1.5px solid color-mix(in srgb, ${statusColor} 60%, transparent)`,
                  background: `color-mix(in srgb, ${statusColor} ${isTimerActive ? '20%' : '14%'}, var(--canvas))`,
                  color: statusColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: isTimerActive ? `0 0 0 4px color-mix(in srgb, ${statusColor} 12%, transparent)` : 'none',
                  transition: 'background 160ms, border-color 160ms, box-shadow 200ms, transform 120ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = `color-mix(in srgb, ${statusColor} 24%, var(--canvas))`; e.currentTarget.style.borderColor = statusColor; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = `color-mix(in srgb, ${statusColor} ${isTimerActive ? '20%' : '14%'}, var(--canvas))`; e.currentTarget.style.borderColor = `color-mix(in srgb, ${statusColor} 60%, transparent)`; }}
              >
                {isTimerActive ? <Pause size={controlIcon} fill="currentColor" /> : <Play size={controlIcon} fill="currentColor" style={{ marginLeft: isNarrow ? 2 : 3 }} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (sessionTime < 60 || isBreakTime) return;
                  setIsTimerActive(false);
                  const nowSessionTime = sessionTime;
                  if (sessionType === 'pomodoro' && nowSessionTime < (settings.pomodoroTime || 1500) * 0.5) {
                    setSessionTime(0);
                    hasTriggeredRef.current = false;
                    addNotification('Sesión menor al 50%, reiniciando pomodoro', 'info');
                    return;
                  }
                  pendingSessionRef.current = {
                    type: sessionType,
                    startedAt: new Date(Date.now() - nowSessionTime * 1000).toISOString(),
                    endedAt: new Date().toISOString(),
                    duration: nowSessionTime,
                    taskId: activeTaskId || undefined,
                    subtaskId: activeSubtaskId || undefined,
                    taskTitle: activeTaskTitle,
                    courseId: undefined,
                    pauseCount: distractionCount,
                    pauseDuration: accumulatedPauseTime,
                    plannedSessionId: activePlannedSessionId || undefined,
                  };
                  hasTriggeredRef.current = false;
                  if (sessionType === 'chrono') {
                    lastChronoRoundRef.current = chronoGoal > 0 ? Math.floor(nowSessionTime / chronoGoal) : 0;
                    saveChronoRound(lastChronoRoundRef.current);
                  }
                  lastPauseTimeRef.current = accumulatedPauseTime;
                  setEvalSessionId(null);
                  setEvalFreeText('');
                  const psManual = activePlannedSessionId ? (plannedSessions || []).find(p => p.id === activePlannedSessionId) : undefined;
                  if (psManual) setEvalPlanOutcome(psManual.completed ? 'logrado' : 'no_logrado');
                  setEvalVolmeter(detectPerformanceSuggestion({
                    sessionType,
                    durationSec: nowSessionTime,
                    targetSec: sessionType === 'chrono' ? (chronoGoal || 3600) : (settings.pomodoroTime || 1500),
                    distractionCount,
                    pauseDurationSec: accumulatedPauseTime,
                    plannedIntensity: psManual?.intensity,
                    scale: psManual ? 10 : 20,
                  }));
                  if (activeTask) {
                    setEvalTaskAction(activeTask.status === 'inicio' ? null : (activeTask.status === 'progreso' ? 'not_finished' : 'complete'));
                    setEvalSubjects(courses.filter(c => activeTask.course === c.name).map(c => c.id));
                    setShowSessionEval(true);
                  } else if (linkedPlanSession) {
                    setEvalSubjects([]);
                    setShowSessionEval(true);
                  } else {
                    setEvalSubjects([]);
                    setShowFreeStudyPrompt(true);
                  }
                }}
                style={{
                  width: resetSize, height: resetSize, borderRadius: '50%',
                  cursor: sessionTime >= 60 && !isBreakTime ? 'pointer' : 'not-allowed',
                  border: sessionTime >= 60 && !isBreakTime ? '1px solid #10B98155' : '1px solid var(--line)',
                  background: sessionTime >= 60 && !isBreakTime ? '#10B98114' : 'var(--surface-1)',
                  color: sessionTime >= 60 && !isBreakTime ? '#10B981' : 'var(--ink-3)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 160ms', opacity: sessionTime >= 60 ? 1 : 0.4,
                }}
                title={sessionTime < 60 ? 'Espera al menos 1 minuto' : 'Completar sesión'}
              >
                <CheckCircle size={20} strokeWidth={2.1} />
              </button>
            </div>
          </div>

          {/* COMPACT CHARTS ROW */}
          <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : 'minmax(0, 1.12fr) minmax(0, 0.88fr)', gap: 14, alignItems: 'stretch' }}>
            
            {/* Donut Chart - distribution */}
            <div className="bento-card" style={{ padding: '15px 17px', display: 'flex', flexDirection: 'column', background: 'var(--canvas)', border: '1px solid var(--line)', borderRadius: 12 }}>
              <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.08em', textTransform: 'uppercase', fontFamily: 'var(--font-mono)', marginBottom: 11 }}>Distribución</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 15 }}>
                <div style={{ width: 104, height: 104, flexShrink: 0 }}>
                  <div style={{
                    width: '100%', height: '100%', borderRadius: '50%',
                    background: donutGradient,
                    mask: 'radial-gradient(circle at 52px 52px, transparent 30px, #000 30px 44px, transparent 44px)',
                    WebkitMask: 'radial-gradient(circle at 52px 52px, transparent 30px, #000 30px 44px, transparent 44px)',
                    willChange: 'transform',
                    backfaceVisibility: 'hidden',
                    transform: 'translateZ(0)',
                  }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
                  {donutDataRaw.map(d => {
                    const pct = totalDonut > 0 ? Math.round((d.value / totalDonut) * 100) : 0;
                    return (
                      <div key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <div style={{ width: 6, height: 6, borderRadius: '50%', background: d.color, flexShrink: 0 }} />
                        <span style={{ fontSize: 11.5, color: 'var(--ink)', fontWeight: 500 }}>{d.name}</span>
                        <span style={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', marginLeft: 'auto' }}>{pct}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* PROGRESS TODAY + STREAK (refined compact card, no empty middle gap) */}
            {(() => {
              const waveAccent = settings?.accentColor || 'var(--accent)';
              const wavePct = Math.max(0, Math.min(100, Math.round(dailyGoalPercent)));
              const fillH = wavePct <= 0 ? 0 : Math.max(12, wavePct);
              const goalMinsToday = settings?.dailyGoal ?? 240;
              const remainingMins = Math.max(0, Math.ceil((goalMinsToday * 60 - dailyStudyTime) / 60));
              return (
                <div className="bento-card" style={{
                  padding: '15px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8,
                  background: 'var(--canvas)',
                  border: `1px solid ${dailyGoalMet ? `color-mix(in srgb, ${waveAccent} 45%, var(--line))` : 'var(--line)'}`,
                  borderRadius: 12,
                  position: 'relative', overflow: 'hidden',
                }}>
                  {/* Single-color rising liquid layer */}
                  {fillH > 0 && (
                    <div aria-hidden="true" style={{
                      position: 'absolute', left: 0, right: 0, bottom: 0,
                      height: `${fillH}%`,
                      transition: 'height 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                      pointerEvents: 'none', zIndex: 0,
                    }}>
                      <div style={{ position: 'absolute', top: -8, left: 0, right: 0, height: 10, overflow: 'hidden' }}>
                        <svg className="west-liquid-wave-track" viewBox="0 0 240 10" preserveAspectRatio="none">
                          <path
                            d="M0 5 Q 30 0, 60 5 T 120 5 T 180 5 T 240 5 L 240 10 L 0 10 Z"
                            fill={waveAccent}
                            fillOpacity={0.14}
                          />
                        </svg>
                      </div>
                      <div style={{
                        width: '100%', height: '100%',
                        background: `linear-gradient(180deg, color-mix(in srgb, ${waveAccent} 14%, transparent) 0%, color-mix(in srgb, ${waveAccent} 24%, transparent) 100%)`,
                      }} />
                    </div>
                  )}

                  <div style={{ position: 'relative', zIndex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '0.08em', textTransform: 'uppercase', fontFamily: 'var(--font-mono)' }}>Progreso de Hoy</span>
                    <span style={{
                      fontSize: 10.5, fontWeight: 620, fontFamily: 'var(--font-mono)',
                      color: dailyGoalMet ? waveAccent : 'var(--ink-2)',
                      background: dailyGoalMet ? `color-mix(in srgb, ${waveAccent} 14%, var(--canvas))` : 'var(--surface-1)',
                      border: `1px solid ${dailyGoalMet ? `color-mix(in srgb, ${waveAccent} 36%, var(--line))` : 'var(--line-soft)'}`,
                      padding: '2px 7px', borderRadius: 6,
                    }}>
                      {dailyGoalMet ? 'META' : `${wavePct}%`}
                    </span>
                  </div>

                  <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                        <span style={{ fontSize: 25, fontWeight: 620, color: 'var(--ink)', fontFamily: 'var(--font-primary)', letterSpacing: '-0.025em', fontVariantNumeric: 'tabular-nums', lineHeight: 1.05 }}>
                          {Math.floor(dailyStudyTime / 3600)}<span style={{ fontSize: 12.5, fontWeight: 450, color: 'var(--ink-3)', marginLeft: 1, marginRight: 4 }}>h</span>
                          {Math.floor((dailyStudyTime % 3600) / 60)}<span style={{ fontSize: 12.5, fontWeight: 450, color: 'var(--ink-3)', marginLeft: 1 }}>m</span>
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>/ {goalMinsToday}m</span>
                      </div>
                      <span style={{ fontSize: 10, color: dailyGoalMet ? waveAccent : 'var(--ink-3)', fontFamily: 'var(--font-mono)', fontWeight: 560 }}>
                        {dailyGoalMet ? '¡Objetivo logrado!' : `Faltan ${remainingMins}m`}
                      </span>
                    </div>

                    {/* Sleek horizontal progress track */}
                    <div style={{
                      width: '100%', height: 6, borderRadius: 999,
                      background: 'var(--surface-2)', overflow: 'hidden',
                      border: '1px solid var(--line-soft)',
                    }}>
                      <div style={{
                        width: `${wavePct}%`, height: '100%', borderRadius: 999,
                        background: `linear-gradient(90deg, color-mix(in srgb, ${waveAccent} 78%, #fff), ${waveAccent})`,
                        transition: 'width 480ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }} />
                    </div>
                  </div>

                  <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 6, paddingTop: 2, borderTop: '1px solid var(--line-soft)' }}>
                    <Flame size={11} color={dailyGoalMet ? '#F59E0B' : 'var(--ink-3)'} fill={dailyGoalMet ? '#F59E0B' : 'none'} />
                    <span style={{ fontSize: 11, fontWeight: 560, color: dailyGoalMet ? '#F59E0B' : 'var(--ink-2)' }}>
                      {streak} {streak === 1 ? 'día' : 'días'}
                    </span>
                    <span style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                      Mes: {monthlyStudyFormatted}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* INTERACTIVE PIXEL-ART RPG FOREST */}
          <StudyForestRPG
            todaySessions={todayForestSessions}
            isRunning={isTimerActive}
            sessionTime={sessionTime}
            targetSeconds={
              isBreakTime
                ? Math.max(300, settings?.shortBreakTime ?? 300)
                : sessionType === 'chrono'
                  ? Math.max(900, chronoGoal || 1800)
                  : Math.max(300, pomodoroGoal || (settings?.pomodoroTime ?? 1500))
            }
            mode={isBreakTime ? 'descanso' : sessionType === 'chrono' ? 'cronometro' : 'pomodoro'}
          />
        </div>

        {/* RIGHT COLUMN (LATERAL): Resumen Operativo + Próximas sesiones · Actividad · Estadísticas/Ventana */}
        <div className="lg:flex-[1.28] estudio-stats" style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, width: '100%', boxSizing: 'border-box' }}>

          {/* TOP ROW: Resumen Operativo + Próximas sesiones y tareas listas para vincular */}
          <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : 'minmax(0, 1.15fr) minmax(0, 1fr)', gap: 12, alignItems: 'stretch', width: '100%', boxSizing: 'border-box' }}>
            {/* Resumen Operativo */}
            <div className="bento-card" data-estudio-resumen="" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 11, background: 'var(--canvas)', border: '1px solid var(--line)', borderRadius: 12, minWidth: 0, boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 10.5, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.08em', fontFamily: 'var(--font-mono)' }}>
                  Resumen Operativo
                </span>
                <span style={{ fontSize: 10, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>Semana</span>
              </div>

              <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden', background: 'var(--surface-1)' }}>
                <div style={{ padding: '11px 11px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5, borderRight: '1px solid var(--line-soft)', borderBottom: '1px solid var(--line-soft)', minWidth: 0 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 8.8, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.015em', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                    <Clock size={11} style={{ color: statusColor, flexShrink: 0 }} /> Estudio
                  </span>
                  <span style={{ fontSize: 21, fontWeight: 620, letterSpacing: '-0.025em', color: 'var(--ink)', fontFamily: 'var(--font-primary)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{weeklyStudyFormatted}</span>
                </div>

                <div style={{ padding: '11px 11px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5, borderBottom: '1px solid var(--line-soft)', minWidth: 0 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 8.8, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.015em', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                    <CheckCircle size={11} style={{ color: '#8B5CF6', flexShrink: 0 }} /> Sesiones
                  </span>
                  <span style={{ fontSize: 21, fontWeight: 620, letterSpacing: '-0.025em', color: 'var(--ink)', fontFamily: 'var(--font-primary)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{weeklySessions.length}</span>
                </div>

                <div style={{ padding: '11px 11px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5, borderRight: '1px solid var(--line-soft)', minWidth: 0 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 8.8, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.015em', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                    <Zap size={11} style={{ color: efficiencyPct >= 80 ? '#10B981' : efficiencyPct >= 50 ? '#F59E0B' : '#EF4444', flexShrink: 0 }} /> Rendimiento
                  </span>
                  <span style={{ fontSize: 21, fontWeight: 620, letterSpacing: '-0.025em', color: efficiencyPct >= 80 ? '#10B981' : efficiencyPct >= 50 ? 'var(--ink)' : '#EF4444', fontFamily: 'var(--font-primary)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{efficiencyPct}%</span>
                </div>

                <div style={{ padding: '11px 11px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5, minWidth: 0 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 8.8, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.015em', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
                    <AlertTriangle size={11} style={{ color: todayDistractionCount > 0 ? '#EF4444' : 'var(--ink-3)', flexShrink: 0 }} /> Distracciones
                  </span>
                  <span style={{ fontSize: 21, fontWeight: 620, letterSpacing: '-0.025em', color: 'var(--ink)', fontFamily: 'var(--font-primary)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{todayDistractionCount}</span>
                </div>
              </div>
            </div>

            {/* Próximas sesiones y tareas listas para vincular */}
            <div className="bento-card" data-estudio-upcoming="" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 9, background: 'var(--canvas)', border: '1px solid var(--line)', borderRadius: 12, minWidth: 0, boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 10.5, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.08em', fontFamily: 'var(--font-mono)' }}>
                  Próximas sesiones
                </span>
                <span style={{ fontSize: 10, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                  {upcomingLinkables.length} {upcomingLinkables.length === 1 ? 'bloque' : 'bloques'}
                </span>
              </div>

              <div className="no-scrollbar" style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 158, overflowY: 'auto' }}>
                {upcomingLinkables.length > 0 ? upcomingLinkables.map(item => {
                  const isCurrent = item.kind === 'session'
                    ? activePlannedSessionId === item.id
                    : activeTaskId === item.id;
                  const itemAccent = item.color || statusColor;
                  return (
                    <div
                      key={`${item.kind}-${item.id}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '7px 9px',
                        borderRadius: 8,
                        border: isCurrent
                          ? `1px solid color-mix(in srgb, ${itemAccent} 55%, var(--line))`
                          : item.isNow
                            ? `1px solid color-mix(in srgb, ${itemAccent} 45%, var(--line))`
                            : '1px solid var(--line-soft)',
                        background: isCurrent
                          ? `color-mix(in srgb, ${itemAccent} 10%, var(--surface-1))`
                          : item.isNow
                            ? `color-mix(in srgb, ${itemAccent} 6%, var(--surface-1))`
                            : 'var(--surface-1)',
                        boxShadow: item.isNow && !item.completed
                          ? `0 0 0 1px color-mix(in srgb, ${itemAccent} 22%, transparent), 0 0 14px color-mix(in srgb, ${itemAccent} 16%, transparent)`
                          : 'none',
                        opacity: item.completed ? 0.68 : 1,
                        transition: 'border-color 140ms ease, box-shadow 180ms ease',
                      }}
                    >
                      <span style={{
                        width: 6, height: 6, borderRadius: item.kind === 'session' ? '50%' : 2,
                        background: itemAccent, flexShrink: 0,
                        boxShadow: item.isNow ? `0 0 8px ${itemAccent}` : 'none',
                      }} />
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          <span style={{
                            fontSize: 9, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.05em',
                            fontFamily: 'var(--font-mono)',
                            padding: '1px 5px', borderRadius: 4, flexShrink: 0,
                            background: item.kind === 'session'
                              ? `color-mix(in srgb, ${itemAccent} 14%, transparent)`
                              : 'var(--surface-2)',
                            color: item.kind === 'session' ? itemAccent : 'var(--ink-2)',
                          }}>
                            {item.kind === 'session' ? 'Sesión' : 'Tarea'}
                          </span>
                          <span style={{
                            fontSize: 11.5, fontWeight: 540, color: 'var(--ink)',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            textDecoration: item.completed ? 'line-through' : 'none',
                          }}>
                            {item.title}
                          </span>
                        </div>
                        <span style={{ fontSize: 10, color: item.isNow ? itemAccent : 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                          {item.meta}{item.isNow ? ' · En horario' : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpcomingLinkAction(item)}
                        style={{
                          height: 25, padding: '0 8px', borderRadius: 6, flexShrink: 0,
                          fontSize: 10.5, fontWeight: 580, cursor: 'pointer',
                          border: isCurrent
                            ? `1px solid color-mix(in srgb, ${itemAccent} 48%, var(--line))`
                            : '1px solid var(--line)',
                          background: 'var(--canvas)',
                          color: isCurrent ? itemAccent : 'var(--ink-2)',
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          transition: 'all 130ms ease',
                        }}
                        title={
                          isCurrent
                            ? 'Desvincular del contador'
                            : item.completed
                              ? 'Ya completada — reabre para vincular'
                              : 'Vincular al contador'
                        }
                      >
                        {isCurrent ? <Check size={11} /> : <Link2 size={11} />}
                        <span>{isCurrent ? 'Activa' : item.completed ? 'Lista' : 'Vincular'}</span>
                      </button>
                    </div>
                  );
                }) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '24px 10px', textAlign: 'center', color: 'var(--ink-3)' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 520, color: 'var(--ink-2)' }}>Sin bloques planificados</span>
                    <span style={{ fontSize: 10.5, lineHeight: 1.4 }}>Programa una sesión o tarea para vincularla aquí.</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* COMPACT ACTIVITY HISTORY CARD */}
          <div className="bento-card" data-estudio-activity="" style={{ flex: '0 0 auto', padding: '16px 18px', display: 'flex', flexDirection: 'column', background: 'var(--canvas)', border: '1px solid var(--line)', borderRadius: 12, width: '100%', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 10.5, fontWeight: 620, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.08em', fontFamily: 'var(--font-mono)' }}>
                  Actividad de hoy
                </span>
                <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>· {activityFeed.length} bloques</span>
              </div>
              {activityFeed.length > 0 && (
                <button type="button" onClick={() => setShowAllActivity(true)} style={{ fontSize: 11, fontWeight: 550, color: 'var(--ink-2)', background: 'var(--surface-1)', border: '1px solid var(--line)', cursor: 'pointer', padding: '4px 10px', borderRadius: 6, transition: 'all 140ms' }}>
                  Ver todo
                </button>
              )}
            </div>
            
            {activityFeed.length > 0 && (
              <div className="hidden lg:flex" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px 8px', fontSize: 9.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)', borderBottom: '1px solid var(--line-soft)', marginBottom: 4 }}>
                <span style={{ width: 26, flexShrink: 0 }} />
                <span style={{ width: 58, flexShrink: 0 }}>Tiempo</span>
                <span style={{ flex: 1 }}>Progreso</span>
                <span style={{ width: 32, textAlign: 'center', flexShrink: 0 }}>Rend.</span>
                <span style={{ width: 46, textAlign: 'center', flexShrink: 0 }}>Escala</span>
              </div>
            )}

            <div className="no-scrollbar" style={{ maxHeight: 196, overflowY: 'auto' }}>
              {activityFeed.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {activityFeed.slice(0, 4).map((entry, i) => {
                    const isPomo = entry.type === 'pomodoro';
                    const isChrono = entry.type === 'chrono';
                    const isBreakEntry = entry.type === 'break';
                    const c = isPomo ? focusColor : isChrono ? chronoColor : breakColor;
                    const Icon = isPomo ? TomatoIcon : isBreakEntry ? Coffee : Timer;
                    const mins = Math.floor(entry.duration / 60);
                    const secs = entry.duration % 60;
                    const eff = entry.sessionIre ?? entry.sessionEff ?? 100;
                    const effColor = eff >= 80 ? '#10B981' : eff >= 50 ? '#F59E0B' : '#EF4444';
                    const vm = entry.volmeter != null && entry.volmeter !== undefined
                      ? (entry.volmeter <= 10 ? entry.volmeter * 2 : entry.volmeter)
                      : Math.round(eff / 5);
                    const isDist = entry.isDistraction;
                    const planSess = entry.plannedSessionId ? (plannedSessions || []).find(p => p.id === entry.plannedSessionId) : null;
                    const planCol = planSess ? (courses.find(c => c.id === planSess.courseId)?.color || null) : null;
                    const isStudyEntry = !!planSess;
                    const vmNorm = isStudyEntry ? Math.max(1, Math.min(10, entry.volmeter ?? Math.round(eff / 10))) : vm;
                    return (
                        <div key={entry.id || i}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 8,
                          padding: '8px 8px',
                          opacity: isDist ? 0.5 : 1,
                          borderBottom: i < Math.min(activityFeed.length, 4) - 1 ? '1px solid var(--line-soft)' : 'none',
                        }}>
                        <div style={{ width: 26, height: 26, borderRadius: 7, background: isDist ? 'rgba(245,158,11,0.08)' : `${c}12`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {isDist ? <Coffee size={12} color="#F59E0B" /> : <Icon size={12} color={c} />}
                        </div>
                        <span style={{ fontSize: 11.5, fontWeight: 560, color: isDist ? 'var(--ink-3)' : 'var(--ink)', fontFamily: 'var(--font-mono)', width: 58, textAlign: 'left', flexShrink: 0, fontStyle: isDist ? 'italic' : 'normal' }}>
                          {mins > 0 ? `${mins}m` : `${secs}s`}
                        </span>
                        {isDist ? (
                          <span style={{ fontSize: 11, fontWeight: 550, color: '#F59E0B', flex: 1, textAlign: 'center', letterSpacing: '0.02em' }}>Distracción</span>
                        ) : (
                          <>
                            <div style={{ display: 'flex', gap: 2, flex: 1, minWidth: 0, alignItems: 'center' }}>
                              {isStudyEntry ? (
                                REVIEW_LEVEL_COLORS.map((col, j) => (
                                  <div key={j} style={{
                                    flex: 1, height: 13, borderRadius: 2.5,
                                    background: j < vmNorm ? col : 'var(--surface-2)',
                                    flexShrink: 0, opacity: j < vmNorm ? 0.92 : 1,
                                  }} />
                                ))
                              ) : (
                                Array.from({ length: 20 }, (_, j) => (
                                  <div key={j} style={{
                                    flex: 1, height: 13, borderRadius: 2.5,
                                    background: j < vm
                                      ? (j < 7 ? '#EF4444' : j < 14 ? '#F59E0B' : '#10B981')
                                      : 'var(--surface-2)',
                                    flexShrink: 0,
                                  }} />
                                ))
                              )}
                            </div>
                            <span style={{ width: 32, textAlign: 'center', fontSize: 11, fontWeight: 600, color: effColor, fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{eff}%</span>
                            {isStudyEntry ? (
                              <span style={{ width: 46, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                                <span style={{ fontSize: 11, fontWeight: 600, color: planCol || 'var(--ink-3)', fontFamily: 'var(--font-mono)', borderRadius: 5, padding: '2px 5px', lineHeight: 1.3 }}>{vmNorm}/10</span>
                              </span>
                            ) : (
                              <span style={{ width: 46, textAlign: 'center', fontSize: 11, fontWeight: 550, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{vm}/20</span>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '24px 16px', textAlign: 'center' }}>
                  <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--surface-1)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)' }}>
                    <TomatoIcon size={15} />
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 560, color: 'var(--ink-2)' }}>Sin actividad hoy</span>
                  <span style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4, maxWidth: 220 }}>Inicia un bloque de estudio para registrar tu progreso aquí.</span>
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM SOPHISTICATED FULL-WIDTH STUDY-TIME STATISTICS CARD */}
          {(() => {
            const chartAccent = settings?.accentColor || statusColor || '#E11D48';
            const goalMins = Math.round(dailyGoalSecs / 60);
            const fmtSecsShort = (s: number) => {
              const mins = Math.round(s / 60);
              if (mins <= 0) return '0m';
              const h = Math.floor(mins / 60);
              const m = mins % 60;
              return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
            };
            const hoveredBar = hoveredChartIdx !== null && hoveredChartIdx >= 0 && hoveredChartIdx < weeklyBars.length
              ? weeklyBars[hoveredChartIdx]
              : null;

            return (
              <div
                className="bento-card"
                data-estudio-stats-card=""
                style={{
                  flex: 1,
                  padding: '12px 14px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  background: 'var(--canvas)',
                  border: `1px solid ${showAnalytics ? 'color-mix(in srgb, var(--accent) 44%, var(--line))' : 'var(--line)'}`,
                  borderRadius: 12,
                  marginTop: 0,
                  width: '100%',
                  boxSizing: 'border-box',
                }}
              >
                {/* FULL-WIDTH EXECUTIVE MONOTONE CURVE VISUALIZATION */}
                <div
                  ref={statsChartRef}
                  data-estudio-curve-chart=""
                  style={{
                    position: 'relative',
                    width: '100%',
                    padding: '10px 12px 10px',
                    borderRadius: 10,
                    background: 'var(--surface-1)',
                    border: '1px solid var(--line-soft)',
                    boxSizing: 'border-box',
                  }}
                >
                  {(() => {
                    const W = Math.max(280, statsChartW - 26);
                    const H = 152;
                    const padL = 38;
                    const padR = 14;
                    const padT = 24;
                    const padB = 24;
                    const innerW = W - padL - padR;
                    const innerH = H - padT - padB;
                    const baseY = padT + innerH;
                    const yMax = Math.max(maxWeeklyBarSecs, dailyGoalSecs, 1800);
                    const yFor = (secs: number) => baseY - (Math.min(Math.max(0, secs), yMax) / yMax) * innerH;
                    const goalY = yFor(dailyGoalSecs);

                    const pts = weeklyBars.map((b, i) => ({
                      ...b,
                      x: padL + (weeklyBars.length > 1 ? (i / (weeklyBars.length - 1)) * innerW : innerW / 2),
                      y: yFor(b.secs),
                    }));

                    // Fritsch-Carlson monotone cubic Hermite spline (never overshoots or dips below baseline)
                    const buildMonotonePath = (points: typeof pts) => {
                      const n = points.length;
                      if (n === 0) return '';
                      if (n === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
                      const dx: number[] = [];
                      const dy: number[] = [];
                      const m: number[] = [];
                      for (let i = 0; i < n - 1; i++) {
                        dx[i] = points[i + 1].x - points[i].x || 1;
                        dy[i] = points[i + 1].y - points[i].y;
                        m[i] = dy[i] / dx[i];
                      }
                      const tangents: number[] = new Array(n).fill(0);
                      tangents[0] = m[0];
                      tangents[n - 1] = m[n - 2];
                      for (let i = 1; i < n - 1; i++) {
                        if (m[i - 1] * m[i] <= 0) {
                          tangents[i] = 0;
                        } else {
                          tangents[i] = (m[i - 1] + m[i]) / 2;
                        }
                      }
                      for (let i = 0; i < n - 1; i++) {
                        if (Math.abs(m[i]) < 1e-6) {
                          tangents[i] = 0;
                          tangents[i + 1] = 0;
                        } else {
                          const a = tangents[i] / m[i];
                          const b = tangents[i + 1] / m[i];
                          const h = Math.hypot(a, b);
                          if (h > 3) {
                            const t = 3 / h;
                            tangents[i] = t * a * m[i];
                            tangents[i + 1] = t * b * m[i];
                          }
                        }
                      }
                      let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
                      for (let i = 0; i < n - 1; i++) {
                        const p0 = points[i];
                        const p1 = points[i + 1];
                        const seg = dx[i] / 3;
                        const cp1x = p0.x + seg;
                        const cp1y = Math.min(baseY, Math.max(padT, p0.y + tangents[i] * seg));
                        const cp2x = p1.x - seg;
                        const cp2y = Math.min(baseY, Math.max(padT, p1.y - tangents[i + 1] * seg));
                        d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
                      }
                      return d;
                    };

                    const linePath = buildMonotonePath(pts);
                    const areaPath = pts.length > 0
                      ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
                      : '';

                    const activeIdx = hoveredChartIdx !== null ? hoveredChartIdx : pts.length - 1;
                    const activePt = pts[activeIdx] || pts[pts.length - 1];
                    const activeGoalPct = Math.round(((activePt?.secs || 0) / Math.max(1, dailyGoalSecs)) * 100);

                    const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0 || pts.length === 0) return;
                      const relX = ((e.clientX - rect.left) / rect.width) * W;
                      let bestIdx = 0;
                      let bestDist = Infinity;
                      for (let i = 0; i < pts.length; i++) {
                        const d = Math.abs(pts[i].x - relX);
                        if (d < bestDist) {
                          bestDist = d;
                          bestIdx = i;
                        }
                      }
                      setHoveredChartIdx(prev => (prev === bestIdx ? prev : bestIdx));
                    };

                    return (
                      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)', padding: '0 2px', gap: 8 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: chartAccent, opacity: hoveredBar ? 1 : 0.72, flexShrink: 0 }} />
                            <span style={{ color: hoveredBar ? 'var(--ink)' : 'var(--ink-2)', fontWeight: hoveredBar ? 620 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {hoveredBar
                                ? `${hoveredBar.fullDay} · ${fmtSecsShort(hoveredBar.secs)} (${Math.round((hoveredBar.secs / Math.max(1, dailyGoalSecs)) * 100)}% meta)`
                                : `Tendencia 7 días · Hoy ${fmtSecsShort(pts[pts.length - 1]?.secs || 0)}`}
                            </span>
                          </span>
                          <span style={{ color: 'var(--ink-3)', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <span style={{ width: 12, height: 0, borderTop: `1px dashed ${chartAccent}`, opacity: 0.7 }} />
                            Meta {fmtSecsShort(goalMins * 60)}
                          </span>
                        </div>
                        <svg
                          viewBox={`0 0 ${W} ${H}`}
                          style={{ width: '100%', height: H, display: 'block', overflow: 'visible', cursor: 'crosshair' }}
                          onMouseMove={handleSvgMove}
                          onMouseLeave={() => setHoveredChartIdx(null)}
                        >
                          <defs>
                            <linearGradient id="westEstudioAreaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={chartAccent} stopOpacity="0.22" />
                              <stop offset="72%" stopColor={chartAccent} stopOpacity="0.04" />
                              <stop offset="100%" stopColor={chartAccent} stopOpacity="0" />
                            </linearGradient>
                          </defs>

                          {/* Crisp subtle horizontal reference grid */}
                          {[0, 0.33, 0.66, 1].map((frac, idx) => {
                            const yy = padT + innerH * (1 - frac);
                            const lbl = frac === 0 ? '0' : fmtSecsShort(yMax * frac);
                            return (
                              <g key={idx}>
                                <line
                                  x1={padL}
                                  y1={yy}
                                  x2={W - padR}
                                  y2={yy}
                                  stroke="var(--line-soft)"
                                  strokeWidth={1}
                                  strokeDasharray={frac === 0 ? undefined : '2 4'}
                                  strokeOpacity={frac === 0 ? 0.9 : 0.65}
                                />
                                {(idx === 0 || idx === 2 || idx === 3) && (
                                  <text
                                    x={padL - 8}
                                    y={yy + 3}
                                    textAnchor="end"
                                    fill="var(--ink-3)"
                                    fontSize="9"
                                    fontFamily="var(--font-mono)"
                                  >
                                    {lbl}
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* Daily goal dashed reference line */}
                          <g style={{ pointerEvents: 'none' }}>
                            <line
                              x1={padL}
                              y1={goalY}
                              x2={W - padR}
                              y2={goalY}
                              stroke={chartAccent}
                              strokeOpacity={0.42}
                              strokeWidth={1}
                              strokeDasharray="4 4"
                            />
                            <text
                              x={W - padR}
                              y={Math.max(padT + 8, goalY - 4)}
                              textAnchor="end"
                              fill={chartAccent}
                              fillOpacity={0.72}
                              fontSize="8.2"
                              fontWeight="600"
                              fontFamily="var(--font-mono)"
                            >
                              META
                            </text>
                          </g>

                          {/* Hairline interactive crosshair */}
                          {activePt && (
                            <g style={{ pointerEvents: 'none' }}>
                              <line
                                x1={activePt.x}
                                y1={padT - 2}
                                x2={activePt.x}
                                y2={baseY}
                                stroke="var(--ink-3)"
                                strokeOpacity={hoveredChartIdx !== null ? 0.42 : 0.18}
                                strokeWidth={1}
                                strokeDasharray="2 3"
                              />
                              {hoveredChartIdx !== null && (
                                <line
                                  x1={padL}
                                  y1={activePt.y}
                                  x2={activePt.x}
                                  y2={activePt.y}
                                  stroke={chartAccent}
                                  strokeOpacity={0.28}
                                  strokeWidth={1}
                                  strokeDasharray="2 3"
                                />
                              )}
                            </g>
                          )}

                          <path d={areaPath} fill="url(#westEstudioAreaGrad)" />
                          <path
                            d={linePath}
                            fill="none"
                            stroke={chartAccent}
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />

                          {pts.map((p, idx) => {
                            const isHot = idx === activeIdx;
                            return (
                              <g key={p.dateKey} style={{ pointerEvents: 'none' }}>
                                {isHot && (
                                  <circle cx={p.x} cy={p.y} r={8.5} fill={chartAccent} fillOpacity={0.14} />
                                )}
                                <circle
                                  cx={p.x}
                                  cy={p.y}
                                  r={isHot ? 3.8 : p.secs > 0 ? 2.4 : 1.9}
                                  fill={isHot || p.secs > 0 ? chartAccent : 'var(--canvas)'}
                                  stroke={isHot ? 'var(--canvas)' : chartAccent}
                                  strokeOpacity={isHot || p.secs > 0 ? 1 : 0.45}
                                  strokeWidth={isHot ? 1.8 : 1.2}
                                />
                                {isHot && (
                                  <g transform={`translate(${Math.max(padL + 44, Math.min(W - padR - 44, p.x))}, ${Math.max(12, p.y - 15)})`}>
                                    <rect
                                      x={-44}
                                      y={-11}
                                      width={88}
                                      height={20}
                                      rx={6}
                                      fill="var(--canvas)"
                                      stroke="var(--line)"
                                      strokeWidth={1}
                                    />
                                    <text x={0} y={2} textAnchor="middle" fill="var(--ink)" fontSize="9" fontWeight="620" fontFamily="var(--font-mono)">
                                      {fmtSecsShort(p.secs)} · {activeGoalPct}%
                                    </text>
                                  </g>
                                )}
                                <text
                                  x={p.x}
                                  y={H - 5}
                                  textAnchor="middle"
                                  fill={p.isToday || isHot ? 'var(--ink)' : 'var(--ink-3)'}
                                  fontSize="9.2"
                                  fontWeight={p.isToday || isHot ? '680' : '500'}
                                  fontFamily="var(--font-mono)"
                                >
                                  {p.label}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    );
                  })()}
                </div>

                {/* Analytical micro-KPI footer strip */}
                {(() => {
                  const bestDay = weeklyBars.reduce((best, cur) => (cur.secs > best.secs ? cur : best), weeklyBars[0]);
                  const activeDaysCount = weeklyBars.filter(b => b.secs > 0).length;
                  const goalMetDays = weeklyBars.filter(b => b.secs >= dailyGoalSecs).length;
                  return (
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 8,
                    }}>
                      <div style={{ padding: '7px 10px', borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-3)' }}>Mejor día</span>
                        <span style={{ fontSize: 12, fontWeight: 620, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {bestDay && bestDay.secs > 0 ? `${bestDay.label} · ${fmtSecsShort(bestDay.secs)}` : '—'}
                        </span>
                      </div>
                      <div style={{ padding: '7px 10px', borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-3)' }}>Días activos</span>
                        <span style={{ fontSize: 12, fontWeight: 620, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>
                          {activeDaysCount} / 7
                        </span>
                      </div>
                      <div style={{ padding: '7px 10px', borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-3)' }}>Metas logradas</span>
                        <span style={{ fontSize: 12, fontWeight: 620, color: goalMetDays > 0 ? chartAccent : 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>
                          {goalMetDays} / 7
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })()}

        </div>

        {/* VIEW ALL MODAL */}
        {showAllActivity && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--west-modal-backdrop, rgba(15, 23, 42, 0.14))', backdropFilter: 'blur(6px)' }} onClick={() => setShowAllActivity(false)}>
            <div className="bento-card"
              style={{
                borderRadius: 14,
                width: '100%',
                maxWidth: 490,
                padding: '22px 0 18px',
                background: 'var(--canvas)',
                border: '1px solid var(--line-strong)',
                display: 'flex',
                flexDirection: 'column',
                maxHeight: '74vh',
                boxShadow: 'var(--shadow-elevated)'
              }}
              onClick={e => e.stopPropagation()}
            >
              {/* Modal header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 24px 16px', borderBottom: '1px solid var(--line-soft)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--surface-1)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Timer size={13} style={{ color: 'var(--ink-2)' }} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--ink)', fontFamily: 'var(--font-primary)', letterSpacing: '-0.015em' }}>Actividad de hoy</span>
                    <span style={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>{activityFeed.length} {activityFeed.length === 1 ? 'sesión' : 'sesiones'}</span>
                  </div>
                </div>
                <button type="button" onClick={() => setShowAllActivity(false)} style={{ background: 'var(--surface-1)', border: '1px solid var(--line)', color: 'var(--ink-2)', cursor: 'pointer', padding: 6, borderRadius: 7, display: 'flex', transition: 'background 150ms' }}>
                  <X size={14} />
                </button>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '0 24px' }} className="custom-scroll">
                {activityFeed.length > 0 ? (
                  <>
                    {/* Summary */}
                    <div style={{ padding: '12px 0 10px', fontSize: 11.5, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', borderBottom: '1px solid var(--line-soft)', marginBottom: 8 }}>
                      {(() => {
                        const validSecs = activityFeed.reduce((s, e) => s + e.duration, 0);
                        const validCount = activityFeed.length;
                        return (
                          <>
                            Total: <span style={{ color: 'var(--ink)', fontWeight: 600 }}>{(Math.floor(validSecs / 3600)) > 0 ? `${Math.floor(validSecs / 3600)}h ` : ''}{Math.floor((validSecs % 3600) / 60)}m</span> · {validCount} {validCount === 1 ? 'sesión' : 'sesiones'}
                          </>
                        );
                      })()}
                    </div>

                    {/* Column headers */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px 8px', fontSize: 9.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)', borderBottom: '1px solid var(--line-soft)', marginBottom: 4 }}>
                      <span style={{ width: 26, flexShrink: 0 }} />
                      <span style={{ width: 58, flexShrink: 0 }}>Tiempo</span>
                      <span style={{ flex: 1 }}>Progreso</span>
                      <span style={{ width: 32, textAlign: 'center', flexShrink: 0 }}>Rend.</span>
                      <span style={{ width: 46, textAlign: 'center', flexShrink: 0 }}>Escala</span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      {activityFeed.map((entry, i) => {
                        const isPomo = entry.type === 'pomodoro';
                        const isChrono = entry.type === 'chrono';
                        const isBreakEntry = entry.type === 'break';
                        const c = isPomo ? focusColor : isChrono ? chronoColor : breakColor;
                        const Icon = isPomo ? TomatoIcon : isBreakEntry ? Coffee : Timer;
                        const mins = Math.floor(entry.duration / 60);
                        const secs = entry.duration % 60;
                        const isDist = entry.isDistraction;
                        const eff = entry.sessionIre ?? entry.sessionEff ?? 100;
                        const effColor = eff >= 80 ? '#10B981' : eff >= 50 ? '#F59E0B' : '#EF4444';
                        const vm = entry.volmeter != null && entry.volmeter !== undefined
                          ? (entry.volmeter <= 10 ? entry.volmeter * 2 : entry.volmeter)
                          : Math.round(eff / 5);
                        const planSess = entry.plannedSessionId ? (plannedSessions || []).find(p => p.id === entry.plannedSessionId) : null;
                        const planCol = planSess ? (courses.find(c => c.id === planSess.courseId)?.color || null) : null;
                        const isStudyEntry = !!planSess;
                        const vmNorm = isStudyEntry ? Math.max(1, Math.min(10, entry.volmeter ?? Math.round(eff / 10))) : vm;
                        return (
                          <div key={entry.id || i}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 8,
                              padding: '9px 8px',
                              opacity: isDist ? 0.45 : 1,
                              borderBottom: i < activityFeed.length - 1 ? '1px solid var(--line-soft)' : 'none',
                            }}>
                            <div style={{ width: 26, height: 26, borderRadius: 7, background: isDist ? 'rgba(245,158,11,0.08)' : `${c}12`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              {isDist ? <Coffee size={12} color="#F59E0B" /> : <Icon size={12} color={c} />}
                            </div>
                            <span style={{ fontSize: 11.5, fontWeight: 600, color: isDist ? 'var(--ink-3)' : 'var(--ink)', fontFamily: 'var(--font-mono)', width: 58, textAlign: 'left', flexShrink: 0, fontStyle: isDist ? 'italic' : 'normal' }}>
                              {mins > 0 ? `${mins}m` : `${secs}s`}
                            </span>
                            {isDist ? (
                              <span style={{ fontSize: 11, fontWeight: 600, color: '#F59E0B', fontFamily: 'var(--font-primary)', flex: 1, textAlign: 'center', letterSpacing: '0.02em' }}>Distracción</span>
                            ) : (
                              <>
                                <div style={{ display: 'flex', gap: 2, flex: 1, minWidth: 0, alignItems: 'center' }}>
                                  {isStudyEntry ? (
                                    REVIEW_LEVEL_COLORS.map((col, j) => (
                                      <div key={j} style={{
                                        flex: 1, height: 15, borderRadius: 3,
                                        background: j < vmNorm ? col : 'var(--surface-2)',
                                        flexShrink: 0, opacity: j < vmNorm ? 0.95 : 1,
                                      }} />
                                    ))
                                  ) : (
                                    Array.from({ length: 20 }, (_, j) => (
                                      <div key={j} style={{
                                        flex: 1, height: 15, borderRadius: 3,
                                        background: j < vm
                                          ? (j < 7 ? '#EF4444' : j < 14 ? '#F59E0B' : '#10B981')
                                          : 'var(--surface-2)',
                                        flexShrink: 0,
                                      }} />
                                    ))
                                  )}
                                </div>
                                <span style={{ width: 32, textAlign: 'center', fontSize: 11, fontWeight: 600, color: effColor, fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{eff}%</span>
                                {isStudyEntry ? (
                                  <span style={{ width: 46, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                                    <span style={{ fontSize: 11, fontWeight: 650, color: planCol || 'var(--ink-3)', fontFamily: 'var(--font-mono)', borderRadius: 5, padding: '2px 6px', lineHeight: 1.4 }}>{vmNorm}/10</span>
                                  </span>
                                ) : (
                                  <span style={{ width: 46, textAlign: 'right', fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{vm}/20</span>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div style={{ padding: '56px 10px', textAlign: 'center', color: 'var(--ink-3)', fontSize: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                    <TomatoIcon size={20} style={{ color: 'var(--ink-3)', opacity: 0.35 }} />
                    Sin actividad hoy
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      </div>
      </div>

      {/* Read-only Session Detail Modal */}
      {showSessionDetail && detailSession && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--west-modal-backdrop, rgba(15, 23, 42, 0.14))', backdropFilter: 'blur(6px)' }} onClick={() => setShowSessionDetail(false)}>
          {(() => {
            const dVol = detailSession.volmeter;
            const dScale = detailSession.plannedSessionId ? 10 : 20;
            const dPct = dVol != null ? Math.round((Math.min(dVol, dScale) / dScale) * 100) : 50;
            const dCol = dVol != null ? (dVol >= dScale * 0.7 ? '#10B981' : dVol >= dScale * 0.35 ? '#F59E0B' : '#EF4444') : focusColor;
            return (
          <div onClick={e => e.stopPropagation()} className="bento-card"
            style={{
              background: 'var(--bg-elevated)', borderRadius: 20,
              border: '1px solid var(--border-soft)', padding: '32px 0 24px',
              maxWidth: 400, width: '90%',
              boxShadow: '0 32px 80px rgba(0,0,0,0.6)', overflow: 'hidden',
            }}>
            {/* Session header */}
            <div style={{ padding: '0 28px 24px', borderBottom: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, background: `${detailSession.type === 'pomodoro' ? focusColor : chronoColor}15`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {detailSession.type === 'pomodoro' ? <Timer size={17} color={focusColor} /> : <Clock size={17} color={chronoColor} />}
                </div>
                <div>
                  <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.01em' }}>
                    {detailSession.type === 'pomodoro' ? 'Pomodoro' : 'Cronómetro'}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', display: 'block', marginTop: 2, fontWeight: 450 }}>
                    {(() => { try { return format(new Date(detailSession.startedAt), "d MMM yyyy, HH:mm", { locale: es }); } catch { return '—'; } })()} · {Math.floor(detailSession.duration / 60)}m {detailSession.duration % 60}s
                  </span>
                </div>
              </div>
            </div>

            {/* Gauge section */}
            {detailSession.perception !== undefined && (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '20px 0 16px', borderBottom: '1px solid var(--border-subtle)', margin: '0 28px' }}>
                <div style={{ position: 'relative', width: 80, height: 80 }}>
                  <svg width={80} height={80} viewBox="0 0 80 80">
                    <circle cx={40} cy={40} r={32} fill="none" stroke="var(--bg-deep)" strokeWidth={6} />
                    <circle cx={40} cy={40} r={32} fill="none" stroke={focusColor} strokeWidth={6}
                      strokeDasharray={`${2 * Math.PI * 32 * dPct / 100} ${2 * Math.PI * 32 * (100 - dPct) / 100}`}
                      strokeLinecap="round"
                      transform="rotate(-90 40 40)"
                      style={{ transition: 'stroke-dasharray 600ms ease', opacity: 0.85 }} />
                  </svg>
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', marginTop: -4 }}>
                    {detailSession.type === 'pomodoro' ? (
                      <CheckCircle size={20} color={dCol} />
                    ) : (
                      <Clock size={20} color={chronoColor} />
                    )}
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', marginTop: 2 }}>{dVol ?? '—'}<span style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-tertiary)' }}>{'/' + dScale}</span></span>
                  </div>
                </div>
              </div>
            )}

            {/* Data rows */}
            <div style={{ padding: '16px 28px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {detailSession.perception !== undefined && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-hover)' }}>
                  <Brain size={14} style={{ color: focusColor, flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500, width: 60, flexShrink: 0 }}>Percepción</span>
                  <div style={{ display: 'flex', gap: 3, flex: 1, justifyContent: 'flex-end' }}>
                    {[1,2,3,4,5,6,7,8,9,10].map(n => (
                      <div key={n} style={{
                        width: 18, height: 18, borderRadius: 4,
                        background: n <= (detailSession.perception ?? 0) ? focusColor : 'var(--bg-deep)',
                        opacity: n <= (detailSession.perception ?? 0) ? 0.85 : 0.3,
                        transition: 'opacity 200ms',
                      }} />
                    ))}
                  </div>
                </div>
              )}
              {detailSession.discomfort !== undefined && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-hover)' }}>
                  <AlertTriangle size={14} style={{ color: detailSession.discomfort > 5 ? '#F59E0B' : 'var(--text-muted)', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500, width: 60, flexShrink: 0 }}>Molestia</span>
                  <div style={{ display: 'flex', gap: 3, flex: 1, justifyContent: 'flex-end' }}>
                    {[1,2,3,4,5,6,7,8,9,10].map(n => (
                      <div key={n} style={{
                        width: 18, height: 18, borderRadius: 4,
                        background: n <= (detailSession.discomfort ?? 0) ? '#F59E0B' : 'var(--bg-deep)',
                        opacity: n <= (detailSession.discomfort ?? 0) ? 0.85 : 0.3,
                        transition: 'opacity 200ms',
                      }} />
                    ))}
                  </div>
                </div>
              )}
              {detailSession.volmeter !== undefined && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-hover)' }}>
                  <Zap size={14} style={{ color: dCol, flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500, width: 72, flexShrink: 0 }}>Rendimiento</span>
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 2, justifyContent: 'flex-end' }}>
                    {Array.from({ length: dScale }, (_, i) => {
                      const filled = i < (dVol ?? 0);
                      return (
                        <div key={i} style={{
                          flex: 1, maxWidth: 10, height: 14, borderRadius: 2,
                          background: filled ? dCol : 'var(--bg-deep)',
                          opacity: filled ? 1 : 0.4,
                          transition: 'all 200ms',
                        }} />
                      );
                    })}
                    <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em', minWidth: 30, textAlign: 'right', marginLeft: 6 }}>{dPct}%</span>
                  </div>
                </div>
              )}
              {detailSession.subjects && detailSession.subjects.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-hover)' }}>
                  <BookOpen size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500, width: 60, flexShrink: 0 }}>Materias</span>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1 }}>
                    {detailSession.subjects.map((sub, i) => {
                      const course = courses.find(c => c.id === sub);
                      return course ? (
                        <span key={i} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 5, background: `${course.color || focusColor}15`, color: course.color || focusColor, fontWeight: 600 }}>{course.name}</span>
                      ) : (
                        <span key={i} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 5, background: `${focusColor}15`, color: focusColor, fontWeight: 600 }}>{sub.slice(0, 20)}</span>
                      );
                    })}
                  </div>
                </div>
              )}
              {detailSession.isDistraction && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, background: '#F59E0B06', border: '1px solid #F59E0B12' }}>
                  <AlertTriangle size={14} color="#F59E0B" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500, width: 60, flexShrink: 0 }}>Estado</span>
                  <span style={{ fontSize: 11, color: '#F59E0B', fontWeight: 500, marginLeft: 'auto' }}>Distracción</span>
                </div>
              )}
              {(detailSession.pauseCount ?? 0) > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-hover)' }}>
                  <Coffee size={14} style={{ color: '#F59E0B', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500, width: 60, flexShrink: 0 }}>Pausas</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#F59E0B', fontFamily: 'var(--font-heading)', marginLeft: 'auto' }}>{detailSession.pauseCount}</span>
                </div>
              )}
              {!detailSession.perception && !detailSession.discomfort && detailSession.volmeter === undefined && !detailSession.isDistraction && !detailSession.subjects?.length && !(detailSession.pauseCount ?? 0) && (
                <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: 11 }}>
                  Sin datos de evaluación registrados para esta sesión.
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '20px 28px 0' }}>
              <button onClick={() => setShowSessionDetail(false)}
                style={{ padding: '8px 24px', borderRadius: 8, border: '1px solid var(--border-soft)', background: 'var(--bg-deep)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 12, fontWeight: 550, transition: 'background 150ms, border-color 150ms' }}
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)'; e.currentTarget.style.borderColor = 'var(--border-default)'; }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-deep)'; e.currentTarget.style.borderColor = 'var(--border-soft)'; }}>
                Cerrar
              </button>
            </div>
          </div>
            );
          })()}
        </div>
      )}

      {/* Unlink planned session confirmation */}
      {showUnlinkPlanConfirm && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 85, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)' }} onClick={() => setShowUnlinkPlanConfirm(false)}>
          <div onClick={e => e.stopPropagation()} className="bento-card" style={{ width: 340, background: 'var(--bg-elevated)', borderRadius: 14, border: '1px solid var(--border-soft)', padding: '20px 22px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 9, background: '#EF444412', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={15} color="#EF4444" />
              </div>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)' }}>¿Desvincular sesión?</span>
            </div>
            <p style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>La sesión planificada dejará de estar conectada al temporizador. Podrás vincularla nuevamente desde Cursos.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button onClick={() => setShowUnlinkPlanConfirm(false)} style={{ padding: '6px 16px', borderRadius: 8, border: '1px solid var(--border-soft)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 11, fontWeight: 600, fontFamily: 'var(--font-heading)' }}>Cancelar</button>
              <button onClick={() => { unlinkPlannedSessionFromTimer(); setShowUnlinkPlanConfirm(false); addNotification('Sesión desvinculada', 'info'); }} style={{ padding: '6px 16px', borderRadius: 8, border: 'none', background: '#EF4444', color: '#fff', cursor: 'pointer', fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-heading)' }}>Desvincular</button>
            </div>
          </div>
        </div>
      )}

      {/* Unlink task confirmation */}
      {showUnlinkTaskConfirm && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 85, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)' }} onClick={() => setShowUnlinkTaskConfirm(false)}>
          <div onClick={e => e.stopPropagation()} className="bento-card" style={{ width: 340, background: 'var(--bg-elevated)', borderRadius: 14, border: '1px solid var(--border-soft)', padding: '20px 22px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 9, background: '#EF444412', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={15} color="#EF4444" />
              </div>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)' }}>¿Desvincular tarea?</span>
            </div>
            <p style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>La tarea dejará de estar conectada al temporizador. Podrás vincularla nuevamente desde Tareas.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button onClick={() => setShowUnlinkTaskConfirm(false)} style={{ padding: '6px 16px', borderRadius: 8, border: '1px solid var(--border-soft)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 11, fontWeight: 600, fontFamily: 'var(--font-heading)' }}>Cancelar</button>
              <button onClick={() => { unlinkTaskFromTimer(); setShowUnlinkTaskConfirm(false); addNotification('Tarea desvinculada', 'info'); }} style={{ padding: '6px 16px', borderRadius: 8, border: 'none', background: '#EF4444', color: '#fff', cursor: 'pointer', fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-heading)' }}>Desvincular</button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Confirmation Modal */}
      {showResetConfirm && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)' }} onClick={() => setShowResetConfirm(false)}>
          <div onClick={e => e.stopPropagation()} className="bento-card"
            style={{
              background: 'var(--bg-elevated)', borderRadius: 16,
              border: '1px solid var(--border-soft)', padding: '28px 32px',
              maxWidth: 400, width: '90%',
              boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
            }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <div style={{ width: 32, height: 32, borderRadius: 10, background: '#F59E0B15', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={16} color="#F59E0B" />
              </div>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)' }}>¿Reiniciar{isBreakTime ? ' descanso' : ''}?</span>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 6px' }}>
              {isBreakTime ? <>El descanso no contará para tu recuperación.</> : sessionTime >= 60 ? <>Esta acción se marcará como <strong style={{ color: '#F59E0B' }}>distracción</strong>.</> : '¿Seguro que deseas reiniciar?'}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowResetConfirm(false)}
                style={{ padding: '8px 20px', borderRadius: 8, border: '1px solid var(--border-soft)', background: 'var(--bg-deep)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                {isBreakTime ? 'Seguir descansando' : 'Cancelar'}
              </button>
              <button onClick={() => { setShowResetConfirm(false); const wasWarned = sessionTime >= 60 && !isBreakTime; if (wasWarned) { setDistractionCount((distractionCount ?? 0) + 1); setAccumulatedPauseTime(prev => prev + 30); } handleReset({ isDistraction: wasWarned }); }}
                style={{ padding: '8px 20px', borderRadius: 8, border: 'none', background: '#F59E0B', color: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                Reiniciar de todos modos
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST-SESSION EVALUATION — linked task or linked study session */}
      {showSessionEval && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)' }} onClick={() => { setShowSessionEval(false); setShowFreeStudyPrompt(false); setShowRestPrompt(false); }}>
          <div onClick={e => e.stopPropagation()} className="bento-card"
            style={{
              background: 'var(--bg-elevated)', borderRadius: 20,
              border: '1px solid var(--border-soft)', padding: '32px 36px',
              maxWidth: 460, width: '90%',
              boxShadow: '0 32px 80px rgba(0,0,0,0.7)',
            }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: statusColor, boxShadow: `0 0 8px ${statusColor}80`, flexShrink: 0 }} />
              <span style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.01em' }}>Evaluar sesión</span>
            </div>

            {/* Linked planned session info (top priority) — estilo check de tareas: nombre arriba, curso debajo */}
            {linkedPlanSession && (
              <div style={{ marginBottom: 16, padding: '12px 14px', borderRadius: 14, border: `1px dashed ${(linkedPlanCourse?.color || statusColor)}45`, background: `${(linkedPlanCourse?.color || statusColor)}08`, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 26, height: 26, borderRadius: '50%', background: `${(linkedPlanCourse?.color || statusColor)}14`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: `1px solid ${(linkedPlanCourse?.color || statusColor)}30` }}>
                    <Zap size={11} style={{ color: linkedPlanCourse?.color || statusColor }} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 8, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: linkedPlanCourse?.color || statusColor, fontFamily: 'var(--font-heading)', marginBottom: 2 }}>Sesión de estudio</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linkedPlanSession.title || 'Sesión'}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 36 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: linkedPlanCourse?.color || statusColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linkedPlanCourse?.name || 'Curso'}</span>
                  <div style={{ width: 3, height: 3, borderRadius: '50%', background: 'var(--border-default)', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: "var(--font-mono)", flexShrink: 0 }}>{linkedPlanSession.durationMinutes}min</span>
                </div>
              </div>
            )}

            {/* Linked task info */}
            {activeTask && (
              <div style={{ marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 10, background: `${activeTask.courseColor || statusColor}10`, border: `1px solid ${activeTask.courseColor || statusColor}30` }}>
                <div style={{ width: 6, height: 6, borderRadius: '50%', background: activeTask.courseColor || statusColor, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeTaskTitle}</div>
                  <div style={{ fontSize: 11, fontWeight: 500, color: activeTask.status === 'inicio' ? '#F59E0B' : activeTask.status === 'progreso' ? '#3B82F6' : '#10B981' }}>
                    {activeTask.status === 'inicio' ? 'Sin empezar' : activeTask.status === 'progreso' ? 'En progreso' : 'Completada'}
                  </div>
                </div>
              </div>
            )}

            {/* Velocímetro 1-10 (planned study) or 1-20 (regular) */}
            {linkedPlanSession ? (
              <div style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>Rendimiento</span>
                  <span style={{ fontSize: 18, fontWeight: 700, color: evalVolmeter > 0 ? REVIEW_LEVEL_COLORS[Math.min(9, evalVolmeter - 1)] : 'var(--text-tertiary)', fontFamily: 'var(--font-heading)', lineHeight: 1 }}>{Math.max(0, Math.min(10, evalVolmeter))}<span style={{ fontSize: 11, fontWeight: 500, opacity: 0.4 }}>/10</span></span>
                </div>
                <div style={{ position: 'relative', display: 'flex', gap: 3, alignItems: 'center', padding: '8px', background: 'var(--bg-surface)', borderRadius: 10, border: '1px solid var(--border-subtle)', overflow: 'hidden' }}>
                  {(() => { const plannedInt = Math.max(0, Math.min(10, linkedPlanSession.intensity || 0)); return (
                    <>
                      {/* Intensidad programada — capa de fondo, sombra difuminada de lo planeado en Cursos */}
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', gap: 3, padding: '8px', pointerEvents: 'none' }}>
                        {REVIEW_LEVEL_COLORS.map((col, i) => {
                          const v = i + 1;
                          const planned = v <= plannedInt;
                          return <div key={`plan-${v}`} style={{ flex: 1, borderRadius: 4, background: planned ? `${col}22` : 'transparent', boxShadow: planned ? `inset 0 0 0 1px ${col}30` : 'none' }} />;
                        })}
                      </div>
                      {/* Rendimiento real — capa superior 1-10 */}
                      {REVIEW_LEVEL_COLORS.map((col, i) => {
                        const v = i + 1;
                        const on = v <= evalVolmeter;
                        const planned = v <= plannedInt;
                        return (
                          <button key={v} onClick={() => setEvalVolmeter(v)} title={`Rendimiento ${v}/10 · programada ${planned ? 'sí' : 'no'}`}
                            style={{ flex: 1, height: 26, borderRadius: 4, cursor: 'pointer', border: 'none', background: on ? col : 'transparent', opacity: on ? 1 : 0.4, boxShadow: on ? `0 0 10px ${col}70` : 'none', transition: 'all 180ms cubic-bezier(0.4, 0, 0.2, 1)' }} />
                        );
                      })}
                    </>
                  ); })()}
                </div>
                <input type="range" min="0" max="10" value={evalVolmeter} onChange={e => setEvalVolmeter(Number(e.target.value))}
                  style={{ width: '100%', height: 3, cursor: 'pointer', WebkitAppearance: 'none', appearance: 'none', outline: 'none', borderRadius: 2, background: 'transparent', marginTop: 6 }}
                  className="volume-slider" />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 8.5, color: 'var(--text-muted)', marginTop: 4, fontFamily: 'var(--font-heading)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>
                  <span>Bajo</span><span style={{ opacity: 0.7 }}>Intensidad programada: {linkedPlanSession.intensity || 0}/10</span><span>Alto</span>
                </div>
              </div>
            ) : (
              <div style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>¿Qué tan bien lo hiciste?</span>
                  <span style={{ fontSize: 20, fontWeight: 700, color: evalVolmeter > 14 ? '#10B981' : (evalVolmeter > 7 ? '#F59E0B' : '#EF4444'), fontFamily: 'var(--font-heading)', lineHeight: 1 }}>{evalVolmeter}<span style={{ fontSize: 12, fontWeight: 500, opacity: 0.4 }}>/20</span></span>
                </div>
                <div style={{
                  position: 'relative', height: 40, display: 'flex', alignItems: 'flex-end', gap: 3,
                  padding: '4px 0',
                  background: 'var(--bg-surface)', borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  overflow: 'hidden',
                }}>
                  {Array.from({ length: 20 }, (_, i) => {
                    const isActive = i < evalVolmeter;
                    const barColor = i < 7 ? '#EF4444' : i < 14 ? '#F59E0B' : '#10B981';
                    const barH = isActive ? 8 + (i / 20) * 28 : 4;
                    return (
                      <div key={i} style={{
                        flex: 1, height: barH, borderRadius: '3px 3px 1px 1px',
                        background: isActive ? barColor : 'rgba(255,255,255,0.04)',
                        transition: 'all 250ms cubic-bezier(0.16, 1, 0.3, 1)',
                        boxShadow: isActive ? `0 0 8px ${barColor}40, inset 0 1px 0 rgba(255,255,255,0.15)` : 'none',
                        opacity: isActive ? 1 : 0.5,
                      }} />
                    );
                  })}
                </div>
                <input type="range" min="0" max="20" value={evalVolmeter} onChange={e => setEvalVolmeter(Number(e.target.value))}
                  style={{ width: '100%', height: 3, cursor: 'pointer', WebkitAppearance: 'none', appearance: 'none', outline: 'none', borderRadius: 2, background: 'transparent', marginTop: 6 }}
                  className="volume-slider" />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  <span>Bajo</span><span>Alto</span>
                </div>
              </div>
            )}

            {/* Resultado de la sesión de estudio — un solo botón que activa/desactiva */}
            {linkedPlanSession && (
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8, letterSpacing: '0.02em' }}>Resultado</label>
                <button onClick={() => setEvalPlanOutcome(evalPlanOutcome === 'logrado' ? 'no_logrado' : 'logrado')} style={{
                  width: '100%', padding: '11px 14px', borderRadius: 12, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', transition: 'all 180ms',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  border: evalPlanOutcome === 'logrado' ? '1px solid #10B981' : '1px solid var(--border-soft)',
                  background: evalPlanOutcome === 'logrado' ? 'linear-gradient(135deg, #10B9811a, #10B98108)' : 'var(--bg-deep)',
                  color: evalPlanOutcome === 'logrado' ? '#10B981' : 'var(--text-secondary)',
                  boxShadow: evalPlanOutcome === 'logrado' ? '0 0 16px #10B98126, inset 0 0 0 1px #10B98122' : 'none',
                }}>
                  {evalPlanOutcome === 'logrado' ? (
                    <><Check size={13} />Cumplí la sesión</>
                  ) : (
                    <><X size={13} />Aún sigo en el proceso</>
                  )}
                </button>
              </div>
            )}

            {/* Task state action */}
            {activeTask && (
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8, letterSpacing: '0.02em' }}>Estado de la tarea</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {activeTask.status === 'inicio' && (
                    <>
                      <button onClick={() => setEvalTaskAction('progress')} style={{
                        flex: 1, padding: '10px 12px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                        border: evalTaskAction === 'progress' ? `1px solid #F59E0B` : '1px solid var(--border-soft)',
                        background: evalTaskAction === 'progress' ? '#F59E0B12' : 'var(--bg-deep)',
                        color: evalTaskAction === 'progress' ? '#F59E0B' : 'var(--text-secondary)',
                        cursor: 'pointer', transition: 'all 150ms',
                      }}>En proceso</button>
                      <button onClick={() => setEvalTaskAction('complete')} style={{
                        flex: 1, padding: '10px 12px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                        border: evalTaskAction === 'complete' ? `1px solid #10B981` : '1px solid var(--border-soft)',
                        background: evalTaskAction === 'complete' ? '#10B98112' : 'var(--bg-deep)',
                        color: evalTaskAction === 'complete' ? '#10B981' : 'var(--text-secondary)',
                        cursor: 'pointer', transition: 'all 150ms',
                      }}>Completado</button>
                      <button onClick={() => setEvalTaskAction('not_finished')} style={{
                        flex: 1, padding: '10px 12px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                        border: evalTaskAction === 'not_finished' ? `1px solid #6B7280` : '1px solid var(--border-soft)',
                        background: evalTaskAction === 'not_finished' ? '#6B728012' : 'var(--bg-deep)',
                        color: evalTaskAction === 'not_finished' ? '#9CA3AF' : 'var(--text-secondary)',
                        cursor: 'pointer', transition: 'all 150ms',
                      }}>No lo terminé</button>
                    </>
                  )}
                  {activeTask.status === 'progreso' && (
                    <>
                      <button onClick={() => setEvalTaskAction('complete')} style={{
                        flex: 1, padding: '10px 12px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                        border: evalTaskAction === 'complete' ? `1px solid #10B981` : '1px solid var(--border-soft)',
                        background: evalTaskAction === 'complete' ? '#10B98112' : 'var(--bg-deep)',
                        color: evalTaskAction === 'complete' ? '#10B981' : 'var(--text-secondary)',
                        cursor: 'pointer', transition: 'all 150ms',
                      }}>Completado</button>
                      <button onClick={() => setEvalTaskAction('not_finished')} style={{
                        flex: 1, padding: '10px 12px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                        border: evalTaskAction === 'not_finished' ? `1px solid #F59E0B` : '1px solid var(--border-soft)',
                        background: evalTaskAction === 'not_finished' ? '#F59E0B12' : 'var(--bg-deep)',
                        color: evalTaskAction === 'not_finished' ? '#F59E0B' : 'var(--text-secondary)',
                        cursor: 'pointer', transition: 'all 150ms',
                      }}>No lo terminé</button>
                    </>
                  )}
                  {activeTask.status === 'completado' && (
                    <div style={{ fontSize: 12, color: '#10B981', fontWeight: 600, padding: '10px 12px', background: '#10B98112', borderRadius: 10, border: '1px solid #10B98130', flex: 1, textAlign: 'center' }}>
                      Tarea ya completada
                    </div>
                  )}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
              <button onClick={() => {
                setShowSessionEval(false);
                setShowFreeStudyPrompt(false);
                setShowRestPrompt(false);
              }}
                style={{ padding: '8px 20px', borderRadius: 10, border: '1px solid var(--border-soft)', background: 'var(--bg-deep)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                Cancelar
              </button>
              <button onClick={() => {
                handleEvalAndStartRest({
                  perception: evalPerception,
                  discomfort: evalDiscomfort,
                  mode: evalMode,
                  subjects: evalSubjects.length > 0 ? evalSubjects : undefined,
                  volmeter: evalVolmeter,
                  evaluatedAt: new Date().toISOString(),
                });
                if (activePlannedSessionId) {
                  const completed = evalPlanOutcome !== 'no_logrado';
                  updatePlannedSession(activePlannedSessionId, { completed });
                  if (completed) {
                    unlinkPlannedSessionFromTimer();
                    addNotification('¡Sesión cumplida y desvinculada del temporizador!', 'success');
                  }
                }
                if (evalTaskAction === 'complete' && activeTaskId) {
                  updateTask(activeTaskId, { status: 'completado', completedAt: new Date().toISOString() });
                  unlinkTaskFromTimer();
                  addNotification('¡Tarea completada y desvinculada del temporizador!', 'success');
                } else if (evalTaskAction === 'progress' && activeTaskId) {
                  updateTask(activeTaskId, { status: 'progreso' });
                }
              }}
                style={{ padding: '8px 24px', borderRadius: 10, border: 'none', background: `linear-gradient(135deg, ${statusColor}, ${statusColor}dd)`, color: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FREE STUDY PROMPT — no linked task */}
      {showFreeStudyPrompt && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)' }} onClick={() => { setShowSessionEval(false); setShowFreeStudyPrompt(false); setShowRestPrompt(false); }}>
          <div onClick={e => e.stopPropagation()} className="bento-card"
            style={{
              background: 'var(--bg-elevated)', borderRadius: 20,
              border: '1px solid var(--border-soft)', padding: '32px 36px',
              maxWidth: 460, width: '90%',
              boxShadow: '0 32px 80px rgba(0,0,0,0.7)',
            }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: statusColor, boxShadow: `0 0 8px ${statusColor}80`, flexShrink: 0 }} />
              <span style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.01em' }}>Registrar tiempo</span>
            </div>

            {/* What did you study? */}
            <div style={{ marginBottom: 20 }}>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8, letterSpacing: '0.02em' }}>¿Qué estudiaste? <span style={{ color: '#EF4444' }}>*</span></label>
              <input value={evalFreeText} onChange={e => setEvalFreeText(e.target.value)}
                style={{ width: '100%', height: 42, borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-deep)', color: 'var(--text-primary)', padding: '0 14px', fontSize: 13, outline: 'none' }}
                placeholder="Tema, materia o concepto..." className="input-base" />
            </div>

            {/* Course selector (free study only) — desplegable como Agrupación/Tema del Planificador */}
            {courses.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8, letterSpacing: '0.02em' }}>Materia (opcional)</label>
                <PlanSelectDropdown
                  value={evalSubjects[0] || ''}
                  onChange={(v) => setEvalSubjects(v ? [v] : [])}
                  options={courses.map(c => ({ id: c.id, label: c.name, color: c.color }))}
                  noneLabel="Sin materia"
                  color={courses.find(c => c.id === evalSubjects[0])?.color || statusColor}
                />
              </div>
            )}

            {/* ¿Qué tan bien lo hiciste? — velocímetro 1-20 (mismo estilo que la evaluación de tareas) */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>¿Qué tan bien lo hiciste?</span>
                <span style={{ fontSize: 20, fontWeight: 700, color: evalVolmeter > 14 ? '#10B981' : (evalVolmeter > 7 ? '#F59E0B' : '#EF4444'), fontFamily: 'var(--font-heading)', lineHeight: 1 }}>{evalVolmeter}<span style={{ fontSize: 12, fontWeight: 500, opacity: 0.4 }}>/20</span></span>
              </div>
              <div style={{
                position: 'relative', height: 40, display: 'flex', alignItems: 'flex-end', gap: 3,
                padding: '4px 0',
                background: 'var(--bg-surface)', borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                overflow: 'hidden',
              }}>
                {Array.from({ length: 20 }, (_, i) => {
                  const isActive = i < evalVolmeter;
                  const barColor = i < 7 ? '#EF4444' : i < 14 ? '#F59E0B' : '#10B981';
                  const barH = isActive ? 8 + (i / 20) * 28 : 4;
                  return (
                    <div key={i} style={{
                      flex: 1, height: barH, borderRadius: '3px 3px 1px 1px',
                      background: isActive ? barColor : 'rgba(255,255,255,0.04)',
                      transition: 'all 250ms cubic-bezier(0.16, 1, 0.3, 1)',
                      boxShadow: isActive ? `0 0 8px ${barColor}40, inset 0 1px 0 rgba(255,255,255,0.15)` : 'none',
                      opacity: isActive ? 1 : 0.5,
                    }} />
                  );
                })}
              </div>
              <input type="range" min="0" max="20" value={evalVolmeter} onChange={e => setEvalVolmeter(Number(e.target.value))}
                style={{ width: '100%', height: 3, cursor: 'pointer', WebkitAppearance: 'none', appearance: 'none', outline: 'none', borderRadius: 2, background: 'transparent', marginTop: 6 }}
                className="volume-slider" />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                <span>Bajo</span><span>Alto</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
              <button onClick={() => {
                setShowSessionEval(false);
                setShowFreeStudyPrompt(false);
                setShowRestPrompt(false);
              }}
                style={{ padding: '8px 20px', borderRadius: 10, border: '1px solid var(--border-soft)', background: 'var(--bg-deep)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                Cancelar
              </button>
              <button onClick={() => {
                const freeTitle = evalFreeText.trim();
                if (!freeTitle) {
                  addNotification('Ponle un título a lo que estudiaste.', 'error');
                  return;
                }
                handleEvalAndStartRest({
                  title: freeTitle,
                  subjects: evalSubjects.length > 0 ? evalSubjects : undefined,
                  volmeter: evalVolmeter,
                  evaluatedAt: new Date().toISOString(),
                });
                if (activePlannedSessionId) {
                  updatePlannedSession(activePlannedSessionId, { completed: evalPlanOutcome !== 'no_logrado' });
                }
                addNotification(`Estudiaste: ${freeTitle}`, 'success');
              }}
                style={{ padding: '8px 24px', borderRadius: 10, border: 'none', background: `linear-gradient(135deg, ${statusColor}, ${statusColor}dd)`, color: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Analytics Drawer */}
      <AnalyticsDrawer
        isOpen={showAnalytics}
        onClose={toggleAnalytics}
        studySessions={studySessions as any}
        tasks={tasks as any}
        settings={settings}
      />

    </div>
  );
}
