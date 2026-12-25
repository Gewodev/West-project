import { useMemo } from 'react';
import { useAppSlice, type Track } from '../../../../store/AppContext';

const AUDIO_EXTENSION = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm|wma|mp4|aiff|ape)$/i;
const MAX_TRACKS = 12;
/** The steps go around these, like the queue of a short playlist. */
const STEP_TRACKS = 6;

/** What is playing, then what was heard, queued, most listened and saved, without repeats. */
export function useRecentMusic() {
  const { tracks, currentTrackId, isPlayingMusic, playTrack, toggleMusicPlayback, musicQueue, trackHistory, setNavigateTo } = useAppSlice([
    'tracks', 'currentTrackId', 'isPlayingMusic', 'playTrack', 'toggleMusicPlayback', 'musicQueue', 'trackHistory', 'setNavigateTo',
  ]);
  const byId = useMemo(() => new Map(tracks.map(track => [track.id, track])), [tracks]);

  const recent = useMemo(() => {
    const picked = new Map<string, Track>();
    const add = (track: Track | undefined) => {
      if (!track || picked.has(track.id) || picked.size >= MAX_TRACKS) return;
      picked.set(track.id, { ...track, title: String(track.title || '').replace(AUDIO_EXTENSION, '').trim() || 'Pista' });
    };
    let active = currentTrackId;
    if (!active) try { active = localStorage.getItem('owa_current_track_id'); } catch { /* No saved track. */ }
    add(byId.get(active || ''));
    trackHistory?.forEach(id => add(byId.get(id)));
    musicQueue?.forEach(id => add(byId.get(id)));
    if (picked.size < MAX_TRACKS) {
      tracks.filter(track => track.listenedTime > 0).sort((a, b) => b.listenedTime - a.listenedTime).slice(0, MAX_TRACKS * 2).forEach(add);
      tracks.filter(track => track.librarySaved !== false).slice(0, MAX_TRACKS * 2).forEach(add);
      tracks.slice(0, MAX_TRACKS * 2).forEach(add);
    }
    return [...picked.values()];
  }, [byId, tracks, currentTrackId, trackHistory, musicQueue]);

  const toggle = (track: Track) => {
    if (currentTrackId === track.id) toggleMusicPlayback();
    else playTrack(track.id);
  };

  /** Next follows the queue and previous follows the history. Without them, the recent tracks. */
  const step = (direction: 1 | -1) => {
    const shown = recent[0];
    if (!shown) return;
    const line = (direction > 0 ? musicQueue : trackHistory) || [];
    const at = line.indexOf(shown.id);
    const next = at >= 0 ? line[at + 1] : line.find(id => id !== shown.id);
    if (next && byId.has(next)) {
      playTrack(next);
      return;
    }
    const around = recent.slice(0, STEP_TRACKS);
    const neighbor = around[(direction + around.length) % around.length];
    if (neighbor) playTrack(neighbor.id);
  };

  return {
    recent,
    currentTrackId,
    isPlaying: (track: Track) => currentTrackId === track.id && isPlayingMusic,
    toggle,
    step,
    openMusic: () => setNavigateTo('musica'),
  };
}
