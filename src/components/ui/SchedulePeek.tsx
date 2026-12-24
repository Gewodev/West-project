import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useScheduleImages, useScheduleStore } from '../../hooks/useScheduleStore';
import { isShortcutCapturingOrCommitted } from '../../lib/commandShortcuts';
import { imageForSchedule } from '../../lib/scheduleImages';
import type { ScheduleBlock } from '../../lib/scheduleProfiles';
import { readScheduleShortcut, matchesScheduleShortcut, SCHEDULE_COMMAND_EVENT, SCHEDULE_SHORTCUT_EVENT } from '../../lib/scheduleShortcut';
import ScheduleWeek from '../views/planificacion/ScheduleWeek';
import { Button, IconButton, Segmented } from './kit';
import '../views/planificacion/planner.css';

type Entry = { id: string; title: string; blocks: readonly ScheduleBlock[]; dataUrl?: string };

function Panel({ onClose, onConfigure }: { onClose: () => void; onConfigure: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const store = useScheduleStore();
  const { images, status } = useScheduleImages();
  const [chosen, setChosen] = useState(store.activeProfileId);
  const [view, setView] = useState<'week' | 'image'>('week');
  useDialogFocus(ref, true, onClose);

  const used = new Set<string>();
  const entries: Entry[] = store.profiles.flatMap(profile => {
    const image = imageForSchedule(profile, images, store.profiles);
    if (image) used.add(image.id);
    return profile.blocks.length || image ? [{ id: profile.id, title: profile.name, blocks: profile.blocks, dataUrl: image?.dataUrl }] : [];
  });
  // Photos from before each one had its own schedule.
  for (const image of images) if (!used.has(image.id)) entries.push({ id: image.id, title: image.title || 'Horario', blocks: [], dataUrl: image.dataUrl });

  const index = Math.max(0, entries.findIndex(item => item.id === chosen));
  const entry = entries[index];
  const step = (by: number) => { const next = entries[index + by]; if (next) setChosen(next.id); };
  const showImage = !!entry?.dataUrl && (view === 'image' || !entry.blocks.length);

  return createPortal(
    <div className="wp-backdrop wp-peek-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={ref} className="wp-dialog wp-peek" role="dialog" aria-modal="true" aria-label="Horario rápido" tabIndex={-1} data-empty={!entry || undefined}
        onKeyDown={event => {
          if ((event.target as Element).closest('.wp-grid, [role="radiogroup"]')) return;
          if (event.key === 'ArrowLeft') step(-1); else if (event.key === 'ArrowRight') step(1);
        }}>
        <header>
          <div><h2>{entry?.title || 'Horario'}</h2></div>
          <div className="wp-bar-actions">
            {entry?.dataUrl && entry.blocks.length > 0 && (
              <Segmented label="Vista del horario" size="sm" value={view} onChange={setView} options={[{ value: 'week', label: 'Semana' }, { value: 'image', label: 'Imagen' }]} />
            )}
            {entries.length > 1 && <>
              <IconButton label="Horario anterior" size={30} variant="ghost" disabled={index === 0} onClick={() => step(-1)}><ChevronLeft size={17} /></IconButton>
              <IconButton label="Horario siguiente" size={30} variant="ghost" disabled={index === entries.length - 1} onClick={() => step(1)}><ChevronRight size={17} /></IconButton>
            </>}
            {entry && <IconButton label="Editar horario" size={30} variant="ghost" onClick={() => { onClose(); onConfigure(); }}><Pencil size={15} /></IconButton>}
            <IconButton label="Cerrar horario" size={30} variant="ghost" onClick={onClose}><X size={17} /></IconButton>
          </div>
        </header>
        <div className="wp-peek-body">
          {showImage ? <img src={entry.dataUrl} alt={entry.title} decoding="async" />
            : entry ? <ScheduleWeek label={entry.title} blocks={entry.blocks} />
            : status === 'loading' ? <p className="wp-hint">Cargando horario…</p>
            : status === 'error' ? <p className="wp-error" role="alert">No se pudo leer el horario guardado. Tus imágenes se conservan.</p>
            : (
              <div className="wp-image-empty">
                <CalendarDays size={26} aria-hidden="true" />
                <h3>Aún no hay un horario</h3>
                <p>Carga una foto o añade tus clases y lo verás aquí.</p>
                <Button variant="primary" onClick={() => { onClose(); onConfigure(); }}>Crear horario</Button>
              </div>
            )}
        </div>
      </section>
    </div>, document.body);
}

export default function SchedulePeek({ onConfigure }: { onConfigure: () => void }) {
  const [open, setOpen] = useState(false);
  const [shortcut, setShortcut] = useState(readScheduleShortcut);
  useEffect(() => {
    const changed = () => setShortcut(readScheduleShortcut());
    const toggle = () => setOpen(value => !value);
    window.addEventListener(SCHEDULE_COMMAND_EVENT, toggle);
    window.addEventListener(SCHEDULE_SHORTCUT_EVENT, changed);
    return () => { window.removeEventListener(SCHEDULE_COMMAND_EVENT, toggle); window.removeEventListener(SCHEDULE_SHORTCUT_EVENT, changed); };
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesScheduleShortcut(event, shortcut)) return;
      if (isShortcutCapturingOrCommitted(event.code)) return;
      if ((event.target as Element)?.closest?.('input,textarea,[contenteditable=true],select')) return;
      if (document.querySelector('[role=dialog][aria-modal=true]:not(.wp-peek):not(.angu-settings-backdrop)')) return;
      event.preventDefault();
      setOpen(value => !value);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [shortcut]);
  return open ? <Panel onClose={() => setOpen(false)} onConfigure={onConfigure} /> : null;
}
