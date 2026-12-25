import type { ReactNode } from 'react';
import { homeSnapshot, sameHomeSnapshot } from '../../lib/viewSnapshots';
import { fmtClock, useAppSelector, useAppSlice } from '../../store/AppContext';
import { useDaySchedule } from './data/agenda';
import { useStudy } from './data/study';
import { homeFacts, homeHeadline } from './headline';

/** Name every new profile starts with. It is not the person's, so it isn't used to greet. */
const PLACEHOLDER_NAME = 'MaxCB';

function useHomeText() {
  const { tasks = [], settings } = useAppSelector(homeSnapshot, sameHomeSnapshot);
  const { habits = [] } = useAppSlice(['habits']);
  const { slots, minute } = useDaySchedule();
  const { today, todaySeconds, goalMinutes } = useStudy();
  const open = tasks.filter(task => task.status !== 'completado' && task.dueDate);
  const dueToday = open.filter(task => task.dueDate!.slice(0, 10) === today).map(task => task.title);
  const overdue = open.filter(task => task.dueDate!.slice(0, 10) < today).length;
  const active = habits.filter(habit => !habit.isArchived);
  const name = settings?.userName?.trim();
  return {
    title: homeHeadline({
      minute, slots, dueToday, overdue,
      name: name && name !== PLACEHOLDER_NAME ? name.split(/\s+/)[0] : undefined,
      clock: value => fmtClock(value, settings?.timeFormat === '12h' ? '12h' : '24h'),
    }),
    facts: homeFacts({
      studiedMinutes: Math.floor(todaySeconds / 60),
      goalMinutes, dueToday: dueToday.length, overdue,
      habits: active.length,
      habitsDone: active.filter(habit => habit.completedOn?.includes(today)).length,
    }),
  };
}

export function HomeHeader({ editing, children }: { editing: boolean; children: ReactNode }) {
  const { title, facts } = useHomeText();
  return (
    <header className="wh-top" data-editing={editing || undefined}>
      <div className="wh-top-text" key={editing ? 'edit' : 'live'}>
        <h1>{editing ? 'Personaliza Inicio' : title}</h1>
        <p>{editing ? 'Arrastra para mover y tira de la esquina para cambiar el tamaño.' : facts}</p>
      </div>
      <div className="wh-top-actions">{children}</div>
    </header>
  );
}
