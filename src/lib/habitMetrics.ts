import type { Habit } from '../store/AppContext';

export const habitMetrics = {
  water: { name: 'Agua', unit: 'vasos', goal: 8, limit: 249 },
  exercise: { name: 'Ejercicio', unit: 'min', goal: 30, limit: 1440 },
} as const;

export type HabitMetric = keyof typeof habitMetrics;
const mlPerGlass = 250;

export function millilitersToGlasses(amount: number): number {
  return Math.round((amount / mlPerGlass) * 100) / 100;
}

export function normalizeWaterHabit(habit: Habit): Habit {
  if (habit.metricKind !== 'water') return habit;
  const oldGoal = habit.dailyGoal || habitMetrics.water.goal;
  const goalWasInMl = oldGoal > 30;
  const dailyGoal = goalWasInMl ? Math.max(1, Math.round(oldGoal / mlPerGlass)) : oldGoal;
  let amountOn = habit.amountOn;
  const completedOn = new Set(habit.completedOn);
  for (const [date, amount] of Object.entries(habit.amountOn || {})) {
    if (!goalWasInMl && amount < mlPerGlass) continue;
    const remainder = amount % mlPerGlass;
    const mixedUnits = !goalWasInMl && remainder > 0 && remainder <= oldGoal;
    const glasses = Math.min(habitMetrics.water.limit, mixedUnits
      ? Math.floor(amount / mlPerGlass) + remainder
      : millilitersToGlasses(amount));
    if (amountOn === habit.amountOn) amountOn = { ...habit.amountOn };
    amountOn![date] = glasses;
    if (glasses >= dailyGoal) completedOn.add(date);
    else completedOn.delete(date);
  }
  return amountOn !== habit.amountOn || goalWasInMl
    ? { ...habit, dailyGoal, amountOn, completedOn: [...completedOn] }
    : habit;
}

export function recordMetricAmount(habit: Habit, kind: HabitMetric, date: string, delta: number): Habit {
  const { goal, limit } = habitMetrics[kind];
  const amount = Math.min(limit, Math.max(0, Math.round(((habit.amountOn?.[date] || 0) + delta) * 100) / 100));
  const meetsGoal = amount >= (habit.dailyGoal || goal);
  const completedOn = (habit.completedOn || []).filter(day => day !== date);
  if (meetsGoal) completedOn.push(date);
  return { ...habit, amountOn: { ...habit.amountOn, [date]: amount }, completedOn };
}
