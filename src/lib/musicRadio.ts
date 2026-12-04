import {canPlayTrack} from './musicAvailability';
import type {Track} from '../store/AppContext';

const RECENT_MEMORY_KEY = 'west_music_recent_memory_v1';
const MAX_RECENT_MEMORY = 220;

export const isLibraryTrack=(track:Track)=>track.librarySaved!==false;
export const playableLibrary=(tracks:Track[],offline=false)=>tracks.filter(t=>isLibraryTrack(t)&&canPlayTrack(t,offline));

export function radioTracks(tracks:Track[],sourcePool?:string[]){
 const library=tracks.filter(isLibraryTrack);if(!sourcePool)return library;
 const byId=new Map(tracks.map(t=>[t.id,t]));
 return sourcePool.map(id=>byId.get(id)).filter((t):t is Track=>!!t);
}

/** Persistent recency memory across restarts so songs never repeat right after reopening or cycle rollover. */
export function loadRecentMusicMemory():string[]{
 try{
  const raw=localStorage.getItem(RECENT_MEMORY_KEY);
  if(!raw)return [];
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed))return [];
  return parsed.filter((id):id is string=>typeof id==='string'&&id.length>0).slice(0,MAX_RECENT_MEMORY);
 }catch{
  return [];
 }
}

export function recordRecentMusicPlay(trackId:string|null|undefined){
 if(!trackId)return;
 try{
  const prev=loadRecentMusicMemory().filter(id=>id!==trackId);
  const next=[trackId,...prev].slice(0,MAX_RECENT_MEMORY);
  localStorage.setItem(RECENT_MEMORY_KEY,JSON.stringify(next));
 }catch{
  /* ignore storage errors */
 }
}

export function removeRecentMusicPlays(ids:Iterable<string>){
 try{
  const dead=new Set(ids);
  if(!dead.size)return;
  const prev=loadRecentMusicMemory();
  const next=prev.filter(id=>!dead.has(id));
  if(next.length!==prev.length){
   localStorage.setItem(RECENT_MEMORY_KEY,JSON.stringify(next));
  }
 }catch{
  /* ignore storage errors */
 }
}

function fisherYates<T>(items:T[],random:()=>number):T[]{
 const out=items.slice();
 for(let i=out.length-1;i>0;i--){
  const j=Math.floor(random()*(i+1));
  [out[i],out[j]]=[out[j],out[i]];
 }
 return out;
}

export function randomMusicQueue(ids: string[], excluded: Iterable<string>, random = Math.random): string[] {
 const seen = new Set(excluded);
 return fisherYates([...new Set(ids)].filter(id => !seen.has(id)), random);
}

function artistKey(track?:Track|null):string{
 return (track?.artist||'').trim().toLocaleLowerCase();
}

/**
 * Smart non-repeating radio order:
 * 1. Exhausts all unseen tracks in the current cycle before allowing any repeat.
 * 2. Protects against rapid repeats across cycle boundaries and app restarts using persistent recency memory.
 * 3. Balances discovery (fresher/less-recently played tracks first) with organic randomness.
 * 4. Enforces multi-slot artist cooldown so the same artist doesn't clump back-to-back.
 */
