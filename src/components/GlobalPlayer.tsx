import {isLibraryTrack, MUSIC_REPEAT_LABELS, nextRepeatMode} from '../lib/musicRadio';
import {type CSSProperties, memo, useEffect, useRef, useState} from 'react';
import {Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, Heart, ChevronUp, ChevronDown, Music, Shuffle, Repeat1, Repeat2, Headphones} from 'lucide-react';
import {useAppSlice, useAppSnapshot} from '../store/AppContext';
import {useMusicTransport} from '../lib/musicTransport';
import {useLiveAudioQuality} from '../lib/audioQualityState';
import {syncNativeMedia, subscribeNativeMediaButtons} from '../lib/nativeMedia';
import {extractYouTubeId} from '../lib/ytEngine';
import MusicTimeline from './music/MusicTimeline';
import SongArtwork from './music/SongArtwork';
import {isJunkUploaderArtist, isOfficialSquareCoverUrl, isUnknownArtist, resolveOfficialArtwork} from '../lib/trackMetadataEnrich';

const NativeMediaSync = memo(function NativeMediaSync({
  track,
  cover,
  playing,
  nativeDuration,
  canNext,
  canPrev,
}: {
  track: { id: string; title: string; artist: string } | undefined;
  cover: string;
  playing: boolean;
  nativeDuration: number;
  canNext: boolean;
  canPrev: boolean;
}) {
  const { musicProgress } = useAppSlice(['musicProgress']);
  const nativePosition = Math.floor(Math.max(0, Math.min(1, Number.isFinite(musicProgress) ? musicProgress : 0)) * nativeDuration);
  const lastNativeSyncRef = useRef<{ key: string; pos: number; at: number }>({ key: '', pos: -999, at: 0 });
  useEffect(() => {
    if (!track) {
      lastNativeSyncRef.current = { key: '', pos: -999, at: 0 };
      syncNativeMedia(null);
      return;
    }
    const metaKey = `${track.id}|${track.title}|${track.artist}|${cover}|${playing ? 1 : 0}|${Math.round(nativeDuration)}|${canNext ? 1 : 0}|${canPrev ? 1 : 0}`;
    const prev = lastNativeSyncRef.current;
    const now = performance.now();
    const posJumped = Math.abs(nativePosition - prev.pos) >= 4;
    // Windows SMTC interpolates timeline automatically while playing; avoid 1Hz IPC chatter unless metadata changes, user seeks, or 5s elapsed.
    if (prev.key === metaKey && !posJumped && now - prev.at < 5000) {
      return;
    }
    lastNativeSyncRef.current = { key: metaKey, pos: nativePosition, at: now };
    syncNativeMedia({
      title: track.title,
      artist: track.artist,
      album: 'West',
      playing,
      position: nativePosition,
      duration: nativeDuration,
      cover,
      canNext,
      canPrev,
    });
  }, [track?.id, track?.title, track?.artist, cover, playing, nativePosition, nativeDuration, canNext, canPrev]);
  return null;
});

