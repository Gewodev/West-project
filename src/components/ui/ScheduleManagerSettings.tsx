import { useState } from 'react';
import { CalendarDays, MessageSquareText } from 'lucide-react';
import toast from 'react-hot-toast';
import { useScheduleStore } from '../../hooks/useScheduleStore';
import { useAppSlice } from '../../store/AppContext';
import { openScheduleEditor } from '../../lib/scheduleShortcut';
import { getPlannerScheduleProfileIds, loadScheduleStore, saveScheduleStore, setActiveScheduleProfile, withPlannerLink } from '../../lib/scheduleProfiles';
import AnchoredPanel from '../views/planificacion/AnchoredPanel';
import ScheduleFreeTime from '../views/planificacion/ScheduleFreeTime';
import { Button, IconButton, Switch } from './kit';
import '../views/planificacion/planner.css';

/** Which schedules appear in the calendar. Their classes are edited in Calendario → Horario. */
export default function ScheduleManagerSettings() {
  const { setNavigateTo } = useAppSlice(['setNavigateTo']);
  const store = useScheduleStore();
  const connected = getPlannerScheduleProfileIds(store);
  const [freeTime, setFreeTime] = useState<{ id: string; anchor: DOMRect } | null>(null);
  const openSchedules = () => openScheduleEditor(setNavigateTo);
  const open = (id: string) => { setActiveScheduleProfile(id); openSchedules(); };
  return (
    <section className="bento-card wp-list" data-settings-title="Horarios" aria-label="Horarios">
      <header>
        <div><h3>Horarios</h3><p className="wp-hint">Los activados aparecen en el calendario y en Inicio.</p></div>
        <Button onClick={openSchedules}><CalendarDays size={14} />Abrir horarios</Button>
      </header>
      <ul>
        {store.profiles.map(profile => (
          <li key={profile.id}>
            <button type="button" className="unstyled-btn wp-list-name" onClick={() => open(profile.id)}>
              <strong>{profile.name}</strong>
              <small>{profile.blocks.length ? `${profile.blocks.length} ${profile.blocks.length === 1 ? 'clase' : 'clases'} por semana` : 'Sin clases'}</small>
            </button>
            <IconButton label={`Mensajes de tiempo libre de ${profile.name}`} size={30} variant="ghost" onClick={event => setFreeTime({ id: profile.id, anchor: event.currentTarget.getBoundingClientRect() })}><MessageSquareText size={15} /></IconButton>
            <Switch label={`${profile.name} en el calendario`} checked={connected.includes(profile.id)}
              onChange={on => { if (!saveScheduleStore(withPlannerLink(loadScheduleStore(), profile.id, on))) toast.error('No se pudo guardar el horario.'); }} />
          </li>
        ))}
      </ul>
      {freeTime && <AnchoredPanel label="Tiempo libre" anchor={freeTime.anchor} onClose={() => setFreeTime(null)}><ScheduleFreeTime profileId={freeTime.id} /></AnchoredPanel>}
    </section>
  );
}
