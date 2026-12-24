import { musicText } from './musicSearch';

/** Decides whether two entries name the same recording. Shared by lyrics, covers, names and canvas. */

export const cleanTitle=(value:string)=>value
  .replace(/\.(?:mp3|flac|m4a|wav|ogg|opus|aac|webm)$/i,'')
  .replace(/^\s*\d{1,2}\s*[.\-–—]\s+/,'')
  .replace(/\s*[([][^)\]]*(?:official|oficial|music video|video\s*(?:oficial|clip|musical|lyric)?|lyrics?|letra|audio|visualizer|visualiser|hd|4k|hq|mv|remaster(?:ed)?|explicit|clean|radio edit|album version|single version|deluxe|bonus track|extended|live|acoustic|acústico|unplugged|slowed|reverb|sped up|speed up|nightcore|karaoke|instrumental|version|versión|feat\.?|ft\.?|with\s+[^)\]]+|prod\.?\s+[^)\]]+|19\d\d|20\d\d)[^)\]]*[)\]]/gi,'')
  .replace(/\s+(?:feat\.?|ft\.?|with|prod\.?\s*by)\s+.+$/i,'')
  .replace(/\s*(?:\||\/\/)\s*(?:official|oficial|lyrics?|letra|audio|video|hd|4k).*$/i,'')
  .replace(/\s+-\s*(?:official|oficial|lyrics?|letra|audio|video|remaster(?:ed)?|single|album|live|acoustic).*$/i,'')
  .replace(/\s+/g,' ')
  .trim()
  .slice(0,300);

export const primaryArtist=(value:string)=>value
  .replace(/\s*-\s*Topic$/i,'')
  .replace(/\s*(?:VEVO|Official|Oficial|Music|Records|Channel|TV)$/i,'')
  .split(/\s*(?:,|&|;|feat\.?|ft\.?|×|\bx\b|\by\b|\/)\s*/i)[0]
  .replace(/\s+/g,' ')
  .trim();

export const allArtists=(value:string)=>value
  .replace(/\s*-\s*Topic$/i,'')
  .replace(/\s*(?:VEVO|Official|Oficial)$/i,'')
  .split(/\s*(?:,|&|;|feat\.?|ft\.?|×|\bx\b|\by\b|\/)\s*/i)
  .map(part=>musicText(part))
  .filter(Boolean);

export function tokenSimilarity(a:string,b:string):number{
  if(!a||!b)return 0;
  if(a===b)return 1;
  if(a.includes(b)||b.includes(a)){
    const ratio=Math.min(a.length,b.length)/Math.max(a.length,b.length);
    if(ratio>=0.58)return 0.78+ratio*0.18;
  }
  const ta=new Set(a.split(' ').filter(Boolean));
  const tb=new Set(b.split(' ').filter(Boolean));
  if(!ta.size||!tb.size)return 0;
  let shared=0;
  for(const tok of ta)if(tb.has(tok))shared++;
  const jaccard=shared/(ta.size+tb.size-shared);
  const containment=shared/Math.min(ta.size,tb.size);
  return Math.max(jaccard,containment*0.88);
}

const AUDIO_VARIANT_RE=/\b(?:live|en\s+vivo|concert|concierto|acoustic|ac[uú]stic[oa]|unplugged|remix|sped\s*up|speed\s*up|slowed|reverb|nightcore|radio\s*edit|extended|karaoke|instrumental|demo|tiny\s*desk|mtv|orchestral|piano\s+version|guitar\s+version|cover|mixed|dj\s+mix)\b/gi;

export function extractVariantTokens(raw:string):Set<string>{
 const out=new Set<string>();
 for(const m of String(raw||'').matchAll(AUDIO_VARIANT_RE)){
  const t=musicText(m[0]);
  if(t==='en vivo'||t==='concert'||t==='concierto'||t==='mtv'||t==='tiny desk')out.add('live');
  else if(t==='acustico'||t==='acustica'||t==='unplugged')out.add('acoustic');
  else if(t==='speed up')out.add('sped up');
  else if(t==='dj mix')out.add('mixed');
  else if(t)out.add(t);
 }
 return out;
}

function editSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (!longest || Math.abs(a.length - b.length) / longest > 0.3) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    }
    row = next;
  }
  return 1 - row[b.length] / longest;
}

/** Every reasonable way to write the same title: with and without a subtitle in brackets. */
function titleForms(title: string): string[] {
  const clean = cleanTitle(title);
  return [...new Set([musicText(clean), musicText(clean.replace(/\s*[([][^)\]]*[)\]]/g, ''))].filter(Boolean))];
}

export function titleMatch(a: string, b: string): number {
  let best = 0;
  for (const left of titleForms(a)) {
    for (const right of titleForms(b)) {
      const compact = left.replace(/ /g, '') === right.replace(/ /g, '');
      // One wrong letter in a long title is a typo; in "Tú" or "Mía" it is another song.
      const value = compact ? 1 : left.length >= 6 && right.length >= 6 ? editSimilarity(left, right) : 0;
      best = Math.max(best, value);
    }
  }
  return best;
}

export function artistMatch(a: string | string[], b: string | string[]): number {
  const names = (value: string | string[]) => (Array.isArray(value) ? value.map(musicText) : [musicText(value), ...allArtists(value)]).filter(Boolean);
  let best = 0;
  for (const left of names(a)) {
    for (const right of names(b)) {
      if (left === right || left.replace(/ /g, '') === right.replace(/ /g, '')) return 1;
      const words = [left.split(' '), right.split(' ')].sort((x, y) => x.length - y.length);
      const contained = words[0].length >= 2 && words[0].every(word => words[1].includes(word)) ? 0.9 : 0;
      best = Math.max(best, contained, left.length >= 5 && right.length >= 5 ? editSimilarity(left, right) : 0);
    }
  }
  return best;
}

const words = (value: string) => musicText(value).split(' ').filter(Boolean);

/** A video title often repeats the artist: "Shakira - Antología (Official Video)". */
export function withoutArtist(title: string, artists: string[]): string {
  const parts = title.split(/\s+[-–—|]\s+/);
  if (parts.length < 2) return title;
  const names = new Set([...artists.flatMap(words), 'ft', 'feat', 'x', 'y', 'and', 'con']);
  const own = (part: string) => words(part).length > 0 && words(part).every(word => names.has(word));
  if (own(parts[0])) return parts.slice(1).join(' - ');
  if (own(parts[parts.length - 1])) return parts.slice(0, -1).join(' - ');
  return title;
}

export type RecordingIdentity = { title: string; artist: string | string[]; duration?: number; album?: string };

/**
 * 0 when they are different songs or different versions; otherwise 0–1, higher
 * when the length also agrees. A missing artist needs a matching length.
 */
export function recordingMatch(wanted: RecordingIdentity, found: RecordingIdentity, tolerance = 3): number {
  const title = titleMatch(wanted.title, found.title);
  if (title < 0.86) return 0;
  const wantedVariants = extractVariantTokens(wanted.title);
  const foundVariants = extractVariantTokens(`${found.title} ${found.album || ''}`);
  const ownVariants = extractVariantTokens(found.title);
  for (const variant of foundVariants) if (!wantedVariants.has(variant)) return 0;
  for (const variant of wantedVariants) if (variant !== 'extended' && variant !== 'reverb' && !ownVariants.has(variant) && !foundVariants.has(variant)) return 0;
  const known = Array.isArray(wanted.artist) ? wanted.artist.some(Boolean) : !!wanted.artist.trim();
  const artist = known ? artistMatch(wanted.artist, found.artist) : 0;
  if (known && artist < 0.84) return 0;
  const difference = wanted.duration && found.duration ? Math.abs(wanted.duration - found.duration) : undefined;
  if (!known && (difference === undefined || difference > 2)) return 0;
  if (difference !== undefined && difference > tolerance) return 0;
  const length = difference === undefined ? 0.5 : 1 - difference / Math.max(1, tolerance * 1.5);
  return title * 0.45 + (known ? artist : 0.6) * 0.3 + length * 0.25;
}
