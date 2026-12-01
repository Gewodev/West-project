import {createPortal} from 'react-dom';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import {X} from 'lucide-react';
import SongArtwork from './SongArtwork';
import {Music} from 'lucide-react';
import {useState,useEffect,useRef} from 'react';
import MusicPlaylistPicker from './MusicPlaylistPicker';
import {useCoverPalette} from '../../hooks/useCoverPalette';
import type {CSSProperties} from 'react';
import {isLibraryTrack} from '../../lib/musicRadio';
import {Play,Pause,SkipBack,SkipForward,Plus,Heart} from 'lucide-react';
import {fixMojibake,useAppSlice} from '../../store/AppContext';
import {useMusicTransport} from '../../lib/musicTransport';
import MusicTimeline from './MusicTimeline';
export default function MusicNowPlayingCard(){
 const [adding,setAdding]=useState(false),dialog=useRef<HTMLDivElement>(null);useDialogFocus(dialog,adding,()=>setAdding(false));
 const a=useAppSlice(['tracks','currentTrackId','isPlayingMusic','toggleMusicPlayback','playTrack','updateTrack','toggleTrackFavorite']),transport=useMusicTransport(),track=a.tracks.find(t=>t.id===a.currentTrackId),cover=track?.coverImage||track?.coverUrl,palette=useCoverPalette(cover);
 const artist = fixMojibake(track?.artist || '').replace(/\uFFFD+/g, ' ').trim();
 useEffect(()=>setAdding(false),[track?.id]);
 return <section style={{'--widget-surface':palette?.surfaceColor,'--widget-accent':palette?.accentColor} as CSSProperties} className="music-current-widget" data-empty={!track} aria-label="Canción en reproducción"><div><button aria-label="Ampliar canción del panel" disabled={!track} onClick={()=>{sessionStorage.setItem('apheka_room_lyrics','false');window.dispatchEvent(new CustomEvent('apheka:open-music-room',{detail:{lyrics:false}}));}}>{track ? <SongArtwork track={track} size="fill" eager /> : <Music size={19}/>}</button><div className="music-widget-info"><strong>{track?.title||'Tu próxima canción'}</strong><div className="music-widget-meta"><span title={artist || undefined}>{artist || 'Elige música para acompañarte'}</span>{track&&<div className="music-widget-save"><>{!isLibraryTrack(track)&&<button type="button" aria-label="Opciones de la canción actual" aria-expanded={adding} title="Guardar y listas" onClick={()=>setAdding(value=>!value)}><Plus size={15}/></button>}</><button type="button" aria-label="Marcar canción actual como favorita" aria-pressed={!!track.isFavorite} title="Me gusta" onClick={()=>a.toggleTrackFavorite(track.id)}><Heart size={15} fill={track.isFavorite?'currentColor':'none'}/></button></div>}</div></div></div>{adding&&track&&createPortal(<div className="desktop-edit-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setAdding(false);}}><div ref={dialog} className="music-save-dialog" role="dialog" aria-modal="true" aria-label="Guardar canción"><header><div><h2>Guardar canción</h2><p>{track.title} · {track.artist}</p></div><button type="button" aria-label="Cerrar guardado de canción" onClick={()=>setAdding(false)}><X size={18}/></button></header>{!isLibraryTrack(track)&&<button type="button" className="btn-secondary" onClick={()=>{void a.updateTrack(track.id,{librarySaved:true});setAdding(false);}}>Guardar en Mis canciones</button>}<h3>Añadir a listas</h3><MusicPlaylistPicker resolveTrack={()=>track.id} trackId={track.id} onClose={()=>setAdding(false)}/></div></div>,document.body)}<MusicTimeline fallbackDuration={track?.duration||0}/><div className="music-widget-transport"><button aria-label="Anterior en el panel" disabled={!transport.hasPrevious} onClick={transport.previous}><SkipBack size={17}/></button><button aria-label={a.isPlayingMusic?'Pausar en el panel':'Reanudar en el panel'} disabled={!track&&!a.tracks.some(isLibraryTrack)} onClick={()=>{if(track)a.toggleMusicPlayback();else{const first=a.tracks.find(isLibraryTrack);if(first)a.playTrack(first.id);}}}>{a.isPlayingMusic?<Pause size={19}/>:<Play size={19}/>}</button><button aria-label="Siguiente en el panel" disabled={!transport.hasNext} onClick={transport.next}><SkipForward size={17}/></button></div></section>;
}
