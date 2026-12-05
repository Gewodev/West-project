import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Copy,
  Download,
  Headphones,
  Lightbulb,
  Mail,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useWestAccount, useWestOwnerAccess, westAccountData } from '../../lib/westAccount';
import WestSelect from './WestSelect';
import { westOwnerUsageWindow } from '../../lib/westOwnerUsage';
import './west-owner.css';

export interface WestOwnerSummary {
  accounts: number;
  days: { day: string; users: number; study: number; music: number; downloads: number }[];
  feedback: { id: string; kind: string; area: string; detail: string; received_at: string; email: string; name: string }[];
}

type KindFilter = 'all' | 'problem' | 'suggestion' | 'proposal';
type OwnerTab = 'feedback' | 'usage';
type PeriodDays = 7 | 14 | 30;
type ChartSeriesMode = 'time' | 'users' | 'downloads';
type DayRow = WestOwnerSummary['days'][number];
type FeedbackRow = WestOwnerSummary['feedback'][number];

const KIND_META: Record<'problem' | 'suggestion' | 'proposal', { label: string; Icon: typeof AlertCircle; color: string }> = {
  problem: { label: 'Error', Icon: AlertCircle, color: '#ef4444' },
  suggestion: { label: 'Sugerencia', Icon: Lightbulb, color: '#3b82f6' },
  proposal: { label: 'Propuesta', Icon: Sparkles, color: '#10b981' },
};

