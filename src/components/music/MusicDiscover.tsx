import ArtistSaveDialog from './ArtistSaveDialog';
import {storeArtistCollection} from '../../lib/artistCollection';
import {useArtistSongSearch} from '../../hooks/useArtistSongSearch';
import {useAppSnapshot} from '../../store/AppContext';
import MusicIdentityImage from './MusicIdentityImage';
import './music-artists.css';
import {orderArtistSongs} from '../../lib/artistCatalog';
import {artistKey,creditedArtist,savedArtistMatches} from '../../lib/artistIdentity';
import {rememberMusicSearch} from '../../lib/musicPreferences';
import MusicPlaylistPicker from './MusicPlaylistPicker';
import {musicConnection,musicConnectionError} from '../../lib/musicNetwork';
import {isLibraryTrack,sequentialUnseenOrder} from '../../lib/musicRadio';
import {discoverMusic,mergeMusic,representativeMusicArtist,representativeMusicSearch,type DiscoverSong} from '../../lib/combinedMusic';
import {pickAlternative} from '../../lib/musicFallback';
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {Search,Play,Heart,Download,Plus,Check,X,ChevronLeft,ChevronRight,Library,ListPlus,Pause,Shuffle} from 'lucide-react';
import {useAppSlice} from '../../store/AppContext';
import {finishArtistMusicCatalog,moreArtistMusicCatalog,moreMusicCatalog,musicCollection,searchMusicCatalog,songTrack,type MusicSong,type MusicResult,type MusicEntity} from '../../lib/youtubeMusic';
import {catalogTrack,loadCatalog,type CatalogTrack} from '../../lib/musicCatalog';
import {catalogDownloads} from '../../lib/catalogDownloads';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import CatalogSongArtwork from './CatalogSongArtwork';
import toast from 'react-hot-toast';
import './music-services.css';
type Song=DiscoverSong;
const DISCOVER_PAGE_SIZE=10;
const empty:MusicResult={songs:[],artists:[],albums:[]};
const activeArtistSaveIds=new Set<string>();
function DiscoverTrackArt({item}:{item:Song}){
 return <CatalogSongArtwork title={item.title} artist={item.artist} duration={item.duration} cover={item.cover} youtube={'provider' in item} size={28}/>;
}
export default function MusicDiscover(){
 const a=useAppSlice(['hydrated','tracks','trackHistory','playCounts','settings','addTrack','playTrack','toggleTrackFavorite','playlists','updatePlaylist','addToDownloadQueue','downloadQueue','updateTrack','setQueueSource','setMusicQueue','shuffleMode','artists','addArtist','resetMusicCycle','currentTrackId','isPlayingMusic','toggleMusicPlayback','repeatMode','setShuffleMode']);
 const catalogJobs=useSyncExternalStore(catalogDownloads.subscribe,catalogDownloads.snapshot);
 const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(0),[result,setResult]=useState<MusicResult>(empty),[items,setItems]=useState<Song[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),[confirm,setConfirm]=useState<Song|null>(null),[listSong,setListSong]=useState<Song|null>(null),[saveSong,setSaveSong]=useState<Song|null>(null);
 const [mode,setMode]=useState<'song'|'artist'>('song'),[artist,setArtist]=useState<MusicEntity|null>(null),[artistSongs,setArtistSongs]=useState<MusicSong[]>([]),[artistBusy,setArtistBusy]=useState(false),[artistError,setArtistError]=useState(''),[artistQuery,setArtistQuery]=useState(''),[artistContinuation,setArtistContinuation]=useState<string|undefined>(),[savingArtist,setSavingArtist]=useState(false);
 const [related,setRelated]=useState<MusicSong[]>([]);
 const snapshot=useAppSnapshot(),[artistSaveOpen,setArtistSaveOpen]=useState(false);
 const artistSave=useRef<AbortController|null>(null),artistGeneration=useRef(0);
 const fallback=useRef<AbortController|null>(null);
 useEffect(()=>{artistGeneration.current++;return()=>{artistGeneration.current++;};},[artist]);
 const network=useSyncExternalStore(musicConnection.subscribe,musicConnection.getSnapshot);
 useEffect(()=>{if(artist||query.trim()===search)return;const timer=setTimeout(()=>{setSearch(query.trim());},450);return()=>clearTimeout(timer);},[query,artist]);
 const dialog=useRef<HTMLDivElement>(null),request=useRef(0);useDialogFocus(dialog,!!confirm||!!listSong||!!saveSong,()=>{setConfirm(null);setListSong(null);setSaveSong(null);});
 useEffect(()=>{const controller=new AbortController(),generation=++request.current;setResult(empty);setItems([]);setPage(0);setError('');if(!a.hydrated||a.settings.musicOffline){setBusy(false);return;}setBusy(true);
 const task=discoverMusic(search,mode,{tracks:a.tracks.filter(isLibraryTrack),history:a.trackHistory,playCounts:a.playCounts},controller.signal,value=>{if(!controller.signal.aborted&&generation===request.current){setResult(value);setItems(value.items);setBusy(false);}});
 void task.then(value=>{if(!controller.signal.aborted&&generation===request.current){if(search&&value.items.length)rememberMusicSearch(search,value.items.slice(0,4).map(song=>song.artist));setResult(value);setItems(value.items);}}).catch(error=>{if(!controller.signal.aborted&&generation===request.current)setError(musicConnectionError(error));}).finally(()=>{if(generation===request.current)setBusy(false);});return()=>{controller.abort();request.current++;};},[search,mode,retry,a.hydrated,a.settings.musicOffline,network]);
 useEffect(()=>{if(!artist)return;const controller=new AbortController();setArtistSongs([]);setArtistQuery('');setArtistContinuation(undefined);setSavingArtist(false);setPage(0);setArtistError('');if(a.settings.musicOffline){setArtistError('Conéctate para consultar las canciones del artista.');return;}setArtistBusy(true);void musicCollection(artist,controller.signal).then(value=>{if(!controller.signal.aborted){setArtistSongs(value.songs);setArtistContinuation(value.continuation);}}).catch(cause=>{if(!controller.signal.aborted)setArtistError(musicConnectionError(cause));}).finally(()=>{if(!controller.signal.aborted)setArtistBusy(false);});return()=>controller.abort();},[artist,a.settings.musicOffline]);
 const artistSearch=useArtistSongSearch(artist,artistQuery,a.settings.musicOffline);
 const artistDisplaySongs=useMemo(()=>{
  const text=artistKey(artistQuery);
  return text?orderArtistSongs([...artistSongs,...artistSearch.songs]).filter(song=>artistKey(song.title+' '+song.artist).includes(text)):orderArtistSongs(artistSongs);
 },[artistQuery,artistSongs,artistSearch.songs]);
 const relatedArtist=mode==='song'&&!artist?representativeMusicArtist(items[0],search):undefined;
 const bestMatch=Boolean(relatedArtist);
 useEffect(()=>{
  setRelated([]);
  if(!relatedArtist||a.settings.musicOffline)return;
  const controller=new AbortController();
  void searchMusicCatalog(relatedArtist,'song',AbortSignal.any([controller.signal,AbortSignal.timeout(4500)]))
   .then(result=>{if(!controller.signal.aborted)setRelated(result.songs);}).catch(()=>{});
  return()=>controller.abort();
 },[relatedArtist,a.settings.musicOffline,search]);
 const visibleItems=useMemo(()=>artist?artistDisplaySongs:representativeMusicSearch(items,related,search),[artist,artistDisplaySongs,items,related,search]);
 useEffect(()=>setPage(0),[artistQuery]);
 const continuation=artist?(artistQuery.trim()?undefined:artistContinuation):result.continuation;
 const nextPage=async()=>{
  const nextOffset=(page+1)*DISCOVER_PAGE_SIZE;
  if(nextOffset<visibleItems.length){setPage(page+1);return;}
  if(!continuation)return;
  if(artist){
   const generation=artistGeneration.current;
   setArtistBusy(true);setArtistError('');
   try{
    const next=await moreArtistMusicCatalog(continuation);
    if(generation!==artistGeneration.current)return;
    const merged=orderArtistSongs([...artistSongs,...next.songs]);
    setArtistSongs(merged);setArtistContinuation(next.continuation);
    if(merged.length>nextOffset)setPage(page+1);
   }catch(cause){if(generation===artistGeneration.current)setArtistError(musicConnectionError(cause));}
   finally{if(generation===artistGeneration.current)setArtistBusy(false);}
   return;
  }
  const generation=request.current;
  setBusy(true);
  try{
   const next=await moreMusicCatalog(continuation);
   if(generation!==request.current)return;
   const songs=[...new Map([...result.songs,...next.songs].map(song=>[song.id,song])).values()].slice(0,200);
   setResult({...result,songs,continuation:next.continuation});
   const merged=mergeMusic(songs,items.filter((item):item is CatalogTrack=>!('provider'in item)),search);
   setItems(merged);
   if(representativeMusicSearch(merged,related,search).length>nextOffset)setPage(page+1);
  }catch{if(generation===request.current)setError('No se pudieron cargar más canciones.');}
  finally{if(generation===request.current)setBusy(false);}
 };
 const itemUrl=(item:Song)=>'provider'in item?'https://www.youtube.com/watch?v='+item.id:item.url;
 const saved=(item:Song)=>a.tracks.find(t=>t.url===itemUrl(item));
 const isQueued=(item:Song)=>{
  const url=itemUrl(item);
  if(a.downloadQueue.some(j=>j.url===url&&(j.status==='queued'||j.status==='downloading')))return true;
  if(!('provider'in item)&&catalogJobs.some(j=>j.item.id===item.id&&(j.status==='queued'||j.status==='active')))return true;
  return false;
 };
 // A restricted catalog song is looked up online: another public recording of
 // the same song is used, never the blocked one.
 const onlineCopy=async(item:Song):Promise<MusicSong|null>=>{
  if('provider'in item||item.downloadable)return null;
  const controller=new AbortController();fallback.current=controller;
  try{
   const result=await searchMusicCatalog(item.title+' '+item.artist,'song',controller.signal,true);
   if(controller.signal.aborted)return null;
   return pickAlternative(result.songs,{title:item.title,artist:item.artist,duration:item.duration})??null;
  }catch{return null;}
  finally{if(fallback.current===controller)fallback.current=null;}
 };
 const save=(item:Song,keep=true)=>{const existing=saved(item);let id=existing?.id||'';if(!id){id=a.addTrack({...('provider'in item?songTrack(item):catalogTrack(item)),librarySaved:keep});}else {const cover=item.cover||existing!.coverUrl,creditIds='provider'in item?(item.artistIds?.length?item.artistIds:item.artistId?[item.artistId]:undefined):undefined;void a.updateTrack(id,{...(creditIds?{artistCatalogIds:creditIds}:{}),...(keep?{librarySaved:true}:{}),...(cover&&!existing!.coverImage?{coverUrl:cover}:{})},true);}return id;};
 const saveArtist=async(selectedIds:string[]|null)=>{
  setArtistSaveOpen(false);
  const targetArtist=artist;
  if(!targetArtist||activeArtistSaveIds.has(targetArtist.id))return;
  activeArtistSaveIds.add(targetArtist.id);
  const controller=new AbortController();artistSave.current=controller;
  const generation=artistGeneration.current;
  setSavingArtist(true);setArtistError('');
  const initialSongs=artistSongs;
  const initialDisplay=artistDisplaySongs;
  const initialCont=artistContinuation;
  try{
   // Persist the artist record immediately so navigation/reload never loses the save.
   a.addArtist(targetArtist.name,targetArtist.cover,targetArtist.id,selectedIds?{catalogSelection:'selected'}:undefined);
   let rows=selectedIds?initialDisplay.filter(song=>selectedIds.includes(song.id)):initialSongs;
   let partial=false;
   if(selectedIds===null&&initialCont){
    try{rows=await finishArtistMusicCatalog(initialSongs,initialCont,AbortSignal.any([controller.signal,AbortSignal.timeout(120_000)]));}
    catch{controller.signal.throwIfAborted();partial=true;}
   }
   if(!rows.length){
    toast.success('Artista guardado en Artistas.');
    return;
   }
   const catalogTrackIds=await storeArtistCollection(snapshot,targetArtist.id,rows,controller.signal);controller.signal.throwIfAborted();
   snapshot().addArtist(targetArtist.name,targetArtist.cover,targetArtist.id,{catalogSelection:selectedIds?'selected':'all',catalogTrackIds});
   toast.success('Artista guardado · '+catalogTrackIds.length+' canciones en Artistas');
   if(partial&&generation===artistGeneration.current)setArtistError('Se guardaron las canciones disponibles. Puedes consultar el resto desde Artistas.');
  }catch(cause){if(!controller.signal.aborted&&generation===artistGeneration.current)setArtistError(musicConnectionError(cause));}
  finally{
   activeArtistSaveIds.delete(targetArtist.id);
   if(artistSave.current===controller){artistSave.current=null;if(generation===artistGeneration.current)setSavingArtist(false);}
  }
 };
 const toggleSaved=async(item:Song)=>{const track=saved(item);if(track&&isLibraryTrack(track)){await a.updateTrack(track.id,{librarySaved:false,isFavorite:false},true);toast.success('Quitada de Mis canciones');return;}
  let target=item;let copied=false;
  if(!('provider'in item)&&!item.downloadable){toast('Buscando otra copia en internet…');const alternative=await onlineCopy(item);if(!alternative){toast.error('No se encontró otra copia disponible de esta canción.');return;}target={...alternative,provider:'youtube'} as Song;copied=true;}
  const id=save(target);toast.success(t=><span className="music-undo-toast">{copied?'Guardada desde la copia de internet':'Guardada en Mis canciones'}<button onClick={()=>{void a.updateTrack(id,{librarySaved:false,isFavorite:false},true);toast.dismiss(t.id);}}>Deshacer</button></span>);};
 // A discovery choice interrupts the current song, never the user's existing queue.
 const preview=(item:Song)=>{const id=save(item,false);a.playTrack(id,true);};
 // Plays what is on screen as one queue, the way big players do.
 const playAll=(rows:Song[],name:string,shuffled:boolean)=>{
  const ids=[...new Set(rows.slice(0,50).map(item=>save(item,false)))];
  if(!ids.length)return;
  if(shuffled)for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
  const first=ids[0];
  flushSync(()=>{if(a.shuffleMode!==shuffled)a.setShuffleMode(shuffled);a.resetMusicCycle([first]);a.setQueueSource({pool:ids,name});a.setMusicQueue(sequentialUnseenOrder(ids,first,[first]));});
  a.playTrack(first,true);
 };
 const playAllButtons=(name:string)=><span className="discover-play-all">
  <button type="button" className="btn-primary" disabled={!a.hydrated||a.settings.musicOffline||!visibleItems.length} onClick={()=>playAll(visibleItems,name,false)}><Play size={15}/>Reproducir</button>
  <button type="button" className="btn-secondary" disabled={!a.hydrated||a.settings.musicOffline||!visibleItems.length} onClick={()=>playAll(visibleItems,name,true)}><Shuffle size={15}/>Aleatorio</button>
 </span>;
 const enqueueDirectDownload=(item:Song)=>{
  if(isQueued(item)){toast('Esta canción ya está en la cola de descargas');return;}
  try{
   if('provider'in item){
    a.addToDownloadQueue({title:item.title,artist:item.artist,url:'https://www.youtube.com/watch?v='+item.id,type:'video',totalItems:1,thumbnail:item.cover,duration:item.duration});
    toast.success('Añadida a Descargas');
    return;
   }
   if(item.downloadable){
    catalogDownloads.enqueue(item);
    toast.success('Añadida a Descargas');
    return;
   }
   setConfirm(item);
  }catch(e){toast.error(String(e));}
 };
 const download=async()=>{if(!confirm)return;try{
  if('provider'in confirm){a.addToDownloadQueue({title:confirm.title,artist:confirm.artist,url:'https://www.youtube.com/watch?v='+confirm.id,type:'video',totalItems:1,thumbnail:confirm.cover,duration:confirm.duration});toast.success('Añadida a Descargas');setConfirm(null);return;}
  if(!confirm.downloadable){toast('Buscando otra copia en internet…');const alternative=await onlineCopy(confirm);if(!alternative){toast.error('No se encontró otra copia descargable de esta canción.');return;}a.addToDownloadQueue({title:alternative.title,artist:alternative.artist,url:'https://www.youtube.com/watch?v='+alternative.id,type:'video',totalItems:1,thumbnail:alternative.cover,duration:alternative.duration});toast.success('Añadida a Descargas desde la copia de internet');setConfirm(null);return;}
  catalogDownloads.enqueue(confirm);toast.success('Añadida a Descargas');setConfirm(null);
 }catch(e){toast.error(String(e));}};
 const activeSearchValue=artist?artistQuery:query;
 const catalogSearch=(<form className={'music-catalog-search'+(artist?' music-artist-song-search':'')} onSubmit={e=>{e.preventDefault();if(artist)return;if(search===query.trim())setRetry(v=>v+1);else setSearch(query.trim());}}><Search size={17} aria-hidden="true"/><input aria-label={artist?"Buscar canciones de "+artist.name:"Buscar en el catálogo musical"} value={activeSearchValue} maxLength={200} onChange={e=>artist?setArtistQuery(e.target.value):setQuery(e.target.value)} placeholder={artist?"Buscar en las canciones de "+artist.name:mode==='artist'?"Buscar artistas...":"Buscar canción, artista o letra..."}/><>{activeSearchValue&&<button type="button" className="music-search-clear" aria-label="Limpiar búsqueda" onClick={()=>{if(artist)setArtistQuery('');else{setQuery('');setSearch('');}}}><X size={14}/></button>}</>{!artist&&<button className="music-search-submit" type="submit" disabled={a.settings.musicOffline}>Buscar</button>}</form>);
 return <section className="music-discover" aria-label="Descubrir música">{!artist&&<div className="music-discover-toolbar">{catalogSearch}
 {!artist&&<nav className="discover-kind" aria-label="Tipo de búsqueda musical">{(['song','artist'] as const).map(value=><button type="button" key={value} aria-pressed={mode===value} onClick={()=>{setMode(value);setArtist(null);}}>{value==='song'?'Canciones':'Artistas'}</button>)}</nav>}</div>}
 {artist&&<><div className="artist-profile-navigation"><button type="button" className="btn-ghost" aria-label="Volver a artistas de Descubrir" onClick={()=>{setArtist(null);setArtistQuery('');}}><ChevronLeft size={17}/>Artistas</button></div><header className="discover-artist-hero artist-profile"><MusicIdentityImage src={artist.cover} name={artist.name}/><div className="artist-profile-identity"><h2>{artist.name}</h2><span>{artistBusy?'Consultando canciones…':artistDisplaySongs.length+(artistQuery?' coincidencias':' canciones verificadas')}</span></div><div className="artist-profile-actions"><button className="btn-secondary" disabled={!a.hydrated||savingArtist} onClick={()=>setArtistSaveOpen(true)}>{savingArtist?'Guardando catálogo…':a.artists.some(item=>savedArtistMatches(item,artist.name,artist.id))?'Actualizar canciones':'Guardar artista'}</button>{playAllButtons(artist.name)}</div></header></>}{artist&&catalogSearch}{artist&&<p className="artist-discovery-context">{artistQuery?'Resultados del catálogo del artista':'Canciones del catálogo por popularidad'}</p>}{artist&&artistSearch.busy&&<p role="status" className="artist-catalog-status">Buscando en el catálogo del artista…</p>}{artist&&artistSearch.error&&<p role="status" className="artist-catalog-status">{artistSearch.error}</p>}{artist&&artistSaveOpen&&<ArtistSaveDialog name={artist.name} songs={artistDisplaySongs} hasMore={!!artistContinuation} onClose={()=>setArtistSaveOpen(false)} onSave={ids=>void saveArtist(ids)}/>}
 {artistError&&artist&&<p role="alert" className="music-service-message">{artistError}</p>}
 {artist&&!artistBusy&&!artistSearch.busy&&!artistDisplaySongs.length&&<p role="status" className="music-service-message">{artistQuery?'No encontramos ese título con créditos confirmados. Prueba otro nombre.':'No hay canciones verificadas en esta página del catálogo.'}</p>}
 {mode==='artist'&&!artist&&!search&&<p className="artist-discovery-context">Artistas para explorar</p>}
 {mode==='artist'&&!artist&&<div className="discover-artists-grid">{result.artists.map(item=><button type="button" key={item.id} onClick={()=>setArtist(item)}><MusicIdentityImage src={item.cover} name={item.name}/><strong>{item.name}</strong><small>{item.listeners===undefined?'Artista':new Intl.NumberFormat('es',{notation:'compact',maximumFractionDigits:1}).format(item.listeners)+' oyentes mensuales'}</small></button>)}{!busy&&!error&&!result.artists.length&&<p className="music-service-message">{search?'No encontramos ese artista. Prueba su nombre completo.':'No pudimos cargar recomendaciones. Vuelve a intentarlo.'}</p>}</div>}
 {a.settings.musicOffline?<p className="music-service-message">Sin conexión. Tus canciones descargadas siguen disponibles en Mis canciones.</p>:null}{error&&<div role="alert" className="music-service-message"><p>{error}</p><div className="music-search-error-actions"><button className="btn-secondary" onClick={()=>setRetry(v=>v+1)}>Reintentar</button><button className="btn-secondary" onClick={()=>window.dispatchEvent(new Event('apheka:music-connection'))}>Revisar conexión</button></div></div>}
 {!artist && mode === 'song' && !error && !a.settings.musicOffline && visibleItems.length > 0 && (
  <div className="discover-section-head" data-best-match={Boolean(bestMatch && page === 0) || undefined}>
   {bestMatch && page === 0 ? (
    <h2 className="discover-best-match discover-section-title">Mejor coincidencia y canciones relacionadas</h2>
   ) : search ? (
    <h2 className="discover-section-title">Resultados para «{search}»</h2>
   ) : (
    <h2 className="discover-section-title">Recomendado para ti</h2>
   )}
   <span className="discover-section-sub">
    {bestMatch && page === 0
     ? 'Selección principal'
     : search
       ? `${visibleItems.length} ${visibleItems.length === 1 ? 'canción' : 'canciones'}`
       : 'Basado en tu biblioteca y escuchas'}
   </span>
   {playAllButtons(search?'Búsqueda: '+search:'Recomendado para ti')}
  </div>
 )}
 {(mode==='song'||artist)&&<div className="music-catalog-grid" aria-busy={busy||artistBusy}>{visibleItems.slice(page*DISCOVER_PAGE_SIZE,page*DISCOVER_PAGE_SIZE+DISCOVER_PAGE_SIZE).map(item=>{const track=saved(item),queued=isQueued(item),downloaded=!!track&&(track.source==='local'||!!track.localAudioPath),directDownload='provider'in item||!!item.downloadable,current=!!track&&track.id===a.currentTrackId,playing=current&&a.isPlayingMusic;return <article className="catalog-song" data-current={current||undefined} key={item.id}><div className="catalog-song-art"><DiscoverTrackArt item={item}/><button aria-label={(playing?'Pausar ':'Reproducir ')+item.title} disabled={!a.hydrated||a.settings.musicOffline&&!downloaded} onClick={()=>current?a.toggleMusicPlayback():preview(item)}>{playing?<Pause size={22}/>:<Play size={22}/>}</button></div><div className="quiet-catalog-title"><h3><button type="button" className="catalog-song-open unstyled-btn" title={item.title} aria-label={'Abrir canción: '+item.title} disabled={!a.hydrated} onClick={()=>setSaveSong(item)}>{item.title}</button></h3><p>{item.artist}</p></div><div className="quiet-catalog-actions">{<button aria-label={(track&&isLibraryTrack(track)?'En Mis canciones: ':'Guardar canción: ')+item.title} aria-pressed={!!track&&isLibraryTrack(track)} disabled={!a.hydrated} onClick={()=>setSaveSong(item)}>{track&&isLibraryTrack(track)?<Check size={16}/>:<Plus size={16}/>}</button>}<button aria-label={(track?.isFavorite?'Quitar de favoritas: ':'Guardar en favoritas: ')+item.title} aria-pressed={!!track?.isFavorite} onClick={()=>a.toggleTrackFavorite(save(item))}><Heart size={16} fill={track?.isFavorite?'currentColor':'none'}/></button>{!downloaded&&<button aria-label={(queued?'En cola de descarga: ':'Descargar ')+item.title} aria-pressed={queued} title={queued?'Ya en cola de descargas':directDownload?'Descargar disponible ahora (1 clic)':'El autor no permite descarga directa: buscar copia pública'} disabled={a.settings.musicOffline||queued} onClick={()=>directDownload?enqueueDirectDownload(item):setConfirm(item)}>{queued?<Check size={16}/>:<Download size={16}/>}</button>}</div></article>;})}{busy&&!items.length&&Array.from({length:DISCOVER_PAGE_SIZE},(_,i)=><div key={i} className="catalog-song-skeleton"/>)}</div>}
 {mode==='song'&&!artist&&!busy&&!items.length&&!error&&!a.settings.musicOffline&&<p className="music-service-message">No hay coincidencias. Prueba el nombre completo del artista o de la canción.</p>}
 {(mode==='song'||artist)&&(visibleItems.length>DISCOVER_PAGE_SIZE||continuation)&&<nav className="catalog-pages" aria-label="Páginas de Descubrir">
  <button type="button" aria-label="Canciones anteriores de Descubrir" disabled={!page||busy||artistBusy} onClick={()=>setPage(v=>v-1)}><ChevronLeft size={17}/></button>
  <span>{visibleItems.length?page*DISCOVER_PAGE_SIZE+1:0}–{Math.min(visibleItems.length,(page+1)*DISCOVER_PAGE_SIZE)}</span>
  <button type="button" aria-label="Más canciones de Descubrir" disabled={busy||savingArtist||artistBusy||((page+1)*DISCOVER_PAGE_SIZE>=visibleItems.length&&!continuation)} onClick={()=>void nextPage()}><ChevronRight size={17}/></button>
 </nav>}
 {(confirm||listSong||saveSong)&&createPortal(<div className="desktop-edit-backdrop"><div ref={dialog} className="music-song-dialog" role="dialog" aria-modal="true" aria-label={confirm?'Confirmar descarga':saveSong?'Opciones de la canción':'Añadir a una lista'}><header><h2>{confirm?'Descargar canción':saveSong?'Opciones de la canción':'Añadir a una lista'}</h2><button aria-label="Cerrar" onClick={()=>{setConfirm(null);setListSong(null);setSaveSong(null);}}><X size={18}/></button></header><strong>{(confirm||listSong||saveSong)?.title}</strong><p>{(confirm||listSong||saveSong)?.artist}</p>{saveSong?<div className="music-action-list">
<button type="button" disabled={a.settings.musicOffline&&!saved(saveSong)?.localAudioPath} onClick={()=>{preview(saveSong);setSaveSong(null);}}><Play size={17}/>Reproducir</button>
<button type="button" disabled={a.settings.musicOffline||isQueued(saveSong)} onClick={()=>{enqueueDirectDownload(saveSong);setSaveSong(null);}}><Download size={17}/>{isQueued(saveSong)?'Ya en descargas':'Descargar'}</button>
<button type="button" onClick={()=>{void toggleSaved(saveSong);setSaveSong(null);}}><Library size={17}/>{saved(saveSong)&&isLibraryTrack(saved(saveSong)!)?'Quitar de Mis canciones':'Guardar en Mis canciones'}</button><button type="button" onClick={()=>{setListSong(saveSong);setSaveSong(null);}}><ListPlus size={17}/>Añadir a una lista</button></div>:confirm?<><p>Se guardará en la carpeta y calidad elegidas en Descargas.</p>{!('provider' in confirm)&&!confirm.downloadable&&<p className="music-restricted-note">El autor no permite descargar esta grabación. Al continuar se buscará otra copia pública de la misma canción en internet.</p>}<footer><button className="btn-secondary" onClick={()=>setConfirm(null)}>Cancelar</button><button className="btn-primary" onClick={()=>void download()}>Descargar</button></footer></>:<MusicPlaylistPicker key={listSong!.id} trackId={saved(listSong!)?.id} resolveTrack={()=>save(listSong!)} onClose={()=>setListSong(null)}/>}</div></div>,document.body)}
 </section>;
}
