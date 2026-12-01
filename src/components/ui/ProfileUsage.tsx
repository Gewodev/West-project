import { useMemo } from 'react';
import { addDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAppSlice } from '../../store/AppContext';

const minutes = (seconds: number) => `${Math.floor(seconds / 60)} min`;

export default function ProfileUsage() {
  const { studySessions, dailyMusicTime, tasks, notes } = useAppSlice([
    'studySessions', 'dailyMusicTime', 'tasks', 'notes',
  ]);
  const today = format(new Date(), 'yyyy-MM-dd');
  const week = useMemo(() => {
    const start = new Date(`${today}T12:00:00`);
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = addDays(start, index - 6);
      return { key: format(date, 'yyyy-MM-dd'), label: format(date, 'EEE', { locale: es }), study: 0, music: 0 };
    });
    const indexed = new Map(days.map(day => [day.key, day]));
    for (const session of studySessions) {
      if (session.type === 'break' || session.isDistraction || !Number.isFinite(session.duration)) continue;
      const date = new Date(session.startedAt);
      if (!Number.isFinite(date.getTime())) continue;
      const day = indexed.get(format(date, 'yyyy-MM-dd'));
      if (day) day.study += Math.max(0, session.duration);
    }
    return days;
  }, [studySessions, today]);
  const days = week.map(day => ({ ...day, music: Math.max(0, dailyMusicTime[day.key] || 0) }));
  const max = Math.max(60, ...days.flatMap(day => [day.study, day.music]));
  const totals = days.reduce((out, day) => ({ study: out.study + day.study, music: out.music + day.music }), { study: 0, music: 0 });
  return <section className="bento-card profile-usage" data-settings-title="Uso en este dispositivo" aria-label="Uso en este dispositivo">
    <h3>Uso en este dispositivo</h3>
    <dl>
      <div><dt>Estudio en 7 días</dt><dd>{minutes(totals.study)}</dd></div>
      <div><dt>Música en 7 días</dt><dd>{minutes(totals.music)}</dd></div>
      <div><dt>Tareas</dt><dd>{tasks.length}</dd></div>
      <div><dt>Apuntes</dt><dd>{notes.length}</dd></div>
    </dl>
    <div className="profile-usage-chart" aria-label="Tiempo de estudio y música por día">
      {days.map(day => <div key={day.key} className="profile-usage-day" title={`${day.key} · Estudio ${minutes(day.study)} · Música ${minutes(day.music)}`}>
        <div className="profile-usage-bars" aria-hidden="true">
          <span style={{ height: `${100 * day.study / max}%` }}/><span style={{ height: `${100 * day.music / max}%` }}/>
        </div>
        <span>{day.label}</span>
      </div>)}
    </div>
    <div className="profile-usage-legend"><span>Estudio</span><span>Música</span></div>
  </section>;
}
