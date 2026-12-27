import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AudioLines, FileUp, Loader2, Mic, Search, Settings2, Trash2, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatClock, type CaptureMode } from '../../lib/audioRecorderEngine';
import { classTranscription, isDesktop } from '../../lib/classTranscription';
import { usePluginsStore } from '../../lib/pluginsStore';
import { recorderSessionStore } from '../../lib/recorderSessionStore';
import { addClipBookmark, deleteVoiceClip, hasTranscript, type VoiceClipMeta } from '../../lib/voiceClipStore';
import { useAppSlice } from '../../store/AppContext';
import { Button, IconButton, Ring, Segmented } from '../ui/kit';
import VoiceActionAgentModal from '../ui/VoiceActionAgentModal';
import WestSelect from '../ui/WestSelect';
import { ClipView } from './ClipView';
import { EnginePanel } from './EnginePanel';
import { LiveView, statusOf } from './LiveView';
import { Popover } from './Popover';
import { useRecorderPrefs } from './prefs';
import { useClipPlayer } from './useClipPlayer';
import { importAudio, useClipSearch, useVoiceClips } from './useVoiceClips';
import './recorder.css';

const MODES: { value: CaptureMode; label: string; hint: string }[] = [
  { value: 'aula', label: 'Aula', hint: 'Para clases presenciales. Sube la voz del profesor aunque esté lejos.' },
  { value: 'nota', label: 'Mi voz', hint: 'Para notas de voz y exposiciones. Quita el ruido de fondo y el eco.' },
  { value: 'online', label: 'En línea', hint: 'Graba el sonido del equipo y tu micrófono. Al elegir la pantalla, activa «Compartir audio».' },
];

