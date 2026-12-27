import { Check, Download, X } from 'lucide-react';
import { classTranscription, isDesktop, type TranscriptionState, type VoiceModelId } from '../../lib/classTranscription';
import { Button, IconButton, Switch } from '../ui/kit';
import type { RecorderPrefs } from './prefs';

const LOCAL_MODELS: { id: VoiceModelId; name: string; detail: string }[] = [
  { id: 'equilibrado', name: 'Equilibrado', detail: 'Rápido y muy preciso en tu equipo.' },
  { id: 'maximo', name: 'Máxima precisión', detail: 'Para clases con mucho eco o ruido. Tarda unas tres veces más.' },
];

export const megabytes = (bytes: number) => bytes >= 1e9
  ? `${(bytes / 1e9).toLocaleString('es', { maximumFractionDigits: 1 })} GB`
  : `${Math.round(bytes / 1e6)} MB`;

export function EnginePanel({ state, prefs, setPrefs, onOpenSettings }: {
  state: TranscriptionState;
  prefs: RecorderPrefs;
  setPrefs: (patch: Partial<RecorderPrefs>) => void;
  onOpenSettings?: () => void;
}) {
  if (!isDesktop()) return <p className="rec-pop-note">La transcripción funciona en West de escritorio.</p>;
  return (
    <>
      <h3>Transcripción</h3>
      <p className="rec-pop-note">Lista al momento sin descargar modelos, o sin internet en tu equipo.</p>
      <div className="rec-models" role="radiogroup" aria-label="Precisión de la transcripción">
        <div className="rec-model" data-selected={state.model === 'instant' || undefined}>
          <button type="button" role="radio" aria-checked={state.model === 'instant'} className="unstyled-btn rec-plain" onClick={() => classTranscription.setModel('instant')}>
            <strong>Instantáneo (sin descargas){state.model === 'instant' && <Check size={13} />}</strong>
            <span>Usa la IA de West para transcribir al terminar cada clase.</span>
            <small>Listo · 0 MB · Recomendado</small>
          </button>
        </div>
        <div className="rec-models-divider">Opcional: sin internet en este equipo</div>
        {LOCAL_MODELS.map(({ id, name, detail }) => {
          const info = state.engine?.models.find(model => model.id === id);
          const preparing = state.preparing?.model === id ? state.preparing : null;
          return (
            <div key={id} className="rec-model" data-selected={state.model === id || undefined}>
              <button type="button" role="radio" aria-checked={state.model === id} className="unstyled-btn rec-plain" onClick={() => classTranscription.setModel(id)}>
                <strong>{name}{state.model === id && <Check size={13} />}</strong>
                <span>{detail}</span>
                <small>
                  {preparing ? `Preparando… ${Math.round((preparing.doneBytes / Math.max(1, preparing.totalBytes)) * 100)} %`
                    : info?.ready ? `Listo · ${megabytes(info.bytes)}`
                      : info ? `Se descarga una sola vez · ${megabytes(info.pendingBytes)}` : 'Comprobando…'}
                </small>
              </button>
              {preparing ? <IconButton label="Cancelar la descarga" size={28} onClick={classTranscription.cancelPreparation}><X size={14} /></IconButton>
                : info?.ready ? state.model !== id && <Button size="sm" variant="ghost" onClick={() => void classTranscription.remove(id)}>Quitar</Button>
                  : info && <IconButton label={`Preparar ${name}`} size={28} onClick={() => void classTranscription.prepare(id)}><Download size={14} /></IconButton>}
              {preparing && <progress max={preparing.totalBytes || 1} value={preparing.doneBytes} aria-label={`Descarga de ${name}`} />}
            </div>
          );
        })}
      </div>
      {state.failure && !state.failure.clipId && <p className="rec-alert" role="alert">{state.failure.message}</p>}
      <label className="rec-option">
        <span>Ver el texto mientras grabo</span>
        <Switch label="Ver el texto mientras grabo" checked={prefs.live} onChange={live => setPrefs({ live })} />
      </label>
      <label className="rec-option">
        <span>Transcribir al terminar</span>
        <Switch label="Transcribir al terminar" checked={prefs.auto} onChange={auto => setPrefs({ auto })} />
      </label>
      {Boolean(state.engine?.oldEngineBytes) && (
        <div className="rec-option">
          <span>El motor anterior ocupa {megabytes(state.engine!.oldEngineBytes)}</span>
          <Button size="sm" onClick={() => void classTranscription.remove()}>Liberar espacio</Button>
        </div>
      )}
      {onOpenSettings && <Button size="sm" variant="ghost" onClick={onOpenSettings}>Más ajustes</Button>}
    </>
  );
}
