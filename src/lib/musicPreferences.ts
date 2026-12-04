import type {Track} from '../store/AppContext';
import {cleanMusicQuery,musicRelevance,musicText} from './musicSearch';

export type MusicSearchMemory={query:string;artists:string[];count:number;lastAt:number};
export const MUSIC_SEARCH_MEMORY='apheka_music_searches_v1';
const MAX_SEARCHES=40;
type StorageReader=Pick<Storage,'getItem'>;
type StorageWriter=StorageReader&Pick<Storage,'setItem'>;
const artistKey=(name:string)=>musicText(name.replace(/\s*-\s*Topic$/i,''));
const knownArtist=(name:string)=>!!artistKey(name)&&!['unknown artist','unknown','artista desconocido','various artists','varios artistas','artista de audius'].includes(artistKey(name));
const storage=()=>{try{return typeof window!=='undefined'?window.localStorage:undefined;}catch{return undefined;}};

/** Local, bounded history survives restarts; malformed entries never become preferences. */
export function readMusicSearchMemory(source:StorageReader|undefined=storage()):MusicSearchMemory[]{
  try{
    const value=JSON.parse(source?.getItem(MUSIC_SEARCH_MEMORY)||'[]');if(!Array.isArray(value))return [];
    const seen=new Set<string>();
    return value.flatMap(row=>{
      if(!row||typeof row.query!=='string'||!Number.isFinite(row.lastAt)||row.lastAt<=0)return [];
      const query=row.query.trim().slice(0,200),key=cleanMusicQuery(query);if(key.length<3||seen.has(key))return [];seen.add(key);
      return [{query,artists:Array.isArray(row.artists)?row.artists.filter((name:unknown):name is string=>typeof name==='string'&&knownArtist(name)).slice(0,4).map((name:string)=>name.slice(0,120)):[],count:Math.max(1,Math.min(1000,Number(row.count)||1)),lastAt:Math.min(Date.now(),row.lastAt)}];
    }).sort((a,b)=>b.lastAt-a.lastAt).slice(0,MAX_SEARCHES);
  }catch{return [];}
}

export function rememberMusicSearch(query:string,artists:string[],target:StorageWriter|undefined=storage(),now=Date.now()):void{
  const clean=cleanMusicQuery(query);if(clean.length<3||!target)return;
  const previous=readMusicSearchMemory(target),same=previous.find(row=>cleanMusicQuery(row.query)===clean);
  // A completed search replaces a recent typed prefix, rather than filling history with fragments.
  const rest=previous.filter(row=>{const key=cleanMusicQuery(row.query);return key!==clean&&!(now-row.lastAt<600000&&clean.startsWith(key+' '));});
  const row:MusicSearchMemory={query:query.trim().slice(0,200),artists:[...new Set(artists.filter(knownArtist))].slice(0,4),count:Math.min(1000,(same?.count||0)+1),lastAt:now};
  try{target.setItem(MUSIC_SEARCH_MEMORY,JSON.stringify([row,...rest].slice(0,MAX_SEARCHES)));}catch{/* Preference persistence must never interrupt playback. */}
}

