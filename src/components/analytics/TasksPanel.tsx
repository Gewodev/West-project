import { memo, useCallback, useMemo, useState, type CSSProperties } from 'react';
import { taskReport, type Period, type Range, type StatTask, type StudyReport } from '../../lib/studyAnalytics';
import { Button, Card } from '../ui/kit';
import { Figure } from './Figure';
import { useTip } from './Tip';
import { beforeNote, beforePhrase, count, percent, timeText } from './text';

const SHOWN = 6;

/** What got done in the period and how the work of each course stands now. */
export const TasksPanel = memo(function TasksPanel({ tasks, report, today, course }: { tasks: StatTask[]; report: StudyReport; today: number; course: string }) {
  const [all, setAll] = useState(false);
  const { period, elapsed, before }: { period: Period; elapsed: Range; before: Range } = report;
  const work = useMemo(() => taskReport(course ? tasks.filter(task => task.course === course) : tasks, elapsed, before, today), [tasks, course, elapsed, before, today]);
  const { groups } = work;
  const long = groups.length > SHOWN + 1;
  const open = work.doing + work.waiting;

  useTip('tareas', useCallback(index => {
    const group = groups[index];
    return group ? {
      title: group.course,
      rows: [
        { label: 'Completadas', value: String(group.done) }, { label: 'En proceso', value: String(group.doing) }, { label: 'Pendientes', value: String(group.waiting) },
        { label: 'Tiempo dedicado', value: timeText(group.spent) }, { label: 'Tiempo estimado', value: group.estimated ? timeText(group.estimated) : 'Sin estimar' },
      ],
    } : null;
  }, [groups]));

  return (
    <Card className="an-card an-tasks" aria-label="Tareas">
      <header className="an-head"><h2>Tareas</h2>
        {tasks.length > 0 && <span className="an-states" aria-hidden="true"><i data-state="done" />Completadas<i data-state="doing" />En proceso<i data-state="waiting" />Pendientes</span>}
      </header>
      {work.done + open === 0 ? <p className="an-none">{course ? `Sin tareas de ${course}.` : 'Las tareas que crees aparecerán aquí.'}</p> : (
        <div className="an-tasks-body">
          <dl className="an-task-figures">
            <div><dt>Completadas</dt><dd><Figure>{String(work.completed)}</Figure>{work.completedBefore > 0 && <small>{beforeNote(period.unit, beforePhrase(period, today), String(work.completedBefore))}</small>}</dd></div>
            <div><dt>A tiempo</dt><dd><Figure>{work.dated ? percent(work.onTime / work.dated) : '—'}</Figure><small>{work.dated ? `${work.onTime} de ${work.dated} con fecha` : 'Ninguna con fecha'}</small></dd></div>
            <div><dt>Por hacer</dt><dd><Figure>{String(open)}</Figure><small>{work.overdue ? count(work.overdue, 'vencida', 'vencidas') : 'Ninguna vencida'}</small></dd></div>
          </dl>
          <div>
            <ul className="an-task-courses">
              {(long && !all ? groups.slice(0, SHOWN) : groups).map((group, index) => (
                <li key={group.course} data-tip={`tareas:${index}`}>
                  <i style={{ '--c': group.color || undefined } as CSSProperties} />
                  <b>{group.course}</b>
                  <span className="an-parts" data-anchor="">
                    {(['done', 'doing', 'waiting'] as const).map(state => group[state] > 0 && <i key={state} data-state={state} style={{ flexGrow: group[state] }} />)}
                  </span>
                  <span>{group.done} de {group.done + group.doing + group.waiting}</span>
                  <span>{timeText(group.spent)}{group.estimated > 0 && <small> de {timeText(group.estimated)}</small>}</span>
                </li>
              ))}
            </ul>
            {long && <Button variant="ghost" size="sm" onClick={() => setAll(value => !value)}>{all ? 'Ver menos' : `Ver los ${groups.length} cursos`}</Button>}
          </div>
        </div>
      )}
    </Card>
  );
});
