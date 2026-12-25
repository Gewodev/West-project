import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, HardDrive, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppSlice, type MusicNameChange, type Track } from '../../store/AppContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { duplicateGroups, type DuplicateGroup, type MissingFiles } from '../../lib/musicUpkeep';
import { canPlayOffline } from '../../lib/musicAvailability';
import { Button, IconButton, Ring } from '../ui/kit';
import SongArtwork from './SongArtwork';
import WindowedList from './WindowedList';
import { songLength } from './MusicSongRow';

export type UpkeepTask = 'names' | 'duplicates' | 'missing';

const TITLES: Record<UpkeepTask, string> = {
  names: 'Normalizar títulos y portadas',
  duplicates: 'Quitar duplicados',
  missing: 'Buscar archivos perdidos',
};

const songs = (count: number) => `${count.toLocaleString('es')} ${count === 1 ? 'canción' : 'canciones'}`;

/** Every tidy-up shows what it will touch, and nothing is removed without a yes. */
export default function MusicUpkeepDialog({ task, onClose }: { task: UpkeepTask; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  useDialogFocus(dialog, true, onClose);
  return createPortal(
    <div className="msc-sheet-back" onPointerDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div ref={dialog} className="msc-sheet" role="dialog" aria-modal="true" aria-label={TITLES[task]}>
        <header><h2>{TITLES[task]}</h2><IconButton label="Cerrar" variant="ghost" onClick={onClose}><X size={18} /></IconButton></header>
        {task === 'names' ? <Names onBusy={setBusy} onClose={onClose} /> : task === 'duplicates' ? <Duplicates onClose={onClose} /> : <Missing onClose={onClose} />}
      </div>
    </div>,
    document.body
  );
}

function Names({ onBusy, onClose }: { onBusy: (value: boolean) => void; onClose: () => void }) {
  const a = useAppSlice(['normalizeMusicFilenames', 'restoreMusicNames', 'settings', 'tracks']);
  const [state, setState] = useState<'ready' | 'working' | 'done' | 'failed'>('ready');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [changes, setChanges] = useState<MusicNameChange[]>([]);
  const [undoing, setUndoing] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const start = async () => {
    const control = new AbortController();
    stop.current = control;
    setState('working');
    onBusy(true);
    try {
      const found = await a.normalizeMusicFilenames({ signal: control.signal, onProgress: (done, total) => setProgress({ done, total }) });
      setChanges(found);
      setState('done');
    } catch {
      setState('failed');
    } finally {
      stop.current = null;
      onBusy(false);
    }
  };
  const undo = async (list: MusicNameChange[]) => {
    setUndoing(true);
    try {
      await a.restoreMusicNames(list);
      setChanges(now => now.filter(change => !list.includes(change)));
      if (list.length > 1) toast.success('Todo volvió a como estaba');
    } catch {
      toast.error('No se pudo deshacer. Inténtalo de nuevo.');
    } finally {
      setUndoing(false);
    }
  };

  if (a.settings.musicOffline) {
    return <Message text="Activa la conexión de la música para consultar los datos originales de cada canción." action={<Button onClick={onClose}>Cerrar</Button>} />;
  }
  if (state === 'ready') {
    return (
      <Message
        text={`West busca la grabación publicada de cada una de tus ${songs(a.tracks.length)} y pone su título, su artista y su portada originales. Lo que hayas puesto como portada a mano no se toca, y al terminar puedes deshacer cualquier cambio.`}
        action={<><Button onClick={onClose}>Ahora no</Button><Button variant="primary" autoFocus onClick={() => void start()}>Normalizar</Button></>}
      />
    );
  }
  if (state === 'failed') return <Message text="No se pudo completar. Tus canciones siguen como estaban." action={<Button variant="primary" onClick={() => void start()}>Reintentar</Button>} />;
  if (state === 'working') {
    const share = progress.total ? progress.done / progress.total : 0;
    return (
      <div className="msc-sheet-body msc-sheet-progress" role="status">
        <Ring value={share} size={92} stroke={7} label={`${Math.round(share * 100)} %`}><b>{Math.round(share * 100)}<small> %</small></b></Ring>
        <p>{progress.total ? `${progress.done.toLocaleString('es')} de ${songs(progress.total)}` : 'Leyendo tu biblioteca'}</p>
        <footer><Button onClick={() => stop.current?.abort()}>Detener</Button></footer>
      </div>
    );
  }
  if (!changes.length) return <Message done text="Todas tus canciones tienen ya su título, artista y portada." action={<Button variant="primary" onClick={onClose}>Listo</Button>} />;
  return (
    <div className="msc-sheet-body">
      <p className="msc-sheet-lead">{changes.length === 1 ? 'Cambió 1 canción' : `Cambiaron ${songs(changes.length)}`}</p>
      <div className="msc-sheet-scroll">
        <WindowedList items={changes} rowHeight={64} itemKey={change => change.id} label="Cambios">
          {change => {
            const named = change.before.title !== change.after.title || change.before.artist !== change.after.artist;
            return (
              <div className="msc-change">
                <SongArtwork track={{ ...change.after, source: 'local', url: '' }} size={46} />
                <div>
                  <strong>{change.after.title}</strong>
                  <small>{change.after.artist}</small>
                  <em>{named ? <>Antes: {change.before.title}{change.before.artist !== change.after.artist && `, ${change.before.artist || 'sin artista'}`}</> : 'Portada nueva'}</em>
                </div>
                <Button size="sm" variant="ghost" disabled={undoing} onClick={() => void undo([change])}>Deshacer</Button>
              </div>
            );
          }}
        </WindowedList>
      </div>
      <footer><Button disabled={undoing} onClick={() => void undo(changes)}>Deshacer todo</Button><Button variant="primary" onClick={onClose}>Listo</Button></footer>
    </div>
  );
}

function Duplicates({ onClose }: { onClose: () => void }) {
  const a = useAppSlice(['tracks', 'removeDuplicateTracks']);
  const [groups] = useState<DuplicateGroup[]>(() => duplicateGroups(a.tracks));
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const chosen = groups.filter(group => !skipped.has(group.keep.id));
  const copies = chosen.reduce((sum, group) => sum + group.drop.length, 0);
  if (!groups.length) return <Message done text="No hay canciones repetidas en tu biblioteca." action={<Button variant="primary" onClick={onClose}>Listo</Button>} />;
  return (
    <div className="msc-sheet-body">
      <p className="msc-sheet-lead">Se queda la mejor copia de cada canción, con sus favoritos, sus listas y sus reproducciones.</p>
      <div className="msc-sheet-scroll">
        <WindowedList items={groups} rowHeight={64} itemKey={group => group.keep.id} label="Canciones repetidas">
          {({ keep, drop }) => (
            <label className="msc-change">
              <SongArtwork track={keep} size={46} />
              <div>
                <strong>{keep.title}</strong>
                <small>{keep.artist}, {songLength(keep.duration)}</small>
                <em>{drop.length + 1} copias{canPlayOffline(keep) ? '; se queda la que suena sin conexión' : ''}</em>
              </div>
              <input type="checkbox" role="switch" aria-label={`Quitar las copias de ${keep.title}`} checked={!skipped.has(keep.id)} disabled={busy}
                onChange={event => { const next = new Set(skipped); if (event.target.checked) next.delete(keep.id); else next.add(keep.id); setSkipped(next); }} />
            </label>
          )}
        </WindowedList>
      </div>
      <footer>
        <Button disabled={busy} onClick={onClose}>Cancelar</Button>
        <Button variant="primary" disabled={busy || !copies} onClick={async () => {
          setBusy(true);
          try {
            const removed = await a.removeDuplicateTracks(chosen);
            toast.success(removed ? `${removed} ${removed === 1 ? 'copia quitada' : 'copias quitadas'}` : 'No se quitó ninguna copia');
            onClose();
          } catch {
            toast.error('No se pudieron quitar las copias.');
            setBusy(false);
          }
        }}>{busy ? 'Quitando…' : `Quitar ${copies} ${copies === 1 ? 'copia' : 'copias'}`}</Button>
      </footer>
    </div>
  );
}

function Missing({ onClose }: { onClose: () => void }) {
  const a = useAppSlice(['findMissingLocalFiles', 'removeTracks']);
  const [found, setFound] = useState<MissingFiles | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    a.findMissingLocalFiles().then(value => { if (live) setFound(value); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  if (failed) return <Message text="No se pudieron revisar tus archivos. No se quitó nada." action={<Button onClick={onClose}>Cerrar</Button>} />;
  if (!found) return <Message text="Revisando tus archivos…" />;
  const away = found.unreachable.length > 0 && (
    <p className="msc-sheet-note"><HardDrive size={16} />{songs(found.unreachable.length)} {found.unreachable.length === 1 ? 'está' : 'están'} en una carpeta o un disco que ahora no responde. No se tocan.</p>
  );
  if (!found.missing.length) return <Message done={!away} text={away ? '' : 'Todos tus archivos están en su sitio.'} extra={away} action={<Button variant="primary" onClick={onClose}>Listo</Button>} />;
  return (
    <div className="msc-sheet-body">
      <p className="msc-sheet-lead">El archivo de {found.missing.length === 1 ? 'esta canción ya no existe' : `estas ${songs(found.missing.length)} ya no existe`}.</p>
      {away}
      <div className="msc-sheet-scroll">
        <WindowedList items={found.missing} rowHeight={58} itemKey={track => track.id} label="Canciones sin archivo">
          {(track: Track) => (
            <div className="msc-change"><SongArtwork track={track} size={42} /><div><strong>{track.title}</strong><small>{track.artist}</small></div></div>
          )}
        </WindowedList>
      </div>
      <footer>
        <Button disabled={busy} onClick={onClose}>Conservar</Button>
        <Button variant="danger" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const removed = await a.removeTracks(found.missing.map(track => track.id));
            toast.success(`${songs(removed)} ${removed === 1 ? 'quitada' : 'quitadas'}`);
            onClose();
          } catch {
            toast.error('No se pudieron quitar.');
            setBusy(false);
          }
        }}>{busy ? 'Quitando…' : 'Quitar de la biblioteca'}</Button>
      </footer>
    </div>
  );
}

function Message({ text, extra, action, done }: { text: string; extra?: React.ReactNode; action?: React.ReactNode; done?: boolean }) {
  return (
    <div className="msc-sheet-body">
      {done && <span className="msc-sheet-ok"><Check size={26} strokeWidth={2.4} /></span>}
      {text && <p className="msc-sheet-text">{text}</p>}
      {extra}
      {action && <footer>{action}</footer>}
    </div>
  );
}
