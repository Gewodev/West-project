import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {Download} from 'lucide-react';
import {usePanelWidth,PanelResizeHandle} from '../../hooks/usePanelWidth';
import WorkspaceHeader from '../ui/WorkspaceHeader';
import MusicLibrary from '../music/MusicLibrary';
import MusicQueuePanel from '../music/MusicQueuePanel';
import MusicDiscover from '../music/MusicDiscover';
import MusicPlaylists from '../music/MusicPlaylists';
import MusicArtists from '../music/MusicArtists';
import MusicDownloads from '../music/MusicDownloads';
import MusicListeningRoom from '../music/MusicListeningRoom';
import {YouTubeMusicMark} from '../music/YouTubeAccountSettings';
import {SpotifyBrandMark} from '../music/SpotifyAccountSettings';
import {useWestAccount} from '../../lib/westAccount';
import {useSpotifyAccount} from '../../lib/spotifyAccount';
import '../music/music-studio.css';
import '../music/youtube-account.css';
type Area='descubrir'|'biblioteca'|'playlists'|'downloads'|'escuchando'|'artistas'|'favoritas'|'youtube'|'spotify';
const areas:Area[]=['descubrir','biblioteca','playlists','downloads','escuchando','artistas','favoritas','youtube','spotify'];
const YouTubeCollectionPanel=lazy(()=>import('../music/YouTubeCollectionPanel'));
const SpotifyCollectionPanel=lazy(()=>import('../music/SpotifyCollectionPanel'));
export default function Musica({workspaceId='default'}:{workspaceId?:string}){
 const storageKey='apheka_music_studio_'+workspaceId;
 const persistKey='west_music_area_v1_'+workspaceId;
 const account=useWestAccount();
 const spotify=useSpotifyAccount();
 const [area,setArea]=useState<Area>(()=>{
  try{
   const sVal=JSON.parse(sessionStorage.getItem(storageKey)||'null');
   if(areas.includes(sVal))return sVal;
  }catch{/* ignore */}
  try{
   const lVal=JSON.parse(localStorage.getItem(persistKey)||'null');
   if(areas.includes(lVal)&&lVal!=='escuchando')return lVal;
  }catch{/* ignore */}
  return 'biblioteca';
 }),previous=useRef<Area>(area==='escuchando'?'biblioteca':area),resize=usePanelWidth('apheka_music_inspector',340,280,440,'left',380);
 const navigate=(value:Area)=>{if(value!=='escuchando')previous.current=value;setArea(value);try{sessionStorage.setItem(storageKey,JSON.stringify(value));}catch{/* ignore */}if(value!=='escuchando'){try{localStorage.setItem(persistKey,JSON.stringify(value));}catch{/* ignore */}}};
 useEffect(()=>{const open=()=>navigate('escuchando');window.addEventListener('apheka:music-room',open);const area=(event:Event)=>{const value=(event as CustomEvent<string>).detail;if(areas.includes(value as Area))navigate(value as Area);};window.addEventListener('apheka:music-area',area);return()=>{window.removeEventListener('apheka:music-room',open);window.removeEventListener('apheka:music-area',area);};},[storageKey]);
 useEffect(()=>{window.dispatchEvent(new CustomEvent('apheka:music-room-visible',{detail:area==='escuchando'}));return()=>{window.dispatchEvent(new CustomEvent('apheka:music-room-visible',{detail:false}));};},[area]);
 const contentArea=area==='escuchando'?previous.current:area;
 const showInspector=contentArea!=='downloads';
 const [downloadLink,setDownloadLink]=useState('');
 const openMusicSettings=()=>window.dispatchEvent(new Event('apheka:music-connection'));
 return <div className="page-container music-studio music-unified" style={{height:'100%',minHeight:0,overflowY:'auto',display:'flex',flexDirection:'column'}}><WorkspaceHeader title="Música"><div className="music-studio-toolbar"><nav aria-label="Apartados de música">{([['descubrir','Descubrir'],['biblioteca','Mis canciones'],['artistas','Artistas'],['playlists','Listas'],['favoritas','Favoritas']] as [Area,string][]).map(([key,label])=><button key={key} aria-current={contentArea===key?'page':undefined} onClick={()=>navigate(key)}>{label}</button>)}<button className="music-yt-tab" aria-current={contentArea==='youtube'?'page':undefined} onClick={()=>navigate('youtube')}><YouTubeMusicMark size={15}/><span>YouTube Music</span>{(account.youtubeReady||account.youtubeLinked)&&<i className="west-yt-dot" data-linked={!account.youtubeReady||undefined} aria-hidden="true"/>}</button><button className="music-yt-tab" aria-current={contentArea==='spotify'?'page':undefined} onClick={()=>navigate('spotify')}><SpotifyBrandMark size={15}/><span>Spotify</span>{spotify.connected&&<i className="west-yt-dot" aria-hidden="true"/>}</button></nav><div className="music-toolbar-actions"><button aria-label="Descargas de música" title="Descargas" aria-pressed={contentArea==='downloads'} onClick={()=>navigate('downloads')}><Download size={18}/></button></div></div></WorkspaceHeader><div className="music-studio-body" data-inspector={showInspector}><main className="music-studio-content">
 {contentArea==='youtube'?<Suspense fallback={<p role="status" className="music-service-message">Abriendo YouTube Music…</p>}><YouTubeCollectionPanel onSettings={openMusicSettings}/></Suspense>:contentArea==='spotify'?<Suspense fallback={<p role="status" className="music-service-message">Abriendo Spotify…</p>}><SpotifyCollectionPanel onSettings={openMusicSettings} onGoDownloads={url=>{setDownloadLink(url||'');navigate('downloads');}}/></Suspense>:contentArea==='descubrir'?<MusicDiscover/>:contentArea==='artistas'?<MusicArtists/>:contentArea==='playlists'?<MusicPlaylists storageKey={'apheka_playlist_'+workspaceId}/>:contentArea==='downloads'?<MusicDownloads initialLink={downloadLink}/>:<MusicLibrary key={contentArea==='favoritas'?'favoritas':'biblioteca'} workspaceId={workspaceId} favoritesOnly={contentArea==='favoritas'}/>}</main>{showInspector&&<aside ref={resize.ref} className="music-studio-inspector" aria-label="Panel de música"><PanelResizeHandle control={resize} label="Ancho del panel musical"/><MusicQueuePanel suspended={area==='escuchando'}/></aside>}</div>{area==='escuchando'&&<MusicListeningRoom onBack={()=>navigate(previous.current==='escuchando'?'biblioteca':previous.current)}/>}</div>;
}
