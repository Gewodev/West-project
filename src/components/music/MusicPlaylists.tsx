import {libraryRadioOrder,recordRecentMusicPlay,isLibraryTrack,sequentialContextOrder} from '../../lib/musicRadio';
import MusicTrackDialog from './MusicTrackDialog';
import SongArtwork from './SongArtwork';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Plus, Play, Shuffle, Music, Trash2, Pencil, X, Search, FolderOpen, GripVertical } from 'lucide-react';
import { createPortal, flushSync } from 'react-dom';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useAppSlice, type Track, type Playlist } from '../../store/AppContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { canPlayTrack } from '../../lib/musicAvailability';
import { musicText } from '../../lib/musicSearch';
import toast from 'react-hot-toast';
import { offlineSongsOf } from '../../lib/offlineMusic';
import { IconButton } from '../ui/kit';
import OfflineButton from './OfflineButton';
import { openFavorites } from '../../lib/favoriteSource';
import { useWestAccount } from '../../lib/westAccount';
import { YouTubeMusicMark } from './YouTubeAccountSettings';
import WindowedList from './WindowedList';
import MusicSongRow, { listLength } from './MusicSongRow';
const songCount=(count:number)=>count===1?'1 canción':count+' canciones';
export function Cover({ list, tracks }: {
    list: Partial<Playlist> & Pick<Playlist, 'name'>;
    tracks: Track[];
}) {
    const songs = tracks.filter(t => t.coverImage || t.coverUrl || t.source === 'youtube').slice(0, 4);
    const mosaic = !list.coverImage && songs.length === 4;
    return <div className="playlist-mosaic" data-mosaic={mosaic}>
        {list.coverImage ? <SongArtwork track={{ title: list.name, coverImage: list.coverImage }} size="fill"/>
            : songs.length ? songs.slice(0, mosaic ? 4 : 1).map(track => <SongArtwork key={track.id} track={track} size="fill"/>)
            : <Music size={36} strokeWidth={1.2}/>}
    </div>;
}
export default function MusicPlaylists({ storageKey = 'apheka_playlist' }: {
    storageKey?: string;
}) {
    const a = useAppSlice(['tracks', 'playlists', 'addPlaylist', 'updatePlaylist', 'deletePlaylist', 'importFolderAsPlaylist', 'playTrack', 'setMusicQueue', 'setQueueSource', 'settings', 'currentTrackId', 'shuffleMode', 'repeatMode', 'trackHistory', 'playCounts','isPlayingMusic','toggleTrackFavorite','toggleMusicPlayback','resetMusicCycle','setShuffleMode']), [selected, setSelected] = useState<string | null>(() => sessionStorage.getItem(storageKey)), [edit, setEdit] = useState<{
        id?: string;
        name: string;
        ids: string[];cover?:string;
    } | null>(null), [importingFolder, setImportingFolder] = useState(false), [query, setQuery] = useState(''), [listQuery,setListQuery]=useState(''),[trackQuery,setTrackQuery]=useState(''),[actionTrack,setActionTrack]=useState<string|null>(null), [confirm, setConfirm] = useState(false), dragged = useRef<string | null>(null), dialog = useRef<HTMLFormElement>(null);
    useDialogFocus(dialog, !!edit, () => setEdit(null));
    const trackById=useMemo(()=>new Map(a.tracks.map(track=>[track.id,track])),[a.tracks]);
    const list = a.playlists.find(p => p.id === selected), tracks = useMemo(() => list?.trackIds.map(id => trackById.get(id)).filter((t): t is Track => !!t) || [], [list,trackById]);
    const matchingRows=useMemo(()=>{
        const words = musicText(trackQuery).split(' ').filter(Boolean);
        return tracks.map((track,index)=>({track,index})).filter(({track})=>{ const text = musicText(`${track.title} ${track.artist}`); return words.every(word => text.includes(word)); });
    },[tracks,trackQuery]);
    const offlineSongs = useMemo(() => offlineSongsOf(tracks), [tracks]);
    const choose = (id: string | null) => {
        setSelected(id);
        if (id)
            sessionStorage.setItem(storageKey, id);
        else
            sessionStorage.removeItem(storageKey);
        setConfirm(false);setTrackQuery('');
    };
    const handleImportFolder = async () => {
        if (importingFolder) return;
        if (!isTauri()) {
            toast('Selecciona una carpeta local desde la app de escritorio West.');
            return;
        }
        try {
            const folder = await open({ directory: true, multiple: false, title: 'Importar carpeta como lista' });
            if (!folder || typeof folder !== 'string') return;
            setImportingFolder(true);
            const result = await a.importFolderAsPlaylist(folder);
            if (!result) {
                toast('No se encontraron archivos de audio en esa carpeta.');
                return;
            }
            choose(result.playlistId);
            toast.success(`Lista «${result.name}» creada con ${songCount(result.count)}.`);
        } catch (err) {
            console.error('Error importando carpeta como lista:', err);
            toast.error('No se pudo importar esa carpeta como lista.');
        } finally {
            setImportingFolder(false);
        }
    };
    const play = (start?: string, shuffled = a.shuffleMode) => {
        const requested=tracks.find(track=>track.id===start);
        if(requested?.source==='spotify'&&!requested.localAudioPath){a.playTrack(requested.id,true);return;}
        if (start && start === a.currentTrackId) { a.toggleMusicPlayback(); return; }
        const valid = tracks.filter(t => canPlayTrack(t,a.settings.musicOffline)), ids = valid.map(t => t.id);
        if ((start && !ids.includes(start)) || !ids.length) {
            toast('No hay canciones disponibles en este modo.');
            return;
        }
        // Shuffling the whole list starts anywhere, not always on the first song.
        const first = shuffled ? libraryRadioOrder(valid, null, a.trackHistory, a.playCounts, a.settings.musicOffline)[0] : ids[0];
        const currentId = start || first || ids[0];
        recordRecentMusicPlay(currentId);
        const nextQueue = shuffled
            ? libraryRadioOrder(valid, currentId, a.trackHistory, a.playCounts, a.settings.musicOffline, Math.random, true, [currentId])
            : sequentialContextOrder(ids, currentId, a.repeatMode === 'all');
        flushSync(() => { if (a.shuffleMode !== shuffled) a.setShuffleMode(shuffled); a.resetMusicCycle([currentId]); a.setQueueSource({ pool: tracks.map(track=>track.id), name: list?.name || 'Lista' }); a.setMusicQueue(nextQueue); });
        a.playTrack(currentId, true);
    };
    // Rows keep the same handlers, so a tick of the player does not paint them all.
    const latest = useRef(play);
    latest.current = play;
    const playRow = useCallback((track: Track) => latest.current(track.id), []);
    const openEditor = () => { if (!list) return; setQuery(''); setEdit({ id: list.id, name: list.name, ids: [...list.trackIds], cover: list.coverImage }); };
    const move = (id: string, to: number) => {
        if (!list)
            return;
        const ids = [...list.trackIds], from = ids.indexOf(id);
        if (from < 0 || to < 0 || to >= ids.length)
            return;
        ids.splice(from, 1);
        ids.splice(to, 0, id);
        a.updatePlaylist(list.id, { trackIds: ids });
    };
    const save = (e: React.FormEvent) => {
        e.preventDefault();
        if (!edit?.name.trim())
            return;
        const name = edit.name.trim();
        if (a.playlists.some(p => p.id !== edit.id && p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
            toast.error('Ya existe una lista con ese nombre.');
            return;
        }
        if (edit.id)
            a.updatePlaylist(edit.id, { name, trackIds: [...new Set(edit.ids)],coverImage:edit.cover||undefined });
        else
            a.addPlaylist(name, [...new Set(edit.ids)],edit.cover);
        setEdit(null);
    };
    const favorites = useMemo(() => a.tracks.filter(track => track.isFavorite && isLibraryTrack(track)), [a.tracks]);
    const account = useWestAccount();
    const shownLists = a.playlists.filter(pl => musicText(pl.name).includes(musicText(listQuery)));
    return <section className="music-playlists" data-detail={!!list} aria-label="Listas de reproducción"><div className="playlist-collection-content">
        {!list ? <>
            <header className="msc-head">
                <label className="msc-search msc-head-search"><Search size={16}/><input aria-label="Buscar listas de reproducción" placeholder="Buscar una lista" value={listQuery} onChange={e => setListQuery(e.target.value)}/></label>
                <div className="msc-head-tools">
                    <button className="btn-secondary" disabled={importingFolder} onClick={handleImportFolder}><FolderOpen size={16}/>{importingFolder ? 'Importando…' : 'Importar carpeta'}</button>
                    <button className="btn-primary" onClick={() => { setQuery(''); setEdit({ name: '', ids: [] }); }}><Plus size={16}/>Crear lista</button>
                </div>
            </header>
            <div className="msc-tiles">
                {!listQuery && <button type="button" className="unstyled-btn msc-tile" onClick={() => openFavorites('west')}>
                    <Cover list={{ name: 'Favoritas' }} tracks={favorites}/>
                    <strong>Favoritas</strong>
                    <small>{listLength(favorites)}</small>
                </button>}
                {!listQuery && (account.youtubeLinked || account.youtubeReady) && <button type="button" className="unstyled-btn msc-tile" onClick={() => openFavorites('youtube')}>
                    <div className="playlist-mosaic msc-youtube-cover"><YouTubeMusicMark size={54}/></div>
                    <strong>Me gusta</strong>
                    <small>YouTube Music</small>
                </button>}
                {shownLists.map(pl => {
                    const songs = pl.trackIds.map(id => trackById.get(id)).filter((t): t is Track => !!t);
                    return <button key={pl.id} type="button" className="unstyled-btn msc-tile" onClick={() => choose(pl.id)}>
                        <Cover list={pl} tracks={songs}/>
                        <strong title={pl.name}>{pl.name}</strong>
                        <small>{listLength(songs)}</small>
                    </button>;
                })}
            </div>
            {a.playlists.length > 0 && !shownLists.length && <p className="music-service-message">No hay listas con ese nombre.</p>}
            {!a.playlists.length && <div className="msc-empty"><Music size={30} strokeWidth={1.4}/><h3>Dale un lugar a tus canciones</h3><p>Crea una lista o importa una carpeta.</p></div>}
        </> : <>
            <button type="button" className="playlist-back btn-ghost" onClick={() => choose(null)}><ChevronLeft size={15}/>Todas las listas</button>
            <header className="msc-hero">
                <Cover list={list} tracks={tracks}/>
                <div>
                    <h2>{list.name}</h2>
                    <p>{listLength(tracks)}</p>
                    <div className="msc-hero-actions">
                        <IconButton label="Reproducir lista" variant="primary" size={46} disabled={!tracks.length} onClick={() => play(undefined, false)}><Play size={20} fill="currentColor" strokeWidth={0}/></IconButton>
                        <IconButton label="Reproducir lista en aleatorio" size={46} disabled={!tracks.length} onClick={() => play(undefined, true)}><Shuffle size={19}/></IconButton>
                        <button type="button" className="btn-secondary" onClick={openEditor}><Plus size={15}/>Añadir canciones</button>
                        <OfflineButton collection={`west:list:${list.id}`} name={list.name} songs={offlineSongs}/>
                        <IconButton label="Editar lista" variant="ghost" onClick={openEditor}><Pencil size={16}/></IconButton>
                        <IconButton label="Eliminar lista" variant="ghost" onClick={() => setConfirm(v => !v)}><Trash2 size={16}/></IconButton>
                    </div>
                </div>
            </header>
            {confirm && <div className="music-inline-confirm" role="alert"><span>Se eliminará la lista. Las canciones seguirán en tu biblioteca.</span><button className="btn-secondary" onClick={() => setConfirm(false)}>Cancelar</button><button className="btn-secondary" onClick={() => { a.deletePlaylist(list.id); choose(null); }}>Eliminar lista</button></div>}
            {tracks.length > 8 && <div className="msc-filters"><label className="msc-search"><Search size={16}/><input aria-label="Buscar en esta lista" placeholder="Buscar en esta lista" value={trackQuery} onChange={e => setTrackQuery(e.target.value)}/></label></div>}
            <WindowedList items={matchingRows} rowHeight={60} itemKey={row => row.track.id} label={list.name}>
                {({ track, index }) => <div
                    className="msc-drag"
                    draggable
                    title="Arrastra para ordenar (o Alt + flechas)"
                    onDragStart={e => { dragged.current = track.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', track.id); }}
                    onDragEnd={() => { dragged.current = null; }}
                    onDragOver={e => { if (dragged.current) e.preventDefault(); }}
                    onDrop={e => { e.preventDefault(); if (dragged.current) move(dragged.current, index); dragged.current = null; }}
                    onKeyDown={e => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(track.id, index + (e.key === 'ArrowUp' ? -1 : 1)); } }}
                >
                    <MusicSongRow track={track} current={track.id === a.currentTrackId} playing={a.isPlayingMusic} onPlay={playRow} onFavorite={a.toggleTrackFavorite} onMore={chosen => setActionTrack(chosen.id)}
                        lead={<span className="msc-song-position"><b>{index + 1}</b><GripVertical size={14} aria-hidden="true"/></span>}
                        extra={<button type="button" className="unstyled-btn msc-song-tool msc-song-remove" aria-label={'Quitar ' + track.title + ' de la lista'} title="Quitar de la lista" onClick={() => a.updatePlaylist(list.id, { trackIds: list.trackIds.filter(id => id !== track.id) })}><X size={16}/></button>}/>
                </div>}
            </WindowedList>
            {!tracks.length && <div className="msc-empty"><h3>Empieza tu selección</h3><p>Añade canciones desde tu biblioteca o guarda alguna en Descubrir.</p></div>}
        </>}
        {actionTrack && <MusicTrackDialog key={actionTrack} trackId={actionTrack} onClose={() => setActionTrack(null)}/>}
        {edit && createPortal(<div className="desktop-edit-backdrop"><form ref={dialog} className="playlist-editor" role="dialog" aria-modal="true" aria-label={edit.id ? 'Editar lista' : 'Crear lista'} onSubmit={save}><header><h2>{edit.id ? 'Editar lista' : 'Crear lista'}</h2><button type="button" aria-label="Cerrar edición de lista" onClick={() => setEdit(null)}><X size={18}/></button></header><label>Nombre<input autoFocus aria-label="Nombre de la lista" maxLength={80} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })}/></label><div className="playlist-cover-editor"><Cover list={{id:edit.id||'new',name:edit.name,trackIds:edit.ids,coverImage:edit.cover,createdAt:Date.now()}} tracks={edit.ids.map(id=>trackById.get(id)).filter((t):t is Track=>!!t)}/><label className="btn-secondary">Elegir portada<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Portada de la lista" hidden onChange={async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;if(file.size>5*1024*1024){toast.error('La portada supera 5 MB.');return;}try{const image=await createImageBitmap(file);const canvas=document.createElement('canvas');const size=Math.min(800,image.width,image.height);canvas.width=canvas.height=size;canvas.getContext('2d')!.drawImage(image,(image.width-Math.min(image.width,image.height))/2,(image.height-Math.min(image.width,image.height))/2,Math.min(image.width,image.height),Math.min(image.width,image.height),0,0,size,size);image.close();setEdit(current=>current?{...current,cover:canvas.toDataURL('image/webp',.88)}:current);}catch{toast.error('No se pudo leer esa imagen. Elige una portada válida.');}}}/></label>{edit.cover&&<button className="btn-ghost" type="button" onClick={()=>setEdit({...edit,cover:undefined})}>Usar mosaico</button>}</div><label className="playlist-search"><Search size={16}/><input aria-label="Buscar canciones para la lista" placeholder="Buscar en mis canciones" value={query} onChange={e => setQuery(e.target.value)}/></label><div className="playlist-song-picker">{a.tracks.filter(t => isLibraryTrack(t)&& (t.title + ' ' + t.artist).toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 100).map(t => <label key={t.id}><input type="checkbox" checked={edit.ids.includes(t.id)} onChange={e => setEdit({ ...edit, ids: e.target.checked ? [...edit.ids, t.id] : edit.ids.filter(id => id !== t.id) })}/><span><strong>{t.title}</strong><small>{t.artist}</small></span></label>)}{!a.tracks.length && <p>Guarda canciones desde Descubrir o importa tus archivos. También puedes crear la lista vacía.</p>}</div><footer><span>{edit.ids.length} seleccionadas</span><button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Cancelar</button><button className="btn-primary" disabled={!edit.name.trim()}>Guardar lista</button></footer></form></div>, document.body)}</div></section>;
}