function dayOf(iso: string): string {
  const date = new Date(iso);
  const midnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(date)) / 86_400_000);
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Ayer';
  return date.toLocaleDateString('es', { day: 'numeric', month: 'long', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}

const useStore = <T,>(store: { subscribe: (fn: () => void) => () => void; snapshot: () => T }) => useSyncExternalStore(store.subscribe, store.snapshot);

export function GrabadoraStudio({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const { addNote, settings } = useAppSlice(['addNote', 'settings']);
  const { getPluginConfig } = usePluginsStore();
  const config = getPluginConfig('plugin_grabadora');
  const maxHours = Math.max(1, Math.min(12, Number(config.maxHours) || 6));
  const session = useStore(recorderSessionStore);
  const transcription = useStore(classTranscription);
  const [prefs, setPrefs] = useRecorderPrefs();
  const { clips, failed, retry } = useVoiceClips();
  const [query, setQuery] = useState('');
  const found = useClipSearch(clips, query);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** While recording, the class in progress is what is shown unless another one is chosen. */
  const [showLive, setShowLive] = useState(true);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deleting, setDeleting] = useState<VoiceClipMeta | null>(null);
  const [agent, setAgent] = useState<{ mode: 'audio_analysis' | 'quick_order'; text: string; title?: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const selected = clips?.find(clip => clip.id === selectedId) ?? clips?.[0] ?? null;
  const busy = session.recording || session.starting || session.saving || session.reconnecting;
  const live = busy && showLive;
  const player = useClipPlayer(live ? null : selected);
  const engineReady = transcription.model === 'instant'
    || Boolean(transcription.engine?.models.find(model => model.id === transcription.model)?.ready);
  const enginePillText = transcription.model === 'instant'
    ? 'Transcripción instantánea · 0 MB'
    : engineReady
      ? 'En tu equipo · Listo'
      : 'Motor local por preparar';

  useEffect(() => {
    recorderSessionStore.setStudioMounted(true);
    void classTranscription.refresh().catch(() => {});
    return () => recorderSessionStore.setStudioMounted(false);
  }, []);
  useEffect(() => { if (session.recentClipId) setSelectedId(session.recentClipId); }, [session.recentClipId]);

  const refreshDevices = useCallback(() => {
    void navigator.mediaDevices?.enumerateDevices()
      .then(all => setDevices(all.filter(device => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications')))
      .catch(() => {});
  }, []);
  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices, session.recording]);

  const start = useCallback(() => {
    setShowLive(true);
    void recorderSessionStore.startRecording({
      mode: prefs.mode, live: prefs.live, auto: prefs.auto, maxHours, timeFormat: settings.timeFormat,
      deviceId: devices.some(device => device.deviceId === prefs.deviceId) ? prefs.deviceId : undefined,
    });
  }, [prefs, maxHours, settings.timeFormat, devices]);

  const shortcut = config.enableShortcut !== false;
  const keys = useRef({ start, player, selected, live });
  keys.current = { start, player, selected, live };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (event.defaultPrevented || target?.closest('[role="dialog"], dialog')) return;
      const now = keys.current;
      const key = event.key.toLowerCase();
      if (shortcut && event.ctrlKey && event.shiftKey && key === 'f') {
        event.preventDefault();
        const current = recorderSessionStore.snapshot();
        if (current.recording || current.reconnecting) recorderSessionStore.stopAndSave();
        else now.start();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (key === ' ' && target?.closest('button, a')) return;
      if (key === 'm' && recorderSessionStore.snapshot().recording) recorderSessionStore.addBookmark();
      else if (now.live || !now.selected) return;
      else if (key === ' ') now.player.toggle();
      else if (key === 'arrowleft') now.player.seek(now.player.time() - 5);
      else if (key === 'arrowright') now.player.seek(now.player.time() + 5);
      else if (key === 'b' && !event.repeat) void addClipBookmark(now.selected.id, Math.floor(now.player.time())).catch(() => toast.error('No se pudo guardar la marca.'));
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

  useEffect(() => {
    if (deleting) dialog.current?.showModal();
    else dialog.current?.close();
  }, [deleting]);
  const remove = async () => {
    if (!deleting) return;
    try {
      await deleteVoiceClip(deleting.id);
      setDeleting(null);
    } catch {
      toast.error('No se pudo eliminar la grabación.');
    }
  };

  const pick = async (chosen: File | undefined) => {
    if (!chosen) return;
    setImporting(true);
    try {
      setSelectedId(await importAudio(chosen));
      setShowLive(false);
    } catch {
      toast.error('West no puede abrir ese archivo de audio.');
    } finally {
      setImporting(false);
    }
  };

  const groups = useMemo(() => {
    const result: { day: string; clips: VoiceClipMeta[] }[] = [];
    for (const clip of found ?? clips ?? []) {
      const day = dayOf(clip.createdAt);
      const last = result[result.length - 1];
      if (last?.day === day) last.clips.push(clip);
      else result.push({ day, clips: [clip] });
    }
    return result;
  }, [found, clips]);

  return (
    <div className="rec" data-grabadora-studio="" data-view={live ? 'live' : 'clip'}>
      <aside className="rec-side">
        <header className="rec-side-head">
          <h1>Grabadora</h1>
          <IconButton label="Orden rápida: dicta tareas, eventos o notas" variant="ghost" disabled={busy} onClick={() => setAgent({ mode: 'quick_order', text: '' })}><Zap size={16} /></IconButton>
          <IconButton label="Añadir un audio que ya tienes" variant="ghost" disabled={importing} onClick={() => file.current?.click()}>
            {importing ? <Loader2 size={16} className="spin" /> : <FileUp size={16} />}
          </IconButton>
          <input ref={file} type="file" accept="audio/*,video/*" hidden onChange={event => { void pick(event.target.files?.[0]); event.target.value = ''; }} />
          <Popover label="Ajustes de transcripción" className="rec-engine" trigger={props => <IconButton label="Ajustes de transcripción" variant="ghost" {...props}><Settings2 size={16} /></IconButton>}>
            {close => <EnginePanel state={transcription} prefs={prefs} setPrefs={setPrefs} onOpenSettings={onOpenSettings && (() => { close(); onOpenSettings(); })} />}
          </Popover>
        </header>

        <section className="west-recorder-capture" aria-label="Grabar">
          {busy ? (
            <button type="button" className="unstyled-btn rec-plain rec-now" aria-pressed={live} onClick={() => setShowLive(true)}>
              <i aria-hidden="true" data-paused={session.paused || undefined} />
              <span>{statusOf(session)}</span>
              <time>{formatClock(session.elapsedSec)}</time>
            </button>
          ) : (
            <>
              <button type="button" className="unstyled-btn rec-plain rec-start" disabled={session.savePending} onClick={start} title={shortcut ? 'Empezar a grabar (Ctrl+Mayús+F)' : 'Empezar a grabar'}>
                <span aria-hidden="true"><Mic size={20} /></span>Empezar a grabar
              </button>
              <Segmented label="Qué vas a grabar" block size="sm" value={prefs.mode} onChange={mode => setPrefs({ mode })} options={MODES} />
              <p>{MODES.find(mode => mode.value === prefs.mode)!.hint}</p>
              {isDesktop() && (
                <Popover label="Cambiar motor de transcripción" className="rec-engine" trigger={props => (
                  <button type="button" className="unstyled-btn rec-engine-pill" {...props}>
                    <i aria-hidden="true" data-ready={engineReady || undefined} />
                    <span>{enginePillText}</span>
                  </button>
                )}>
                  {close => <EnginePanel state={transcription} prefs={prefs} setPrefs={setPrefs} onOpenSettings={onOpenSettings && (() => { close(); onOpenSettings(); })} />}
                </Popover>
              )}
              {devices.length > 1 && (
                <WestSelect compact ariaLabel="Micrófono" value={devices.some(device => device.deviceId === prefs.deviceId) ? prefs.deviceId : 'default'}
                  onChange={deviceId => setPrefs({ deviceId })}
                  options={[{ value: 'default', label: 'Micrófono del sistema' }, ...devices.map((device, index) => ({ value: device.deviceId, label: device.label || `Micrófono ${index + 1}` }))]} />
              )}
            </>
          )}
          {session.savePending && (
            <div className="rec-alert" role="alert"><span>La última grabación aún no se guardó.</span>
              <Button size="sm" variant="primary" onClick={() => void recorderSessionStore.retrySave()}>Guardar ahora</Button></div>
          )}
        </section>

        {(clips?.length ?? 0) > 0 && (
          <label className="rec-search">
            <Search size={14} />
            <input type="search" className="unstyled-input" value={query} placeholder="Buscar en tus clases" aria-label="Buscar en tus clases" onChange={event => setQuery(event.target.value)} />
          </label>
        )}
        {failed && (
          <div className="rec-alert" role="alert"><span>No se pudo abrir el historial de Grabadora. Tus audios guardados se conservan.</span>
            <Button size="sm" onClick={retry}>Reintentar</Button></div>
        )}
        <nav className="rec-list" aria-label="Grabaciones">
          {groups.map(group => (
            <section key={group.day}>
              <h2>{group.day}</h2>
              {group.clips.map(clip => {
                const working = transcription.active?.clipId === clip.id ? transcription.active : null;
                return (
                  <div key={clip.id} className="rec-row" data-active={(!live && selected?.id === clip.id) || undefined}>
                    <button type="button" className="unstyled-btn rec-plain" aria-current={(!live && selected?.id === clip.id) || undefined}
                      onClick={() => { setSelectedId(clip.id); setShowLive(false); }}>
                      <strong>{clip.title}</strong>
                      <span>{new Date(clip.createdAt).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: settings.timeFormat === '12h' })} · {formatClock(clip.durationSec)}
                        {transcription.queue.includes(clip.id) ? ' · En cola' : hasTranscript(clip) && !working ? ' · Con texto' : ''}</span>
                    </button>
                    {working ? <Ring size={18} stroke={2.5} value={working.untilSec / Math.max(1, clip.durationSec)} label="Transcribiendo" />
                      : <IconButton label={`Eliminar ${clip.title}`} variant="ghost" size={26} onClick={() => setDeleting(clip)}><Trash2 size={13} /></IconButton>}
                  </div>
                );
              })}
            </section>
          ))}
          {query.trim() && found?.length === 0 && <p>Ninguna grabación tiene «{query.trim()}».</p>}
        </nav>
      </aside>

      <main className="rec-main">
        {live ? <LiveView session={session} view={prefs.view} engineReady={engineReady} wantsLive={prefs.live} />
          : selected ? (
            <ClipView key={selected.id} clip={selected} player={player} transcription={transcription} view={prefs.view} onView={view => setPrefs({ view })}
              onAddNote={note => {
                addNote({ ...note, course: 'General', courseColor: '#ec4899', isPinned: false, tags: ['grabadora', 'transcripcion'] });
                toast.success('Transcripción enviada a Notas');
              }}
              onCreateWithAi={text => setAgent({ mode: 'audio_analysis', text, title: selected.title })} onDelete={() => setDeleting(selected)} />
          ) : clips && !failed && (
            <div className="rec-empty">
              <AudioLines size={30} />
              <h2>Graba tu primera clase</h2>
              <p>West guarda el audio cada pocos segundos{isDesktop() ? ' y lo transcribe al instante sin descargar nada' : ''}. Puedes seguir usando el resto de la app mientras graba.</p>
              <Button size="lg" variant="primary" disabled={session.savePending} onClick={start}><Mic size={16} />Grabar ahora</Button>
            </div>
          )}
      </main>

      <dialog ref={dialog} className="rec-dialog" aria-label="Confirmar eliminación de grabación" onClose={() => setDeleting(null)}
        onClick={event => { if (event.target === event.currentTarget) setDeleting(null); }}>
        {deleting && (
          <div>
            <h2>¿Eliminar «{deleting.title}»?</h2>
            <p>Se borran el audio{hasTranscript(deleting) ? ', el texto' : ''} y las marcas. No se puede deshacer.</p>
            <footer>
              <Button autoFocus onClick={() => setDeleting(null)}>Conservar</Button>
              <Button variant="danger" onClick={() => void remove()}>Sí, eliminar</Button>
            </footer>
          </div>
        )}
      </dialog>
      {agent && <VoiceActionAgentModal mode={agent.mode} initialTranscript={agent.text} sourceTitle={agent.title} onClose={() => setAgent(null)} />}
    </div>
  );
}
