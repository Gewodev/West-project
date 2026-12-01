import type {AppContextType} from '../store/AppContext';
const keys=['tasks','notes','settings','dailyStudyTime','weeklyStudyTime','tracks','trackHistory','updateSettings','setNavigateTo','setFocusedEventId','setFocusedTaskId','plannedSessions','courses'] as const;
type HomeSnapshot = Pick<AppContextType, typeof keys[number]>;
const weeklyMinutes = new WeakMap<HomeSnapshot['weeklyStudyTime'], HomeSnapshot['weeklyStudyTime']>();
let lastHomeSnapshot: HomeSnapshot | undefined;

function hasSameStudyMinutes(seconds: HomeSnapshot['weeklyStudyTime'], rounded: HomeSnapshot['weeklyStudyTime']): boolean {
  let count = 0;
  for (const day of Object.keys(seconds)) {
    if (Math.floor(seconds[day] / 60) * 60 !== rounded[day]) return false;
    count++;
  }
  return count === Object.keys(rounded).length;
}

export function homeSnapshot(state: AppContextType): HomeSnapshot {
  const dailyStudyTime = Math.floor(state.dailyStudyTime / 60) * 60;
  const previous = lastHomeSnapshot;
  let weeklyStudyTime = weeklyMinutes.get(state.weeklyStudyTime);
  if (!weeklyStudyTime) {
    weeklyStudyTime = previous && hasSameStudyMinutes(state.weeklyStudyTime, previous.weeklyStudyTime)
      ? previous.weeklyStudyTime
      : Object.fromEntries(Object.entries(state.weeklyStudyTime)
        .map(([day, seconds]) => [day, Math.floor(seconds / 60) * 60]));
    weeklyMinutes.set(state.weeklyStudyTime, weeklyStudyTime);
  }
  if (previous && previous.dailyStudyTime === dailyStudyTime && previous.weeklyStudyTime === weeklyStudyTime &&
    keys.every(key => key === 'dailyStudyTime' || key === 'weeklyStudyTime' || previous[key] === state[key])) {
    return previous;
  }
  lastHomeSnapshot = {
    tasks: state.tasks, notes: state.notes, settings: state.settings, tracks: state.tracks,
    trackHistory: state.trackHistory, courses: state.courses, plannedSessions: state.plannedSessions,
    updateSettings: state.updateSettings, setNavigateTo: state.setNavigateTo,
    setFocusedTaskId: state.setFocusedTaskId, setFocusedEventId: state.setFocusedEventId,
    dailyStudyTime, weeklyStudyTime,
  };
  return lastHomeSnapshot;
}
export function sameTaskPresentation(a:readonly any[],b:readonly any[]){return a===b||a.length===b.length&&a.every((task,i)=>{const next=b[i];return task===next||Object.keys(task).filter(key=>key!=='studyTime').length===Object.keys(next).filter(key=>key!=='studyTime').length&&Object.keys(task).every(key=>key==='studyTime'||Object.is(task[key],next[key]));});}
export function sameHomeSnapshot(a: HomeSnapshot, b: HomeSnapshot): boolean {
  return a === b || keys.every(key => {
    if (Object.is(a[key], b[key])) return true;
    if (key === 'tasks') return sameTaskPresentation(a.tasks, b.tasks);
    if (key !== 'weeklyStudyTime') return false;
    const days = Object.keys(a.weeklyStudyTime);
    return days.length === Object.keys(b.weeklyStudyTime).length &&
      days.every(day => a.weeklyStudyTime[day] === b.weeklyStudyTime[day]);
  });
}