function fmtHoursOrMins(seconds: number): string {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  if (safe > 0 && safe < 60) return `${safe} s`;
  const mins = Math.floor(safe / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} h ${rem} m` : `${hrs} h`;
}

function fmtShortDay(isoDay: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return isoDay;
  const [, m, d] = isoDay.split('-');
  return `${d}/${m}`;
}

function fmtDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    return d.toLocaleString('es', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function computeHalfDeltaPct(values: number[]): number | null {
  if (values.length < 4) return null;
  const mid = Math.floor(values.length / 2);
  const prev = values.slice(0, mid).reduce((a, b) => a + b, 0);
  const curr = values.slice(mid).reduce((a, b) => a + b, 0);
  if (prev <= 0 && curr <= 0) return null;
  if (prev <= 0) return 100;
  return Math.round(((curr - prev) / prev) * 100);
}

async function openMailto(url: string) {
  if (isTauri()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
      return;
    } catch { /* fallback below */ }
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}

function exportUsageCsv(days: DayRow[], period: PeriodDays) {
  const header = 'fecha,usuarios,estudio_seg,musica_seg,descargas\n';
  const rows = days
    .map(d => `${d.day},${Number(d.users) || 0},${Number(d.study) || 0},${Number(d.music) || 0},${Number(d.downloads) || 0}`)
    .join('\n');
  const blob = new Blob(['\ufeff' + header + rows], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `centro-west-${period}d.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildSmoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

const OwnerActivityChart = memo(function OwnerActivityChart({
  days,
  period,
}: {
  days: DayRow[];
  period: PeriodDays;
}) {
  const [series, setSeries] = useState<ChartSeriesMode>('time');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 680;
  const height = 228;
  const padLeft = 48;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const baselineY = padTop + plotH;

  const yMax = useMemo(() => {
    if (!days.length) return 60;
    if (series === 'time') {
      const peakSec = Math.max(600, ...days.flatMap(d => [Number(d.study) || 0, Number(d.music) || 0]));
      const peakMin = peakSec / 60;
      const niceMin = Math.ceil(peakMin / 30) * 30;
      return Math.max(30, niceMin) * 60;
    }
    if (series === 'users') {
      return Math.max(5, Math.ceil(Math.max(...days.map(d => Number(d.users) || 0)) / 5) * 5);
    }
    return Math.max(5, Math.ceil(Math.max(...days.map(d => Number(d.downloads) || 0)) / 5) * 5);
  }, [days, series]);

  const formatYAxis = useCallback(
    (ratio: number) => {
      const val = Math.round(yMax * ratio);
      if (series === 'time') {
        const mins = Math.round(val / 60);
        if (mins >= 60) return `${Math.round(mins / 60)}h`;
        return `${mins}m`;
      }
      return String(val);
    },
    [yMax, series]
  );

  const count = days.length;
  const stepX = count > 1 ? plotW / (count - 1) : 0;
  const xAt = (idx: number) => (count === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX);
  const yAt = (val: number) => baselineY - Math.max(0, Math.min(1, val / yMax)) * plotH;

  const studyPts = useMemo(
    () => days.map((d, idx) => ({ x: xAt(idx), y: yAt(Number(d.study) || 0) })),
    [days, yMax]
  );
  const musicPts = useMemo(
    () => days.map((d, idx) => ({ x: xAt(idx), y: yAt(Number(d.music) || 0) })),
    [days, yMax]
  );

  const studyLine = useMemo(() => buildSmoothPath(studyPts), [studyPts]);
  const musicLine = useMemo(() => buildSmoothPath(musicPts), [musicPts]);
  const studyArea = useMemo(() => {
    if (!studyPts.length) return '';
    return `${studyLine} L ${studyPts[studyPts.length - 1].x.toFixed(1)} ${baselineY} L ${studyPts[0].x.toFixed(1)} ${baselineY} Z`;
  }, [studyLine, studyPts, baselineY]);
  const musicArea = useMemo(() => {
    if (!musicPts.length) return '';
    return `${musicLine} L ${musicPts[musicPts.length - 1].x.toFixed(1)} ${baselineY} L ${musicPts[0].x.toFixed(1)} ${baselineY} Z`;
  }, [musicLine, musicPts, baselineY]);

  const barW = count > 0 ? Math.min(28, Math.max(8, Math.floor((plotW / Math.max(count, 1)) * 0.56))) : 14;
  const activeDay = hoverIdx !== null && days[hoverIdx] ? days[hoverIdx] : days[days.length - 1];
  const labelStride = count <= 8 ? 1 : count <= 16 ? 2 : 5;

  return (
    <article className="west-owner-chart-card">
      <header className="west-owner-chart-head">
        <div>
          <h3>Evolución diaria ({period} días)</h3>
          <p className="west-owner-chart-readout">
            {activeDay ? (
              series === 'time' ? (
                <>
                  <strong>{activeDay.day}</strong> · Estudio {fmtHoursOrMins(activeDay.study)} · Música {fmtHoursOrMins(activeDay.music)}
                </>
              ) : series === 'users' ? (
                <>
                  <strong>{activeDay.day}</strong> · {activeDay.users} usuarios activos
                </>
              ) : (
                <>
                  <strong>{activeDay.day}</strong> · {activeDay.downloads} descargas
                </>
              )
            ) : (
              'Sin datos en este intervalo'
            )}
          </p>
        </div>

        <div className="west-owner-series-switch" role="group" aria-label="Serie de la gráfica">
          {(
            [
              { id: 'time', label: 'Estudio y Música' },
              { id: 'users', label: 'Usuarios' },
              { id: 'downloads', label: 'Descargas' },
            ] as const
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={series === opt.id}
              onClick={() => setSeries(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </header>

      {!days.some(day => day.users > 0 || day.study > 0 || day.music > 0 || day.downloads > 0) ? (
        <div className="west-owner-empty">Aún no hay actividad diaria registrada en este periodo.</div>
      ) : (
        <div className="west-owner-svg-wrap" onMouseLeave={() => setHoverIdx(null)}>
          <svg
            className="west-owner-svg-chart"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Gráfica interactiva de actividad compartida por día"
          >
            <defs>
              <linearGradient id="westOwnerStudyFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="westOwnerMusicFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="westOwnerBarUsers" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.45" />
              </linearGradient>
              <linearGradient id="westOwnerBarDownloads" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.45" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map(ratio => {
              const y = baselineY - ratio * plotH;
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    className={ratio === 0 ? 'west-owner-svg-axis' : 'west-owner-svg-grid'}
                  />
                  <text x={padLeft - 8} y={y + 3.5} textAnchor="end" className="west-owner-svg-label">
                    {formatYAxis(ratio)}
                  </text>
                </g>
              );
            })}

            {series === 'time' ? (
              <>
                {days.length >= 2 && (
                  <>
                    <path d={studyArea} fill="url(#westOwnerStudyFill)" />
                    <path d={musicArea} fill="url(#westOwnerMusicFill)" />
                    <path d={studyLine} fill="none" stroke="#3b82f6" strokeWidth="2.2" strokeLinecap="round" />
                    <path d={musicLine} fill="none" stroke="#10b981" strokeWidth="2.2" strokeLinecap="round" />
                  </>
                )}
                {days.length === 1 && studyPts[0] && musicPts[0] && (
                  <>
                    <rect
                      x={studyPts[0].x - 14}
                      y={studyPts[0].y}
                      width={12}
                      height={Math.max(4, baselineY - studyPts[0].y)}
                      rx={4}
                      fill="#3b82f6"
                    />
                    <rect
                      x={musicPts[0].x + 2}
                      y={musicPts[0].y}
                      width={12}
                      height={Math.max(4, baselineY - musicPts[0].y)}
                      rx={4}
                      fill="#10b981"
                    />
                  </>
                )}
              </>
            ) : (
              days.map((d, idx) => {
                const val = series === 'users' ? Number(d.users) || 0 : Number(d.downloads) || 0;
                const y = yAt(val);
                const hBar = Math.max(3, baselineY - y);
                const cx = xAt(idx);
                return (
                  <rect
                    key={d.day}
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={hBar}
                    rx={4}
                    fill={series === 'users' ? 'url(#westOwnerBarUsers)' : 'url(#westOwnerBarDownloads)'}
                    opacity={hoverIdx === null || hoverIdx === idx ? 1 : 0.45}
                  />
                );
              })
            )}

            {hoverIdx !== null && days[hoverIdx] && (
              <g className="west-owner-svg-hover">
                <line
                  x1={xAt(hoverIdx)}
                  x2={xAt(hoverIdx)}
                  y1={padTop}
                  y2={baselineY}
                  stroke="var(--ink-3)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {series === 'time' && studyPts[hoverIdx] && musicPts[hoverIdx] && (
                  <>
                    <circle cx={studyPts[hoverIdx].x} cy={studyPts[hoverIdx].y} r="4.5" fill="#3b82f6" stroke="var(--canvas)" strokeWidth="2" />
                    <circle cx={musicPts[hoverIdx].x} cy={musicPts[hoverIdx].y} r="4.5" fill="#10b981" stroke="var(--canvas)" strokeWidth="2" />
                  </>
                )}
              </g>
            )}

            {days.map((d, idx) => {
              const cx = xAt(idx);
              const showLabel = idx === 0 || idx === count - 1 || idx % labelStride === 0;
              const hitW = count > 1 ? plotW / count : plotW;
              return (
                <g key={d.day}>
                  {showLabel && (
                    <text x={cx} y={height - 8} textAnchor="middle" className="west-owner-svg-label">
                      {fmtShortDay(d.day)}
                    </text>
                  )}
                  <rect
                    x={Math.max(padLeft, cx - hitW / 2)}
                    y={padTop}
                    width={Math.max(10, hitW)}
                    height={plotH}
                    fill="transparent"
                    style={{ cursor: 'crosshair' }}
                    tabIndex={0}
                    aria-label={`${d.day}: ${d.users} usuarios, Estudio ${fmtHoursOrMins(d.study)}, Música ${fmtHoursOrMins(d.music)}, ${d.downloads} descargas`}
                    onMouseEnter={() => setHoverIdx(idx)}
                    onFocus={() => setHoverIdx(idx)}
                  />
                </g>
              );
            })}
          </svg>

          {series === 'time' && (
            <div className="west-owner-legend">
              <span><i style={{ background: '#3b82f6' }} /> Estudio</span>
              <span><i style={{ background: '#10b981' }} /> Música</span>
            </div>
          )}
        </div>
      )}
    </article>
  );
});

