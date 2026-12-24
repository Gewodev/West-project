import {filterArtistCatalog,orderArtistSongs} from './artistCatalog';
import {creditedArtist,artistKey} from './artistIdentity';
import {recordingUnavailable} from './recordingAvailability';
import {CURATED_GENRE_BUCKETS,inferUserTasteProfile,musicRecommendationSeeds,rankMusicRecommendations,readMusicSearchMemory,scoreMoodLabelAffinity} from './musicPreferences';
import {catalogFetch} from './musicNetwork';
import type {Track} from '../store/AppContext';
import {musicRelevance,cleanMusicQuery,curateSongs,musicPlayCount,nonMusicTitle,musicText} from './musicSearch';
import {cleanArtistName,extractArtistAndTitleFromYouTube,isJunkUploaderArtist} from './trackMetadataEnrich';
export type MusicSong={id:string;title:string;artist:string;artistId?:string;artistIds?:string[];album?:string;albumId?:string;duration:number;cover:string;provider:'youtube';playCount?:number};
export type MusicEntity={id:string;name:string;artist:string;cover:string;listeners?:number;kind:'artist'|'album'};
export type MusicResult={songs:MusicSong[];artists:MusicEntity[];albums:MusicEntity[];continuation?:string;correction?:string};
export type YtmExploreAlbum={id:string;title:string;artist:string;subtitle:string;cover:string;kind:'album'|'playlist'};
export type YtmExploreMood={label:string;browseId:string;params?:string;accent:string;subtitle?:string;personalized?:boolean;query?:string;seedArtists?:string[]};
export type YtmExploreFeed={quickPicks:MusicSong[];newReleases:YtmExploreAlbum[];trending:MusicSong[];moods:YtmExploreMood[];newVideos:MusicSong[];fetchedAt:number};
export type PersonalizedExploreShelf={id:string;title:string;subtitle?:string;artistName?:string;artistAvatar?:string;songs:MusicSong[]};
export type PersonalizedExploreFeed={forYou:MusicSong[];newSongs?:MusicSong[];artistShelves:PersonalizedExploreShelf[];moods:YtmExploreMood[];seedArtists:string[];rotation:number;updatedAt:number};
let session:Promise<any>|undefined;
const searchInFlight=new Map<string,Promise<MusicResult>>();
const sessions=new Map<string,any>(),cache=new Map<string,{time:number;value:MusicResult}>();
async function transport(input:RequestInfo|URL,init?:RequestInit){
 const request=input instanceof Request?input:undefined,url=request?.url||String(input),signal=init?.signal||request?.signal;
 const timeout=AbortSignal.timeout(20000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
 const body=init?.body??(request&&request.method!=='GET'&&request.method!=='HEAD'?await request.clone().arrayBuffer():undefined);
 const target=url.includes('/youtubei/')?url.replace('https://www.youtube.com/','https://music.youtube.com/'):url,headers=new Headers(init?.headers||request?.headers);
 headers.set('Origin','https://music.youtube.com');headers.set('Referer','https://music.youtube.com/');headers.set('User-Agent',navigator.userAgent);
 const options={...init,method:init?.method||request?.method,headers,body,signal:combined};
 try{const response=await catalogFetch(target,options);if(response.status===403)throw Error('El catálogo rechazó la consulta (HTTP 403).');return response;}catch(error){
  const reason=error instanceof Error?error.message:String(error);
  if(combined.aborted||!target.startsWith('https://music.youtube.com/youtubei/')||/429/.test(reason)||!/403|conectar|HTTPS|fetch|network/i.test(reason))throw error;
  // Only an alternate official endpoint; keep the selected proxy and TLS checks.
  const alternate=new Headers(headers);alternate.set('Origin','https://www.youtube.com');alternate.set('Referer','https://www.youtube.com/');
  return catalogFetch(target.replace('https://music.youtube.com/','https://www.youtube.com/'),{...options,headers:alternate});
 }
}

// The provider's prebundled browser entry preserves initialization order of
// circular namespace exports when Rollup creates the production chunks.
async function client(){if(!session)session=import('youtubei.js/web.bundle').then(async({Innertube,Log})=>{Log.setLevel(Log.Level.ERROR);return Innertube.create({lang:'es',location:'PE',retrieve_player:false,generate_session_locally:true,fetch:transport});}).catch(error=>{session=undefined;throw error;});return session;}
const title=(value:any)=>typeof value==='string'?value:String(value?.toString?.()||'');
const catalogPlays=(node:any)=>{const text=title(node.views)||(node.flex_columns||[]).map((column:any)=>title(column.title)).find((text:string)=>/reproducciones|views|plays|escuchas|streams/i.test(text))||'';return /\d/.test(text)?musicPlayCount(text):undefined;};
const isAvatarUrl=(url:string)=>/yt3\.ggpht\.com|googleusercontent\.com\/a[-/]/i.test(url);
const cover=(value:any,kind?:string,id?:string)=>{
 const raw=Array.isArray(value)?value:Array.isArray(value?.contents)?value.contents.flatMap((item:any)=>Array.isArray(item.image)?item.image:item.url?[item]:[]):Array.isArray(value?.image)?value.image:[];
 const valid=raw.filter((item:any)=>typeof item?.url==='string'&&item.url.startsWith('http'));
 const filtered=kind==='song'?valid.filter((item:any)=>!isAvatarUrl(item.url)):valid;
 const squareSong=kind==='song'?filtered.filter((item:any)=>item.width>0&&item.height>0&&Math.abs(item.width-item.height)<=Math.max(item.width,item.height)*0.15):[];
 const list=squareSong.length?squareSong:(filtered.length?filtered:valid);
 const picked=[...list].sort((a,b)=>(b.width||0)-(a.width||0))[0]?.url?.replace(/=w\d+[^?]*/, '=w544-h544-l90-rj')||'';
 if(kind==='song'&&(!picked||isAvatarUrl(picked))&&/^[\w-]{11}$/.test(id||''))return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
 return picked;
};
export function normalizeMusicNodes(nodes:any[]):MusicResult{
 const songs=new Map<string,MusicSong>(),artists=new Map<string,MusicEntity>(),albums=new Map<string,MusicEntity>();
 for(const n of nodes){const kind=n.item_type,rawArtist=(n.artists||[]).map((v:any)=>v.name).filter(Boolean).join(', '),id=n.id||n.endpoint?.payload?.browseId,rawName=title(n.title||n.name),image=cover(n.thumbnails||n.thumbnail,kind,id),duration=Number(n.duration?.seconds||0);
 const config=n.flex_columns?.[0]?.title?.runs?.[0]?.endpoint?.payload?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig;
 const officialVideo=kind==='video'&&config?.musicVideoType==='MUSIC_VIDEO_TYPE_OMV';
 const parsedMeta=(kind==='song'||officialVideo)&&(!rawArtist||isJunkUploaderArtist(rawArtist))
  ? extractArtistAndTitleFromYouTube(rawName,rawArtist)
  : null;
 const name=(parsedMeta?.title||rawName).trim();
 const artist=cleanArtistName(parsedMeta?.artist||rawArtist);
 if((kind==='song'||officialVideo)&&n.is_playable!==false&&n.is_available!==false&&(!n.playability_status?.status||n.playability_status.status==='OK')&&!recordingUnavailable(id)&&/^[\w-]{11}$/.test(id||'')&&name&&artist&&!isJunkUploaderArtist(artist)&&!nonMusicTitle(name,n.album?.name)&&duration>=20&&duration<=7200){
  const artwork=(officialVideo&&(!image||isAvatarUrl(image)))?`https://i.ytimg.com/vi/${id}/hqdefault.jpg`:(image||`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  if(artwork)songs.set(id,{id,title:name,artist,artistId:n.artists?.[0]?.channel_id,artistIds:(n.artists||[]).map((a:any)=>a.channel_id||a.id).filter((cid:unknown)=>typeof cid==='string'),album:n.album?.name,albumId:n.album?.id,duration,cover:artwork,provider:'youtube',playCount:catalogPlays(n)});
 }
 if(kind==='artist'&&id&&rawName&&n.endpoint?.payload?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType!=='MUSIC_PAGE_TYPE_USER_CHANNEL')artists.set(id,{id,name:rawName,artist:'',cover:image,listeners:/\d/.test(title(n.subtitle||n.subscribers))?musicPlayCount(title(n.subtitle||n.subscribers)):undefined,kind:'artist'});
 if(kind==='album'&&id&&rawName)albums.set(id,{id,name:rawName,artist:rawArtist,cover:image,kind:'album'});
 // Artist cards are returned separately from regular song shelves.
 if(n.type==='MusicCardShelf'&&n.on_tap?.payload?.browseId?.startsWith('UC')){const aid=n.on_tap.payload.browseId;artists.set(aid,{id:aid,name:rawName,artist:'',cover:cover(n.thumbnail,'artist',aid),kind:'artist'});}
 }
 return {songs:[...songs.values()],artists:[...artists.values()],albums:[...albums.values()]};
}
async function parsed(page:any,query='',fragment=false):Promise<MusicResult>{const {YTNodes}=await import('youtubei.js/web.bundle'),memo=page.page?.contents_memo||page.contents_memo;const nodes=[...(memo?.getType(YTNodes.MusicResponsiveListItem)||[]),...(memo?.getType(YTNodes.MusicTwoRowItem)||[]),...(memo?.getType(YTNodes.MusicCardShelf)||[]),...(Array.isArray(page.contents)?page.contents:[])];const result=normalizeMusicNodes(nodes);
 if(query){result.songs=curateSongs(result.songs,fragment?'':query);result.artists=result.artists.filter(a=>musicRelevance(query,a.name,'')>0).sort((a,b)=>musicRelevance(query,b.name,'')-musicRelevance(query,a.name,''));result.albums=result.albums.filter(a=>musicRelevance(query,a.name,a.artist)>0);}
 result.correction=title(page.did_you_mean?.corrected_query||page.showing_results_for?.corrected_query)||undefined;
 if(page.has_continuation&&page.getContinuation){const key=crypto.randomUUID();if(sessions.size>=10)sessions.delete(sessions.keys().next().value!);sessions.set(key,{page,query});result.continuation=key;}
 return result;
}
async function searchCatalogOperation(query:string,kind:'all'|'song'|'artist'|'album'='all',signal?:AbortSignal,refresh=false):Promise<MusicResult>{
 query=cleanMusicQuery(query);const key=kind+':'+query,hit=cache.get(key);
 if(hit&&!refresh&&Date.now()-hit.time<600000&&continuationAvailable(hit.value.continuation))return hit.value;
 const yt=await client();signal?.throwIfAborted();
 const [page,songsResult]=kind==='all'
  ? await Promise.all([
     yt.music.search(query.slice(0,200),{type:'all'}),
     searchMusicCatalog(query,'song',signal,refresh).catch(()=>null),
    ])
  : [await yt.music.search(query.slice(0,200),{type:kind}),null];
 signal?.throwIfAborted();
 const value=await parsed(page,query);
 if(kind==='all'){
  if(songsResult){
   const unique=new Map([...songsResult.songs,...value.songs].map(song=>[song.id,song]));
   value.songs=curateSongs([...unique.values()],query);
   value.continuation=songsResult.continuation||value.continuation;
  }
  value.artists.sort((a,b)=>musicRelevance(query,b.name,'')-musicRelevance(query,a.name,''));
 }
 if(cache.size>=48)cache.delete(cache.keys().next().value!);cache.set(key,{time:Date.now(),value});
 return value;
}
/** Share identical lookups; cancelling one subscriber never cancels another. */
export async function searchMusicCatalog(query:string,kind:'all'|'song'|'artist'|'album'='all',signal?:AbortSignal,refresh=false):Promise<MusicResult>{
 query=cleanMusicQuery(query);if(signal?.aborted)throw new DOMException('Cancelado','AbortError');
 const key=kind+':'+query;let task=searchInFlight.get(key);
 if(!task){task=searchCatalogOperation(query,kind,undefined,refresh);searchInFlight.set(key,task);const current=task;void task.finally(()=>{if(searchInFlight.get(key)===current)searchInFlight.delete(key);}).catch(()=>{});}
 if(!signal)return task;
 return new Promise((resolve,reject)=>{const abort=()=>{signal.removeEventListener('abort',abort);reject(new DOMException('Cancelado','AbortError'));};signal.addEventListener('abort',abort,{once:true});task!.then(value=>{signal.removeEventListener('abort',abort);if(signal.aborted)abort();else resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});if(signal.aborted)abort();});
}
const continuationResults=new Map<string,Promise<MusicResult>>();
function continuationAvailable(token?:string){return !token||sessions.has(token)||continuationResults.has(token);}
export async function moreMusicCatalog(key:string){
 let pending=continuationResults.get(key);if(pending)return pending;
 const saved=sessions.get(key);if(!saved)throw Error('Repite la búsqueda para cargar más resultados.');
 pending=(async()=>parsed(await saved.page.getContinuation(),saved.query))();
 if(continuationResults.size>=30)continuationResults.delete(continuationResults.keys().next().value!);continuationResults.set(key,pending);void pending.catch(()=>continuationResults.delete(key));return pending;
}
const artistCollections=new Map<string,{at:number;value:MusicResult}>();
const artistCursors=new Map<string,{entity:MusicEntity;tokens:string[]}>();
function artistCursor(entity:MusicEntity,tokens:(string|undefined)[]){
 const valid=[...new Set(tokens.filter((token):token is string=>!!token))];
 if(!valid.length)return undefined;
 if(artistCursors.size>=36)artistCursors.delete(artistCursors.keys().next().value!);
 const key=crypto.randomUUID();
 artistCursors.set(key,{entity,tokens:valid});
 return key;
}
export async function moreArtistMusicCatalog(key:string,signal?:AbortSignal){
 signal?.throwIfAborted();
 const saved=artistCursors.get(key);
 if(!saved)throw Error('Vuelve a abrir el artista para cargar más canciones.');
 const [token,...rest]=saved.tokens;
 const next=await moreMusicCatalog(token);
 const songs=await filterArtistCatalog(saved.entity,next.songs,signal);
 return {...next,songs,continuation:artistCursor(saved.entity,[...rest,next.continuation])};
}
export async function finishArtistMusicCatalog(songs:MusicSong[],cursor:string|undefined,signal:AbortSignal){
 const collected=[...songs];
 while(cursor){
  const page=await moreArtistMusicCatalog(cursor,signal);
  signal.throwIfAborted();
  collected.push(...page.songs);
  cursor=page.continuation;
 }
 return orderArtistSongs(collected);
}
export async function musicCollection(entity:MusicEntity,signal?:AbortSignal){
 signal?.throwIfAborted();if(!/^(UC|MPR)[\w-]{4,100}$/.test(entity.id))throw Error('Colección no válida.');
 const cached=entity.kind==='artist'?artistCollections.get(entity.id):undefined;if(cached&&Date.now()-cached.at<300000&&(!cached.value.continuation||artistCursors.get(cached.value.continuation)?.tokens.every(continuationAvailable)))return cached.value;
 const yt=await client(),page=await yt.actions.execute('/browse',{browseId:entity.id,client:'YTMUSIC',parse:true}),result=await parsed(page);
 if(entity.kind==='artist'){
  const {YTNodes}=await import('youtubei.js/web.bundle');
  // The artist's complete top-song playlist includes joint releases. The small
  // profile shelf and the first search page are previews, not the discography.
  const shelf=page.contents_memo?.getType(YTNodes.MusicShelf)?.find((row:any)=>row.endpoint?.payload?.browseId?.startsWith('VL'));
  let complete:MusicResult|undefined;try{if(shelf){signal?.throwIfAborted();complete=await parsed(await yt.music.getPlaylist(shelf.endpoint.payload.browseId));}}catch{signal?.throwIfAborted();}
  const songs=await searchMusicCatalog(entity.name,'song',signal);signal?.throwIfAborted();
  result.songs=await filterArtistCatalog(entity,[...new Map([...result.songs,...(complete?.songs||[]),...songs.songs].map(song=>[song.id,song])).values()],signal);
  result.continuation=artistCursor(entity,[complete?.continuation,songs.continuation]);
  if(artistCollections.size>=12)artistCollections.delete(artistCollections.keys().next().value!);artistCollections.set(entity.id,{at:Date.now(),value:result});
 }else{
  const {YTNodes}=await import('youtubei.js/web.bundle'),memo=page.contents_memo,header=memo?.getType(YTNodes.MusicResponsiveHeader)?.[0]||memo?.getType(YTNodes.MusicDetailHeader)?.[0],runs=header?.strapline_text_one?.runs||header?.subtitle?.runs||[],artists=runs.filter((run:any)=>run.endpoint?.payload?.browseId?.startsWith('UC')).map((run:any)=>({name:run.text,channel_id:run.endpoint.payload.browseId}));
  const rows=(memo?.getType(YTNodes.MusicResponsiveListItem)||[]).filter((row:any)=>row.duration?.seconds&&/^[\w-]{11}$/.test(row.id||''));
  result.songs=normalizeMusicNodes(rows.map((row:any)=>({item_type:'song',id:row.id,title:row.title,artists:row.artists?.length?row.artists:row.authors?.length?row.authors:artists.length?artists:entity.artist?[{name:entity.artist}]:[],duration:row.duration,thumbnails:[{url:entity.cover,width:600}],album:{id:entity.id,name:entity.name}}))).songs;
 }
 if(entity.kind!=='artist')result.songs=curateSongs(result.songs);
 return result;
}
export async function verifiedMusicSong(catalogId:string){const id=catalogId.replace(/^ytm:/,'');for(const {value} of cache.values()){const song=value.songs.find(s=>s.id===id);if(song)return song;}throw Error('Busca primero la canción para confirmar su identificador de catálogo.');}
let trendsPending:Promise<MusicResult>|undefined;
async function musicTrends(){
 const hit=cache.get('trends:PE');if(hit&&Date.now()-hit.time<900000)return hit.value;
 if(!trendsPending)trendsPending=(async()=>{
  const yt=await client(),explore=await yt.music.getExplore();let result=await parsed(explore);
  // Follow only a charts endpoint actually advertised by the provider.
  const charts=explore.top_buttons?.find((button:any)=>/charts|trending/i.test(button.endpoint?.payload?.browseId||''));
  if(charts?.endpoint)try{const chart=await parsed(await charts.endpoint.call(yt.actions,{client:'YTMUSIC',parse:true}));if(chart.songs.length)result={...chart,songs:curateSongs([...chart.songs,...result.songs])};}catch{/* Explore remains available when the chart is temporarily unavailable. */}
  cache.set('trends:PE',{time:Date.now(),value:result});return result;
 })().finally(()=>{trendsPending=undefined;});
 return trendsPending;
}
export async function musicRecommendations(tracks:Track[],history:string[]=[],playCounts:Record<string,number>={},signal?:AbortSignal){
 const seeds=musicRecommendationSeeds({tracks,history,playCounts});
 const trends=seeds.length?new Promise<MusicResult>(resolve=>{const empty={songs:[],artists:[],albums:[]},timer=setTimeout(()=>resolve(empty),1500);void musicTrends().then(value=>{clearTimeout(timer);resolve(value);},()=>{clearTimeout(timer);resolve(empty);});}):musicTrends();
 const responses=await Promise.allSettled([...seeds.map(name=>searchMusicCatalog(name,'song',signal)),trends]);
 if(signal?.aborted)throw new DOMException('Cancelado','AbortError');
 if(responses.every(response=>response.status==='rejected'))throw Error('No se pudo consultar el catálogo.');
 const songs=new Map<string,MusicSong>();for(const response of responses)if(response.status==='fulfilled')for(const song of response.value.songs)songs.set(song.id,song);
 if(!songs.size&&responses.some(response=>response.status==='rejected'))throw Error('No se pudo consultar el catálogo.');
 return {songs:curateSongs([...songs.values()]).slice(0,60),artists:[],albums:[]} as MusicResult;
}
export function songTrack(item:MusicSong):Omit<Track,'id'>{return {title:item.title,artist:item.artist,duration:item.duration,source:'youtube',catalogId:'ytm:'+item.id,artistCatalogIds:item.artistIds?.length?item.artistIds:item.artistId?[item.artistId]:undefined,url:'https://www.youtube.com/watch?v='+item.id,coverUrl:item.cover,isFavorite:false,listenedTime:0};}


if(typeof window!=='undefined')window.addEventListener('apheka:music-network-change',()=>{session=undefined;sessions.clear();cache.clear();searchInFlight.clear();});

export {transport as musicCatalogTransport};

/** Song-category search for a lyric fragment; final acceptance requires actual lyric verification. */
export async function searchLyricCatalog(phrase:string,signal:AbortSignal){
 const yt=await client();if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 const page=await yt.music.search(phrase.slice(0,200),{type:'song'});
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 return (await parsed(page,phrase,true)).songs.filter(song=>!recordingUnavailable(song.id));
}

export async function discoverArtists(preferences:{tracks:Track[];history?:string[];playCounts?:Record<string,number>},query:string,signal:AbortSignal):Promise<MusicResult>{
 const sameName=(a:string,b:string)=>artistKey(a).replace(/-/g,' ')===artistKey(b).replace(/-/g,' ');const explicit=query.trim(),seeds=explicit?[explicit]:musicRecommendationSeeds(preferences).slice(0,3),artists=new Map<string,MusicEntity>(),songs=new Map<string,MusicSong>();let succeeded=false;
 const add=(page:MusicResult)=>{succeeded=true;for(const song of page.songs)songs.set(song.id,song);for(const artist of page.artists)if(/^UC[\w-]{4,100}$/.test(artist.id)&&artist.name.trim())artists.set(artist.id,artist);};
 // Artist-category results already identify catalog profiles. Song-credit aliases
 // are verified on opening the profile, not used to hide discovery results.
 const lookups=await Promise.allSettled(seeds.map(seed=>searchMusicCatalog(seed,'artist',signal)));signal.throwIfAborted();for(const [index,page] of lookups.entries())if(page.status==='fulfilled')add(explicit?page.value:{...page.value,artists:page.value.artists.filter(artist=>sameName(artist.name,seeds[index])||creditedArtist(seeds[index],artist.name))});
 if(explicit&&!artists.size){try{add(await searchMusicCatalog(explicit,'all',signal));}catch{signal.throwIfAborted();}}
 if(!explicit){let trend:MusicResult|undefined;try{trend=await musicTrends();signal.throwIfAborted();add(trend);}catch{signal.throwIfAborted();}
  const names=[...new Set([...(trend?.songs||[]),...(trend?.albums||[])].flatMap(song=>song.artist.split(/,|;| feat\.? | ft\.? /i)).map(name=>name.trim()).filter(Boolean))].filter(name=>!seeds.some(seed=>artistKey(seed)===artistKey(name))).slice(0,5);
  if(artists.size<12){const extra=await Promise.allSettled(names.map(name=>searchMusicCatalog(name,'artist',signal)));signal.throwIfAborted();for(const [index,page] of extra.entries())if(page.status==='fulfilled')add({...page.value,artists:page.value.artists.filter(artist=>sameName(artist.name,names[index])||creditedArtist(names[index],artist.name))});}
 }
 if(!succeeded)throw Error('No se pudo consultar el catálogo de artistas. Revisa la conexión o vuelve a intentarlo.');
 const exact=explicit?[...artists.values()].filter(artist=>sameName(artist.name,explicit)):[],exactKnown=exact.filter(artist=>artist.listeners===undefined||artist.listeners>=1000);const list=(exact.length?(exactKnown.length?exactKnown:exact):[...artists.values()]).filter(artist=>explicit||artist.listeners===undefined||artist.listeners>=1000);if(!explicit)list.sort((a,b)=>Number(seeds.some(seed=>artistKey(seed)===artistKey(b.name)))-Number(seeds.some(seed=>artistKey(seed)===artistKey(a.name)))||(b.listeners||0)-(a.listeners||0));if(explicit)list.sort((a,b)=>Number(artistKey(b.name)===artistKey(explicit))-Number(artistKey(a.name)===artistKey(explicit))||musicRelevance(explicit,b.name,'')-musicRelevance(explicit,a.name,''));
 return {songs:[...songs.values()],artists:list.slice(0,18),albums:[]};
}


const YTM_MOOD_ACCENTS=['#ef233c','#06b6d4','#f59e0b','#16a34a','#8b5cf6','#ec4899','#3b82f6','#14b8a6','#f97316','#84cc16'];
const ytmMoodCache=new Map<string,{at:number;value:{playlists:YtmExploreAlbum[];songs:MusicSong[]}}>();
const ytmCollectionCache=new Map<string,{at:number;songs:MusicSong[]}>();
let exploreCache:{at:number;value:YtmExploreFeed}|undefined;

function rawThumbUrl(node:any,videoId?:string):string{
 const raw=node?.thumbnail?.contents||node?.thumbnail||node?.thumbnails||[];
 const list=Array.isArray(raw)?raw:[];
 const picked=[...list].filter((x:any)=>typeof x?.url==='string'&&x.url.startsWith('http')).sort((a:any,b:any)=>(b.width||0)-(a.width||0))[0]?.url||'';
 if(picked&&!isAvatarUrl(picked))return picked.replace(/=w\d+[^?]*/,'=w544-h544-l90-rj');
 if(videoId&&/^[\w-]{11}$/.test(videoId))return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
 return '';
}

function cleanBulletMeta(raw:string):string{
 return raw.split('•').map(s=>s.replace(/\b(?:álbum|album|single|ep|vídeo|video|lista de reproducción|playlist|youtube music|\d[\d.,\s]*[MK]?\s*(?:de\s+)?(?:visualizaciones|views|reproducciones))\b/gi,'').trim()).filter(Boolean).join(', ');
}

function nodeArtistText(node:any):{artist:string;artistId?:string;artistIds?:string[]}{
 const creds=(node?.artists?.length?node.artists:node?.authors?.length?node.authors:[]).filter((a:any)=>a?.name);
 if(creds.length){
  return {
   artist:creds.map((a:any)=>a.name).join(', '),
   artistId:creds[0]?.channel_id||creds[0]?.endpoint?.payload?.browseId,
   artistIds:creds.map((a:any)=>a.channel_id||a.endpoint?.payload?.browseId).filter((id:unknown)=>typeof id==='string'),
  };
 }
 const flex1=title(node?.flex_columns?.[1]?.title);
 const sub=title(node?.subtitle);
 const candidate=cleanBulletMeta(flex1||sub);
 return {artist:candidate||'YouTube Music'};
}

function nodeToPlayableSong(node:any):MusicSong|null{
 const id=String(node?.id||node?.endpoint?.payload?.videoId||node?.overlay?.content?.endpoint?.payload?.videoId||'').trim();
 if(!/^[\w-]{11}$/.test(id)||recordingUnavailable(id))return null;
 const rawTitle=title(node?.title||node?.flex_columns?.[0]?.title||node?.name).trim();
 if(!rawTitle||nonMusicTitle(rawTitle,node?.album?.name))return null;
 const meta=nodeArtistText(node);
 const parsedMeta=extractArtistAndTitleFromYouTube(rawTitle,meta.artist);
 const duration=Number(node?.duration?.seconds||0);
 const coverUrl=rawThumbUrl(node,id);
 if(!coverUrl)return null;
 return {
  id,
  title:parsedMeta.title||rawTitle,
  artist:parsedMeta.artist||meta.artist,
  artistId:meta.artistId,
  artistIds:meta.artistIds,
  album:title(node?.album?.name)||undefined,
  albumId:node?.album?.id||undefined,
  duration,
  cover:coverUrl,
  provider:'youtube',
  playCount:catalogPlays(node),
 };
}

export async function fetchYouTubeMusicExplore(
 preferences:{tracks:Track[];history?:string[];playCounts?:Record<string,number>},
 signal?:AbortSignal,
):Promise<YtmExploreFeed>{
 if(exploreCache&&Date.now()-exploreCache.at<900_000)return exploreCache.value;
 const yt=await client();
 signal?.throwIfAborted();
 const [exploreRes,recsRes,homeRes]=await Promise.allSettled([
  yt.music.getExplore(),
  musicRecommendations(preferences.tracks,preferences.history,preferences.playCounts,signal),
  yt.music.getHomeFeed().catch(()=>null),
 ]);
 signal?.throwIfAborted();
 if(exploreRes.status==='rejected'&&recsRes.status==='rejected'){
  throw Error('No se pudo cargar Explorar de YouTube Music.');
 }

 const explore=exploreRes.status==='fulfilled'?exploreRes.value:null;
 const sections:any[]=Array.isArray(explore?.sections)?explore.sections:[];
 const newReleases:YtmExploreAlbum[]=[];
 const trending:MusicSong[]=[];
 const moods:YtmExploreMood[]=[];
 const newVideos:MusicSong[]=[];
 const seenRel=new Set<string>(),seenTrend=new Set<string>(),seenVid=new Set<string>();

 for(const section of sections){
  const heading=title(section?.header?.title||section?.title).toLowerCase();
  const items:any[]=Array.isArray(section?.contents)?section.contents:Array.isArray(section?.items)?section.items:[];
  if(/ánimo|animo|géneros|generos|moods|genres/.test(heading)){
   items.forEach((btn:any,idx:number)=>{
    const label=title(btn?.button_text||btn?.title).trim();
    const browseId=String(btn?.endpoint?.payload?.browseId||'').trim();
    const params=typeof btn?.endpoint?.payload?.params==='string'?btn.endpoint.payload.params:undefined;
    if(label&&browseId&&moods.length<24){
     moods.push({label,browseId,params,accent:YTM_MOOD_ACCENTS[idx%YTM_MOOD_ACCENTS.length]});
    }
   });
   continue;
  }
  if(/álbum|album|single|lanzamiento|release/.test(heading)){
   for(const it of items){
    const bid=String(it?.endpoint?.payload?.browseId||it?.id||'').trim();
    const name=title(it?.title||it?.name).trim();
    if(!bid||!name||seenRel.has(bid))continue;
    seenRel.add(bid);
    const kind:'album'|'playlist'=/^(VL|PL|RDCLAK)/.test(bid)?'playlist':'album';
    const meta=nodeArtistText(it);
    const sub=title(it?.subtitle).trim();
    const coverImg=rawThumbUrl(it);
    if(coverImg)newReleases.push({id:bid,title:name,artist:meta.artist,subtitle:sub||(kind==='album'?'Álbum':'Lista'),cover:coverImg,kind});
   }
   continue;
  }
  if(/tendencia|chart|trending|popular/.test(heading)){
   for(const it of items){
    const song=nodeToPlayableSong(it);
    if(song&&!seenTrend.has(song.id)){seenTrend.add(song.id);trending.push(song);}
   }
   continue;
  }
  if(/v[ií]deo|music video/.test(heading)){
   for(const it of items){
    const song=nodeToPlayableSong(it);
    if(song&&!seenVid.has(song.id)){seenVid.add(song.id);newVideos.push(song);}
   }
  }
 }

 const quickMap=new Map<string,MusicSong>();
 if(homeRes.status==='fulfilled'&&homeRes.value?.sections){
  for(const sec of homeRes.value.sections){
   for(const it of (sec?.contents||sec?.items||[])){
    const song=nodeToPlayableSong(it);
    if(song&&!quickMap.has(song.id))quickMap.set(song.id,song);
    if(quickMap.size>=12)break;
   }
   if(quickMap.size>=12)break;
  }
 }
 if(recsRes.status==='fulfilled'){
  for(const song of recsRes.value.songs){
   if(!quickMap.has(song.id))quickMap.set(song.id,song);
   if(quickMap.size>=20)break;
  }
 }
 const feed:YtmExploreFeed={
  quickPicks:[...quickMap.values()].slice(0,16),
  newReleases:newReleases.slice(0,16),
  trending:trending.slice(0,16),
  moods,
  newVideos:newVideos.slice(0,16),
  fetchedAt:Date.now(),
 };
 exploreCache={at:Date.now(),value:feed};
 return feed;
}

export async function fetchYouTubeMusicMoodCategory(
 browseId:string,
 params?:string,
 signal?:AbortSignal,
):Promise<{playlists:YtmExploreAlbum[];songs:MusicSong[]}>{
 const key=`${browseId}:${params||''}`;
 const hit=ytmMoodCache.get(key);
 if(hit&&Date.now()-hit.at<900_000)return hit.value;
 const yt=await client();
 signal?.throwIfAborted();
 const page=await yt.actions.execute('/browse',{browseId,...(params?{params}:{}),client:'YTMUSIC',parse:true});
 signal?.throwIfAborted();
 const {YTNodes}=await import('youtubei.js/web.bundle');
 const memo=page?.contents_memo;
 const twoRows:any[]=memo?.getType?.(YTNodes.MusicTwoRowItem)||[];
 const listRows:any[]=memo?.getType?.(YTNodes.MusicResponsiveListItem)||[];
 const playlists:YtmExploreAlbum[]=[];
 const seenPl=new Set<string>();
 for(const row of twoRows){
  const bid=String(row?.endpoint?.payload?.browseId||row?.id||'').trim();
  const name=title(row?.title||row?.name).trim();
  if(!bid||!name||seenPl.has(bid))continue;
  if(!/^(VL|PL|RDCLAK|MPRE)/.test(bid))continue;
  seenPl.add(bid);
  const coverImg=rawThumbUrl(row);
  const kind:'album'|'playlist'=bid.startsWith('MPRE')?'album':'playlist';
  playlists.push({
   id:bid,
   title:name,
   artist:cleanBulletMeta(title(row?.subtitle))||'YouTube Music',
   subtitle:title(row?.subtitle)||'Lista de YouTube Music',
   cover:coverImg,
   kind,
  });
 }
 const songs:MusicSong[]=[];
 const seenSongs=new Set<string>();
 for(const row of listRows){
  const song=nodeToPlayableSong(row);
  if(song&&!seenSongs.has(song.id)){seenSongs.add(song.id);songs.push(song);}
 }
 const value={playlists:playlists.slice(0,30),songs:songs.slice(0,30)};
 if(ytmMoodCache.size>=24)ytmMoodCache.delete(ytmMoodCache.keys().next().value!);
 ytmMoodCache.set(key,{at:Date.now(),value});
 return value;
}

export async function fetchYouTubeMusicCollectionTracks(
 id:string,
 kind:'album'|'playlist',
 fallbackCover='',
 fallbackArtist='',
 signal?:AbortSignal,
):Promise<MusicSong[]>{
 const cleanId=id.trim();
 if(!/^(?:VL|PL|RD|OL|UU|LL|MPRE)[\w-]{2,120}$/.test(cleanId))throw Error('Colección no válida.');
 const cacheKey=`${kind}:${cleanId}`;
 const hit=ytmCollectionCache.get(cacheKey);
 if(hit&&Date.now()-hit.at<900_000)return hit.songs;
 const yt=await client();
 signal?.throwIfAborted();
 let rawRows:any[]=[];
 let headerArtist=fallbackArtist;
 let headerCover=fallbackCover;
 if(kind==='album'||cleanId.startsWith('MPRE')){
  const al=await yt.music.getAlbum(cleanId);
  signal?.throwIfAborted();
  rawRows=Array.isArray(al?.contents)?al.contents:[];
  const headerSubtitle=cleanBulletMeta(title((al as any)?.header?.subtitle));
  if(!headerArtist&&headerSubtitle)headerArtist=headerSubtitle;
  const hThumb=rawThumbUrl((al as any)?.header);
  if(hThumb)headerCover=hThumb;
 }else{
  const pl=await yt.music.getPlaylist(cleanId);
  signal?.throwIfAborted();
  rawRows=Array.isArray(pl?.items)?pl.items:Array.isArray((pl as any)?.contents)?(pl as any).contents:[];
 }
 const songs:MusicSong[]=[];
 const seen=new Set<string>();
 for(const row of rawRows){
  const song=nodeToPlayableSong({
   ...row,
   artists:row?.artists?.length?row.artists:row?.authors?.length?row.authors:headerArtist?[{name:headerArtist}]:undefined,
  });
  if(!song||seen.has(song.id))continue;
  seen.add(song.id);
  songs.push({...song,cover:song.cover||headerCover});
 }
 if(ytmCollectionCache.size>=30)ytmCollectionCache.delete(ytmCollectionCache.keys().next().value!);
 ytmCollectionCache.set(cacheKey,{at:Date.now(),songs});
 return songs;
}

let cachedExploreMoods:{at:number;moods:YtmExploreMood[]}|undefined;

async function fetchMoodChipsOnly(signal?:AbortSignal):Promise<YtmExploreMood[]>{
 if(cachedExploreMoods&&Date.now()-cachedExploreMoods.at<3600_000)return cachedExploreMoods.moods;
 const yt=await client();
 signal?.throwIfAborted();
 const explore=await yt.music.getExplore();
 signal?.throwIfAborted();
 const sections:any[]=Array.isArray(explore?.sections)?explore.sections:[];
 const moods:YtmExploreMood[]=[];
 for(const section of sections){
  const heading=title(section?.header?.title||section?.title).toLowerCase();
  if(!/ánimo|animo|géneros|generos|moods|genres/.test(heading))continue;
  const items:any[]=Array.isArray(section?.contents)?section.contents:Array.isArray(section?.items)?section.items:[];
  items.forEach((btn:any,idx:number)=>{
   const label=title(btn?.button_text||btn?.title).trim();
   const browseId=String(btn?.endpoint?.payload?.browseId||'').trim();
   const params=typeof btn?.endpoint?.payload?.params==='string'?btn.endpoint.payload.params:undefined;
   if(label&&browseId&&moods.length<18){
    moods.push({label,browseId,params,accent:YTM_MOOD_ACCENTS[idx%YTM_MOOD_ACCENTS.length]});
   }
  });
 }
 cachedExploreMoods={at:Date.now(),moods};
 return moods;
}

function songRecordingKey(song:Pick<MusicSong,'title'|'artist'>):string{
 return `${cleanMusicQuery(song.title)}|${artistKey(song.artist)}`;
}

function preferHigherQualitySong(a:MusicSong,b:MusicSong):MusicSong{
 const score=(s:MusicSong)=>
  (s.cover&&!s.cover.includes('i.ytimg.com')?10:0)+
  Math.min(5,Math.log10(1+(s.playCount||0)))+
  (s.duration>=60&&s.duration<=420?1:0);
 return score(b)>score(a)?b:a;
}

export async function fetchPersonalizedYouTubeExplore(
 preferences:{
  tracks:Track[];
  history?:string[];
  playCounts?:Record<string,number>;
  linkedItems?:Array<{id?:string;title:string;artist:string;isFavorite?:boolean;avatar?:string}>;
  savedArtists?:Array<{name:string;imageUrl?:string}>;
 },
 rotationSeed=0,
 signal?:AbortSignal,
):Promise<PersonalizedExploreFeed>{
 const avatarByArtist=new Map<string,string>();
 for(const sa of preferences.savedArtists||[]){
  const ak=artistKey(sa.name);
  if(ak&&sa.imageUrl&&!avatarByArtist.has(ak))avatarByArtist.set(ak,sa.imageUrl);
 }
 for(const li of preferences.linkedItems||[]){
  const ak=artistKey(li.artist);
  if(ak&&li.avatar&&!avatarByArtist.has(ak))avatarByArtist.set(ak,li.avatar);
 }

 const mergedTracks:Track[]=[...preferences.tracks];
 const seenKeys=new Set(mergedTracks.map(t=>`${musicText(t.title)}|${musicText(t.artist)}`));
 for(const li of preferences.linkedItems||[]){
  const parsed=extractArtistAndTitleFromYouTube(li.title,li.artist);
  if(!parsed.artist||isJunkUploaderArtist(parsed.artist))continue;
  const k=`${musicText(parsed.title)}|${musicText(parsed.artist)}`;
  if(seenKeys.has(k))continue;
  seenKeys.add(k);
  mergedTracks.push({
   id:`linked_${li.id||mergedTracks.length}`,
   title:parsed.title,
   artist:parsed.artist,
   source:'youtube',
   url:li.id?`https://www.youtube.com/watch?v=${li.id}`:'',
   duration:180,
   isFavorite:Boolean(li.isFavorite),
   listenedTime:li.isFavorite?420:120,
   librarySaved:true,
  });
 }

 const mergedPrefs={
  tracks:mergedTracks,
  history:preferences.history,
  playCounts:preferences.playCounts,
  savedArtists:(preferences.savedArtists||[]).map(a=>a.name),
 };
 const searches=readMusicSearchMemory();
 const profile=inferUserTasteProfile(mergedPrefs,searches);
 const rawSeeds=musicRecommendationSeeds(mergedPrefs,searches);

 const candidateSeeds:string[]=[];
 const seenSeed=new Set<string>();
 const pushSeed=(s?:string)=>{
  const clean=String(s||'').trim();
  if(!clean||isJunkUploaderArtist(clean))return;
  const k=cleanMusicQuery(clean);
  if(!k||seenSeed.has(k))return;
  seenSeed.add(k);
  candidateSeeds.push(clean);
 };
 for(const a of profile.topArtists)pushSeed(a.name);
 for(const s of rawSeeds)pushSeed(s);
 for(const s of searches)pushSeed(s.query);
 if(candidateSeeds.length<3){
  for(const b of profile.genreBuckets){
   if(b.personalized)pushSeed(b.query);
  }
 }

 const step=Math.max(0,Math.floor(rotationSeed));
 const rotate=<T,>(arr:T[],offset:number):T[]=>arr.length<=1?arr:[...arr.slice(offset%arr.length),...arr.slice(0,offset%arr.length)];
 const rotatedSeeds=rotate(candidateSeeds,step*2);
 const activeSeeds=rotatedSeeds.slice(0,5);
 const rankedArtistNames=profile.topArtists.map(a=>a.name).filter(name=>!isJunkUploaderArtist(name));
 const shelfArtistPool=rotate(rankedArtistNames,step).slice(0,2);

 const topGenreBucket=profile.genreBuckets.find(b=>b.personalized);
 const freshQueries=[
  activeSeeds[0]?`${activeSeeds[0]} nueva canción`:'estrenos música latina',
  topGenreBucket?`lanzamientos ${topGenreBucket.label}`:'nuevas canciones recomendadas',
 ].slice(0,2);

 const [seedResults,freshResults]=await Promise.all([
  Promise.allSettled(
   (activeSeeds.length?activeSeeds:['música recomendada']).map(q=>searchMusicCatalog(q,'song',signal,step>0))
  ),
  Promise.allSettled(
   freshQueries.map(q=>searchMusicCatalog(q,'song',signal,step>0))
  ),
 ]);
 signal?.throwIfAborted();

 const byId=new Map<string,MusicSong>();
 const byRecording=new Map<string,MusicSong>();
 for(const r of seedResults){
  if(r.status!=='fulfilled')continue;
  for(const song of r.value.songs){
   if(!song?.id||recordingUnavailable(song.id)||nonMusicTitle(song.title,song.album))continue;
   if(isJunkUploaderArtist(song.artist))continue;
   if(!byId.has(song.id))byId.set(song.id,song);
   const rKey=songRecordingKey(song);
   if(rKey&&rKey!=='|'){
    const prev=byRecording.get(rKey);
    byRecording.set(rKey,prev?preferHigherQualitySong(prev,song):song);
   }
  }
 }
 const uniqueSongs=byRecording.size?[...byRecording.values()]:[...byId.values()];

 const curated=curateSongs(uniqueSongs);
 const ranked=rankMusicRecommendations(curated,mergedPrefs,searches);
 if(!ranked.length){
  throw Error('No se pudieron cargar recomendaciones personalizadas.');
 }

 // Balance For You carousel across top artists + fresh discoveries (up to 12 tracks)
 const startIdx=ranked.length>12?(step*6)%ranked.length:0;
 const cycled=[...ranked.slice(startIdx),...ranked.slice(0,startIdx)];
 const perArtist=new Map<string,number>();
 const forYou:MusicSong[]=[];
 const forYouKeys=new Set<string>();
 for(const song of cycled){
  const ak=artistKey(song.artist)||song.id;
  const rKey=songRecordingKey(song);
  if((perArtist.get(ak)||0)>=2||forYouKeys.has(rKey))continue;
  perArtist.set(ak,(perArtist.get(ak)||0)+1);
  forYouKeys.add(rKey);
  forYou.push(song);
  if(forYou.length>=12)break;
 }

 // Algorithmic fresh tracks not already saved in library and distinct from For You
 const forYouIds=new Set(forYou.map(s=>s.id));
 const knownLibraryKeys=new Set(mergedTracks.map(t=>`${musicText(t.title)}|${artistKey(t.artist)}`));
 const freshPoolMap=new Map<string,MusicSong>();
 for(const r of freshResults){
  if(r.status!=='fulfilled')continue;
  for(const song of r.value.songs){
   if(!song?.id||recordingUnavailable(song.id)||nonMusicTitle(song.title,song.album)||isJunkUploaderArtist(song.artist))continue;
   const rKey=songRecordingKey(song);
   if(!freshPoolMap.has(rKey))freshPoolMap.set(rKey,song);
  }
 }
 const freshCandidates=rankMusicRecommendations(curateSongs([...freshPoolMap.values()]),mergedPrefs,searches);
 const newSongs:MusicSong[]=[];
 const newSongKeys=new Set<string>();
 const pushNewSong=(song:MusicSong)=>{
  if(newSongs.length>=12||forYouIds.has(song.id))return;
  const rKey=songRecordingKey(song);
  if(!rKey||newSongKeys.has(rKey)||forYouKeys.has(rKey))return;
  const libKey=`${musicText(song.title)}|${artistKey(song.artist)}`;
  if(knownLibraryKeys.has(libKey))return;
  newSongKeys.add(rKey);
  newSongs.push(song);
 };
 for(const song of freshCandidates)pushNewSong(song);
 for(const song of ranked)pushNewSong(song);

 // Up to 2 artist carousels, up to 10 tracks each, prioritizing tracks not shown in For You
 const artistShelves:PersonalizedExploreShelf[]=[];
 for(let i=0;i<shelfArtistPool.length;i++){
  const artistName=shelfArtistPool[i];
  const ak=artistKey(artistName);
  const matching=ranked.filter(s=>creditedArtist(s.artist,artistName)||artistKey(s.artist)===ak);
  const shelfOffset=matching.length>6?(step*3)%matching.length:0;
  const rotMatch=[...matching.slice(shelfOffset),...matching.slice(0,shelfOffset)];
  const freshFirst=rotMatch.filter(s=>!forYouIds.has(s.id));
  const picked=(freshFirst.length>=4?freshFirst:[...freshFirst,...rotMatch.filter(s=>forYouIds.has(s.id))]).slice(0,10);
  if(picked.length>0){
   artistShelves.push({
    id:`shelf_${i}_${ak}`,
    title:`Porque escuchas a ${artistName}`,
    subtitle:'Selección basada en tu historial',
    artistName,
    artistAvatar:avatarByArtist.get(ak),
    songs:picked,
   });
  }
 }

 return {
  forYou,
  newSongs,
  artistShelves,
  moods:[],
  seedArtists:activeSeeds.slice(0,3),
  rotation:step,
  updatedAt:Date.now(),
 };
}

export async function fetchPersonalizedMoodCategory(
 mood:YtmExploreMood,
 preferences:{tracks:Track[];history?:string[];playCounts?:Record<string,number>},
 signal?:AbortSignal,
):Promise<{playlists:YtmExploreAlbum[];songs:MusicSong[]}>{
 let playlists:YtmExploreAlbum[]=[];
 let initialSongs:MusicSong[]=[];

 if(mood.browseId&&!mood.browseId.startsWith('west_genre:')){
  try{
   const official=await fetchYouTubeMusicMoodCategory(mood.browseId,mood.params,signal);
   playlists=official.playlists;
   initialSongs=official.songs;
  }catch(err){
   if(signal?.aborted)throw err;
  }
 }

 let catalogSongs:MusicSong[]=[];
 if(mood.browseId.startsWith('west_genre:')||initialSongs.length<12){
  const queries=[mood.query||mood.label];
  if(mood.seedArtists?.length){
   queries.push(`${mood.label} ${mood.seedArtists[0]}`);
  }
  const results=await Promise.allSettled(
   queries.map(q=>searchMusicCatalog(q,'song',signal))
  );
  signal?.throwIfAborted();
  for(const res of results){
   if(res.status==='fulfilled'){
    catalogSongs.push(...res.value.songs);
   }
  }
 }

 const mergedMap=new Map<string,MusicSong>();
 for(const s of [...initialSongs,...catalogSongs]){
  if(!s?.id||recordingUnavailable(s.id)||nonMusicTitle(s.title,s.album)||isJunkUploaderArtist(s.artist))continue;
  const rKey=songRecordingKey(s);
  if(!mergedMap.has(rKey))mergedMap.set(rKey,s);
 }
 const filtered=[...mergedMap.values()];
 const ranked=filtered.length?rankMusicRecommendations(curateSongs(filtered),preferences):[];

 if(!playlists.length&&!ranked.length){
  throw Error('No se encontraron canciones para esta categoría en este momento.');
 }

 return {
  playlists,
  songs:ranked.slice(0,36),
 };
}

const officialVideosCache=new Map<string,string[]>();
const ALWAYS_REJECT_MV_RE=/\b(?:official\s*audio|audio\s*oficial|full\s*audio|album\s*audio|\(audio\)|\[audio\]|audio\s*track|lyric\s*video|video\s*lyric|official\s*lyric|video\s*letra|letra\s*oficial|con\s*letra|sub\s*esp(?:a[nñ]ol|anol)?|subtitulad[oa]s?|traducid[oa]s?|visuali[sz]er|cover\s*art|8d\s*audio|fan\s*video|fan\s*edit|1\s*hour|type\s*beat|prod\.|full\s*album|playlist|dance\s*practice|making\s*of|behind\s*the\s*scenes|interview|entrevista|podcast|gameplay|en\s*espa[nñ]ol)\b/i;
const NON_VIDEO_HINT_RE=/\b(?:lyrics?|letra|karaoke|instrumental|slowed|reverb|nightcore|sped\s*up|speed\s*up|mashup|cover|remix|live|en\s+vivo|reacci[oó]n|reaction|tutorial|piano|8d|teaser|trailer|shorts?|tiktok|edit|status|amv|gmv|loop|snippet)\b/i;

function parseDurationText(raw?:string):number{
 const clean=String(raw||'').trim();
 if(!clean)return 0;
 const parts=clean.split(':').map(Number);
 if(parts.some(n=>!Number.isFinite(n)))return 0;
 if(parts.length===3)return parts[0]*3600+parts[1]*60+parts[2];
 if(parts.length===2)return parts[0]*60+parts[1];
 return 0;
}

function readRunsText(obj:any):string{
 if(!obj)return '';
 if(typeof obj.simpleText==='string')return obj.simpleText;
 if(Array.isArray(obj.runs))return obj.runs.map((r:any)=>String(r?.text||'')).join('');
 return '';
}

function collectVideoRenderers(node:any,out:any[],depth=0){
 if(!node||typeof node!=='object'||depth>16||out.length>=28)return;
 if(node.videoRenderer&&typeof node.videoRenderer==='object'){
  out.push(node.videoRenderer);
  return;
 }
 if(Array.isArray(node)){
  for(const item of node)collectVideoRenderers(item,out,depth+1);
  return;
 }
 for(const val of Object.values(node)){
  if(val&&typeof val==='object')collectVideoRenderers(val,out,depth+1);
 }
}

function scoreVideoTitleArtist(
 wantTitle:string,
 wantArtist:string,
 candTitle:string,
 candOwner:string,
 duration?:number,
 candDur=0,
 badges:string[]=[]
):number{
 const queryNorm=musicText(`${wantTitle} ${wantArtist}`);
 if(ALWAYS_REJECT_MV_RE.test(candTitle))return 0;
 // Reject unwanted variants unless explicitly present in the track's own title/artist
 const hintMatch=candTitle.match(NON_VIDEO_HINT_RE);
 if(hintMatch){
  const word=musicText(hintMatch[0]);
  if(word&&!queryNorm.includes(word))return 0;
 }
 if(/\s-\s*Topic$/i.test(candOwner)||isJunkUploaderArtist(candOwner))return 0;
 if(candDur>0&&duration&&duration>15&&Math.abs(candDur-duration)>60)return 0;

 const parsed=extractArtistAndTitleFromYouTube(candTitle,candOwner);
 const cleanWantT=cleanMusicQuery(wantTitle);
 const cleanWantA=cleanArtistName(wantArtist);
 const cleanCandT=cleanMusicQuery(parsed.title||candTitle);
 const cleanCandA=cleanArtistName(parsed.artist||candOwner);
 const cleanOwner=cleanArtistName(candOwner);

 const baseQ=[cleanWantT,cleanWantA].filter(Boolean).join(' ');
 const relTitle=musicRelevance(cleanWantT,cleanCandT,'');
 const relFull=musicRelevance(baseQ,candTitle,cleanCandA||cleanOwner);
 const titleTokens=musicText(cleanWantT).split(' ').filter(Boolean);
 const candTextAll=musicText(`${cleanCandT} ${candTitle}`);
 const titleHitCount=titleTokens.filter(t=>candTextAll.includes(t)).length;
 const titleCoverage=titleTokens.length?titleHitCount/titleTokens.length:0;
 if(relTitle<=0&&relFull<=0&&titleCoverage<0.75)return 0;

 let artistScore=0;
 let ownerMatchesArtist=false;
 if(cleanWantA){
  const aWantNorm=musicText(cleanWantA);
  const aOwnerNorm=musicText(cleanOwner);
  const aCandNorm=musicText(cleanCandA);
  if(creditedArtist(cleanOwner,cleanWantA)||aOwnerNorm===aWantNorm||aOwnerNorm.includes(aWantNorm)||aWantNorm.includes(aOwnerNorm)){
   artistScore=36;
   ownerMatchesArtist=true;
  }else if(creditedArtist(cleanCandA,cleanWantA)||aCandNorm.includes(aWantNorm)||musicText(candTitle).includes(aWantNorm)){
   artistScore=24;
  }else{
   return 0;
  }
 }

 const isOmvType=badges.some(b=>b==='MUSIC_VIDEO_TYPE_OMV');
 const isOfficialBadge=badges.some(b=>/official artist|oficial|verificado|verified/i.test(b));
 const hasMvTitleKeyword=/\b(?:official\s*(?:music\s*)?video|music\s*video|video\s*oficial|videoclip|video\s*musical|m\/v|mv)\b/i.test(candTitle);
 const officialTitleHint=/\b(?:official\s*(?:music\s*)?video|music\s*video|video\s*oficial|videoclip|video\s*musical)\b/i.test(candTitle)?26
  :/\b(?:m\/v|mv)\b/i.test(candTitle)?18:0;
 const vevoBoost=/vevo$/i.test(candOwner)?20:0;
 // Require an authentic verified music video signal (OMV classification, Vevo official clip, or explicit Official Video from artist/verified channel).
 const hasVerifiedMvSignal=
  isOmvType||
  (vevoBoost>0)||
  (officialTitleHint>=20&&(ownerMatchesArtist||isOfficialBadge||!cleanWantA))||
  (isOfficialBadge&&hasMvTitleKeyword);
 if(!hasVerifiedMvSignal){
  return 0;
 }
 const durBonus=candDur>0&&duration&&duration>15&&Math.abs(candDur-duration)<=12?14:candDur>0&&duration&&Math.abs(candDur-duration)<=28?6:0;
 return Math.max(relTitle,relFull)+titleCoverage*30+artistScore+(isOfficialBadge?34:0)+(isOmvType?24:0)+officialTitleHint+vevoBoost+durBonus;
}

async function searchYouTubeOfficialVideos(
 query:string,
 trackTitle:string,
 trackArtist:string,
 duration?:number,
 signal?:AbortSignal,
 excludeId?:string
):Promise<Array<{id:string;score:number;isOmv:boolean}>>{
 try{
  const sig=signal?AbortSignal.any([signal,AbortSignal.timeout(4800)]):AbortSignal.timeout(4800);
  const res=await catalogFetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false',{
   method:'POST',
   headers:{'Content-Type':'application/json','Origin':'https://www.youtube.com','Referer':'https://www.youtube.com/'},
   body:JSON.stringify({
    query,
    params:'EgIQAQ%3D%3D',
    context:{client:{clientName:'WEB',clientVersion:'2.20250317.01.00',hl:'es',gl:'PE'}},
   }),
   signal:sig,
  });
  if(!res.ok)return [];
  const data=await res.json();
  const renderers:any[]=[];
  collectVideoRenderers(data,renderers);
  const scored:Array<{id:string;score:number;isOmv:boolean}>=[];
  for(const vr of renderers){
   const vid=String(vr?.videoId||'').trim();
   if(!/^[\w-]{11}$/.test(vid)||recordingUnavailable(vid)||(excludeId&&vid===excludeId))continue;
   const candTitle=readRunsText(vr.title);
   const candOwner=readRunsText(vr.ownerText||vr.longBylineText||vr.shortBylineText);
   const candDur=parseDurationText(vr?.lengthText?.simpleText||readRunsText(vr?.lengthText));
   if(!candTitle||candDur<20||candDur>1800)continue;
   const badgeStyles=(Array.isArray(vr?.ownerBadges)?vr.ownerBadges:[]).map((b:any)=>String(b?.metadataBadgeRenderer?.tooltip||b?.metadataBadgeRenderer?.style||''));
   const score=scoreVideoTitleArtist(trackTitle,trackArtist,candTitle,candOwner,duration,candDur,badgeStyles);
   if(score<=0)continue;
   const isOmv=badgeStyles.some((b:string)=>/official/i.test(b))||/\b(?:official\s*(?:music\s*)?video|video\s*oficial|videoclip)\b/i.test(candTitle)||/vevo$/i.test(candOwner);
   scored.push({id:vid,score:score+(isOmv?20:0),isOmv});
  }
  scored.sort((a,b)=>b.score-a.score);
  return scored;
 }catch{
  return [];
 }
}

