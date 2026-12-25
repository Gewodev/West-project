import { memo } from 'react';
import { useAppSlice } from '../../../../store/AppContext';
import { durationText } from '../../data/format';
import { useStudy } from '../../data/study';
import { useHomeConfig } from '../../HomeConfig';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { BigTime } from './parts';

export const MetaDiaria = memo(function MetaDiaria({ h }: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { config } = useHomeConfig();
  const { todaySeconds, goalMinutes, goalProgress, weekSeconds } = useStudy();
  const style = config.dailyGoalWidgetStyle || 'minimal';
  const minutes = Math.floor(todaySeconds / 60);
  const missing = goalMinutes - minutes;
  const met = goalMinutes > 0 && missing <= 0;
  const percent = Math.floor(goalProgress * 100);
  const note = goalMinutes <= 0 ? 'Sin meta' : met ? 'Meta cumplida' : `Faltan ${durationText(missing)}`;
  const low = h === 1, ring = style === 'anillo';
  return (
    <WidgetCard
      title="Meta diaria"
      plain={low || ring}
      aside={<span className="wt-goal-aside">{note}</span>}
      onOpen={() => setNavigateTo('estudio')}
      openLabel={`Meta diaria: ${durationText(minutes)} de ${durationText(goalMinutes)}. Abrir Estudio`}
      className={`wt-goal ${low ? 'wt-low' : ''}`}
    >
      <div className="wt-goal-box" data-style={style} data-met={met || undefined}>
        {ring && (
          <span className="wt-goal-ring">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle className="t" cx="50" cy="50" r="44" />
              <circle className="v" cx="50" cy="50" r="44" pathLength="1" style={{ strokeDashoffset: 1 - goalProgress, opacity: goalProgress > 0 ? 1 : 0 }} />
            </svg>
            {!low && <b>{percent}<small>%</small></b>}
          </span>
        )}
        <div className="wt-goal-text">
          {ring && !low && <h3>Meta diaria</h3>}
          <BigTime minutes={minutes} />
          <span className="wt-note wt-goal-of">de {durationText(goalMinutes)}</span>
        </div>
        <div className="wt-goal-side">
          {(low || ring) && <span className="wt-note">{note}</span>}
          {!low && <span className="wt-note">{durationText(weekSeconds / 60)} esta semana</span>}
        </div>
        {!ring && <span className="wt-goal-bar" role="progressbar" aria-label="Progreso de estudio de hoy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ scale: `${goalProgress} 1` }} /></span>}
      </div>
    </WidgetCard>
  );
});