type Preferences={tracks:Track[];history?:string[];playCounts?:Record<string,number>};
/** Familiar artists break relevance ties; a preference never outranks the requested title/artist. */
export function rankMusicSearch<T extends {title:string;artist:string;duration:number;playCount?:number;genre?:string}>(songs:T[],query:string,preferences:Preferences,searches=readMusicSearchMemory()):T[]{
 const artists=artistPreferences(preferences,searches,Date.now());
 return songs.map((song,index)=>({song,index,relevance:musicRelevance(query,song.title,song.artist),taste:artists.get(artistKey(song.artist))?.score||0}))
 .sort((a,b)=>b.relevance-a.relevance||(b.song.playCount||0)-(a.song.playCount||0)||b.taste-a.taste||a.index-b.index).map(row=>row.song);
}
function artistPreferences(preferences:Preferences,searches:MusicSearchMemory[],now:number){
  const artists=new Map<string,{name:string;score:number}>(),recent=new Map<string,number>();(preferences.history||[]).slice(0,30).forEach((id,index)=>{if(!recent.has(id))recent.set(id,index);});
  const add=(name:string,score:number)=>{if(!knownArtist(name)||score<=0)return;const key=artistKey(name),previous=artists.get(key);artists.set(key,{name:name.replace(/\s*-\s*Topic$/i,'').trim(),score:(previous?.score||0)+score});};
  for(const track of preferences.tracks){
    const index=recent.get(track.id),count=Math.max(0,preferences.playCounts?.[track.id]||0),minutes=Math.max(0,track.listenedTime||0)/60;
    const credits=track.artist.split(/[,;]|\s+(?:feat\.?|ft\.?|featuring|con|with)\s+/i).map(name=>name.trim()).filter(Boolean);
    const score=(track.librarySaved!==false?2:0)+(track.isFavorite?6:0)+Math.min(6,Math.log2(1+minutes))+Math.min(4,Math.log2(1+count))+(index===undefined?0:3/Math.sqrt(index+1));
    for(const credit of [...new Set(credits)])add(credit,score/Math.sqrt(Math.max(1,credits.length)));
  }
  for(const search of searches){const freshness=1/(1+Math.max(0,now-search.lastAt)/7776000000);for(const name of search.artists)add(name,.6*freshness*Math.min(3,Math.log2(1+search.count)));}
  return artists;
}

/** At most three catalog requests, shared with the existing search cache. */
export function musicRecommendationSeeds(preferences:Preferences,searches=readMusicSearchMemory(),now=Date.now()):string[]{
  const artists=[...artistPreferences(preferences,searches,now).values()].sort((a,b)=>b.score-a.score);
  const queries=searches.map(row=>({query:row.query,score:(2+Math.min(4,Math.log2(1+row.count)))/(1+Math.max(0,now-row.lastAt)/7776000000)})).sort((a,b)=>b.score-a.score);
  const seeds:string[]=[],seen=new Set<string>();const add=(value?:string)=>{if(!value)return;const key=cleanMusicQuery(value);if(key&&!seen.has(key)){seen.add(key);seeds.push(value);}};
  add(artists[0]?.name);add(queries[0]?.query);
  const remaining=[...artists.slice(1).map(row=>({query:row.name,score:row.score})),...queries.slice(1)].sort((a,b)=>b.score-a.score);
  for(const row of remaining){if(seeds.length>=3)break;add(row.query);}
  return seeds;
}

/** Taste affects discovery only. Explicit search relevance remains authoritative. */
export function rankMusicRecommendations<T extends {title:string;artist:string;duration:number;playCount?:number;genre?:string}>(songs:T[],preferences:Preferences,searches=readMusicSearchMemory(),now=Date.now()):T[]{
  const genres=new Map<string,number>();
  for(const track of preferences.tracks){const genre=musicText(track.genre||'');if(genre)genres.set(genre,(genres.get(genre)||0)+1+(track.isFavorite?3:0)+Math.min(4,Math.log1p(preferences.playCounts?.[track.id]||0)));}
  const artists=artistPreferences(preferences,searches,now),saved=new Map<string,Track>(),recent=new Map<string,number>();
  const recording=(title:string,artist:string)=>cleanMusicQuery(title)+'|'+artistKey(artist);
  for(const track of preferences.tracks)saved.set(recording(track.title,track.artist),track);
  const byId=new Map(preferences.tracks.map(track=>[track.id,track]));
  (preferences.history||[]).slice(0,12).forEach((id,index)=>{const track=byId.get(id);if(track&&!recent.has(recording(track.title,track.artist)))recent.set(recording(track.title,track.artist),index);});
  const ranked=songs.map((song,index)=>{
    const key=recording(song.title,song.artist),owned=saved.get(key),recentIndex=recent.get(key);
    let score=Math.log1p(artists.get(artistKey(song.artist))?.score||0)*5+Math.min(4,Math.log10(1+Math.max(0,song.playCount||0)))*.9-(owned?.librarySaved!==false&&owned?3:0)-(recentIndex===undefined?0:8/(recentIndex+1));
    if(song.genre)score+=Math.min(3,Math.log1p(genres.get(musicText(song.genre))||0));
    for(const search of searches){if(musicRelevance(search.query,song.title,song.artist)>0)score+=3*Math.min(3,Math.log2(1+search.count))/(1+Math.max(0,now-search.lastAt)/7776000000);}
    return {song,index,score,key:artistKey(song.artist)};
  });
  const result:T[]=[],used=new Map<string,number>();let last='';
  while(ranked.length){
    let best=0,bestScore=-Infinity;
    for(let i=0;i<ranked.length;i++){const item=ranked[i],score=item.score-(used.get(item.key)||0)*3-(item.key===last?9:0);if(score>bestScore){best=i;bestScore=score;}}
    const [next]=ranked.splice(best,1);result.push(next.song);last=next.key;used.set(last,(used.get(last)||0)+1);
  }
  return result;
}