export function libraryRadioOrder(
 tracks:Track[],
 currentId:string|null,
 history:string[]=[],
 counts:Record<string,number>={},
 offline=false,
 random=Math.random,
 includeUnsaved=false,
 cyclePlayed:string[]=[]
):string[]{
 const seen=new Set(cyclePlayed);
 if(currentId)seen.add(currentId);
 const eligible=tracks.filter(t=>(includeUnsaved||isLibraryTrack(t))&&canPlayTrack(t,offline)&&t.id!==currentId);
 if(!eligible.length)return [];

 const unseen=eligible.filter(t=>!seen.has(t.id));
 const isFreshCycle=!unseen.length;
 const basePool=isFreshCycle?eligible:unseen;

 // Build merged recency index (0 = played most recently, Infinity = not recently played)
 const persistentRecent=loadRecentMusicMemory();
 const recencyRank=new Map<string,number>();
 const registerRecent=(list:string[])=>{
  for(const id of list){
   if(!id||recencyRank.has(id))continue;
   recencyRank.set(id,recencyRank.size);
  }
 };
 if(currentId)registerRecent([currentId]);
 registerRecent(history);
 registerRecent(persistentRecent);

 // Cooldown window: prevent the most recently played tracks from appearing at the start of a new cycle
 const cooldownLimit=Math.min(Math.floor(basePool.length*0.45),18);
 const coldPool:Track[]=[];
 const warmPool:Track[]=[];
 const cooldownPool:Track[]=[];

 for(const track of basePool){
  const rank=recencyRank.get(track.id);
  if(rank===undefined||rank>=Math.max(cooldownLimit*2,24)){
   coldPool.push(track);
  }else if(rank>=cooldownLimit){
   warmPool.push(track);
  }else{
   cooldownPool.push(track);
  }
 }

 // Within cold & warm tiers, gently favor less-overplayed tracks + favorites while staying genuinely varied
 const scoreTier=(tier:Track[])=>{
  const shuffled=fisherYates(tier,random);
  if(shuffled.length<=3)return shuffled;
  const maxCount=Math.max(1,...shuffled.map(t=>counts[t.id]||0));
  return shuffled
   .map(track=>{
    const playRatio=(counts[track.id]||0)/maxCount;
    const favBoost=track.isFavorite?0.12:0;
    const freshnessBoost=(1-playRatio)*0.22;
    const noise=random()*0.82;
    return {track,score:noise+freshnessBoost+favBoost};
   })
   .sort((a,b)=>b.score-a.score)
   .map(entry=>entry.track);
 };

 // Cooldown tracks are ordered oldest-played-first (highest rank first) so the very last song played is furthest away
 const orderedCooldown=cooldownPool
  .slice()
  .sort((a,b)=>(recencyRank.get(b.id)??0)-(recencyRank.get(a.id)??0));

 const pool:Track[]=[
  ...scoreTier(coldPool),
  ...scoreTier(warmPool),
  ...orderedCooldown,
 ];

 // Strict artist round-robin anti-clumping pass:
 // Never stack multiple songs by the same artist back-to-back while any other artist is available.
 const curArtist=artistKey(tracks.find(t=>t.id===currentId));
 const artistBuckets=new Map<string,Track[]>();
 const artistOrder:string[]=[];
 for(const item of pool){
  const ak=artistKey(item)||`__solo_${item.id}`;
  let list=artistBuckets.get(ak);
  if(!list){
   list=[];
   artistBuckets.set(ak,list);
   artistOrder.push(ak);
  }
  list.push(item);
 }

 const uniqueArtists=artistOrder.length;
 const artistWindow=Math.min(4,Math.max(1,uniqueArtists-1));
 const recentArtists:string[]=[];
 if(curArtist)recentArtists.push(curArtist);

 const result:string[]=[];
 while(result.length<pool.length){
  // Pick the best eligible artist whose queue still has tracks, preferring artists not in recentArtists
  // and slightly favoring artists with more remaining tracks only after variety is satisfied.
  let chosenKey='';
  let bestRank=Infinity;
  for(let i=0;i<artistOrder.length;i++){
   const ak=artistOrder[i];
   const bucket=artistBuckets.get(ak);
   if(!bucket||!bucket.length)continue;
   const recentPos=recentArtists.lastIndexOf(ak);
   if(recentPos===-1){
    // Not recently played — preserve original freshness ordering (first encountered bucket wins)
    chosenKey=ak;
    break;
   }
   // Otherwise prefer the artist played longest ago
   if(recentPos<bestRank){
    bestRank=recentPos;
    chosenKey=ak;
   }
  }
  if(!chosenKey)break;
  const bucket=artistBuckets.get(chosenKey)!;
  const picked=bucket.shift()!;
  result.push(picked.id);
  // Rotate chosen artist to the back of artistOrder so all other artists get a turn first
  const ordIdx=artistOrder.indexOf(chosenKey);
  if(ordIdx>=0){
   artistOrder.splice(ordIdx,1);
   if(bucket.length)artistOrder.push(chosenKey);
  }
  if(!chosenKey.startsWith('__solo_')){
   recentArtists.push(chosenKey);
   if(recentArtists.length>artistWindow)recentArtists.shift();
  }
 }
 return result;
}

