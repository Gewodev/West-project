import { useEffect, useRef } from 'react';
import { useAppSlice } from '../../store/AppContext';
import { catalogDownloads, listenCatalogProgress } from '../../lib/catalogDownloads';
import { catalogTrack } from '../../lib/musicCatalog';
import { flushSync } from 'react-dom';

export default function CatalogDownloadBridge() {
  const a = useAppSlice(['hydrated', 'settings', 'addTrack', 'updateTrack', 'addNotification']);
  const latest = useRef(a);
  latest.current = a;
  const reportedErrors = useRef(new Set<string>());

  useEffect(() => {
    if (!a.hydrated) return;
    void catalogDownloads.attach(async (job, path) => {
      let id = '';
      flushSync(() => {
        id = latest.current.addTrack(catalogTrack(job.item));
      });
      await latest.current.updateTrack(
        id,
        { librarySaved: true, localAudioPath: path, audioFile: path.split(/[\\/]/).pop() },
        true
      );
      window.dispatchEvent(new CustomEvent('west:download-recorded', { detail: 1 }));
    }, a.settings.musicDownloadBudgetMB || 512);

    const stopWatch = catalogDownloads.subscribe(() => {
      for (const job of catalogDownloads.snapshot()) {
        if (job.status === 'error') {
          if (!reportedErrors.current.has(job.id)) {
            reportedErrors.current.add(job.id);
            latest.current.addNotification(
              `Error al descargar "${job.item.title}": ${job.error || 'No se pudo completar la descarga.'}`,
              'error'
            );
          }
        } else if (job.status === 'queued' || job.status === 'done') {
          reportedErrors.current.delete(job.id);
        }
      }
    });

    let disposed = false;
    let stop: undefined | (() => void);
    void listenCatalogProgress().then(unlisten => {
      if (disposed) unlisten();
      else stop = unlisten;
    });
    return () => {
      disposed = true;
      stopWatch();
      stop?.();
    };
  }, [a.hydrated]);

  useEffect(() => catalogDownloads.setBudget(a.settings.musicDownloadBudgetMB || 512), [a.settings.musicDownloadBudgetMB]);
  return null;
}
