import { useMemo, useState } from 'react';
import type { StudySession } from '../../store/AppContext';
import './study-workspace.css';

const stages = [
  { label: 'Inicio', ratio: 0 },
  { label: 'Ritmo', ratio: .25 },
  { label: 'Enfoque', ratio: .5 },
  { label: 'Tramo final', ratio: .75 },
  { label: 'Meta', ratio: 1 },
];

function elapsedLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds} s`;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

export default function StudyForestRPG({
  todaySessions, isRunning, sessionTime, targetSeconds, mode,
}: {
  todaySessions: StudySession[];
  isRunning: boolean;
  sessionTime: number;
  targetSeconds: number;
  mode: 'pomodoro' | 'cronometro' | 'descanso';
}) {
  const [inspected, setInspected] = useState<number | null>(null);
  const target = Math.max(60, targetSeconds || 1500);
  const progress = Math.max(0, Math.min(1, sessionTime / target));
  const pct = Math.round(progress * 100);
  const current = Math.floor(progress * (stages.length - 1));
  const remaining = Math.ceil(Math.max(0, target - sessionTime));
  const completed = useMemo(() => todaySessions.filter(session =>
    session.type !== 'break' && !session.isDistraction && (session.duration || 0) >= 60
  ).length, [todaySessions]);
  const selected = inspected === null ? null : stages[inspected];

  return (
    <section className="study-session-stages" data-estudio-stage-map="" aria-label="Progreso de la sesión">
      <header>
        <div>
          <strong>{mode === 'descanso' ? 'Progreso del descanso' : 'Progreso de la sesión'}</strong>
          <span>{remaining > 0 ? `${isRunning ? '' : 'En espera · '}Quedan ${elapsedLabel(remaining)}` : 'Meta completada'}</span>
        </div>
        <div>
          <strong>{pct}%</strong>
          {completed > 0 && <span>{completed} {completed === 1 ? 'bloque hoy' : 'bloques hoy'}</span>}
        </div>
      </header>
      <progress value={pct} max={100} aria-label="Tiempo completado" />
      <div className="study-stage-steps" role="group" aria-label="Etapas de la sesión">
        {stages.map((stage, index) => (
          <button key={stage.label} type="button" aria-current={current === index ? 'step' : undefined}
            aria-pressed={inspected === index}
            onClick={() => setInspected(inspected === index ? null : index)}>
            {stage.label}
          </button>
        ))}
      </div>
      {selected && <p>{selected.label} · {elapsedLabel(Math.round(selected.ratio * target))} desde el inicio</p>}
    </section>
  );
}
