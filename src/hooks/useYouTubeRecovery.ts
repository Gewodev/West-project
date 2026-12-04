import {rememberUnavailableRecording} from '../lib/recordingAvailability';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {invoke,isTauri} from '@tauri-apps/api/core';
import type {Track} from '../store/AppContext';
import {extractYouTubeId} from '../lib/ytEngine';
import {recoverYouTubeRecording,rememberDirectStream} from '../lib/youtubePlayback';
import {musicConnection} from '../lib/musicNetwork';
type Options={track?:Track;getTrack?:()=>Track|undefined;url:string|null;onUrl:(url:string)=>void;onDirectStream?:(streamUrl:string,track:Track)=>Promise<boolean>|boolean|void;onStop:()=>void;onNotice:(text:string)=>void;onFallback?:()=>boolean};
export function useYouTubeRecovery(options:Options){
 const current=useRef(options);current.current=options;const trackId=options.getTrack?.()?.id ?? options.track?.id;
 const [generation,setGeneration]=useState(0),failed=useRef(new Set<string>()),retried=useRef(new Set<string>()),directTried=useRef(new Set<string>()),activeDirectUrl=useRef<string|null>(null),job=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 useEffect(()=>{failed.current.clear();retried.current.clear();directTried.current.clear();},[trackId]);
 useEffect(()=>()=>{job.current?.abort();job.current=null;activeDirectUrl.current=null;clearTimeout(timer.current);timer.current=undefined;},[trackId,options.url]);

 const resolveDirectStream=useCallback(async(url:string,videoId:string,liveTrack:Track,controller:AbortController,stillCurrent:()=>boolean,forceRefresh=false)=>{
  if(!isTauri()||!current.current.onDirectStream)return false;
  try{
   const net=musicConnection.getTransportOptions();
   const streamUrl=await invoke<string>('stream_youtube_audio',{
    url,
    proxyMode:net.mode,
    proxyUrl:net.mode==='custom'&&net.proxyUrl?net.proxyUrl:null,
    forceRefresh,
   });
   if(controller.signal.aborted||!stillCurrent())return true;
   if(streamUrl&&/^https?:\/\//i.test(streamUrl)){
    const played=await current.current.onDirectStream(streamUrl,liveTrack);
    if(played!==false){
     rememberDirectStream(videoId);
     return true;
    }
    // Cached stream URL may have expired — try once with forceRefresh
    if(!forceRefresh&&!controller.signal.aborted&&stillCurrent()){
     const freshUrl=await invoke<string>('stream_youtube_audio',{
      url,
      proxyMode:net.mode,
      proxyUrl:net.mode==='custom'&&net.proxyUrl?net.proxyUrl:null,
      forceRefresh:true,
     });
     if(controller.signal.aborted||!stillCurrent())return true;
     if(freshUrl&&freshUrl!==streamUrl&&/^https?:\/\//i.test(freshUrl)){
      const replayed=await current.current.onDirectStream(freshUrl,liveTrack);
      if(replayed!==false){
       rememberDirectStream(videoId);
       return true;
      }
     }
    }
   }
  }catch{/* fall through to alternative YouTube copy */}
  return false;
 },[]);

 const onError=useCallback((event:any)=>{
  const config=current.current,id=extractYouTubeId(config.url||''),actual=event.target?.getVideoData?.()?.video_id,code=Number(event.data);
  if(!id||actual&&actual!==id)return;
  if(job.current||timer.current)return;
  const liveId=(config.getTrack?.()?.id ?? config.track?.id);
  const stillCurrent=()=>current.current.url===config.url&&(current.current.getTrack?.()?.id ?? current.current.track?.id)===liveId;
  // On non-Tauri web builds, retry transient player glitches once before giving up.
  // On Tauri desktop, skip the slow iframe retry on embed-blocked (101/150) and go straight to native audio stream.
  if(event.target&&(code===5||code===153)&&!isTauri()&&!retried.current.has(id+':'+code)){
   retried.current.add(id+':'+code);
   timer.current=setTimeout(()=>{timer.current=undefined;if(!stillCurrent())return;
    if(code===153){setGeneration(value=>value+1);return;}
    try{event.target.loadVideoById({videoId:id,startSeconds:Math.max(0,event.target.getCurrentTime?.()||0)});}catch{setGeneration(value=>value+1);}
   },500);return;
  }
  const stop=(message?:string)=>{
   failed.current.delete(id);
   directTried.current.delete(id);
   if(!stillCurrent())return;
   const handled=current.current.onFallback?.()===true;
   if(!handled)current.current.onStop();
   if(handled||!message)return;
   current.current.onNotice(message);
  };
  const message=code===153?'YouTube no pudo verificar el reproductor. Vuelve a intentar la canción.':code===100?'Esta grabación ya no está disponible en YouTube.':code===101||code===150?'El propietario de esta grabación no permite reproducirla dentro de aplicaciones.':'No se pudo iniciar esta grabación. Comprueba la conexión y vuelve a intentarlo.';
  const liveTrack=config.getTrack?.()??config.track;
  if(!liveTrack){rememberUnavailableRecording(id,code);failed.current.add(id);stop(message);return;}
  const controller=new AbortController();job.current=controller;
  void (async()=>{
   try{
    // 1. On Tauri desktop, play via native direct audio stream for ALL YouTube playback/embed errors (101, 150, 153, 5, 2, 100)
    if(isTauri()&&current.current.onDirectStream&&!directTried.current.has(id)&&config.url){
     directTried.current.add(id);
     const directOk=await resolveDirectStream(config.url,id,liveTrack,controller,stillCurrent,false);
     if(directOk)return;
    }
    // Only mark recording unavailable if direct stream could not play it either.
    rememberUnavailableRecording(id,code);
    failed.current.add(id);
    // 2. Try an alternative public YouTube recording of the same song
    if([2,5,100,101,150,153].includes(code)&&failed.current.size<4){
     const altUrl=await recoverYouTubeRecording(liveTrack,failed.current,controller.signal);
     if(controller.signal.aborted||!stillCurrent())return;
     if(altUrl){
      const altId=extractYouTubeId(altUrl);
      // If original failed embed/player on desktop, try streaming the alternative copy directly too for instant reliable playback
      if(isTauri()&&altId&&current.current.onDirectStream&&!directTried.current.has(altId)){
       directTried.current.add(altId);
       const altDirectOk=await resolveDirectStream(altUrl,altId,liveTrack,controller,stillCurrent,false);
       if(altDirectOk)return;
      }
      if(!controller.signal.aborted&&stillCurrent()){current.current.onUrl(altUrl);return;}
     }
    }
    stop(message);
   }catch{
    if(!controller.signal.aborted)stop(message);
   }finally{
    if(job.current===controller)job.current=null;
   }
  })();
 },[resolveDirectStream]);

 const startDirect=useCallback((url:string)=>{
  const config=current.current,id=extractYouTubeId(url);
  if(job.current&&activeDirectUrl.current===url)return true;
  if(!id||!isTauri()||!config.onDirectStream||job.current||directTried.current.has(id))return false;
  const liveTrack=config.getTrack?.()??config.track;
  if(!liveTrack)return false;
  const liveId=liveTrack.id;
  const stillCurrent=()=>current.current.url===url&&(current.current.getTrack?.()?.id ?? current.current.track?.id)===liveId;
  directTried.current.add(id);
  activeDirectUrl.current=url;
  const controller=new AbortController();job.current=controller;
  void (async()=>{
   try{
    const ok=await resolveDirectStream(url,id,liveTrack,controller,stillCurrent,false);
    if(!ok&&!controller.signal.aborted&&stillCurrent()){
     // Fall back cleanly to standard error recovery (alternative copy / queue)
     if(job.current===controller)job.current=null;
     if(activeDirectUrl.current===url)activeDirectUrl.current=null;
     onError({data:5});
    }
   }finally{
    if(job.current===controller)job.current=null;
    if(activeDirectUrl.current===url)activeDirectUrl.current=null;
   }
  })();
  return true;
 },[resolveDirectStream,onError]);

 return useMemo(()=>({onError,startDirect,generation}),[onError,startDirect,generation]);
}
