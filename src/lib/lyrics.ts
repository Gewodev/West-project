import {cleanLyricText,lyricDefects,alignLyricText} from './lyricsText';
import {catalogFetch} from './musicNetwork';
import {musicText} from './musicSearch';
import {allArtists,cleanTitle,extractVariantTokens,primaryArtist,recordingMatch,tokenSimilarity} from './recordingMatch';
import {chooseTimedLyrics,graftWords,hasWords,shiftLines,type TimedCandidate} from './lyricsAlign';
import {findOfficialRecording,recordingById,timedLyrics,type YouTubeRecording} from './youtubeRecording';
import {lookupTrackMetadataOnline,isUnknownArtist} from './trackMetadataEnrich';
import {readNewestMirroredState,writeMirroredState} from './persistentMirror';
import {createStore,get,set,update} from 'idb-keyval';

const store=createStore('apheka-music-services','cache');
const OVERRIDES_KEY='lyrics_overrides_v1';
const OFFSETS_STORAGE_KEY='west_lyrics_offsets_v1';
const CACHE_REVISION=24;
const SYNC_DURATION_TOLERANCE=2;
export const LYRICS_OFFSETS_CHANGED = 'west:lyrics-offsets-changed';
let offsetMirrorTimer: number | undefined;

type Cached={time:number;revision?:number;value:Lyrics|null};
let cache:Record<string,Cached>={};let cacheReady:Promise<void>|null=null;
let overrides:Record<string,Lyrics>={};let overridesReady:Promise<void>|null=null;

const readCache=()=>cacheReady||(cacheReady=get<Record<string,Cached>>('lyrics',store).then(value=>{cache=value||{};}).catch(()=>{}));
const readOverrides=()=>overridesReady||(overridesReady=get<Record<string,Lyrics>>(OVERRIDES_KEY,store).then(value=>{overrides=value||{};}).catch(()=>{}));

// Hydrate lyrics sync offsets from disk mirror into localStorage once on startup
void readNewestMirroredState<Record<string,number>>('lyrics_offsets',OFFSETS_STORAGE_KEY,0).then(mirrored=>{
  const diskMap=mirrored?.data;
  if(!diskMap||typeof diskMap!=='object')return;
  try{
    const raw=localStorage.getItem(OFFSETS_STORAGE_KEY);
    const local:Record<string,number>=raw?JSON.parse(raw):{};
    const merged={...diskMap,...local};
    localStorage.setItem(OFFSETS_STORAGE_KEY,JSON.stringify(merged));
    window.dispatchEvent(new Event(LYRICS_OFFSETS_CHANGED));
  }catch{/* ignore */}
}).catch(()=>{});

function offsetIdentityKey(title?:string,artist?:string):string{
  if(!title)return '';
  const id=lyricsLookupIdentity(title,artist||'');
  const t=musicText(id.track),p=musicText(id.performer);
  return t?`${t}::${p}`:'';
}

export function getPersistedLyricsOffset(trackId?:string,title?:string,artist?:string):number{
  try{
    const raw=localStorage.getItem(OFFSETS_STORAGE_KEY);
    if(!raw)return 0;
    const map=JSON.parse(raw) as Record<string,number>;
    if(trackId)return typeof map[trackId]==='number'&&Number.isFinite(map[trackId])?map[trackId]:0;
    const idKey=offsetIdentityKey(title,artist);
    if(idKey&&typeof map[idKey]==='number'&&Number.isFinite(map[idKey]))return map[idKey];
  }catch{/* ignore */}
  return 0;
}

export function savePersistedLyricsOffset(offset:number,trackId?:string,title?:string,artist?:string):void{
  try{
    const raw=localStorage.getItem(OFFSETS_STORAGE_KEY);
    const map:Record<string,number>=raw?JSON.parse(raw):{};
    const clamped=Math.max(-30,Math.min(30,Math.round(offset*10)/10));
    const idKey=offsetIdentityKey(title,artist);
    if(trackId)map[trackId]=clamped;
    else if(idKey)map[idKey]=clamped;
    localStorage.setItem(OFFSETS_STORAGE_KEY,JSON.stringify(map));
    window.clearTimeout(offsetMirrorTimer);
    offsetMirrorTimer = window.setTimeout(() => writeMirroredState('lyrics_offsets',OFFSETS_STORAGE_KEY,map), 350);
  }catch{/* ignore */}
}

export type LyricWord={time:number;endTime?:number;text:string;isBackground?:boolean};
export type LyricLine={time:number;endTime?:number;text:string;words?:LyricWord[];singer?:string};
export type Lyrics={
  plain:string;
  lines:LyricLine[];
  instrumental:boolean;
  source:'LyricsPlus'|'YouTube Music'|'LRCLIB'|'Netease'|'Kugou'|'Lyrics.ovh'|'Manual';
  sourceId:number;
  fetchedAt:number;
  recordingDuration?:number;
  isOverride?:boolean;
  estimatedSync?:boolean;
  /** How strongly independent sources agree on the timing (0 = not confirmed). */
  confidence?:number;
  /**
   * The same lyric timed for the released audio, kept when what plays is
   * another cut (a video with an intro, an edited upload). Comparing both
   * audios tells how to move it.
   */
  reference?:{lines:LyricLine[];videoId:string;duration:number};
};

/**
 * Legacy helper retained for exports; plain-text lyrics are intentionally NOT
 * auto-synthesized with fake timestamps so synced lyrics stay 100% authentic.
 */
export function synthesizeSyncedLines(plain:string,duration?:number):LyricLine[]{
  const rawLines=cleanLyricText(plain)
    .split(/\r?\n/)
    .map(l=>l.trim());
  const entries:{text:string;weight:number;stanzaBreakBefore:boolean}[]=[];
  let pendingBreak=false;
  for(const line of rawLines){
    if(!line){
      if(entries.length>0)pendingBreak=true;
      continue;
    }
    if(/^\[[^\]]{1,40}\]$/.test(line)){
      if(entries.length>0)pendingBreak=true;
      continue;
    }
    const words=line.split(/\s+/).filter(Boolean).length;
    const weight=Math.max(2.2,words*0.72+line.length*0.055+(pendingBreak?1.8:0));
    entries.push({text:line,weight,stanzaBreakBefore:pendingBreak});
    pendingBreak=false;
  }
  if(!entries.length)return [];
  const totalDur=duration&&Number.isFinite(duration)&&duration>=20?duration:Math.max(90,entries.length*3.6);
  const intro=Math.min(12,Math.max(2.5,totalDur*0.055));
  const outro=Math.min(14,Math.max(3,totalDur*0.065));
  const span=Math.max(12,totalDur-intro-outro);
  const totalWeight=entries.reduce((acc,e)=>acc+e.weight,0)||1;
  let cursor=intro;
  const out:LyricLine[]=[];
  for(const entry of entries){
    if(entry.stanzaBreakBefore){
      cursor+=Math.min(2.6,(1.8/totalWeight)*span);
    }
    out.push({time:Number(Math.min(totalDur-1,cursor).toFixed(2)),text:entry.text});
    const ownWeight=entry.weight-(entry.stanzaBreakBefore?1.8:0);
    cursor+=(Math.max(1.2,ownWeight)/totalWeight)*span;
  }
  return out;
}

export interface LyricsSearchCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration: number;
  instrumental: boolean;
  syncedLyrics: string;
  plainLyrics: string;
  hasSynced: boolean;
  preparsedLines?: LyricLine[];
  sourceName?: Lyrics['source'];
  metaVerified?: boolean;
  origin?: TimedCandidate['origin'];
  /** Published for the very recording that is playing. */
  exact?: boolean;
}

export async function getTrackLyricsOverride(trackId:string|null|undefined):Promise<Lyrics|null>{
  if(!trackId)return null;
  await readOverrides();
  const saved=overrides[trackId]||null;
  // Drop fake estimated lines from older overrides so plain lyrics don't drift
  if(saved?.estimatedSync){
    return {...saved,lines:[],estimatedSync:undefined};
  }
  return saved;
}