export type MusicGenreBucket = {
  id: string;
  label: string;
  subtitle: string;
  query: string;
  accent: string;
  keywords: string[];
  artists: string[];
};

export type InferredTasteProfile = {
  topArtists: Array<{ name: string; score: number }>;
  genreBuckets: Array<{
    id: string;
    label: string;
    subtitle: string;
    query: string;
    accent: string;
    score: number;
    matchedArtists: string[];
    personalized: boolean;
  }>;
  dominantGenres: string[];
};

export const CURATED_GENRE_BUCKETS: MusicGenreBucket[] = [
  {
    id: 'pop_latino',
    label: 'Pop Latino',
    subtitle: 'Éxitos melódicos y balada pop actual',
    query: 'pop latino éxitos',
    accent: '#e54d2e',
    keywords: ['pop', 'latin pop', 'pop latino', 'pop rock', 'cantautor', 'latino'],
    artists: ['morat', 'sebastian yatra', 'camilo', 'shakira', 'reik', 'jesse joy', 'jesse y joy', 'sin bandera', 'juanes', 'danna', 'danna paola', 'aitana', 'tini', 'mana', 'maná', 'la oreja de van gogh'],
  },
  {
    id: 'urbano',
    label: 'Urbano y Reggaetón',
    subtitle: 'Ritmos urbanos, trap y reggaetón',
    query: 'reggaeton urbano latino',
    accent: '#f97316',
    keywords: ['reggaeton', 'urbano', 'latin urban', 'trap latino', 'dembow', 'perreo'],
    artists: ['bad bunny', 'feid', 'karol g', 'rauw alejandro', 'myke towers', 'ozuna', 'daddy yankee', 'j balvin', 'maluma', 'anuel', 'anuel aa', 'quevedo', 'mora', 'eladio carrion', 'bizarrap', 'young miko', 'omar courtz'],
  },
  {
    id: 'balada',
    label: 'Romántica y Acústica',
    subtitle: 'Baladas, acústicos e íntimos',
    query: 'balada acustica romantica',
    accent: '#ec4899',
    keywords: ['balada', 'ballad', 'acoustic', 'acustico', 'acústico', 'romantica', 'romántica', 'romantico', 'romántico', 'bolero'],
    artists: ['luis miguel', 'ricardo arjona', 'alejandro sanz', 'pablo alboran', 'ha ash', 'ha-ash', 'rio roma', 'natalia lafourcade', 'mon laferte', 'ed sheeran', 'adele'],
  },
  {
    id: 'cumbia_tropical',
    label: 'Cumbia, Salsa y Tropical',
    subtitle: 'Cumbia, bachata, salsa y fiesta tropical',
    query: 'cumbia salsa bachata tropical',
    accent: '#14b8a6',
    keywords: ['cumbia', 'salsa', 'bachata', 'merengue', 'tropical', 'vallenato', 'chicha'],
    artists: ['aventura', 'romeo santos', 'marc anthony', 'grupo 5', 'corazon serrano', 'agua marina', 'armonia 10', 'grupo frontera', 'los angeles azules', 'carlos vives', 'juan luis guerra'],
  },
  {
    id: 'indie',
    label: 'Indie y Alternativo',
    subtitle: 'Alternativo, dream pop y folk moderno',
    query: 'indie alternativo',
    accent: '#8b5cf6',
    keywords: ['indie', 'alternative', 'alternativo', 'dream pop', 'bedroom pop', 'folk'],
    artists: ['arctic monkeys', 'tame impala', 'the neighbourhood', 'lana del rey', 'cuco', 'kevin kaarl', 'ed maverick', 'zoe', 'zoé', 'siddhartha', 'mac demarco', 'cigarettes after sex', 'billie eilish'],
  },
  {
    id: 'rock',
    label: 'Rock y Clásicos',
    subtitle: 'Guitarras, himnos de rock y clásicos',
    query: 'rock en espanol clasicos',
    accent: '#ef4444',
    keywords: ['rock', 'alt rock', 'classic rock', 'punk', 'metal'],
    artists: ['soda stereo', 'gustavo cerati', 'enanitos verdes', 'caifanes', 'heroes del silencio', 'queen', 'coldplay', 'linkin park', 'nirvana', 'the beatles', 'radiohead', 'imagine dragons'],
  },
  {
    id: 'electronica',
    label: 'Electrónica y Dance',
    subtitle: 'House, synth y electrónica vibrante',
    query: 'musica electronica house dance',
    accent: '#06b6d4',
    keywords: ['electronic', 'electronica', 'electrónica', 'edm', 'house', 'techno', 'synthwave', 'dance'],
    artists: ['daft punk', 'avicii', 'calvin harris', 'david guetta', 'martin garrix', 'fred again', 'kygo', 'alan walker', 'tiesto'],
  },
  {
    id: 'hiphop',
    label: 'Hip-Hop, Rap y R&B',
    subtitle: 'Beats urbanos, flows y R&B contemporáneo',
    query: 'hip hop rap r&b',
    accent: '#f59e0b',
    keywords: ['hip-hop', 'hip hop', 'rap', 'r&b', 'rnb', 'soul', 'funk', 'trap'],
    artists: ['the weeknd', 'drake', 'kendrick lamar', 'travis scott', 'frank ocean', 'sza', 'bruno mars', 'kanye west', 'eminem', 'residente', 'canserbero', 'wos', 'trueno'],
  },
  {
    id: 'focus_lofi',
    label: 'Enfoque y Lo-fi',
    subtitle: 'Instrumentales suaves para estudiar y concentrarse',
    query: 'lofi chill estudio concentracion',
    accent: '#3b82f6',
    keywords: ['lo-fi', 'lofi', 'lo fi', 'study', 'estudio', 'focus', 'enfoque', 'concentracion', 'concentración', 'ambient', 'piano', 'beats', 'chillhop'],
    artists: ['nujabes', 'ludovico einaudi'],
  },
  {
    id: 'energia',
    label: 'Energía y Ritmo',
    subtitle: 'Temas upbeat para entrenar y activar el día',
    query: 'musica energia entrenamiento pop',
    accent: '#16a34a',
    keywords: ['workout', 'energia', 'energía', 'fitness', 'party', 'fiesta', 'upbeat', 'electropop', 'entrenamiento'],
    artists: ['dua lipa', 'taylor swift', 'harry styles', 'sabrina carpenter', 'olivia rodrigo'],
  },
  {
    id: 'relax',
    label: 'Calma y Noche',
    subtitle: 'Sonidos relajados, jazz suave y noche',
    query: 'musica tranquila calma noche',
    accent: '#6366f1',
    keywords: ['relax', 'relajacion', 'relajación', 'calma', 'chill', 'sleep', 'noche', 'jazz', 'bossa', 'acoustic chill'],
    artists: ['norah jones', 'laufey', 'john mayer'],
  },
  {
    id: 'clasica_ost',
    label: 'Instrumental y Bandas Sonoras',
    subtitle: 'Música clásica, orquestal y bandas sonoras',
    query: 'bandas sonoras instrumental piano',
    accent: '#84cc16',
    keywords: ['classical', 'clasica', 'clásica', 'soundtrack', 'ost', 'anime', 'orchestral', 'instrumental', 'bandas sonoras'],
    artists: ['hans zimmer', 'joe hisaishi', 'max richter'],
  },
];

