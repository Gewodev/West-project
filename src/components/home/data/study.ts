import { useMemo } from 'react';
import { calculateStreak, getGoalForDay } from '../../../lib/studyStreak';
import { homeSnapshot, sameHomeSnapshot } from '../../../lib/viewSnapshots';
import { useAppSelector } from '../../../store/AppContext';
import { useToday } from './clock';
import { weekDays } from './format';

/** Study time rounded to minutes, so a running timer does not render Inicio every second. */
export function useStudy() {
  const { weeklyStudyTime, dailyStudyTime, settings } = useAppSelector(homeSnapshot, sameHomeSnapshot);
  const today = useToday();
  const goal = settings?.dailyGoal ?? 240;
  const history = settings?.dailyGoalHistory;
  const initial = settings?.initialDailyGoal;
  return useMemo(() => {
    const goalOf = (day: string) => getGoalForDay(day, goal, history, initial);
    const secondsOf = (day: string) => (day === today ? Math.max(dailyStudyTime, weeklyStudyTime[day] || 0) : weeklyStudyTime[day] || 0);
    const week = weekDays(today).map(day => ({ day, seconds: secondsOf(day), goalMinutes: goalOf(day), isToday: day === today, isFuture: day > today }));
    return {
      today,
      goalMinutes: goal,
      todaySeconds: dailyStudyTime,
      /** 0 to 1, or 0 without a goal. */
      goalProgress: goal > 0 ? Math.min(1, dailyStudyTime / (goal * 60)) : 0,
      week,
      weekSeconds: week.reduce((sum, item) => sum + item.seconds, 0),
      streak: calculateStreak(weeklyStudyTime, goal, history, initial),
      goalOf,
      secondsOf,
    };
  }, [weeklyStudyTime, dailyStudyTime, goal, history, initial, today]);
}
