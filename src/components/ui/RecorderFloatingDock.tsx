import { memo, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Loader2, Pause, Play, Square } from 'lucide-react';
import { formatClock } from '../../lib/audioRecorderEngine';
import { recorderSessionStore } from '../../lib/recorderSessionStore';
import { LiveWaveform } from '../recorder/Waveform';
import { Button, IconButton } from './kit';
import './recorder-floating.css';

/** The recording in progress, while another part of West is open. */
export default memo(function RecorderFloatingDock({ onOpenRecorder }: { onOpenRecorder: () => void }) {
  const state = useSyncExternalStore(recorderSessionStore.subscribe, recorderSessionStore.snapshot);
  if (state.studioMounted || !(state.recording || state.saving || state.reconnecting)) return null;
  const { paused, saving, reconnecting } = state;
  const label = saving ? 'Guardando…' : reconnecting ? 'Buscando micrófono…' : paused ? 'En pausa' : state.silent ? 'No llega sonido' : 'Grabando';
  return createPortal(
    <aside className="west-recorder-dock" aria-label="Grabación en segundo plano" data-paused={paused || saving || reconnecting} data-no-drag="" onMouseDown={event => event.stopPropagation()}>
      <button type="button" className="unstyled-btn" onClick={onOpenRecorder} title="Volver a Grabadora" aria-label={`${label}. Volver a Grabadora`}>
        <i aria-hidden="true" />
        <span role="status">{label}</span>
        <time>{formatClock(state.elapsedSec)}</time>
      </button>
      <LiveWaveform paused={paused || saving || reconnecting} />
      <div>
        <IconButton label={paused ? 'Reanudar grabación' : 'Pausar grabación'} disabled={!state.recording || saving} onClick={recorderSessionStore.togglePause}>
          {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
        </IconButton>
        <IconButton label="Marcar este momento" disabled={!state.recording || saving} onClick={() => recorderSessionStore.addBookmark()}><Bookmark size={14} /></IconButton>
        <span />
        <Button size="sm" variant="primary" tone="var(--error)" disabled={saving} onClick={recorderSessionStore.stopAndSave} aria-label="Detener y guardar grabación">
          {saving ? <Loader2 size={13} className="spin" /> : <Square size={10} fill="currentColor" />}Detener
        </Button>
      </div>
    </aside>,
    document.body,
  );
});