export async function saveTrackLyricsOverride(trackId:string,value:Lyrics):Promise<Lyrics>{
  await readOverrides();
  const saved:Lyrics={...value,isOverride:true,fetchedAt:Date.now()};
  await update<Record<string,Lyrics>>(OVERRIDES_KEY, stored => ({...stored,[trackId]:saved}), store);
  overrides={...overrides,[trackId]:saved};
  return saved;
}

export async function clearTrackLyricsOverride(trackId:string):Promise<void>{
  await readOverrides();
  await update<Record<string,Lyrics>>(OVERRIDES_KEY, stored => {
    const next={...stored};
    delete next[trackId];
    return next;
  }, store);
  const next={...overrides};
  delete next[trackId];
  overrides=next;
}

export function buildLyricsFromCandidate(cand:LyricsSearchCandidate,fallbackDuration?:number):Lyrics{
  const plain=cleanLyricText(String(cand.plainLyrics||'')).slice(0,120000);
  const synced=String(cand.syncedLyrics||'');
  const parsed=cand.preparsedLines?.length
    ? cand.preparsedLines
    : alignLyricText(parseLrc(synced),plain);
  const dur=Number(cand.duration)||fallbackDuration||undefined;
  return {
    plain,
    lines:parsed,
    instrumental:cand.instrumental===true,
    source:cand.sourceName||'LRCLIB',
    sourceId:Number(cand.id)||0,
    fetchedAt:Date.now(),
    recordingDuration:dur,
    isOverride:true,
  };
}

export function buildLyricsFromManualInput(rawText:string,duration?:number):Lyrics{
  const cleaned=cleanLyricText(rawText).slice(0,120000);
  const parsed=parseLrc(cleaned);
  const plain=parsed.length
    ? parsed.map(l=>l.text).join('\n')
    : cleaned.trim();
  return {
    plain,
    lines:parsed,
    instrumental:false,
    source:'Manual',
    sourceId:0,
    fetchedAt:Date.now(),
    recordingDuration:duration||undefined,
    isOverride:true,
  };
}

const LRC_OPENING_META_RE=/^(?:lyrics?\s*(?:by|:)|letra\s*(?:de|por|:)|synced\s*by|lrc\s*by|subt[ií]tulos|title\s*:|artist\s*:|album\s*:|by\s*@|[♪♫🎵🎶•·.\-—_\s]+$)/i;
const INSTRUMENTAL_LINE_RE=/^(?:[♪♫🎵🎶•·.…\-—_~*\s]+|[\[(（]\s*(?:instrumental|interlude|interludio|solo(?:\s+de\s+[\p{L}\s]+)?|(?:guitar|piano|sax|drum|bass|violin|synth)\s+solo|m[uú]sica|music|break|puente\s+instrumental|intro|outro)\s*[\])）])$/iu;

function sealPrevEndTime(lines:LyricLine[],stamp:number):void{
 const prev=lines[lines.length-1];
 if(prev&&stamp>prev.time+0.15){
  prev.endTime=prev.endTime&&prev.endTime>prev.time?Math.min(prev.endTime,stamp):stamp;
 }
}

