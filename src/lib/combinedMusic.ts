import {isTauri} from '@tauri-apps/api/core';
import {recordingUnavailable} from './recordingAvailability';
import {canSearchLyricFragment,lyricFragment,verifyLyricCandidates} from './lyricFragmentSearch';
import {musicRecommendationSeeds,rankMusicRecommendations,rankMusicSearch} from './musicPreferences';
import type {Track} from '../store/AppContext';
import {discoverArtists,searchMusicCatalog,searchLyricCatalog,musicRecommendations,type MusicResult,type MusicSong} from './youtubeMusic';
import {loadCatalog,type CatalogTrack} from './musicCatalog';
import {cleanMusicQuery,curateSongs,musicText,requestedRecording} from './musicSearch';
import {creditedArtist} from './artistIdentity';
import {browseYouTube,westAccountSnapshot,type YouTubeItem} from './westAccount';
import {extractArtistAndTitleFromYouTube,isJunkUploaderArtist,isUnknownArtist} from './trackMetadataEnrich';
export type DiscoverSong=MusicSong|CatalogTrack;

function mapLinkedYouTubeItem(item: YouTubeItem): MusicSong {
  const parsed = extractArtistAndTitleFromYouTube(item.title, item.channel);
  return {
    id: item.id,
    title: parsed.title,
    artist: parsed.artist,
    artistId: item.channelId || undefined,
    duration: item.duration || 0,
    cover: item.thumbnail || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    provider: 'youtube',
  };
}

function readCachedLinkedYouTube(query: string): MusicSong[] {
  try {
    const raw = localStorage.getItem('west_yt_cache_v1');
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, { items?: YouTubeItem[] }>;
    const seen = new Set<string>();
    const all: MusicSong[] = [];
    for (const entry of Object.values(map || {})) {
      for (const item of entry?.items || []) {
        if (!item?.id || item.id.length !== 11 || seen.has(item.id)) continue;
        seen.add(item.id);
        all.push(mapLinkedYouTubeItem(item));
      }
    }
    const clean = musicText(query);
    if (!clean) return all.slice(0, 15);
    const tokens = clean.split(' ').filter(Boolean);
    return all
      .filter(song => {
        const hay = musicText(`${song.title} ${song.artist}`);
        return tokens.every(t => hay.includes(t));
      })
      .slice(0, 15);
  } catch {
    return [];
  }
}

async function searchLinkedYouTubeMusic(query: string, signal: AbortSignal): Promise<MusicSong[]> {
  if (!isTauri() || signal.aborted) return [];
  const acct = westAccountSnapshot();
  if (!acct.youtubeReady && !acct.youtubeLinked) return [];
  if (!acct.youtubeReady) return readCachedLinkedYouTube(query);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    const timeoutOrAbort = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), 4500);
      onAbort = () => reject(new DOMException('Cancelado', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
    });
    const res = await Promise.race([
      browseYouTube({ view: query ? 'discover' : 'favorites', query: query || undefined, musicOnly: true }),
      timeoutOrAbort,
    ]);
    if (signal.aborted) return [];
    const live = (res?.items || [])
      .filter(item => item?.id && item.id.length === 11)
      .slice(0, 15)
      .map(mapLinkedYouTubeItem);
    return live.length ? live : readCachedLinkedYouTube(query);
  } catch {
    return signal.aborted ? [] : readCachedLinkedYouTube(query);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}
export const eligibleAudius=(item:CatalogTrack)=>item.verified===true&&!item.remix&&item.duration>=30&&item.duration<=1200&&!!item.cover&&!/podcast|spoken|audiobook|sound effect/i.test(item.genre||'');
export function mergeMusic(primary:MusicSong[],secondary:CatalogTrack[],query=''):DiscoverSong[]{
 const originals=curateSongs(primary.filter(song=>!recordingUnavailable(song.id)),query),independent=curateSongs(secondary.filter(eligibleAudius),query),limit=originals.length?Math.max(1,Math.ceil(originals.length/4)):12;
 // Provider priority is maintained when a recording exists in both catalogs.
 return curateSongs<DiscoverSong>([...originals,...independent.slice(0,limit)],query);
}
export function representativeMusicArtist(lead: DiscoverSong | undefined, query: string): string | undefined {
 if (!lead) return undefined;
 const artist=lead.artist.split(/[,;]|\s+(?:feat\.?|ft\.?|featuring)\s+/i,1)[0].replace(/\s*-\s*Topic$/i,'').trim();
 if (isUnknownArtist(artist) || isJunkUploaderArtist(artist)) return undefined;
 const title=cleanMusicQuery(lead.title), actual=cleanMusicQuery(query), name=cleanMusicQuery(artist);
 if (!title || !name) return undefined;
 if (actual===title || actual===`${title} ${name}` || actual===`${name} ${title}`) return artist;
}

