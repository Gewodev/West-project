import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  X,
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
type FeedbackSort = 'recent' | 'priority' | 'area';
type OwnerTab = 'feedback' | 'usage';
type PeriodDays = 7 | 14 | 30;
type ChartSeriesMode = 'time' | 'users' | 'downloads';
type DayRow = WestOwnerSummary['days'][number];
type FeedbackRow = WestOwnerSummary['feedback'][number];

const REPORT_META_KEY_RE = /^(Versi[oó]n|Vista|Canci[oó]n|Artista|Fuente|Error|Resumen|Apartado|Sincronizaci[oó]n)\s*:\s*(.+)$/i;

function fmtRelativeDateTime(iso: string): string {
  try {
    const dt = new Date(iso);
    if (!Number.isFinite(dt.getTime())) return iso;
    const diffMs = Date.now() - dt.getTime();
    if (diffMs >= 0 && diffMs < 60_000) return 'Ahora mismo';
    if (diffMs >= 0 && diffMs < 3600_000) return `Hace ${Math.max(1, Math.floor(diffMs / 60_000))} min`;
    const now = new Date();
    const sameDay = dt.toDateString() === now.toDateString();
    const hm = dt.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    if (sameDay) return `Hoy · ${hm}`;
    const yest = new Date(now.getTime() - 86_400_000);
    if (dt.toDateString() === yest.toDateString()) return `Ayer · ${hm}`;
    return fmtDateTime(iso);
  } catch {
    return iso;
  }
}

function parseStructuredReportDetail(raw: string): { metaChips: { label: string; value: string }[]; body: string } {
  const lines = String(raw || '').split(/\r?\n/);
  const metaChips: { label: string; value: string }[] = [];
  const bodyLines: string[] = [];
  const seenKeys = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '---') continue;
    const m = trimmed.match(REPORT_META_KEY_RE);
    if (m && m[2].trim()) {
      const label = m[1].trim();
      const value = m[2].trim();
      const normKey = label.toLowerCase();
      if (!seenKeys.has(normKey) && metaChips.length < 6) {
        seenKeys.add(normKey);
        metaChips.push({ label, value: value.slice(0, 72) });
        continue;
      }
    }
    bodyLines.push(line);
  }

  const body = bodyLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() || String(raw || '').trim();
  return { metaChips, body };
}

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
  const half = Math.floor(values.length / 2);
  if (half < 2) return null;
  const start = values.length - half * 2;
  const prev = values.slice(start, start + half).reduce((a, b) => a + b, 0);
  const curr = values.slice(start + half).reduce((a, b) => a + b, 0);
  if (prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 100);
}

const ORDERED_KINDS = ['problem', 'suggestion', 'proposal'] as const;

const KIND_PLURAL: Record<'problem' | 'suggestion' | 'proposal', string> = {
  problem: 'Errores',
  suggestion: 'Sugerencias',
  proposal: 'Propuestas',
};