export function sequentialUnseenOrder(poolIds:string[],currentId:string|null,cyclePlayed:string[]=[]):string[]{
 const seen=new Set(cyclePlayed);
 if(currentId)seen.add(currentId);
 const at=currentId?poolIds.indexOf(currentId):-1;
 const rotated=at>=0?[...poolIds.slice(at+1),...poolIds.slice(0,at)]:poolIds.slice();
 const unseen=rotated.filter(id=>!seen.has(id)&&id!==currentId);
 return unseen.length?unseen:rotated.filter(id=>id!==currentId);
}

/** Spotify-style sequential context order: only wraps back to start when repeat === 'all'. */
export function sequentialContextOrder(poolIds:string[],currentId:string|null,wrap=false):string[]{
 const at=currentId?poolIds.indexOf(currentId):-1;
 if(at<0)return poolIds.filter(id=>id!==currentId);
 const after=poolIds.slice(at+1).filter(id=>id!==currentId);
 if(!wrap)return after;
 return [...after,...poolIds.slice(0,at).filter(id=>id!==currentId)];
}

export const MUSIC_REPEAT_MODES = ['none', 'all', 'one', 'once'] as const;
export type MusicRepeatMode = typeof MUSIC_REPEAT_MODES[number];
export const MUSIC_REPEAT_LABELS: Record<MusicRepeatMode, string> = {
 none: 'Repetición desactivada',
 all: 'Repetir colección',
 one: 'Repetir esta canción siempre',
 once: 'Repetir esta canción una vez',
};
export function nextRepeatMode(mode: MusicRepeatMode): MusicRepeatMode {
 return MUSIC_REPEAT_MODES[(MUSIC_REPEAT_MODES.indexOf(mode) + 1) % MUSIC_REPEAT_MODES.length];
}

export type MusicSequence={tracks:Track[];currentId:string|null;queue:string[];upNext?:string[];sourcePool?:string[];shuffle:boolean;repeat:MusicRepeatMode;history?:string[];counts?:Record<string,number>;offline?:boolean;cyclePlayed?:string[]};

/** A cycle strictly exhausts all unseen songs in scope before allowing any previously played song to repeat. */
export function renewMusicCycle(state:MusicSequence){
 const tracks=radioTracks(state.tracks,state.sourcePool).filter(t=>canPlayTrack(t,!!state.offline));
 const poolIds=tracks.map(t=>t.id);
 if(!poolIds.length)return [];
 if(state.shuffle&&!state.sourcePool)return randomMusicQueue(poolIds,[...(state.cyclePlayed||[]),state.currentId||'']);
 if(!state.shuffle){
  // Even in sequential mode, if pool is the full library (no explicit playlist/album), keep artist variety healthy
  if(!state.sourcePool&&tracks.length>4){
   return libraryRadioOrder(tracks,state.currentId,state.history,state.counts,state.offline,Math.random,false,state.cyclePlayed||[]);
  }
  return state.sourcePool?sequentialContextOrder(poolIds,state.currentId,state.repeat==='all'):sequentialUnseenOrder(poolIds,state.currentId,state.cyclePlayed||[]);
 }
 let order=libraryRadioOrder(tracks,state.currentId,state.history,state.counts,state.offline,Math.random,!!state.sourcePool,state.cyclePlayed||[]);
 if(order.length>1&&order[0]===state.currentId)order=[...order.slice(1),order[0]];
 return order;
}

