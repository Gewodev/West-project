import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { CircleCheck, Download } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import toast from 'react-hot-toast';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { downloadedIds, missingJobs, offlineMusic, videoLink, type OfflineSong } from '../../lib/offlineMusic';
import { Button, Ring } from '../ui/kit';

/**
 * Keeps a whole collection on this computer. While it is on, songs that join
 * the collection are downloaded too. Turning it off keeps the files already saved.
 */
export default function OfflineButton({ collection, name, songs }: { collection: string; name: string; songs: OfflineSong[] }) {
  const a = useAppSlice(['tracks', 'downloadQueue', 'downloadPath', 'setDownloadPathCtx', 'addToDownloadQueue', 'removeFromDownloadQueue', 'settings']);
  const snapshot = useAppSnapshot();
  const kept = useSyncExternalStore(offlineMusic.subscribe, () => offlineMusic.get(collection));
  const wanted = useMemo(() => songs.filter(song => song.id.length === 11), [songs]);
  const have = useMemo(() => downloadedIds(a.tracks), [a.tracks]);
  const done = wanted.filter(song => have.has(song.id)).length;

  const queueMissing = () => {
    const state = snapshot();
    for (const job of missingJobs(wanted, name, state.tracks, state.downloadQueue)) state.addToDownloadQueue(job);
  };

  // New songs in a kept collection download on their own, once per visit.
  const signature = wanted.map(song => song.id).join();
  useEffect(() => {
    if (!kept || !wanted.length || !isTauri() || a.settings.musicOffline) return;
    offlineMusic.keep(collection, name, wanted);
    const failed = new Set(snapshot().downloadQueue.filter(job => job.status === 'error').map(job => job.url));
    const state = snapshot();
    for (const job of missingJobs(wanted, name, state.tracks, state.downloadQueue)) {
      if (!failed.has(job.url)) state.addToDownloadQueue(job);
    }
  }, [collection, signature, !!kept, a.settings.musicOffline]);

  const toggle = async () => {
    if (kept && done < wanted.length && !a.downloadQueue.some(job => job.status === 'queued' || job.status === 'downloading')) {
      queueMissing();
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
    offlineMusic.keep(collection, name, wanted);
    const missing = wanted.length - done;
    if (missing) toast.success(`Descargando ${missing} ${missing === 1 ? 'canción' : 'canciones'} para escuchar sin conexión.`);
    queueMissing();
  };

  if (!wanted.length) return null;
  const complete = !!kept && done >= wanted.length;
  return (
    <Button
      variant={kept ? 'tinted' : 'plain'}
      size="sm"
      aria-pressed={!!kept}
      title={kept ? 'Disponible sin conexión. Pulsa para dejar de descargar.' : 'Descargar todo para escuchar sin conexión'}
      onClick={() => void toggle()}
    >
      {!kept ? <Download size={14} /> : complete ? <CircleCheck size={14} /> : <Ring value={done / wanted.length} size={14} stroke={2.5} />}
      {!kept ? 'Sin conexión' : complete ? 'Disponible sin conexión' : `${done} de ${wanted.length}`}
    </Button>
  );
}
