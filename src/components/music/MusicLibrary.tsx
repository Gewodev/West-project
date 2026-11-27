import {libraryRadioOrder,recordRecentMusicPlay,sequentialUnseenOrder} from '../../lib/musicRadio';
import SongArtwork from './SongArtwork';
import {flushSync} from 'react-dom';
import {dailyMusicOrder} from '../../lib/dailyMusicOrder';
import {useLocalDay} from '../../hooks/useLocalDay';
import MusicTrackDialog from './MusicTrackDialog';
import {isLibraryTrack} from '../../lib/musicRadio';
import {memo,useMemo,useState,useEffect,useRef} from 'react';
import { Play, Pause, Heart, Search, Music, MoreHorizontal, ChevronLeft, ChevronRight, ChevronDown, Check, LayoutGrid, List, GalleryHorizontalEnd, FolderOpen, Upload, SlidersHorizontal, ArrowUpDown, User, X } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { isTauri } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import { useAppSlice, type Track } from '../../store/AppContext';
import { canPlayOffline,canPlayTrack } from '../../lib/musicAvailability';

type MusicSortMode = 'recent' | 'title' | 'artist' | 'duration' | 'daily';
type MusicViewMode = 'list' | 'grid' | 'showcase';

interface DropdownOption {
  value: string;
  label: string;
  count?: number;
}