export function parseLrc(value:string):LyricLine[]{
 const offset=Number(value.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000;
 const rawEntries:LyricLine[]=[];
 const lineTagRe=/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
 const wordTagRe=/<(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?>/g;
 const seconds=(mark:RegExpMatchArray)=>Number(mark[1])*60+Number(mark[2])+Number('0.'+(mark[3]||'0'))+offset;
 const timeAt=(time:number)=>Math.max(0,Math.round(time*1000)/1000);
 for(const raw of cleanLyricText(value).slice(0,120000).split(/\r?\n/)){
  const stamps=[...raw.matchAll(lineTagRe)];
  if(!stamps.length)continue;
  const first=seconds(stamps[0]);
  const body=raw.replace(lineTagRe,'').trim();
  if(/^\[(?:verse|chorus|intro|outro|bridge|verso|coro)\b[^\]]*\]$/i.test(body))continue;
  const wordMatches=[...body.matchAll(wordTagRe)];
  const words:LyricWord[]=[];
  let explicitEnd:number|undefined;
  if(wordMatches.length){
   const prefix=body.slice(0,wordMatches[0].index).trim();
   if(prefix)words.push({time:first,text:prefix});
   for(let i=0;i<wordMatches.length;i++){
    const m=wordMatches[i];
    const start=(m.index??0)+m[0].length;
    const end=i+1<wordMatches.length?(wordMatches[i+1].index??body.length):body.length;
    const rawSeg=body.slice(start,end);
    const hasLead=/^\s/.test(rawSeg);
    const hasTrail=/\s$/.test(rawSeg);
    const clean=rawSeg.replace(/\s+/g,' ').trim();
    const mark=seconds(m);
    const previous=words[words.length-1];
    if(!clean){
     if(previous&&i===wordMatches.length-1&&mark>previous.time)previous.endTime=explicitEnd=mark;
     continue;
    }
    if(hasLead&&previous&&!/\s$/.test(previous.text)){
     words[words.length-1]={...previous,text:previous.text+' '};
    }
    const seg=clean+(hasTrail&&i<wordMatches.length-1?' ':'');
    words.push({time:Math.max(first,previous?.time??first,mark),text:seg});
   }
   if(words.length){
    words[words.length-1]={...words[words.length-1],text:words[words.length-1].text.replace(/\s+$/,'')};
   }
  }
  const text=body.replace(wordTagRe,'').replace(/\s+/g,' ').trim();
  if(first<=6&&text&&(LRC_META_CREDIT_RE.test(text)||LRC_OPENING_META_RE.test(text)))continue;
  for(const stamp of stamps){
   const time=seconds(stamp);
   if(time<=6&&text&&(LRC_META_CREDIT_RE.test(text)||LRC_OPENING_META_RE.test(text)))continue;
   const shift=time-first;
   rawEntries.push({time:timeAt(time),text,
    ...(words.length?{words:words.map(word=>({...word,time:timeAt(word.time+shift),
      ...(word.endTime!==undefined?{endTime:timeAt(word.endTime+shift)}:{})}))}:{}),
    ...(explicitEnd!==undefined?{endTime:timeAt(explicitEnd+shift)}:{}),
   });
  }
 }
 rawEntries.sort((a,b)=>a.time-b.time);
 const lines:LyricLine[]=[];
 for(const entry of rawEntries){
  if(!entry.text||INSTRUMENTAL_LINE_RE.test(entry.text)){
   sealPrevEndTime(lines,entry.time);
   continue;
  }
  lines.push(entry);
 }
 return lines.slice(0,2000);
}

export function lyricIndex(lines:LyricLine[],seconds:number){
 let low=0,high=lines.length-1,result=-1;
 while(low<=high){
  const mid=(low+high)>>1;
  if(lines[mid].time<=seconds){result=mid;low=mid+1;}
  else high=mid-1;
 }
 return result;
}

/** Imported file names or YouTube titles often include an artist prefix ("Artist - Title"). */
export function lyricsLookupIdentity(title:string,artist:string){
 let performer=primaryArtist(artist).slice(0,200);
 let track=cleanTitle(title);
 const parts=track.match(/^(.+?)\s+[–—-]\s+(.+)$/);
 if(parts){
  const left=parts[1].trim();
  const right=parts[2].trim();
  const leftNorm=musicText(left);
  const perfNorm=musicText(performer);
  if(perfNorm&&(leftNorm===perfNorm||leftNorm.includes(perfNorm)||perfNorm.includes(leftNorm))){
   track=cleanTitle(right);
  }else if(!perfNorm||/^(?:unknown|desconocido|various|varios|youtube|musica|music)$/i.test(perfNorm)){
   performer=primaryArtist(left).slice(0,200);
   track=cleanTitle(right);
  }
 }
 return {track:track||title.trim(),performer};
}

function validateSyncedTimelineCoherence(parsedSynced:LyricLine[],duration:number):boolean{
 if(parsedSynced.length<3)return true;
 let zeroCount=0;
 let unchangedStep=0;
 for(let i=0;i<parsedSynced.length;i++){
  if(parsedSynced[i].time<=0.05)zeroCount++;
  if(i>0&&Math.abs(parsedSynced[i].time-parsedSynced[i-1].time)<=0.01)unchangedStep++;
 }
 if(zeroCount/parsedSynced.length>0.25)return false;
 if(parsedSynced.length>=5&&unchangedStep/(parsedSynced.length-1)>0.35)return false;

 if(duration>25){
  const firstTime=parsedSynced[0]?.time||0;
  const lastTime=parsedSynced[parsedSynced.length-1]?.time||0;
  if(lastTime>duration+2.5)return false;
  if(firstTime>duration*0.48)return false;
  if(parsedSynced.length>=6&&duration>=90&&(lastTime-firstTime)<duration*0.36)return false;
  if(parsedSynced.length>=8&&duration>=120&&lastTime<duration*0.42)return false;
 }
 return true;
}

/** Score a lyrics candidate; returns > 0 when valid match, 0 when incompatible. */
export function scoreLyricsCandidate(row:any,title:string,artist:string,duration:number,allowRelaxedArtist=false):number{
 if(!row||typeof row.trackName!=='string'||typeof row.artistName!=='string')return 0;
 if(!row.syncedLyrics&&!row.plainLyrics&&!row.instrumental)return 0;

 const wantVariants=extractVariantTokens(title);
 const candVariants=extractVariantTokens(`${row.trackName} ${row.albumName||''}`);
 for(const v of candVariants){
  if(!wantVariants.has(v))return 0;
 }
 for(const v of wantVariants){
  if((v==='live'||v==='acoustic'||v==='remix'||v==='sped up'||v==='slowed')&&!candVariants.has(v))return 0;
 }

 const t=musicText(cleanTitle(title));
 const r=musicText(cleanTitle(row.trackName));
 const rawT=musicText(title);
 const rawR=musicText(row.trackName);
 const titleSim=Math.max(tokenSimilarity(t,r),tokenSimilarity(rawT,rawR));
 if(titleSim<0.65)return 0;

 const a=musicText(primaryArtist(artist));
 const b=musicText(primaryArtist(row.artistName));
 const aList=allArtists(artist);
 const bList=allArtists(row.artistName);
 let artistSim=0;
 if(!a){
  artistSim=0.7;
 }else if(a===b||a.startsWith(b+' ')||b.startsWith(a+' ')||musicText(artist)===musicText(row.artistName)){
  artistSim=1;
 }else{
  for(const x of aList){
   for(const y of bList){
    artistSim=Math.max(artistSim,tokenSimilarity(x,y));
   }
  }
 }

 if(!allowRelaxedArtist&&a&&artistSim<0.55)return 0;
 if(allowRelaxedArtist&&artistSim<0.55&&titleSim<0.86)return 0;

 const parsedSynced=Array.isArray(row.preparsedLines)&&row.preparsedLines.length
  ? row.preparsedLines as LyricLine[]
  : (typeof row.syncedLyrics==='string'?parseLrc(row.syncedLyrics):[]);
 const hasValidSynced=parsedSynced.length>=2;
 if(hasValidSynced&&!validateSyncedTimelineCoherence(parsedSynced,duration))return 0;
 if(hasValidSynced&&(t!==r||a&&artistSim<0.9))return 0;

 const hasWordSync=hasValidSynced&&parsedSynced.some(l=>l.words&&l.words.length>=2);
 const explicitEndCount=parsedSynced.filter(l=>typeof l.endTime==='number'&&l.endTime>l.time).length;
 const hasExplicitEndTimes=hasValidSynced&&explicitEndCount>=Math.max(2,Math.floor(parsedSynced.length*0.5));
 const rowDur=Number(row.duration)||0;
 const durDiff=duration>0&&rowDur>0?Math.abs(rowDur-duration):0;
 // Tighter duration parity for synced LRC/TTML so wrong edits/cuts never masquerade as a match
 if(hasValidSynced&&duration>0&&(!rowDur||row.metaVerified===false))return 0;
 const maxDurDiff=hasValidSynced?SYNC_DURATION_TOLERANCE:(allowRelaxedArtist?18:24);
 if(duration>0&&rowDur>0&&durDiff>maxDurDiff)return 0;

 const defects=lyricDefects(String(row.syncedLyrics||row.plainLyrics||''));
 if(defects>2)return 0;

 let score=titleSim*55+artistSim*35;
 if(hasValidSynced)score+=58;
 if(hasWordSync)score+=(!duration||!rowDur||durDiff<=2.5)?48:12;
 if(hasExplicitEndTimes)score+=28;
 if(duration>0&&rowDur>0){
  if(durDiff<=1.0)score+=82;
  else if(durDiff<=2.0)score+=58;
  else if(durDiff<=3.2)score+=26;
  else if(durDiff<=4.5)score-=18;
  else score-=48;
 }
 if(hasValidSynced&&duration>20){
  const firstTime=parsedSynced[0]?.time||0;
  const lastTime=parsedSynced[parsedSynced.length-1]?.time||0;
  if(firstTime<=0.15&&duration>45)score-=18;
  if(firstTime>=0.8&&firstTime<=duration*0.30&&lastTime>=duration*0.58&&lastTime<=duration+1.0)score+=16;
 }
 score-=defects*8;
 return Math.max(1,score);
}

/** Backwards-compatible boolean check using the upgraded universal scorer. */
export function lyricsCandidate(row:any,title:string,artist:string,duration:number){
 return scoreLyricsCandidate(row,title,artist,duration,false)>0;
}

export function lyricsCacheMatches(key:string,value:Lyrics|null,title:string,artist:string,duration:number){
 try{
  if(value?.estimatedSync)return false;
  const [oldTitle,oldArtist,oldDuration,oldVariants='']=JSON.parse(key);
  if(typeof oldTitle!=='string'||typeof oldArtist!=='string')return false;
  const old=lyricsLookupIdentity(oldTitle,oldArtist),current=lyricsLookupIdentity(title,artist),known=value?.recordingDuration||Number(oldDuration)||0;
  return oldVariants===[...extractVariantTokens(title)].sort().join(',')&&
   musicText(old.track)===musicText(current.track)&&musicText(old.performer)===musicText(current.performer)&&
   (!duration||!!known&&Math.abs(known-duration)<=SYNC_DURATION_TOLERANCE);
 }catch{return false;}
}

const LRC_META_CREDIT_RE=/^(?:作词|作曲|编曲|制作人|演唱|混音|母带|录音|监制|词|曲|和声|吉他|贝斯|鼓|键盘|弦乐|出品|发行|统筹|企划|lyricist|composer|arranger|producer|mixed by|mastered by)\s*[:：]/i;

function decodeBase64Utf8(b64:string):string{
 try{
  const bin=atob(b64.replace(/\s+/g,''));
  const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  return new TextDecoder('utf-8',{fatal:false}).decode(bytes);
 }catch{return '';}
}

function cleanProviderLrc(raw:string):string{
 if(!raw)return '';
 const out:string[]=[];
 for(const line of raw.split(/\r?\n/)){
  const trimmed=line.trim();
  if(!trimmed)continue;
  if(/^\[(?:ti|ar|al|by|re|ve|id|hash|sign|qq|total|language):/i.test(trimmed))continue;
  const text=trimmed.replace(/\[[^\]]*\]/g,'').trim();
  if(text&&LRC_META_CREDIT_RE.test(text))continue;
  out.push(trimmed);
 }
 return out.join('\n');
}

export function parseNeteaseYrc(raw:string):LyricLine[]{
 if(!raw||!raw.trim())return [];
 const lines:LyricLine[]=[];
 for(const row of raw.split(/\r?\n/)){
  const trimmed=row.trim();
  if(!trimmed)continue;
  const lineMatch=trimmed.match(/^\[(\d+),(\d+)\](.*)$/);
  if(!lineMatch)continue;
  const lineStart=Math.max(0,Number(lineMatch[1])/1000);
  const lineDur=Math.max(0,Number(lineMatch[2])/1000);
  const body=lineMatch[3]||'';
  const words:LyricWord[]=[];
  const tokenRe=/\((\d+),(\d+),\d+\)([^(]*)/g;
  for(const m of body.matchAll(tokenRe)){
   const wt=Math.max(0,Number(m[1])/1000);
   const wd=Math.max(0,Number(m[2])/1000);
   const segText=cleanLyricText(m[3].replace(/[\r\n\t]+/g,' '));
   if(!segText)continue;
   words.push({
    time:Math.round(wt*1000)/1000,
    ...(wd>0?{endTime:Math.round((wt+wd)*1000)/1000}:{}),
    text:segText,
   });
  }
  if(!words.length)continue;
  words[words.length-1]={...words[words.length-1],text:words[words.length-1].text.replace(/\s+$/,'')};
  const text=words.map(w=>w.text).join('').replace(/\s+/g,' ').trim();
  if(!text||LRC_META_CREDIT_RE.test(text))continue;
  if(INSTRUMENTAL_LINE_RE.test(text)){
   sealPrevEndTime(lines,Math.round(lineStart*1000)/1000);
   continue;
  }
  const endTime=lineDur>0?Math.round((lineStart+lineDur)*1000)/1000:words[words.length-1]?.endTime;
  lines.push({
   time:Math.round(lineStart*1000)/1000,
   ...(endTime&&endTime>lineStart?{endTime}:{}),
   text,
   words,
  });
 }
 return lines.slice(0,2000);
}

const KRC_KEY=[64,71,97,119,94,50,116,71,81,54,49,45,206,210,110,105];

async function decodeKugouKrc(b64:string):Promise<string>{
 try{
  if(!('DecompressionStream' in globalThis))return '';
  const bin=atob(b64.replace(/\s+/g,''));
  if(bin.length<6||bin.slice(0,4)!=='krc1')return '';
  const xor=new Uint8Array(bin.length-4);
  for(let i=4;i<bin.length;i++){
   xor[i-4]=bin.charCodeAt(i)^KRC_KEY[(i-4)%16];
  }
  const ds=new DecompressionStream('deflate');
  const stream=new Blob([xor]).stream().pipeThrough(ds);
  return await new Response(stream).text();
 }catch{
  return '';
 }
}

function parseKugouKrc(raw:string):LyricLine[]{
 if(!raw||!raw.trim())return [];
 const lines:LyricLine[]=[];
 for(const row of raw.split(/\r?\n/)){
  const trimmed=row.trim();
  if(!trimmed)continue;
  const lineMatch=trimmed.match(/^\[(\d+),(\d+)\](.*)$/);
  if(!lineMatch)continue;
  const lineStart=Math.max(0,Number(lineMatch[1])/1000);
  const lineDur=Math.max(0,Number(lineMatch[2])/1000);
  const body=lineMatch[3]||'';
  const words:LyricWord[]=[];
  const tokenRe=/<(\d+),(\d+),\d+>([^<]*)/g;
  for(const m of body.matchAll(tokenRe)){
   const wt=Math.max(lineStart,lineStart+Number(m[1])/1000);
   const wd=Math.max(0,Number(m[2])/1000);
   const segText=cleanLyricText(m[3].replace(/[\r\n\t]+/g,' '));
   if(!segText)continue;
   words.push({
    time:Math.round(wt*1000)/1000,
    ...(wd>0?{endTime:Math.round((wt+wd)*1000)/1000}:{}),
    text:segText,
   });
  }
  if(!words.length)continue;
  words[words.length-1]={...words[words.length-1],text:words[words.length-1].text.replace(/\s+$/,'')};
  const text=words.map(w=>w.text).join('').replace(/\s+/g,' ').trim();
  if(!text||LRC_META_CREDIT_RE.test(text))continue;
  if(INSTRUMENTAL_LINE_RE.test(text)){
   sealPrevEndTime(lines,Math.round(lineStart*1000)/1000);
   continue;
  }
  const endTime=lineDur>0?Math.round((lineStart+lineDur)*1000)/1000:words[words.length-1]?.endTime;
  lines.push({
   time:Math.round(lineStart*1000)/1000,
   ...(endTime&&endTime>lineStart?{endTime}:{}),
   text,
   words,
  });
 }
 return lines.slice(0,2000);
}

function linesToSyncedLrc(lines:LyricLine[]):string{
 return lines.map(l=>{
  const m=String(Math.floor(l.time/60)).padStart(2,'0');
  const s=(l.time%60).toFixed(2).padStart(5,'0');
  return `[${m}:${s}]${l.text}`;
 }).join('\n');
}

async function fetchNeteaseCandidates(
 title:string,
 artist:string,
 duration:number,
 signal:AbortSignal,
 limit=4
):Promise<LyricsSearchCandidate[]>{
 const q=[title.trim(),artist.trim()].filter(Boolean).join(' ').trim();
 if(!q)return [];
 try{
  const res=await catalogFetch(
   'https://music.163.com/api/cloudsearch/pc?'+new URLSearchParams({s:q,type:'1',limit:'8'}),
   {
    headers:{Referer:'https://music.163.com/',Accept:'application/json'},
    signal:AbortSignal.any([signal,AbortSignal.timeout(5000)]),
   }
  );
  if(!res.ok)return [];
  const json=await res.json();
  const songs=Array.isArray(json?.result?.songs)?json.result.songs:[];
  const ranked=songs
   .map((song:any)=>{
    const trackName=String(song?.name||'').trim();
    const artistName=Array.isArray(song?.ar)?song.ar.map((a:any)=>String(a?.name||'').trim()).filter(Boolean).join(', '):'';
    const dur=Math.round((Number(song?.dt)||0)/1000);
    const dummyScore=scoreLyricsCandidate({trackName,artistName,duration:dur,syncedLyrics:'[00:01.00]a\n[00:02.00]b\n[00:03.00]c'},title,artist,duration,true);
    return {id:Number(song?.id)||0,trackName,artistName,albumName:String(song?.al?.name||''),duration:dur,score:dummyScore};
   })
   .filter((s:any)=>s.id>0&&s.score>0)
   .sort((a:any,b:any)=>b.score-a.score)
   .slice(0,limit);

  const out:LyricsSearchCandidate[]=[];
  for(const item of ranked){
   if(signal.aborted)break;
   try{
    const lr=await catalogFetch(
     `https://music.163.com/api/song/lyric?id=${item.id}&lv=1&kv=1&yv=1&tv=-1`,
     {
      headers:{Referer:'https://music.163.com/',Accept:'application/json'},
      signal:AbortSignal.any([signal,AbortSignal.timeout(6000)]),
     }
    );
    if(!lr.ok)continue;
    const lj=await lr.json();
    const yrcLines=parseNeteaseYrc(String(lj?.yrc?.lyric||''));
    if(yrcLines.length>=3){
     const plain=yrcLines.map(l=>l.text).filter(Boolean).join('\n');
     if(plain&&lyricDefects(plain)<=2){
      out.push({
       id:item.id,
       trackName:item.trackName,
       artistName:item.artistName,
       albumName:item.albumName||undefined,
       duration:item.duration,
       instrumental:false,
       syncedLyrics:linesToSyncedLrc(yrcLines),
       plainLyrics:plain,
       hasSynced:true,
       preparsedLines:yrcLines,
       sourceName:'Netease',
      });
      if(out.length>=2&&limit<=3)break;
      continue;
     }
    }
    const rawLrc=cleanProviderLrc(String(lj?.lrc?.lyric||''));
    const parsed=parseLrc(rawLrc);
    if(parsed.length<3)continue;
    const plain=parsed.map(l=>l.text).filter(Boolean).join('\n');
    if(!plain||lyricDefects(plain)>2)continue;
    out.push({
     id:item.id,
     trackName:item.trackName,
     artistName:item.artistName,
     albumName:item.albumName||undefined,
     duration:item.duration,
     instrumental:false,
     syncedLyrics:rawLrc,
     plainLyrics:plain,
     hasSynced:true,
     sourceName:'Netease',
    });
    if(out.length>=2&&limit<=3)break;
   }catch{/* continue */}
  }
  return out;
 }catch{
  return [];
 }
}

/** Measured on 32 songs: Kugou marks each syllable about a third of a second late. */
const KUGOU_LEAD=[{from:-Infinity,offset:-0.35}];

async function fetchKugouCandidates(
 title:string,
 artist:string,
 duration:number,
 signal:AbortSignal,
 limit=3
):Promise<LyricsSearchCandidate[]>{
 const keyword=[artist.trim(),title.trim()].filter(Boolean).join(' - ').trim();
 if(!keyword)return [];
 try{
  const params=new URLSearchParams({ver:'1',man:'yes',client:'mobi',keyword});
  if(duration>10)params.set('duration',String(Math.round(duration*1000)));
  const res=await catalogFetch(
   'https://krcs.kugou.com/search?'+params,
   {signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])}
  );
  if(!res.ok)return [];
  const json=await res.json();
  const cands=Array.isArray(json?.candidates)?json.candidates:[];
  const ranked=cands
   .map((c:any)=>{
    const trackName=String(c?.song||'').trim();
    const artistName=String(c?.singer||'').trim();
    const dur=Math.round((Number(c?.duration)||0)/1000);
    const dummyScore=scoreLyricsCandidate({trackName,artistName,duration:dur,syncedLyrics:'[00:01.00]a\n[00:02.00]b\n[00:03.00]c'},title,artist,duration,true);
    return {id:String(c?.id||''),accesskey:String(c?.accesskey||''),trackName,artistName,duration:dur,score:dummyScore};
   })
   .filter((c:any)=>c.id&&c.accesskey&&c.score>0)
   .sort((a:any,b:any)=>b.score-a.score)
   .slice(0,limit);

  const out:LyricsSearchCandidate[]=[];
  for(const item of ranked){
   if(signal.aborted)break;
   try{
    const krcRes=await catalogFetch(
     `https://lyrics.kugou.com/download?${new URLSearchParams({ver:'1',client:'pc',id:item.id,accesskey:item.accesskey,fmt:'krc',charset:'utf8'})}`,
     {signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])}
    );
    if(krcRes.ok){
     const kj=await krcRes.json();
     const decodedKrc=kj?.content?await decodeKugouKrc(String(kj.content)):'';
     const krcLines=shiftLines(parseKugouKrc(decodedKrc),KUGOU_LEAD);
     if(krcLines.length>=3){
      const plain=krcLines.map(l=>l.text).filter(Boolean).join('\n');
      if(plain&&lyricDefects(plain)<=2){
       out.push({
        id:Number(item.id)||0,
        trackName:item.trackName,
        artistName:item.artistName,
        duration:item.duration,
        instrumental:false,
        syncedLyrics:linesToSyncedLrc(krcLines),
        plainLyrics:plain,
        hasSynced:true,
        preparsedLines:krcLines,
        sourceName:'Kugou',
       });
       if(out.length>=2&&limit<=2)break;
       continue;
      }
     }
    }
    const dl=await catalogFetch(
     `https://lyrics.kugou.com/download?${new URLSearchParams({ver:'1',client:'pc',id:item.id,accesskey:item.accesskey,fmt:'lrc',charset:'utf8'})}`,
     {signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])}
    );
    if(!dl.ok)continue;
    const dj=await dl.json();
    const decoded=dj?.content?decodeBase64Utf8(String(dj.content)):'';
    const rawLrc=cleanProviderLrc(decoded);
    const parsed=parseLrc(rawLrc);
    if(parsed.length<3)continue;
    const plain=parsed.map(l=>l.text).filter(Boolean).join('\n');
    if(!plain||lyricDefects(plain)>2)continue;
    out.push({
     id:Number(item.id)||0,
     trackName:item.trackName,
     artistName:item.artistName,
     duration:item.duration,
     instrumental:false,
     syncedLyrics:rawLrc,
     plainLyrics:plain,
     hasSynced:true,
     sourceName:'Kugou',
    });
    if(out.length>=2&&limit<=2)break;
   }catch{/* continue */}
  }
  return out;
 }catch{
  return [];
 }
}

