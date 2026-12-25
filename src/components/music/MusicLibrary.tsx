import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowUpDown, Copy, FileSearch, FolderOpen, LayoutGrid, List, MoreHorizontal, Music, Play, Search, Shuffle, SlidersHorizontal, Upload, User, WandSparkles, X } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { isTauri } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import { useAppSlice, type Track } from '../../store/AppContext';
import { useLocalDay } from '../../hooks/useLocalDay';
import { dailyMusicOrder } from '../../lib/dailyMusicOrder';
import { canPlayOffline, canPlayTrack } from '../../lib/musicAvailability';
import { isLibraryTrack, libraryRadioOrder, recordRecentMusicPlay, sequentialContextOrder } from '../../lib/musicRadio';
import { musicText } from '../../lib/musicSearch';
import { allArtists } from '../../lib/recordingMatch';
import { IconButton } from '../ui/kit';
import { MusicSelect, useMenu, type MusicOption } from './MusicMenu';
import MusicSongRow, { listLength } from './MusicSongRow';
import MusicTrackDialog from './MusicTrackDialog';
import MusicUpkeepDialog, { type UpkeepTask } from './MusicUpkeepDialog';
import WindowedList from './WindowedList';

type MusicSortMode = 'recent' | 'title' | 'artist' | 'duration' | 'daily';
type MusicViewMode = 'list' | 'grid';
import OfflineButton from './OfflineButton';
import { Cover } from './MusicPlaylists';
import { offlineSongsOf } from '../../lib/offlineMusic';

