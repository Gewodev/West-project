import {useEffect,useMemo,useState} from 'react';
import {Music} from 'lucide-react';
import {convertFileSrc,isTauri} from '@tauri-apps/api/core';
import {extractYouTubeId} from '../../lib/ytEngine';
type ArtworkTrack={title:string;coverImage?:string;coverUrl?:string;catalogId?:string;source?:string;url?:string};
/** Metadata first, then the exact video's thumbnail. Never substitute unrelated art. */
export default function SongArtwork({track,size=50,className,eager=false}:{track:ArtworkTrack;size?:number|'fill';className?:string;eager?:boolean}){
  const sources=useMemo(()=>{
   const id=extractYouTubeId(track.url || '') || (track.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4) : '') || '';
   const video=track.source==='youtube'&&/^[\w-]{11}$/.test(id)?`https://i.ytimg.com/vi/${id}/hqdefault.jpg`:undefined;
   return [...new Set([track.coverImage,track.coverUrl,video].filter((v):v is string=>!!v).map(v=>isTauri()&&/^(?:[A-Za-z]:[\\/]|\\\\)/.test(v)?convertFileSrc(v):v))];
  },[track.coverImage,track.coverUrl,track.catalogId,track.source,track.url]);
  const [index,setIndex]=useState(0);useEffect(()=>setIndex(0),[sources]);
  const dimension=size==='fill'?'100%':size;
  const fallback=<Music size={size==='fill'?26:Math.max(18,size*0.44)} strokeWidth={1.2}/>;
  return (
    <span className={['song-artwork',className].filter(Boolean).join(' ')} aria-hidden="true" style={{width:dimension,height:dimension,flexShrink:0,display:'grid',placeItems:'center',overflow:'hidden'}}>
      {sources[index]?<img key={sources[index]} src={sources[index]} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" style={{width:'100%',height:'100%',objectFit:'cover'}} onError={()=>setIndex(i=>i+1)}/>:fallback}
    </span>
  );
}