/** The service writes the length as "3:26.710", in milliseconds or in seconds depending on the source. */
function lyricsPlusDuration(json:any):number{
 const meta=json?.metadata||{};
 const total=Number(meta.totalTime)||0;
 if(total>1000)return total/1000;
 const clock=String(meta.totalDuration||'').match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
 if(clock)return Number(clock[1]||0)*3600+Number(clock[2])*60+Number(clock[3]);
 return Number(meta.duration)||Number(json?.processingTime?.selectedSongMetadata?.duration)||0;
}

export function parseLyricsPlusPayload(json:any,fallbackTitle:string,fallbackArtist:string,fallbackDuration:number):LyricsSearchCandidate|null{
 const rows=Array.isArray(json?.lyrics)?json.lyrics:[];
 if(rows.length<3)return null;
 const meta=json?.metadata||{};
 const metaTitleStr=String(meta?.title||'').toLowerCase();
 const fallbackTitleLower=String(fallbackTitle||'').toLowerCase();
 if(
  /\b(?:track\s*by\s*track|commentary|comentario|entrevista|interview)\b/i.test(metaTitleStr)&&
  !fallbackTitleLower.includes('commentary')&&
  !fallbackTitleLower.includes('comentario')&&
  !fallbackTitleLower.includes('entrevista')
 ){
  return null;
 }
 const lines:LyricLine[]=[];
 for(const item of rows){
  if(!item||!Number.isFinite(item.time))continue;
  const lineStart=Math.max(0,item.time/1000);
  const rawDur=Number(item.duration)||0;
  const rawSyllabus=Array.isArray(item.syllabus)?item.syllabus:[];
  const words:LyricWord[]=[];
  for(const syl of rawSyllabus){
   const rawSeg=String(syl?.text||'').replace(/[\r\n\t]+/g,' ');
   const hasLeadSpace=/^\s/.test(rawSeg);
   const hasTrailSpace=/\s$/.test(rawSeg);
   const core=cleanLyricText(rawSeg).trim();
   if(!core||!Number.isFinite(syl.time))continue;
   if(hasLeadSpace&&words.length&&!/\s$/.test(words[words.length-1].text)){
    words[words.length-1]={...words[words.length-1],text:words[words.length-1].text+' '};
   }
   const segText=core+(hasTrailSpace?' ':'');
   const wt=Math.max(0,syl.time/1000);
   const wd=Number(syl.duration)||0;
   words.push({
    time:Math.round(wt*1000)/1000,
    ...(wd>0?{endTime:Math.round((wt+wd/1000)*1000)/1000}:{}),
    ...(syl?.isBackground===true?{isBackground:true}:{}),
    text:segText,
   });
  }
  if(words.length){
   words[words.length-1]={...words[words.length-1],text:words[words.length-1].text.replace(/\s+$/,'')};
  }
  const sylJoined=words.map(w=>w.text).join('').replace(/\s+/g,' ').trim();
  const rawText=cleanLyricText(String(item.text||'')).replace(/\s+/g,' ').trim();
  const sylCore=sylJoined.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  const rawCore=rawText.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  const useJoined=Boolean(words.length&&sylJoined&&(!rawText||sylCore===rawCore));
  const preferRaw=Boolean(rawText&&/\s/.test(rawText)&&!/\s/.test(sylJoined));
  const text=preferRaw?rawText:(useJoined?sylJoined:rawText);
  if(!text)continue;
  if(
   item?.isInstrumental===true||
   String(item?.type||'').toLowerCase()==='instrumental'||
   INSTRUMENTAL_LINE_RE.test(text)
  ){
   sealPrevEndTime(lines,Math.round(lineStart*1000)/1000);
   continue;
  }
  if(useJoined){
   for(let i=1;i<words.length;i++){
    if(words[i].time<words[i-1].time&&!words[i].isBackground){
     words[i]={...words[i],time:words[i-1].time};
    }
   }
  }
  const lineEnd=rawDur>0
   ? Math.round(((item.time+rawDur)/1000)*1000)/1000
   : words.length&&words[words.length-1]?.endTime;
  const singer=typeof item?.element?.singer==='string'?item.element.singer:undefined;
  lines.push({
   time:Math.round((words.length&&words[0].time>0&&words[0].time<lineStart+0.5?Math.min(lineStart,words[0].time):lineStart)*1000)/1000,
   ...(lineEnd&&lineEnd>lineStart?{endTime:lineEnd}:{}),
   ...(singer?{singer}:{}),
   text,
   ...(useJoined?{words}:{}),
  });
 }
 if(lines.length<3)return null;
 lines.sort((a,b)=>a.time-b.time);
 const plain=lines.map(l=>l.text).join('\n');
 if(lyricDefects(plain)>2)return null;
 const metaDur=lyricsPlusDuration(json);
 if(fallbackDuration>25&&metaDur>0&&Math.abs(metaDur-fallbackDuration)>Math.max(20,fallbackDuration*0.12))return null;
 const untimed=json?.type==='None'||lines.every(line=>line.time<=0.05);
 const trackName=String(meta?.title||fallbackTitle||'').trim();
 const artistName=String(meta?.artist||fallbackArtist||'').trim();
 if(!trackName||!artistName)return null;
 return {
  id:0,
  trackName,
  artistName,
  albumName:typeof meta?.album==='string'?meta.album:undefined,
  duration:metaDur,
  metaVerified:Boolean(meta?.title&&meta?.artist&&metaDur>0),
  instrumental:false,
  syncedLyrics:untimed?'':linesToSyncedLrc(lines),
  plainLyrics:plain,
  hasSynced:!untimed,
  ...(untimed?{}:{preparsedLines:lines.slice(0,2000)}),
  sourceName:'LyricsPlus',
  origin:/^(?:apple|lrc\.red)$/i.test(String(meta?.source||''))?'apple':'musixmatch',
 };
}