export function formatOrderedReportsDigest(items: FeedbackRow[], summaryContext = ''): string {
  const grouped: Record<'problem' | 'suggestion' | 'proposal', FeedbackRow[]> = {
    problem: [],
    suggestion: [],
    proposal: [],
  };
  for (const item of items) {
    const key = (item.kind === 'problem' || item.kind === 'proposal' ? item.kind : 'suggestion') as
      | 'problem'
      | 'suggestion'
      | 'proposal';
    grouped[key].push(item);
  }
  const sortItems = (rows: FeedbackRow[]) =>
    [...rows].sort(
      (a, b) =>
        (a.area || '').localeCompare(b.area || '', 'es') ||
        String(b.received_at || '').localeCompare(String(a.received_at || ''))
    );

  const lines: string[] = [
    `West · Reportes (${items.length})${summaryContext ? ` · ${summaryContext}` : ''}`,
  ];
  let idx = 1;
  for (const kindKey of ORDERED_KINDS) {
    const rows = sortItems(grouped[kindKey]);
    if (!rows.length) continue;
    lines.push('', `## ${KIND_PLURAL[kindKey]} (${rows.length})`);
    for (const row of rows) {
      const sender = row.name && row.email
        ? `${row.name} <${row.email}>`
        : row.name || row.email || 'Anónimo';
      const when = fmtDateTime(row.received_at);
      const area = row.area || 'General';
      lines.push(`${idx++}. [${area} · ${when}] ${sender}`);
      lines.push(row.detail.trim());
    }
  }
  return lines.join('\n').trim();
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

function buildSmoothPath(pts: { x: number; y: number }[], minY = 0, maxY = Infinity): string {
  if (pts.length === 0) return '';
  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${clampY(pts[0].y).toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${clampY(pts[0].y).toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const y0 = clampY(p0.y);
    const y1 = clampY(p1.y);
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${y0.toFixed(1)}, ${cx} ${y1.toFixed(1)}, ${p1.x.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

const MiniSparkline = memo(function MiniSparkline({
  values,
  color,
}: {
  values: number[];
  color: string;
}) {
  const sliced = useMemo(() => {
    if (values.length <= 7) return values;
    const firstNonZero = values.findIndex(v => v > 0);
    if (firstNonZero <= 1) return values;
    const start = Math.min(values.length - 7, Math.max(0, firstNonZero - 1));
    return values.slice(start);
  }, [values]);
  const maxVal = Math.max(1, ...sliced);
  const w = 120;
  const h = 24;
  const pts = sliced.map((v, i) => ({
    x: sliced.length <= 1 ? w / 2 : (i / (sliced.length - 1)) * w,
    y: h - 3 - Math.max(0, Math.min(1, v / maxVal)) * (h - 6),
  }));
  const path = buildSmoothPath(pts, 2, h - 2);
  const area = pts.length >= 2 ? `${path} L ${pts[pts.length - 1].x.toFixed(1)} ${h} L ${pts[0].x.toFixed(1)} ${h} Z` : '';
  return (
    <svg className="west-owner-sparkline" viewBox={`0 0 ${w} ${h}`} aria-hidden="true" preserveAspectRatio="none">
      {area && <path d={area} fill={color} fillOpacity={0.16} />}
      {pts.length >= 2 && <path d={path} fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" />}
    </svg>
  );
});

const OwnerActivityChart = memo(function OwnerActivityChart({
  days,
  period,
  series,
  onSeriesChange,
  focusedMetric,
  selectedWeekday,
}: {
  days: DayRow[];
  period: PeriodDays;
  series: ChartSeriesMode;
  onSeriesChange: (next: ChartSeriesMode) => void;
  focusedMetric: 'all' | 'study' | 'music';
  selectedWeekday: number | null;
}) {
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
        if (mins >= 60) {
          const hrs = mins / 60;
          return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
        }
        return `${mins}m`;
      }
      return String(val);
    },
    [yMax, series]
  );

  const count = days.length;
  const isBarSeries = series !== 'time';
  const slotW = count > 0 ? plotW / count : plotW;
  const stepX = count > 1 ? plotW / (count - 1) : 0;
  const xAt = (idx: number) =>
    isBarSeries
      ? padLeft + slotW * (idx + 0.5)
      : count === 1
        ? padLeft + plotW / 2
        : padLeft + idx * stepX;
  const yAt = (val: number) => baselineY - Math.max(0, Math.min(1, val / yMax)) * plotH;

  const studyPts = useMemo(
    () => days.map((d, idx) => ({ x: xAt(idx), y: yAt(Number(d.study) || 0) })),
    [days, yMax, isBarSeries]
  );
  const musicPts = useMemo(
    () => days.map((d, idx) => ({ x: xAt(idx), y: yAt(Number(d.music) || 0) })),
    [days, yMax, isBarSeries]
  );

  const studyLine = useMemo(() => buildSmoothPath(studyPts, padTop, baselineY), [studyPts, padTop, baselineY]);
  const musicLine = useMemo(() => buildSmoothPath(musicPts, padTop, baselineY), [musicPts, padTop, baselineY]);
  const studyArea = useMemo(() => {
    if (!studyPts.length) return '';
    return `${studyLine} L ${studyPts[studyPts.length - 1].x.toFixed(1)} ${baselineY} L ${studyPts[0].x.toFixed(1)} ${baselineY} Z`;
  }, [studyLine, studyPts, baselineY]);
  const musicArea = useMemo(() => {
    if (!musicPts.length) return '';
    return `${musicLine} L ${musicPts[musicPts.length - 1].x.toFixed(1)} ${baselineY} L ${musicPts[0].x.toFixed(1)} ${baselineY} Z`;
  }, [musicLine, musicPts, baselineY]);

  const barW = count > 0 ? Math.min(30, Math.max(8, Math.floor(slotW * 0.56))) : 14;
  const hoveredDay = hoverIdx !== null && days[hoverIdx] ? days[hoverIdx] : null;
  const activeDay = hoveredDay || days[days.length - 1];
  const labelStride = count <= 8 ? 1 : count <= 16 ? 2 : 5;
  const studyOpacity = focusedMetric === 'music' ? 0.28 : 1;
  const musicOpacity = focusedMetric === 'study' ? 0.28 : 1;
  const dayMatchesWeekday = (isoDay: string) => {
    if (selectedWeekday === null || !/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return false;
    const dt = new Date(`${isoDay}T12:00:00`);
    return Number.isFinite(dt.getTime()) && (dt.getDay() + 6) % 7 === selectedWeekday;
  };
  const tooltipLeftPct =
    hoverIdx !== null ? Math.max(8, Math.min(72, (xAt(hoverIdx) / width) * 100 - 11)) : 0;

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
              onClick={() => onSeriesChange(opt.id)}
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
          {hoveredDay && (
            <div className="west-owner-chart-tooltip" style={{ left: `${tooltipLeftPct}%` }} role="status">
              <strong>{hoveredDay.day}</strong>
              <span>Estudio: {fmtHoursOrMins(hoveredDay.study)}</span>
              <span>Música: {fmtHoursOrMins(hoveredDay.music)}</span>
              <span>Usuarios: {hoveredDay.users} · Descargas: {hoveredDay.downloads}</span>
            </div>
          )}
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
                    <path d={studyArea} fill="url(#westOwnerStudyFill)" opacity={studyOpacity} />
                    <path d={musicArea} fill="url(#westOwnerMusicFill)" opacity={musicOpacity} />
                    <path d={studyLine} fill="none" stroke="#3b82f6" strokeWidth="2.2" strokeLinecap="round" opacity={studyOpacity} />
                    <path d={musicLine} fill="none" stroke="#10b981" strokeWidth="2.2" strokeLinecap="round" opacity={musicOpacity} />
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
                      opacity={studyOpacity}
                    />
                    <rect
                      x={musicPts[0].x + 2}
                      y={musicPts[0].y}
                      width={12}
                      height={Math.max(4, baselineY - musicPts[0].y)}
                      rx={4}
                      fill="#10b981"
                      opacity={musicOpacity}
                    />
                  </>
                )}
                {selectedWeekday !== null && days.map((d, idx) =>
                  dayMatchesWeekday(d.day) && studyPts[idx] && musicPts[idx] ? (
                    <g key={`wk-${d.day}`}>
                      <circle cx={studyPts[idx].x} cy={studyPts[idx].y} r="3.5" fill="#3b82f6" stroke="var(--canvas)" strokeWidth="1.5" />
                      <circle cx={musicPts[idx].x} cy={musicPts[idx].y} r="3.5" fill="#10b981" stroke="var(--canvas)" strokeWidth="1.5" />
                    </g>
                  ) : null
                )}
              </>
            ) : (
              days.map((d, idx) => {
                const val = series === 'users' ? Number(d.users) || 0 : Number(d.downloads) || 0;
                const cx = xAt(idx);
                if (val <= 0) {
                  return (
                    <rect
                      key={d.day}
                      x={cx - barW / 2}
                      y={baselineY - 1.5}
                      width={barW}
                      height={1.5}
                      rx={0.75}
                      fill={series === 'users' ? '#8b5cf6' : '#f59e0b'}
                      opacity={0.18}
                    />
                  );
                }
                const y = yAt(val);
                const hBar = Math.max(3, baselineY - y);
                const wkMatch = selectedWeekday === null || dayMatchesWeekday(d.day);
                return (
                  <rect
                    key={d.day}
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={hBar}
                    rx={4}
                    fill={series === 'users' ? 'url(#westOwnerBarUsers)' : 'url(#westOwnerBarDownloads)'}
                    opacity={(hoverIdx === null || hoverIdx === idx) && wkMatch ? 1 : 0.35}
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
  focusedMetric,
  onToggleFocusMetric,
  kindFilter,
  areaFilter,
  onFilterKind,
  onFilterArea,
  selectedWeekday,
  onSelectWeekday,
}: {
  studyTotal: number;
  musicTotal: number;
  days: DayRow[];
  feedback: FeedbackRow[];
  focusedMetric: 'all' | 'study' | 'music';
  onToggleFocusMetric: (metric: 'study' | 'music') => void;
  kindFilter: KindFilter;
  areaFilter: string;
  onFilterKind: (kind: 'problem' | 'suggestion' | 'proposal') => void;
  onFilterArea: (area: string) => void;
  selectedWeekday: number | null;
  onSelectWeekday: (idx: number) => void;
}) {
  const combined = studyTotal + musicTotal;
  const studyShare = combined > 0 ? Math.round((studyTotal / combined) * 100) : 50;
  const musicShare = combined > 0 ? Math.max(0, 100 - studyShare) : 50;
  const radius = 48;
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

  const weekdayTotals = useMemo(() => {
    const labels = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const study = [0, 0, 0, 0, 0, 0, 0];
    const music = [0, 0, 0, 0, 0, 0, 0];
    for (const row of days) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.day)) continue;
      const dt = new Date(`${row.day}T12:00:00`);
      if (!Number.isFinite(dt.getTime())) continue;
      const idx = (dt.getDay() + 6) % 7;
      study[idx] += Math.max(0, Number(row.study) || 0);
      music[idx] += Math.max(0, Number(row.music) || 0);
    }
    const maxTotal = Math.max(60, ...labels.map((_, i) => study[i] + music[i]));
    return labels.map((label, idx) => ({
      idx,
      label,
      study: study[idx],
      music: music[idx],
      total: study[idx] + music[idx],
      pct: Math.round(((study[idx] + music[idx]) / maxTotal) * 100),
    }));
  }, [days]);

  const activeWeekdayInfo = selectedWeekday !== null ? weekdayTotals[selectedWeekday] : null;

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
        { id: 'problem' as const, label: 'Errores', count: problem, pct: Math.round((problem / total) * 100), color: '#ef4444' },
        { id: 'suggestion' as const, label: 'Sugerencias', count: suggestion, pct: Math.round((suggestion / total) * 100), color: '#3b82f6' },
        { id: 'proposal' as const, label: 'Propuestas', count: proposal, pct: Math.round((proposal / total) * 100), color: '#10b981' },
      ],
      topAreas,
    };
  }, [feedback]);

  return (
    <div className="west-owner-insights-col">
      <article className="west-owner-insight-card">
        <h3>Distribución de tiempo</h3>
        <div className="west-owner-donut-row">
          <svg className="west-owner-donut" viewBox="0 0 124 124" aria-hidden="true">
            <circle
              cx="62"
              cy="62"
              r={radius}
              fill="none"
              stroke="#10b981"
              strokeWidth="10"
              opacity={focusedMetric === 'study' ? 0.3 : 0.88}
            />
            {combined > 0 && (
              <circle
                cx="62"
                cy="62"
                r={radius}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="10"
                opacity={focusedMetric === 'music' ? 0.3 : 1}
                strokeDasharray={`${studyDash} ${circumference}`}
                transform="rotate(-90 62 62)"
              />
            )}
            <text x="62" y="59" textAnchor="middle" className="west-owner-donut-val">
              {combined > 0 ? fmtHoursOrMins(combined) : '0 m'}
            </text>
            <text x="62" y="74" textAnchor="middle" className="west-owner-donut-sub">
              Total
            </text>
          </svg>
          <div className="west-owner-donut-meta">
            <button
              type="button"
              className={`west-owner-donut-toggle ${focusedMetric === 'study' ? 'is-active' : ''}`}
              onClick={() => onToggleFocusMetric('study')}
            >
              <span><i style={{ background: '#3b82f6' }} /> Estudio</span>
              <strong>{studyShare}%</strong>
            </button>
            <button
              type="button"
              className={`west-owner-donut-toggle ${focusedMetric === 'music' ? 'is-active' : ''}`}
              onClick={() => onToggleFocusMetric('music')}
            >
              <span><i style={{ background: '#10b981' }} /> Música</span>
              <strong>{musicShare}%</strong>
            </button>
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
        {feedback.length === 0 ? (
          <p className="west-owner-empty-note">Sin reportes registrados todavía.</p>
        ) : (
          <div className="west-owner-hbars">
            {kindBreakdown.rows.map(row => (
              <button
                key={row.id}
                type="button"
                className={`west-owner-hbar-btn ${kindFilter === row.id ? 'is-active' : ''}`}
                onClick={() => onFilterKind(row.id)}
                title={`Filtrar reportes por ${row.label.toLowerCase()}`}
              >
                <div className="west-owner-hbar-head">
                  <span>{row.label}</span>
                  <strong>{row.count} <small>({row.pct}%)</small></strong>
                </div>
                <div className="west-owner-hbar-track">
                  <span style={{ width: `${row.count > 0 ? Math.max(6, row.pct) : 0}%`, background: row.color }} />
                </div>
              </button>
            ))}
          </div>
        )}
        {kindBreakdown.topAreas.length > 0 && (
          <div className="west-owner-top-areas">
            {kindBreakdown.topAreas.map(([area, count]) => (
              <button
                key={area}
                type="button"
                className={`west-owner-area-tag ${areaFilter === area ? 'is-active' : ''}`}
                onClick={() => onFilterArea(area)}
              >
                {area} <b>{count}</b>
              </button>
            ))}
          </div>
        )}
      </article>

      <article className="west-owner-insight-card">
        <div className="west-owner-weekday-head">
          <h3>Ritmo por día de la semana</h3>
          {activeWeekdayInfo && (
            <small className="west-owner-weekday-readout">
              {activeWeekdayInfo.label}: Est. {fmtHoursOrMins(activeWeekdayInfo.study)} · Mús. {fmtHoursOrMins(activeWeekdayInfo.music)}
            </small>
          )}
        </div>
        <svg className="west-owner-weekday-svg" viewBox="0 0 280 86" role="img" aria-label="Actividad acumulada de lunes a domingo">
          {weekdayTotals.map((w, idx) => {
            const cx = 20 + idx * 38;
            const totalH = w.total > 0 ? Math.max(6, Math.round((w.pct / 100) * 54)) : 2;
            const studyH = w.total > 0 ? Math.round((w.study / w.total) * totalH) : 0;
            const musicH = Math.max(0, totalH - studyH);
            const yBase = 62;
            const dimmed = selectedWeekday !== null && selectedWeekday !== idx;
            return (
              <g
                key={w.label}
                style={{ cursor: 'pointer', opacity: dimmed ? 0.42 : 1 }}
                onClick={() => onSelectWeekday(idx)}
              >
                <title>{`${w.label}: Estudio ${fmtHoursOrMins(w.study)}, Música ${fmtHoursOrMins(w.music)}`}</title>
                <rect x={cx - 14} y={4} width={28} height={78} fill="transparent" />
                {w.total === 0 ? (
                  <rect x={cx - 9} y={yBase - 2} width={18} height={2} rx={1} fill="var(--line)" opacity={0.45} />
                ) : (
                  <>
                    {musicH > 0 && (
                      <rect x={cx - 9} y={yBase - musicH} width={18} height={musicH} rx={3} fill="#10b981" opacity={0.82} />
                    )}
                    {studyH > 0 && (
                      <rect x={cx - 9} y={yBase - totalH} width={18} height={studyH} rx={3} fill="#3b82f6" opacity={0.9} />
                    )}
                  </>
                )}
                <text x={cx} y={78} textAnchor="middle" className="west-owner-svg-label">
                  {w.label}
                </text>
              </g>
            );
          })}
        </svg>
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
  const parsed = useMemo(() => parseStructuredReportDetail(item.detail), [item.detail]);
  const [expanded, setExpanded] = useState(false);
  const isLong = parsed.body.length > 320 || parsed.body.split('\n').length > 6;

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
        <time className="west-owner-report-date" title={fmtDateTime(item.received_at)}>
          {fmtRelativeDateTime(item.received_at)}
        </time>
      </div>

      {parsed.metaChips.length > 0 && (
        <div className="west-owner-report-meta-chips" aria-label="Contexto técnico del reporte">
          {parsed.metaChips.map(chip => (
            <span key={`${chip.label}-${chip.value}`} className="west-owner-report-meta-chip">
              <b>{chip.label}:</b> {chip.value}
            </span>
          ))}
        </div>
      )}

      <p className={`west-owner-report-body ${isLong && !expanded ? 'is-clamped' : ''}`}>
        {parsed.body}
      </p>
      {isLong && (
        <button
          type="button"
          className="west-owner-report-expand"
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? 'Mostrar menos' : 'Ver completo'}
        </button>
      )}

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
              <span>Responder</span>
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
  const [chartSeries, setChartSeries] = useState<ChartSeriesMode>('time');
  const [focusedMetric, setFocusedMetric] = useState<'all' | 'study' | 'music'>('all');
  const [selectedWeekday, setSelectedWeekday] = useState<number | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [feedbackSort, setFeedbackSort] = useState<FeedbackSort>('recent');
  const [query, setQuery] = useState('');
  const tabsRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<WestOwnerSummary | undefined>(undefined);
  summaryRef.current = summary;

  const jumpToFeedbackFilter = useCallback((opts: { kind?: KindFilter; area?: string }) => {
    setTab('feedback');
    if (opts.kind) {
      setKindFilter(prev => (prev === opts.kind ? 'all' : opts.kind!));
    }
    if (opts.area) {
      setAreaFilter(prev => (prev === opts.area ? 'all' : opts.area!));
    }
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }, []);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    setError('');
    window.dispatchEvent(new Event('west:usage-flush-now'));
    try {
      if (!opts?.silent && navigator.onLine && summaryRef.current) {
        await new Promise(resolve => window.setTimeout(resolve, 140));
      }
      const data = await westAccountData<WestOwnerSummary>('west_admin_summary');
      setSummary(data);
      setSyncedAt(new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSummary(undefined);
    setError('');
    if (!account.connected || !isOwner) return;
    void load();
  }, [account.connected, account.email, isOwner, load]);

  useEffect(() => {
    if (!account.connected || !isOwner || tab !== 'usage') return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void load({ silent: true });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [account.connected, isOwner, tab, load]);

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
    let streakDays = 0;
    for (let i = periodDays.length - 1; i >= 0; i--) {
      const d = periodDays[i];
      if ((Number(d.users) || 0) > 0 || (Number(d.study) || 0) > 0 || (Number(d.music) || 0) > 0 || (Number(d.downloads) || 0) > 0) {
        streakDays++;
      } else {
        break;
      }
    }
    const dayCount = Math.max(1, periodDays.length);
    return {
      accounts: summary?.accounts ?? 0,
      avgUsers: periodDays.length ? Math.round(totalUsersSum / dayCount) : 0,
      peakUsers,
      peakStudy,
      peakMusic,
      activeDays,
      activeRatePct: Math.round((activeDays / dayCount) * 100),
      streakDays,
      perUserDayStudy: totalUsersSum > 0 ? Math.round(totalStudy / totalUsersSum) : 0,
      perUserDayMusic: totalUsersSum > 0 ? Math.round(totalMusic / totalUsersSum) : 0,
      studyDays,
      musicDays,
      downloadDays,
      totalStudy,
      totalMusic,
      avgStudy: Math.round(totalStudy / dayCount),
      avgMusic: Math.round(totalMusic / dayCount),
      totalDownloads,
      avgDownloads: (totalDownloads / dayCount).toFixed(1),
      usersDelta: computeHalfDeltaPct(periodDays.map(d => Number(d.users) || 0)),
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
    const filtered = list.filter(item => {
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
    if (feedbackSort === 'priority') {
      const rank = { problem: 0, suggestion: 1, proposal: 2 } as const;
      return [...filtered].sort((a, b) => {
        const ra = rank[(a.kind as keyof typeof rank)] ?? 1;
        const rb = rank[(b.kind as keyof typeof rank)] ?? 1;
        return ra - rb || String(b.received_at || '').localeCompare(String(a.received_at || ''));
      });
    }
    if (feedbackSort === 'area') {
      return [...filtered].sort(
        (a, b) =>
          (a.area || '').localeCompare(b.area || '', 'es') ||
          String(b.received_at || '').localeCompare(String(a.received_at || ''))
      );
    }
    return filtered;
  }, [summary?.feedback, kindFilter, areaFilter, feedbackSort, query]);

  const topAreaSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of summary?.feedback || []) {
      if (f.area) counts.set(f.area, (counts.get(f.area) || 0) + 1);
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    return top ? { area: top[0], count: top[1] } : null;
  }, [summary?.feedback]);

  const copyAllReports = useCallback(() => {
    if (!filteredFeedback.length) return;
    const activeFilters = [
      kindFilter !== 'all' ? KIND_PLURAL[kindFilter] : '',
      areaFilter !== 'all' ? areaFilter : '',
    ].filter(Boolean);
    const digest = formatOrderedReportsDigest(filteredFeedback, activeFilters.join(' · ') || 'Todos');
    void navigator.clipboard
      ?.writeText(digest)
      .then(() => toast.success(`${filteredFeedback.length} ${filteredFeedback.length === 1 ? 'reporte copiado' : 'reportes copiados'}`))
      .catch(() => toast.error('No se pudo copiar al portapapeles'));
  }, [filteredFeedback, kindFilter, areaFilter]);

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
      <div className="west-owner-topbar">
        <div className="west-owner-topbar-left">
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
          {tab === 'usage' && (
            <span className="west-owner-sync-time" title="Actualización automática cada 30 s">· En vivo</span>
          )}
        </div>
        <div className="west-owner-topbar-actions">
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
      </div>

      {error && <p className="west-account-feedback" role="alert">{error}</p>}

      {loading && !summary && (
        <div className="west-owner-empty">Cargando analítica compartida y reportes…</div>
      )}

      {summary && (
        <>
      <div className="west-owner-kpis">
        <button
          type="button"
          className={`west-owner-kpi is-interactive ${chartSeries === 'users' ? 'is-active' : ''}`}
          onClick={() => { setChartSeries('users'); setFocusedMetric('all'); }}
        >
          <div className="west-owner-kpi-top">
            <span><Users size={13.5} /> Usuarios</span>
            {renderTrend(periodStats.usersDelta)}
          </div>
          <strong>{periodStats.accounts}</strong>
          <MiniSparkline values={periodDays.map(d => Number(d.users) || 0)} color="#8b5cf6" />
          <small>{periodStats.avgUsers} usuarios activos/día · Pico {periodStats.peakUsers}</small>
        </button>
        <button
          type="button"
          className={`west-owner-kpi is-interactive ${chartSeries === 'time' && focusedMetric === 'study' ? 'is-active' : ''}`}
          onClick={() => {
            setChartSeries('time');
            setFocusedMetric(prev => (chartSeries === 'time' && prev === 'study' ? 'all' : 'study'));
          }}
        >
          <div className="west-owner-kpi-top">
            <span><Activity size={13.5} /> Estudio compartido</span>
            {renderTrend(periodStats.studyDelta)}
          </div>
          <strong>{fmtHoursOrMins(periodStats.totalStudy)}</strong>
          <MiniSparkline values={periodDays.map(d => Number(d.study) || 0)} color="#3b82f6" />
          <small>Promedio {fmtHoursOrMins(periodStats.avgStudy)}/día</small>
        </button>
        <button
          type="button"
          className={`west-owner-kpi is-interactive ${chartSeries === 'time' && focusedMetric === 'music' ? 'is-active' : ''}`}
          onClick={() => {
            setChartSeries('time');
            setFocusedMetric(prev => (chartSeries === 'time' && prev === 'music' ? 'all' : 'music'));
          }}
        >
          <div className="west-owner-kpi-top">
            <span><Headphones size={13.5} /> Música compartida</span>
            {renderTrend(periodStats.musicDelta)}
          </div>
          <strong>{fmtHoursOrMins(periodStats.totalMusic)}</strong>
          <MiniSparkline values={periodDays.map(d => Number(d.music) || 0)} color="#10b981" />
          <small>Promedio {fmtHoursOrMins(periodStats.avgMusic)}/día ({period} d)</small>
        </button>
        <button
          type="button"
          className={`west-owner-kpi is-interactive ${chartSeries === 'downloads' ? 'is-active' : ''}`}
          onClick={() => { setChartSeries('downloads'); setFocusedMetric('all'); }}
        >
          <div className="west-owner-kpi-top">
            <span><Download size={13.5} /> Descargas</span>
            {renderTrend(periodStats.downloadsDelta)}
          </div>
          <strong>{periodStats.totalDownloads}</strong>
          <MiniSparkline values={periodDays.map(d => Number(d.downloads) || 0)} color="#f59e0b" />
          <small>{periodStats.avgDownloads}/día · {periodStats.downloadDays} d activos</small>
        </button>
      </div>

      <dl className="west-owner-period-facts">
        <div><dt>Días con actividad</dt><dd>{periodStats.activeDays} de {period} ({periodStats.activeRatePct}%) <small>· Racha {periodStats.streakDays} d</small></dd></div>
        <div><dt>Pico de estudio</dt><dd>{fmtHoursOrMins(periodStats.peakStudy)} <small>· {fmtHoursOrMins(periodStats.perUserDayStudy)}/usuario-día</small></dd></div>
        <div><dt>Pico de música</dt><dd>{fmtHoursOrMins(periodStats.peakMusic)} <small>· {fmtHoursOrMins(periodStats.perUserDayMusic)}/usuario-día</small></dd></div>
        <div><dt>Balance y descargas</dt><dd>{periodStats.totalStudy + periodStats.totalMusic > 0 ? `${Math.round((periodStats.totalMusic / (periodStats.totalStudy + periodStats.totalMusic)) * 100)}% música` : 'Sin tiempo'} <small>· {periodStats.downloadDays ? `${(periodStats.totalDownloads / periodStats.downloadDays).toFixed(1)} desc/día activo` : `${periodStats.counts.total} reportes`}</small></dd></div>
      </dl>

      <div className="west-owner-analytics-grid">
        <OwnerActivityChart
          days={periodDays}
          period={period}
          series={chartSeries}
          onSeriesChange={next => {
            setChartSeries(next);
            if (next !== 'time') setFocusedMetric('all');
          }}
          focusedMetric={focusedMetric}
          selectedWeekday={selectedWeekday}
        />
        <OwnerInsightsColumn
          studyTotal={periodStats.totalStudy}
          musicTotal={periodStats.totalMusic}
          days={periodDays}
          feedback={summary.feedback || []}
          focusedMetric={focusedMetric}
          onToggleFocusMetric={metric => {
            setChartSeries('time');
            setFocusedMetric(prev => (prev === metric ? 'all' : metric));
          }}
          kindFilter={kindFilter}
          areaFilter={areaFilter}
          onFilterKind={kind => jumpToFeedbackFilter({ kind })}
          onFilterArea={area => jumpToFeedbackFilter({ area })}
          selectedWeekday={selectedWeekday}
          onSelectWeekday={idx => setSelectedWeekday(prev => (prev === idx ? null : idx))}
        />
      </div>

      <div ref={tabsRef} className="west-owner-tabs-bar">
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
              <div className="west-owner-feedback-summary" aria-label="Resumen de reportes">
                <button
                  type="button"
                  className={`west-owner-summary-card ${kindFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setKindFilter('all')}
                >
                  <span>Total recibidos</span>
                  <strong>{periodStats.counts.total}</strong>
                  <small>{topAreaSummary ? `Más frecuente: ${topAreaSummary.area} (${topAreaSummary.count})` : 'Bandeja al día'}</small>
                </button>
                <button
                  type="button"
                  className={`west-owner-summary-card is-problem ${kindFilter === 'problem' ? 'is-active' : ''}`}
                  onClick={() => setKindFilter(prev => (prev === 'problem' ? 'all' : 'problem'))}
                >
                  <span>Errores</span>
                  <strong>{periodStats.counts.problem}</strong>
                  <small>{periodStats.counts.total ? `${Math.round((periodStats.counts.problem / periodStats.counts.total) * 100)}% del total` : '0%'}</small>
                </button>
                <button
                  type="button"
                  className={`west-owner-summary-card is-suggestion ${kindFilter === 'suggestion' ? 'is-active' : ''}`}
                  onClick={() => setKindFilter(prev => (prev === 'suggestion' ? 'all' : 'suggestion'))}
                >
                  <span>Sugerencias</span>
                  <strong>{periodStats.counts.suggestion}</strong>
                  <small>{periodStats.counts.total ? `${Math.round((periodStats.counts.suggestion / periodStats.counts.total) * 100)}% del total` : '0%'}</small>
                </button>
                <button
                  type="button"
                  className={`west-owner-summary-card is-proposal ${kindFilter === 'proposal' ? 'is-active' : ''}`}
                  onClick={() => setKindFilter(prev => (prev === 'proposal' ? 'all' : 'proposal'))}
                >
                  <span>Propuestas</span>
                  <strong>{periodStats.counts.proposal}</strong>
                  <small>{periodStats.counts.total ? `${Math.round((periodStats.counts.proposal / periodStats.counts.total) * 100)}% del total` : '0%'}</small>
                </button>
              </div>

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
                  {(kindFilter !== 'all' || areaFilter !== 'all' || query.trim()) && (
                    <button
                      type="button"
                      className="west-owner-pill"
                      onClick={() => { setKindFilter('all'); setAreaFilter('all'); setQuery(''); }}
                    >
                      <X size={12} />
                      Limpiar filtros
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary west-owner-copy-all-btn"
                    disabled={filteredFeedback.length === 0}
                    onClick={copyAllReports}
                    title="Copiar todos los reportes visibles ordenados por tipo y apartado"
                  >
                    <Copy size={13} />
                    <span>Copiar reportes ({filteredFeedback.length})</span>
                  </button>
                  <div style={{ minWidth: 148 }}>
                    <WestSelect
                      ariaLabel="Ordenar reportes"
                      compact
                      value={feedbackSort}
                      options={[
                        { value: 'recent', label: 'Más recientes' },
                        { value: 'priority', label: 'Errores primero' },
                        { value: 'area', label: 'Por apartado' },
                      ]}
                      onChange={v => setFeedbackSort((v as FeedbackSort) || 'recent')}
                    />
                  </div>
                  <div style={{ minWidth: 162 }}>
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
                <div className={`west-owner-report-list ${filteredFeedback.length === 1 ? 'is-single' : ''}`}>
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
                      const dtWk = /^\d{4}-\d{2}-\d{2}$/.test(day.day) ? new Date(`${day.day}T12:00:00`) : null;
                      const isWkHighlighted = selectedWeekday !== null && dtWk && Number.isFinite(dtWk.getTime()) && (dtWk.getDay() + 6) % 7 === selectedWeekday;
                      return (
                        <tr key={day.day} data-wk-active={isWkHighlighted ? 'true' : undefined}>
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
