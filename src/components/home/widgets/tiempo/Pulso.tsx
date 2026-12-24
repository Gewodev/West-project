import { memo } from 'react';
import { useAppSlice, useTaskPresentationSlice } from '../../../../store/AppContext';
import { useDaySchedule } from '../../data/agenda';
import { durationText } from '../../data/format';
import { useStudy } from '../../data/study';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const TONES = ['var(--accent)', 'var(--success)', 'var(--warning)'];

/** Study, tasks and habits of today as three rings, with the classes left in the title. */
export const Pulso = memo(function Pulso(_: WidgetProps) {
  const { setNavigateTo, habits = [] } = useAppSlice(['setNavigateTo', 'habits']);
  const { tasks = [] } = useTaskPresentationSlice(['tasks']);
  const { today, goalMinutes, todaySeconds, goalProgress } = useStudy();
  const { slots, minute } = useDaySchedule();
  const due = tasks.filter(task => task.status !== 'completado' && task.dueDate && task.dueDate.slice(0, 10) <= today).length;
  const done = tasks.filter(task => task.status === 'completado' && task.completedAt?.startsWith(today)).length;
  const active = habits.filter(habit => !habit.isArchived);
  const marked = active.filter(habit => habit.completedOn?.includes(today)).length;
  const left = slots.filter(slot => slot.kind === 'class' && slot.endMin > minute).length;
  const rows = [
    { label: 'Estudio', value: durationText(todaySeconds / 60), of: goalMinutes ? `de ${durationText(goalMinutes)}` : '', share: goalProgress, view: 'estudio' as const },
    { label: 'Tareas', value: String(done), of: due ? `y ${due} por hacer` : 'hechas hoy', share: done + due ? done / (done + due) : 0, view: 'tareas' as const },
    { label: 'Hábitos', value: String(marked), of: active.length ? `de ${active.length}` : 'sin crear', share: active.length ? marked / active.length : 0, view: 'planificacion' as const },
  ];
  return (
    <WidgetCard plain title="Hoy" className="wt-pulse">
      <svg className="wt-rings" viewBox="0 0 100 100" aria-hidden="true">
        {rows.map((row, index) => {
          const r = 44 - index * 13;
          return (
            <g key={row.label} style={{ color: TONES[index] }}>
              <circle className="t" cx="50" cy="50" r={r} />
              <circle className="v" cx="50" cy="50" r={r} pathLength={1} style={{ strokeDashoffset: 1 - Math.min(1, row.share), opacity: row.share > 0 ? 1 : 0 }} />
            </g>
          );
        })}
      </svg>
      <div className="wt-pulse-side">
        <p className="wt-pulse-title"><b>Hoy</b> {left ? `${left} ${left === 1 ? 'clase' : 'clases'} por delante` : slots.length ? 'sin más clases' : 'sin clases'}</p>
        <ul>
          {rows.map((row, index) => (
            <li key={row.label}>
              <button type="button" className="unstyled-btn" onClick={() => setNavigateTo(row.view)}>
                <i style={{ background: TONES[index] }} /><span>{row.label}</span><b>{row.value}</b><small>{row.of}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </WidgetCard>
  );
});
