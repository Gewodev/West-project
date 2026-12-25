import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { calculateStreak, getGoalForDay } from '../../lib/studyStreak';
import {
  dayKeyOf, dayNumber, filterRows, isFiltered, periodOf, readSessions, secondsIn, studyDays, studyReport,
  type Period, type Range, type StatCourse, type StatSession, type StatTask, type StudyFilter,
} from '../../lib/studyAnalytics';
import { homeSnapshot, sameHomeSnapshot } from '../../lib/viewSnapshots';
import { useAppSelector, useAppSlice } from '../../store/AppContext';
import { useToday } from '../home/data/clock';
import { bestStreak } from '../home/widgets/tiempo/calc';
import { Button, Card } from '../ui/kit';
import { CourseTime } from './CourseTime';
import { FocusByLength } from './FocusByLength';
import { SessionList } from './SessionList';
import { OTHERS, StudyChart, type Series } from './StudyChart';
import { StudyHoursPanel } from './StudyHoursPanel';
import { Summary } from './Summary';
import { TasksPanel } from './TasksPanel';
import { TipArea } from './Tip';
import { Toolbar } from './Toolbar';
import { YearMap } from './YearMap';
import './analytics.css';

const ALL: StudyFilter = { course: '', mode: 'all' };
/** Courses with their own colour in the main chart. The rest go together. */
const COLOURS = 5;
/** Waking hours are always in the map; earlier or later ones only if there is study in them. */
const HOURS = [8, 22];

