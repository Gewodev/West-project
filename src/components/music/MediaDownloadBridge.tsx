import { useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useAppSlice, useAppSnapshot, type DownloadItem } from '../../store/AppContext';
import { onDownloadProgress, onDownloadComplete, onDownloadFile, startDownload, getDownloadPath } from '../../lib/musicApi';
import { youtubeLink } from '../../lib/mediaSource';
import { extractYouTubeId } from '../../lib/ytEngine';
import { findPublicYouTubeCopy } from '../../lib/youtubePlayback';
import { extractArtistAndTitleFromYouTube, getCachedOfficialArtwork, resolveOfficialArtwork } from '../../lib/trackMetadataEnrich';
import { offlineCover } from '../../lib/offlineCover';
import { missingJobs, offlineMusic, trackVideoId } from '../../lib/offlineMusic';
import { loadLyrics } from '../../lib/lyrics';
import { translateLyricsLines, translationSwitch } from '../../lib/lyricsTranslate';
import { cleanMusicDisplayText } from '../../lib/textSanitize';
import toast from 'react-hot-toast';

/** Two at a time: quicker for whole collections without tripping YouTube's limits. */
const PARALLEL = 2;
const unavailableSource = /(?:video (?:is )?(?:unavailable|private|removed)|private video|this video has been removed)/i;

export default function MediaDownloadBridge() {
  const snapshot = useAppSnapshot();
  const { hydrated, downloadQueue, settings } = useAppSlice(['hydrated', 'downloadQueue', 'settings']);
  const [listening, setListening] = useState<'waiting' | 'ready' | 'failed'>('waiting');
  const started = useRef(new Set<string>());
  const resumed = useRef(false);
  const warned = useRef(false);
  const extras = useRef(Promise.resolve());
  const retried = useRef(new Set<string>());
  const recordedFiles = useRef(new Set<string>());
  const recordedDownloads = useRef(new Set<string>());
  const retrySearch = useRef(new Set<AbortController>());

  // Cover and lyrics are saved next to the audio, one song after another, so they show offline too.
  const keepExtras = (trackId: string, videoId: string, thumbnail = '') => {
    extras.current = extras.current.then(async () => {
      await new Promise(done => setTimeout(done, 500));
      const track = snapshot().tracks.find(item => item.id === trackId);
      if (!track || snapshot().settings.musicOffline) return;
      const signal = AbortSignal.timeout(25000);
      if (!track.coverImage) {
        const art = getCachedOfficialArtwork(track.title, track.artist, track.duration, track.url) ||
          await resolveOfficialArtwork(track.title, track.artist, track.duration, signal).catch(() => null);
        const picture = await offlineCover(art || thumbnail, signal);
        if (picture) await snapshot().updateTrack(trackId, { coverImage: picture }, true);
      }
      const lyrics = await loadLyrics(track.title, track.artist, track.duration, true, signal, false, trackId, videoId);
      if (!lyrics || lyrics.instrumental || !translationSwitch.isOn()) return;
      const lines = lyrics.lines.length ? lyrics.lines.map(line => (line.text || '').trim()) : (lyrics.plain || '').split(/\r?\n/);
      const saved = localStorage.getItem('west_lyrics_translate_lang_v1');
      await translateLyricsLines(trackId, lines, saved === 'es' || saved === 'en' ? saved : 'auto', signal);
    }).catch(() => {});
  };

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
        const videoId = youtubeLink(job.url) ? extractYouTubeId(job.url) || '' : '';
        const existing = state.tracks.find(track => track.url === job.url || track.localAudioPath === data.file ||
          (!!videoId && trackVideoId(track) === videoId));
        let trackId = existing?.id;
        if (existing) void state.updateTrack(existing.id, { localAudioPath: data.file, librarySaved: true }, true);
        else {
          const parsed = job.offline ? { title: job.title, artist: job.artist } : extractArtistAndTitleFromYouTube(job.title, job.artist);
          trackId = state.addTrack({
            title: cleanMusicDisplayText(parsed.title) || 'Sin título',
            artist: cleanMusicDisplayText(parsed.artist) || 'Artista desconocido',
            duration: job.duration || 0,
            source: youtubeLink(job.url) ? 'youtube' : 'local', url: youtubeLink(job.url) ? job.url : data.file,
            localAudioPath: data.file, coverUrl: job.thumbnail, isFavorite: false, listenedTime: 0,
            ...(videoId ? { catalogId: `ytm:${videoId}` } : {}),
          });
        }
        if (job.offline && trackId) keepExtras(trackId, videoId, job.thumbnail);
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
            // A big collection must not bury the person in notices: the list keeps every failure.
            if (!job.offline) current.addNotification(`Error al descargar "${job.title}": ${msg}`, 'error');
            else if (!warned.current) {
              warned.current = true;
              current.addNotification(`Alguna canción sin conexión no se pudo descargar. Revísala en Descargas: ${msg}`, 'error');
            }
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
        retrySearch.current.add(controller);
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6500)]);
        void findPublicYouTubeCopy(job, new Set([original]), signal).then(async copy => {
          if (disposed || controller.signal.aborted) return;
          if (!copy) { finish(); return; }
          await start(job, `https://www.youtube.com/watch?v=${copy.id}`);
        }).catch(() => { if (!disposed) finish(); }).finally(() => {
          retrySearch.current.delete(controller);
        });
      }),
    ];
    void Promise.all(listeners).then(() => { if (!disposed) setListening('ready'); })
      .catch(() => { if (!disposed) setListening('failed'); });
    return () => {
      disposed = true;
      for (const controller of retrySearch.current) controller.abort();
      for (const listener of listeners) void listener.then(stop => stop()).catch(() => {});
    };
  }, [snapshot]);

  useEffect(() => {
    if (!hydrated || listening === 'waiting') return;
    const active = downloadQueue.filter(job => job.status === 'downloading');
    for (const id of started.current) {
      if (active.some(job => job.id === id)) continue;
      started.current.delete(id);
      retried.current.delete(id);
    }
    for (const job of active) {
      if (started.current.has(job.id)) continue;
      started.current.add(job.id);
      void start(job).catch(error => {
        const state = snapshot();
        if (!state.downloadQueue.some(item => item.id === job.id && item.status === 'downloading')) return;
        const msg = String(error).slice(0, 300);
        state.updateDownloadStatus(job.id, 'error', msg);
        if (!job.offline) state.addNotification(`Error al descargar "${job.title}": ${msg.slice(0, 180)}`, 'error');
      });
    }
    if (active.length >= PARALLEL) return;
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

  // The queue is not saved, so kept collections pick up where they left off when West opens.
  useEffect(() => {
    if (!hydrated || listening !== 'ready' || resumed.current || settings.musicOffline) return;
    const state = snapshot();
    if (!state.downloadPath) return;
    resumed.current = true;
    const queue = [...state.downloadQueue];
    for (const collection of offlineMusic.all()) {
      for (const job of missingJobs(collection.songs, collection.name, state.tracks, queue)) {
        state.addToDownloadQueue(job);
        queue.push({ ...job, id: '', progress: 0, status: 'queued', completedItems: 0 });
      }
    }
  }, [hydrated, listening, settings.musicOffline, snapshot]);
  return null;
}
