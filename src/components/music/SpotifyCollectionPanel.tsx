import { useEffect, useState, useCallback, type ReactNode } from 'react';
import { ArrowLeft, ListMusic, Heart, Search, Users, Play, Plus, Check, RefreshCw, Settings2, Link2 } from 'lucide-react';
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
import { SpotifyBrandMark } from './SpotifyAccountSettings';
import { SmoothArtworkImage } from './SongArtwork';
import CatalogSongArtwork from './CatalogSongArtwork';
import toast from 'react-hot-toast';
import './youtube-account.css';

type SpotifySubTab = 'playlists' | 'saved' | 'artists' | 'search';

function formatClock(secs: number): string {
  const s = Math.max(0, Math.round(secs || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function SpotifyCollectionPanel({
  onSettings,
  onGoDownloads,
}: {
  onSettings: () => void;
  onGoDownloads?: () => void;
}) {
  const sp = useSpotifyAccount();
  const a = useAppSlice(['tracks', 'playlists', 'addTrack', 'addPlaylist', 'playTrack', 'settings']);
  const [subTab, setSubTab] = useState<SpotifySubTab>('playlists');
  const [playlists, setPlaylists] = useState<SpotifyPlaylistItem[]>([]);
  const [savedTracks, setSavedTracks] = useState<SpotifyTrackItem[]>([]);
  const [artists, setArtists] = useState<SpotifyArtistItem[]>([]);
  const [searchResults, setSearchResults] = useState<SpotifyTrackItem[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<SpotifyPlaylistItem | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<SpotifyTrackItem[]>([]);
  const [query, setQuery] = useState('');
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

  const playSpotifyItem = async (item: SpotifyTrackItem) => {
    if (a.settings.musicOffline) {
      toast('Modo sin conexión activo.');
      return;
    }
    setResolvingId(item.id);
    try {
      const id = await resolvePlayableTrack(item, false);
      if (id) a.playTrack(id, true);
      else toast.error('No se encontró un flujo Hi-Fi equivalente para esta pista.');
    } finally {
      setResolvingId(null);
    }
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

  if (!sp.connected) {
    return (
      <section className="west-youtube-collection" aria-label="Spotify">
        <div className="west-yt-connect-card" style={{ background: 'radial-gradient(ellipse at top right, color-mix(in srgb, #1DB954 14%, transparent), transparent 62%), var(--bg-surface)' }}>
          <span className="west-yt-connect-badge">
            <SpotifyBrandMark size={24} />
          </span>
          <h2>Spotify conectado por OAuth oficial</h2>
          <p>
            Vincula tu propia app de Spotify Developer mediante PKCE desde Ajustes para consultar tus listas, Me gusta e ISRC y reproducir cada canción en el motor de alta fidelidad de West. También puedes pegar enlaces públicos de Spotify directamente en Descargas.
          </p>
          <div className="west-yt-connect-actions">
            <button type="button" className="btn-primary" onClick={onSettings}>
              <Settings2 size={15} />
              <span>Configurar Spotify en Ajustes</span>
            </button>
            {onGoDownloads && (
              <button type="button" className="btn-secondary" onClick={onGoDownloads}>
                <Link2 size={15} />
                <span>Pegar enlace de Spotify</span>
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  const tabs: Array<[SpotifySubTab, string, ReactNode]> = [
    ['playlists', 'Tus listas', <ListMusic key="pl" size={14} />],
    ['saved', 'Me gusta', <Heart key="sv" size={14} />],
    ['artists', 'Artistas', <Users key="ar" size={14} />],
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
              onClick={() => void playSpotifyItem(item)}
              aria-label={`Reproducir ${titleClean}`}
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
            className="btn-ghost"
            title="Actualizar desde Spotify"
            onClick={() => {
              if (subTab === 'playlists') void loadPlaylists();
              else if (subTab === 'saved') void loadSaved();
              else if (subTab === 'artists') void loadArtists();
            }}
          >
            <RefreshCw size={14} />
          </button>
          <button type="button" className="btn-secondary" onClick={onSettings}>
            <Settings2 size={14} />
            <span>Cuenta Spotify</span>
          </button>
        </div>
      </div>

      {error && <p className="west-yt-error" role="alert">{error}</p>}
      {loading && <p className="music-service-message" role="status">Consultando Spotify oficial…</p>}

      {subTab === 'playlists' && activePlaylist && (
        <div>
          <div className="west-yt-header" style={{ marginBottom: 14 }}>
            <button type="button" className="btn-secondary" onClick={() => setActivePlaylist(null)}>
              <ArrowLeft size={14} />
              <span>Volver a listas</span>
            </button>
            <h2 style={{ fontSize: 18 }}>{activePlaylist.title}</h2>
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

      {subTab === 'artists' && (
        <div className="music-catalog-grid">
          {artists.map(ar => (
            <div key={ar.id} className="catalog-song">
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
            </div>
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
