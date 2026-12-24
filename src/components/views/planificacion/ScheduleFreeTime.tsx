import React from 'react';
import { ImagePlus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useScheduleStore } from '../../../hooks/useScheduleStore';
import { compressScheduleImageDataUrl, DEFAULT_TEMPORALITIES, loadScheduleStore, saveScheduleStore, type ScheduleTemporalities } from '../../../lib/scheduleProfiles';
import { IconButton } from '../../ui/kit';
import './planner.css';

const FIELDS = [
  ['morningFree', 'Mañana', '05:00 a 12:59'],
  ['afternoonFree', 'Tarde', '13:00 a 18:59'],
  ['eveningFree', 'Noche', '19:00 a 04:59'],
  ['weekendFree', 'Fin de semana', 'sábado y domingo'],
] as const;

/** What Inicio says when there is no class. */
export default function ScheduleFreeTime({ profileId }: { profileId: string }) {
  const store = useScheduleStore();
  const profile = store.profiles.find(item => item.id === profileId);
  if (!profile) return null;
  const values = profile.temporalities || DEFAULT_TEMPORALITIES;
  const save = (change: Partial<ScheduleTemporalities>) => {
    const current = loadScheduleStore();
    saveScheduleStore({ ...current, profiles: current.profiles.map(item => item.id === profileId
      ? { ...item, temporalities: { ...(item.temporalities || DEFAULT_TEMPORALITIES), ...change } } : item) });
  };
  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => void compressScheduleImageDataUrl(String(reader.result), 720).then(freeCoverImage => save({ freeCoverImage }));
    reader.onerror = () => toast.error('No se pudo leer la imagen.');
    reader.readAsDataURL(file);
  };
  return (
    <div className="wp-editor">
      <header><h3>Tiempo libre</h3></header>
      <p className="wp-hint">Es lo que verás en Inicio cuando no tengas clase.</p>
      {FIELDS.map(([key, label, hours]) => (
        <label key={key} className="wp-field"><span>{label} <small>{hours}</small></span>
          <input className="input-base" defaultValue={values[key]} onBlur={event => { if (event.target.value.trim() !== values[key]) save({ [key]: event.target.value.trim() }); }} />
        </label>
      ))}
      <div className="wp-look">
        <span className="wp-hint">Portada</span>
        <label className="wp-cover" title="Portada del tiempo libre" style={values.freeCoverImage ? { backgroundImage: `url(${JSON.stringify(values.freeCoverImage)})` } : undefined}>
          {!values.freeCoverImage && <ImagePlus size={15} aria-hidden="true" />}
          <input type="file" accept="image/*" aria-label="Portada del tiempo libre" onChange={pick} />
        </label>
        {values.freeCoverImage && <IconButton label="Quitar portada" size={24} variant="ghost" onClick={() => save({ freeCoverImage: '' })}><X size={13} /></IconButton>}
      </div>
    </div>
  );
}
