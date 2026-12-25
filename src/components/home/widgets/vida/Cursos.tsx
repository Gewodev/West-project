import { memo, useMemo, type CSSProperties } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useAppSlice, useTaskPresentationSlice } from '../../../../store/AppContext';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { FitGrid } from './FitGrid';

export const Cursos = memo(function Cursos(_: WidgetProps) {
  const { courses = [], navigateToCourse, setNavigateTo } = useAppSlice(['courses', 'navigateToCourse', 'setNavigateTo']);
  const { tasks = [] } = useTaskPresentationSlice(['tasks']);
  const rows = useMemo(() => {
    const counts = new Map<string, { done: number; pending: number }>();
    for (const task of tasks) {
      const count = counts.get(task.course) ?? { done: 0, pending: 0 };
      if (task.status === 'completado') count.done++; else count.pending++;
      counts.set(task.course, count);
    }
    return courses.map(course => ({ course, ...(counts.get(course.name) ?? { done: 0, pending: 0 }) })).sort((a, b) => b.pending - a.pending);
  }, [courses, tasks]);
  return (
    <WidgetCard title="Cursos" aside={courses.length || undefined} className="wv-courses" action={{ label: 'Ver todos los cursos', children: <ArrowUpRight size={15} />, onClick: () => setNavigateTo('cursos') }}>
      {rows.length ? (
        <FitGrid items={rows} row={[34, 46]} columnWidth={220} label="Cursos" more={hidden => `${hidden} más`} render={({ course, done, pending }) => {
          const share = done + pending ? done / (done + pending) : 0;
          return (
            <li key={course.id}>
              <button type="button" className="unstyled-btn wv-btn wv-hover wv-course" style={{ '--tone': course.color || 'var(--accent)' } as CSSProperties} onClick={() => navigateToCourse(course.id)}
                title={done + pending ? `${done} de ${done + pending} tareas hechas` : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle className="t" cx="12" cy="12" r="9.5" />{share > 0 && <circle className="v" cx="12" cy="12" r="9.5" pathLength={1} strokeDasharray={`${share} 1`} />}</svg>
                <b>{course.name}</b>
                <small>{pending ? `${pending} por hacer` : done ? 'Al día' : 'Sin tareas'}</small>
              </button>
            </li>
          );
        }} />
      ) : <WidgetEmpty action={<button type="button" className="btn-secondary" onClick={() => setNavigateTo('cursos')}>Crear curso</button>}>Crea tus cursos para agrupar tareas, notas y tiempo.</WidgetEmpty>}
    </WidgetCard>
  );
});
