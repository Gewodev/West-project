import { memo } from 'react';
import { ArrowUpRight, Pin, PinOff } from 'lucide-react';
import { setFeaturedEvent } from '../../../../lib/featuredEvent';
import { fmtClock, useAppSlice } from '../../../../store/AppContext';
import { useAgenda, type AgendaEvent } from '../../data/agenda';
import { useNow, useToday } from '../../data/clock';
import { dueText } from '../../data/format';
import { FitList } from '../../FitList';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { tone, useTimeFormat } from './shared';

const pin = (event: AgendaEvent | null) => void setFeaturedEvent(event).catch(console.error);

export const Eventos = memo(function Eventos({ h }: WidgetProps) {
  const { setNavigateTo, setFocusedEventId } = useAppSlice(['setNavigateTo', 'setFocusedEventId']);
  const { upcoming, featured } = useAgenda();
  const today = useToday();
  const timeFormat = useTimeFormat();
  const open = (id: string) => { setFocusedEventId(id); setNavigateTo('planificacion'); };
  return (
    <WidgetCard title="Próximos eventos" className="wa-events" action={{ label: 'Abrir Planificador', children: <ArrowUpRight size={15} />, onClick: () => setNavigateTo('planificacion') }}>
      {featured && <Countdown event={featured} compact={h < 4} onOpen={() => open(featured.id)} />}
      {upcoming.length > 0 ? (
        <FitList items={upcoming} row={44} columnWidth={330} max={12} label="Eventos" render={event => {
          const day = dueText(event.date, today);
          return (
            <li key={`${event.id}${event.date}`} className="wa-event">
              <button type="button" className="unstyled-btn wh-row" onClick={() => open(event.id)}>
                <i className="wa-bar" style={tone(event.color)} />
                <span className="wh-row-text"><b>{event.title}</b><small>{day?.text}{event.allDay || !event.startTime ? '' : `, ${fmtClock(event.startTime, timeFormat)}`}</small></span>
              </button>
              <button type="button" className="unstyled-btn wa-pin" aria-label={`Fijar ${event.title}`} title="Fijar con cuenta regresiva" onClick={() => pin(event)}><Pin size={14} /></button>
            </li>
          );
        }} />
      ) : !featured && <WidgetEmpty action={<button type="button" className="btn-secondary" onClick={() => setNavigateTo('planificacion')}>Añadir evento</button>}>No tienes eventos próximos.</WidgetEmpty>}
    </WidgetCard>
  );
});

/** Pinned event. Days while it is far, hours and minutes on the last day. */
function Countdown({ event, compact, onOpen }: { event: AgendaEvent; compact: boolean; onOpen: () => void }) {
  const now = useNow();
  const target = new Date(`${event.date}T${event.allDay || !event.startTime ? '23:59:59' : event.startTime}`).getTime();
  const minutes = Math.max(0, Math.ceil((target - now.getTime()) / 60_000));
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60);
  const parts = (days ? [[days, days === 1 ? 'día' : 'días'], [hours, 'h']] : [[hours, 'h'], [minutes % 60, 'min']]).filter(([value]) => value);
  return (
    <div className="wa-count" data-compact={compact || undefined}>
      <button type="button" className="unstyled-btn" onClick={onOpen}>
        <span><i className="wh-dot" style={tone(event.color)} />{event.title}</span>
        <strong className="wh-num">{minutes ? parts.map(([value, unit]) => <span key={unit}>{value}<small>{unit}</small></span>) : 'Ahora'}</strong>
      </button>
      <button type="button" className="unstyled-btn wa-pin" aria-label={`Dejar de fijar ${event.title}`} title="Dejar de fijar" onClick={() => pin(null)}><PinOff size={14} /></button>
    </div>
  );
}