export function representativeMusicSearch(matches: DiscoverSong[], related: MusicSong[], query: string): DiscoverSong[] {
 const lead=matches[0], artist=representativeMusicArtist(lead,query);
 if (!lead || !artist) return matches;
 const verifiedArtistId='provider' in lead ? lead.artistId : undefined;
 const titles=new Set([cleanMusicQuery(lead.title)]), ids=new Set([lead.id]);
 const distinct=(song:DiscoverSong)=>{
  const title=cleanMusicQuery(song.title);
  if (!title || ids.has(song.id) || titles.has(title)) return false;
  titles.add(title);ids.add(song.id);
  return true;
 };
 const adjacent=related.filter(song=>{
  const credits=song.artistIds?.length ? song.artistIds : song.artistId ? [song.artistId] : [];
  return song.duration>=20 && song.duration<=1200 && !recordingUnavailable(song.id) &&
   requestedRecording('',song.title,song.album) && creditedArtist(song.artist,artist) &&
   (!verifiedArtistId || !credits.length || credits.includes(verifiedArtistId));
 }).sort((a,b)=>(b.playCount||0)-(a.playCount||0));
 const representative:MusicSong[]=[];
 for (const song of adjacent) {
  if (distinct(song)) representative.push(song);
  if (representative.length===8) break;
 }
 return [lead,...representative,...matches.slice(1).filter(distinct)];
}
export async function discoverMusic(query:string,kind:'all'|'song'|'artist'|'album',preferences:{tracks:Track[];history?:string[];playCounts?:Record<string,number>},signal:AbortSignal,onPartial?:(value:MusicResult&{items:DiscoverSong[]})=>void):Promise<MusicResult&{items:DiscoverSong[]}>{
 const clean=cleanMusicQuery(query),seed=musicRecommendationSeeds(preferences)[0];
 if(kind==='artist'){const result=await discoverArtists(preferences,clean,signal);return {...result,items:result.songs};}
 const explicit=/^\s*(?:letra|lyrics)\s*:|^["“]/i.test(query)&&canSearchLyricFragment(query);
 if(explicit){const songs=await verifyLyricCandidates(query,await searchLyricCatalog(lyricFragment(query),signal),signal);return {songs,items:songs,artists:[],albums:[]};}
 const primary=clean?searchMusicCatalog(clean,kind,signal):musicRecommendations(preferences.tracks,preferences.history,preferences.playCounts,signal);
 let primaryError:unknown;
 let value=await primary.catch(error=>{primaryError=error;return {songs:[],artists:[],albums:[]};});if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 if(clean&&kind==='song'&&!value.songs.length){
  const broad=await searchMusicCatalog(clean,'all',AbortSignal.any([signal,AbortSignal.timeout(3500)])).catch(()=>null);
  signal.throwIfAborted();
  if(broad?.songs.length)value=broad;
 }
 // A full primary page needs no extra network request or secondary-provider wait.
 const originals=mergeMusic(value.songs,[],clean);
 if(originals.length>=10)return {...value,items:clean?rankMusicSearch(originals,clean,preferences):rankMusicRecommendations(originals,preferences)};
 if(originals.length)onPartial?.({...value,items:clean?rankMusicSearch(originals,clean,preferences):rankMusicRecommendations(originals,preferences)});
 const canEnrich=kind==='all'||kind==='song';
 const [extra,linkedSongs]=await Promise.all([
  canEnrich&&(clean||seed)?loadCatalog(clean||seed!,'',0,false,AbortSignal.any([signal,AbortSignal.timeout(2000)])).then(result=>result.items).catch(()=>[] as CatalogTrack[]):Promise.resolve([] as CatalogTrack[]),
  canEnrich&&originals.length<6?searchLinkedYouTubeMusic(clean,signal).catch(()=>[] as MusicSong[]):Promise.resolve([] as MusicSong[]),
 ]);
 if(signal.aborted)throw new DOMException('Cancelado','AbortError');
 const seenIds=new Set(value.songs.map(song=>song.id));
 const combinedPrimary=linkedSongs.length?[...value.songs,...linkedSongs.filter(song=>song.id&&!seenIds.has(song.id))]:value.songs;
 const items=mergeMusic(combinedPrimary,extra,clean);
 if(primaryError&&!items.length&&!extra.some(eligibleAudius))throw primaryError;
 if(!items.length&&canSearchLyricFragment(query)){const songs=await verifyLyricCandidates(query,await searchLyricCatalog(lyricFragment(query),signal),signal);return {songs,items:songs,artists:[],albums:[]};}
 return {...value,songs:combinedPrimary,items:clean?rankMusicSearch(items,clean,preferences):rankMusicRecommendations(items,preferences)};
}

