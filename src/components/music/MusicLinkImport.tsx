import {musicConnection} from '../../lib/musicNetwork';
import {invoke} from '@tauri-apps/api/core';
import {flushSync} from 'react-dom';
import {isExternalPlaylist,matchesPlaylistSong,playlistLibraryMatch} from '../../lib/playlistImport';
import {mediaLink,youtubeLink} from '../../lib/mediaSource';
import {searchMusicCatalog} from '../../lib/youtubeMusic';
import {loadCatalog} from '../../lib/musicCatalog';
import {pickAlternative} from '../../lib/musicFallback';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Check,Download,ListMusic,Play,Plus,Search,X,Music,Album,User} from 'lucide-react';
import {useAppSlice} from '../../store/AppContext';
import {validateUrl,isTauri,type YouTubeMetadata,type YouTubePlaylist} from '../../lib/musicApi';
import toast from 'react-hot-toast';
import './music-downloads.css';
const isVideoLink=(value:string)=>/^(?:https?:\/\/|(?:www\.|music\.|m\.)?youtube\.com\/|youtu\.be\/|open\.spotify\.com\/|spotify\.link\/|(?:www\.)?deezer\.com\/|deezer\.page\.link\/)/i.test(value);
const target=(item:YouTubeMetadata)=>item.webpage_url||(/^https?:/.test(item.url||'')?item.url:'')||(/^[A-Za-z0-9_-]{11}$/.test(item.id)?'https://www.youtube.com/watch?v='+item.id:'');
const clock=(seconds:number)=>{const total=Math.max(0,Math.round(seconds||0));return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');};
const KIND_LABEL:Record<string,string>={playlist:'Lista',album:'Álbum',artist:'Artista'};
const KIND_ICON:Record<string,React.ReactNode>={playlist:<ListMusic size={18}/>,album:<Album size={18}/>,artist:<User size={18}/>};
export default function MusicLinkImport(){
  const a=useAppSlice(['addToDownloadQueue','addTrack','addPlaylist','playlists','tracks','downloadQueue','playTrack','settings']),[collection,setCollection]=useState<YouTubePlaylist|null>(null),[listName,setListName]=useState(''),[token,setToken]=useState(''),[progress,setProgress]=useState(''),[previewPage,setPreviewPage]=useState(0),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[items,setItems]=useState<YouTubeMetadata[]>([]),[selected,setSelected]=useState<string[]>([]),[error,setError]=useState(''),request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const coverFor=(item:YouTubeMetadata)=>item.thumbnail||collection?.thumbnail||'';
  const queuedUrls=useMemo(()=>new Set(a.downloadQueue.filter(j=>j.status==='queued'||j.status==='downloading').map(j=>j.url)),[a.downloadQueue]);
  const downloadedUrls=useMemo(()=>new Set(a.tracks.filter(t=>t.source==='local'||!!t.localAudioPath).map(t=>t.url).filter(Boolean)),[a.tracks]);
  const reset=()=>{request.current?.abort();setBusy(false);setItems([]);setSelected([]);setCollection(null);setProgress('');setPreviewPage(0);setError('');};
  const clear=()=>{reset();setQuery('');};
  const submit=async(e:React.FormEvent)=>{e.preventDefault();request.current?.abort();const controller=new AbortController();request.current=controller;setBusy(true);setError('');setItems([]);setSelected([]);setCollection(null);
   try{const value=query.trim();let entries:YouTubeMetadata[]=[];
    if(isVideoLink(value)){const link=mediaLink(value);if(!link)throw Error('El enlace no es válido.');if(!isTauri())throw Error('Los enlaces se revisan desde West de escritorio.');const connection=musicConnection.getTransportOptions();const data=isExternalPlaylist(link.href)?await invoke<YouTubePlaylist>('read_external_playlist',{url:link.href,accessToken:token||undefined,proxyMode:connection.mode,proxyUrl:connection.mode==='custom'?connection.proxyUrl:undefined}):await validateUrl(link.href);if(controller.signal.aborted)return;if('entries'in data){const col=data as YouTubePlaylist;setCollection(col);setListName(col.title);const colCover=col.thumbnail||'';entries=col.entries.map(row=>row.thumbnail?row:{...row,thumbnail:colCover});}else entries=[data as YouTubeMetadata];setToken('');}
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
    if(controller.signal.aborted)return;const valid=[...new Map(entries.filter(item=>!!item.id&&!!target(item)).map(item=>[item.id,item])).values()];setItems(valid);setSelected(valid.map(target));if(!valid.length)setError('No se encontraron canciones disponibles para esta búsqueda.');
   }catch(error){if(!controller.signal.aborted)setError(String(error).replace(/^Error: /,''));}finally{if(!controller.signal.aborted)setBusy(false);}
  };
  const resolveYoutube=async(item:YouTubeMetadata,signal:AbortSignal)=>{
   const url=target(item);if(url&&youtubeLink(url))return url;
   const result=await searchMusicCatalog((item.title||'')+' '+(item.channel||''),'song',signal);
   const song=result.songs.find(candidate=>matchesPlaylistSong(item,candidate))
    || pickAlternative(result.songs,{title:item.title||'',artist:item.channel||'',duration:item.duration||undefined});
   return song?'https://www.youtube.com/watch?v='+song.id:'';
  };
  const previewSong=async(item:YouTubeMetadata)=>{
   let url=target(item);if(!url)return;
   const cover=coverFor(item);
   if(!youtubeLink(url)&&!url.includes('audius.co')){
    const local=playlistLibraryMatch(item,a.tracks);
    if(local){a.playTrack(local.id,true);return;}
    const controller=new AbortController();request.current=controller;
    const toastId=toast.loading('Buscando audio público para reproducir…');
    try{
     const resolved=await resolveYoutube(item,controller.signal);
     if(!resolved){toast.error('No se encontró una copia reproducible para esta canción.',{id:toastId});return;}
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
     flushSync(()=>{id=a.addTrack({title:item.title,artist:item.channel||'',duration:item.duration||0,source:isAudius?'audius':'youtube',url,coverUrl:cover,isFavorite:false,listenedTime:0,librarySaved:false});});
   }
   if(id)a.playTrack(id,true);
  };
  const queueDownload=async(item:YouTubeMetadata)=>{
   const url=target(item);if(!url){toast.error('Esta canción no tiene un origen verificable.');return;}
   const cover=coverFor(item);
   if(queuedUrls.has(url)){toast('Esta canción ya está en la cola de descargas');return;}
   if(!youtubeLink(url)&&!url.includes('audius.co')){
    const controller=new AbortController();request.current=controller;setBusy(true);setProgress('Buscando una grabación descargable…');
    try{const resolved=await resolveYoutube(item,controller.signal);if(!resolved){toast.error('No se encontró una grabación pública de esta canción.');return;}a.addToDownloadQueue({title:item.title,artist:item.channel||'',url:resolved,type:'video',totalItems:1,thumbnail:cover,duration:item.duration});toast.success('Descarga añadida a la cola');}
    catch{toast.error('No se pudo resolver esta canción.');}
    finally{setBusy(false);setProgress('');}
    return;
   }
   a.addToDownloadQueue({title:item.title,artist:item.channel||'',url,type:'video',totalItems:1,thumbnail:cover,duration:item.duration});
   toast.success('Descarga añadida a la cola');
  };
  const createCollection=async()=>{
   if(!collection||!selected.length||busy)return;if(a.playlists.some(p=>p.name.trim().toLocaleLowerCase()===listName.trim().toLocaleLowerCase())){setError('Ya existe una lista con ese nombre. Cambia el nombre para importar.');return;}
   const controller=new AbortController();request.current=controller;setBusy(true);setError('');const ids:string[]=[],resolved=new Map<string,YouTubeMetadata>();let missing=0,checked=0;
   const chosen=items.filter(item=>selected.includes(target(item)));const started=Date.now();
   try{for(const item of chosen){controller.signal.throwIfAborted();setProgress(`${++checked} de ${chosen.length} · comprobando canciones`);
    const local=playlistLibraryMatch(item,a.tracks);if(local){ids.push(local.id);continue;}
    let match=item;if(!youtubeLink(target(item))){if(Date.now()-started>90000){missing++;continue;}const result=await searchMusicCatalog(item.title+' '+item.channel,'song',controller.signal);const song=result.songs.find(s=>matchesPlaylistSong(item,s))||pickAlternative(result.songs,{title:item.title||'',artist:item.channel||'',duration:item.duration||undefined});if(!song){missing++;continue;}match={...item,id:song.id,webpage_url:'https://www.youtube.com/watch?v='+song.id,thumbnail:item.thumbnail||collection.thumbnail||song.cover,duration:item.duration||song.duration};}
    resolved.set(target(match),match);await new Promise(resolve=>setTimeout(resolve,0));
   }
   controller.signal.throwIfAborted();flushSync(()=>{for(const item of resolved.values())ids.push(a.addTrack({title:item.title,artist:item.channel||'',duration:item.duration||0,source:'youtube',url:target(item),coverUrl:coverFor(item),isFavorite:false,listenedTime:0,librarySaved:false}));});
   if(!ids.length){setError('No hay coincidencias verificables para crear esta lista. No se agregó ninguna canción.');return;}
   a.addPlaylist(listName.trim(),[...new Set(ids)],collection.thumbnail||undefined);setItems([]);setSelected([]);setCollection(null);setQuery('');toast.success(`Lista creada con ${new Set(ids).size} canciones`);if(missing)setError(`${missing} canciones no se agregaron porque no hubo una coincidencia verificable dentro del tiempo de consulta.`);
   }catch(error){if(!controller.signal.aborted)setError(String(error).replace(/^Error: /,''));}finally{if(!controller.signal.aborted){setBusy(false);setProgress('');}}
  };
  const runOverSelection=async(mode:'download'|'save')=>{
   const chosen=items.filter(item=>selected.includes(target(item)));if(!chosen.length||busy)return;
   const controller=new AbortController();request.current=controller;setBusy(true);setError('');setProgress(mode==='download'?'Preparando descargas…':'Guardando en tu biblioteca…');
   const albumFolder=collection?(listName.trim()||collection.title||'').replace(/[<>:"/\\|?*]+/g,' ').replace(/\s+/g,' ').trim().slice(0,90):'';
   let done=0,missing=0;
   try{
    for(const item of chosen){controller.signal.throwIfAborted();setProgress(`${++done} de ${chosen.length} · ${mode==='download'?'descargando':'guardando'}`);
     let url=target(item),cover=coverFor(item),duration=item.duration;
     if(!youtubeLink(url)&&!url.includes('audius.co')){const resolved=await resolveYoutube(item,controller.signal);if(!resolved){missing++;continue;}url=resolved;}
     if(mode==='download')a.addToDownloadQueue({title:item.title,artist:item.channel||'',url,type:'video',totalItems:1,thumbnail:cover,duration,subfolder:albumFolder||undefined});
     else a.addTrack({title:item.title,artist:item.channel||'',duration,source:url.includes('audius.co')?'audius':'youtube',url,coverUrl:cover,isFavorite:false,listenedTime:0,librarySaved:true});
     await new Promise(resolve=>setTimeout(resolve,0));
    }
    const added=done-missing;
    if(added>0)toast.success(mode==='download'?(albumFolder?`${added} canciones enviadas a la carpeta «${albumFolder}»`:`${added} descargas añadidas a la cola`):`${added} canciones guardadas en tu biblioteca`);
    if(missing&&added===0)setError('No se encontraron copias descargables verificables para la selección.');
    if(mode==='download'){setItems([]);setSelected([]);setCollection(null);setQuery('');}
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
    <button type="submit" className="btn-primary music-import-submit" disabled={busy||!query.trim()}>{busy?'Buscando…':isVideoLink(query.trim())?'Analizar enlace':'Buscar'}</button>
   </form>
   {busy&&<div className="music-import-progress" role="status"><span className="music-import-spinner" aria-hidden="true"/>{progress||'Consultando catálogo descargable…'}<button className="btn-ghost" onClick={reset}>Cancelar</button></div>}
   {error&&<p role="alert" className="music-import-error">{error}</p>}
   {items.length>0&&<div className="music-link-preview">
    {collection&&<header className="playlist-import-heading">
     {collection.thumbnail?<img src={collection.thumbnail} alt="" loading="lazy"/>:<span className="music-import-collection-art" aria-hidden="true">{KIND_ICON[kind]||<ListMusic size={26}/>}</span>}
     <div style={{minWidth:0}}>
      <span className="music-import-collection-kind">{KIND_LABEL[kind]||'Colección'}</span>
      <label style={{display:'flex',flexDirection:'column',gap:6,marginBottom:8}}><span style={{fontSize:11,fontWeight:600,color:'var(--text-tertiary)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Nombre de la lista</span><input aria-label="Nombre de la lista importada" value={listName} maxLength={100} onChange={e=>setListName(e.target.value)} style={{width:'100%',height:40,padding:'0 12px',fontSize:15,fontWeight:600,fontFamily:'var(--font-heading)',color:'var(--text-primary)',background:'var(--bg-elevated)',border:'1px solid var(--border-default)',borderRadius:9,outline:'none',boxSizing:'border-box'}}/></label>
      <p className="music-import-collection-meta">{items.length} canciones{collection.playlist_count>items.length?` · ${collection.playlist_count} totales`:''}{diagnostics?.provider&&` · ${diagnostics.provider}`}</p>
     </div>
    </header>}
    <div className="music-import-results-bar">
     <span>{items.length} {items.length===1?'canción disponible':'canciones disponibles'}</span>
     <button type="button" className="music-import-toggle-all" onClick={()=>setSelected(allSelected?[]:items.map(target))}>
      {allSelected?'Deseleccionar todo':'Seleccionar todo'}
     </button>
    </div>
    <ul className="music-import-songs">
     {page.map(item=>{const url=target(item),checked=selected.includes(url),isQueued=queuedUrls.has(url),isLocal=downloadedUrls.has(url),art=coverFor(item);return <li key={url} data-selected={checked} className="music-import-song-row">
      <label className="music-import-song">
       <input type="checkbox" checked={checked} onChange={e=>setSelected(value=>e.target.checked?[...value,url]:value.filter(v=>v!==url))}/>
       <div className="music-import-song-art" aria-hidden="true" style={{display:'grid',placeItems:'center'}}>
        {art?<img src={art} alt="" loading="lazy" style={{width:'100%',height:'100%',objectFit:'cover'}}/>:<Music size={20}/>}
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
        {isLocal?'Descargada':isQueued?'En cola':'Disponible'}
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
      {collection&&<button className="btn-secondary" disabled={busy||!selected.length||!listName.trim()} onClick={createCollection}><Plus size={15}/>Crear lista propia</button>}
      <button className="btn-secondary music-import-save" disabled={busy||!selected.length} onClick={()=>{void runOverSelection('save');}}><Plus size={15}/>Guardar en biblioteca</button>
      <button className="btn-primary" disabled={busy||!selected.length} onClick={()=>{void runOverSelection('download');}}><Download size={15}/>{selected.length===items.length?'Descargar todo':`Descargar (${selected.length})`}</button>
     </div>
    </footer>
   </div>}
  </section>;
}