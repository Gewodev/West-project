export interface AnalyticsSession {
  type: string;
  startedAt: string;
  duration: number;
  pauseDuration?: number;
  isDistraction?: boolean;
}
export const seconds = (value: number | undefined): number => Number.isFinite(value) ? Math.max(0, value!) : 0;
export function productiveSessions<T extends AnalyticsSession>(sessions: T[]): T[] {
  return sessions.filter(s => (s.type === 'pomodoro' || s.type === 'chrono') && !s.isDistraction && seconds(s.duration) > 0 && Number.isFinite(Date.parse(s.startedAt)));
}
function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

/** Formatea una duración en segundos mostrando segundos vivos cuando aún es menor a 1 min. */
export function formatDurationLive(totalSeconds: number): string {
  const secs = Math.round(seconds(totalSeconds));
  if (secs <= 0) return '0 min';
  if (secs < 60) return `${secs} s`;
  const mins = Math.round(secs / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
  }
  return `${mins} min`;
}

export function generateWeekData(
  sessions: AnalyticsSession[],
  now = new Date(),
  weeklyStudyTime?: Record<string, number>,
  dailyStudyTime?: number,
) {
  const focus = productiveSessions(sessions);
  const names = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const todayKey = localDay(now);
  return Array.from({length:7}, (_, i) => {
    const date = new Date(now); date.setDate(date.getDate() - (6-i));
    const key = localDay(date);
    const day = focus.filter(s => localDay(new Date(s.startedAt)) === key);
    const sessionsSec = day.reduce((sum, s) => sum + seconds(s.duration), 0);
    const trackedSec = Math.max(
      seconds(weeklyStudyTime?.[key]),
      key === todayKey ? seconds(dailyStudyTime) : 0,
    );
    const effectiveSec = Math.max(sessionsSec, trackedSec);
    return {
      day: names[date.getDay()],
      date: key,
      sessions: day.length,
      productiveSecs: effectiveSec,
      productive: effectiveSec >= 60
        ? Math.round(effectiveSec / 60)
        : (effectiveSec > 0 ? Number((effectiveSec / 60).toFixed(1)) : 0),
      paused: Math.round(day.reduce((sum, s) => sum + seconds(s.pauseDuration), 0) / 60),
    };
  });
}

/** Calcula el total de segundos de estudio combinando sesiones cerradas y contadores vivos sin duplicar. */
export function computeLiveTotalStudySeconds(
  sessions: AnalyticsSession[],
  weeklyStudyTime?: Record<string, number>,
  dailyStudyTime?: number,
  now = new Date(),
): number {
  const focus = productiveSessions(sessions);
  const sessionsByDay = new Map<string, number>();
  let completedAllTimeSecs = 0;
  for (const s of focus) {
    const dur = seconds(s.duration);
    completedAllTimeSecs += dur;
    const key = localDay(new Date(s.startedAt));
    sessionsByDay.set(key, (sessionsByDay.get(key) || 0) + dur);
  }
  const todayKey = localDay(now);
  const keys = new Set<string>([...Object.keys(weeklyStudyTime || {}), todayKey]);
  let extraTrackedSecs = 0;
  for (const key of keys) {
    const tracked = key === todayKey
      ? Math.max(seconds(weeklyStudyTime?.[key]), seconds(dailyStudyTime))
      : seconds(weeklyStudyTime?.[key]);
    extraTrackedSecs += Math.max(0, tracked - (sessionsByDay.get(key) || 0));
  }
  return completedAllTimeSecs + extraTrackedSecs;
}
export function generateHourData(sessions: AnalyticsSession[]) {
  const focus = productiveSessions(sessions);
  return Array.from({length:24}, (_,i)=>{
    const items=focus.filter(s=>new Date(s.startedAt).getHours()===i);
    const duration=items.reduce((sum,s)=>sum+seconds(s.duration),0);
    const paused=items.reduce((sum,s)=>sum+seconds(s.pauseDuration),0);
    return {hour:`${String(i).padStart(2,'0')}:00`,completions:items.length,
      avgDuration:items.length?Math.round(duration/items.length/60):0,
      efficiency:items.length?Math.round(duration/(duration+paused)*100):null};
  });
}