export default memo(function GlobalPlayer({sidebarCollapsed: _collapsed}: {sidebarCollapsed: boolean}) {
  const a = useAppSlice(['tracks', 'currentTrackId', 'isPlayingMusic', 'toggleMusicPlayback', 'musicVolume', 'setMusicVolume', 'toggleTrackFavorite', 'shuffleMode', 'setShuffleMode', 'repeatMode', 'setRepeatMode', 'musicDuration', 'settings']);
  const transport = useMusicTransport();
  const snapshot = useAppSnapshot();
  const track = a.tracks.find(t => t.id === a.currentTrackId);
  const [inRoom, setInRoom] = useState(false);
  const [expanded, setExpanded] = useState(() => localStorage.getItem('owa_player_expanded') === '1');
  const previousVolume = useRef(a.musicVolume || .5);
  // Latest transport/toggle for the native button handler, which is registered
  // once and must not capture stale closures.
  const controls = useRef({toggle: a.toggleMusicPlayback, playing: a.isPlayingMusic, transport});
  controls.current = {toggle: a.toggleMusicPlayback, playing: a.isPlayingMusic, transport};
  useEffect(() => {
    let remove: (() => void) | undefined;
    let disposed = false;
    void subscribeNativeMediaButtons(button => {
      const current = controls.current;
      if (button === 'play') {
        if (!current.playing) current.toggle();
      } else if (button === 'pause') {
        if (current.playing) current.toggle();
      } else if (button === 'next') {
        current.transport.next();
      } else if (button === 'previous') {
        current.transport.previous();
      } else if (button === 'stop') {
        if (current.playing) current.toggle();
      }
    }).then(unlisten => { if (disposed) unlisten(); else remove = unlisten; });
    return () => { disposed = true; remove?.(); };
  }, []);
  // Native Windows flyout: title, artist, artwork, play/pause, back/forward.
  const rawCover = track?.coverImage || track?.coverUrl;
  const artworkTrackId = track?.id;
  const artworkTitle = track?.title;
  const artworkArtist = track?.artist;
  const artworkDuration = track?.duration;
  const artworkSource = track?.url;
  const artworkChosen = !!(track?.coverImage || track?.coverSource);
  const offline = a.settings.musicOffline;
  useEffect(() => {
    if (
      offline || artworkChosen || !artworkTrackId || !artworkTitle || !artworkArtist ||
      isUnknownArtist(artworkArtist) || isJunkUploaderArtist(artworkArtist) ||
      !artworkDuration || artworkDuration < 15 ||
      isOfficialSquareCoverUrl(rawCover) || (rawCover && /^(?:data:|blob:|file:|[a-z]:[\\/]|\\\\)/i.test(rawCover))
    ) return;
    const controller = new AbortController();
    void resolveOfficialArtwork(artworkTitle, artworkArtist, artworkDuration, controller.signal, artworkSource)
      .then(url => {
        if (!url || url === rawCover || controller.signal.aborted) return;
        const current = snapshot();
        const live = current.tracks.find(item => item.id === artworkTrackId);
        if (live && !live.coverImage && live.title === artworkTitle && live.artist === artworkArtist &&
          (live.coverImage || live.coverUrl) === rawCover) {
          void current.updateTrack(live.id, { coverUrl: url }, true);
        }
      });
    return () => controller.abort();
  }, [artworkTrackId, artworkTitle, artworkArtist, artworkDuration, artworkSource, artworkChosen, rawCover, offline, snapshot]);

  const ytCover = track?.source === 'youtube' && track.url ? extractYouTubeId(track.url) : null;
  const cover = track ? track.coverImage || track.coverUrl || (ytCover ? `https://i.ytimg.com/vi/${ytCover}/hqdefault.jpg` : '') : '';
  const nativeDuration = Math.max(0, a.musicDuration > 0 ? a.musicDuration : track?.duration || 0);
  const nativeNext = transport.hasNext;
  const nativePrev = transport.hasPrevious;
  useEffect(() => {
    const update = (event: Event) => setInRoom(!!(event as CustomEvent).detail);
    window.addEventListener('apheka:music-room-visible', update);
    return () => window.removeEventListener('apheka:music-room-visible', update);
  }, []);
  useEffect(() => { if (a.musicVolume > 0) previousVolume.current = a.musicVolume; }, [a.musicVolume]);
  const toggle = () => setExpanded(value => {
    localStorage.setItem('owa_player_expanded', value ? '0' : '1');
    return !value;
  });
  const openRoom = (lyrics = false) => {
    if (!track) return;
    sessionStorage.setItem('apheka_room_lyrics', String(lyrics));
    window.dispatchEvent(new CustomEvent('apheka:open-music-room', {detail: {lyrics}}));
  };
  const repeatLabel = MUSIC_REPEAT_LABELS[a.repeatMode];
  const visible = expanded && !inRoom;
  const liveQuality = useLiveAudioQuality();
  const activeQualityLabel = liveQuality && track && liveQuality.trackId === track.id ? liveQuality.qualityLabel : '';
  return <>
    <NativeMediaSync
      track={track ? { id: track.id, title: track.title, artist: track.artist } : undefined}
      cover={cover}
      playing={a.isPlayingMusic}
      nativeDuration={nativeDuration}
      canNext={nativeNext}
      canPrev={nativePrev}
    />
    {!inRoom && !expanded && <div className="player-reveal-zone"><button className="integrated-player-handle" aria-label={expanded ? 'Contraer reproductor' : 'Desplegar reproductor'} aria-expanded={expanded} aria-controls="apheka-bottom-player" data-open={expanded} data-playing={a.isPlayingMusic} onClick={toggle} title={expanded ? 'Contraer reproductor' : 'Desplegar reproductor'}>
      <span aria-hidden="true"/>{expanded ? <ChevronDown size={20} strokeWidth={1.6}/> : <ChevronUp size={20} strokeWidth={1.6}/>}<span aria-hidden="true"/>
    </button></div>}
    <section id="apheka-bottom-player" className="integrated-player" aria-label="Reproductor musical" aria-hidden={!visible} inert={!visible} data-expanded={visible}>
      <div className="integrated-player-main">
        <div className="integrated-player-identity">
          <button className="integrated-player-cover" aria-label="Abrir canción" title="Abrir portada" disabled={!track} onClick={() => openRoom()}>
            {track ? <SongArtwork track={track} size="fill" eager /> : <Music size={23}/>}
          </button>
          <div className="integrated-player-caption">
            <button className="integrated-player-name" disabled={!track} title={track ? track.title + ' · ' + track.artist : 'Elige una canción'} onClick={() => openRoom(true)}>
              <strong>{track?.title || 'Tu música'}</strong><span>{track?.artist || 'Elige una canción'}{activeQualityLabel ? ` · ${activeQualityLabel}` : ''}</span>
            </button>
            <button className="integrated-player-like" aria-label="Favorita" title={track?.isFavorite ? 'Quitar de favoritas' : 'Añadir a favoritas'} disabled={!track} aria-pressed={!!track?.isFavorite} onClick={() => track && a.toggleTrackFavorite(track.id)}><Heart size={16} fill={track?.isFavorite ? 'currentColor' : 'none'}/></button>
          </div>
        </div>
        <div className="integrated-player-center">
          <div className="integrated-player-transport">
            <button aria-label="Reproducción aleatoria" title="Reproducción aleatoria" disabled={!track} aria-pressed={a.shuffleMode} onClick={() => a.setShuffleMode(!a.shuffleMode)}><Shuffle size={17}/></button>
            <button aria-label="Canción anterior" title="Canción anterior" disabled={!transport.hasPrevious} onClick={transport.previous}><SkipBack size={19}/></button>
            <button className="integrated-play" aria-label={a.isPlayingMusic ? 'Pausar música' : 'Reproducir música'} title={a.isPlayingMusic ? 'Pausar' : 'Reproducir'} disabled={!track&&!a.tracks.some(isLibraryTrack)} onClick={a.toggleMusicPlayback}>{a.isPlayingMusic ? <Pause size={21} fill="currentColor"/> : <Play size={21} fill="currentColor"/>}</button>
            <button aria-label="Siguiente canción" title="Siguiente canción" disabled={!transport.hasNext} onClick={transport.next}><SkipForward size={19}/></button>
            <button type="button" aria-label="Repetición" aria-description={repeatLabel} data-repeat={a.repeatMode} title={repeatLabel} disabled={!track} aria-pressed={a.repeatMode !== 'none'} onClick={() => a.setRepeatMode(nextRepeatMode(a.repeatMode))}>
              {a.repeatMode === 'once' ? <Repeat1 size={17}/> : <Repeat2 size={17}/>}
              {a.repeatMode === 'one' && <sup aria-hidden="true">∞</sup>}
            </button>
          </div>
          <div className="integrated-player-seek"><MusicTimeline fallbackDuration={track?.duration || 0}/></div>
        </div>
        <div className="integrated-player-actions">
          <div className="integrated-player-volume">
            <button aria-label={a.musicVolume ? 'Silenciar música' : 'Activar sonido'} title={a.musicVolume ? 'Silenciar' : 'Activar sonido'} onClick={() => a.setMusicVolume(a.musicVolume ? 0 : previousVolume.current)}>{a.musicVolume ? <Volume2 size={18}/> : <VolumeX size={18}/>}</button>
            <input aria-label="Volumen musical" style={{'--range-fill': a.musicVolume * 100 + '%'} as CSSProperties} type="range" min="0" max="1" step=".01" value={a.musicVolume} onChange={e => a.setMusicVolume(Number(e.target.value))}/>
          </div>
          <button aria-label="Abrir sala de escucha" title="Abrir sala de escucha" disabled={!track} onClick={() => openRoom()}><Headphones size={18}/></button>
          <button className="integrated-player-collapse" aria-label="Contraer reproductor" title="Ocultar reproductor" aria-controls="apheka-bottom-player" onClick={toggle}><ChevronDown size={16} strokeWidth={1.6}/></button>
        </div>
      </div>
    </section>
  </>;
});
