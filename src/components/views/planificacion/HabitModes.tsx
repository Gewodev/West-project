import React from 'react';
import { Check, Droplets, Dumbbell, Minus, Plus } from 'lucide-react';
import { useAppSlice } from '../../../store/AppContext';
import { habitMetrics } from '../../../lib/habitMetrics';

const RING_RADIUS = 25;
const RING_CIRC = 2 * Math.PI * RING_RADIUS;

/**
 * Medidores diarios de agua y ejercicio. La activacion de estas metricas vive
 * en Ajustes (categoria Planificador); aqui solo se registra el progreso.
 */
export default function HabitModes({ date }: { date: string }) {
  const a = useAppSlice(['habits', 'updateHabit', 'recordHabitMetric']);
  const metricHabits = a.habits.filter(h => h.metricKind && !h.isArchived);
  if (!metricHabits.length) return null;

  return (
    <section className="habit-modes" aria-label="Medidores de agua y ejercicio">
      <div className="habit-metric-grid">
        {metricHabits.map(h => {
          const kind = h.metricKind!;
          const water = kind === 'water';
          const mode = habitMetrics[kind];
          const maxGoal = water ? 30 : 300;
          const goal = Math.max(1, h.dailyGoal || mode.goal);
          const value = h.amountOn?.[date] || 0;
          const step = water ? 1 : 5;
          const boostStep = water ? 2 : 10;
          const done = value >= goal;
          const percent = Math.min(100, Math.round((value / goal) * 100));
          const dashOffset = RING_CIRC * (1 - percent / 100);

          return (
            <article
              key={h.id}
              data-kind={kind}
              data-complete={done}
              style={{ '--habit-fill': `${percent}%` } as React.CSSProperties}
            >
              <div className="habit-ring-meter" aria-hidden="true">
                <svg viewBox="0 0 64 64">
                  <circle className="habit-ring-track" cx="32" cy="32" r={RING_RADIUS} />
                  <circle
                    className="habit-ring-progress"
                    cx="32"
                    cy="32"
                    r={RING_RADIUS}
                    strokeDasharray={RING_CIRC}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <span className="habit-ring-icon">
                  {water ? <Droplets size={20} /> : <Dumbbell size={20} />}
                </span>
              </div>

              <div className="habit-metric-body">
                <div className="habit-metric-top">
                  <strong>{h.name}</strong>
                  <span className={`habit-metric-badge ${done ? 'is-done' : ''}`}>
                    {done && <Check size={11} strokeWidth={2.8} />}
                    {done ? 'Meta cumplida' : `${percent}%`}
                  </span>
                </div>

                <p className="habit-metric-reading">
                  <output>{value}</output>
                  <span className="habit-metric-goal">/ {goal} {mode.unit}</span>
                </p>

                <div
                  className="habit-progress"
                  role="progressbar"
                  aria-label={'Progreso de ' + h.name}
                  aria-valuenow={Math.min(goal, value)}
                  aria-valuemin={0}
                  aria-valuemax={goal}
                >
                  <span style={{ width: `${percent}%` }} />
                </div>

                <div className="habit-metric-footer">
                  <label className="habit-goal">
                    <span>Meta</span>
                    <input
                      aria-label={'Meta de ' + h.name}
                      type="number"
                      min="1"
                      max={maxGoal}
                      value={goal}
                      onChange={e => {
                        const n = Number(e.target.value);
                        if (n >= 1 && n <= maxGoal) {
                          a.updateHabit(h.id, {
                            dailyGoal: n,
                            completedOn: value >= n
                              ? [...new Set([...h.completedOn, date])]
                              : h.completedOn.filter(d => d !== date),
                          });
                        }
                      }}
                    />
                    <span>{mode.unit}</span>
                  </label>

                  <div className="habit-metric-actions">
                    <button
                      type="button"
                      aria-label={'Restar ' + h.name}
                      title={`Restar ${step} ${mode.unit}`}
                      onClick={() => a.recordHabitMetric(kind, date, -step, h.id)}
                      disabled={value === 0}
                    >
                      <Minus size={14} />
                    </button>
                    <button
                      type="button"
                      className="habit-metric-add"
                      aria-label={'Registrar ' + h.name}
                      title={`Añadir ${step} ${mode.unit}`}
                      onClick={() => a.recordHabitMetric(kind, date, step, h.id)}
                    >
                      <Plus size={13} />
                      <span>{step}</span>
                    </button>
                    <button
                      type="button"
                      className="habit-metric-add is-boost"
                      aria-label={`Añadir ${boostStep} ${mode.unit} a ${h.name}`}
                      title={`Añadir ${boostStep} ${mode.unit}`}
                      onClick={() => a.recordHabitMetric(kind, date, boostStep, h.id)}
                    >
                      +{boostStep}
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
