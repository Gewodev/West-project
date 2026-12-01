import { useState } from 'react';

interface FocusPoint {
  id: string;
  mode: 'pomodoro' | 'chrono';
  modeLabel: string;
  dateShort: string;
  timeShort: string;
  minutes: number;
  focusPct: number;
  pauseMin: number;
}

export default function AnalyticsFocusScatter({ points, meanMin, pearsonR, slope, intercept }: {
  points: FocusPoint[];
  meanMin: number;
  pearsonR: number | null;
  slope: number;
  intercept: number;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  if (!points.length) return <p className="analytics-empty">Completa una sesión para comparar duración y enfoque.</p>;

  const left = 34, top = 12, right = 401, bottom = 182;
  const high = Math.max(...points.map(point => point.minutes));
  const low = Math.min(...points.map(point => point.minutes));
  const max = Math.max(30, Math.ceil(high / 15) * 15);
  const toX = (minutes: number) => left + (minutes / max) * (right - left);
  const toY = (percent: number) => bottom - Math.max(0, Math.min(100, percent)) * (bottom - top) / 100;
  const showTrend = pearsonR !== null && high - low >= 2;
  const selected = points.find(point => point.id === activeId);

  return <>
    <svg className="analytics-scatter" viewBox="0 0 420 212" role="group" aria-label="Duración de sesión en minutos frente a nivel de enfoque" onMouseLeave={() => setActiveId(null)}>
      {[0, 25, 50, 75, 100].map(value => <g key={value}>
        <line x1={left} x2={right} y1={toY(value)} y2={toY(value)} className="analytics-scatter-grid"/>
        <text x={left - 6} y={toY(value) + 3} textAnchor="end">{value}%</text>
      </g>)}
      {[0, max / 3, max * 2 / 3, max].map(value => <text key={value} x={toX(value)} y={bottom + 17} textAnchor="middle">{value} min</text>)}
      <line x1={left} x2={right} y1={toY(80)} y2={toY(80)} className="analytics-scatter-threshold"/>
      {showTrend && <line x1={toX(low)} x2={toX(high)} y1={toY(intercept + slope * low)} y2={toY(intercept + slope * high)} className="analytics-scatter-trend"/>}
      {points.map(point => {
        const label = `${point.dateShort} · ${point.modeLabel} · ${point.minutes} min · ${point.focusPct}% de enfoque · ${point.pauseMin} min en pausa`;
        const cx = toX(point.minutes), cy = toY(point.focusPct);
        return <g key={point.id} tabIndex={0} role="img" aria-label={label} data-analytics-point={point.mode} data-active={activeId === point.id} onFocus={() => setActiveId(point.id)} onBlur={() => setActiveId(null)} onMouseEnter={() => setActiveId(point.id)}>
          <circle cx={cx} cy={cy} r={10} fill="transparent" />
          {point.mode === 'chrono'
            ? <rect className="analytics-scatter-mark" x={cx - 4} y={cy - 4} width={8} height={8} rx={1.3} transform={`rotate(45 ${cx} ${cy})`}/>
            : <circle className="analytics-scatter-mark" cx={cx} cy={cy} r={4.5}/>}
        </g>;
      })}
    </svg>
    <div className="analytics-scatter-meta">
      <span className="analytics-scatter-legend"><i/>Pomodoro</span>
      <span className="analytics-scatter-legend" data-mode="chrono"><i/>Cronómetro</span>
      {showTrend && <span className="analytics-scatter-correlation" title="Correlación lineal de Pearson">Tendencia · r {pearsonR?.toFixed(2)}</span>}
    </div>
    <p className="analytics-scatter-detail">{selected
      ? <>{selected.dateShort}{selected.timeShort && ` · ${selected.timeShort}`} · <strong>{selected.minutes} min · {selected.focusPct}%</strong> · Pausas {selected.pauseMin} min</>
      : <>Duración media {meanMin} min · Referencia de enfoque 80%</>}
    </p>
  </>;
}