export async function findOfficialMusicVideos(
 trackTitle:string,
 trackArtist:string,
 duration?:number,
 signal?:AbortSignal,
 excludeId?:string
):Promise<string[]>{
 const cleanT=cleanMusicQuery(trackTitle);
 if(!cleanT)return [];
 const cleanA=cleanArtistName(trackArtist);
 const key=`${cleanT}|${cleanA}|${excludeId||''}`;
 const cached=officialVideosCache.get(key);
 if(cached)return cached;
 try{
  signal?.throwIfAborted();
  const baseQ=[cleanT,cleanA].filter(Boolean).join(' ').slice(0,160);
  const officialQuery=`${baseQ} official video`.trim().slice(0,160);

  // Fast direct YouTube InnerTube video search first (finds official Vevo / artist videos reliably)
  let scored=await searchYouTubeOfficialVideos(officialQuery,cleanT,cleanA,duration,signal,excludeId);
  if(!scored.length&&!signal?.aborted&&cleanA){
   scored=await searchYouTubeOfficialVideos(baseQ,cleanT,cleanA,duration,signal,excludeId);
  }
  signal?.throwIfAborted();

  // Fallback: YouTube Music video shelf search (reading uploader from flex_columns when n.artists is empty)
  if(!scored.length){
   const yt=await client().catch(()=>null);
   signal?.throwIfAborted();
   if(yt){
    const {YTNodes}=await import('youtubei.js/web.bundle');
    const searchBatch=async(query:string)=>{
     const page=await yt.music.search(query,{type:'video'});
     signal?.throwIfAborted();
     const memo=page.contents_memo;
     const nodes=[...(memo?.getType(YTNodes.MusicResponsiveListItem)||[]),...(Array.isArray(page.contents)?page.contents:[])];
     const list:Array<{id:string;score:number;isOmv:boolean}>=[];
     for(const n of nodes){
      const vid=String(n.id||n.endpoint?.payload?.videoId||'').trim();
      if(!/^[\w-]{11}$/.test(vid)||recordingUnavailable(vid)||(excludeId&&vid===excludeId))continue;
      const candTitle=title(n.title||n.name||'');
      const candArtist=(n.artists||[]).map((v:any)=>v.name).filter(Boolean).join(', ')||title(n.flex_columns?.[1]?.title||'').split(/\s*[•·]\s*/)[0]?.trim()||'';
      const cfg=n.flex_columns?.[0]?.title?.runs?.[0]?.endpoint?.payload?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig;
      const mvt=cfg?.musicVideoType;
      if(mvt==='MUSIC_VIDEO_TYPE_ATV')continue;
      const candDur=Number(n.duration?.seconds||0);
      const s=scoreVideoTitleArtist(cleanT,cleanA,candTitle,candArtist,duration,candDur,mvt==='MUSIC_VIDEO_TYPE_OMV'?['MUSIC_VIDEO_TYPE_OMV']:[]);
      if(s<=0)continue;
      const isOmv=mvt==='MUSIC_VIDEO_TYPE_OMV';
      list.push({id:vid,score:s+(isOmv?32:0),isOmv});
     }
     list.sort((a,b)=>b.score-a.score);
     return list;
    };
    scored=await searchBatch(baseQ).catch(()=>[]);
   }
  }

  const picked=[...new Set(scored.map(s=>s.id))].slice(0,3);
  if(officialVideosCache.size>=80)officialVideosCache.delete(officialVideosCache.keys().next().value!);
  officialVideosCache.set(key,picked);
  return picked;
 }catch{
  return [];
 }
}

export async function findOfficialMusicVideo(
 trackTitle:string,
 trackArtist:string,
 duration?:number,
 signal?:AbortSignal,
 excludeId?:string
):Promise<string|null>{
 const list=await findOfficialMusicVideos(trackTitle,trackArtist,duration,signal,excludeId);
 return list[0]||null;
}
