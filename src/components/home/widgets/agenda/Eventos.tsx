import { memo } from 'react';
import { ArrowUpRight, Pin, PinOff } from 'lucide-react';
import { setFeaturedEvent } from '../../../../lib/featuredEvent';
import { fmtClock, useAppSlice } from '../../../../store/AppContext';
import { Button } from '../../../ui/kit';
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
  const open = (id: string, date: string) => {
    try { sessionStorage.setItem('apheka_planner_focus_date', date); } catch { /* ignore */ }
    setFocusedEventId(id);
    setNavigateTo('planificacion');
  };
  const createEvent = () => {
    try { sessionStorage.setItem('apheka_create_event', '1'); } catch { /* ignore */ }
    setNavigateTo('planificacion');
    window.setTimeout(() => window.dispatchEvent(new Event('apheka:create-event')), 40);
  };
  return (
    <WidgetCard title="Próximos eventos" className="wa-events" action={{ label: 'Abrir Planificador', children: <ArrowUpRight size={15} />, onClick: () => setNavigateTo('planificacion') }}>
      {featured && <Countdown event={featured} compact={h < 4} onOpen={() => open(featured.id, featured.date)} />}
      {upcoming.length > 0 ? (
        <FitList items={upcoming} row={46} columnWidth={330} max={12} label="Eventos" render={event => {
          const day = dueText(event.date, today);
          const timeLabel = event.allDay || !event.startTime ? 'Todo el día' : fmtClock(event.startTime, timeFormat);
          return (
            <li key={`${event.id}${event.date}`} className="wa-event">
              <button type="button" className="unstyled-btn wh-row" onClick={() => open(event.id, event.date)}>
                <i className="wa-bar" style={tone(event.color)} />
                <span className="wh-row-text"><b>{event.title}</b><small>{timeLabel}</small></span>
                {day && <span className="wa-due" data-tone={day.tone}>{day.text}</span>}
              </button>
              <button type="button" className="unstyled-btn wa-pin" aria-label={`Fijar ${event.title}`} title="Fijar con cuenta regresiva" onClick={() => pin(event)}><Pin size={14} /></button>
            </li>
          );
        }} />
      ) : !featured && <WidgetEmpty action={<Button size="sm" onClick={createEvent}>Añadir evento</Button>}>No tienes eventos próximos.</WidgetEmpty>}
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
    <div className="wa-count" style={tone(event.color)} data-compact={compact || undefined}>
      <button type="button" className="unstyled-btn" onClick={onOpen}>
        <span><i className="wh-dot" style={tone(event.color)} />{event.title}</span>
        <strong className="wh-num">{minutes ? parts.map(([value, unit]) => <span key={unit}>{value}<small>{unit}</small></span>) : 'Ahora'}</strong>
      </button>
      <button type="button" className="unstyled-btn wa-pin" aria-label={`Dejar de fijar ${event.title}`} title="Dejar de fijar" onClick={() => pin(null)}><PinOff size={14} /></button>
    </div>
  );
}