export default function MusicLibrary({ workspaceId = 'default',favoritesOnly=false }: {
    workspaceId?: string;favoritesOnly?:boolean;
}) {
    const storageKey = 'apheka_music_library_' + workspaceId+(favoritesOnly?'_favorites':'');
    const libraryDay=useLocalDay();
    const [saved] = useState(() => { try {
        return JSON.parse(sessionStorage.getItem(storageKey) || '{}');
    }
    catch {
        return {};
    } });
    const a = useAppSlice(['tracks', 'playTrack', 'currentTrackId', 'isPlayingMusic', 'toggleMusicPlayback', 'toggleTrackFavorite','setQueueSource','repeatMode','setRepeatMode','setShuffleMode','shuffleMode','setMusicQueue','queueSource','musicQueue','trackHistory','playCounts','settings', 'importLocalZeroCopy', 'hydrated','resetMusicCycle']),
      [query, setQuery] = useState<string>(typeof saved.query === 'string' ? saved.query : ''),
      [filter, setFilter] = useState<string>(['all', 'favorites', 'offline', 'online'].includes(saved.filter) ? saved.filter : 'all'),
      [artist, setArtist] = useState<string>(typeof saved.artist === 'string' ? musicText(saved.artist) : ''),
      [sortMode, setSortMode] = useState<MusicSortMode>(
        ['title', 'artist', 'duration', 'daily'].includes(saved.sortMode) || (saved.sortMode === 'recent' && saved.sortVersion === 2)
          ? saved.sortMode : 'daily'
      ),
      [viewMode, setViewMode] = useState<MusicViewMode>(
        saved.viewMode === 'list' || saved.viewMode === 'grid'
          ? saved.viewMode
          : saved.grid ? 'grid' : 'list'
      ),
      [selected, setSelected] = useState<Track | null>(null),
      [task, setTask] = useState<UpkeepTask | null>(null),
      menu = useMenu();
    useEffect(() => { sessionStorage.setItem(storageKey, JSON.stringify({ query, filter, artist, sortMode, sortVersion: 2, viewMode, grid: viewMode === 'grid' })); }, [query, filter, artist, sortMode, viewMode, storageKey]);

    const baseLibrary = useMemo(() => a.tracks.filter(t => isLibraryTrack(t) && (!favoritesOnly || t.isFavorite)), [a.tracks, favoritesOnly]);

    // "KAROL G, Nicki Minaj" counts for both, under one spelling.
    const artistCounts = useMemo(() => {
      const counts = new Map<string, { name: string; count: number }>();
      for (const track of baseLibrary) {
        for (const name of (track.artist || '').split(/\s*[,;]\s*/)) {
          const key = musicText(name);
          if (!key) continue;
          const entry = counts.get(key);
          if (entry) entry.count++;
          else counts.set(key, { name: name.trim(), count: 1 });
        }
      }
      return [...counts].sort((x, y) => x[1].name.localeCompare(y[1].name, 'es', { sensitivity: 'base' }));
    }, [baseLibrary]);

    const scoped = useMemo(() => {
      const filtered = baseLibrary.filter(t =>
        (filter !== 'favorites' || t.isFavorite) &&
        (filter !== 'offline' || canPlayOffline(t)) &&
        (filter !== 'online' || !canPlayOffline(t)) &&
        (!artist || allArtists(t.artist || '').includes(artist) || musicText(t.artist || '') === artist || (t.artist || '').split(/[,;]/).some(name => musicText(name) === artist))
      );
      if (sortMode === 'daily') return dailyMusicOrder(filtered, libraryDay);
      const list = filtered.slice();
      if (sortMode === 'title') list.sort((x, y) => (x.title || '').localeCompare(y.title || '', 'es', { sensitivity: 'base' }));
      else if (sortMode === 'artist') list.sort((x, y) => (x.artist || '').localeCompare(y.artist || '', 'es', { sensitivity: 'base' }) || (x.title || '').localeCompare(y.title || '', 'es', { sensitivity: 'base' }));
      else if (sortMode === 'duration') list.sort((x, y) => (y.duration || 0) - (x.duration || 0));
      else list.reverse(); // recent added first
      return list;
    }, [baseLibrary, filter, artist, sortMode, libraryDay]);

    const tracks = useMemo(() => {
      // Accents and word order do not matter: "karol tusa" finds "Tusa, KAROL G".
      const words = musicText(query).split(' ').filter(Boolean);
      if (!words.length) return scoped;
      return scoped.filter(t => { const text = musicText(`${t.title} ${t.artist}`); return words.every(word => text.includes(word)); });
    }, [scoped, query]);

    const offlineSongs = useMemo(() => favoritesOnly ? offlineSongsOf(baseLibrary) : [], [baseLibrary, favoritesOnly]);
    const hasActiveFilters = filter !== 'all' || !!artist || !!query.trim();
    const clearAllFilters = () => { setQuery(''); setFilter('all'); setArtist(''); };
    const scopeName=(favoritesOnly?'Favoritas':'Mis canciones')+(hasActiveFilters?' · Filtradas':'');

    const importFiles = async (folder = false) => {
        if (!isTauri()) {
            toast('Importa tus archivos desde West de escritorio.');
            return;
        }
        try {
            const paths = await open(folder ? { directory: true, multiple: false, title: 'Carpeta de música' } : { multiple: true, title: 'Importar canciones', filters: [{ name: 'Audio', extensions: ['mp3', 'flac', 'm4a', 'wav', 'ogg', 'opus', 'aac'] }] });
            if (!paths)
                return;
            const count = await a.importLocalZeroCopy(Array.isArray(paths) ? paths : [paths], folder);
            if (count) toast.success(count === 1 ? '1 canción añadida' : `${count} canciones añadidas`);
            else toast(folder ? 'No hay canciones nuevas en esa carpeta.' : 'Esas canciones ya estaban en tu biblioteca.');
        }
        catch {
            toast.error('No se pudo importar. Tus canciones actuales siguen disponibles.');
        }
    };

    const startPlayback = (startTrack: Track | null, shuffled = a.shuffleMode) => {
        if (startTrack?.source === 'spotify' && !startTrack.localAudioPath) { a.playTrack(startTrack.id, true); return; }
        const eligible = tracks.filter(track => canPlayTrack(track, a.settings.musicOffline));
        if (!eligible.length) {
            toast('No hay canciones disponibles para reproducir en esta selección.');
            return;
        }
        const useShuffle = shuffled;
        const order = useShuffle ? libraryRadioOrder(eligible, null, a.trackHistory, a.playCounts, a.settings.musicOffline) : [];
        const target = startTrack || (useShuffle ? eligible.find(track => track.id === order[0]) || eligible[0] : eligible[0]);
        if (!canPlayTrack(target, a.settings.musicOffline)) {
            toast('Esta grabación no está disponible para reproducir.');
            return;
        }
        const context = favoritesOnly ? tracks : baseLibrary;
        const ids = context.map(track => track.id);
        const validIds = context.filter(track => canPlayTrack(track, a.settings.musicOffline)).map(track => track.id);
        const sameScope = favoritesOnly
            ? a.queueSource?.name === scopeName && a.queueSource.pool.length === ids.length &&
              a.queueSource.pool.every(id => ids.includes(id))
            : !a.queueSource || a.queueSource.name === 'Tu biblioteca';
        if (startTrack && target.id === a.currentTrackId && sameScope) {
            a.toggleMusicPlayback();
            return;
        }
        recordRecentMusicPlay(target.id);
        const nextQueue = useShuffle
            ? libraryRadioOrder(context, target.id, a.trackHistory, a.playCounts, a.settings.musicOffline)
            : sequentialContextOrder(validIds, target.id, a.repeatMode === 'all');
        flushSync(() => {
            a.setQueueSource(favoritesOnly ? { pool: ids, name: scopeName } : null);
            a.resetMusicCycle([target.id]);
            a.setMusicQueue(nextQueue);
        });
        a.playTrack(target.id, true);
    };

    // The rows keep the same handlers so a tick of the player does not paint them all.
    const latest = useRef(startPlayback);
    latest.current = startPlayback;
    const play = useCallback((track: Track) => latest.current(track), []);
    const onFavorite = useCallback((id: string) => a.toggleTrackFavorite(id), [a.toggleTrackFavorite]);

    const statusOptions: MusicOption[] = useMemo(() => {
      const offlineCount = baseLibrary.filter(canPlayOffline).length;
      const favCount = baseLibrary.filter(t => t.isFavorite).length;
      const opts: MusicOption[] = [
        { value: 'all', label: 'Todas', count: baseLibrary.length },
      ];
      if (!favoritesOnly) opts.push({ value: 'favorites', label: 'Favoritas', count: favCount });
      opts.push(
        { value: 'offline', label: 'Sin conexión', count: offlineCount },
        { value: 'online', label: 'En línea', count: Math.max(0, baseLibrary.length - offlineCount) },
      );
      return opts;
    }, [baseLibrary, favoritesOnly]);

    const artistOptions: MusicOption[] = useMemo(() => [
      { value: '', label: 'Todos los artistas', count: artistCounts.length },
      ...artistCounts.map(([key, { name, count }]) => ({ value: key, label: name, count })),
    ], [artistCounts]);

    const sortOptions: MusicOption[] = useMemo(() => [
      { value: 'recent', label: 'Recientes' },
      { value: 'title', label: 'Título (A–Z)' },
      { value: 'artist', label: 'Artista (A–Z)' },
      { value: 'duration', label: 'Duración' },
      { value: 'daily', label: 'Orden del día' },
    ], []);

    const playAll = (shuffled: boolean) => {
      if (a.shuffleMode !== shuffled) a.setShuffleMode(shuffled);
      startPlayback(null, shuffled);
    };

    return <section className="music-library" aria-label={favoritesOnly ? 'Favoritas' : 'Mis canciones'}>
      {favoritesOnly ? <header className="msc-hero">
        <Cover list={{ name: 'Favoritas' }} tracks={baseLibrary}/>
        <div>
          <h2>Favoritas</h2>
          <p>{listLength(tracks)}</p>
          <div className="msc-hero-actions">
            <IconButton label="Reproducir favoritas" variant="primary" size={46} disabled={!a.hydrated || !tracks.length} onClick={() => playAll(false)}><Play size={20} fill="currentColor" strokeWidth={0}/></IconButton>
            <IconButton label="Reproducir favoritas en aleatorio" size={46} disabled={!a.hydrated || !tracks.length} onClick={() => playAll(true)}><Shuffle size={19}/></IconButton>
            <OfflineButton collection="west:favorites" name="Favoritas" songs={offlineSongs}/>
          </div>
        </div>
      </header> : <header className="msc-head">
        <div className="msc-head-play">
          <IconButton label="Reproducir mis canciones" variant="primary" size={42} disabled={!a.hydrated || !tracks.length} onClick={() => playAll(false)}><Play size={19} fill="currentColor" strokeWidth={0}/></IconButton>
          <IconButton label="Reproducir en aleatorio" size={42} disabled={!a.hydrated || !tracks.length} onClick={() => playAll(true)}><Shuffle size={18}/></IconButton>
          <span className="msc-count">{listLength(tracks)}</span>
        </div>
        <div className="msc-head-tools">
          <button className="btn-secondary" disabled={!a.hydrated} onClick={() => void importFiles(true)}><FolderOpen size={16}/>Carpeta</button>
          <button className="btn-primary" disabled={!a.hydrated} onClick={() => void importFiles()}><Upload size={16}/>Importar</button>
          <div ref={menu.root} className="msc-select">
            <IconButton label="Organizar biblioteca" aria-haspopup="menu" aria-expanded={menu.open} disabled={!a.hydrated} onClick={() => menu.setOpen(!menu.open)}><MoreHorizontal size={18}/></IconButton>
            {menu.open && <div className="w-pop msc-pop" data-align="end" role="menu">
              {([['names', 'Normalizar títulos y portadas', WandSparkles], ['duplicates', 'Quitar duplicados', Copy], ['missing', 'Buscar archivos perdidos', FileSearch]] as const).map(([key, label, Icon]) =>
                <button key={key} type="button" role="menuitem" className="unstyled-btn w-menu-item" onClick={() => { menu.setOpen(false); setTask(key); }}><Icon size={16}/><span>{label}</span></button>)}
            </div>}
          </div>
        </div>
      </header>}
      <div className="msc-filters">
        <label className="msc-search">
          <Search size={16}/>
          <input aria-label="Buscar en mis canciones" placeholder="Buscar" value={query} onChange={event => setQuery(event.target.value)}/>
          {query && <button type="button" className="unstyled-btn" aria-label="Limpiar búsqueda" onClick={() => setQuery('')}><X size={14}/></button>}
        </label>
        <MusicSelect label="Filtrar por estado" value={filter} options={statusOptions} icon={<SlidersHorizontal size={14}/>} active={filter !== 'all'} onChange={setFilter}/>
        <MusicSelect label="Filtrar por artista" value={artist} options={artistOptions} icon={<User size={14}/>} active={!!artist} onChange={setArtist}/>
        <MusicSelect label="Ordenar canciones" value={sortMode} options={sortOptions} icon={<ArrowUpDown size={14}/>} onChange={next => setSortMode(next as MusicSortMode)}/>
        {hasActiveFilters && <button type="button" className="unstyled-btn msc-clear" onClick={clearAllFilters}>Limpiar</button>}
        <div className="workspace-segmented msc-view" role="group" aria-label="Vista de mis canciones">
          <button type="button" aria-label="Vista de lista musical" title="Lista" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}><List size={16}/></button>
          <button type="button" aria-label="Vista de portadas" title="Portadas" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}><LayoutGrid size={16}/></button>
        </div>
      </div>
      {tracks.length > 0 && <WindowedList key={viewMode} items={tracks} itemKey={track => track.id} label={favoritesOnly ? 'Canciones favoritas' : 'Canciones'} {...(viewMode === 'grid' ? { rowHeight: 52, minColumn: 148, gap: 20 } : { rowHeight: 60 })}>
        {track => <MusicSongRow track={track} card={viewMode === 'grid'} current={track.id === a.currentTrackId} playing={a.isPlayingMusic} disabled={!a.hydrated} onPlay={play} onMore={setSelected} onFavorite={onFavorite}/>}
      </WindowedList>}
      {!tracks.length && <div className="msc-empty"><Music size={30} strokeWidth={1.4}/><h3>{hasActiveFilters ? 'Nada coincide' : favoritesOnly ? 'Aún no tienes favoritas' : 'Tu música empieza aquí'}</h3><p>{hasActiveFilters ? 'Prueba otro título o quita los filtros.' : favoritesOnly ? 'Toca el corazón de una canción para guardarla aquí.' : 'Importa tus archivos o guarda canciones desde Descubrir.'}</p>{hasActiveFilters && <button type="button" className="btn-secondary" onClick={clearAllFilters}>Quitar filtros</button>}</div>}
      {selected && <MusicTrackDialog key={selected.id} trackId={selected.id} onClose={() => setSelected(null)}/>}
      {task && <MusicUpkeepDialog task={task} onClose={() => setTask(null)}/>}
    </section>;
}
