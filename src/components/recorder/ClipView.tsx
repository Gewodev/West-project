import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark, Check, ChevronDown, ChevronUp, Copy, Download, FileAudio, FileText, Loader2, MoreHorizontal, NotebookPen, Pause, Play,
  RotateCcw, RotateCw, Search, Sparkles, Subtitles, Trash2, WandSparkles, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  exportTranscriptSrt, formatClock, groupIntoBlocks, retimeEditedText, type AudioBookmark, type TranscriptBlock, type TranscriptSegment,
} from '../../lib/audioRecorderEngine';
import { classTranscription, exportAudio, isDesktop, type TranscriptionState } from '../../lib/classTranscription';
import {
  addClipBookmark, hasTranscript, loadVoiceClipAudio, loadVoiceTranscript, patchVoiceClip, saveVoiceTranscript, type VoiceClipMeta,
} from '../../lib/voiceClipStore';
import { Button, IconButton, Segmented } from '../ui/kit';
import { megabytes } from './EnginePanel';
import { Popover } from './Popover';
import { Transcript, type TranscriptMode } from './Transcript';
import { PLAYBACK_RATES, type ClipPlayer } from './useClipPlayer';
import { PlayerWaveform } from './Waveform';

const fileName = (title: string) => title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Grabación';

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Paragraphs of the transcript, each with its time. */
const paragraphs = (segments: readonly TranscriptSegment[]) => groupIntoBlocks(segments).map(block => ({
  time: formatClock(block.startSec),
  text: segments.slice(block.first, block.first + block.count).map(segment => segment.text).join(' '),
}));

function Clock({ player }: { player: ClipPlayer }) {
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const show = (sec: number) => {
      const clock = formatClock(sec);
      if (text.current && text.current.textContent !== clock) text.current.textContent = clock;
    };
    show(player.time());
    return player.subscribe(show);
  }, [player]);
  return <span className="rec-times"><span ref={text}>00:00</span> / {formatClock(player.durationSec)}</span>;
}

function Bookmarks({ clip, player }: { clip: VoiceClipMeta; player: ClipPlayer }) {
  const bookmarks = clip.bookmarks ?? [];
  if (bookmarks.length === 0) return null;
  const save = (next: AudioBookmark[]) => void patchVoiceClip(clip.id, { bookmarks: next }).catch(() => toast.error('No se pudo guardar la marca.'));
  return (
    <ul className="rec-marks" aria-label="Marcas">
      {bookmarks.map(bookmark => (
        <li key={bookmark.id}>
          <button type="button" className="unstyled-btn rec-plain rec-time" onClick={() => player.seek(bookmark.sec, true)}>{formatClock(bookmark.sec)}</button>
          <input defaultValue={bookmark.label} aria-label={`Nombre de la marca en ${formatClock(bookmark.sec)}`} size={Math.max(6, bookmark.label.length)}
            onBlur={event => {
              const label = event.target.value.trim();
              if (!label) event.target.value = bookmark.label;
              else if (label !== bookmark.label) save(bookmarks.map(item => (item.id === bookmark.id ? { ...item, label } : item)));
            }}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
          <IconButton label={`Quitar ${bookmark.label}`} variant="ghost" size={22} onClick={() => save(bookmarks.filter(item => item.id !== bookmark.id))}><X size={12} /></IconButton>
        </li>
      ))}
    </ul>
  );
}

