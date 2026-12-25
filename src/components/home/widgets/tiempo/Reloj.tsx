import { memo, useContext, type CSSProperties } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ViewActivity } from '../../../../lib/viewActivity';
import { fmtClock, useAppSelector, useAppSlice } from '../../../../store/AppContext';
import { useDaySchedule } from '../../data/agenda';
import { useNow } from '../../data/clock';
import { capitalize, durationText } from '../../data/format';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const TICKS = Array.from({ length: 60 }, (_, index) => index);

export const Reloj = memo(function Reloj({ w, h }: WidgetProps) {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const timeFormat = useAppSelector(state => state.settings?.timeFormat);
  const active = useContext(ViewActivity);
  const now = useNow();
  const { current, next, minute } = useDaySchedule();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const block = current
    ? { title: current.title, note: `Quedan ${durationText(current.endMin - minute)}`, color: current.color }
    : next && { title: next.title, note: `En ${durationText(next.startMin - minute)}`, color: next.color };
  return (
    <WidgetCard plain title="Reloj" onOpen={() => setNavigateTo('planificacion')} openLabel={`${fmtClock(format(now, 'HH:mm'), timeFormat)}. Abrir Planificador`} className="wt-clock">
      <svg className="wt-dial" viewBox="-100 -100 200 200" aria-hidden="true">
        {TICKS.map(tick => <line key={tick} className={tick % 5 ? 'm' : 'h'} y1="-94" y2={tick % 5 ? -90 : -83} transform={`rotate(${tick * 6})`} />)}
        {[12, 3, 6, 9].map((hour, index) => <text key={hour} x={[0, 67, 0, -67][index]} y={[-61, 6, 73, 6][index]}>{hour}</text>)}
        <line className="hand" y1="12" y2="-46" strokeWidth="7" style={{ rotate: `${minutes / 2}deg` }} />
        <line className="hand" y1="14" y2="-76" strokeWidth="5" style={{ rotate: `${minutes * 6}deg` }} />
        {/* The sweep starts at the real second; from there CSS moves it. */}
        {active && <g key={minutes} className="wt-second" style={{ '--from': `${new Date().getSeconds() * 6}deg` } as CSSProperties}><line y1="20" y2="-84" /></g>}
        <circle className="pin" r="4.5" />
      </svg>
      {(w >= 3 || h >= 4) && (
        <div className="wt-clock-side">
          <p>{capitalize(format(now, 'EEEE d', { locale: es }))}</p>
          <strong>{fmtClock(format(now, 'HH:mm'), timeFormat)}</strong>
          {block && <small><i className="wh-dot" style={{ '--tone': block.color } as CSSProperties} /><span>{block.title}</span><em>{block.note}</em></small>}
        </div>
      )}
    </WidgetCard>
  );
});
