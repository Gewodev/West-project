import { Bookmark, Loader2, Pause, Play, Square } from 'lucide-react';
import { formatClock } from '../../lib/audioRecorderEngine';
import { recorderSessionStore, type RecorderSessionSnapshot } from '../../lib/recorderSessionStore';
import { Button } from '../ui/kit';
import { Transcript, type TranscriptMode } from './Transcript';
import { LiveWaveform } from './Waveform';

const QUICK_MARKS = ['Importante', 'Examen', 'Tarea', 'Duda'] as const;

export function statusOf(session: RecorderSessionSnapshot): string {
  if (session.saving) return 'Guardando grabación…';
  if (session.starting) return session.mode === 'online' ? 'Elige qué pantalla compartir…' : 'Abriendo micrófono…';
  if (session.reconnecting) return 'Buscando otro micrófono…';
  if (session.paused) return 'En pausa';
  return session.liveSpeaking ? 'Grabando · se oye voz' : 'Grabando';
}

export function LiveView({ session, view, engineReady, wantsLive }: {
  session: RecorderSessionSnapshot;
  view: TranscriptMode;
  engineReady: boolean;
  wantsLive: boolean;
}) {
  const { live, paused, saving, recording } = session;
  return (
    <div className="rec-live">
      <header>
        <p className="west-recorder-status" role="status" data-state={paused ? 'paused' : recording ? 'recording' : 'waiting'}>
          <i aria-hidden="true" />{statusOf(session)}
        </p>
        {recording && (
          <input key={session.title} className="rec-title" defaultValue={session.title} aria-label="Nombre de la clase que se graba"
            onBlur={event => recorderSessionStore.rename(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        )}
        <time className="rec-clock">{formatClock(session.elapsedSec)}</time>
      </header>
      <LiveWaveform paused={paused || !recording} />
      {session.silent && !paused && (
        <p className="rec-alert" role="alert">
          {session.mode === 'online' ? 'No llega sonido del equipo. Revisa que la clase no esté en silencio.' : 'No llega sonido. Revisa que el micrófono no esté silenciado.'}
        </p>
      )}
      {session.reconnecting && (
        <p className="rec-alert" role="alert">
          {session.savePending
            ? 'Se desconectó el micrófono y lo grabado aún no se guardó. Pulsa «Guardar ahora» y seguiré en cuanto haya otro.'
            : 'Se desconectó el micrófono. Lo grabado ya está guardado y seguiré en cuanto haya otro.'}
        </p>
      )}
      <div className="rec-live-actions">
        <Button size="lg" onClick={() => recorderSessionStore.addBookmark()} disabled={!recording || saving} title="Marcar este momento (M)">
          <Bookmark size={16} />Marcar{session.bookmarks.length > 0 && <b>{session.bookmarks.length}</b>}
        </Button>
        <Button size="lg" onClick={recorderSessionStore.togglePause} disabled={!recording || saving} title={paused ? 'Reanudar grabación' : 'Pausar grabación'}>
          {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}{paused ? 'Reanudar' : 'Pausar'}
        </Button>
        <Button size="lg" variant="primary" tone="var(--error)" onClick={recorderSessionStore.stopAndSave} disabled={saving || session.starting}>
          {saving ? <Loader2 size={16} className="spin" /> : <Square size={13} fill="currentColor" />}Detener
        </Button>
      </div>
      {recording && !saving && (
        <div className="rec-quick-marks" role="group" aria-label="Marcas rápidas">
          {QUICK_MARKS.map(label => (
            <button
              key={label}
              type="button"
              className="unstyled-btn rec-quick-chip"
              onClick={() => recorderSessionStore.addBookmark(label)}
            >
              + {label}
            </button>
          ))}
        </div>
      )}
      {live && live.segments.length > 0 ? <Transcript segments={live.segments} mode={view} growing />
        : <p className="rec-live-hint">
            {live && !live.failure ? 'El texto aparece unos segundos después de cada frase.'
              : live?.failure ? null
                : wantsLive && engineReady ? null
                  : 'La clase se guarda cada pocos segundos, aunque West se cierre.'}
          </p>}
      {live?.failure && <p className="rec-alert" role="alert">{live.failure}</p>}
    </div>
  );
}
