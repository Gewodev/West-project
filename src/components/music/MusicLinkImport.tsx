import {musicConnection} from '../../lib/musicNetwork';
import { resolveCrossPlatformLinks } from '../../lib/musicServers';
import { useSpotifyAccount } from '../../lib/spotifyAccount';
import SpotifyAccountSettings, { SpotifyBrandMark } from './SpotifyAccountSettings';
import { SmoothArtworkImage } from './SongArtwork';
import {invoke} from '@tauri-apps/api/core';
import {openUrl} from '@tauri-apps/plugin-opener';
import {isExternalPlaylist,matchesPlaylistSong,playlistLibraryMatch} from '../../lib/playlistImport';
import {mediaLink,spotifyTrackLink,youtubeLink} from '../../lib/mediaSource';
import {searchMusicCatalog} from '../../lib/youtubeMusic';
import {musicRelevance, requestedRecording} from '../../lib/musicSearch';
import { cleanMusicDisplayText } from '../../lib/textSanitize';
import WestSelect from '../ui/WestSelect';
import {loadCatalog} from '../../lib/musicCatalog';
import {pickAlternative} from '../../lib/musicFallback';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Check,Download,ListMusic,Play,Plus,Search,X,Music,Album,User} from 'lucide-react';
import {useAppSlice} from '../../store/AppContext';
import {validateUrl,isTauri,type YouTubeMetadata,type YouTubePlaylist} from '../../lib/musicApi';
import toast from 'react-hot-toast';
import './music-downloads.css';
const isVideoLink=(value:string)=>/^(?:https?:\/\/|spotify:(?:track|album|playlist):|(?:www\.|music\.|m\.)?youtube\.com\/|youtu\.be\/|open\.spotify\.com\/|spotify\.link\/|(?:www\.)?deezer\.com\/)/i.test(value);
const target=(item:YouTubeMetadata)=>item.webpage_url||(/^https?:/.test(item.url||'')?item.url:'')||(/^[A-Za-z0-9_-]{11}$/.test(item.id)?'https://www.youtube.com/watch?v='+item.id:'');
const clock=(seconds:number)=>{const total=Math.max(0,Math.round(seconds||0));return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');};
const KIND_LABEL:Record<string,string>={playlist:'Lista',album:'Álbum',artist:'Artista'};
const KIND_ICON:Record<string,React.ReactNode>={playlist:<ListMusic size={18}/>,album:<Album size={18}/>,artist:<User size={18}/>};
export default function MusicLinkImport(){
  const a=useAppSlice(['addToDownloadQueue','addTrack','updateTrack','addPlaylist','updatePlaylist','playlists','tracks','downloadQueue','playTrack','settings']),[collection,setCollection]=useState<YouTubePlaylist|null>(null),[listName,setListName]=useState(''),[token,setToken]=useState(''),[progress,setProgress]=useState(''),[previewPage,setPreviewPage]=useState(0),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[items,setItems]=useState<YouTubeMetadata[]>([]),[selected,setSelected]=useState<string[]>([]),[error,setError]=useState(''),request=useRef<AbortController|null>(null);
  const spotifyAccount=useSpotifyAccount();
  const [catalog,setCatalog]=useState<'general'|'spotify'>('general');
  const [spotifyAccessOpen,setSpotifyAccessOpen]=useState(false);
  const spotifyInput=/^(?:spotify:|(?:https?:\/\/)?(?:open\.spotify\.com|spotify\.link)\/)/i.test(query.trim());
  const [destination,setDestination]=useState('');
  const [autoSelectSearch,setAutoSelectSearch]=useState(()=>typeof localStorage!=='undefined'&&localStorage.getItem('west_downloads_auto_select')==='true');
  const toggleAutoSelect=(enabled:boolean)=>{setAutoSelectSearch(enabled);try{localStorage.setItem('west_downloads_auto_select',String(enabled));}catch{}};
  useEffect(()=>()=>request.current?.abort(),[]);
  const coverFor=(item:YouTubeMetadata)=>item.thumbnail||(collection?.kind==='album'?collection.thumbnail:'')||'';
  const queuedUrls=useMemo(()=>new Set(a.downloadQueue.filter(j=>j.status==='queued'||j.status==='downloading').map(j=>j.url)),[a.downloadQueue]);
  const downloadedUrls=useMemo(()=>new Set(a.tracks.filter(t=>t.source==='local'||!!t.localAudioPath).map(t=>t.url).filter(Boolean)),[a.tracks]);
  const selectedUrls=useMemo(()=>new Set(selected),[selected]);
  const reset=()=>{request.current?.abort();setBusy(false);setItems([]);setSelected([]);setCollection(null);setProgress('');setPreviewPage(0);setError('');};
  const clear=()=>{reset();setQuery('');};
  const submit=async(e:React.FormEvent)=>{e.preventDefault();request.current?.abort();const controller=new AbortController();request.current=controller;setBusy(true);setError('');setItems([]);setSelected([]);setCollection(null);setPreviewPage(0);
   try{const value=query.trim();let entries:YouTubeMetadata[]=[];
    const connection=musicConnection.getTransportOptions();
    const transport={proxyMode:connection.mode,proxyUrl:connection.mode==='custom'?connection.proxyUrl:undefined};
    if(isVideoLink(value)){const link=mediaLink(value);if(!link)throw Error('El enlace no es válido.');if(!isTauri())throw Error('Los enlaces se revisan desde West de escritorio.');const data=isExternalPlaylist(link.href)?await invoke<YouTubePlaylist|YouTubeMetadata>('read_external_playlist',{url:link.href,accessToken:token.trim()||undefined,...transport}):await validateUrl(link.href);if(controller.signal.aborted)return;if('entries'in data){const col=data as YouTubePlaylist;const cleanTitle=cleanMusicDisplayText(col.title)||'Playlist';setCollection({...col,title:cleanTitle});setListName(cleanTitle);entries=col.entries;}else entries=[data as YouTubeMetadata];}
    else if(catalog==='spotify'){
      if(value.length<2)throw Error('Escribe al menos dos letras para buscar una canción.');
      if(!token.trim()&&!spotifyAccount.connected){
        const url='https://open.spotify.com/search/'+encodeURIComponent(value);
        if(isTauri())await openUrl(url);
        else window.open(url,'_blank','noopener,noreferrer');
        return;
      }
      if(!isTauri())throw Error('El catálogo de Spotify se consulta desde West de escritorio.');
      const songs=await invoke<YouTubeMetadata[]>('search_spotify_tracks',{query:value,accessToken:token.trim()||undefined,...transport});
      entries=songs.filter(song=>spotifyTrackLink(target(song))&&requestedRecording(value,song.title)&&musicRelevance(value,song.title,song.channel)>0)
        .sort((left,right)=>musicRelevance(value,right.title,right.channel)-musicRelevance(value,left.title,left.channel)||Number(right.popularity||0)-Number(left.popularity||0));
    }
    else{
      if(value.length<2)throw Error('Escribe al menos dos letras para buscar una canción o artista.');
      try{
        const result=await searchMusicCatalog(value,'song',controller.signal);
        entries=result.songs.map(song=>({id:song.id,title:song.title,channel:song.artist,duration:song.duration,thumbnail:song.cover,webpage_url:'https://www.youtube.com/watch?v='+song.id})) as YouTubeMetadata[];
      }catch(primaryErr){
        if(controller.signal.aborted)return;
        try{
          const fallback=await loadCatalog(value,'',0,!!a.settings?.musicOffline,controller.signal);
          entries=fallback.items.filter(t=>t.downloadable).map(t=>({id:t.id,title:t.title,channel:t.artist,duration:t.duration,thumbnail:t.cover,webpage_url:t.url,url:t.url})) as YouTubeMetadata[];
        }catch{
          throw primaryErr;
        }
      }
      if(!entries.length&&!controller.signal.aborted){
        try{
          const fallback=await loadCatalog(value,'',0,!!a.settings?.musicOffline,controller.signal);
          entries=fallback.items.filter(t=>t.downloadable).map(t=>({id:t.id,title:t.title,channel:t.artist,duration:t.duration,thumbnail:t.cover,webpage_url:t.url,url:t.url})) as YouTubeMetadata[];
        }catch{/* keep empty */}
      }
    }
    if(controller.signal.aborted)return;
    const cleanedEntries=entries.map(item=>({...item,title:cleanMusicDisplayText(item.title)||'Sin título',channel:cleanMusicDisplayText(item.channel||'')||'',playlist:item.playlist?cleanMusicDisplayText(item.playlist):item.playlist}));
    const valid=[...new Map(cleanedEntries.filter(item=>!!item.id&&!!target(item)).map(item=>[item.id,item])).values()];
    const shouldSelectAll=isVideoLink(value)||autoSelectSearch;
    setItems(valid);setSelected(shouldSelectAll?valid.map(target):[]);if(!valid.length)setError('No se encontraron canciones disponibles para esta búsqueda.');
   }catch(error){if(!controller.signal.aborted)setError(String(error).replace(/^Error: /,''));}finally{if(!controller.signal.aborted)setBusy(false);}
  };
  const resolveYoutube=async(item:YouTubeMetadata,signal:AbortSignal)=>{
   const url=target(item);if(url&&youtubeLink(url))return url;
   const cross=await resolveCrossPlatformLinks({
    url:url||undefined,
    isrc:typeof item.isrc==='string'&&item.isrc?item.isrc:undefined,
    title:item.title,
    artist:item.channel,
    duration:item.duration||undefined,
    signal,
   }).catch(()=>null);
   signal.throwIfAborted();
   if(cross?.youtubeId)return 'https://www.youtube.com/watch?v='+cross.youtubeId;
   const result=await searchMusicCatalog((item.title||'')+' '+(item.channel||''),'song',signal);
   const song=result.songs.find(candidate=>matchesPlaylistSong(item,candidate))
    || (!spotifyTrackLink(url) && pickAlternative(result.songs,{title:item.title||'',artist:item.channel||'',duration:item.duration||undefined}));
   return song?'https://www.youtube.com/watch?v='+song.id:'';
  };
  const previewSong=async(item:YouTubeMetadata)=>{
   let url=target(item);if(!url)return;
   const cover=coverFor(item);
   if(!youtubeLink(url)&&!url.includes('audius.co')){
    const local=playlistLibraryMatch(item,a.tracks.filter(track=>track.source!=='spotify'||!!track.localAudioPath));
    if(local){a.playTrack(local.id,true);return;}
    const controller=new AbortController();request.current=controller;
    const toastId=toast.loading('Buscando audio público para reproducir…');
    try{
     const resolved=await resolveYoutube(item,controller.signal);
     if(!resolved){if(spotifyTrackLink(url)){await openUrl(url);toast.dismiss(toastId);}else toast.error('No se encontró una copia reproducible para esta canción.',{id:toastId});return;}
     url=resolved;
     toast.dismiss(toastId);
    }catch{
     toast.error('No se pudo preparar la vista previa.',{id:toastId});
     return;
    }
   }
   const existing=a.tracks.find(t=>t.url===url);
   let id=existing?.id||'';
   if(!id){
     const isAudius=url.includes('audius.co');
     id=a.addTrack({title:item.title,artist:item.channel||'',duration:item.duration||0,source:isAudius?'audius':'youtube',url,coverUrl:cover,coverSource:cover&&spotifyTrackLink(target(item))?'spotify':undefined,isFavorite:false,listenedTime:0,librarySaved:false});
   }
   if(id)a.playTrack(id,true);
  };
  const queueDownload=async(item:YouTubeMetadata)=>{
   const url=target(item);if(!url){toast.error('Esta canción no tiene un origen verificable.');return;}
   const cover=coverFor(item);
   if(queuedUrls.has(url)){toast('Esta canción ya está en la cola de descargas');return;}
   if(!youtubeLink(url)&&!url.includes('audius.co')){
    const controller=new AbortController();request.current=controller;setBusy(true);setProgress('Buscando una grabación descargable…');
    try{const resolved=await resolveYoutube(item,controller.signal);if(controller.signal.aborted)return;if(!resolved){toast.error('No se encontró una grabación pública de esta canción.');return;}a.addToDownloadQueue({title:item.title,artist:item.channel||'',url:resolved,type:'video',totalItems:1,thumbnail:cover,duration:item.duration});toast.success('Descarga añadida a la cola');}
    catch{toast.error('No se pudo resolver esta canción.');}
    finally{setBusy(false);setProgress('');}
    return;
   }
   a.addToDownloadQueue({title:item.title,artist:item.channel||'',url,type:'video',totalItems:1,thumbnail:cover,duration:item.duration});
   toast.success('Descarga añadida a la cola');
  };
  const runOverSelection=async(mode:'download'|'save'|'list'|'create')=>{
   const chosen=items.filter(item=>selectedUrls.has(target(item)));if(!chosen.length||busy)return;
   const playlist=mode==='list'?a.playlists.find(list=>list.id===destination):undefined;
   if(mode==='list'&&!playlist)return;
   if(mode==='create'&&a.playlists.some(list=>list.name.trim().toLocaleLowerCase()===listName.trim().toLocaleLowerCase())){
    setError('Ya existe una lista con ese nombre. Elige otro nombre para importarla.');return;
   }
   const controller=new AbortController();request.current=controller;setBusy(true);setError('');setProgress(mode==='download'?'Preparando descargas…':'Comprobando canciones…');
   const albumFolder=collection?(listName.trim()||collection.title||'').replace(/[<>:"/\\|?*]+/g,' ').replace(/\s+/g,' ').trim().slice(0,90):'';
   const queued=new Set(queuedUrls), missing:string[]=[], ids=new Set<string>();
   let done=0, added=0, skipped=0, lastProgress=-Infinity;
   try{
    for(const item of chosen){
     controller.signal.throwIfAborted();
     done++;
     const now=performance.now();
     if(now-lastProgress>=125||done===chosen.length){setProgress(`${done} de ${chosen.length} · comprobando canciones`);lastProgress=now;}
     const origin=target(item), spotify=spotifyTrackLink(origin), cover=coverFor(item), duration=item.duration;
     let url=origin;
     const known=mode==='download'?undefined:playlistLibraryMatch(item,a.tracks);
     if(known){
      const spotifyCover=spotify&&!known.coverImage&&cover&&known.coverUrl!==cover;
      if(mode==='save'||spotifyCover)await a.updateTrack(known.id,{...(mode==='save'?{librarySaved:true}:{}),...(spotifyCover?{coverUrl:cover,coverSource:'spotify'}:{})},true);
      ids.add(known.id);continue;
     }
     if(!youtubeLink(url)&&!url.includes('audius.co')){
      const resolved=await resolveYoutube(item,controller.signal).catch(()=> '');
      controller.signal.throwIfAborted();
      if(resolved)url=resolved;
      else if(!spotify||mode==='download'){missing.push(origin);continue;}
     }
     if(mode==='download'){
      if(queued.has(url)||downloadedUrls.has(url)){skipped++;continue;}
      a.addToDownloadQueue({title:item.title,artist:item.channel||'',url,type:'video',totalItems:1,thumbnail:cover,duration,subfolder:albumFolder||undefined});
      queued.add(url);added++;
     }else ids.add(a.addTrack({title:item.title,artist:item.channel||'',duration,source:spotifyTrackLink(url)?'spotify':url.includes('audius.co')?'audius':'youtube',url,coverUrl:cover,coverSource:cover&&spotify?'spotify':undefined,isFavorite:false,listenedTime:0,librarySaved:mode==='save'}));
     await new Promise(resolve=>setTimeout(resolve,0));
    }
    controller.signal.throwIfAborted();
    if(playlist&&ids.size){a.updatePlaylist(playlist.id,current=>({trackIds:[...new Set([...current.trackIds,...ids])]}));toast.success('Canciones añadidas a '+playlist.name);}
    if(mode==='create'&&ids.size){a.addPlaylist(listName.trim(),[...ids],collection?.thumbnail||undefined);toast.success(`Lista creada con ${ids.size} canciones`);}
    if(mode==='save'&&ids.size)toast.success(`${ids.size} canciones guardadas en tu biblioteca`);
    if(mode==='download'&&(added||skipped))toast.success(`${added} encoladas${skipped?` · ${skipped} ya descargadas o en cola`:''}`);
    if(missing.length){
     setSelected(missing);
     setError(`${missing.length} ${missing.length===1?'canción quedó pendiente':'canciones quedaron pendientes'} porque no se encontró una grabación verificable. Puedes reintentar la selección.`);
    }else if(mode==='download'||mode==='create')clear();
   }catch(error){if(!controller.signal.aborted)setError(String(error).replace(/^Error: /,''));}finally{if(!controller.signal.aborted){setBusy(false);setProgress('');}}
  };
  const diagnostics=collection?.diagnostics as {provider?:string;transport?:string;pages?:number;elapsedMs?:number;totalKnown?:boolean;note?:string}|undefined;
  const kind=typeof collection?.kind==='string'?collection.kind:'playlist';
  const page=useMemo(()=>items.slice(previewPage*50,previewPage*50+50),[items,previewPage]);
  const allSelected=items.length>0&&selected.length===items.length;
  return <section className="music-link-import" aria-label="Buscar o importar canciones">
   <form className="music-import-form" onSubmit={submit}>
    <div className="music-import-field">
     <Search size={18} aria-hidden="true"/>
     <input aria-label="Buscar canción o pegar enlace" placeholder="Busca una canción, artista o pega un enlace (YouTube, Spotify, Deezer)..." value={query} onChange={e=>{reset();setQuery(e.target.value);}} maxLength={2000}/>
     {query&&<button type="button" className="music-import-clear" aria-label="Limpiar búsqueda" onClick={clear}><X size={15}/></button>}
    </div>
    <button type="submit" className="btn-primary music-import-submit" disabled={busy||!query.trim()}>{catalog==='spotify'&&<SpotifyBrandMark size={15}/>}{busy?'Buscando…':isVideoLink(query.trim())?'Analizar enlace':catalog==='spotify'&&!token.trim()&&!spotifyAccount.connected?'Buscar en Spotify':'Buscar'}</button>
   </form>
   <div className="music-import-catalog">
    <WestSelect compact ariaLabel="Catálogo de búsqueda" value={catalog} options={[{value:'general',label:'Catálogo general'},{value:'spotify',label:'Spotify'}]} onChange={value=>{reset();setCatalog(value==='spotify'?'spotify':'general');if(value!=='spotify')setToken('');}}/>
    {(catalog==='spotify'||spotifyInput)&&<details className="music-import-spotify-access" onToggle={event=>setSpotifyAccessOpen(event.currentTarget.open)}>
     <summary>{spotifyAccount.connected?'Acceso de Spotify conectado':'Acceso a listas de Spotify'}</summary>
     {spotifyAccessOpen&&<>
      <SpotifyAccountSettings/>
      <label className="music-import-token">Token de acceso de Spotify<input className="input-base" type="password" autoComplete="off" maxLength={4096} value={token} onChange={event=>setToken(event.target.value)} placeholder="Opcional · solo para esta sesión"/></label>
     </>}
    </details>}
   </div>
   {busy&&<div className="music-import-progress" role="status"><span className="music-import-spinner" aria-hidden="true"/>{progress||'Consultando catálogo descargable…'}<button className="btn-ghost" onClick={reset}>Cancelar</button></div>}
   {error&&<p role="alert" className="music-import-error">{error}</p>}
   {items.length>0&&<div className="music-link-preview">
    {collection&&<header className="playlist-import-heading">
     <SmoothArtworkImage sources={collection.thumbnail ? [collection.thumbnail] : []} fallback={<span className="music-import-collection-art" aria-hidden="true">{KIND_ICON[kind]||<ListMusic size={26}/>}</span>} style={{width:56,height:56,borderRadius:10,flexShrink:0}} />
     <div style={{minWidth:0}}>
      <span className="music-import-collection-kind">{KIND_LABEL[kind]||'Colección'}</span>
      <label style={{display:'flex',flexDirection:'column',gap:6,marginBottom:8}}><span style={{fontSize:11,fontWeight:600,color:'var(--text-tertiary)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Nombre de la lista</span><input aria-label="Nombre de la lista importada" value={listName} maxLength={100} onChange={e=>setListName(e.target.value)} style={{width:'100%',height:40,padding:'0 12px',fontSize:15,fontWeight:600,fontFamily:'var(--font-heading)',color:'var(--text-primary)',background:'var(--bg-elevated)',border:'1px solid var(--border-default)',borderRadius:9,outline:'none',boxSizing:'border-box'}}/></label>
      <p className="music-import-collection-meta">{items.length} canciones{collection.playlist_count>items.length?` · ${collection.playlist_count} totales`:''}{diagnostics?.provider&&` · ${diagnostics.provider}`}</p>
      {diagnostics?.note&&<p className="music-import-collection-meta">{diagnostics.note}</p>}
     </div>
    </header>}
    <div className="music-import-results-bar">
     <span>{items.length} {items.length===1?'canción disponible':'canciones disponibles'} · {selected.length} {selected.length===1?'seleccionada':'seleccionadas'}</span>
     <div className="music-import-results-controls">
      <label className="music-import-autoselect" title="Preseleccionar automáticamente al buscar por nombre">
       <input type="checkbox" checked={autoSelectSearch} onChange={e=>toggleAutoSelect(e.target.checked)}/>
       <span>Seleccionar al buscar</span>
      </label>
      <button type="button" className="music-import-toggle-all" onClick={()=>setSelected(allSelected?[]:items.map(target))}>
       {allSelected?'Deseleccionar todo':'Seleccionar todo'}
      </button>
     </div>
    </div>
    <ul className="music-import-songs">
     {page.map(item=>{const url=target(item),checked=selectedUrls.has(url),isQueued=queuedUrls.has(url),isLocal=downloadedUrls.has(url),art=coverFor(item);return <li key={url} data-selected={checked} className="music-import-song-row">
      <label className="music-import-song">
       <input type="checkbox" checked={checked} onChange={e=>setSelected(value=>e.target.checked?[...value,url]:value.filter(v=>v!==url))}/>
       <div className="music-import-song-art" aria-hidden="true" style={{display:'grid',placeItems:'center'}}>
        <SmoothArtworkImage sources={art ? [art] : []} fallback={<Music size={20}/>} style={{width:'100%',height:'100%'}} />
       </div>
       <span className="music-import-song-text">
        <strong>{item.title}</strong>
        <small>
         {item.channel||'Artista desconocido'}{item.duration?` · ${clock(item.duration)}`:''}
        </small>
       </span>
      </label>
      <div className="music-import-row-actions">
       <span className={`music-import-avail-badge ${isLocal?'is-local':isQueued?'is-queued':''}`}>
        {isLocal?'Descargada':isQueued?'En cola':spotifyTrackLink(url)?'Spotify':'Disponible'}
       </span>
       <button type="button" className="music-import-preview-btn" title={'Escuchar vista previa de '+item.title} aria-label={'Reproducir '+item.title} disabled={!!a.settings?.musicOffline} onClick={()=>{void previewSong(item);}}><Play size={14}/></button>
       <button type="button" className="music-import-download" data-queued={isQueued||isLocal} disabled={isQueued||isLocal} title={isLocal?'Ya descargada':isQueued?'Ya en cola':'Descargar '+item.title} aria-label={'Descargar '+item.title} onClick={()=>{void queueDownload(item);}}>
        {isLocal||isQueued?<Check size={15}/>:<Download size={15}/>}
        <span>{isLocal?'Guardada':isQueued?'En cola':'Descargar'}</span>
       </button>
      </div>
     </li>;})}
    </ul>
    {items.length>50&&<nav className="music-pagination" aria-label="Páginas de la lista a importar"><button disabled={previewPage===0} onClick={()=>setPreviewPage(p=>p-1)}>Anterior</button><span>{previewPage*50+1}–{Math.min(items.length,previewPage*50+50)} de {items.length}</span><button disabled={(previewPage+1)*50>=items.length} onClick={()=>setPreviewPage(p=>p+1)}>Siguiente</button></nav>}
    <footer className="music-import-footer">
     <span>{selected.length} de {items.length} seleccionadas</span>
     <div className="music-import-actions">
      {collection&&<button className="btn-secondary" disabled={busy||!selected.length||!listName.trim()} onClick={()=>void runOverSelection('create')}><Plus size={15}/>Crear lista propia</button>}
      {a.playlists.length>0&&<><WestSelect compact ariaLabel="Lista de destino" placeholder="Elegir lista" value={destination} onChange={setDestination} options={a.playlists.map(list=>({value:list.id,label:list.name}))}/>
       <button type="button" className="btn-secondary" disabled={busy||!selected.length||!a.playlists.some(list=>list.id===destination)} onClick={()=>{void runOverSelection('list');}}><ListMusic size={15}/>Añadir a lista</button></>}
      <button className="btn-secondary music-import-save" disabled={busy||!selected.length} onClick={()=>{void runOverSelection('save');}}><Plus size={15}/>Guardar en biblioteca</button>
      <button className="btn-primary" disabled={busy||!selected.length} onClick={()=>{void runOverSelection('download');}}><Download size={15}/>{items.length===1?'Descargar':selected.length===items.length?'Descargar todo':`Descargar (${selected.length})`}</button>
     </div>
    </footer>
   </div>}
  </section>;
}