const LYRICS_PLUS_URL='https://lyricsplus.binimum.org/v2/lyrics/get?';

async function requestLyricsPlus(params:Record<string,string>,title:string,artist:string,duration:number,signal:AbortSignal):Promise<LyricsSearchCandidate|null>{
 // The service drops one request in several with a 5xx that works a moment later.
 for(let attempt=0;attempt<2&&!signal.aborted;attempt++){
  try{
   const res=await catalogFetch(LYRICS_PLUS_URL+new URLSearchParams(params),{signal:AbortSignal.any([signal,AbortSignal.timeout(7000)])});
   if(res.ok)return parseLyricsPlusPayload(await res.json(),title,artist,duration);
   if(res.status<500)return null;
  }catch{/* retried below */}
  if(!attempt)await new Promise(resolve=>setTimeout(resolve,350));
 }
 return null;
}

/** Recording codes of the released versions with this name and length. */
async function recordingCodes(title:string,artist:string,duration:number,signal:AbortSignal):Promise<string[]>{
 try{
  const response=await catalogFetch('https://api.deezer.com/search?'+new URLSearchParams({q:`${title} ${artist}`.trim(),limit:'15'}),{signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
  if(!response.ok)return [];
  const rows=(await response.json())?.data;
  if(!Array.isArray(rows))return [];
  const ranked=rows
   .map((row:any)=>({isrc:String(row?.isrc||''),score:recordingMatch({title,artist,duration},{title:String(row?.title||''),artist:String(row?.artist?.name||''),duration:Number(row?.duration)||0,album:String(row?.album?.title||'')},2.2)}))
   .filter(row=>row.score>0&&/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(row.isrc))
   .sort((a,b)=>b.score-a.score);
  return [...new Set(ranked.map(row=>row.isrc))].slice(0,2);
 }catch{return [];}
}

/**
 * Apple's syllable timing for this exact recording. Asking by name can return a
 * live cut or a DJ mix, so a different length is asked again by recording code.
 */
async function fetchLyricsPlusCandidate(
 title:string,
 artist:string,
 duration:number,
 signal:AbortSignal
):Promise<LyricsSearchCandidate|null>{
 if(!title.trim())return null;
 const named={title:title.trim(),...(artist.trim()?{artist:artist.trim()}:{})};
 const timed=duration>10?{duration:String(Math.round(duration))}:{} as Record<string,string>;
 const fits=(row:LyricsSearchCandidate|null)=>Boolean(row?.hasSynced&&(!duration||Math.abs(row.duration-duration)<=1.3)&&recordingMatch({title,artist},{title:row.trackName,artist:row.artistName,album:row.albumName},60)>0);
 const codes=duration>10&&artist.trim()?recordingCodes(title,artist,duration,signal):Promise.resolve([]);
 const first=await requestLyricsPlus({...named,...timed,source:'apple,lyricsplus,musixmatch-word,spotify,musixmatch'},title,artist,duration,signal);
 if(fits(first)||signal.aborted)return first;
 for(const isrc of await codes){
  const row=await requestLyricsPlus({isrc,source:'apple'},title,artist,duration,signal);
  // The code already identifies the song; names may come back in another alphabet.
  if(row?.hasSynced&&Math.abs(row.duration-duration)<=2.2)return {...row,trackName:title,artistName:artist,albumName:undefined,metaVerified:true};
  if(signal.aborted)return first;
 }
 const other=await requestLyricsPlus({...named,...timed,source:'musixmatch-word,spotify,musixmatch'},title,artist,duration,signal);
 return fits(other)?other:first?.hasSynced?first:other||first;
}

/** YouTube Music publishes line timing per recording, so an exact video id needs no guessing. */
async function fetchYouTubeLyrics(title:string,artist:string,duration:number,playing:YouTubeRecording|null,signal:AbortSignal):Promise<{row:LyricsSearchCandidate|null;official:YouTubeRecording|null}>{
 const asRow=(recording:YouTubeRecording,lines:LyricLine[],exact:boolean):LyricsSearchCandidate=>({
  id:0,trackName:title,artistName:artist,duration:recording.duration,instrumental:false,
  syncedLyrics:linesToSyncedLrc(lines),plainLyrics:lines.map(line=>line.text).join('\n'),
  hasSynced:true,preparsedLines:lines,sourceName:'YouTube Music',origin:'youtube',exact,
 });
 try{
  if(playing?.lyricsId){
   const lines=await timedLyrics(playing.lyricsId,signal);
   if(lines.length>=3)return {row:asRow(playing,lines,true),official:playing};
  }
  if(!artist&&!duration)return {row:null,official:null};
  const hit=await findOfficialRecording({title,artist,duration},signal,60);
  if(!hit)return {row:null,official:null};
  const official=await recordingById(hit.recording.id,signal);
  const lines=official?.lyricsId?await timedLyrics(official.lyricsId,signal):[];
  return {row:official&&lines.length>=3?asRow(official,lines,false):null,official};
 }catch{
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  return {row:null,official:null};
 }
}

/** Live multi-provider candidate search (LyricsPlus TTML + LRCLIB + Netease + Kugou) for the "Arreglar letra" picker UI. */
export async function searchLyricsCandidates(
 title:string,
 artist:string,
 duration:number,
 signal:AbortSignal
):Promise<LyricsSearchCandidate[]>{
 const q=[title.trim(),artist.trim()].filter(Boolean).join(' ').trim();
 if(!q)return [];

 const [ytRes, lpRes, lrcRes, neteaseRes, kugouRes] = await Promise.allSettled([
  fetchYouTubeLyrics(title,artist,duration,null,signal),
  artist.trim()?fetchLyricsPlusCandidate(title,artist,duration,signal):Promise.resolve(null),
  (async():Promise<LyricsSearchCandidate[]>=>{
   const response=await catalogFetch(
    'https://lrclib.net/api/search?'+new URLSearchParams({q}),
    {signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])}
   );
   if(!response.ok)return [];
   const rows=await response.json();
   if(!Array.isArray(rows))return [];
   return rows
    .filter((row:any)=>row&&typeof row.trackName==='string'&&(row.syncedLyrics||row.plainLyrics||row.instrumental))
    .map((row:any):LyricsSearchCandidate=>({
     id:Number(row.id)||0,
     trackName:String(row.trackName||''),
     artistName:String(row.artistName||''),
     albumName:typeof row.albumName==='string'?row.albumName:undefined,
     duration:Number(row.duration)||0,
     instrumental:row.instrumental===true,
     syncedLyrics:String(row.syncedLyrics||''),
     plainLyrics:String(row.plainLyrics||''),
     hasSynced:Boolean(row.syncedLyrics&&parseLrc(String(row.syncedLyrics)).length>=3),
    }));
  })(),
  fetchNeteaseCandidates(title,artist,duration,signal,3),
  fetchKugouCandidates(title,artist,duration,signal,2),
 ]);

 const combined:LyricsSearchCandidate[]=[
  ...(lpRes.status==='fulfilled'&&lpRes.value?[lpRes.value]:[]),
  ...(ytRes.status==='fulfilled'&&ytRes.value.row?[ytRes.value.row]:[]),
  ...(lrcRes.status==='fulfilled'?lrcRes.value:[]),
  ...(neteaseRes.status==='fulfilled'?neteaseRes.value:[]),
  ...(kugouRes.status==='fulfilled'?kugouRes.value:[]),
 ];

 const seen=new Set<string>();
 const deduped:LyricsSearchCandidate[]=[];
 for(const item of combined){
  const sig=JSON.stringify([musicText(item.trackName),musicText(item.artistName),item.duration,item.preparsedLines||item.syncedLyrics||item.plainLyrics]);
  if(seen.has(sig))continue;
  seen.add(sig);
  deduped.push(item);
 }

 return deduped.map(item=>({item,score:scoreLyricsCandidate(item,title,artist,duration,true)}))
  .sort((a,b)=>b.score-a.score||Number(b.item.hasSynced)-Number(a.item.hasSynced))
  .slice(0,25).map(({item})=>item);
}