const OwnerInsightsColumn = memo(function OwnerInsightsColumn({
  studyTotal,
  musicTotal,
  days,
  feedback,
}: {
  studyTotal: number;
  musicTotal: number;
  days: DayRow[];
  feedback: FeedbackRow[];
}) {
  const combined = studyTotal + musicTotal;
  const studyShare = combined > 0 ? Math.round((studyTotal / combined) * 100) : 50;
  const musicShare = combined > 0 ? Math.max(0, 100 - studyShare) : 50;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const studyDash = (studyShare / 100) * circumference;

  const bestStudyDay = useMemo(() => {
    if (!days.length) return null;
    return [...days].sort((a, b) => (Number(b.study) || 0) - (Number(a.study) || 0))[0];
  }, [days]);

  const peakUsersDay = useMemo(() => {
    if (!days.length) return null;
    return [...days].sort((a, b) => (Number(b.users) || 0) - (Number(a.users) || 0))[0];
  }, [days]);

  const kindBreakdown = useMemo(() => {
    let problem = 0;
    let suggestion = 0;
    let proposal = 0;
    const areaMap = new Map<string, number>();
    for (const f of feedback) {
      if (f.kind === 'problem') problem += 1;
      else if (f.kind === 'proposal') proposal += 1;
      else suggestion += 1;
      if (f.area) areaMap.set(f.area, (areaMap.get(f.area) || 0) + 1);
    }
    const total = Math.max(1, feedback.length);
    const topAreas = Array.from(areaMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
      .slice(0, 4);
    return {
      rows: [
        { id: 'problem', label: 'Errores', count: problem, pct: Math.round((problem / total) * 100), color: '#ef4444' },
        { id: 'suggestion', label: 'Sugerencias', count: suggestion, pct: Math.round((suggestion / total) * 100), color: '#3b82f6' },
        { id: 'proposal', label: 'Propuestas', count: proposal, pct: Math.round((proposal / total) * 100), color: '#10b981' },
      ],
      topAreas,
    };
  }, [feedback]);

  return (
    <div className="west-owner-insights-col">
      <article className="west-owner-insight-card">
        <h3>Distribución de tiempo</h3>
        <div className="west-owner-donut-row">
          <svg className="west-owner-donut" viewBox="0 0 92 92" aria-hidden="true">
            <circle cx="46" cy="46" r={radius} fill="none" stroke="#10b981" strokeWidth="10" opacity="0.88" />
            {combined > 0 && (
              <circle
                cx="46"
                cy="46"
                r={radius}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="10"
                strokeDasharray={`${studyDash} ${circumference}`}
                transform="rotate(-90 46 46)"
              />
            )}
            <text x="46" y="44" textAnchor="middle" className="west-owner-donut-val">
              {combined > 0 ? fmtHoursOrMins(combined) : '0 m'}
            </text>
            <text x="46" y="57" textAnchor="middle" className="west-owner-donut-sub">
              Total
            </text>
          </svg>
          <div className="west-owner-donut-meta">
            <div>
              <span><i style={{ background: '#3b82f6' }} /> Estudio</span>
              <strong>{studyShare}%</strong>
            </div>
            <div>
              <span><i style={{ background: '#10b981' }} /> Música</span>
              <strong>{musicShare}%</strong>
            </div>
            {bestStudyDay && (
              <small>Pico estudio: {fmtShortDay(bestStudyDay.day)} ({fmtHoursOrMins(bestStudyDay.study)})</small>
            )}
            {peakUsersDay && (
              <small>Pico usuarios: {fmtShortDay(peakUsersDay.day)} ({peakUsersDay.users})</small>
            )}
          </div>
        </div>
      </article>

      <article className="west-owner-insight-card">
        <h3>Desglose de reportes</h3>
        <div className="west-owner-hbars">
          {kindBreakdown.rows.map(row => (
            <div key={row.id} className="west-owner-hbar-row">
              <div className="west-owner-hbar-head">
                <span>{row.label}</span>
                <strong>{row.count}</strong>
              </div>
              <div className="west-owner-hbar-track">
                <span style={{ width: `${row.count > 0 ? Math.max(6, row.pct) : 0}%`, background: row.color }} />
              </div>
            </div>
          ))}
        </div>
        {kindBreakdown.topAreas.length > 0 && (
          <div className="west-owner-top-areas">
            {kindBreakdown.topAreas.map(([area, count]) => (
              <span key={area} className="west-owner-area-tag">
                {area} <b>{count}</b>
              </span>
            ))}
          </div>
        )}
      </article>
    </div>
  );
});

const OwnerReportCard = memo(function OwnerReportCard({ item }: { item: FeedbackRow }) {
  const kindKey = (item.kind === 'problem' || item.kind === 'proposal' ? item.kind : 'suggestion') as 'problem' | 'suggestion' | 'proposal';
  const meta = KIND_META[kindKey];
  const KindIcon = meta.Icon;
  const senderInitial = (item.name || item.email || 'U').trim().charAt(0).toUpperCase();
  const mailSubject = encodeURIComponent(`[West · ${meta.label}] Sobre tu reporte en ${item.area}`);
  const mailBody = encodeURIComponent(`\n\n--- Reporte original (${item.area}) ---\n${item.detail}`);

  return (
    <article className="west-owner-report-card" data-kind={kindKey}>
      <div className="west-owner-report-top">
        <div className="west-owner-report-badges">
          <span className="west-owner-kind-badge" data-kind={kindKey}>
            <KindIcon size={11.5} />
            {meta.label}
          </span>
          <span className="west-owner-area-chip">{item.area}</span>
        </div>
        <time className="west-owner-report-date">{fmtDateTime(item.received_at)}</time>
      </div>

      <p className="west-owner-report-body">{item.detail}</p>

      <footer className="west-owner-report-foot">
        <div className="west-owner-sender">
          <span className="west-owner-avatar" aria-hidden="true">{senderInitial}</span>
          <div className="west-owner-sender-meta">
            {item.name && <strong>{item.name}</strong>}
            <span>{item.email || 'Sin correo público'}</span>
          </div>
        </div>
        <div className="west-owner-report-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              const text = `[${meta.label} · ${item.area}] ${item.name ? `${item.name} <${item.email}>` : item.email}\n${item.detail}`;
              void navigator.clipboard?.writeText(text).then(() => toast.success('Reporte copiado')).catch(() => {});
            }}
          >
            <Copy size={12} />
            <span>Copiar</span>
          </button>
          {item.email && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void openMailto(`mailto:${item.email}?subject=${mailSubject}&body=${mailBody}`)}
            >
              <Mail size={12} />
              <span>Responder por correo</span>
            </button>
          )}
        </div>
      </footer>
    </article>
  );
});