export function ClipView({ clip, player, transcription, view, onView, onAddNote, onCreateWithAi, onDelete }: {
  clip: VoiceClipMeta;
  player: ClipPlayer;
  transcription: TranscriptionState;
  view: TranscriptMode;
  onView: (view: TranscriptMode) => void;
  onAddNote: (note: { title: string; subtitle: string; content: string }) => void;
  onCreateWithAi: (text: string) => void;
  onDelete: () => void;
}) {
  const [saved, setSaved] = useState<TranscriptSegment[] | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [match, setMatch] = useState(0);
  const [matches, setMatches] = useState(0);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  const working = transcription.active?.clipId === clip.id ? transcription.active : null;
  const queued = transcription.queue.includes(clip.id);
  const failure = transcription.failure?.clipId === clip.id ? transcription.failure.message : null;
  const summary = clip.transcript?.updatedAt;
  const clipRef = useRef(clip);
  clipRef.current = clip;
  useEffect(() => {
    let current = true;
    void loadVoiceTranscript(clipRef.current)
      .then(segments => { if (current) setSaved(segments); })
      .catch(() => { if (current) setSaved([]); });
    return () => { current = false; };
  }, [clip.id, summary]);

  // While it is transcribed again, the text that was there stays until the new one has something.
  const growing = Boolean(working && working.segments.length > 0);
  const segments = growing ? working!.segments : saved ?? [];
  const incomplete = !working && !queued && clip.transcript?.complete === false;
  const engine = transcription.engine?.models.find(model => model.id === transcription.model);

  const saveBlock = useCallback((block: TranscriptBlock, text: string) => {
    if (!saved) return;
    const edited = retimeEditedText(saved.slice(block.first, block.first + block.count), text);
    if (edited.length === 0) return;
    const next = [...saved.slice(0, block.first), ...edited, ...saved.slice(block.first + block.count)];
    setSaved(next);
    const { transcript, durationSec } = clipRef.current;
    void saveVoiceTranscript(clipRef.current.id, next, {
      untilSec: transcript?.untilSec ?? durationSec, complete: transcript?.complete ?? true, engine: transcript?.engine ?? 'corregido',
    }).catch(() => toast.error('No se pudo guardar la corrección.'));
  }, [saved]);

  const copy = () => {
    const text = paragraphs(segments).map(item => (view === 'flow' ? item.text : `[${item.time}] ${item.text}`)).join('\n\n');
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => toast.error('No se pudo copiar el texto.'));
  };

  const sendToNotes = () => {
    const marks = clip.bookmarks?.length
      ? `<h3>Marcas</h3><ul>${clip.bookmarks.map(item => `<li><strong>${formatClock(item.sec)}</strong> ${escapeHtml(item.label)}</li>`).join('')}</ul>` : '';
    onAddNote({
      title: clip.title,
      subtitle: `Grabación de ${formatClock(clip.durationSec)}`,
      content: `<h2>${escapeHtml(clip.title)}</h2>${marks}${paragraphs(segments).map(item => `<p><strong>${item.time}</strong> ${escapeHtml(item.text)}</p>`).join('')}`,
    });
  };

  const saveAudio = async (extension: 'm4a' | 'wav' | 'original') => {
    setExporting(true);
    try {
      const audio = await loadVoiceClipAudio(clip.id);
      if (!audio) throw new Error('No se encontró el audio.');
      if (extension === 'original') {
        const kind = audio.type.match(/audio\/(webm|ogg|mp4|mpeg|wav|x-m4a)/)?.[1] ?? 'webm';
        download(audio, `${fileName(clip.title)}.${{ mp4: 'm4a', 'x-m4a': 'm4a', mpeg: 'mp3' }[kind] ?? kind}`);
        return;
      }
      const { save } = await import('@tauri-apps/plugin-dialog');
      const path = await save({ defaultPath: `${fileName(clip.title)}.${extension}`, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
      if (!path) return;
      await exportAudio(audio, path);
      toast.success('Audio guardado');
    } catch (error) {
      toast.error(typeof error === 'string' ? error : 'No se pudo guardar el audio.');
    } finally {
      setExporting(false);
    }
  };

  const addMark = () => void addClipBookmark(clip.id, Math.floor(player.time())).catch(() => toast.error('No se pudo guardar la marca.'));

  return (
    <article className="rec-clip" data-clip-id={clip.id}>
      <header className="rec-clip-head">
        <div>
          <input key={clip.id + clip.title} className="rec-title" defaultValue={clip.title} aria-label="Título de la grabación"
            onBlur={event => {
              const title = event.target.value.trim();
              if (!title) event.target.value = clip.title;
              else if (title !== clip.title) void patchVoiceClip(clip.id, { title }).catch(() => toast.error('No se pudo cambiar el nombre.'));
            }}
            onKeyDown={event => {
              if (event.key === 'Escape') event.currentTarget.value = clip.title;
              if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
            }} />
          <p>{new Date(clip.createdAt).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}
            {clip.transcript?.words ? ` · ${clip.transcript.words.toLocaleString('es')} palabras` : ''}</p>
        </div>
        <div className="rec-actions">
          {segments.length > 0 && !working && <Button onClick={sendToNotes}><NotebookPen size={15} />A Notas</Button>}
          {segments.length > 0 && !working && (
            <Button variant="tinted" onClick={() => onCreateWithAi(segments.map(segment => segment.text).join('\n'))} title="Crear tareas, eventos o apuntes a partir de esta grabación">
              <Sparkles size={15} />Resumir y crear con IA
            </Button>
          )}
          <Popover label="Más acciones" className="rec-menu"
            trigger={props => <IconButton label="Más acciones" {...props}>{exporting ? <Loader2 size={16} className="spin" /> : <MoreHorizontal size={16} />}</IconButton>}>
            {close => {
              const item = (icon: React.ReactNode, text: string, run: () => void, danger = false) => (
                <button type="button" className="unstyled-btn w-menu-item" data-tone={danger ? 'danger' : undefined} onClick={() => { close(); run(); }}>{icon}<span>{text}</span></button>
              );
              return (
                <>
                  {isDesktop() && item(<FileAudio size={15} />, 'Guardar audio para el teléfono (M4A)', () => void saveAudio('m4a'))}
                  {isDesktop() && item(<FileAudio size={15} />, 'Guardar audio sin compresión (WAV)', () => void saveAudio('wav'))}
                  {item(<Download size={15} />, 'Guardar audio original', () => void saveAudio('original'))}
                  {segments.length > 0 && item(<FileText size={15} />, 'Guardar texto (TXT)', () =>
                    download(new Blob([paragraphs(segments).map(p => `[${p.time}] ${p.text}`).join('\r\n\r\n')], { type: 'text/plain;charset=utf-8' }), `${fileName(clip.title)}.txt`))}
                  {segments.length > 0 && item(<Subtitles size={15} />, 'Guardar subtítulos (SRT)', () =>
                    download(new Blob([exportTranscriptSrt(segments)], { type: 'text/plain;charset=utf-8' }), `${fileName(clip.title)}.srt`))}
                  {isDesktop() && hasTranscript(clip) && !working && !queued && item(<RotateCcw size={15} />, 'Transcribir de nuevo', () => classTranscription.transcribe(clip.id))}
                  <div className="w-menu-sep" />
                  {item(<Trash2 size={15} />, 'Eliminar grabación', onDelete, true)}
                </>
              );
            }}
          </Popover>
        </div>
      </header>

      {player.status === 'failed'
        ? <p className="rec-alert" role="alert">No se pudo abrir el audio de esta grabación. El texto y las marcas se conservan.</p>
        : (
          <section className="rec-player" aria-label="Reproductor">
            <PlayerWaveform peaks={clip.waveformPeaks ?? []} bookmarks={clip.bookmarks ?? []} player={player} onBookmark={bookmark => player.seek(bookmark.sec, true)} />
            <div className="rec-player-row">
              <Clock player={player} />
              <div>
                <IconButton label="Retroceder 10 segundos" variant="ghost" onClick={() => player.seek(player.time() - 10)}><RotateCcw size={17} /></IconButton>
                <IconButton label={player.playing ? 'Pausar' : 'Reproducir'} variant="ink" size={46} disabled={player.status !== 'ready'} onClick={player.toggle}>
                  {player.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="rec-play-icon" />}
                </IconButton>
                <IconButton label="Avanzar 10 segundos" variant="ghost" onClick={() => player.seek(player.time() + 10)}><RotateCw size={17} /></IconButton>
              </div>
              <div>
                <IconButton label="Marcar este momento (B)" variant="ghost" onClick={addMark}><Bookmark size={16} /></IconButton>
                <Button size="sm" className="rec-rate" title="Velocidad de reproducción" aria-label={`Velocidad ${player.rate}`}
                  onClick={() => player.setRate(PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(player.rate) + 1) % PLAYBACK_RATES.length])}>
                  {player.rate.toLocaleString('es')}×
                </Button>
              </div>
            </div>
            <Bookmarks clip={clip} player={player} />
          </section>
        )}

      {(working || queued) && (
        <div className="rec-progress" role="status">
          <span>
            {queued ? 'En cola: empieza cuando termine la anterior.'
              : transcription.preparing ? `Preparando el motor por única vez · ${megabytes(transcription.preparing.doneBytes)} de ${megabytes(transcription.preparing.totalBytes)}`
                : working!.untilSec > 0 ? `Transcribiendo · ${formatClock(working!.untilSec)} de ${formatClock(clip.durationSec)}` : 'Abriendo la grabación…'}
          </span>
          <Button size="sm" variant="ghost" onClick={() => classTranscription.cancel(clip.id)}>Cancelar</Button>
          {!queued && <progress max={1} value={transcription.preparing
            ? transcription.preparing.doneBytes / Math.max(1, transcription.preparing.totalBytes)
            : working!.untilSec / Math.max(1, clip.durationSec)} aria-label="Avance de la transcripción" />}
        </div>
      )}
      {failure && (
        <div className="rec-alert" role="alert"><span>{failure}</span>
          <Button size="sm" onClick={() => classTranscription.transcribe(clip.id)}>Reintentar</Button></div>
      )}
      {incomplete && !failure && (
        <div className="rec-alert"><span>El texto llega hasta {formatClock(clip.transcript!.untilSec)}.</span>
          <Button size="sm" onClick={() => classTranscription.transcribe(clip.id)}>Continuar</Button></div>
      )}

      {segments.length > 0 ? (
        <>
          <div className="rec-toolbar">
            <Segmented label="Forma del texto" size="sm" value={view} onChange={onView}
              options={[{ value: 'timestamps', label: 'Por tiempos' }, { value: 'flow', label: 'Corrido' }]} />
            <span />
            {searching ? (
              <label className="rec-search" data-inline="">
                <Search size={14} />
                <input autoFocus type="search" className="unstyled-input" value={query} placeholder="Buscar en el texto" aria-label="Buscar en el texto"
                  onChange={event => { setQuery(event.target.value); setMatch(0); }}
                  onKeyDown={event => {
                    if (event.key === 'Enter') setMatch(value => value + (event.shiftKey ? -1 : 1));
                    else if (event.key === 'Escape') { setSearching(false); setQuery(''); } else return;
                    event.preventDefault();
                  }} />
                {query.trim() && <small>{matches === 0 ? 'Sin resultados' : `${(((match % matches) + matches) % matches) + 1} de ${matches}`}</small>}
                <IconButton label="Resultado anterior" variant="ghost" size={24} disabled={matches === 0} onClick={() => setMatch(value => value - 1)}><ChevronUp size={14} /></IconButton>
                <IconButton label="Resultado siguiente" variant="ghost" size={24} disabled={matches === 0} onClick={() => setMatch(value => value + 1)}><ChevronDown size={14} /></IconButton>
                <IconButton label="Cerrar búsqueda" variant="ghost" size={24} onClick={() => { setSearching(false); setQuery(''); }}><X size={14} /></IconButton>
              </label>
            ) : <IconButton label="Buscar en el texto" variant="ghost" onClick={() => setSearching(true)}><Search size={15} /></IconButton>}
            <IconButton label="Copiar texto" variant="ghost" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}</IconButton>
          </div>
          <Transcript segments={segments} mode={view} player={player} growing={growing} query={query} match={match} onMatches={setMatches}
            onSave={working || queued ? undefined : saveBlock} />
        </>
      ) : saved !== null && !working && !queued && !failure && (
        <div className="rec-empty">
          <h2>Convierte esta grabación en texto</h2>
          <p>{!isDesktop() ? 'La transcripción funciona en West de escritorio.'
            : transcription.model === 'instant'
              ? 'Transcripción rápida en español, lista al momento y sin descargar nada.'
              : `Se hace en tu equipo, sin internet ni cuentas.${engine && !engine.ready ? ` La primera vez se descarga el motor (${megabytes(engine.pendingBytes)}).` : ''}`}</p>
          {isDesktop() && (
            <Button size="lg" variant="primary" onClick={() => classTranscription.transcribe(clip.id)}>
              <WandSparkles size={16} />{transcription.model === 'instant' ? 'Transcribir ahora' : 'Transcribir'}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