export function nextMusicSelection(state:MusicSequence,manual=false):{id:string|null;queue:string[];upNext?:string[];consumedUpNext?:boolean;cycleReset?:boolean}{
 const allPlayable=new Set(state.tracks.filter(t=>canPlayTrack(t,!!state.offline)).map(t=>t.id));
 const scope=state.sourcePool?new Set(state.sourcePool):null;
 const playable=new Set(state.tracks.filter(t=>(!scope||scope.has(t.id))&&canPlayTrack(t,!!state.offline)&&(!state.shuffle||!!scope||isLibraryTrack(t))).map(t=>t.id));
 const seen=new Set(state.cyclePlayed||[]);
 if(state.currentId)seen.add(state.currentId);
 const queue=[...new Set(state.queue)].filter(id=>playable.has(id)&&id!==state.currentId);
 const current=state.tracks.find(track=>track.id===state.currentId);
 if(!manual&&(state.repeat==='one'||state.repeat==='once')&&current&&canPlayTrack(current,!!state.offline))return {id:current.id,queue,upNext:state.upNext};

 // Spotify Up Next FIFO queue ALWAYS plays before resuming the underlying playlist context.
 const validUpNext=[...new Set(state.upNext||[])].filter(id=>allPlayable.has(id)&&id!==state.currentId);
 if(validUpNext.length){
  const nextUp=validUpNext[0];
  recordRecentMusicPlay(nextUp);
  return {id:nextUp,queue:queue.filter(id=>id!==nextUp),upNext:validUpNext.slice(1),consumedUpNext:true};
 }

 // Prefer unseen items in queue first so already-played songs don't jump ahead while unplayed options exist.
 const unseenQueue=queue.filter(id=>!seen.has(id));
 if(unseenQueue.length){
  const nextId=unseenQueue[0];
  recordRecentMusicPlay(nextId);
  return {id:nextId,queue:queue.filter(id=>id!==nextId)};
 }
 if(manual&&queue.length&&state.repeat!=='none'){
  // Only play already-seen queued tracks if zero unseen tracks remain anywhere in the pool.
  const pool=(state.sourcePool||playableLibrary(state.tracks,!!state.offline).map(t=>t.id)).filter(id=>playable.has(id));
  const unseenInPool=pool.filter(id=>!seen.has(id));
  if(!unseenInPool.length){
   const nextId=queue[0];
   recordRecentMusicPlay(nextId);
   return {id:nextId,queue:queue.slice(1),cycleReset:true};
  }
 }
 const pool=(state.sourcePool||playableLibrary(state.tracks,!!state.offline).map(t=>t.id)).filter(id=>playable.has(id));
 const unseenInPool=pool.filter(id=>!seen.has(id));
 if(unseenInPool.length){
  if(state.shuffle){
   const order=renewMusicCycle(state);
   recordRecentMusicPlay(order[0]);
   return {id:order[0]||null,queue:order.slice(1)};
  }
  const ordered=state.sourcePool
    ? sequentialContextOrder(pool,state.currentId,state.repeat==='all')
    : sequentialUnseenOrder(pool,state.currentId,[]);
  const nextUnseen=ordered.filter(id=>!seen.has(id));
  if(nextUnseen.length){
   recordRecentMusicPlay(nextUnseen[0]);
   return {id:nextUnseen[0],queue:nextUnseen.slice(1)};
  }
 }
 if(!manual){
  if(state.repeat==='none'||state.repeat==='once')return {id:null,queue:[]};
  const order=renewMusicCycle({...state,cyclePlayed:[]});
  const id=order[0]||((pool.length===1&&pool[0]===state.currentId)?state.currentId:null);
  recordRecentMusicPlay(id);
  return {id,queue:order.slice(1),cycleReset:!!id};
 }

 // A deliberate skip can still look outside an exhausted collection.
 if(state.sourcePool&&state.repeat!=='one'){
  const fullLibrary=playableLibrary(state.tracks,!!state.offline);
  const unseenLibrary=fullLibrary.filter(t=>!seen.has(t.id)&&t.id!==state.currentId);
  if(unseenLibrary.length){
   const order=libraryRadioOrder(fullLibrary,state.currentId,state.history,state.counts,state.offline,Math.random,false,[...seen]);
   if(order.length){
    recordRecentMusicPlay(order[0]);
    return {id:order[0],queue:order.slice(1)};
   }
  }
 }
 // Start a completely fresh artist-interleaved cycle with recency cooldown so playback never stalls on a dead-end queue.
 const fullLibrary=playableLibrary(state.tracks,!!state.offline);
 const freshPool=fullLibrary.length>1?fullLibrary:radioTracks(state.tracks,state.sourcePool).filter(t=>canPlayTrack(t,!!state.offline));
 const fresh=libraryRadioOrder(freshPool,state.currentId,state.history,state.counts,state.offline,Math.random,fullLibrary.length<=1,[]);
 if(fresh.length){
  recordRecentMusicPlay(fresh[0]);
  return {id:fresh[0],queue:fresh.slice(1),cycleReset:true};
 }
 return {id:null,queue:[]};
}
