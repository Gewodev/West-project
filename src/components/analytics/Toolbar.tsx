import { memo, useMemo } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { nextPeriod, periodOf, previousPeriod, type Period, type PeriodUnit, type StatCourse, type StudyFilter } from '../../lib/studyAnalytics';
import WestSelect from '../ui/WestSelect';
import { Button, IconButton, Segmented } from '../ui/kit';
import { periodLabel } from './text';

const UNITS = [
  { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'quarter', label: 'Trimestre' }, { value: 'year', label: 'Año' },
] as const satisfies readonly { value: PeriodUnit; label: string }[];
const MODES = [{ value: 'all', label: 'Todo el estudio' }, { value: 'pomodoro', label: 'Pomodoro' }, { value: 'chrono', label: 'Cronómetro' }];

/** Everything under this row follows it: one period, one course, one kind of session. */
export const Toolbar = memo(function Toolbar({ period, today, first, filter, courses, onPeriod, onFilter, onClose }: {
  period: Period;
  today: number;
  /** Day of the oldest study, to know how far back it can go. */
  first: number;
  filter: StudyFilter;
  courses: StatCourse[];
  onPeriod: (period: Period) => void;
  onFilter: (filter: StudyFilter) => void;
  onClose: () => void;
}) {
  const options = useMemo(() => [{ value: '', label: 'Todos los cursos' }, ...courses.map(({ id, name, color }) => ({ value: id, label: name, color }))], [courses]);
  const current = period.from <= today && today <= period.to;
  return (
    <header className="an-bar">
      <div className="an-bar-title">
        <IconButton label="Volver a Estudio" variant="ghost" onClick={onClose}><ArrowLeft size={17} /></IconButton>
        <strong>Estadísticas</strong>
      </div>
      <div className="an-bar-period">
        {/* The day in view decides which month or year opens. */}
        <Segmented label="Periodo" options={UNITS} value={period.unit} onChange={unit => onPeriod(periodOf(unit, current ? today : period.to))} />
        <div className="an-step">
          <IconButton label="Periodo anterior" variant="ghost" size={30} disabled={period.from <= first} onClick={() => onPeriod(previousPeriod(period))}><ChevronLeft size={17} /></IconButton>
          <span aria-live="polite">{periodLabel(period, today)}</span>
          <IconButton label="Periodo siguiente" variant="ghost" size={30} disabled={period.to >= today} onClick={() => onPeriod(nextPeriod(period))}><ChevronRight size={17} /></IconButton>
        </div>
        {!current && <Button size="sm" onClick={() => onPeriod(periodOf(period.unit, today))}>Hoy</Button>}
      </div>
      <div className="an-bar-filters">
        <WestSelect value={filter.course} onChange={course => onFilter({ ...filter, course })} options={options} ariaLabel="Filtrar por curso" />
        <WestSelect value={filter.mode} onChange={mode => onFilter({ ...filter, mode: mode as StudyFilter['mode'] })} options={MODES} ariaLabel="Filtrar por tipo de sesión" />
      </div>
    </header>
  );
});