/** Below this, one weak source is the only evidence and the verses stay untimed. */
const MIN_TIMING_CONFIDENCE=0.3;

async function fetchLyrics(title:string,artist:string,duration:number,online:boolean,signal:AbortSignal,force=false,trackId?:string,videoId=''):Promise<Lyrics|null>{
 // 1. Persistent user override always wins immediately (works offline too!)
 if(trackId&&!force){
  const custom=await getTrackLyricsOverride(trackId);
  if(custom)return custom;
 }

 let {track,performer}=lyricsLookupIdentity(title,artist);
 if(isUnknownArtist(performer))performer='';
 const variants=[...extractVariantTokens(title)].sort();
 const key=JSON.stringify([musicText(track),musicText(performer),Math.round(duration||0),variants.join(','),videoId]);
 const matchTitle=variants.length?`${track} (${variants.join(', ')})`:track;
 await readCache();
 const rawHit=cache[key];
 // Without a connection an older result is still better than an empty screen.
 const current=(row:Cached)=>!online||(row.revision||0)>=CACHE_REVISION;
 const hit=rawHit&&current(rawHit)&&!rawHit.value?.estimatedSync&&
  (!rawHit.value?.lines.length||lyricsCacheMatches(key,rawHit.value,title,artist,duration))&&
  lyricDefects([rawHit.value?.plain||'',...(rawHit.value?.lines||[]).map(line=>line.text)].join('\n'))===0?rawHit:undefined;
 if(hit&&(!online||(!force&&hit.revision===CACHE_REVISION&&Date.now()-hit.time<(hit.value?.lines.length?30*86400000:hit.value?.instrumental?86400000:hit.value?900000:180000))))return hit.value;
 const saved=Object.entries(cache)
  .filter(([id,row])=>current(row)&&!row.value?.estimatedSync&&!!row.value?.lines.length&&lyricsCacheMatches(id,row.value,title,artist,duration)&&lyricDefects(row.value.lines.map(line=>line.text).join('\n'))===0)
  .map(([,row])=>row)
  .sort((a,b)=>(b.revision||0)-(a.revision||0)||b.time-a.time)[0];

 if(saved&&lyricDefects(saved.value?.plain||'')===0&&(!online||(!force&&saved.revision===CACHE_REVISION&&Date.now()-saved.time<30*86400000)))return saved.value;
 if(!online)return null;
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');

 const overall=AbortSignal.any([signal,AbortSignal.timeout(28000)]);

 // 1. What YouTube says is playing names the song better than a file name or an uploader.
 const playing=videoId?await recordingById(videoId,overall).catch(()=>null):null;
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 if(playing&&(playing.kind==='track'||playing.kind==='video')&&playing.artists[0]?.name){
  performer=playing.artists[0].name;
  track=cleanTitle(playing.title)||track;
 }
 const length=duration||playing?.duration||0;
 if(!performer&&track.length>=2){
  try{
   const resolved=await lookupTrackMetadataOnline(track,'',length,overall);
   if(resolved?.artist&&!isUnknownArtist(resolved.artist))performer=primaryArtist(resolved.artist);
  }catch{/* continue without resolved artist */}
 }

 let successful=false,lastError:unknown;
 const lookup=async(url:string)=>{
  try{
   const response=await catalogFetch(url,{signal:AbortSignal.any([overall,AbortSignal.timeout(6500)])});
   if(!response.ok&&response.status!==404)throw Error('No se pudo consultar la letra.');
   successful=true;
   return response.ok?await response.json():null;
  }catch(error){
   if(signal.aborted)throw new DOMException('Cancelado','AbortError');
   lastError=error;
   return null;
  }
 };

 // 2. Ask the independent sources at once.
 const openRows:any[]=[];
 const addOpenRows=(value:unknown)=>{for(const row of Array.isArray(value)?value:value?[value]:[])if(row&&typeof row==='object')openRows.push(row);};
 const exactQuery=new URLSearchParams({track_name:track,artist_name:performer,...(length>0?{duration:String(Math.round(length))}:{})});
 const [plus,youtube]=await Promise.all([
  track&&performer?fetchLyricsPlusCandidate(track,performer,length,overall):Promise.resolve(null),
  track?fetchYouTubeLyrics(matchTitle,performer,length,playing,overall):Promise.resolve({row:null,official:null}),
  track&&performer?lookup('https://lrclib.net/api/get?'+exactQuery).then(addOpenRows):Promise.resolve(),
  track?lookup('https://lrclib.net/api/search?'+new URLSearchParams({q:[track,performer].filter(Boolean).join(' ')})).then(addOpenRows):Promise.resolve(),
 ]);
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 if(plus||youtube.row||youtube.official)successful=true;

 type Timed=TimedCandidate&{source:Lyrics['source'];id:number};
 const pool:Timed[]=[];
 const seen=new Set<string>();
 const addTimed=(row:any,origin:TimedCandidate['origin'],source:Lyrics['source'])=>{
  const lines:LyricLine[]=row?.preparsedLines?.length?row.preparsedLines:typeof row?.syncedLyrics==='string'?alignLyricText(parseLrc(row.syncedLyrics),String(row.plainLyrics||'')):[];
  if(lines.length<3||lyricDefects(lines.map(line=>line.text).join('\n'))>2)return;
  const rowDuration=Number(row.duration)||0;
  if(!row.exact&&!recordingMatch({title:matchTitle,artist:performer,duration:performer?0:length},{title:row.trackName,artist:row.artistName,duration:rowDuration,album:row.albumName},60))return;
  if(!validateSyncedTimelineCoherence(lines,rowDuration||length))return;
  const signature=origin+JSON.stringify([Math.round(rowDuration),lines.length,lines[0].time,lines[lines.length-1].time]);
  if(seen.has(signature))return;
  seen.add(signature);
  pool.push({origin,source,lines,duration:rowDuration,exact:row.exact===true,id:Number(row.id)||0});
 };
 if(plus)addTimed(plus,plus.origin||'apple','LyricsPlus');
 if(youtube.row)addTimed(youtube.row,'youtube','YouTube Music');
 const nearest=(row:any)=>length&&Number(row.duration)?Math.abs(Number(row.duration)-length):99;
 for(const row of openRows.filter(row=>row.syncedLyrics).sort((a,b)=>nearest(a)-nearest(b)).slice(0,8))addTimed(row,'lrclib','LRCLIB');

 // 3. Kugou and NetEase know syllables but their text is weak: they are asked
 //    only when nobody better gave word timing, or when nothing fits this cut.
 let choice=chooseTimedLyrics(pool,length);
 if(track&&(!choice||!choice.confidence||!hasWords(choice.lines))&&!(openRows.some(row=>row.instrumental===true)&&!pool.length)){
  const [netease,kugou]=await Promise.all([
   fetchNeteaseCandidates(matchTitle,performer,length,overall,2),
   fetchKugouCandidates(matchTitle,performer,length,overall,2),
  ]);
  if(netease.length||kugou.length)successful=true;
  for(const row of netease)addTimed(row,'netease','Netease');
  for(const row of kugou)addTimed(row,'kugou','Kugou');
  choice=chooseTimedLyrics(pool,length);
 }
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');

 const withWords=(lines:LyricLine[])=>{
  if(hasWords(lines))return lines;
  for(const donor of pool.filter(row=>hasWords(row.lines))){
   const result=graftWords(lines,donor.lines);
   if(hasWords(result))return result;
  }
  return lines;
 };
 const placed=choice&&choice.confidence>=MIN_TIMING_CONFIDENCE&&validateSyncedTimelineCoherence(choice.lines,length)?withWords(choice.lines):[];

 // 4. When another cut is playing, keep the lyric as timed for the released audio.
 let reference:Lyrics['reference'];
 const official=youtube.official;
 if(official&&official.id!==videoId&&official.duration&&(!placed.length||(choice?.confidence||0)<1.5)){
  const onOfficial=chooseTimedLyrics(pool,official.duration);
  if(onOfficial&&onOfficial.confidence>=MIN_TIMING_CONFIDENCE)reference={lines:withWords(onOfficial.lines),videoId:official.id,duration:official.duration};
 }

 let value:Lyrics|null=null;
 const plainRow=openRows
  .map(row=>({row,score:scoreLyricsCandidate({...row,syncedLyrics:''},matchTitle,performer,length,!performer)}))
  .filter(item=>item.score>0)
  .sort((a,b)=>b.score-a.score)[0]?.row;
 const wording=placed.length?placed:choice?.lines||reference?.lines||[];
 if(wording.length){
  value={
   plain:wording.map(line=>line.text).join('\n').slice(0,120000),
   lines:placed,
   instrumental:false,
   source:choice?.candidate.source||'YouTube Music',
   sourceId:choice?.candidate.id||0,
   fetchedAt:Date.now(),
   recordingDuration:length||undefined,
   confidence:placed.length?choice!.confidence:0,
   ...(reference?{reference}:{}),
  };
 }else if(plainRow||plus?.plainLyrics){
  value={
   plain:cleanLyricText(String(plainRow?.plainLyrics||plus?.plainLyrics||'')).slice(0,120000),
   lines:[],
   instrumental:plainRow?.instrumental===true,
   source:plainRow?'LRCLIB':'LyricsPlus',
   sourceId:Number(plainRow?.id)||0,
   fetchedAt:Date.now(),
   recordingDuration:length||undefined,
  };
 }

 // Stage 5: Lyrics.ovh fallback for plain lyrics
 if(!value&&track&&performer){
  const fallback=await lookup('https://api.lyrics.ovh/v1/'+encodeURIComponent(performer)+'/'+encodeURIComponent(track));
  if(typeof fallback?.lyrics==='string'&&fallback.lyrics.trim()){
   value={plain:cleanLyricText(fallback.lyrics).slice(0,120000),lines:[],instrumental:false,source:'Lyrics.ovh',sourceId:0,fetchedAt:Date.now()};
  }
 }

 if(value&&lyricDefects(value.lines.map(line=>line.text).join('\n'))>0){
  if(value.plain&&lyricDefects(value.plain)===0)value={...value,lines:[]};
  else value=null;
 }
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 // Never overwrite validated synced LRC with plain-only results.
 if(!value?.lines.length&&saved?.value?.lines.length&&!saved.value.estimatedSync)return saved.value;
 if(!successful&&!value){if(hit?.value)return hit.value;throw lastError||Error('No se pudo conectar con las fuentes de letras.');}
 cache[key]={time:Date.now(),value,revision:CACHE_REVISION};
 cache=Object.fromEntries(Object.entries(cache).sort((a,b)=>b[1].time-a[1].time).slice(0,160));
 await set('lyrics',cache,store).catch(()=>{});
 return value;
}

