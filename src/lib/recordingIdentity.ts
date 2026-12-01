import {artistKey} from './artistIdentity';
/** Keep real versions distinct; remove promotional labels, not the song's words. */
export const recordingTitle=(value:string)=>artistKey(value.replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|con)\s+[^)\]]*[)\]]/gi,'').replace(/\s*[([][^)\]]*(?:official|oficial|audio|lyrics?|visualizer|video|remaster(?:ed)?\s*\d*)[^)\]]*[)\]]/gi,'').replace(/\s*[-–—]\s*(?:official|oficial|audio|lyrics?|visualizer|video).*$/i,'')).replace(/\s+/g,' ').trim();
export const partitionedRecording=(title:string)=>/\b(?:parte|part|pt|cap[ií]tulo)\s*[.:#-]?\s*\d+\b|\b(?:snippet|fragmento|tiktok|shorts?|full album|album completo|reacci[oó]n|karaoke|cover|sped up|slowed|8d audio|tributo|tribute|podcast)\b/i.test(title);
export function uniqueArtistRecordings<T extends {title:string;duration:number;playCount?:number;catalogPlayCount?:number}>(songs:T[]){
 const result:T[]=[];
 const byTitle=new Map<string,number[]>();
 const count=(song:T)=>song.playCount??song.catalogPlayCount??0;
 for(const song of songs){
  if(partitionedRecording(song.title))continue;
  const key=recordingTitle(song.title),group=byTitle.get(key)||[];
  const match=group.find(index=>!song.duration||!result[index].duration||Math.abs(result[index].duration-song.duration)<=8);
  if(match===undefined){group.push(result.length);byTitle.set(key,group);result.push(song);}
  else if(count(song)>count(result[match]))result[match]=song;
 }
 return result;
}
