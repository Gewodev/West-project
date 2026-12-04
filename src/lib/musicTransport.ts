import {useMemo,useEffect,useState} from 'react';
import {globalAudio,useAppSlice} from '../store/AppContext';
import {canPlayTrack} from './musicAvailability';
import {isLibraryTrack,nextMusicSelection} from './musicRadio';
import {generalYtControl} from './ytEngine';

/** Resolve membership once per library revision, rather than scanning it for every ID. */
export function useMusicTransport(){
 const a=useAppSlice(['tracks','currentTrackId','musicQueue','setMusicQueue','upNextQueue','reorderUpNext','removeFromUpNext','clearUpNext','queueSource','playTrack','setMusicProgress','settings','shuffleMode','repeatMode','trackHistory','playCounts','musicTraversal','musicCyclePlayed','resetMusicCycle']);
 const [availabilityRevision,setAvailabilityRevision]=useState(0);
 useEffect(()=>{
  const update=()=>setAvailabilityRevision(value=>value+1);
  window.addEventListener('apheka:recording-unavailable',update);
  return()=>window.removeEventListener('apheka:recording-unavailable',update);
 },[]);

 const available=useMemo(()=>new Set(a.tracks.filter(t=>canPlayTrack(t,a.settings.musicOffline)).map(t=>t.id)),[a.tracks,a.settings.musicOffline,availabilityRevision]);
 const library=useMemo(()=>a.tracks.filter(isLibraryTrack).map(t=>t.id),[a.tracks]);
 const pool=useMemo(()=>(a.queueSource?.pool||library).filter(id=>available.has(id)),[library,a.queueSource,available]);
 const at=pool.indexOf(a.currentTrackId||'');
 const seenSet=useMemo(()=>{const s=new Set(a.musicCyclePlayed);if(a.currentTrackId)s.add(a.currentTrackId);return s;},[a.musicCyclePlayed,a.currentTrackId]);
 const unseenInPool=useMemo(()=>pool.filter(id=>!seenSet.has(id)),[pool,seenSet]);

 const upNext=useMemo(
  ()=>[...new Set(a.upNextQueue||[])].filter(id=>available.has(id)&&id!==a.currentTrackId),
  [a.upNextQueue,available,a.currentTrackId]
 );

 const contextUpcoming=useMemo(()=>{
  const selected=a.queueSource ? new Set(pool) : available;
  const unseenQueued=[...new Set(a.musicQueue)].filter(id=>selected.has(id)&&!seenSet.has(id)&&!upNext.includes(id));
  if(unseenQueued.length)return unseenQueued;
  if(!a.shuffleMode&&a.queueSource&&at>=0){
   const after=pool.slice(at+1).filter(id=>!seenSet.has(id)&&!upNext.includes(id));
   if(after.length)return after;
   return a.repeatMode==='all'?pool.slice(0,at).filter(id=>!upNext.includes(id)):[];
  }
  if(unseenInPool.length)return unseenInPool.filter(id=>!upNext.includes(id));
  if(a.repeatMode==='all'){
   return (at>=0 ? [...pool.slice(at+1),...pool.slice(0,at)] : pool).filter(id=>!upNext.includes(id));
  }
  return [];
 },[a.musicQueue,a.queueSource,a.repeatMode,a.shuffleMode,pool,at,available,unseenInPool,seenSet,upNext]);

 const forwardId=a.musicTraversal.forward.find(id=>id!==a.currentTrackId&&available.has(id));
 const next=()=>{
  if(forwardId){a.playTrack(forwardId,true,'forward');return;}
  const result=nextMusicSelection({
   tracks:a.tracks,
   currentId:a.currentTrackId,
   queue:a.musicQueue,
   upNext:a.upNextQueue,
   sourcePool:a.queueSource?.pool,
   shuffle:a.shuffleMode,
   repeat:a.repeatMode,
   history:a.trackHistory,
   counts:a.playCounts,
   offline:a.settings.musicOffline,
   cyclePlayed:a.musicCyclePlayed,
  },true);
  if(result.cycleReset)a.resetMusicCycle(result.id?[result.id]:[]);
  if(result.consumedUpNext){
   a.reorderUpNext(result.upNext||[]);
  }
  if(result.id){a.setMusicQueue(result.queue);a.playTrack(result.id,true);}
 };

 // History is a playback trail; if current track passed 3.5s, Previous restarts from 0 like Spotify.
 const previousId=[...a.musicTraversal.back].reverse().find(id=>id!==a.currentTrackId&&available.has(id))||(!a.musicTraversal.back.length&&!a.musicTraversal.forward.length?a.trackHistory.find(id=>id!==a.currentTrackId&&available.has(id))||pool[at-1]:undefined);
 const previous=()=>{
  const elapsedSec=globalAudio.getAttribute('src')
   ? (Number(globalAudio.currentTime)||0)
   : (typeof generalYtControl.getTime==='function'?(Number(generalYtControl.getTime())||0):0);
  if(elapsedSec>3.5&&a.currentTrackId){
   a.setMusicProgress(0);
   return;
  }
  if(previousId)a.playTrack(previousId,true,'back');
 };

 const upcomingCombined=useMemo(
  ()=>[...new Set([...a.musicTraversal.forward.filter(id=>available.has(id)),...upNext,...contextUpcoming])],
  [a.musicTraversal.forward,available,upNext,contextUpcoming]
 );

 return {
  next,
  previous,
  upNext,
  contextUpcoming,
  upcoming:upcomingCombined,
  queueContextName:a.queueSource?.name||'Tu biblioteca',
  reorderUpNext:a.reorderUpNext,
  removeFromUpNext:a.removeFromUpNext,
  clearUpNext:a.clearUpNext,
  unseenCount:unseenInPool.length,
  poolCount:pool.length,
  hasNext:!!forwardId||upNext.length>0||contextUpcoming.length>0||unseenInPool.length>0||library.length>1,
  hasPrevious:!!previousId,
 };
}
