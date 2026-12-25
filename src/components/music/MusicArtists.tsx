import {storeArtistCollection} from '../../lib/artistCollection';
import {useArtistSongSearch} from '../../hooks/useArtistSongSearch';
import {artistKey} from '../../lib/artistIdentity';
import {orderArtistSongs} from '../../lib/artistCatalog';
import {recordingTitle} from '../../lib/recordingIdentity';
import MusicIdentityImage from './MusicIdentityImage';
import OfflineButton from './OfflineButton';
import {offlineSongsOf} from '../../lib/offlineMusic';
import {SmoothArtworkImage} from './SongArtwork';
import './music-artists.css';
import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import { User,Search,Plus,Play,X,ChevronLeft,ChevronRight,Pencil,Check,Undo2,Compass,Cloud,Trash2,UserPlus,Shuffle,Disc3} from 'lucide-react';
import {useAppSlice,useAppSnapshot} from '../../store/AppContext';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import {moreArtistMusicCatalog,musicCollection,searchMusicCatalog,type MusicEntity,type MusicSong} from '../../lib/youtubeMusic';
import {canPlayOffline} from '../../lib/musicAvailability';
import {isLibraryTrack,libraryRadioOrder,recordRecentMusicPlay,sequentialUnseenOrder} from '../../lib/musicRadio';
import {libraryArtistMatch,pinnedArtists,artistCollectionMatch,savedArtistMatches,type SavedMusicArtist} from '../../lib/artistIdentity';
import toast from 'react-hot-toast';
type Evidence='chosen'|'library'|'catalog';
const EVIDENCE_LABEL:Record<Evidence,string>={chosen:'Añadida manualmente',library:'En tu biblioteca',catalog:'Verificada'};
export default function MusicArtists(){
 const a=useAppSlice(['hydrated','tracks','artists','addArtist','updateArtist','deleteArtist','playTrack','setMusicQueue','setQueueSource','queueSource','settings','setRepeatMode','shuffleMode','trackHistory','playCounts','addTrack','updateTrack','resetMusicCycle','setShuffleMode']);
 const [albums,setAlbums]=useState<MusicEntity[]>([]),[albumBusy,setAlbumBusy]=useState('');
 const [query,setQuery]=useState(''),[selected,setSelected]=useState<string|null>(null),[edit,setEdit]=useState(false),[ids,setIds]=useState<string[]>([]),[songQuery,setSongQuery]=useState(''),[artistSongQuery,setArtistSongQuery]=useState(''),[profile,setProfile]=useState<{name:string;image?:string}|null>(null),[addSource,setAddSource]=useState<'biblioteca'|'online'>('biblioteca'),[onlineQuery,setOnlineQuery]=useState(''),[onlineIds,setOnlineIds]=useState<string[]>([]),dialog=useRef<HTMLFormElement>(null),profileDialog=useRef<HTMLFormElement>(null);
 const [addOpen,setAddOpen]=useState(false),[addName,setAddName]=useState(''),[addMatches,setAddMatches]=useState<MusicEntity[]>([]),[addSearching,setAddSearching]=useState(false);
 const addDialog=useRef<HTMLFormElement>(null);
 useDialogFocus(dialog,edit,()=>setEdit(false));
 useDialogFocus(profileDialog,!!profile,()=>setProfile(null));
 useDialogFocus(addDialog,addOpen,()=>setAddOpen(false));
 const [confirmRemove,setConfirmRemove]=useState<SavedMusicArtist|null>(null);
 const removeDialog=useRef<HTMLDivElement>(null);
 useDialogFocus(removeDialog,!!confirmRemove,()=>setConfirmRemove(null));
 const snapshot=useAppSnapshot();
 const [catalogBusy,setCatalogBusy]=useState(false),[catalogError,setCatalogError]=useState(''),[catalogRetry,setCatalogRetry]=useState(0);
 const [catalogContinuation,setCatalogContinuation]=useState<string>(),[artistPage,setArtistPage]=useState(0);
 const catalogOperation=useRef<AbortController|null>(null);
 const artists=useMemo(()=>pinnedArtists(a.artists),[a.artists]),artist=artists.find(row=>row.id===selected);
 const searchEntity=useMemo(()=>artist?.catalogId?{id:artist.catalogId,name:artist.name,cover:artist.profileImage||'',artist:'',kind:'artist' as const}:null,[artist?.catalogId,artist?.name,artist?.profileImage]);
 const songs=useMemo(()=>artist?orderArtistSongs(a.tracks.filter(track=>{
  if(!artistCollectionMatch(track,artist))return false;
  return !artist.catalogId||track.source==='local'||artist.trackIds?.includes(track.id)||
    artist.catalogTrackIds?.includes(track.id)||track.artistCatalogIds?.includes(artist.catalogId)||
    track.artistCollectionIds?.includes(artist.catalogId);
 })):[],[a.tracks,artist]);
 useEffect(()=>{
  const controller=new AbortController();catalogOperation.current=controller;
  setCatalogError('');setCatalogContinuation(undefined);setArtistPage(0);setAlbums([]);
  if(!searchEntity||artist?.catalogSelection==='selected'||a.settings.musicOffline){setCatalogBusy(false);return()=>controller.abort();}
  setCatalogBusy(true);
  void musicCollection(searchEntity,controller.signal).then(async result=>{
   controller.signal.throwIfAborted();
   setAlbums(result.albums.slice(0,18));
   await storeArtistCollection(snapshot,searchEntity.id,result.songs,controller.signal);
   if(!controller.signal.aborted)setCatalogContinuation(result.continuation);
  }).catch(cause=>{if(!controller.signal.aborted)setCatalogError(cause instanceof Error?cause.message:String(cause));})
   .finally(()=>{if(!controller.signal.aborted)setCatalogBusy(false);});
  return()=>controller.abort();
 },[artist?.id,artist?.catalogSelection,searchEntity,a.settings.musicOffline,catalogRetry,snapshot]);
 const loadMore=async()=>{
  const controller=catalogOperation.current;
  if(!catalogContinuation||!searchEntity||catalogBusy||!controller)return;
  setCatalogBusy(true);setCatalogError('');
  try{
   const next=await moreArtistMusicCatalog(catalogContinuation,controller.signal);
   await storeArtistCollection(snapshot,searchEntity.id,next.songs,controller.signal);
   if(!controller.signal.aborted)setCatalogContinuation(next.continuation);
  }catch(cause){if(!controller.signal.aborted)setCatalogError(cause instanceof Error?cause.message:String(cause));}
  finally{if(!controller.signal.aborted)setCatalogBusy(false);}
 };
 const artistSearch=useArtistSongSearch(searchEntity,artistSongQuery,a.settings.musicOffline);
 const onlineSearch=useArtistSongSearch(searchEntity,onlineQuery,a.settings.musicOffline);
 const searching=!!artistSongQuery.trim();
 const visibleSongs=useMemo(()=>searching?songs.filter(t=>artistKey(t.title+' '+t.artist).includes(artistKey(artistSongQuery))):songs,[songs,searching,artistSongQuery]);
 const pageSize=32;
 const pageCount=Math.max(1,Math.ceil(visibleSongs.length/pageSize)),shownPage=Math.min(artistPage,pageCount-1);
 const displayedSongs=visibleSongs.slice(shownPage*pageSize,(shownPage+1)*pageSize);
 const playSearchResult=async(song:MusicSong)=>{if(!artist?.catalogId)return;const controller=catalogOperation.current;if(!controller||controller.signal.aborted)return;try{const ids=await storeArtistCollection(snapshot,artist.catalogId,[song],controller.signal);if(!controller.signal.aborted&&ids[0])a.playTrack(ids[0],true);}catch(cause){if(!controller.signal.aborted)setCatalogError(cause instanceof Error?cause.message:String(cause));}};
 const start=(id?:string,shuffled=a.shuffleMode)=>{if(!artist)return;const tracks=visibleSongs.filter(t=>!a.settings.musicOffline||canPlayOffline(t)),pool=tracks.map(t=>t.id),current=id||(shuffled?libraryRadioOrder(tracks,null,a.trackHistory,a.playCounts,a.settings.musicOffline)[0]:pool[0]);if(!current)return;const name='Artista · '+artist.id;recordRecentMusicPlay(current);const nextQueue=shuffled?libraryRadioOrder(tracks,current,a.trackHistory,a.playCounts,a.settings.musicOffline,Math.random,true,[current]):sequentialUnseenOrder(pool,current,[current]);flushSync(()=>{if(a.shuffleMode!==shuffled)a.setShuffleMode(shuffled);a.resetMusicCycle([current]);a.setQueueSource({pool,name});a.setMusicQueue(nextQueue);});a.playTrack(current,true);};
 const playAlbum=async(album:MusicEntity)=>{
  const controller=catalogOperation.current;
  if(!searchEntity||albumBusy||!controller)return;
  setAlbumBusy(album.id);
  try{
   const {songs:rows}=await musicCollection(album,controller.signal);
   const trackIds=await storeArtistCollection(snapshot,searchEntity.id,rows,controller.signal);
   if(controller.signal.aborted)return;
   if(!trackIds.length){toast('Este álbum no tiene canciones disponibles.');return;}
   const first=trackIds[0];
   flushSync(()=>{if(a.shuffleMode)a.setShuffleMode(false);a.resetMusicCycle([first]);a.setQueueSource({pool:trackIds,name:album.name});a.setMusicQueue(sequentialUnseenOrder(trackIds,first,[first]));});
   a.playTrack(first,true);
  }catch{if(!controller.signal.aborted)toast.error('No se pudo abrir ese álbum. Inténtalo de nuevo.');}
  finally{setAlbumBusy('');}
 };
 // What the listener plays most of this artist, like the "popular" list of big players.
 const topSongs=useMemo(()=>songs.filter(t=>(a.playCounts[t.id]||0)>1).sort((x,y)=>a.playCounts[y.id]-a.playCounts[x.id]).slice(0,5),[songs,a.playCounts]);
 const backdrop=artist?.profileImage&&/^(https:|data:)/.test(artist.profileImage)?artist.profileImage:'';
 const searchField=(<div className="music-library-controls"><label className="music-local-search"><Search size={16}/><input aria-label={artist?"Buscar canciones de "+artist.name:"Buscar artistas guardados"} placeholder={artist?"Buscar en las canciones de "+artist.name:"Buscar artista"} value={artist?artistSongQuery:query} onChange={e=>{if(artist){setArtistSongQuery(e.target.value);setArtistPage(0);}else setQuery(e.target.value);}}/></label>{!artist&&<button type="button" className="btn-primary artist-add-open-btn" disabled={!a.hydrated} onClick={()=>{setAddName('');setAddMatches([]);setAddOpen(true);}}><UserPlus size={15}/>Añadir artista</button>}</div>);
 const removeSong=(trackId:string)=>{if(!artist)return;a.updateArtist(artist.id,{excludedTrackIds:[...(artist.excludedTrackIds||[]),trackId]});};
 const restoreSong=(trackId:string)=>{if(!artist)return;a.updateArtist(artist.id,{excludedTrackIds:(artist.excludedTrackIds||[]).filter(id=>id!==trackId)});};
 const removeArtist=()=>{
  if(!confirmRemove)return;
  if(artist?.id===confirmRemove.id)catalogOperation.current?.abort();
  a.deleteArtist(confirmRemove.id);
  if(selected===confirmRemove.id){setSelected(null);setArtistSongQuery('');}
  setConfirmRemove(null);
 };
 useEffect(()=>{
  if(!addOpen||a.settings.musicOffline){setAddMatches([]);setAddSearching(false);return;}
  const term=addName.trim();
  if(term.length<2){setAddMatches([]);setAddSearching(false);return;}
  const controller=new AbortController();
  const timer=window.setTimeout(()=>{
   setAddSearching(true);
   void searchMusicCatalog(term,'artist',controller.signal)
    .then(res=>{if(!controller.signal.aborted)setAddMatches(res.artists.slice(0,8));})
    .catch(()=>{if(!controller.signal.aborted)setAddMatches([]);})
    .finally(()=>{if(!controller.signal.aborted)setAddSearching(false);});
  },260);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[addOpen,addName,a.settings.musicOffline]);
 /** Guarda la seleccion: biblioteca local + canciones elegidas en el catalogo. */
 const submitArtistSongs=async(e:React.FormEvent)=>{
  e.preventDefault();if(!artist)return;let trackIds=ids;
  if(onlineIds.length){
   const rows=onlineSearch.songs.filter(song=>onlineIds.includes(song.id));
   if(rows.length){const controller=new AbortController();catalogOperation.current=controller;
    try{const added=await storeArtistCollection(snapshot,artist.catalogId||artist.id,rows,controller.signal);trackIds=[...new Set([...trackIds,...added])];}
    catch{/* el catalogo no respondio: se conservan las canciones locales */}
   }
  }
  a.updateArtist(artist.id,{trackIds});setEdit(false);setOnlineIds([]);setOnlineQuery('');
 };
 const excludedSongs=useMemo(()=>artist?(artist.excludedTrackIds||[]).map(id=>a.tracks.find(t=>t.id===id)).filter((t):t is NonNullable<typeof t>=>!!t):[],[artist,a.tracks]);
 const trackRow=(t:typeof songs[number])=>{const state:Evidence=artist?.trackIds?.includes(t.id)?'chosen':artist?.catalogId&&t.source!=='local'?'catalog':'library';return <div className="artist-track-row" key={t.id}><button onClick={()=>start(t.id)}><MusicIdentityImage src={t.coverImage||t.coverUrl} name={t.title} kind="song"/><span className="artist-track-identity"><strong>{t.title}</strong><small>{t.artist}</small></span><time>{t.duration>0?Math.floor(t.duration/60)+':'+String(Math.floor(t.duration%60)).padStart(2,'0'):'—'}</time></button><span className={'artist-evidence artist-evidence-'+state} title={EVIDENCE_LABEL[state]} aria-label={EVIDENCE_LABEL[state]}><Check size={13}/></span><button className="artist-track-remove" aria-label={'Quitar '+t.title+' del artista'} title="Quitar del artista" onClick={()=>removeSong(t.id)}><X size={15}/></button></div>;};
 return <section className="music-artists">{!artist&&searchField}{artist?<><div className="artist-profile-navigation"><button aria-label="Volver a mis artistas" className="btn-ghost" onClick={()=>{setSelected(null);setArtistSongQuery('');}}><ChevronLeft size={15}/>Artistas</button></div><header className="discover-artist-hero artist-profile">{backdrop&&<span className="artist-backdrop" aria-hidden="true" style={{backgroundImage:`url(${JSON.stringify(backdrop)})`}}/>}<MusicIdentityImage src={artist.profileImage} name={artist.name}/><div className="artist-profile-identity"><h2>{artist.name}</h2><span>{songs.length} canciones</span></div><div className="artist-profile-actions"><button className="btn-secondary" onClick={()=>{setProfile({name:artist.name,image:artist.profileImage});}}><Pencil size={15}/>Editar</button><button className="btn-secondary" onClick={()=>{setIds(artist.trackIds||[]);setSongQuery('');setEdit(true);}}><Plus size={15}/>Añadir canciones</button><button className="btn-primary" onClick={()=>start(undefined,false)} disabled={!songs.length}><Play size={16}/>Reproducir</button><button className="btn-secondary" onClick={()=>start(undefined,true)} disabled={!songs.length}><Shuffle size={15}/>Aleatorio</button><OfflineButton collection={`artist:${artist.name.toLocaleLowerCase()}`} name={artist.name} songs={offlineSongsOf(songs)}/><button type="button" className="btn-secondary" aria-label="Quitar artista" title="Quitar artista" onClick={()=>setConfirmRemove(artist)}><Trash2 size={15}/></button></div></header>{searchField}{catalogBusy&&<p className="artist-catalog-status" role="status">Actualizando canciones y colaboraciones…</p>}{catalogError&&<p className="artist-catalog-status" role="status">{catalogError} <button type="button" className="btn-ghost" onClick={()=>setCatalogRetry(n=>n+1)}>Reintentar</button></p>}{!searching&&shownPage===0&&topSongs.length>1&&<section className="artist-featured-section"><header className="artist-featured-header"><h3>Lo que más escuchas</h3></header><div className="artist-track-list">{topSongs.map(trackRow)}</div></section>}
  {!searching&&albums.length>0&&!a.settings.musicOffline&&<section className="artist-featured-section"><header className="artist-featured-header"><h3>Álbumes y sencillos</h3><span>Toca uno para escucharlo</span></header>
   <div className="artist-albums">{albums.map(album=><button type="button" key={album.id} className="unstyled-btn artist-album" aria-busy={albumBusy===album.id} disabled={!!albumBusy} onClick={()=>void playAlbum(album)}>{album.cover?<img src={album.cover} alt="" loading="lazy" decoding="async"/>:<span><Disc3 size={30}/></span>}<strong title={album.name}>{album.name}</strong></button>)}</div>
  </section>}
  <section className="artist-featured-section">
  <header className="artist-featured-header"><h3>{searching?'Coincidencias':'Canciones'}</h3><span>{visibleSongs.length} disponibles</span></header>
  <div className="artist-track-list">{displayedSongs.map(trackRow)}</div>
  {(pageCount>1||catalogContinuation)&&<nav className="catalog-pages" aria-label="Páginas del artista">
   <button type="button" aria-label="Página anterior del artista" disabled={!shownPage} onClick={()=>setArtistPage(shownPage-1)}><ChevronLeft size={16}/></button>
   <span>{shownPage+1} / {pageCount}</span>
   <button type="button" aria-label="Página siguiente del artista" disabled={shownPage+1>=pageCount} onClick={()=>setArtistPage(shownPage+1)}><ChevronRight size={16}/></button>
   {catalogContinuation&&!searching&&<button type="button" className="btn-ghost artist-catalog-more" disabled={catalogBusy} onClick={()=>void loadMore()}>Cargar más del catálogo</button>}
  </nav>}
 </section>{artistSearch.busy&&<p className="artist-catalog-status" role="status">Buscando canciones…</p>}{artistSearch.error&&<p className="artist-catalog-status" role="status">{artistSearch.error}</p>}{searching&&<div className="artist-track-list">{artistSearch.songs.filter(song=>!visibleSongs.some(track=>track.catalogId===song.id||recordingTitle(track.title)===recordingTitle(song.title))).slice(0,40).map(song=><button key={song.id} onClick={()=>void playSearchResult(song)}><MusicIdentityImage src={song.cover} name={song.title} kind="song"/><span className="artist-track-identity"><strong>{song.title}</strong><small>{song.artist}</small></span><time>{song.duration>0?Math.floor(song.duration/60)+':'+String(Math.floor(song.duration%60)).padStart(2,'0'):'—'}</time></button>)}</div>}</>:<div className="artist-library-grid">{artists.filter(v=>v.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(item=><article key={item.id}><button className="artist-library-open" onClick={()=>{setSelected(item.id);setArtistSongQuery('');}}><MusicIdentityImage src={item.profileImage} name={item.name}/><strong>{item.name}</strong><small>{a.tracks.filter(t=>artistCollectionMatch(t,item)).length} canciones</small></button><button type="button" className="artist-card-remove" aria-label={'Quitar artista '+item.name} title={'Quitar a '+item.name} onClick={()=>setConfirmRemove(item)}><Trash2 size={13.5}/></button></article>)}{!artists.length&&<div className="msc-empty"><User size={30} strokeWidth={1.4}/><h3>Tus artistas, en un lugar</h3><p>Añade un artista arriba o guárdalos desde Descubrir.</p></div>}</div>}
  {addOpen&&createPortal(<div className="desktop-edit-backdrop"><form ref={addDialog} className="music-song-dialog artist-add-dialog" role="dialog" aria-modal="true" aria-label="Añadir artista" onSubmit={e=>{e.preventDefault();const clean=addName.trim();if(!clean)return;const exact=addMatches.find(m=>artistKey(m.name)===artistKey(clean));if(exact){a.addArtist(exact.name,exact.cover,exact.id);toast.success(`«${exact.name}» añadido a Artistas.`);}else{a.addArtist(clean,undefined,undefined,{origin:'manual'});toast.success(`«${clean}» añadido a Artistas.`);}setAddOpen(false);}}><header><h2>Añadir artista</h2><button type="button" aria-label="Cerrar diálogo de artista" onClick={()=>setAddOpen(false)}><X size={18}/></button></header><label>Nombre del artista<input aria-label="Nombre del artista nuevo" placeholder="Ej. Morat, Bad Bunny, Mon Laferte…" value={addName} maxLength={80} onChange={e=>setAddName(e.target.value)}/></label>{addSearching&&<p className="artist-catalog-status" role="status">Buscando en el catálogo…</p>}{addMatches.length>0&&<div className="artist-quick-pick-list">{addMatches.map(match=>{const already=artists.some(ex=>savedArtistMatches(ex,match.name,match.id));return <button key={match.id} type="button" className="artist-quick-pick-row" onClick={()=>{a.addArtist(match.name,match.cover,match.id);toast.success(`«${match.name}» guardado en Artistas.`);setAddOpen(false);}}><MusicIdentityImage src={match.cover} name={match.name} kind="artist"/><span><strong>{match.name}</strong><small>{already?'Ya guardado · Actualizar':'Catálogo oficial'}</small></span>{already?<Check size={15}/>:<Plus size={15}/>}</button>;})}</div>}<footer><span>{addMatches.length?'Elige uno del catálogo o guarda el nombre escrito':'Se vincula automáticamente con tus canciones'}</span><button type="button" className="btn-secondary" onClick={()=>setAddOpen(false)}>Cancelar</button><button className="btn-primary" disabled={!addName.trim()}>Guardar artista</button></footer></form></div>,document.body)}
  {profile&&artist&&createPortal(<div className="desktop-edit-backdrop"><form ref={profileDialog} className="music-song-dialog" role="dialog" aria-modal="true" aria-label="Editar artista" onSubmit={e=>{e.preventDefault();const name=profile.name.trim();if(!name)return;a.updateArtist(artist.id,{name,profileImage:profile.image});setProfile(null);}}><header><h2>Editar {artist.name}</h2><button type="button" aria-label="Cerrar edición de artista" onClick={()=>setProfile(null)}><X size={18}/></button></header><label>Nombre del artista<input aria-label="Nombre del artista" value={profile.name} maxLength={80} onChange={e=>setProfile(current=>current?{...current,name:e.target.value}:current)}/></label><label>Imagen del artista<div className="artist-profile-image-edit"><SmoothArtworkImage sources={profile.image?[profile.image]:[]} fallback={<span>Sin imagen</span>} style={{width:56,height:56,borderRadius:9,flexShrink:0}}/><input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Cambiar imagen del artista" hidden onChange={async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;if(file.size>4*1024*1024)return;try{const image=await createImageBitmap(file);const canvas=document.createElement('canvas'),size=Math.min(512,image.width,image.height);canvas.width=canvas.height=size;canvas.getContext('2d')!.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,size,size);image.close();setProfile(current=>current?{...current,image:canvas.toDataURL('image/webp',.9)}:current);}catch{/* imagen no válida */}}}/></div></label>{excludedSongs.length>0&&<div className="artist-excluded-list"><h3>Canciones quitadas</h3><p>Puedes volver a añadirlas al artista.</p>{excludedSongs.map(t=><div key={t.id}><span>{t.title}</span><button type="button" className="btn-ghost" onClick={()=>restoreSong(t.id)}><Undo2 size={14}/>Restaurar</button></div>)}</div>}<footer><span>{artist.catalogId?'Catálogo verificado':'Sin catálogo'}</span><button type="button" className="btn-secondary" onClick={()=>setProfile(null)}>Cancelar</button><button className="btn-primary" disabled={!profile.name.trim()}>Guardar cambios</button></footer></form></div>,document.body)}
  {confirmRemove&&createPortal(<div className="desktop-edit-backdrop"><div ref={removeDialog} className="music-song-dialog" role="dialog" aria-modal="true" aria-label="Quitar artista">
   <header><h2>¿Quitar a {confirmRemove.name}?</h2></header>
   <p>Sus canciones guardadas, descargas y listas de reproducción se conservan.</p>
   <footer><button type="button" className="btn-secondary" onClick={()=>setConfirmRemove(null)}>Cancelar</button><button type="button" className="btn-primary" onClick={removeArtist}>Quitar artista</button></footer>
  </div></div>,document.body)}
  {edit&&artist&&createPortal(<div className="desktop-edit-backdrop"><form ref={dialog} className="music-song-dialog artist-add-dialog" role="dialog" aria-modal="true" aria-label="Añadir canciones al artista" onSubmit={e=>{void submitArtistSongs(e);}}>
   <header><h2>{artist.name}</h2><button type="button" aria-label="Cerrar selección de canciones" onClick={()=>setEdit(false)}><X size={18}/></button></header>
   <div className="artist-add-source" role="group" aria-label="Origen de las canciones">
    <button type="button" aria-pressed={addSource==='biblioteca'} onClick={()=>setAddSource('biblioteca')}><MusicIdentityImage src={artist.profileImage} name={artist.name} kind="artist"/><span>Tu biblioteca</span></button>
    <button type="button" aria-pressed={addSource==='online'} onClick={()=>setAddSource('online')}><Cloud size={15}/><span>Buscar en línea</span></button>
    <button type="button" className="artist-add-discover" onClick={()=>{window.dispatchEvent(new CustomEvent('apheka:music-area',{detail:'descubrir'}));setEdit(false);}}><Compass size={15}/><span>Ir a Descubrir</span></button>
   </div>
   {addSource==='biblioteca'
    ? <><label>Canciones de tu biblioteca<input aria-label="Buscar canciones del artista" placeholder="Buscar canción" value={songQuery} onChange={e=>setSongQuery(e.target.value)}/></label><div className="playlist-song-picker">{a.tracks.filter(t=>isLibraryTrack(t)&&(t.title+' '+t.artist).toLocaleLowerCase().includes(songQuery.toLocaleLowerCase())).slice(0,200).map(t=>{const automatic=libraryArtistMatch(t,artist);return <label key={t.id}><input type="checkbox" checked={automatic||ids.includes(t.id)} disabled={automatic} onChange={e=>setIds(value=>e.target.checked?[...value,t.id]:value.filter(id=>id!==t.id))}/><span><strong>{t.title}</strong><small>{t.artist}</small></span></label>;})}</div></>
    : <><label>Buscar en el catálogo<input aria-label="Buscar canciones en línea" placeholder="Título de la canción" value={onlineQuery} onChange={e=>setOnlineQuery(e.target.value)}/></label>
      {onlineSearch.busy&&<p className="artist-catalog-status" role="status">Buscando en el catálogo…</p>}
      {onlineSearch.error&&<p className="artist-catalog-status" role="status">{onlineSearch.error}</p>}
      {!onlineSearch.busy&&onlineQuery.trim().length>=2&&!onlineSearch.songs.length&&<p className="artist-catalog-status" role="status">Sin coincidencias en el catálogo. Prueba con el título exacto.</p>}
      <div className="playlist-song-picker">{onlineSearch.songs.map(song=>{const checked=onlineIds.includes(song.id);return <label key={song.id}><input type="checkbox" checked={checked} onChange={e=>setOnlineIds(value=>e.target.checked?[...value,song.id]:value.filter(id=>id!==song.id))}/><span><strong>{song.title}</strong><small>{song.artist}</small></span></label>;})}</div></>}
   <footer><span>{ids.length} vinculadas manualmente{onlineIds.length?` · ${onlineIds.length} en línea`:''}</span><button className="btn-primary">Guardar</button></footer>
  </form></div>,document.body)}</section>;
}
