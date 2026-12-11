import {isTauri} from '@tauri-apps/api/core';
import type {Track} from '../store/AppContext';
import {searchMusicCatalog,type MusicSong} from './youtubeMusic';
import {musicText} from './musicSearch';
import {extractYouTubeId} from './ytEngine';
import {pickAlternative} from './musicFallback';
import {browseYouTube,westAccountSnapshot} from './westAccount';
import {extractArtistAndTitleFromYouTube} from './trackMetadataEnrich';
const replacements=new Map<string,string>();
const directStreamIds=new Set<string>();
export const resolvedYouTubeUrl=(url:string)=>replacements.get(url)||url;
export const remembersDirectStream=(id:string)=>!!id&&directStreamIds.has(id);
export const rememberDirectStream=(id:string)=>{
 if(!/^[\w-]{11}$/.test(id))return;
 if(directStreamIds.size>=120)directStreamIds.delete(directStreamIds.values().next().value!);
 directStreamIds.add(id);
};
const artist=(value:string)=>musicText(value.replace(/\s*-\s*Topic$/i,''));
const title=(name:string,performer:string)=>{
 let value=name.replace(/\s*[([][^)\]]*(?:official|oficial|music video|lyrics?|audio)[^)\]]*[)\]]/gi,'').trim();
 const parts=value.match(/^(.+?)\s+[–—-]\s+(.+)$/);if(parts&&artist(parts[1])===artist(performer))value=parts[2];
 return musicText(value);
};
export function sameYouTubeRecording(song:MusicSong,track:Pick<Track,'title'|'artist'|'duration'>){
 return !!song.cover&&artist(song.artist)===artist(track.artist)&&title(song.title,song.artist)===title(track.title,track.artist)&&(!track.duration||!song.duration||Math.abs(song.duration-track.duration)<=3);
}
export async function findPublicYouTubeCopy(
 track: {title:string;artist:string;duration?:number}, excluded: Set<string>, signal: AbortSignal,
){
 const baseQuery=(title(track.title,track.artist)+' '+track.artist).trim();
 const result=await searchMusicCatalog(baseQuery,'song',signal,true);
 signal.throwIfAborted();
 const match=pickAlternative(result.songs,track,excluded);
 if(match)return match;
 const broad=await searchMusicCatalog(baseQuery+' audio','song',signal,false);
 signal.throwIfAborted();
 const broadMatch=pickAlternative(broad.songs,track,excluded);
 if(broadMatch)return broadMatch;
 if(isTauri()&&westAccountSnapshot().youtubeReady){
  try{
   const linked=await new Promise<Awaited<ReturnType<typeof browseYouTube>>>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('timeout')),4500);
    const onAbort=()=>{clearTimeout(timer);reject(new DOMException('Cancelado','AbortError'));};
    if(signal.aborted){onAbort();return;}
    signal.addEventListener('abort',onAbort,{once:true});
    browseYouTube({view:'discover',query:baseQuery,musicOnly:true})
     .then(res=>{clearTimeout(timer);signal.removeEventListener('abort',onAbort);resolve(res);})
     .catch(err=>{clearTimeout(timer);signal.removeEventListener('abort',onAbort);reject(err);});
   });
   signal.throwIfAborted();
   const mapped:MusicSong[]=(linked?.items||[]).filter(it=>/^[\w-]{11}$/.test(it?.id||'')).map(it=>{
    const parsed=extractArtistAndTitleFromYouTube(it.title,it.channel);
    return {
     id:it.id,
     title:parsed.title,
     artist:parsed.artist,
     artistId:it.channelId||undefined,
     duration:it.duration||0,
     cover:it.thumbnail||`https://i.ytimg.com/vi/${it.id}/hqdefault.jpg`,
     provider:'youtube' as const,
    };
   });
   const linkedMatch=pickAlternative(mapped,track,excluded);
   if(linkedMatch)return linkedMatch;
  }catch(error){
   if(signal.aborted)throw error;
  }
 }
 return null;
}
/**
 * Look for another public recording of the same song when the current one
 * cannot be used. The blocked recording is never reused: only a different
 * public copy of the same song is accepted, and its identity is verified.
 */
export async function recoverYouTubeRecording(track:Track,failed:Set<string>,signal:AbortSignal){
 const original=track.url||(track.catalogId?.startsWith('ytm:')?'https://www.youtube.com/watch?v='+track.catalogId.slice(4):'');
 if(!original)return null;
 const excluded=new Set(failed);const originalId=extractYouTubeId(original);if(originalId)excluded.add(originalId);
 const alternative=await findPublicYouTubeCopy(track,excluded,signal);
 if(!alternative)return null;
 const url='https://www.youtube.com/watch?v='+alternative.id;
 if(replacements.size>=40)replacements.delete(replacements.keys().next().value!);
 replacements.set(original,url);return url;
}