export function Dashboard({ sessions, tasks, onClose }: { sessions: StatSession[]; tasks: StatTask[]; onClose: () => void }) {
  // Rounded to the minute, so a running timer does not render this every second.
  const { weeklyStudyTime, dailyStudyTime, settings, courses } = useAppSelector(homeSnapshot, sameHomeSnapshot);
  const { updateStudySession, dailyMusicTime } = useAppSlice(['updateStudySession', 'dailyMusicTime']);
  const todayKey = useToday();
  const today = dayNumber(todayKey);
  const [period, setPeriod] = useState<Period>(() => periodOf('week', today));
  const [filter, setFilter] = useState<StudyFilter>(ALL);
  const [selected, setSelected] = useState<Range | null>(null);
  const page = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.dispatchEvent(new Event('west:stats-flush-now'));
    const opener = document.activeElement as HTMLElement | null;
    page.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.stopPropagation();
      if (selected) setSelected(null); else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, onClose]);

  /* Everything saved: once per change of data. */
  const goal = settings?.dailyGoal ?? 240, history = settings?.dailyGoalHistory, initial = settings?.initialDailyGoal;
  const goalOf = useMemo(() => {
    const known = new Map<number, number>();
    return (day: number) => {
      let value = known.get(day);
      if (value === undefined) known.set(day, value = getGoalForDay(dayKeyOf(day), goal, history, initial));
      return value;
    };
  }, [goal, history, initial]);
  const list = courses as StatCourse[];
  const rows = useMemo(() => readSessions(sessions, list, tasks), [sessions, list, tasks]);
  const everything = useMemo(() => studyDays(rows, ALL, { ...weeklyStudyTime, [todayKey]: Math.max(weeklyStudyTime[todayKey] ?? 0, dailyStudyTime) }), [rows, weeklyStudyTime, dailyStudyTime, todayKey]);
  const { streak, best, first } = useMemo(() => {
    const totals: Record<string, number> = {};
    let oldest = today;
    for (const [day, { seconds }] of everything) {
      totals[dayKeyOf(day)] = seconds;
      if (seconds >= 60 && day < oldest) oldest = day;
    }
    return {
      streak: calculateStreak(totals, goal, history, initial, new Date(`${todayKey}T12:00:00`)),
      best: bestStreak(totals, day => goalOf(dayNumber(day))),
      first: oldest,
    };
  }, [everything, goal, history, initial, goalOf, today, todayKey]);
  const [hourFrom, hourTo] = useMemo(() => rows.reduce(([from, to], row) => (row.distraction ? [from, to]
    : row.parts.reduce(([low, high], part) => [Math.min(low, part.hour), Math.max(high, part.hour)], [from, to])), HOURS), [rows]);

  /* What the controls choose. */
  const filtered = isFiltered(filter);
  const shownRows = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const days = useMemo(() => (filtered ? studyDays(shownRows, filter) : everything), [filtered, shownRows, filter, everything]);
  const report = useMemo(() => studyReport(period, days, shownRows, goalOf, today), [period, days, shownRows, goalOf, today]);
  const looks = useMemo(() => new Map<string, Series>(list.map(({ id, name, color }) => [id, { id, name, color }])), [list]);
  const series = useMemo(() => {
    const own = report.courses.filter(share => share.id && share.seconds >= 60);
    const named = own.slice(0, COLOURS).map(share => looks.get(share.id)!);
    if (own.length > COLOURS) named.push({ id: OTHERS, name: 'Otros cursos', color: 'var(--ink-3)' });
    if (report.courses.some(share => !share.id && share.seconds >= 60)) named.push({ id: '', name: 'Sin curso', color: '' });
    return named;
  }, [report.courses, looks]);
  const listed = useMemo(() => (selected ? report.rows.filter(row => row.day >= selected.from && row.day <= selected.to) : report.rows), [report.rows, selected]);
  const music = useMemo(() => {
    let sum = 0;
    for (let day = report.elapsed.from; day <= report.elapsed.to; day++) sum += dailyMusicTime?.[dayKeyOf(day)] ?? 0;
    return Math.floor(sum / 60) * 60;
  }, [dailyMusicTime, report.elapsed]);

  const changePeriod = useCallback((next: Period) => { setPeriod(next); setSelected(null); }, []);
  const changeFilter = useCallback((next: StudyFilter) => { setFilter(next); setSelected(null); }, []);
  const pickCourse = useCallback((course: string) => changeFilter({ ...filter, course }), [changeFilter, filter]);
  const pickDay = useCallback((day: number) => {
    setPeriod(old => (old.unit !== 'year' && old.from <= day && day <= old.to ? old : periodOf(old.unit === 'year' ? 'month' : old.unit, day)));
    setSelected({ from: day, to: day });
  }, []);
  const clear = useCallback(() => setSelected(null), []);

  const course = looks.get(filter.course)?.name ?? '';
  const mapEnd = Math.min(today, Math.max(report.period.to, today - 365));
  // The map of the year is the heaviest panel: it can arrive a frame later than the figures.
  const map = useDeferredValue(useMemo(() => ({ days, end: mapEnd, period: report.period as Range, filtered }), [days, mapEnd, report.period, filtered]));
  const animation = `${period.unit}${period.from}${filter.course}${filter.mode}`;
  const tasksPanel = <TasksPanel tasks={tasks} report={report} today={today} course={course} />;

  return (
    <div ref={page} className="page-container an-page" role="region" aria-label="Estadísticas de estudio" tabIndex={-1}>
      <TipArea className="an-canvas">
        <Toolbar period={period} today={today} first={first} filter={filter} courses={list} onPeriod={changePeriod} onFilter={changeFilter} onClose={onClose} />
        {everything.size === 0 ? (
          <>
            <section className="an-empty">
              <h1>Aún no hay estudio que mostrar</h1>
              <p>Usa el temporizador y aquí verás tus horas, tus cursos y a qué hora te concentras mejor.</p>
              <Button variant="primary" onClick={onClose}>Ir al temporizador</Button>
            </section>
            {tasks.length > 0 && tasksPanel}
          </>
        ) : (
          <>
            <Summary report={report} filter={filter} course={course} today={today} streak={streak} best={best} whole={filtered ? secondsIn(everything, report.elapsed) : 0} />
            <Card className="an-card an-main">
              <StudyChart report={report} series={series} showGoal={!filtered} selected={selected} onSelect={setSelected} animation={animation} />
              <CourseTime report={report} series={series} courses={looks} today={today} picked={filter.course} onPick={pickCourse} />
            </Card>
            <SessionList rows={listed} selected={selected} courses={looks} tasks={tasks} hour12={settings?.timeFormat === '12h'} onClear={clear} onUpdate={updateStudySession} />
            <StudyHoursPanel report={report} from={hourFrom} to={hourTo} />
            <FocusByLength report={report} music={music} onPickDay={pickDay} />
            <YearMap {...map} goalOf={goalOf} today={today} onPickDay={pickDay} />
            {tasksPanel}
          </>
        )}
      </TipArea>
    </div>
  );
}
