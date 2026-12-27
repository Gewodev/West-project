import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CircleCheck, Download, Loader2 } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import toast from 'react-hot-toast';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { downloadedIds, missingJobs, offlineMusic, videoLink, type OfflineSong } from '../../lib/offlineMusic';
import { Button, Ring } from '../ui/kit';

function mergeUniqueSongs(primary: OfflineSong[], secondary: OfflineSong[]): OfflineSong[] {
  const seen = new Set<string>();
  const out: OfflineSong[] = [];
  for (const song of [...primary, ...secondary]) {
    if (song.id.length !== 11 || seen.has(song.id)) continue;
    seen.add(song.id);
    out.push(song);
  }
  return out;
}

/**
 * Keeps a whole collection on this computer. While it is on, songs that join
 * the collection are downloaded too. Turning it off keeps the files already saved.
 */
export default function OfflineButton({
  collection,
  name,
  songs,
  label = 'Descargar esto',
  doneLabel = 'Descargado',
  onPrepareSongs,
  partial = false,
  className,
}: {
  collection: string;
  name: string;
  songs: OfflineSong[];
  label?: string;
  doneLabel?: string;
  onPrepareSongs?: () => Promise<OfflineSong[]>;
  /** When true, `songs` may be only the first page so existing kept songs are merged, not replaced. */
  partial?: boolean;
  className?: string;
}) {
  const a = useAppSlice(['tracks', 'downloadQueue', 'downloadPath', 'setDownloadPathCtx', 'addToDownloadQueue', 'removeFromDownloadQueue', 'settings']);
  const snapshot = useAppSnapshot();
  const kept = useSyncExternalStore(offlineMusic.subscribe, () => offlineMusic.get(collection));
  const [preparing, setPreparing] = useState(false);
  const wanted = useMemo(() => {
    const base = songs.filter(song => song.id.length === 11);
    const saved = (kept?.songs ?? []).filter(song => song.id.length === 11);
    if (!base.length) return saved;
    return partial && saved.length ? mergeUniqueSongs(base, saved) : base;
  }, [songs, kept?.songs, partial]);
  const have = useMemo(() => downloadedIds(a.tracks), [a.tracks]);
  const done = wanted.filter(song => have.has(song.id)).length;

  const queueMissing = (target: OfflineSong[]) => {
    const state = snapshot();
    for (const job of missingJobs(target, name, state.tracks, state.downloadQueue)) state.addToDownloadQueue(job);
  };

  // New songs in a kept collection download on their own, once per visit.
  const signature = songs.filter(song => song.id.length === 11).map(song => song.id).join();
  useEffect(() => {
    if (!kept || !songs.length || !isTauri() || a.settings.musicOffline) return;
    const valid = songs.filter(song => song.id.length === 11);
    if (!valid.length) return;
    const merged = partial && kept.songs?.length ? mergeUniqueSongs(valid, kept.songs) : valid;
    offlineMusic.keep(collection, name, merged);
    const failed = new Set(snapshot().downloadQueue.filter(job => job.status === 'error').map(job => job.url));
    const state = snapshot();
    for (const job of missingJobs(merged, name, state.tracks, state.downloadQueue)) {
      if (!failed.has(job.url)) state.addToDownloadQueue(job);
    }
  }, [collection, signature, !!kept, a.settings.musicOffline, partial]);

  const toggle = async () => {
    if (preparing) return;
    if (kept && wanted.length && done < wanted.length && !a.downloadQueue.some(job => job.status === 'queued' || job.status === 'downloading')) {
      queueMissing(wanted);
      return;
    }
    if (kept) {
      offlineMusic.forget(collection);
      const links = new Set(wanted.map(song => videoLink(song.id)));
      for (const job of snapshot().downloadQueue) {
        if (job.status === 'queued' && links.has(job.url)) a.removeFromDownloadQueue(job.id);
      }
      toast('Ya no se descargará. Lo que bajaste se queda en tu carpeta.');
      return;
    }
    if (!isTauri()) { toast('Disponible en West para escritorio.'); return; }
    if (!a.downloadPath) {
      const folder = await open({ directory: true, multiple: false, title: 'Carpeta para tu música sin conexión' }).catch(() => null);
      if (typeof folder !== 'string') return;
      a.setDownloadPathCtx(folder);
    }
    let resolved = wanted;
    if (onPrepareSongs) {
      setPreparing(true);
      try {
        resolved = (await onPrepareSongs()).filter(song => song.id.length === 11);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : `No se pudo leer «${name}».`);
        return;
      } finally {
        setPreparing(false);
      }
    }
    if (!resolved.length) {
      toast(`«${name}» no tiene canciones descargables.`);
      return;
    }
    offlineMusic.keep(collection, name, resolved);
    const haveNow = downloadedIds(snapshot().tracks);
    const missing = resolved.filter(song => !haveNow.has(song.id)).length;
    if (missing) toast.success(`Descargando ${missing} ${missing === 1 ? 'canción' : 'canciones'} de «${name}».`);
    else toast.success(`«${name}» ya está descargada.`);
    queueMissing(resolved);
  };

  if (!wanted.length && !onPrepareSongs && !kept) return null;
  const complete = !!kept && wanted.length > 0 && done >= wanted.length;
  return (
    <Button
      className={className}
      variant={kept ? 'tinted' : 'plain'}
      size="sm"
      disabled={preparing}
      aria-pressed={!!kept}
      title={kept ? `«${name}» guardada sin conexión. Pulsa para dejar de descargar.` : `Descargar «${name}» para escuchar sin conexión`}
      onClick={() => void toggle()}
    >
      {preparing ? <Loader2 size={14} className="spin" /> : !kept ? <Download size={14} /> : complete ? <CircleCheck size={14} /> : <Ring value={done / Math.max(1, wanted.length)} size={14} stroke={2.5} />}
      {preparing ? 'Preparando…' : !kept ? label : complete ? doneLabel : `${done} de ${wanted.length}`}
    </Button>
  );
}
