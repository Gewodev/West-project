import { useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useAppSlice, useAppSnapshot, type DownloadItem } from '../../store/AppContext';
import { onDownloadProgress, onDownloadComplete, onDownloadFile, startDownload, getDownloadPath } from '../../lib/musicApi';
import { youtubeLink } from '../../lib/mediaSource';
import { extractYouTubeId } from '../../lib/ytEngine';
import { findPublicYouTubeCopy } from '../../lib/youtubePlayback';
import { extractArtistAndTitleFromYouTube } from '../../lib/trackMetadataEnrich';
import { cleanMusicDisplayText } from '../../lib/textSanitize';
import toast from 'react-hot-toast';

const unavailableSource = /(?:video (?:is )?(?:unavailable|private|removed)|private video|this video has been removed)/i;

export default function MediaDownloadBridge() {
  const snapshot = useAppSnapshot();
  const { hydrated, downloadQueue } = useAppSlice(['hydrated', 'downloadQueue']);
  const [listening, setListening] = useState<'waiting' | 'ready' | 'failed'>('waiting');
  const started = useRef<string | null>(null);
  const retried = useRef(new Set<string>());
  const recordedFiles = useRef(new Set<string>());
  const recordedDownloads = useRef(new Set<string>());
  const retrySearch = useRef<AbortController | null>(null);

  const start = async (job: DownloadItem, url = job.url) => {
    const state = snapshot();
    const base = state.downloadPath || await getDownloadPath();
    const folder = job.subfolder?.replace(/[<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim();
    const separator = base.includes('\\') ? '\\' : '/';
    const path = folder ? `${base.replace(/[\\/]+$/, '')}${separator}${folder}` : base;
    if (!snapshot().downloadQueue.some(item => item.id === job.id && item.status === 'downloading')) return;
    await startDownload(url, job.id, path, job.format || 'mp3', state.settings.includeCover !== false,
      state.settings.audioQuality || '3', job.videoQuality || '1080');
  };

  useEffect(() => {
    if (!isTauri()) { setListening('failed'); return; }
    let disposed = false;
    const listeners = [
      onDownloadProgress(({ downloadId, progress }) => snapshot().updateDownloadProgress(downloadId, progress)),
      onDownloadFile(data => {
        const state = snapshot();
        const job = state.downloadQueue.find(item => item.id === data.downloadId && item.status === 'downloading');
        if (data.type !== 'completed' || !job) return;
        state.recordDownloadFile(job.id, data.file);
        const fileKey = `${job.id}|${data.file}`;
        if (!recordedFiles.current.has(fileKey)) {
          recordedFiles.current.add(fileKey);
          recordedDownloads.current.add(job.id);
          window.dispatchEvent(new CustomEvent('west:download-recorded', { detail: 1 }));
        }
        if (job.format === 'mp4') return;
        const existing = state.tracks.find(track => track.url === job.url || track.localAudioPath === data.file);
        if (existing) void state.updateTrack(existing.id, { localAudioPath: data.file, librarySaved: true }, true);
        else {
          const parsed = extractArtistAndTitleFromYouTube(job.title, job.artist);
          state.addTrack({
            title: cleanMusicDisplayText(parsed.title) || 'Sin título',
            artist: cleanMusicDisplayText(parsed.artist) || 'Artista desconocido',
            duration: job.duration || 0,
            source: youtubeLink(job.url) ? 'youtube' : 'local', url: youtubeLink(job.url) ? job.url : data.file,
            localAudioPath: data.file, coverUrl: job.thumbnail, isFavorite: false, listenedTime: 0,
          });
        }
      }),
      onDownloadComplete(data => {
        const state = snapshot();
        const job = state.downloadQueue.find(item => item.id === data.downloadId && item.status === 'downloading');
        if (!job) return;
        const finish = () => {
          const current = snapshot();
          if (!current.downloadQueue.some(item => item.id === job.id && item.status === 'downloading')) return;
          current.updateDownloadStatus(job.id, data.success ? 'completed' : 'error', data.errorMessage);
          if (data.success) {
            if (!recordedDownloads.current.has(job.id)) {
              recordedDownloads.current.add(job.id);
              window.dispatchEvent(new CustomEvent('west:download-recorded', { detail: 1 }));
            }
            if (!current.downloadQueue.some(item => item.id !== job.id && item.status === 'queued')) {
              toast.success('Descarga completada');
            }
          } else {
            const msg = data.errorMessage || 'No se pudo completar la descarga.';
            current.addNotification(`Error al descargar "${job.title}": ${msg}`, 'error');
          }
        };
        if (data.success || job.type !== 'video' || job.outputFile || !youtubeLink(job.url) ||
          !unavailableSource.test(data.errorMessage || '') || retried.current.has(job.id)) {
          finish();
          return;
        }
        const original = extractYouTubeId(job.url);
        if (!original || !job.title || !job.artist) { finish(); return; }
        retried.current.add(job.id);
        const controller = new AbortController();
        retrySearch.current?.abort();
        retrySearch.current = controller;
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6500)]);
        void findPublicYouTubeCopy(job, new Set([original]), signal).then(async copy => {
          if (disposed || controller.signal.aborted) return;
          if (!copy) { finish(); return; }
          await start(job, `https://www.youtube.com/watch?v=${copy.id}`);
        }).catch(() => { if (!disposed) finish(); }).finally(() => {
          if (retrySearch.current === controller) retrySearch.current = null;
        });
      }),
    ];
    void Promise.all(listeners).then(() => { if (!disposed) setListening('ready'); })
      .catch(() => { if (!disposed) setListening('failed'); });
    return () => {
      disposed = true;
      retrySearch.current?.abort();
      for (const listener of listeners) void listener.then(stop => stop()).catch(() => {});
    };
  }, [snapshot]);

  useEffect(() => {
    if (!hydrated || listening === 'waiting') return;
    const active = downloadQueue.find(job => job.status === 'downloading');
    if (active) {
      if (started.current !== active.id) {
        started.current = active.id;
        retried.current.clear();
        void start(active).catch(error => {
          const state = snapshot();
          if (state.downloadQueue.some(job => job.id === active.id && job.status === 'downloading')) {
            const msg = String(error).slice(0, 300);
            state.updateDownloadStatus(active.id, 'error', msg);
            state.addNotification(`Error al descargar "${active.title}": ${msg.slice(0, 180)}`, 'error');
          }
        });
      }
      return;
    }
    started.current = null;
    const job = downloadQueue.find(item => item.status === 'queued');
    if (!job) return;
    const state = snapshot();
    if (listening === 'failed') {
      state.updateDownloadStatus(job.id, 'error', isTauri()
        ? 'No se pudo conectar con el motor de descargas.'
        : 'Disponible en West de escritorio.');
      return;
    }
    state.updateDownloadStatus(job.id, 'downloading');
  }, [hydrated, listening, downloadQueue, snapshot]);
  return null;
}
