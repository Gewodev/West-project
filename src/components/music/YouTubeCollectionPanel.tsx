import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, ListMusic, Music2, Play, Search, X } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauri } from '@tauri-apps/api/core';
import { useAppSlice } from '../../store/AppContext';
import { browseYouTube, musicPreference, useWestAccount, type YouTubeItem, type YouTubePageView } from '../../lib/westAccount';

export default function YouTubeCollectionPanel({ view, onSettings }: {
  view: YouTubePageView; onSettings: () => void;
}) {
  const account = useWestAccount();
  const { isPlayingMusic, toggleMusicPlayback, settings } = useAppSlice(['isPlayingMusic', 'toggleMusicPlayback', 'settings']);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [list, setList] = useState<YouTubeItem | null>(null);
  const [video, setVideo] = useState<YouTubeItem | null>(null);
  const [items, setItems] = useState<YouTubeItem[]>([]);
  const [next, setNext] = useState<string | undefined>();
  const [page, setPage] = useState<string | undefined>();
  const [musicOnly, setMusicOnly] = useState<boolean | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!video) return;
    const onVisibilityChange = () => { if (document.hidden) setVideo(null); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [video]);

  useEffect(() => { if (isPlayingMusic) setVideo(null); }, [isPlayingMusic]);

  useEffect(() => {
    if (!account.youtubeReady) return;
    let active = true;
    void musicPreference().catch(() => true).then(value => { if (active) setMusicOnly(value); });
    return () => { active = false; };
  }, [account.youtubeReady]);

  useEffect(() => {
    if (!account.youtubeReady || settings.musicOffline || musicOnly === undefined) {
      setItems([]); setVideo(null); setNext(undefined);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    browseYouTube({ view: list ? 'list' : view, query: search, playlist: list?.id, page, musicOnly })
      .then(result => {
        if (!active) return;
        setItems(previous => page ? [...new Map([...previous, ...result.items].map(item => [item.id, item])).values()] : result.items);
        setNext(result.next);
      })
      .catch(error => { if (active) setError(String(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [account.youtubeReady, settings.musicOffline, musicOnly, view, list, page, search, attempt]);

  const artists = useMemo(() => [...new Map(items.filter(item => item.channelId).map(item => [item.channelId, item])).values()], [items]);
  const showVideo = (item: YouTubeItem) => {
    if (isPlayingMusic) toggleMusicPlayback();
    setVideo(item);
  };
  const openExternal = async (url: string) => {
    try {
      if (isTauri()) await openUrl(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch { setError('No se pudo abrir el navegador.'); }
  };

  if (settings.musicOffline) return <p className="music-service-message">YouTube requiere conexión. Tu biblioteca local sigue disponible en West.</p>;
  if (!account.youtubeReady) return <div className="west-youtube-empty">
    <p>{account.connected ? 'Renueva el acceso a YouTube.' : 'Conecta tu cuenta para consultar YouTube.'}</p>
    <button type="button" className="btn-secondary" onClick={onSettings}>Ir a Ajustes de Música</button>
  </div>;

  const showingLists = view === 'lists' && !list;
  return <section className="west-youtube-collection" aria-label="Contenido de YouTube" aria-busy={loading}>
    <header>
      {list && <button type="button" aria-label="Volver a listas" className="btn-ghost" onClick={() => {
        setList(null); setPage(undefined); setItems([]); setVideo(null);
      }}><ArrowLeft size={16}/></button>}
      <h2>{list?.title || (view === 'discover' ? 'Descubrir en YouTube' : view === 'artists' ? 'Canales de tus canciones'
        : view === 'lists' ? 'Tus listas de YouTube' : view === 'favorites' ? 'Me gusta en YouTube' : 'Canciones que te gustan en YouTube')}</h2>
    </header>
    {view === 'discover' && <form className="west-youtube-search" onSubmit={event => {
      event.preventDefault(); setSearch(query.trim()); setPage(undefined); setItems([]); setAttempt(value => value + 1);
    }}>
      <input aria-label="Buscar música en YouTube" placeholder="Canción, álbum o artista" maxLength={150} value={query}
        onChange={event => setQuery(event.currentTarget.value)} />
      <button type="submit" className="btn-secondary"><Search size={16}/> Buscar</button>
    </form>}
    {video && <section className="west-youtube-video" aria-label="Reproductor de YouTube">
      <header><strong>{video.title}</strong><button className="btn-ghost" type="button" aria-label="Cerrar vídeo" onClick={() => setVideo(null)}><X size={16}/></button></header>
      {video.embeddable ? <iframe title={video.title} src={`https://www.youtube.com/embed/${video.id}?autoplay=1&playsinline=1`}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        : <p>Esta grabación se reproduce en YouTube Music.</p>}
      <button type="button" className="btn-secondary" onClick={() => void openExternal(`https://music.youtube.com/watch?v=${video.id}`)}>
        <ExternalLink size={15}/> Abrir en YouTube Music
      </button>
    </section>}
    {error && <div className="west-youtube-empty" role="alert"><p>{error}</p>
      <button type="button" className="btn-secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
    </div>}
    {!items.length && <p role="status">{loading || musicOnly === undefined ? 'Consultando YouTube…' : !error && 'Sin canciones en esta página.'}</p>}
    <div className="west-youtube-list">
      {(view === 'artists' ? artists : items).map(item => <button type="button" key={view === 'artists' ? item.channelId : item.id}
        onClick={() => {
          if (view === 'artists') { void openExternal(`https://music.youtube.com/channel/${item.channelId}`); return; }
          if (showingLists) { setList(item); setPage(undefined); setItems([]); setVideo(null); return; }
          showVideo(item);
        }}>
        <span className="west-youtube-thumb">{item.thumbnail ? <img loading="lazy" src={item.thumbnail} alt="" /> : <Music2 size={18}/>}</span>
        <span><strong>{view === 'artists' ? item.channel : item.title}</strong>
          {view !== 'artists' && item.channel && <small>{item.channel}</small>}</span>
        {showingLists ? <ListMusic size={17}/> : view === 'artists' ? <ExternalLink size={15}/> : <Play size={16}/>}
      </button>)}
    </div>
    {next && <button className="btn-secondary" type="button" disabled={loading} onClick={() => setPage(next)}>Cargar más</button>}
  </section>;
}