/** Remembers the lyric once it has been placed on this recording, or that it cannot be (null). */
export async function keepPlacedLyrics(value:Lyrics,lines:LyricLine[]|null):Promise<Lyrics>{
 const next:Lyrics={...value,...(lines?{lines,plain:lines.map(line=>line.text).join('\n'),confidence:3}:{}),reference:undefined};
 const entry=Object.entries(cache).find(([,row])=>row.value===value);
 if(entry){
  cache[entry[0]]={...entry[1],value:next};
  await set('lyrics',cache,store).catch(()=>{});
 }
 return next;
}

type PendingLyrics={promise:Promise<Lyrics|null>;controller:AbortController;users:number;done:boolean};
const pendingLyrics=new Map<string,PendingLyrics>();

/** Shared requests keep both player views in sync without duplicate traffic. */
export async function loadLyrics(
 title:string,
 artist:string,
 duration:number,
 online:boolean,
 signal:AbortSignal,
 force=false,
 trackId?:string,
 videoId=''
):Promise<Lyrics|null>{
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 const key=JSON.stringify([trackId||'',title.trim().toLocaleLowerCase(),artist.trim().toLocaleLowerCase(),Math.round(duration||0),online,force,videoId]);
 let job=pendingLyrics.get(key);
 if(!job){
  const controller=new AbortController();
  job={controller,users:0,done:false,promise:fetchLyrics(title,artist,duration,online,controller.signal,force,trackId,videoId)};
  const entry=job;
  pendingLyrics.set(key,entry);
  void entry.promise.finally(()=>{entry.done=true;if(pendingLyrics.get(key)===entry)pendingLyrics.delete(key);}).catch(()=>{});
 }
 const entry=job;entry.users++;
 return new Promise((resolve,reject)=>{
  let settled=false;
  const finish=(value:Lyrics|null,error?:unknown)=>{
   if(settled)return;
   settled=true;
   signal.removeEventListener('abort',abort);
   entry.users--;
   if(!entry.users&&!entry.done){entry.controller.abort();if(pendingLyrics.get(key)===entry)pendingLyrics.delete(key);}
   if(error)reject(error);else resolve(value);
  };
  const abort=()=>finish(null,new DOMException('Cancelado','AbortError'));
  signal.addEventListener('abort',abort,{once:true});
  entry.promise.then(value=>finish(value),error=>finish(null,error));
 });
}

