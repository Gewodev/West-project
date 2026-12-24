// Shared engine for the single integrated YouTube music player.

let ytApiPromise: Promise<boolean> | null = null;
export function ensureYouTubeApi():Promise<boolean>{if((window as any).YT?.Player)return Promise.resolve(true);if(!ytApiPromise){ytApiPromise=new Promise<boolean>(resolve=>{let done=false;const script=document.createElement('script'),w=window as any,previous=w.onYouTubeIframeAPIReady;const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timeout);if(!ok){script.remove();ytApiPromise=null;}resolve(ok);};const timeout=setTimeout(()=>finish(false),12000);w.onYouTubeIframeAPIReady=()=>{try{previous?.();}finally{finish(true);}};script.src='https://www.youtube.com/iframe_api';script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';script.onerror=()=>finish(false);document.head.appendChild(script);});}return ytApiPromise;}

const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com', 'youtu.be']);

function parseYouTubeUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) && youtubeHosts.has(url.hostname) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function videoId(url: URL): string | null {
  const [, path, embeddedId] = url.pathname.split('/');
  const id = url.hostname === 'youtu.be' ? path
    : path === 'watch' ? url.searchParams.get('v')
    : ['embed', 'v', 'shorts', 'live'].includes(path) ? embeddedId : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export function extractYouTubeId(raw: string): string | null {
  const url = parseYouTubeUrl(raw);
  return url ? videoId(url) : null;
}

export function extractPlaylistId(raw: string): string | null {
  const url = parseYouTubeUrl(raw);
  // A watch link can carry playlist or radio context and still name a single recording.
  if (!url || url.searchParams.has('v') || videoId(url)) return null;
  if (!['/playlist', '/watch', '/embed/videoseries'].includes(url.pathname.replace(/\/$/, ''))) return null;
  const list = url.searchParams.get('list');
  return list && /^[\w-]+$/.test(list) ? list : null;
}

// Control del reproductor general (los registra App.tsx; los consume
// AppContext.setMusicProgressCb para que la barra busque DENTRO del iframe
// y toggleMusicPlayback para pausar/reproducir AL INSTANTE, sin esperar el
// re-render de React — máxima fluidez de pausa y reproducción consecutiva).
export const generalYtControl: { automaticTrackId?: string; directAudioTrackId?: string; directAudioPending?: string; pendingSeek?:{url:string;ratio:number};restorePosition?:()=>void;getTime?:()=>number;getDuration?:()=>number;seekTo?: (ratio: number) => void; playVideo?: () => void; pauseVideo?: () => void } = {};
