import {useEffect,useMemo,useState} from 'react';
import {Music2,UserRound} from 'lucide-react';
import {convertFileSrc,isTauri} from '@tauri-apps/api/core';
/** A stable image slot, including absent, local, and failed remote covers. */
export default function MusicIdentityImage({src,name,kind='artist'}:{src?:string;name:string;kind?:'artist'|'song'}){
 const normalized=useMemo(()=>{
  if(!src)return '';
  return isTauri()&&/^(?:[A-Za-z]:[\\/]|\\\\)/.test(src)?convertFileSrc(src):src;
 },[src]);
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[normalized]);
 const Icon=kind==='artist'?UserRound:Music2;
 return <span className={'music-identity-image music-identity-'+kind} aria-hidden="true" title={name} style={{display:'grid',placeItems:'center'}}>{normalized&&!failed?<img src={normalized} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:<Icon size={kind==='artist'?44:19} strokeWidth={1.3}/>}</span>;
}