function MusicFilterDropdown({
  label,
  value,
  options,
  icon,
  active,
  searchable = false,
  onChange,
}: {
  label: string;
  value: string;
  options: DropdownOption[];
  icon: React.ReactNode;
  active?: boolean;
  searchable?: boolean;
  onChange: (next: string) => void;
}) {
  const [openMenu, setOpenMenu] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) {
      setSearchTerm('');
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const currentOption = options.find(o => o.value === value) || options[0];
  const filteredOptions = useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase();
    if (!q) return options;
    return options.filter(o => o.label.toLocaleLowerCase().includes(q));
  }, [options, searchTerm]);

  return (
    <div ref={wrapRef} className={`music-dropdown ${openMenu ? 'is-open' : ''} ${active ? 'is-active' : ''}`}>
      <button
        type="button"
        className="music-dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={openMenu}
        aria-label={label}
        onClick={() => setOpenMenu(v => !v)}
      >
        <span className="music-dropdown-icon">{icon}</span>
        <span className="music-dropdown-value">{currentOption?.label || label}</span>
        <ChevronDown size={13} className="music-dropdown-chevron" />
      </button>
      {openMenu && (
        <div className="music-dropdown-menu" role="listbox" aria-label={label}>
          {searchable && options.length > 8 && (
            <div className="music-dropdown-search">
              <Search size={12.5} />
              <input
                type="text"
                placeholder={`Filtrar ${label.toLowerCase()}...`}
                value={searchTerm}
                autoFocus
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>
          )}
          <div className="music-dropdown-list custom-scroll">
            {filteredOptions.map(opt => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`music-dropdown-item ${selected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onChange(opt.value);
                    setOpenMenu(false);
                  }}
                >
                  <span className="music-dropdown-item-label">{opt.label}</span>
                  {typeof opt.count === 'number' && <span className="music-dropdown-item-count">{opt.count}</span>}
                  {selected && <Check size={13} className="music-dropdown-check" />}
                </button>
              );
            })}
            {!filteredOptions.length && (
              <div className="music-dropdown-empty">Sin resultados</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Fila de canción aislada y memorizada: con miles de canciones la lista solo
 * repinta la fila que cambia (favorito, portada, reproducción) en vez de todo
 * el árbol. Es la diferencia entre "arrastrar" y "se congela".
 */
const LibraryRow = memo(function LibraryRow({track,current,playing,hydrated,onPlay,onMore,onFavorite}:{
  track:Track;current:boolean;playing:boolean;hydrated:boolean;
  onPlay:(track:Track)=>void;onMore:(track:Track)=>void;onFavorite:(id:string)=>void;
}){
  const duration=Math.max(0,Math.floor((track.duration||0)/60))+':'+String(Math.floor((track.duration||0)%60)).padStart(2,'0');
  return <article data-current={current}>
    <button className="music-song-art" aria-label={'Reproducir ' + track.title} disabled={!hydrated} onClick={() => onPlay(track)}><SongArtwork track={track}/><span className="music-song-art-play">{current && playing ? <Pause size={19}/> : <Play size={19}/>}</span></button>
    <button className="music-song-name" onClick={() => onPlay(track)}><strong>{track.title}</strong><small>{track.artist || 'Sin artista'}</small></button>
    <span className="music-song-duration">{duration}</span>
    <button className="music-song-favorite" aria-label={(track.isFavorite ? 'Quitar favorita: ' : 'Guardar favorita: ') + track.title} aria-pressed={track.isFavorite} onClick={() => onFavorite(track.id)}><Heart size={16} fill={track.isFavorite ? 'currentColor' : 'none'}/></button>
    <button className="music-song-more" aria-label={'Opciones de ' + track.title} onClick={() => onMore(track)}><MoreHorizontal size={17}/></button>
  </article>;
},(prev,next)=>prev.track===next.track&&prev.current===next.current&&prev.playing===next.playing&&prev.hydrated===next.hydrated);

const ShowcaseRail = memo(function ShowcaseRail({
  title,
  subtitle,
  items,
  currentTrackId,
  playing,
  hydrated,
  onPlay,
  onMore,
  onFavorite,
}: {
  title: string;
  subtitle?: string;
  items: Track[];
  currentTrackId: string | null;
  playing: boolean;
  hydrated: boolean;
  onPlay: (track: Track) => void;
  onMore: (track: Track) => void;
  onFavorite: (id: string) => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const scrollByCards = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.72), behavior: 'smooth' });
  };
  if (!items.length) return null;
  return (
    <div className="music-showcase-block">
      <div className="music-showcase-block-head">
        <div>
          <h4>{title}</h4>
          {subtitle && <span>{subtitle}</span>}
        </div>
        <div className="music-showcase-nav">
          <button type="button" aria-label={`Desplazar ${title} a la izquierda`} onClick={() => scrollByCards(-1)}>
            <ChevronLeft size={15} />
          </button>
          <button type="button" aria-label={`Desplazar ${title} a la derecha`} onClick={() => scrollByCards(1)}>
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
      <div ref={railRef} className="music-showcase-rail">
        {items.map(track => {
          const isCurrent = track.id === currentTrackId;
          const dur = Math.max(0, Math.floor((track.duration || 0) / 60)) + ':' + String(Math.floor((track.duration || 0) % 60)).padStart(2, '0');
          return (
            <article key={track.id} className="music-showcase-card" data-current={isCurrent}>
              <button
                type="button"
                className="music-showcase-cover"
                aria-label={'Reproducir ' + track.title}
                disabled={!hydrated}
                onClick={() => onPlay(track)}
              >
                <SongArtwork track={track} />
                <span className="music-showcase-play">
                  {isCurrent && playing ? <Pause size={18} /> : <Play size={18} />}
                </span>
                <span className="music-showcase-dur">{dur}</span>
              </button>
              <div className="music-showcase-meta">
                <button type="button" className="music-showcase-title" onClick={() => onPlay(track)}>
                  <strong>{track.title}</strong>
                  <small>{track.artist || 'Sin artista'}</small>
                </button>
                <div className="music-showcase-actions">
                  <button
                    type="button"
                    className="music-song-favorite"
                    aria-label={(track.isFavorite ? 'Quitar favorita: ' : 'Guardar favorita: ') + track.title}
                    aria-pressed={track.isFavorite}
                    onClick={() => onFavorite(track.id)}
                  >
                    <Heart size={14} fill={track.isFavorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    className="music-song-more"
                    aria-label={'Opciones de ' + track.title}
                    onClick={() => onMore(track)}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
});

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
    const a = useAppSlice(['tracks', 'playTrack', 'currentTrackId', 'isPlayingMusic', 'toggleMusicPlayback', 'toggleTrackFavorite','setQueueSource','setRepeatMode','setShuffleMode','shuffleMode','setMusicQueue','queueSource','musicQueue','trackHistory','playCounts','settings', 'importLocalZeroCopy', 'hydrated','removeDuplicateTracks','cleanupMissingLocalFiles','normalizeMusicFilenames','resetMusicCycle']),
      [query, setQuery] = useState<string>(typeof saved.query === 'string' ? saved.query : ''),
      [filter, setFilter] = useState<string>(['all', 'favorites', 'offline', 'online'].includes(saved.filter) ? saved.filter : 'all'),
      [artist, setArtist] = useState<string>(typeof saved.artist === 'string' ? saved.artist : ''),
      [sortMode, setSortMode] = useState<MusicSortMode>(['recent', 'title', 'artist', 'duration', 'daily'].includes(saved.sortMode) ? saved.sortMode : 'recent'),
      [viewMode, setViewMode] = useState<MusicViewMode>(
        saved.viewMode === 'list' || saved.viewMode === 'grid' || saved.viewMode === 'showcase'
          ? saved.viewMode
          : saved.grid ? 'grid' : 'list'
      ),
      [page,setPage]=useState(1),
      [selected, setSelected] = useState<Track | null>(null),
      [saving,setSaving]=useState(false);
    useEffect(() => { sessionStorage.setItem(storageKey, JSON.stringify({ query, filter, artist, sortMode, viewMode, grid: viewMode === 'grid' })); }, [query, filter, artist, sortMode, viewMode, storageKey]);

    const baseLibrary = useMemo(() => a.tracks.filter(t => isLibraryTrack(t) && (!favoritesOnly || t.isFavorite)), [a.tracks, favoritesOnly]);

    const artistCounts = useMemo(() => {
      const counts = new Map<string, number>();
      for (const t of baseLibrary) {
        if (!t.artist) continue;
        counts.set(t.artist, (counts.get(t.artist) || 0) + 1);
      }
      return Array.from(counts.entries()).sort((x, y) => x[0].localeCompare(y[0], 'es', { sensitivity: 'base' }));
    }, [baseLibrary]);

    const scoped = useMemo(() => {
      const filtered = baseLibrary.filter(t =>
        (filter !== 'favorites' || t.isFavorite) &&
        (filter !== 'offline' || canPlayOffline(t)) &&
        (filter !== 'online' || !canPlayOffline(t)) &&
        (!artist || t.artist === artist)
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
      const q = query.trim().toLocaleLowerCase();
      if (!q) return scoped;
      return scoped.filter(t => (t.title + ' ' + t.artist).toLocaleLowerCase().includes(q));
    }, [scoped, query]);

    const hasActiveFilters = filter !== 'all' || !!artist || !!query.trim();
    const clearAllFilters = () => { setQuery(''); setFilter('all'); setArtist(''); setPage(1); };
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
            toast.success(count + ' canciones añadidas');
        }
        catch {
            toast.error('No se pudo importar. Tus canciones actuales siguen disponibles.');
        }
    };

    const pageSize=viewMode==='grid'?10:viewMode==='showcase'?36:9,pageCount=Math.max(1,Math.ceil(tracks.length/pageSize)),currentPage=Math.min(page,pageCount),pageStart=(currentPage-1)*pageSize;
    const visible=useMemo(()=>tracks.slice(pageStart,pageStart+pageSize),[tracks,pageStart,pageSize]);

    const showcaseBlocks = useMemo(() => {
      if (viewMode !== 'showcase' || !tracks.length) return [];
      const blocks: { id: string; title: string; subtitle: string; items: Track[] }[] = [];
      const favs = tracks.filter(t => t.isFavorite);
      if (!favoritesOnly && favs.length >= 2) {
        blocks.push({
          id: 'favs',
          title: 'Destacadas y favoritas',
          subtitle: `${favs.length} guardadas`,
          items: favs.slice(0, 18),
        });
      }
      // Group visible tracks into balanced visual showcase blocks of 12
      const chunkSize = 12;
      for (let i = 0; i < visible.length; i += chunkSize) {
        const slice = visible.slice(i, i + chunkSize);
        const idx = Math.floor(i / chunkSize) + 1;
        const firstArtist = slice[0]?.artist;
        const allSameArtist = firstArtist && slice.every(t => t.artist === firstArtist);
        blocks.push({
          id: `block-${currentPage}-${idx}`,
          title: allSameArtist
            ? firstArtist
            : idx === 1
              ? (hasActiveFilters ? 'Resultados en pasarela' : 'Selección principal')
              : `Pasarela · Bloque ${idx}`,
          subtitle: `${slice.length} ${slice.length === 1 ? 'canción' : 'canciones'}`,
          items: slice,
        });
      }
      return blocks;
    }, [viewMode, tracks, visible, favoritesOnly, hasActiveFilters, currentPage]);

    const startPlayback = (startTrack: Track | null) => {
        const eligible = tracks.filter(track => canPlayTrack(track, a.settings.musicOffline));
        if (!eligible.length) {
            toast('No hay canciones disponibles para reproducir en esta selección.');
            return;
        }
        const useShuffle = a.shuffleMode;
        const target = startTrack || (useShuffle ? eligible[Math.floor(Math.random() * eligible.length)] : eligible[0]);
        if (!canPlayTrack(target, a.settings.musicOffline)) {
            toast('Esta grabación no está disponible para reproducir.');
            return;
        }
        const ids = eligible.map(track => track.id);
        const sameScope = a.queueSource?.name === scopeName && a.queueSource.pool.length === ids.length && a.queueSource.pool.every(id => ids.includes(id));
        if (startTrack && target.id === a.currentTrackId && sameScope) {
            a.toggleMusicPlayback();
            return;
        }
        recordRecentMusicPlay(target.id);
        const nextQueue = useShuffle
            ? libraryRadioOrder(eligible, target.id, a.trackHistory, a.playCounts, a.settings.musicOffline, Math.random, false, [target.id])
            : sequentialUnseenOrder(ids, target.id, [target.id]);
        flushSync(() => {
            if (favoritesOnly) a.setRepeatMode('all');
            a.resetMusicCycle([target.id]);
            a.setQueueSource({ pool: ids, name: scopeName });
            a.setMusicQueue(nextQueue);
        });
        a.playTrack(target.id, true);
    };

    const play = (t: Track) => startPlayback(t);
    const onFavorite=(id:string)=>a.toggleTrackFavorite(id);
    const onMore=(track:Track)=>setSelected(track);

    const statusOptions: DropdownOption[] = useMemo(() => {
      const offlineCount = baseLibrary.filter(canPlayOffline).length;
      const favCount = baseLibrary.filter(t => t.isFavorite).length;
      const opts: DropdownOption[] = [
        { value: 'all', label: 'Todas', count: baseLibrary.length },
      ];
      if (!favoritesOnly) opts.push({ value: 'favorites', label: 'Favoritas', count: favCount });
      opts.push(
        { value: 'offline', label: 'Sin conexión', count: offlineCount },
        { value: 'online', label: 'En línea', count: Math.max(0, baseLibrary.length - offlineCount) },
      );
      return opts;
    }, [baseLibrary, favoritesOnly]);

    const artistOptions: DropdownOption[] = useMemo(() => [
      { value: '', label: 'Todos los artistas', count: artistCounts.length },
      ...artistCounts.map(([name, count]) => ({ value: name, label: name, count })),
    ], [artistCounts]);

    const sortOptions: DropdownOption[] = useMemo(() => [
      { value: 'recent', label: 'Recientes' },
      { value: 'title', label: 'Título (A–Z)' },
      { value: 'artist', label: 'Artista (A–Z)' },
      { value: 'duration', label: 'Duración' },
      { value: 'daily', label: 'Orden del día' },
    ], []);

    return <section className="music-library" aria-label={favoritesOnly ? 'Favoritas' : 'Mis canciones'}>
      <header className="music-section-heading">
        <div className="music-library-meta">
          <span className="music-library-count">{tracks.length} {tracks.length===1?'canción':'canciones'}</span>
        </div>
        <div>
          <button className="btn-secondary" disabled={!a.hydrated} onClick={() => void importFiles(true)}><FolderOpen size={16}/>Carpeta</button>
          <button className="btn-primary" disabled={!a.hydrated} onClick={() => void importFiles()}><Upload size={16}/>Importar</button>
          <details className="music-library-maintenance"><summary aria-label="Organizar biblioteca" title="Organizar biblioteca"><MoreHorizontal size={17}/></summary><div>{([['normalizeMusicFilenames','Normalizar metadatos y portadas'],['removeDuplicateTracks','Quitar duplicados'],['cleanupMissingLocalFiles','Limpiar referencias ausentes']] as const).map(([method,label])=><button type="button" className="btn-secondary" key={method} disabled={saving} onClick={async()=>{setSaving(true);const tId=method==='normalizeMusicFilenames'?toast.loading('Analizando metadatos y portadas…'):undefined;try{const rawRes=await a[method]();const count=typeof rawRes==='number'?rawRes:(rawRes?.removed??0);if(tId)toast.dismiss(tId);toast.success(count>0?`${count} ${count===1?'canción actualizada':'canciones actualizadas'}`:'Biblioteca ya está al día');}catch{if(tId)toast.dismiss(tId);toast.error('No se pudo completar la operación.');}finally{setSaving(false);}}}>{label}</button>)}</div></details>
        </div>
      </header>
      <div className="music-library-controls music-library-controls-refined">
        <label className="music-local-search">
          <Search size={15}/>
          <input aria-label="Buscar en mis canciones" placeholder="Buscar título o artista..." value={query} onChange={e => { setQuery(e.target.value); setPage(1); }}/>
          {query && <button type="button" className="music-search-clear" aria-label="Limpiar búsqueda" onClick={() => { setQuery(''); setPage(1); }}><X size={13}/></button>}
        </label>
        <div className="music-filter-dropdowns" role="group" aria-label="Filtros de biblioteca">
          <MusicFilterDropdown
            label="Filtrar por estado"
            value={filter}
            options={statusOptions}
            icon={<SlidersHorizontal size={13} />}
            active={filter !== 'all'}
            onChange={next => { setFilter(next); setPage(1); }}
          />
          <MusicFilterDropdown
            label="Filtrar por artista"
            value={artist}
            options={artistOptions}
            icon={<User size={13} />}
            active={!!artist}
            searchable
            onChange={next => { setArtist(next); setPage(1); }}
          />
          <MusicFilterDropdown
            label="Ordenar canciones"
            value={sortMode}
            options={sortOptions}
            icon={<ArrowUpDown size={13} />}
            active={sortMode !== 'recent'}
            onChange={next => { setSortMode(next as MusicSortMode); setPage(1); }}
          />
        </div>
        {hasActiveFilters && (
          <button type="button" className="music-clear-filters" onClick={clearAllFilters} title="Quitar todos los filtros"><X size={13}/>Limpiar</button>
        )}
        <div className="music-view-toggle" role="group" aria-label="Vista de mis canciones">
          <button type="button" aria-label="Vista de lista musical" title="Lista" aria-pressed={viewMode==='list'} onClick={() => {setViewMode('list');setPage(1);}}><List size={16}/></button>
          <button type="button" aria-label="Vista de portadas" title="Cuadrícula" aria-pressed={viewMode==='grid'} onClick={() => {setViewMode('grid');setPage(1);}}><LayoutGrid size={16}/></button>
          <button type="button" aria-label="Vista pasarela" title="Pasarela" aria-pressed={viewMode==='showcase'} onClick={() => {setViewMode('showcase');setPage(1);}}><GalleryHorizontalEnd size={16}/></button>
        </div>
      </div>
      {viewMode === 'showcase' ? (
        <div className="music-showcase-stack">
          {showcaseBlocks.map(block => (
            <ShowcaseRail
              key={block.id}
              title={block.title}
              subtitle={block.subtitle}
              items={block.items}
              currentTrackId={a.currentTrackId}
              playing={a.isPlayingMusic}
              hydrated={a.hydrated}
              onPlay={play}
              onMore={onMore}
              onFavorite={onFavorite}
            />
          ))}
        </div>
      ) : (
        <div className={viewMode === 'grid' ? 'music-songs-grid' : 'music-songs-list'}>
          {visible.map(track => <LibraryRow key={track.id} track={track} current={track.id===a.currentTrackId} playing={a.isPlayingMusic} hydrated={a.hydrated} onPlay={play} onMore={onMore} onFavorite={onFavorite}/>)}
        </div>
      )}
      {!tracks.length && <div className="music-empty"><Music size={34} strokeWidth={1.1}/><h3>{hasActiveFilters ? 'No hay coincidencias.' : 'Un espacio para tu música.'}</h3><p>{hasActiveFilters ? 'Prueba otro título, artista o limpia los filtros.' : 'Importa archivos o guarda canciones desde Descubrir.'}</p>{hasActiveFilters && <button type="button" className="btn-secondary" onClick={clearAllFilters}>Restablecer filtros</button>}</div>}
      {pageCount>1&&<nav className="music-pagination" aria-label="Páginas de mis canciones"><span>{pageStart+1}–{Math.min(pageStart+pageSize,tracks.length)} de {tracks.length}</span><button aria-label="Página anterior de canciones" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}><ChevronLeft size={17}/></button><span>{currentPage} / {pageCount}</span><button aria-label="Página siguiente de canciones" disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}><ChevronRight size={17}/></button></nav>}
      {selected && <MusicTrackDialog key={selected.id} trackId={selected.id} onClose={()=>setSelected(null)}/>}
    </section>;
}
