import { useEffect, useState, useCallback, type ReactNode } from 'react';
import {
  ArrowLeft,
  ListMusic,
  Heart,
  Search,
  Users,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Plus,
  Check,
  RefreshCw,
  Settings2,
  Link2,
  ExternalLink,
  Trash2,
  Radio,
} from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import {
  browseSpotify,
  useSpotifyAccount,
  type SpotifyArtistItem,
  type SpotifyPlaylistItem,
  type SpotifyTrackItem,
} from '../../lib/spotifyAccount';
import { resolveCrossPlatformLinks } from '../../lib/musicServers';
import { searchMusicCatalog } from '../../lib/youtubeMusic';
import { pickAlternative } from '../../lib/musicFallback';
import { cleanMusicDisplayText } from '../../lib/textSanitize';
import { useExternalSystemMedia, type ExternalMediaSession } from '../../lib/systemMedia';
import { openSpotifyResource, useSpotifyLinks } from '../../lib/spotifyLinksStore';
import { SpotifyBrandMark } from './SpotifyAccountSettings';
import { SmoothArtworkImage } from './SongArtwork';
import CatalogSongArtwork from './CatalogSongArtwork';
import toast from 'react-hot-toast';
import './youtube-account.css';

type SpotifySubTab = 'playlists' | 'saved' | 'artists' | 'search' | 'links';

