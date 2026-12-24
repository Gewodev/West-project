import { memo, useMemo, type CSSProperties } from 'react';
import { ArrowLeftRight, Check, Coffee, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { fmtClock, useAppSelector, useAppSlice, useAppSnapshot, type AppContextType } from '../../../../store/AppContext';
import { IconButton, Segmented } from '../../../ui/kit';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { durationChoices, ringValue, timerText } from './calc';

const MODES = [{ value: 'pomodoro', label: 'Pomodoro' }, { value: 'chrono', label: 'Cronómetro' }] as const;

/** Drives the same timer as Estudio: every change goes through the actions that view uses. */
export const PomodoroRapido = memo(function PomodoroRapido(_: WidgetProps) {
  const { isTimerActive: running, sessionType, isRest, showRestPrompt, toggleTimer, resetTimer, setSessionType, setSessionTime,
    updateSettings, setNavigateTo, handlePomodoroBannerClick } = useAppSlice(['isTimerActive', 'sessionType', 'isRest', 'showRestPrompt',
    'toggleTimer', 'resetTimer', 'setSessionType', 'setSessionTime', 'updateSettings', 'setNavigateTo', 'handlePomodoroBannerClick']);
  const started = useAppSelector(state => state.sessionTime > 0);
  const link = useAppSelector(linkedStudy, sameLink);
  const focusSeconds = useAppSelector(state => state.settings.pomodoroTime || 1500);
  const { longRest, limit, countdown } = useTimerPlan();
  const openStudy = () => setNavigateTo('estudio');

  const chrono = sessionType === 'chrono';
  const done = showRestPrompt && !isRest && !chrono;
  const idle = !running && !started && !isRest && !done;
  const state = done ? 'done' : isRest ? 'rest' : idle ? 'idle' : running ? 'focus' : 'paused';
  const mainLabel = done ? 'Registrar sesión' : running ? 'Pausar temporizador' : 'Iniciar temporizador';

  const changeMode = (mode: 'pomodoro' | 'chrono') => { if (idle && mode !== sessionType) { setSessionType(mode); setSessionTime(0); } };
  const changeDuration = (minutes: number) => { updateSettings({ pomodoroTime: minutes * 60 }); setSessionTime(0); };

  return (
    <WidgetCard title="Pomodoro" plain onOpen={openStudy} openLabel="Abrir Estudio" className="wt-timer-card">
      <div className="wt-timer" data-state={state} data-mode={sessionType}>
        <Face limit={limit} countdown={countdown} running={running} />

        <div className="wt-timer-side">
          {idle ? (
            <>
              <div className="wt-timer-seg wh-above"><Segmented size="sm" label="Tipo de temporizador" options={MODES} value={sessionType} onChange={changeMode} /></div>
              <button type="button" className="unstyled-btn wt-timer-swap wh-above" onClick={() => changeMode(chrono ? 'pomodoro' : 'chrono')}
                aria-label={chrono ? 'Cambiar a Pomodoro' : 'Cambiar a Cronómetro'}>
                {chrono ? 'Cronómetro' : 'Pomodoro'}<ArrowLeftRight size={12} aria-hidden="true" />
              </button>
              {chrono ? <p className="wt-note wt-timer-hint">Cuenta desde cero, sin límite</p> : <Durations seconds={focusSeconds} onPick={changeDuration} />}
              {link && <LinkLine {...link} />}
            </>
          ) : (
            <div className="wt-timer-now">
              <strong className="wt-line">{done ? 'Sesión completa' : isRest ? (longRest ? 'Descanso largo' : 'Descanso') : link ? <><Dot color={link.color} />{link.title}</> : chrono ? 'Cronómetro' : 'Pomodoro'}</strong>
              {done ? <p className="wt-note">Regístrala o toma tu descanso</p> : <Status running={running} rest={isRest} limit={limit} countdown={countdown} />}
            </div>
          )}
        </div>

        <div className="wt-timer-ctl wh-above">
          <IconButton className="wt-timer-main" variant="primary" label={mainLabel} onClick={done ? openStudy : toggleTimer}>
            {done ? <Check aria-hidden="true" /> : running ? <Pause fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play fill="currentColor" strokeWidth={0} aria-hidden="true" />}
          </IconButton>
          {done ? <IconButton label="Empezar descanso" onClick={handlePomodoroBannerClick}><Coffee aria-hidden="true" /></IconButton>
            : isRest ? <IconButton label="Saltar descanso" onClick={resetTimer}><SkipForward aria-hidden="true" /></IconButton>
              : !idle && <IconButton label="Reiniciar contador" onClick={resetTimer} disabled={running}><RotateCcw aria-hidden="true" /></IconButton>}
        </div>
      </div>
    </WidgetCard>
  );
});

/** How long the current phase lasts, with the same rule as the store. */
function useTimerPlan() {
  const plan = useAppSelector(state => {
    const { pomodoroGoal, longBreakTime, shortBreakTime, pomodoroTime } = state.settings;
    const goal = pomodoroGoal || 4;
    const longRest = state.pomodoroSessions > 0 && state.pomodoroSessions % goal === 0;
    return `${goal}|${state.pomodoroSessions}|${Number(longRest)}|${state.isRest ? (longRest ? longBreakTime || 900 : shortBreakTime || 300) : pomodoroTime || 1500}|${Number(state.isRest || state.sessionType === 'pomodoro')}`;
  });
  const [goal, sessions, longRest, limit, countdown] = plan.split('|').map(Number);
  return { goal, sessions, longRest: Boolean(longRest), limit, countdown: Boolean(countdown) };
}

/** The only part that renders every second. The time comes from the store, so it cannot drift from Estudio. */
const Face = memo(function Face({ limit, countdown, running }: { limit: number; countdown: boolean; running: boolean }) {
  const { sessionTime } = useAppSlice(['sessionTime']);
  const round = useAppSelector(state => state.settings.chronoGoal || 1500);
  const text = timerText(countdown ? limit - sessionTime : sessionTime);
  const value = ringValue(sessionTime, running, countdown, limit, round);
  // A finished chronometer lap starts again from the top instead of sweeping back.
  const lap = !countdown && sessionTime > 0 && (sessionTime + Number(running)) % round === 1;
  return (
    <div className="wt-face" data-running={running || undefined} data-lap={lap || undefined}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="t" cx="50" cy="50" r="46.5" />
        <circle className="v" cx="50" cy="50" r="46.5" pathLength="1" style={{ strokeDashoffset: 1 - value, opacity: value > 0 ? 1 : 0 }} />
      </svg>
      <div className="wt-face-text" data-long={text.length > 5 || undefined}>
        <span role="timer">{text}</span>
        <Rounds />
      </div>
    </div>
  );
});

/** Pomodoros done before the long break. */
const Rounds = memo(function Rounds() {
  const { goal, sessions, longRest } = useTimerPlan();
  const resting = useAppSelector(state => state.isRest);
  const filled = longRest && resting ? goal : sessions % goal;
  if (goal > 8) return null;
  return (
    <span className="wt-rounds" role="img" aria-label={`${filled} de ${goal} pomodoros antes del descanso largo`}>
      {Array.from({ length: goal }, (_, index) => <i key={index} data-on={index < filled || undefined} />)}
    </span>
  );
});

const Durations = memo(function Durations({ seconds, onPick }: { seconds: number; onPick: (minutes: number) => void }) {
  return (
    <div className="wt-chips wh-above" role="group" aria-label="Duración del Pomodoro">
      {durationChoices(seconds).map(minutes => (
        <button key={minutes} type="button" className="unstyled-btn" aria-label={`${minutes} minutos`} aria-pressed={minutes * 60 === seconds} onClick={() => onPick(minutes)}>{minutes}</button>
      ))}
    </div>
  );
});

function Status({ running, rest, limit, countdown }: { running: boolean; rest: boolean; limit: number; countdown: boolean }) {
  const timeFormat = useAppSelector(state => state.settings.timeFormat);
  const minute = useAppSelector(state => Math.floor(state.sessionTime / 60));
  const snapshot = useAppSnapshot();
  // Read once a minute: every second it would flicker between two minutes.
  const clock = useMemo(() => {
    const elapsed = snapshot().sessionTime;
    const at = new Date(Date.now() + (countdown ? limit - elapsed : -elapsed) * 1000);
    return fmtClock(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`, timeFormat);
  }, [running, minute, limit, countdown, timeFormat, snapshot]);
  return <p className="wt-note">{!running ? 'En pausa' : `${rest ? 'Vuelves' : countdown ? 'Termina' : 'Empezó'} a las ${clock}`}</p>;
}

interface StudyLink { title: string; color: string }

/** Task, subtask or planned session that the timer adds its time to. */
function linkedStudy(state: AppContextType): StudyLink | null {
  const task = state.activeTaskId ? state.tasks.find(item => item.id === state.activeTaskId) : undefined;
  if (task) return { title: task.subtasks?.find(item => item.id === state.activeSubtaskId)?.title || task.title, color: task.courseColor || 'var(--accent)' };
  const session = state.activePlannedSessionId ? state.plannedSessions.find(item => item.id === state.activePlannedSessionId) : undefined;
  if (!session) return null;
  const course = state.courses.find(item => item.id === session.courseId);
  return { title: session.title || course?.name || 'Sesión de estudio', color: course?.color || 'var(--accent)' };
}
const sameLink = (a: StudyLink | null, b: StudyLink | null) => a === b || (a?.title === b?.title && a?.color === b?.color);

const Dot = ({ color }: { color: string }) => <span className="wh-dot" style={{ '--tone': color } as CSSProperties} />;
const LinkLine = ({ title, color }: StudyLink) => <p className="wt-timer-link"><Dot color={color} /><span className="wt-line">{title}</span></p>;
