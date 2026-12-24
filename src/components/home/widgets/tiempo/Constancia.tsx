import { memo, useMemo, type CSSProperties } from 'react';
import { useAppSlice } from '../../../../store/AppContext';
import { durationText } from '../../data/format';
import { useStudy } from '../../data/study';
import { useHomeConfig } from '../../HomeConfig';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { goalMet, heatBands, heatLayout } from './calc';
import { useBox } from './parts';

const WEEKDAYS = ['L', '', 'X', '', 'V', '', 'D'];

export const Constancia = memo(function Constancia(_: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const { today, goalOf, secondsOf } = useStudy();
  const { config } = useHomeConfig();
  const [ref, { width, height }] = useBox<HTMLDivElement>();
  const range = Math.round((config.heatmapMonths || 6) * 4.35);
  const layout = useMemo(() => (width && height ? heatLayout(width, height, range) : null), [width, height, range]);
  const bands = useMemo(() => (layout ? heatBands(today, layout.weeks, layout.bands, goalOf, secondsOf) : []), [layout, today, goalOf, secondsOf]);
  const totals = useMemo(() => {
    const days = bands.flatMap(band => band.rows.flat()).filter(cell => !cell.future);
    const seconds = days.map(cell => secondsOf(cell.day));
    return {
      minutes: seconds.reduce((sum, value) => sum + value, 0) / 60,
      active: seconds.filter(value => value >= 60).length,
      met: days.filter((cell, index) => goalMet(seconds[index], goalOf(cell.day))).length,
    };
  }, [bands, goalOf, secondsOf]);

  const facts = [
    [durationText(totals.minutes), 'de estudio'],
    [String(totals.active), totals.active === 1 ? 'día activo' : 'días activos'],
    [String(totals.met), totals.met === 1 ? 'meta cumplida' : 'metas cumplidas'],
  ];
  return (
    <WidgetCard title="Actividad" aside={`${Math.round((layout?.weeks ?? range) / 4.35)} meses`} onOpen={() => setNavigateTo('estudio')} openLabel="Actividad de estudio. Abrir Estudio" className="wt-heat">
      <div ref={ref} className="wt-heat-box" data-info={layout?.info}>
        {layout && (
          <div className="wt-heat-map wh-above" style={{ '--cw': `${layout.cellWidth}px`, '--ch': `${layout.cellHeight}px`, '--gap': `${layout.gap}px`, '--cols': layout.columns } as CSSProperties}>
            {bands.map((band, index) => (
              <div key={index} className="wt-heat-band">
                <div className="wt-heat-months" aria-hidden="true">
                  {band.months.map(month => <span key={month.column} style={{ gridColumnStart: month.column + 1 }}>{month.name}</span>)}
                </div>
                <div className="wt-heat-days" aria-hidden="true">{WEEKDAYS.map((letter, day) => <span key={day}>{letter}</span>)}</div>
                <div className="wt-heat-cells" role="img" aria-label={`${facts.map(fact => fact.join(' ')).join(', ')}.`}>
                  {band.rows.flat().map(cell => <i key={cell.day} data-level={cell.future ? undefined : cell.level} data-today={cell.today || undefined} title={cell.title} />)}
                </div>
              </div>
            ))}
          </div>
        )}
        {layout && layout.info !== 'none' && (
          <dl className="wt-facts">
            {facts.map(([value, label]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}
          </dl>
        )}
      </div>
    </WidgetCard>
  );
});
