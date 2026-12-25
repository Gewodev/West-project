import { memo, useMemo, type CSSProperties } from 'react';
import { useAppSlice, useTaskPresentationSlice } from '../../../../store/AppContext';
import { durationText } from '../../data/format';
import { useStudy } from '../../data/study';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { courseWeek } from './calc';
import { BigTime } from './parts';

export const EstudioCursos = memo(function EstudioCursos({ h }: WidgetProps) {
  const { setNavigateTo, navigateToCourse, courses = [], studySessions = [] } = useAppSlice(['setNavigateTo', 'navigateToCourse', 'courses', 'studySessions']);
  const { tasks = [] } = useTaskPresentationSlice(['tasks']);
  const { today, weekSeconds } = useStudy();
  const { rows, total } = useMemo(() => courseWeek(today, courses, tasks, studySessions, weekSeconds), [today, courses, tasks, studySessions, weekSeconds]);
  const top = rows[0]?.seconds || 1;
  return (
    <WidgetCard title="Estudio por curso" aside="Esta semana" className="wt-courses">
      {rows.length ? (
        <>
          {h >= 4 && <BigTime minutes={total / 60} />}
          <FitList items={rows} row={34} columnWidth={300} label="Tiempo por curso" more={hidden => `${hidden} más`} render={row => (
            <li key={row.id || 'none'}>
              <button type="button" className="unstyled-btn wt-course" style={{ '--tone': row.color || 'var(--ink-3)', '--share': row.seconds / top } as CSSProperties}
                onClick={() => (row.id ? navigateToCourse(row.id) : setNavigateTo('estudio'))}>
                <span>{row.name}</span><b>{durationText(row.seconds / 60)}</b><i />
              </button>
            </li>
          )} />
        </>
      ) : (
        <WidgetEmpty action={<button type="button" className="btn-secondary" onClick={() => setNavigateTo('estudio')}>Empezar a estudiar</button>}>Cuando estudies, aquí verás en qué cursos se fue tu semana.</WidgetEmpty>
      )}
    </WidgetCard>
  );
});