function formatClock(secs: number): string {
  const s = Math.max(0, Math.round(secs || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function SpotifyCollectionPanel({
  onSettings,
  onGoDownloads,
}: {
  onSettings: () => void;
  onGoDownloads?: (url?: string) => void;
}) {
  const sp = useSpotifyAccount();
  const gsmtc = useExternalSystemMedia(true);
  const { links: savedLinks, addLink, removeLink } = useSpotifyLinks();
  const a = useAppSlice(['tracks', 'addTrack']);
  const [subTab, setSubTab] = useState<SpotifySubTab>('playlists');
  const [playlists, setPlaylists] = useState<SpotifyPlaylistItem[]>([]);
  const [savedTracks, setSavedTracks] = useState<SpotifyTrackItem[]>([]);
  const [artists, setArtists] = useState<SpotifyArtistItem[]>([]);
  const [searchResults, setSearchResults] = useState<SpotifyTrackItem[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<SpotifyPlaylistItem | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<SpotifyTrackItem[]>([]);
  const [query, setQuery] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [expandedEmbedId, setExpandedEmbedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadPlaylists = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await browseSpotify({ view: 'playlists' });
      setPlaylists((res.items || []) as unknown as SpotifyPlaylistItem[]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSaved = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await browseSpotify({ view: 'saved' });
      setSavedTracks((res.items || []) as unknown as SpotifyTrackItem[]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadArtists = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await browseSpotify({ view: 'top_artists' });
      setArtists((res.items || []) as unknown as SpotifyArtistItem[]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!sp.connected) return;
    if (subTab === 'playlists' && !playlists.length) void loadPlaylists();
    else if (subTab === 'saved' && !savedTracks.length) void loadSaved();
    else if (subTab === 'artists' && !artists.length) void loadArtists();
  }, [sp.connected, subTab, playlists.length, savedTracks.length, artists.length, loadPlaylists, loadSaved, loadArtists]);

  const openPlaylist = async (pl: SpotifyPlaylistItem) => {
    setActivePlaylist(pl);
    setPlaylistTracks([]);
    setLoading(true);
    setError('');
    try {
      const res = await browseSpotify({ view: 'playlist', id: pl.id });
      setPlaylistTracks((res.items || []) as unknown as SpotifyTrackItem[]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setLoading(true);
    setError('');
    try {
      const res = await browseSpotify({ view: 'search', query: q });
      setSearchResults((res.items || []) as unknown as SpotifyTrackItem[]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  };

  const resolvePlayableTrack = async (item: SpotifyTrackItem, librarySaved: boolean): Promise<string | null> => {
    const cleanTitle = cleanMusicDisplayText(item.title) || item.title;
    const cleanArtist = cleanMusicDisplayText(item.channel) || item.channel;
    const existingLocal = a.tracks.find(
      t =>
        (t.source !== 'spotify' || Boolean(t.localAudioPath)) &&
        t.title.toLowerCase() === cleanTitle.toLowerCase() &&
        t.artist.toLowerCase().includes(cleanArtist.split(',')[0].trim().toLowerCase())
    );
    if (existingLocal) return existingLocal.id;

    const controller = new AbortController();
    const cross = await resolveCrossPlatformLinks({
      url: item.webpage_url,
      isrc: item.isrc,
      title: cleanTitle,
      artist: cleanArtist,
      duration: item.duration,
      signal: controller.signal,
    }).catch(() => null);

    let ytId = cross?.youtubeId;
    let cover = item.thumbnail || cross?.officialCover || '';
    if (!ytId) {
      const cat = await searchMusicCatalog(`${cleanTitle} ${cleanArtist}`, 'song', controller.signal).catch(() => ({ songs: [] }));
      const match = pickAlternative(cat.songs, { title: cleanTitle, artist: cleanArtist, duration: item.duration }, new Set());
      if (match) {
        ytId = match.id;
        cover = cover || match.cover;
      }
    }
    if (!ytId) return null;

    const ytUrl = `https://www.youtube.com/watch?v=${ytId}`;
    const known = a.tracks.find(t => t.url === ytUrl);
    if (known) return known.id;
    return a.addTrack({
      title: cleanTitle,
      artist: cleanArtist,
      duration: Math.round(item.duration || 0),
      source: 'youtube',
      url: ytUrl,
      catalogId: `ytm:${ytId}`,
      coverUrl: cover,
      coverSource: item.thumbnail ? 'spotify' : undefined,
      isFavorite: false,
      listenedTime: 0,
      librarySaved,
    });
  };

  const saveSpotifyItem = async (item: SpotifyTrackItem) => {
    setResolvingId(item.id);
    try {
      const id = await resolvePlayableTrack(item, true);
      if (id) toast.success(`Guardada «${cleanMusicDisplayText(item.title)}» en Mis canciones`);
      else toast.error('No se encontró una copia reproducible equivalente.');
    } finally {
      setResolvingId(null);
    }
  };

  const openSpotifyArtist = async (ar: SpotifyArtistItem) => {
    setQuery(ar.name);
    setSubTab('search');
    setLoading(true);
    setError('');
    try {
      const res = await browseSpotify({ view: 'search', query: ar.name });
      setSearchResults((res.items || []) as unknown as SpotifyTrackItem[]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setLoading(false);
    }
  };

  const openExternalLink = (url: string) => {
    void openSpotifyResource(url).catch(() => toast.error('No se pudo abrir Spotify.'));
  };

  const sessionToSpotifyTrack = (session: ExternalMediaSession): SpotifyTrackItem => ({
    id: `gsmtc:${session.sourceAppId}:${session.title}:${session.artist}`,
    title: session.title || 'Reproducción actual',
    channel: session.artist || session.album || session.appName,
    duration: Math.round((session.durationMs || 0) / 1000),
    webpage_url: '',
    thumbnail: session.thumbnailDataUrl || '',
    album: session.album || '',
  });

  const handleAddSpotifyLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkInput.trim()) return;
    setLinkBusy(true);
    setLinkError('');
    try {
      const saved = await addLink(linkInput.trim());
      setLinkInput('');
      toast.success(`Enlace guardado: ${saved.title}`);
    } catch (err) {
      setLinkError(String(err instanceof Error ? err.message : err));
    } finally {
      setLinkBusy(false);
    }
  };

  const liveSession = gsmtc.snapshot.spotifySession || gsmtc.snapshot.activeSession;

  const renderSystemBridge = () => {
    if (!liveSession) return null;
    const bridgeTrack = sessionToSpotifyTrack(liveSession);
    const busy = resolvingId === bridgeTrack.id;
    const isPlaying = liveSession.playbackStatus === 'playing';
    return (
      <section className="west-spotify-live-bridge" data-spotify-system-bridge="true" aria-label="Puente en vivo con reproductor de Windows">
        <div className="west-spotify-bridge-top">
          <div className="west-spotify-bridge-media">
            <div className="west-spotify-bridge-thumb">
              {liveSession.thumbnailDataUrl ? (
                <img src={liveSession.thumbnailDataUrl} alt="" />
              ) : (
                <SpotifyBrandMark size={24} />
              )}
            </div>
            <div className="west-spotify-bridge-info">
              <span className="west-spotify-bridge-badge">
                {liveSession.isSpotify ? <SpotifyBrandMark size={13} /> : <Radio size={13} />}
                <span>
                  {liveSession.appName} en tu PC · {isPlaying ? 'Reproduciendo' : 'En pausa'}
                </span>
              </span>
              <strong>{liveSession.title || 'Sin título'}</strong>
              <small>
                {liveSession.artist || liveSession.appName}
                {liveSession.album ? ` · ${liveSession.album}` : ''}
              </small>
            </div>
          </div>

          <div className="west-spotify-bridge-actions">
            <button
              type="button"
              className="btn-ghost"
              title="Canción anterior en el sistema"
              disabled={!liveSession.canPrevious}
              onClick={() => void gsmtc.sendCommand('previous', liveSession.sourceAppId).then(() => setTimeout(() => void gsmtc.refresh(), 220))}
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="btn-ghost"
              title={isPlaying ? 'Pausar en el sistema' : 'Reanudar en el sistema'}
              onClick={() => void gsmtc.sendCommand('toggle', liveSession.sourceAppId).then(() => setTimeout(() => void gsmtc.refresh(), 220))}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button
              type="button"
              className="btn-ghost"
              title="Siguiente canción en el sistema"
              disabled={!liveSession.canNext}
              onClick={() => void gsmtc.sendCommand('next', liveSession.sourceAppId).then(() => setTimeout(() => void gsmtc.refresh(), 220))}
            >
              <SkipForward size={14} />
            </button>
            {liveSession.title && (
              <>
                <button
                  type="button"
                  className="btn-secondary west-spotify-nowrap-btn"
                  disabled={busy}
                  onClick={() => void saveSpotifyItem(bridgeTrack)}
                >
                  <Plus size={14} />
                  <span>Guardar</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    );
  };

  const renderLinksHub = () => (
    <section className="west-spotify-links-box" aria-label="Enlaces y vistas previas de Spotify">
      <div className="west-spotify-links-head">
        <h3>
          <SpotifyBrandMark size={16} />
          <span>Enlaces y reproductor oficial de Spotify</span>
        </h3>
        <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
          Guarda enlaces y ábrelos en la aplicación oficial de Spotify
        </span>
      </div>
      <form className="west-spotify-links-form" onSubmit={(e) => void handleAddSpotifyLink(e)}>
        <input
          className="input-base"
          type="text"
          aria-label="Enlace de Spotify"
          placeholder="Pega enlace o URI (https://open.spotify.com/track/… o playlist/álbum)"
          value={linkInput}
          disabled={linkBusy}
          onChange={(e) => setLinkInput(e.target.value)}
        />
        <button type="submit" className="btn-primary west-spotify-nowrap-btn" disabled={linkBusy || !linkInput.trim()}>
          <Plus size={14} />
          <span>{linkBusy ? 'Leyendo…' : 'Agregar enlace'}</span>
        </button>
      </form>
      {linkError && <p className="west-yt-error" role="alert">{linkError}</p>}
      {savedLinks.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          {savedLinks.map((link) => {
            const expanded = expandedEmbedId === link.id;
            const busy = resolvingId === link.id;
            return (
              <div key={link.id} className="west-spotify-link-card">
                <div className="west-spotify-link-row">
                  <div className="west-spotify-link-meta">
                    <div className="west-spotify-link-thumb">
                      {link.thumbnailUrl ? (
                        <img src={link.thumbnailUrl} alt="" />
                      ) : (
                        <SpotifyBrandMark size={20} />
                      )}
                    </div>
                    <div className="west-spotify-link-text">
                      <strong>{link.title}</strong>
                      <small>{link.subtitle} · {link.kind}</small>
                    </div>
                  </div>
                  <div className="west-spotify-bridge-actions">
                    {onGoDownloads && (
                      <button
                        type="button"
                        className="btn-primary west-spotify-nowrap-btn"
                        onClick={() => onGoDownloads(link.url)}
                      >
                        <SpotifyBrandMark size={14} />
                        <span>Analizar enlace</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary west-spotify-nowrap-btn"
                      onClick={() => setExpandedEmbedId(expanded ? null : link.id)}
                    >
                      <span>{expanded ? 'Ocultar Embed' : 'Embed oficial'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-ghost west-spotify-nowrap-btn"
                      onClick={() => openExternalLink(link.url)}
                      title="Abrir en Spotify"
                    >
                      <ExternalLink size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-label={`Quitar ${link.title}`}
                      onClick={() => removeLink(link.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {expanded && (
                  <iframe
                    className="west-spotify-embed-frame"
                    src={link.embedUrl}
                    width="100%"
                    height={link.kind === 'track' ? 152 : 352}
                    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                    loading="lazy"
                    title={`Spotify Embed: ${link.title}`}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  if (!sp.connected) {
    return (
      <section className="west-youtube-collection" aria-label="Spotify">
        {renderSystemBridge()}
        <div className="west-yt-connect-card" style={{ background: 'radial-gradient(ellipse at top right, color-mix(in srgb, #1DB954 14%, transparent), transparent 62%), var(--bg-surface)' }}>
          <span className="west-yt-connect-badge">
            <SpotifyBrandMark size={24} />
          </span>
          <h2>Spotify conectado por múltiples vías legales</h2>
          <p>
            Controla Spotify de escritorio desde West o abre canciones y listas en Spotify. Vincula tu cuenta en Ajustes para consultar tu biblioteca.
          </p>
          <div className="west-yt-connect-actions">
            <button type="button" className="btn-primary west-spotify-nowrap-btn" onClick={onSettings}>
              <Settings2 size={15} />
              <span>Configurar Spotify en Ajustes</span>
            </button>
            {onGoDownloads && (
              <button type="button" className="btn-secondary west-spotify-nowrap-btn" onClick={() => onGoDownloads()}>
                <Link2 size={15} />
                <span>Pegar enlace en Descargas</span>
              </button>
            )}
          </div>
        </div>
        {renderLinksHub()}
      </section>
    );
  }

  const tabs: Array<[SpotifySubTab, string, ReactNode]> = [
    ['playlists', 'Tus listas', <ListMusic key="pl" size={14} />],
    ['saved', 'Me gusta', <Heart key="sv" size={14} />],
    ['artists', 'Artistas', <Users key="ar" size={14} />],
    ['links', 'Enlaces y Embeds', <Link2 key="ln" size={14} />],
    ['search', 'Buscar en Spotify', <Search key="sr" size={14} />],
  ];

  const renderTrackList = (rows: SpotifyTrackItem[]) => (
    <div className="west-yt-list">
      {rows.map(item => {
        const titleClean = cleanMusicDisplayText(item.title) || item.title;
        const artistClean = cleanMusicDisplayText(item.channel) || item.channel;
        const saved = a.tracks.some(
          t => t.librarySaved && t.title.toLowerCase() === titleClean.toLowerCase()
        );
        const busy = resolvingId === item.id;
        return (
          <div key={item.id} className="west-yt-row">
            <button
              type="button"
              className="west-yt-row-main"
              disabled={busy}
              onClick={() => openExternalLink(item.webpage_url)}
              aria-label={`Abrir ${titleClean} en Spotify`}
            >
              <span className="west-yt-thumb" style={{ overflow: 'hidden', display: 'block', flexShrink: 0 }}>
                <CatalogSongArtwork
                  title={titleClean}
                  artist={artistClean}
                  duration={item.duration}
                  cover={item.thumbnail}
                  youtube={!item.thumbnail}
                  size={18}
                />
              </span>
              <span className="west-yt-row-text">
                <strong>{titleClean}</strong>
                <small>
                  {artistClean}
                  {item.duration ? ` · ${formatClock(item.duration)}` : ''}
                  {item.isrc ? ` · ${item.isrc}` : ''}
                </small>
              </span>
              <span className="west-yt-play-ind" aria-hidden="true">
                <Play size={14} />
              </span>
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={busy || saved}
              aria-label={`Guardar ${titleClean}`}
              onClick={() => void saveSpotifyItem(item)}
            >
              {saved ? <Check size={15} /> : <Plus size={15} />}
            </button>
          </div>
        );
      })}
    </div>
  );

  return (
    <section className="west-youtube-collection" aria-label="Spotify conectado">
      <div className="west-yt-header">
        <div className="west-yt-subtabs" role="tablist" aria-label="Vistas de Spotify">
          {tabs.map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-pressed={subTab === id}
              aria-selected={subTab === id}
              onClick={() => {
                setSubTab(id);
                if (id !== 'playlists') setActivePlaylist(null);
              }}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="west-yt-toolbar-right">
          <span className="west-yt-connected-pill">{sp.displayName || 'Conectado'}</span>
          <button
            type="button"
            className="btn-ghost west-spotify-nowrap-btn"
            title="Actualizar desde Spotify"
            onClick={() => {
              void gsmtc.refresh();
              if (subTab === 'playlists') void loadPlaylists();
              else if (subTab === 'saved') void loadSaved();
              else if (subTab === 'artists') void loadArtists();
            }}
          >
            <RefreshCw size={14} />
          </button>
          <button type="button" className="btn-secondary west-spotify-nowrap-btn" onClick={onSettings}>
            <Settings2 size={14} />
            <span>Cuenta Spotify</span>
          </button>
        </div>
      </div>

      {renderSystemBridge()}

      {error && <p className="west-yt-error" role="alert">{error}</p>}
      {loading && <p className="music-service-message" role="status">Consultando Spotify oficial…</p>}

      {subTab === 'playlists' && activePlaylist && (
        <div>
          <div className="west-yt-header" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <button type="button" className="btn-secondary west-spotify-nowrap-btn" onClick={() => setActivePlaylist(null)}>
                <ArrowLeft size={14} />
                <span>Volver</span>
              </button>
              <SpotifyBrandMark size={18} />
              <h2 style={{ fontSize: 18, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activePlaylist.title}</h2>
            </div>
            <div className="west-spotify-bridge-actions">
              <button
                type="button"
                className="btn-primary west-spotify-nowrap-btn"
                onClick={() => openExternalLink(activePlaylist.url)}
              >
                <SpotifyBrandMark />
                <span>Abrir en Spotify</span>
              </button>
              {onGoDownloads && (
                <button
                  type="button"
                  className="btn-secondary west-spotify-nowrap-btn"
                  onClick={() => onGoDownloads(activePlaylist.url)}
                >
                  <Plus size={14} />
                  <span>Analizar lista</span>
                </button>
              )}
            </div>
          </div>
          {renderTrackList(playlistTracks)}
        </div>
      )}

      {subTab === 'playlists' && !activePlaylist && (
        <div className="music-catalog-grid">
          {playlists.map(pl => (
            <button
              key={pl.id}
              type="button"
              className="catalog-song"
              style={{ textAlign: 'left', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
              onClick={() => void openPlaylist(pl)}
            >
              <div className="catalog-song-art">
                <SmoothArtworkImage
                  sources={pl.cover ? [pl.cover] : []}
                  fallback={<ListMusic size={28} />}
                  style={{ width: '100%', height: '100%' }}
                />
              </div>
              <div className="catalog-song-info">
                <h3>{pl.title}</h3>
                <p>{pl.owner || 'Spotify'}</p>
                <span>{pl.count} canciones</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {subTab === 'saved' && renderTrackList(savedTracks)}

      {subTab === 'links' && renderLinksHub()}

      {subTab === 'artists' && (
        <div className="music-catalog-grid">
          {artists.map(ar => (
            <button
              key={ar.id}
              type="button"
              className="catalog-song west-spotify-artist-btn"
              onClick={() => void openSpotifyArtist(ar)}
              title={`Buscar canciones de ${ar.name}`}
            >
              <div className="catalog-song-art" style={{ borderRadius: '50%' }}>
                <SmoothArtworkImage
                  sources={ar.cover ? [ar.cover] : []}
                  fallback={<Users size={28} />}
                  style={{ width: '100%', height: '100%' }}
                />
              </div>
              <div className="catalog-song-info">
                <h3>{ar.name}</h3>
                <p>{ar.genres || 'Artista de Spotify'}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {subTab === 'search' && (
        <div>
          <form onSubmit={runSearch} className="music-discover-toolbar" style={{ marginBottom: 16 }}>
            <div className="music-catalog-search">
              <Search size={16} />
              <input
                aria-label="Buscar canciones en Spotify"
                placeholder="Canción, artista o isrc:…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="music-search-submit" disabled={loading || query.trim().length < 2}>
              Buscar
            </button>
          </form>
          {renderTrackList(searchResults)}
        </div>
      )}
    </section>
  );
}