export default function WestOwnerPanel({
  mode = 'plugin',
  onOpenPlugin,
}: {
  mode?: 'plugin' | 'compact';
  onOpenPlugin?: () => void;
}) {
  const account = useWestAccount();
  const isOwner = useWestOwnerAccess();
  const [summary, setSummary] = useState<WestOwnerSummary>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [syncedAt, setSyncedAt] = useState('');
  const [tab, setTab] = useState<OwnerTab>('feedback');
  const [period, setPeriod] = useState<PeriodDays>(30);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await westAccountData<WestOwnerSummary>('west_admin_summary');
      setSummary(data);
      setSyncedAt(new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSummary(undefined);
    setError('');
    if (!account.connected || !isOwner) return;
    void load();
  }, [account.connected, account.email, isOwner, load]);

  const periodDays = useMemo(() => westOwnerUsageWindow(summary?.days || [], period), [summary?.days, period]);
  const orderedDescDays = useMemo(() => [...periodDays].reverse(), [periodDays]);

  const periodStats = useMemo(() => {
    const feedback = Array.isArray(summary?.feedback) ? summary!.feedback : [];
    let totalStudy = 0;
    let totalMusic = 0;
    let totalDownloads = 0;
    let totalUsersSum = 0;
    let peakUsers = 0;
    let peakStudy = 0;
    let peakMusic = 0;
    let activeDays = 0;
    let studyDays = 0;
    let musicDays = 0;
    let downloadDays = 0;
    for (const d of periodDays) {
      const s = Math.max(0, Number(d.study) || 0);
      const m = Math.max(0, Number(d.music) || 0);
      const dl = Math.max(0, Number(d.downloads) || 0);
      const u = Math.max(0, Number(d.users) || 0);
      totalStudy += s;
      totalMusic += m;
      totalDownloads += dl;
      totalUsersSum += u;
      if (u > peakUsers) peakUsers = u;
      if (s > peakStudy) peakStudy = s;
      if (m > peakMusic) peakMusic = m;
      if (u || s || m || dl) activeDays++;
      if (s) studyDays++;
      if (m) musicDays++;
      if (dl) downloadDays++;
    }
    let problem = 0;
    let suggestion = 0;
    let proposal = 0;
    for (const f of feedback) {
      if (f.kind === 'problem') problem += 1;
      else if (f.kind === 'proposal') proposal += 1;
      else suggestion += 1;
    }
    const dayCount = Math.max(1, periodDays.length);
    return {
      accounts: summary?.accounts ?? 0,
      avgUsers: periodDays.length ? Math.round(totalUsersSum / dayCount) : 0,
      peakUsers,
      peakStudy,
      peakMusic,
      activeDays,
      studyDays,
      musicDays,
      downloadDays,
      totalStudy,
      totalMusic,
      avgStudy: Math.round(totalStudy / dayCount),
      avgMusic: Math.round(totalMusic / dayCount),
      totalDownloads,
      avgDownloads: (totalDownloads / dayCount).toFixed(1),
      studyDelta: computeHalfDeltaPct(periodDays.map(d => Number(d.study) || 0)),
      musicDelta: computeHalfDeltaPct(periodDays.map(d => Number(d.music) || 0)),
      downloadsDelta: computeHalfDeltaPct(periodDays.map(d => Number(d.downloads) || 0)),
      counts: { total: feedback.length, problem, suggestion, proposal },
    };
  }, [summary?.accounts, summary?.feedback, periodDays]);

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of summary?.feedback || []) {
      if (item.area) set.add(item.area);
    }
    return [
      { value: 'all', label: 'Todos los apartados' },
      ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es')).map(a => ({ value: a, label: a })),
    ];
  }, [summary?.feedback]);

  const filteredFeedback = useMemo(() => {
    const list = summary?.feedback || [];
    const q = query.trim().toLowerCase();
    return list.filter(item => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (areaFilter !== 'all' && item.area !== areaFilter) return false;
      if (!q) return true;
      return (
        item.detail.toLowerCase().includes(q) ||
        item.area.toLowerCase().includes(q) ||
        (item.email || '').toLowerCase().includes(q) ||
        (item.name || '').toLowerCase().includes(q)
      );
    });
  }, [summary?.feedback, kindFilter, areaFilter, query]);

  if (!account.connected || !isOwner) return null;

  if (mode === 'compact') {
    return (
      <section className="west-account-card bento-card" aria-label="Panel privado de West">
        <header style={{ justifyContent: 'space-between' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <BarChart3 size={17} style={{ color: '#10b981' }} />
            <h3>Centro West</h3>
          </span>
          <div className="west-account-actions">
            <button className="btn-secondary" onClick={() => void load()} type="button" disabled={loading}>
              <RefreshCw size={13} />
              <span>{loading ? 'Actualizando…' : 'Actualizar'}</span>
            </button>
            {onOpenPlugin && (
              <button className="btn-primary" onClick={onOpenPlugin} type="button">
                <span>Abrir plugin Centro West</span>
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </header>
        <p>Resumen de actividad diaria compartida y bandeja directa de reportes, sugerencias y errores.</p>
        {error && <p className="west-account-feedback" role="alert">{error}</p>}
        {summary && (
          <div className="west-owner-compact-stats">
            <div className="west-owner-compact-stat"><span>Usuarios</span><strong>{periodStats.accounts}</strong></div>
            <div className="west-owner-compact-stat"><span>Reportes</span><strong>{periodStats.counts.total}</strong></div>
            <div className="west-owner-compact-stat"><span>Estudio ({period} d)</span><strong>{fmtHoursOrMins(periodStats.totalStudy)}</strong></div>
            <div className="west-owner-compact-stat"><span>Música ({period} d)</span><strong>{fmtHoursOrMins(periodStats.totalMusic)}</strong></div>
          </div>
        )}
      </section>
    );
  }

  const renderTrend = (delta: number | null) => {
    if (delta === null) return null;
    const positive = delta >= 0;
    const Icon = positive ? TrendingUp : TrendingDown;
    return (
      <span className="west-owner-trend" data-dir={positive ? 'up' : 'down'}>
        <Icon size={11} />
        {positive ? `+${delta}%` : `${delta}%`}
      </span>
    );
  };

  return (
    <section className="west-owner-hub" aria-label="Panel privado de West">
      <header className="west-owner-head">
        <div className="west-owner-head-identity">
          <div className="west-owner-brand-badge" aria-hidden="true">
            <BarChart3 size={19} />
          </div>
          <div className="west-owner-head-copy">
            <h2>Centro West</h2>
            <p>Analítica compartida de estudio, música y descargas junto a la bandeja de reportes</p>
          </div>
        </div>
        <div className="west-owner-head-actions">
          <div className="west-owner-period-group" role="group" aria-label="Periodo del dashboard">
            {([7, 14, 30] as PeriodDays[]).map(d => (
              <button
                key={d}
                type="button"
                aria-pressed={period === d}
                onClick={() => setPeriod(d)}
              >
                {d} d
              </button>
            ))}
          </div>
          {syncedAt && <span className="west-owner-sync-time">Act. {syncedAt}</span>}
          {periodDays.length > 0 && (
            <button
              className="btn-secondary"
              type="button"
              onClick={() => {
                exportUsageCsv(periodDays, period);
                toast.success('CSV exportado');
              }}
            >
              <Download size={13.5} />
              <span>Exportar CSV</span>
            </button>
          )}
          <button className="btn-primary" onClick={() => void load()} type="button" disabled={loading}>
            <RefreshCw size={13.5} className={loading ? 'spin' : undefined} />
            <span>{loading ? 'Consultando…' : 'Actualizar'}</span>
          </button>
        </div>
      </header>

      {error && <p className="west-account-feedback" role="alert">{error}</p>}

      {loading && !summary && (
        <div className="west-owner-empty">Cargando analítica compartida y reportes…</div>
      )}

      {summary && (
        <>
          <div className="west-owner-kpis">
            <article className="west-owner-kpi">
              <div className="west-owner-kpi-top">
                <span><Users size={13.5} /> Usuarios</span>
              </div>
              <strong>{periodStats.accounts}</strong>
              <small>{periodStats.avgUsers} usuarios activos/día · Pico {periodStats.peakUsers}</small>
            </article>
            <article className="west-owner-kpi">
              <div className="west-owner-kpi-top">
                <span><Activity size={13.5} /> Estudio compartido</span>
                {renderTrend(periodStats.studyDelta)}
              </div>
              <strong>{fmtHoursOrMins(periodStats.totalStudy)}</strong>
              <small>Promedio {fmtHoursOrMins(periodStats.avgStudy)}/día</small>
            </article>
            <article className="west-owner-kpi">
              <div className="west-owner-kpi-top">
                <span><Headphones size={13.5} /> Música compartida</span>
                {renderTrend(periodStats.musicDelta)}
              </div>
              <strong>{fmtHoursOrMins(periodStats.totalMusic)}</strong>
              <small>Promedio {fmtHoursOrMins(periodStats.avgMusic)}/día ({period} d)</small>
            </article>
            <article className="west-owner-kpi">
              <div className="west-owner-kpi-top">
                <span><Download size={13.5} /> Descargas</span>
                {renderTrend(periodStats.downloadsDelta)}
              </div>
              <strong>{periodStats.totalDownloads}</strong>
              <small>{periodStats.avgDownloads}/día · {periodStats.downloadDays} d con descargas</small>
            </article>
          </div>

          <dl className="west-owner-period-facts">
            <div><dt>Días con actividad</dt><dd>{periodStats.activeDays} de {period}</dd></div>
            <div><dt>Pico de estudio</dt><dd>{fmtHoursOrMins(periodStats.peakStudy)} <small>· {periodStats.studyDays} d con estudio</small></dd></div>
            <div><dt>Pico de música</dt><dd>{fmtHoursOrMins(periodStats.peakMusic)} <small>· {periodStats.musicDays} d con música</small></dd></div>
            <div><dt>Reportes recientes</dt><dd>{periodStats.counts.total}</dd></div>
          </dl>

          <div className="west-owner-analytics-grid">
            <OwnerActivityChart days={periodDays} period={period} />
            <OwnerInsightsColumn
              studyTotal={periodStats.totalStudy}
              musicTotal={periodStats.totalMusic}
              days={periodDays}
              feedback={summary.feedback || []}
            />
          </div>

          <div className="west-owner-tabs-bar">
            <div className="west-owner-tabs" role="tablist" aria-label="Vistas de Centro West">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'feedback'}
                onClick={() => setTab('feedback')}
              >
                <MessageSquarePlus size={13.5} />
                <span>Sugerencias y errores ({periodStats.counts.total})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'usage'}
                onClick={() => setTab('usage')}
              >
                <BarChart3 size={13.5} />
                <span>Uso compartido ({period} días)</span>
              </button>
            </div>
          </div>

          {tab === 'feedback' ? (
            <div style={{ display: 'grid', gap: 14 }}>
              <div className="west-owner-toolbar">
                <div className="west-owner-pills" role="group" aria-label="Filtrar tipo de reporte">
                  {(
                    [
                      { id: 'all', label: `Todos (${periodStats.counts.total})` },
                      { id: 'problem', label: `Errores (${periodStats.counts.problem})` },
                      { id: 'suggestion', label: `Sugerencias (${periodStats.counts.suggestion})` },
                      { id: 'proposal', label: `Propuestas (${periodStats.counts.proposal})` },
                    ] as const
                  ).map(pill => (
                    <button
                      key={pill.id}
                      type="button"
                      className="west-owner-pill"
                      aria-pressed={kindFilter === pill.id}
                      onClick={() => setKindFilter(pill.id)}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <div className="west-owner-filters-right">
                  <div style={{ minWidth: 168 }}>
                    <WestSelect
                      ariaLabel="Filtrar por apartado"
                      compact
                      value={areaFilter}
                      options={areaOptions}
                      onChange={setAreaFilter}
                    />
                  </div>
                  <div className="west-owner-search">
                    <Search size={13} />
                    <input
                      type="search"
                      className="input-base"
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                      placeholder="Buscar correo, área o texto…"
                      aria-label="Buscar reportes"
                    />
                  </div>
                </div>
              </div>

              {filteredFeedback.length === 0 ? (
                <div className="west-owner-empty">
                  {summary.feedback.length === 0
                    ? 'Aún no hay reportes recibidos en esta bandeja.'
                    : 'Ningún reporte coincide con los filtros actuales.'}
                </div>
              ) : (
                <div className="west-owner-report-list">
                  {filteredFeedback.map(item => (
                    <OwnerReportCard key={item.id} item={item} />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="west-owner-usage-card">
              <div className="west-owner-table-wrap">
                <table>
                  <caption>Actividad compartida · últimos {period} días</caption>
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Usuarios</th>
                      <th>Estudio</th>
                      <th>Música</th>
                      <th>Descargas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderedDescDays.map(day => {
                      const studyPct = Math.round(((Number(day.study) || 0) / Math.max(1, periodStats.peakStudy)) * 100);
                      const musicPct = Math.round(((Number(day.music) || 0) / Math.max(1, periodStats.peakMusic)) * 100);
                      return (
                        <tr key={day.day}>
                          <td>{day.day}</td>
                          <td>{day.users}</td>
                          <td>
                            <div className="west-owner-cell-bar">
                              <span>{fmtHoursOrMins(day.study)}</span>
                              <i style={{ width: `${day.study > 0 ? Math.max(6, studyPct) : 0}%`, background: '#3b82f6' }} />
                            </div>
                          </td>
                          <td>
                            <div className="west-owner-cell-bar">
                              <span>{fmtHoursOrMins(day.music)}</span>
                              <i style={{ width: `${day.music > 0 ? Math.max(6, musicPct) : 0}%`, background: '#10b981' }} />
                            </div>
                          </td>
                          <td>{day.downloads}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total ({period} días)</td>
                      <td>{periodStats.peakUsers} máx.</td>
                      <td>{fmtHoursOrMins(periodStats.totalStudy)}</td>
                      <td>{fmtHoursOrMins(periodStats.totalMusic)}</td>
                      <td>{periodStats.totalDownloads}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