function phraseMatches(haystack: string, needle: string): boolean {
  const h = musicText(haystack);
  const n = musicText(needle);
  if (!h || !n) return false;
  return h === n || ` ${h} `.includes(` ${n} `);
}

function splitArtistCredits(raw: string): string[] {
  return String(raw || '')
    .split(/[,;]|\s+(?:feat\.?|ft\.?|featuring|con|with|&|x)\s+/i)
    .map(name => name.trim())
    .filter(name => knownArtist(name));
}

/** Infer weighted genres and top artists solely from local & catalog metadata. */
export function inferUserTasteProfile(
  preferences: Preferences & { savedArtists?: string[] },
  searches = readMusicSearchMemory(),
  now = Date.now(),
): InferredTasteProfile {
  const artistMap = artistPreferences(preferences, searches, now);
  for (const name of preferences.savedArtists || []) {
    const clean = String(name || '').replace(/\s*-\s*Topic$/i, '').trim();
    if (!knownArtist(clean)) continue;
    const key = artistKey(clean);
    const cur = artistMap.get(key);
    if (!cur || cur.score < 3) {
      artistMap.set(key, { name: cur?.name || clean, score: (cur?.score || 0) + 2.5 });
    }
  }

  const topArtists = [...artistMap.values()].sort((a, b) => b.score - a.score);

  const bucketScores = new Map<string, number>();
  const bucketArtistContrib = new Map<string, Map<string, { name: string; score: number }>>();
  const recordBucketMatch = (bucketId: string, weight: number, artistDisplay?: string) => {
    if (weight <= 0) return;
    bucketScores.set(bucketId, (bucketScores.get(bucketId) || 0) + weight);
    if (artistDisplay && knownArtist(artistDisplay)) {
      const m = bucketArtistContrib.get(bucketId) || new Map<string, { name: string; score: number }>();
      const ak = artistKey(artistDisplay);
      const prev = m.get(ak);
      m.set(ak, { name: prev?.name || artistDisplay, score: (prev?.score || 0) + weight });
      bucketArtistContrib.set(bucketId, m);
    }
  };

  const explicitGenreWeights = new Map<string, { label: string; score: number }>();

  for (const track of preferences.tracks) {
    const count = Math.max(0, preferences.playCounts?.[track.id] || 0);
    const minutes = Math.max(0, track.listenedTime || 0) / 60;
    const primaryCredit = splitArtistCredits(track.artist)[0];

    if (track.genre) {
      const rawGenre = track.genre.trim();
      const gKey = musicText(rawGenre);
      const gWeight = 4 + (track.isFavorite ? 4 : 0) + Math.min(5, Math.log1p(count)) + Math.min(4, Math.log2(1 + minutes));
      if (gKey) {
        const curG = explicitGenreWeights.get(gKey);
        explicitGenreWeights.set(gKey, { label: curG?.label || rawGenre, score: (curG?.score || 0) + gWeight });
      }
      for (const bucket of CURATED_GENRE_BUCKETS) {
        if (bucket.keywords.some(kw => phraseMatches(rawGenre, kw))) {
          recordBucketMatch(bucket.id, gWeight, primaryCredit);
        }
      }
    }

    // Also inspect title/genre mood hints (e.g. acoustic / remix / live) lightly
    const titleWeight = 0.8 + (track.isFavorite ? 0.9 : 0) + Math.min(1.5, Math.log1p(count) * 0.4);
    for (const bucket of CURATED_GENRE_BUCKETS) {
      if (bucket.keywords.some(kw => phraseMatches(track.title, kw))) {
        recordBucketMatch(bucket.id, titleWeight, primaryCredit);
      }
    }
  }

  for (const [ak, info] of artistMap.entries()) {
    for (const bucket of CURATED_GENRE_BUCKETS) {
      const matchesArtist = bucket.artists.some(known => {
        const kk = artistKey(known);
        return ak === kk || ak.includes(kk) || kk.includes(ak);
      });
      if (matchesArtist) {
        recordBucketMatch(bucket.id, Math.min(18, info.score * 0.9), info.name);
      }
    }
  }

  for (const search of searches) {
    const freshness = 1 / (1 + Math.max(0, now - search.lastAt) / 7776000000);
    const sw = 1.6 * freshness * Math.min(3, Math.log2(1 + search.count));
    for (const bucket of CURATED_GENRE_BUCKETS) {
      if (bucket.keywords.some(kw => phraseMatches(search.query, kw))) {
        recordBucketMatch(bucket.id, sw, search.artists[0]);
      }
    }
  }

  const genreBuckets = CURATED_GENRE_BUCKETS
    .map((bucket, idx) => {
      const score = Number((bucketScores.get(bucket.id) || 0).toFixed(2));
      const matchedArtists = [...(bucketArtistContrib.get(bucket.id)?.values() || [])]
        .sort((a, b) => b.score - a.score)
        .map(x => x.name)
        .slice(0, 3);
      const personalized = score >= 2.2;
      let subtitle = bucket.subtitle;
      if (personalized) {
        if (matchedArtists.length >= 2) {
          subtitle = `Por ${matchedArtists[0]} y ${matchedArtists[1]}`;
        } else if (matchedArtists.length === 1) {
          subtitle = `Según tu gusto en ${matchedArtists[0]}`;
        } else {
          subtitle = 'Afín a tu historial musical';
        }
      }
      return {
        id: bucket.id,
        label: bucket.label,
        subtitle,
        query: bucket.query,
        accent: bucket.accent,
        score,
        matchedArtists,
        personalized,
        order: idx,
      };
    })
    .sort((a, b) => {
      if (b.personalized !== a.personalized) return Number(b.personalized) - Number(a.personalized);
      if (Math.abs(b.score - a.score) > 0.01) return b.score - a.score;
      return a.order - b.order;
    })
    .map(({ order: _order, ...rest }) => rest);

  const dominantGenres = [
    ...genreBuckets.filter(b => b.personalized).map(b => b.label),
    ...[...explicitGenreWeights.values()]
      .sort((a, b) => b.score - a.score)
      .map(x => x.label)
      .filter(lbl => !genreBuckets.some(b => b.personalized && phraseMatches(b.label, lbl))),
  ].slice(0, 8);

  return {
    topArtists,
    genreBuckets,
    dominantGenres,
  };
}

/** Score an external mood/genre label (e.g. from YouTube Music) against user taste metadata. */
export function scoreMoodLabelAffinity(
  label: string,
  profile: InferredTasteProfile,
): { score: number; matchedArtists: string[] } {
  const norm = musicText(label);
  if (!norm) return { score: 0, matchedArtists: [] };
  let bestScore = 0;
  let matchedArtists: string[] = [];

  for (const bucket of profile.genreBuckets) {
    if (!bucket.personalized || bucket.score <= 0) continue;
    const def = CURATED_GENRE_BUCKETS.find(b => b.id === bucket.id);
    const hit =
      phraseMatches(bucket.label, norm) ||
      phraseMatches(norm, bucket.label) ||
      (def?.keywords.some(kw => phraseMatches(norm, kw) || phraseMatches(kw, norm)) ?? false);
    if (hit && bucket.score > bestScore) {
      bestScore = bucket.score;
      matchedArtists = bucket.matchedArtists;
    }
  }

  for (const dg of profile.dominantGenres) {
    if (phraseMatches(norm, dg) || phraseMatches(dg, norm)) {
      bestScore = Math.max(bestScore, 3);
    }
  }

  return { score: bestScore, matchedArtists };
}
