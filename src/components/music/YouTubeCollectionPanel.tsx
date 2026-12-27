import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft, Check, ChevronLeft, ChevronRight, Disc3, ExternalLink, ListMusic, ListPlus,
  Music2, Pause, Play, Plus, RefreshCw, Search, Settings, UserCheck, UserPlus,
} from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauri } from '@tauri-apps/api/core';
import toast from 'react-hot-toast';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { artistKey, savedArtistMatches } from '../../lib/artistIdentity';
import { libraryRadioOrder, radioTracks, recordRecentMusicPlay, sequentialContextOrder } from '../../lib/musicRadio';
import {
  browseYouTube, cancelWestAccountConnect, connectWestAccount, isWestAuthCancelled,
  musicPreference, refreshWestAccount, useWestAccount, type YouTubeItem, type YouTubePageView,
} from '../../lib/westAccount';
import {
  fetchPersonalizedMoodCategory,
  fetchPersonalizedYouTubeExplore,
  fetchYouTubeMusicCollectionTracks,
  searchMusicCatalog,
  type MusicSong,
  type PersonalizedExploreFeed,
  type YtmExploreAlbum,
  type YtmExploreMood,
} from '../../lib/youtubeMusic';
import { extractYouTubeId } from '../../lib/ytEngine';
import {
  cleanArtistName,
  extractArtistAndTitleFromYouTube,
  getCachedOfficialArtwork,
  isJunkUploaderArtist,
} from '../../lib/trackMetadataEnrich';
import { SmoothArtworkImage } from './SongArtwork';
import CatalogSongArtwork from './CatalogSongArtwork';
import { YouTubeMusicMark } from './YouTubeAccountSettings';
import OfflineButton from './OfflineButton';
import type { OfflineSong } from '../../lib/offlineMusic';

type YouTubeTab = 'favorites' | 'lists' | 'artists' | 'discover';

const TABS: { id: YouTubeTab; label: string }[] = [
  { id: 'discover', label: 'Explorar' },
  { id: 'favorites', label: 'Me gusta' },
  { id: 'lists', label: 'Tus listas' },
  { id: 'artists', label: 'Artistas' },
];

const YT_CACHE_KEY = 'west_yt_cache_v1';
const YT_EXPLORE_CACHE_KEY = 'west_yt_explore_v4';
const YT_ACTIVE_TAB_KEY = 'west_yt_active_tab_v2';
const YT_ACTIVE_LIST_KEY = 'west_yt_active_list_v1';
const YT_CACHE_MAX_CHARS = 160_000;

function readInitialYouTubeTab(initialView?: YouTubePageView): YouTubeTab {
  if (initialView === 'discover' || initialView === 'favorites' || initialView === 'lists' || initialView === 'artists') {
    return initialView;
  }
  try {
    const saved = localStorage.getItem(YT_ACTIVE_TAB_KEY);
    if (saved === 'discover' || saved === 'favorites' || saved === 'lists' || saved === 'artists') {
      return saved;
    }
  } catch { /* ignore */ }
  return 'discover';
}

function readInitialYouTubeList(startTab: YouTubeTab): YouTubeItem | null {
  if (startTab !== 'lists') return null;
  try {
    const raw = sessionStorage.getItem(YT_ACTIVE_LIST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<YouTubeItem> | null;
    if (parsed && typeof parsed.id === 'string' && parsed.id && typeof parsed.title === 'string') {
      return parsed as YouTubeItem;
    }
  } catch { /* ignore */ }
  return null;
}

interface YtCacheEntry {
  items: YouTubeItem[];
  next?: string;
  ts: number;
}

function readYtCache(cacheKey: string): YtCacheEntry | null {
  try {
    const raw = localStorage.getItem(YT_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, YtCacheEntry>;
    const entry = map?.[cacheKey];
    return entry && Array.isArray(entry.items) ? entry : null;
  } catch {
    return null;
  }
}

function writeYtCache(cacheKey: string, entry: YtCacheEntry) {
  try {
    const raw = localStorage.getItem(YT_CACHE_KEY);
    const map: Record<string, YtCacheEntry> = raw ? JSON.parse(raw) : {};
    map[cacheKey] = { items: entry.items.slice(0, 120), next: entry.next, ts: entry.ts };
    let serialized = JSON.stringify(map);
    if (serialized.length > YT_CACHE_MAX_CHARS) {
      const sorted = Object.entries(map).sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0));
      while (sorted.length > 1 && serialized.length > YT_CACHE_MAX_CHARS) {
        const [oldest] = sorted.shift()!;
        delete map[oldest];
        serialized = JSON.stringify(map);
      }
    }
    localStorage.setItem(YT_CACHE_KEY, serialized);
  } catch {
    /* ignore storage quota */
  }
}

function readExploreCache(): PersonalizedExploreFeed | null {
  try {
    const raw = localStorage.getItem(YT_EXPLORE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersonalizedExploreFeed;
    if (!parsed || typeof parsed.updatedAt !== 'number') return null;
    if (Date.now() - parsed.updatedAt > 3600_000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeExploreCache(feed: PersonalizedExploreFeed) {
  try {
    localStorage.setItem(YT_EXPLORE_CACHE_KEY, JSON.stringify(feed));
  } catch {
    /* ignore quota */
  }
}

function decodeHtmlEntities(raw: string): string {
  if (!raw || !raw.includes('&')) return raw;
  return raw
    .replace(/&#(\d+);/g, (full, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    })
    .replace(/&#x([0-9a-f]+);/gi, (full, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    })
    .replace(/&(amp|quot|apos|lt|gt|#39);/gi, m => {
      switch (m.toLowerCase()) {
        case '&amp;': return '&';
        case '&quot;': return '"';
        case '&apos;':
        case '&#39;': return "'";
        case '&lt;': return '<';
        case '&gt;': return '>';
        default: return m;
      }
    });
}

function cleanTitle(raw: string): string {
  return decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim() || 'Sin título';
}

function cleanChannelArtist(channel: string): string {
  return cleanArtistName(decodeHtmlEntities(channel)) || 'YouTube Music';
}

function parseYouTubeTrackMeta(item: YouTubeItem) {
  return extractArtistAndTitleFromYouTube(item.title, item.channel);
}

function songToYouTubeItem(song: MusicSong): YouTubeItem {
  return {
    id: song.id,
    title: song.title,
    channel: song.artist,
    channelId: song.artistId || '',
    thumbnail: song.cover || `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`,
    embeddable: true,
    duration: song.duration || 0,
  };
}

const offlineSong = (item: YouTubeItem): OfflineSong => {
  const { title, artist } = parseYouTubeTrackMeta(item);
  return { id: item.id, title, artist, cover: item.thumbnail || undefined, duration: item.duration };
};

function fmtDur(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function ExploreCarousel({
  title,
  subtitle,
  avatar,
  ariaLabel,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  avatar?: string;
  ariaLabel: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const syncNav = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(syncNav);
    const onScroll = () => syncNav();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncNav()) : null;
    ro?.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
    };
  }, [syncNav, children]);

  const scrollByDir = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(320, el.clientWidth * 0.78);
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <section className="west-yt-shelf" aria-label={ariaLabel}>
      <header className="west-yt-shelf-head">
        <div className="west-yt-shelf-head-left">
          {avatar && (
            <span className="west-yt-shelf-avatar">
              <SmoothArtworkImage sources={[avatar]} fallback={<Music2 size={16} />} />
            </span>
          )}
          <div className="west-yt-shelf-title">
            <h3>{title}</h3>
            {subtitle && <span className="west-yt-shelf-sub">{subtitle}</span>}
          </div>
        </div>
        <div className="west-yt-shelf-actions">
          {actions}
          <div className="west-yt-carousel-nav">
            <button
              type="button"
              className="west-yt-carousel-btn"
              aria-label="Desplazar a la izquierda"
              disabled={!canPrev}
              onClick={() => scrollByDir(-1)}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="west-yt-carousel-btn"
              aria-label="Desplazar a la derecha"
              disabled={!canNext}
              onClick={() => scrollByDir(1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </header>
      <div ref={trackRef} className="west-yt-carousel-track" role="list" aria-label={ariaLabel}>
        {children}
      </div>
    </section>
  );
}

export default function YouTubeCollectionPanel({ view: initialView, onSettings, locked }: {
  view?: YouTubePageView; onSettings: () => void;
  /** Shows only the given section, as when Favoritas embeds the liked songs. */
  locked?: boolean;
}) {
  const account = useWestAccount();
  const isLinked = Boolean(account.youtubeLinked || account.youtubeReady);
  const canSyncPersonal = Boolean(account.youtubeReady || account.youtubeCanRefresh);
  const snapshot = useAppSnapshot();
  const {
    hydrated, tracks, playlists, artists: savedArtists, trackHistory, playCounts,
    addTrack, updateTrack, addPlaylist, updatePlaylist, addArtist, playTrack,
    setQueueSource, setMusicQueue, addToUpNext, resetMusicCycle, currentTrackId, isPlayingMusic, repeatMode, shuffleMode, settings,
  } = useAppSlice([
    'hydrated', 'tracks', 'playlists', 'artists', 'trackHistory', 'playCounts',
    'addTrack', 'updateTrack', 'addPlaylist', 'updatePlaylist', 'addArtist', 'playTrack',
    'setQueueSource', 'setMusicQueue', 'addToUpNext', 'resetMusicCycle', 'currentTrackId', 'isPlayingMusic', 'repeatMode', 'shuffleMode', 'settings',
  ]);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const savedArtistsRef = useRef(savedArtists);
  savedArtistsRef.current = savedArtists;
  const historyRef = useRef(trackHistory);
  historyRef.current = trackHistory;
  const countsRef = useRef(playCounts);
  countsRef.current = playCounts;

  const [tab, setTab] = useState<YouTubeTab>(() => readInitialYouTubeTab(initialView));
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [list, setList] = useState<YouTubeItem | null>(() => readInitialYouTubeList(readInitialYouTubeTab(initialView)));
  const [items, setItems] = useState<YouTubeItem[]>(() => {
    const startTab = readInitialYouTubeTab(initialView);
    const startList = readInitialYouTubeList(startTab);
    const viewKey = startList ? 'list' : startTab;
    const idKey = startList?.id || '';
    const hit = readYtCache(`${viewKey}:${idKey}::true`) || readYtCache(`${viewKey}:${idKey}::1`);
    return hit?.items || [];
  });
  const [next, setNext] = useState<string | undefined>(() => {
    const startTab = readInitialYouTubeTab(initialView);
    const startList = readInitialYouTubeList(startTab);
    const viewKey = startList ? 'list' : startTab;
    const idKey = startList?.id || '';
    return (readYtCache(`${viewKey}:${idKey}::true`) || readYtCache(`${viewKey}:${idKey}::1`))?.next;
  });

  useEffect(() => {
    if (locked) return;
    try { localStorage.setItem(YT_ACTIVE_TAB_KEY, tab); } catch { /* ignore */ }
  }, [tab, locked]);

  useEffect(() => {
    if (locked) return;
    try {
      if (tab === 'lists' && list) sessionStorage.setItem(YT_ACTIVE_LIST_KEY, JSON.stringify(list));
      else sessionStorage.removeItem(YT_ACTIVE_LIST_KEY);
    } catch { /* ignore */ }
  }, [tab, list, locked]);
  const [page, setPage] = useState<string | undefined>();
  const [musicOnly, setMusicOnly] = useState<boolean | undefined>();
  const [loading, setLoading] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [prefBusy, setPrefBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  // Personalized YouTube Music Explore state (Para ti + Porque escuchas a... + Moods)
  const [exploreRotation, setExploreRotation] = useState(() => readExploreCache()?.rotation || 0);
  const servedAttempt = useRef(0);
  const [exploreFeed, setExploreFeed] = useState<PersonalizedExploreFeed | null>(() => readExploreCache());
  const [exploreAlbum, setExploreAlbum] = useState<YtmExploreAlbum | null>(null);
  const [exploreAlbumSongs, setExploreAlbumSongs] = useState<MusicSong[]>([]);
  const [exploreMood, setExploreMood] = useState<YtmExploreMood | null>(null);
  const [exploreMoodData, setExploreMoodData] = useState<{ playlists: YtmExploreAlbum[]; songs: MusicSong[] } | null>(null);
  const [exploreSubBusy, setExploreSubBusy] = useState(false);
  const [exploreSubError, setExploreSubError] = useState('');

  const effectiveView: YouTubePageView = list ? 'list' : tab;
  const cacheKey = useMemo(
    () => `${effectiveView}:${list?.id || ''}:${tab === 'discover' ? search : ''}:${musicOnly ?? 1}`,
    [effectiveView, list?.id, tab, search, musicOnly],
  );

  // Hydrate immediately from local cache whenever tab/playlist/search changes
  useEffect(() => {
    if (page) return;
    const cached =
      readYtCache(cacheKey) ||
      readYtCache(`${effectiveView}:${list?.id || ''}:${tab === 'discover' ? search : ''}:true`) ||
      readYtCache(`${effectiveView}:${list?.id || ''}:${tab === 'discover' ? search : ''}:1`);
    if (cached?.items?.length) {
      setItems(cached.items);
      setNext(cached.next);
    }
  }, [cacheKey, page, effectiveView, list?.id, tab, search]);

  useEffect(() => {
    if (!canSyncPersonal) {
      if (isLinked) setMusicOnly(true);
      return;
    }
    let active = true;
    void musicPreference().catch(() => true).then(value => { if (active) setMusicOnly(value); });
    return () => { active = false; };
  }, [canSyncPersonal, isLinked]);

  // Personalized Explorar feed loader when tab === 'discover' && !list && !search.trim()
  useEffect(() => {
    if (tab !== 'discover' || list || search.trim() || !isLinked || settings.musicOffline) return;
    // A feed under an hour old is shown as it is: nothing is asked again until "Actualizar".
    const fresh = readExploreCache();
    if (attempt === servedAttempt.current && fresh && fresh.rotation === exploreRotation) {
      setExploreFeed(fresh);
      setLoading(false);
      setError('');
      return;
    }
    servedAttempt.current = attempt;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');

    const linkedItems: Array<{ id?: string; title: string; artist: string; isFavorite?: boolean; avatar?: string }> = [];
    const cachedFavs = readYtCache(`favorites:::${musicOnly ?? 1}`) || readYtCache('favorites:::true') || readYtCache('favorites:::1');
    for (const fav of cachedFavs?.items || []) {
      linkedItems.push({ id: fav.id, title: fav.title, artist: fav.channel, isFavorite: true });
    }
    const cachedArts = readYtCache(`artists:::${musicOnly ?? 1}`) || readYtCache('artists:::true') || readYtCache('artists:::1');
    for (const art of cachedArts?.items || []) {
      linkedItems.push({
        title: art.channel || art.title,
        artist: art.channel || art.title,
        isFavorite: true,
        avatar: art.thumbnail || undefined,
      });
    }

    void fetchPersonalizedYouTubeExplore(
      {
        tracks: tracksRef.current,
        history: historyRef.current,
        playCounts: countsRef.current,
        linkedItems,
        savedArtists: savedArtistsRef.current.map(a => ({ name: a.name, imageUrl: a.profileImage })),
      },
      exploreRotation,
      controller.signal,
    )
      .then(feed => {
        if (!active) return;
        setExploreFeed(feed);
        writeExploreCache(feed);
      })
      .catch(async () => {
        if (!active || controller.signal.aborted) return;
        // Fallback smoothly to linked Data API discover results if InnerTube Explore is blocked/mocked offline
        if (canSyncPersonal) {
          try {
            const res = await browseYouTube({ view: 'discover', query: '', musicOnly: true });
            if (active && res.items?.length) {
              setItems(res.items);
              writeYtCache(cacheKey, { items: res.items, next: res.next, ts: Date.now() });
              setNext(res.next);
              return;
            }
          } catch { /* fall through */ }
        }
        if (active && !readExploreCache()) setError('No se pudo cargar Explorar. Revisa tu conexión y pulsa Actualizar.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [tab, list, search, isLinked, canSyncPersonal, settings.musicOffline, attempt, exploreRotation, musicOnly, cacheKey]);

  useEffect(() => {
    if (settings.musicOffline) {
      if (!isLinked) {
        setItems([]);
        setNext(undefined);
      }
      return;
    }
    if (!isLinked) {
      setItems([]);
      setNext(undefined);
      return;
    }
    // Always search YouTube Music catalog first so official square album covers appear instead of 16:9 video thumbnails.
    if (tab === 'discover' && !list && !page && search.trim()) {
      const controller = new AbortController();
      let active = true;
      setLoading(true);
      setError('');
      void searchMusicCatalog(search.trim(), 'song', controller.signal)
        .then(async result => {
          if (!active) return;
          const mapped: YouTubeItem[] = result.songs.slice(0, 30).map(songToYouTubeItem);
          if (mapped.length) {
            setItems(mapped);
            writeYtCache(cacheKey, { items: mapped, next: undefined, ts: Date.now() });
            setNext(undefined);
            return;
          }
          if (canSyncPersonal) {
            const res = await browseYouTube({ view: 'discover', query: search, musicOnly: musicOnly ?? true });
            if (active) {
              setItems(res.items);
              writeYtCache(cacheKey, { items: res.items, next: res.next, ts: Date.now() });
              setNext(res.next);
            }
          } else {
            setNext(undefined);
          }
        })
        .catch(async () => {
          if (!active || controller.signal.aborted || !canSyncPersonal) return;
          try {
            const res = await browseYouTube({ view: 'discover', query: search, musicOnly: musicOnly ?? true });
            if (active) {
              setItems(res.items);
              writeYtCache(cacheKey, { items: res.items, next: res.next, ts: Date.now() });
              setNext(res.next);
            }
          } catch { /* keep cached results */ }
        })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; controller.abort(); };
    }
    if (!canSyncPersonal) return;
    if (musicOnly === undefined) return;
    // Skip personal browse when we are on Discover home (Explore feed handles it cleanly unless empty/search)
    if (tab === 'discover' && !list && !search.trim()) return;
    let active = true;
    setLoading(true);
    setError('');
    const fetchAll = tab !== 'discover' && !page;
    browseYouTube({
      view: effectiveView,
      query: tab === 'discover' ? search : '',
      playlist: list?.id,
      page,
      musicOnly: effectiveView === 'list' ? false : musicOnly,
      fetchAll,
    })
      .then(result => {
        if (!active) return;
        setItems(previous => {
          const merged = page
            ? [...new Map([...previous, ...result.items].map(item => [item.id, item])).values()]
            : result.items;
          writeYtCache(cacheKey, { items: merged, next: result.next, ts: Date.now() });
          return merged;
        });
        setNext(result.next);
      })
      .catch(err => { if (active && tab !== 'discover') setError(String(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canSyncPersonal, isLinked, settings.musicOffline, musicOnly, effectiveView, tab, list, page, search, attempt, cacheKey]);

  const offlineSongs = useMemo(() => items.filter(item => item.id.length === 11).map(offlineSong), [items]);

  const savedByYtId = useMemo(() => {
    const map = new Map<string, string>();
    for (const track of tracks) {
      const id = extractYouTubeId(track.url || '') || (track.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4) : '');
      if (id && track.librarySaved !== false) map.set(id, track.id);
    }
    return map;
  }, [tracks]);

  const allByYtId = useMemo(() => {
    const map = new Map<string, string>();
    for (const track of tracks) {
      const id = extractYouTubeId(track.url || '') || (track.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4) : '');
      if (id) map.set(id, track.id);
    }
    return map;
  }, [tracks]);

  const savedArtistKeys = useMemo(() => {
    const ids = new Set<string>();
    const names = new Set<string>();
    const namesWithoutId = new Set<string>();
    for (const art of savedArtists) {
      if (art.catalogId) ids.add(art.catalogId);
      const k = artistKey(art.name);
      if (k) {
        names.add(k);
        if (!art.catalogId) namesWithoutId.add(k);
      }
    }
    return { ids, names, namesWithoutId };
  }, [savedArtists]);

  const isArtistSavedInWest = useCallback((item: { channelId?: string; name: string }) => {
    if (item.channelId && savedArtistKeys.ids.has(item.channelId)) return true;
    const k = artistKey(item.name);
    return item.channelId ? savedArtistKeys.namesWithoutId.has(k) : savedArtistKeys.names.has(k);
  }, [savedArtistKeys]);

  const artists = useMemo(() => {
    const seen = new Set<string>();
    const out: YouTubeItem[] = [];
    for (const item of items) {
      const artistName = cleanChannelArtist(item.channel || item.title);
      if (!artistName || artistName === 'YouTube Music' || isJunkUploaderArtist(artistName)) continue;
      const key = item.channelId || artistKey(artistName);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ ...item, title: artistName, channel: artistName });
    }
    return out;
  }, [items]);

  const upsertTrackFromYouTube = useCallback((item: YouTubeItem, saveToLibrary: boolean, markFavorite = false): string => {
    const liveTracks = snapshot().tracks;
    const existing = liveTracks.find(track => {
      const id = extractYouTubeId(track.url || '') || (track.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4) : '');
      return id === item.id;
    });
    const { title, artist } = parseYouTubeTrackMeta(item);
    const preferredCover = getCachedOfficialArtwork(title, artist, item.duration) || item.thumbnail || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
    if (existing) {
      const patch: Record<string, unknown> = {};
      if (saveToLibrary && existing.librarySaved === false) patch.librarySaved = true;
      if (markFavorite && !existing.isFavorite) {
        patch.isFavorite = true;
        patch.librarySaved = true;
      }
      if (!existing.title || existing.title !== title) patch.title = title;
      if (!existing.artist || existing.artist !== artist) patch.artist = artist;
      if (!existing.coverImage && !existing.coverUrl && preferredCover) patch.coverUrl = preferredCover;
      if (Object.keys(patch).length) void updateTrack(existing.id, patch, true);
      return existing.id;
    }
    return addTrack({
      title,
      artist,
      source: 'youtube',
      url: `https://www.youtube.com/watch?v=${item.id}`,
      catalogId: `ytm:${item.id}`,
      coverUrl: preferredCover,
      duration: item.duration || 0,
      isFavorite: markFavorite || (tab === 'favorites' && saveToLibrary),
      listenedTime: 0,
      librarySaved: saveToLibrary || markFavorite,
    });
  }, [snapshot, addTrack, updateTrack, tab]);

  const upsertPlaylistFromTracks = useCallback((name: string, trackIds: string[], cover?: string) => {
    const uniqueIds = [...new Set(trackIds)];
    if (!uniqueIds.length) return false;
    const cleanName = cleanTitle(name) || 'Lista de YouTube Music';
    const existing = snapshot().playlists.find(
      p => p.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase()
    );
    if (existing) {
      const merged = [...new Set([...existing.trackIds, ...uniqueIds])];
      if (merged.length !== existing.trackIds.length || (cover && !existing.coverImage)) {
        updatePlaylist(existing.id, {
          trackIds: merged,
          ...(cover && !existing.coverImage ? { coverImage: cover } : {}),
        });
      }
      return false;
    }
    addPlaylist(cleanName, uniqueIds, cover || undefined);
    return true;
  }, [snapshot, addPlaylist, updatePlaylist]);

  const saveArtistToWest = useCallback((item: YouTubeItem, silent = false): boolean => {
    const name = cleanChannelArtist(item.channel || item.title);
    if (!name || name === 'YouTube Music') return false;
    const liveArtists = snapshot().artists;
    const exists = liveArtists.some(artist => savedArtistMatches(artist, name, item.channelId));
    if (exists) return false;
    addArtist(name, item.thumbnail || undefined, item.channelId || undefined);
    if (!silent) toast.success(`«${name}» guardado en Artistas.`);
    return true;
  }, [snapshot, addArtist]);

  const playFromPool = useCallback((poolItems: YouTubeItem[], targetItem: YouTubeItem, sourceName: string) => {
    const playable = poolItems.filter(entry => entry.id && entry.id.length === 11);
    const ids = playable.map(entry => upsertTrackFromYouTube(entry, false));
    const index = playable.findIndex(entry => entry.id === targetItem.id);
    const chosenId = index >= 0 ? ids[index] : upsertTrackFromYouTube(targetItem, false);
    const pool = [...new Set(ids.length ? [...ids, chosenId] : [chosenId])];
    recordRecentMusicPlay(chosenId);
    flushSync(() => {
      resetMusicCycle([chosenId]);
      setQueueSource({ pool, name: sourceName });
    });
    const live = snapshot();
    setMusicQueue(shuffleMode
      ? libraryRadioOrder(radioTracks(live.tracks,pool),chosenId,live.trackHistory,live.playCounts,settings.musicOffline,Math.random,true)
      : sequentialContextOrder(pool,chosenId,repeatMode==='all'));
    playTrack(chosenId, true);
  }, [upsertTrackFromYouTube, resetMusicCycle, setQueueSource, setMusicQueue, playTrack, repeatMode, shuffleMode, snapshot, settings.musicOffline]);

  const playItem = useCallback((item: YouTubeItem) => {
    const label = list ? cleanTitle(list.title) : tab === 'favorites' ? 'Me gusta en YouTube' : 'YouTube Music';
    playFromPool(items, item, label);
  }, [items, list, tab, playFromPool]);

  const saveItemToLibrary = (item: YouTubeItem) => {
    upsertTrackFromYouTube(item, true);
    toast.success(`«${parseYouTubeTrackMeta(item).title}» guardada en Mis canciones.`);
  };

  const importCurrentPlaylist = () => {
    if (!list || !items.length) return;
    const trackIds = items.filter(it => it.id.length === 11).map(it => upsertTrackFromYouTube(it, false));
    upsertPlaylistFromTracks(list.title, trackIds, list.thumbnail || undefined);
    toast.success(`Lista «${cleanTitle(list.title)}» importada con ${trackIds.length} canciones.`);
  };

  const importCurrentFavorites = () => {
    const playable = items.filter(it => it.id.length === 11);
    if (!playable.length) return;
    for (const it of playable) upsertTrackFromYouTube(it, true, true);
    toast.success(`${playable.length} canciones favoritas sincronizadas con Mis canciones.`);
  };

  const importVisibleArtists = () => {
    if (!artists.length) return;
    let added = 0;
    const batchSeen = new Set<string>();
    for (const art of artists) {
      const name = cleanChannelArtist(art.channel || art.title);
      const batchKey = art.channelId || artistKey(name);
      if (!batchKey || batchSeen.has(batchKey)) continue;
      batchSeen.add(batchKey);
      if (saveArtistToWest(art, true)) added++;
    }
    toast.success(
      added > 0
        ? `${added} ${added === 1 ? 'artista importado' : 'artistas importados'} a Artistas.`
        : 'Todos estos artistas ya están en Artistas.'
    );
  };

  const handleSyncAll = async () => {
    if (!canSyncPersonal || syncingAll) return;
    setSyncingAll(true);
    setError('');
    const toastId = toast.loading('Sincronizando favoritas, listas y artistas de YouTube Music…');
    try {
      const [favRes, listsRes, artRes] = await Promise.allSettled([
        browseYouTube({ view: 'favorites', musicOnly: musicOnly ?? true, fetchAll: true }),
        browseYouTube({ view: 'lists', musicOnly: false, fetchAll: true }),
        browseYouTube({ view: 'artists', musicOnly: musicOnly ?? true, fetchAll: true }),
      ]);

      let favCount = 0;
      if (favRes.status === 'fulfilled') {
        const favItems = favRes.value.items.filter(it => it.id.length === 11);
        for (const it of favItems) {
          upsertTrackFromYouTube(it, true, true);
          favCount++;
        }
        writeYtCache(`favorites:::${musicOnly ?? 1}`, { items: favRes.value.items, next: favRes.value.next, ts: Date.now() });
      }

      let listsImported = 0;
      if (listsRes.status === 'fulfilled') {
        const userLists = listsRes.value.items.slice(0, 25);
        writeYtCache(`lists:::${musicOnly ?? 1}`, { items: listsRes.value.items, next: listsRes.value.next, ts: Date.now() });
        const queue = [...userLists];
        const worker = async () => {
          while (queue.length) {
            const pl = queue.shift();
            if (!pl) continue;
            try {
              const tracksPage = await browseYouTube({ view: 'list', playlist: pl.id, musicOnly: false, fetchAll: true });
              const trackIds = tracksPage.items
                .filter(it => it.id.length === 11)
                .map(it => upsertTrackFromYouTube(it, false));
              if (trackIds.length) {
                upsertPlaylistFromTracks(pl.title, trackIds, pl.thumbnail || undefined);
                listsImported++;
              }
              writeYtCache(`list:${pl.id}::${musicOnly ?? 1}`, { items: tracksPage.items, next: tracksPage.next, ts: Date.now() });
            } catch { /* continue syncing remaining playlists */ }
          }
        };
        await Promise.all(Array.from({ length: Math.min(3, userLists.length) }, () => worker()));
      }

      let artistsAdded = 0;
      if (artRes.status === 'fulfilled') {
        writeYtCache(`artists:::${musicOnly ?? 1}`, { items: artRes.value.items, next: artRes.value.next, ts: Date.now() });
        const batchSeen = new Set<string>();
        for (const art of artRes.value.items) {
          const name = cleanChannelArtist(art.channel || art.title);
          const batchKey = art.channelId || artistKey(name);
          if (!batchKey || batchSeen.has(batchKey)) continue;
          batchSeen.add(batchKey);
          if (saveArtistToWest(art, true)) artistsAdded++;
        }
      }

      toast.dismiss(toastId);
      toast.success(
        `Sincronización completa: ${favCount} favoritas, ${listsImported} listas y ${artistsAdded} artistas nuevos en West.`
      );
      setAttempt(v => v + 1);
    } catch (err) {
      toast.dismiss(toastId);
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setSyncingAll(false);
    }
  };

  const openExploreAlbum = async (album: YtmExploreAlbum) => {
    setExploreAlbum(album);
    setExploreAlbumSongs([]);
    setExploreSubError('');
    setExploreSubBusy(true);
    try {
      const songs = await fetchYouTubeMusicCollectionTracks(album.id, album.kind, album.cover, album.artist);
      setExploreAlbumSongs(songs);
    } catch (err) {
      setExploreSubError(String(err instanceof Error ? err.message : err));
    } finally {
      setExploreSubBusy(false);
    }
  };

  const openExploreMood = async (mood: YtmExploreMood) => {
    setExploreMood(mood);
    setExploreMoodData(null);
    setExploreSubError('');
    setExploreSubBusy(true);
    try {
      const res = await fetchPersonalizedMoodCategory(mood, {
        tracks: tracksRef.current,
        history: historyRef.current,
        playCounts: countsRef.current,
      });
      setExploreMoodData(res);
    } catch (err) {
      setExploreSubError(String(err instanceof Error ? err.message : err));
    } finally {
      setExploreSubBusy(false);
    }
  };

  const openExternal = async (url: string) => {
    try {
      if (isTauri()) await openUrl(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch { setError('No se pudo abrir el navegador.'); }
  };

  const handleConnect = async () => {
    if (connecting) return;
    setConnecting(true);
    setError('');
    try {
      await connectWestAccount('youtube');
      toast.success('YouTube Music conectado con tu cuenta de Google.');
    } catch (err) {
      if (isWestAuthCancelled(err)) {
        toast('Conexión cancelada.');
      } else {
        setError(String(err instanceof Error ? err.message : err));
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleCancelConnect = async () => {
    await cancelWestAccountConnect();
    setConnecting(false);
    setError('');
  };

  const toggleMusicFilter = async () => {
    if (prefBusy || musicOnly === undefined) return;
    const nextVal = !musicOnly;
    setPrefBusy(true);
    try {
      const saved = await musicPreference(nextVal);
      setMusicOnly(saved);
      setPage(undefined);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setPrefBusy(false);
    }
  };

  // Onboarding/connect card only when account is not linked yet.
  if (!isLinked) {
    return (
      <section className="west-yt-connect-card" aria-label="Conectar YouTube Music">
        <div className="west-yt-connect-badge"><YouTubeMusicMark size={26} /></div>
        <h2>{account.connected ? 'Autoriza tu biblioteca de YouTube Music' : 'Conecta tu cuenta de YouTube Music'}</h2>
        <p>
          {account.connected
            ? `Tu cuenta (${account.email || account.name || 'Google'}) está vinculada a West. Concede acceso de lectura a YouTube para reproducir tus listas y me gusta directamente en el reproductor de West.`
            : 'Vincula tu cuenta de Google para acceder a tus listas, canciones que te gustan, canales y búsquedas con letras y reproducción fluida dentro de West.'}
        </p>
        <div className="west-yt-connect-actions">
          <button type="button" className="btn-primary" disabled={connecting} onClick={() => void handleConnect()}>
            <YouTubeMusicMark size={15} />
            {connecting ? 'Esperando autorización en Google…' : 'Autorizar YouTube Music'}
          </button>
          {connecting ? (
            <button
              type="button"
              className="btn-secondary"
              aria-label="Cancelar conexión con YouTube Music"
              onClick={() => void handleCancelConnect()}
            >
              Cancelar
            </button>
          ) : (
            <button type="button" className="btn-secondary" onClick={onSettings}>
              <Settings size={14} /> Ajustes de Música
            </button>
          )}
        </div>
        {error && <p className="west-yt-error" role="alert">{error}</p>}
      </section>
    );
  }

  const showingLists = tab === 'lists' && !list;
  const showingArtists = tab === 'artists' && !list;
  const showingExplore = tab === 'discover' && !list;
  const showingOfficialExploreHome = showingExplore && !search.trim() && !exploreAlbum && !exploreMood && Boolean(
    exploreFeed && (
      exploreFeed.forYou.length ||
      exploreFeed.newSongs?.length ||
      exploreFeed.artistShelves.length
    )
  );
  const rows = showingArtists ? artists : items;

  const renderTrackCard = (
    item: YouTubeItem,
    songs: YouTubeItem[],
    queueLabel: string,
    variant: 'grid' | 'carousel' = 'grid',
  ) => {
    const parsed = parseYouTubeTrackMeta(item);
    const titleText = parsed.title;
    const artistText = parsed.artist;
    const mappedTrackId = allByYtId.get(item.id);
    const isCurrent = !!mappedTrackId && mappedTrackId === currentTrackId;
    const isPlayingThis = isCurrent && isPlayingMusic;
    const isSaved = savedByYtId.has(item.id);
    const durText = fmtDur(item.duration);
    return (
      <article
        key={item.id}
        className={variant === 'carousel' ? 'west-yt-card west-yt-carousel-card' : 'west-yt-card'}
        data-current={isCurrent || undefined}
        role="listitem"
      >
        <div className="west-yt-card-cover">
          <button
            type="button"
            className="west-yt-card-trigger"
            aria-label={`Reproducir ${titleText}`}
            onClick={() => playFromPool(songs, item, queueLabel)}
          >
            <CatalogSongArtwork title={titleText} artist={artistText} cover={item.thumbnail} duration={item.duration} youtube size={28} />
            <span className="west-yt-card-scrim" aria-hidden="true">
              <span className="west-yt-card-play">
                {isPlayingThis ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" style={{ marginLeft: 1 }} />}
              </span>
            </span>
          </button>
          {durText && <span className="west-yt-dur-badge">{durText}</span>}
          <div className="west-yt-card-floating">
            <button
              type="button"
              className="west-yt-float-btn"
              aria-label={`Reproducir ${titleText} a continuación`}
              title="Reproducir a continuación"
              onClick={() => {
                const tid = upsertTrackFromYouTube(item, false);
                addToUpNext(tid);
                toast.success(`«${titleText}» añadida a Siguiente en cola.`);
              }}
            >
              <ListPlus size={14} />
            </button>
            <button
              type="button"
              className="west-yt-float-btn"
              data-saved={isSaved || undefined}
              aria-label={isSaved ? `${titleText} guardada en Mis canciones` : `Guardar ${titleText} en Mis canciones`}
              title={isSaved ? 'Guardada en Mis canciones' : 'Guardar en Mis canciones'}
              onClick={() => saveItemToLibrary(item)}
            >
              {isSaved ? <Check size={14} /> : <Plus size={14} />}
            </button>
            <button
              type="button"
              className="west-yt-float-btn"
              aria-label={`Abrir ${titleText} en YouTube Music`}
              title="Abrir en YouTube Music"
              onClick={() => void openExternal(`https://music.youtube.com/watch?v=${item.id}`)}
            >
              <ExternalLink size={13} />
            </button>
          </div>
        </div>
        <button type="button" className="west-yt-card-info" onClick={() => playFromPool(songs, item, queueLabel)}>
          <strong title={titleText}>{titleText}</strong>
          <small title={artistText}>{artistText}</small>
        </button>
      </article>
    );
  };

  const renderTrackCardGrid = (songs: YouTubeItem[], queueLabel: string) => (
    <div className="west-yt-grid" role="list" aria-label={queueLabel}>
      {songs.map(item => renderTrackCard(item, songs, queueLabel, 'grid'))}
    </div>
  );

  return (
    <section className="west-youtube-collection" aria-label="Contenido de YouTube" aria-busy={loading || syncingAll}>
      <header className="west-yt-header">
        <div className="west-yt-header-left">
          {list ? (
            <>
              <button type="button" aria-label="Volver a listas" className="btn-ghost west-yt-back" onClick={() => {
                setList(null); setPage(undefined); setError('');
                const cached = readYtCache(`lists:::${musicOnly ?? true}`) || readYtCache('lists:::1');
                setItems(cached?.items || []);
                setNext(cached?.next);
              }}><ArrowLeft size={16} /></button>
              <div className="west-yt-title-stack">
                <h2>{cleanTitle(list.title)}</h2>
                <small>{items.length ? `${items.length} canciones` : 'Lista de YouTube Music'}</small>
              </div>
            </>
          ) : locked ? (
            <div className="west-yt-title-stack"><h2>Me gusta</h2><small>{items.length ? `${items.length} canciones` : 'YouTube Music'}</small></div>
          ) : (
            <nav className="west-yt-subtabs" aria-label="Secciones de YouTube Music">
              {TABS.map(entry => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={tab === entry.id}
                  onClick={() => {
                    if (tab === entry.id) return;
                    setTab(entry.id); setList(null); setPage(undefined); setError('');
                    setExploreAlbum(null); setExploreMood(null);
                    const q = entry.id === 'discover' ? search : '';
                    const cached =
                      readYtCache(`${entry.id}::${q}:${musicOnly ?? 1}`) ||
                      readYtCache(`${entry.id}::${q}:true`) ||
                      readYtCache(`${entry.id}::${q}:1`);
                    setItems(cached?.items || []);
                    setNext(cached?.next);
                  }}
                >
                  {entry.label}
                </button>
              ))}
            </nav>
          )}
        </div>

        <div className="west-yt-header-right">
          {canSyncPersonal && !list && tab !== 'discover' && (
            <button
              type="button"
              className="btn-secondary west-yt-sync-btn"
              disabled={syncingAll || loading}
              onClick={() => void handleSyncAll()}
              title="Importar todas tus favoritas, listas y artistas a West"
            >
              <RefreshCw size={13} className={syncingAll ? 'spin' : ''} />
              {syncingAll ? 'Sincronizando…' : 'Sincronizar todo'}
            </button>
          )}
          {!list && tab === 'favorites' && rows.length > 0 && (
            <button type="button" className="btn-secondary west-yt-sync-btn" onClick={importCurrentFavorites}>
              <ListPlus size={13} /> {locked ? 'Añadir a mis favoritas' : 'Importar a Mis canciones'}
            </button>
          )}
          {!list && tab === 'artists' && rows.length > 0 && (
            <button type="button" className="btn-secondary west-yt-sync-btn" onClick={importVisibleArtists}>
              <UserPlus size={13} /> Importar artistas
            </button>
          )}
          {!list && tab === 'favorites' && musicOnly !== undefined && canSyncPersonal && (
            <button
              type="button"
              className="west-yt-filter-pill"
              aria-pressed={musicOnly}
              disabled={prefBusy}
              onClick={() => void toggleMusicFilter()}
              title="Filtrar solo vídeos de categoría musical"
            >
              Solo música
            </button>
          )}
          {!list && tab === 'favorites' && (
            <OfflineButton
              collection="ytm:liked"
              name="Me gusta"
              songs={offlineSongs}
              label="Descargar todo"
              partial={Boolean(next)}
              onPrepareSongs={canSyncPersonal && (next || !offlineSongs.length) ? async () => {
                const res = await browseYouTube({ view: 'favorites', musicOnly: musicOnly ?? true, fetchAll: true });
                writeYtCache(`favorites:::${musicOnly ?? 1}`, { items: res.items, next: res.next, ts: Date.now() });
                setItems(res.items);
                setNext(res.next);
                return res.items.filter(it => it.id.length === 11).map(offlineSong);
              } : undefined}
            />
          )}
          <button
            type="button"
            className="btn-ghost west-yt-icon-btn"
            aria-label="Actualizar YouTube Music"
            title="Actualizar"
            disabled={loading || syncingAll || (!canSyncPersonal && tab !== 'discover')}
            onClick={() => { setPage(undefined); setAttempt(v => v + 1); }}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </header>

      {isLinked && !account.youtubeReady && !account.hydrating && (
        <div className="west-yt-renew-banner" role="status">
          <span>
            {tab === 'discover'
              ? `Cuenta vinculada (${account.email || account.name || 'Google'}) · Explorando catálogo de YouTube Music.`
              : account.refreshEndpointMissing
                ? 'Falta activar la función de renovación automática (west-google-refresh) en Supabase · Puedes renovar manualmente mientras tanto.'
                : account.youtubeCanRefresh
                  ? 'Renovando sesión de YouTube Music automáticamente…'
                  : `Cuenta vinculada (${account.email || account.name || 'Google'}) · Autoriza una vez más para activar la renovación automática persistente.`}
          </span>
          {!account.refreshEndpointMissing && account.youtubeCanRefresh ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={connecting}
              onClick={() => {
                setConnecting(true);
                void refreshWestAccount().finally(() => {
                  setConnecting(false);
                  setAttempt(v => v + 1);
                });
              }}
            >
              {connecting ? 'Renovando…' : 'Reintentar ahora'}
            </button>
          ) : (
            <button type="button" className="btn-primary" disabled={connecting} onClick={() => void handleConnect()}>
              {connecting ? 'Conectando…' : 'Renovar sincronización'}
            </button>
          )}
        </div>
      )}

      {list && (
        <div className="west-yt-playlist-hero">
          <span className="west-yt-hero-art">
            <SmoothArtworkImage sources={list.thumbnail ? [list.thumbnail] : []} fallback={<ListMusic size={34} />} />
          </span>
          <div className="west-yt-hero-copy">
            <span className="west-yt-hero-kicker"><YouTubeMusicMark size={13} /> Lista de YouTube Music</span>
            <h3>{cleanTitle(list.title)}</h3>
            <p>{items.length ? `${items.length} canciones listas para reproducir en West` : 'Cargando canciones…'}</p>
            {items.length > 0 && (
              <div className="west-yt-hero-actions">
                <button type="button" className="btn-primary" onClick={() => playItem(items[0])}>
                  <Play size={14} fill="currentColor" /> Reproducir todo
                </button>
                <button type="button" className="btn-secondary" onClick={importCurrentPlaylist}>
                  <ListPlus size={14} /> Importar a West
                </button>
                <OfflineButton
                  collection={`ytm:list:${list.id}`}
                  name={cleanTitle(list.title)}
                  songs={offlineSongs}
                  label="Descargar esto"
                  partial={Boolean(next)}
                  onPrepareSongs={canSyncPersonal && next ? async () => {
                    const res = await browseYouTube({ view: 'list', playlist: list.id, musicOnly: false, fetchAll: true });
                    writeYtCache(`list:${list.id}::${musicOnly ?? 1}`, { items: res.items, next: res.next, ts: Date.now() });
                    return res.items.filter(it => it.id.length === 11).map(offlineSong);
                  } : undefined}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {showingExplore && (
        <div className="west-yt-explore-head">
          <form className="west-youtube-search" onSubmit={event => {
            event.preventDefault();
            setExploreAlbum(null);
            setExploreMood(null);
            setSearch(query.trim());
            setPage(undefined);
            setItems([]);
            setAttempt(value => value + 1);
          }}>
            <Search size={15} className="west-yt-search-icon" aria-hidden="true" />
            <input
              aria-label="Buscar música en YouTube"
              placeholder="Buscar canción, álbum o artista en YouTube Music…"
              maxLength={150}
              value={query}
              onChange={event => setQuery(event.currentTarget.value)}
            />
            <button type="submit" className="btn-secondary">Buscar</button>
          </form>
        </div>
      )}

      {error && (
        <div className="west-youtube-empty" role="alert">
          <p>{error}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={() => setAttempt(value => value + 1)}>Reintentar</button>
            {/caducado|renovar/i.test(error) && (
              <button type="button" className="btn-primary" onClick={() => void handleConnect()}>Renovar acceso</button>
            )}
          </div>
        </div>
      )}

      {/* Official Explore Subview 1: Open Album or Editorial Playlist */}
      {showingExplore && !search.trim() && exploreAlbum && (
        <div className="west-yt-explore-subview">
          <button type="button" className="btn-ghost west-yt-explore-back" onClick={() => setExploreAlbum(null)}>
            <ArrowLeft size={15} /> {exploreMood ? `Volver a ${exploreMood.label}` : 'Volver a Explorar'}
          </button>
          <div className="west-yt-playlist-hero">
            <span className="west-yt-hero-art">
              <SmoothArtworkImage sources={exploreAlbum.cover ? [exploreAlbum.cover] : []} fallback={<Disc3 size={34} />} />
            </span>
            <div className="west-yt-hero-copy">
              <span className="west-yt-hero-kicker"><YouTubeMusicMark size={13} /> {exploreAlbum.kind === 'album' ? 'Álbum en YouTube Music' : 'Lista de YouTube Music'}</span>
              <h3>{exploreAlbum.title}</h3>
              <p>{exploreAlbum.artist}{exploreAlbumSongs.length ? ` · ${exploreAlbumSongs.length} canciones` : ''}</p>
              {exploreAlbumSongs.length > 0 && (
                <div className="west-yt-hero-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => playFromPool(exploreAlbumSongs.map(songToYouTubeItem), songToYouTubeItem(exploreAlbumSongs[0]), exploreAlbum.title)}
                  >
                    <Play size={14} fill="currentColor" /> Reproducir todo
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      const ids = exploreAlbumSongs.map(s => upsertTrackFromYouTube(songToYouTubeItem(s), false));
                      upsertPlaylistFromTracks(exploreAlbum.title, ids, exploreAlbum.cover);
                      toast.success(`«${exploreAlbum.title}» importada a Listas.`);
                    }}
                  >
                    <ListPlus size={14} /> Importar a West
                  </button>
                  <OfflineButton collection={`ytm:list:${exploreAlbum.id}`} name={exploreAlbum.title} songs={exploreAlbumSongs.map(song => offlineSong(songToYouTubeItem(song)))} />
                </div>
              )}
            </div>
          </div>
          {exploreSubBusy && <p className="music-service-message" role="status">Cargando pistas oficiales…</p>}
          {exploreSubError && <p className="west-yt-error" role="alert">{exploreSubError}</p>}
          {exploreAlbumSongs.length > 0 && (
            <div className="west-youtube-list">
              {exploreAlbumSongs.map((song, idx) => {
                const ytItem = songToYouTubeItem(song);
                const mappedId = allByYtId.get(song.id);
                const isCurrent = !!mappedId && mappedId === currentTrackId;
                const isSaved = savedByYtId.has(song.id);
                return (
                  <div key={song.id} className="west-yt-row" data-current={isCurrent || undefined}>
                    <button
                      type="button"
                      className="west-yt-row-main"
                      onClick={() => playFromPool(exploreAlbumSongs.map(songToYouTubeItem), ytItem, exploreAlbum.title)}
                    >
                      <span className="west-yt-index" aria-hidden="true">{idx + 1}</span>
                      <span className="west-youtube-thumb">
                        <CatalogSongArtwork title={song.title} artist={song.artist} cover={song.cover} duration={song.duration} youtube size={18} />
                        <span className="west-yt-thumb-play" aria-hidden="true"><Play size={15} fill="currentColor" /></span>
                      </span>
                      <span className="west-yt-meta">
                        <strong>{song.title}</strong>
                        <small>{song.artist}</small>
                      </span>
                      {fmtDur(song.duration) && <span className="west-yt-dur">{fmtDur(song.duration)}</span>}
                    </button>
                    <div className="west-yt-row-actions">
                      <button
                        type="button"
                        className="west-yt-action-btn"
                        aria-label={isSaved ? `${song.title} guardada en Mis canciones` : `Guardar ${song.title} en Mis canciones`}
                        data-saved={isSaved || undefined}
                        onClick={() => saveItemToLibrary(ytItem)}
                      >
                        {isSaved ? <Check size={15} /> : <Plus size={15} />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Official Explore Subview 2: Mood / Genre playlists */}
      {showingExplore && !search.trim() && !exploreAlbum && exploreMood && (
        <div className="west-yt-explore-subview">
          <button type="button" className="btn-ghost west-yt-explore-back" onClick={() => setExploreMood(null)}>
            <ArrowLeft size={15} /> Volver a Explorar
          </button>
          <div className="west-yt-mood-banner" style={{ '--mood-accent': exploreMood.accent } as React.CSSProperties}>
            <div className="west-yt-mood-banner-copy">
              <div className="west-yt-mood-banner-kicker">
                <h2>{exploreMood.label}</h2>
                {exploreMood.personalized && <span className="west-yt-mood-badge">Tu estilo</span>}
              </div>
              <span>{exploreMood.subtitle || 'Selección adaptada a tus gustos musicales'}</span>
            </div>
            {exploreMoodData?.songs.length ? (
              <button
                type="button"
                className="btn-primary west-yt-shelf-cta"
                onClick={() => playFromPool(exploreMoodData.songs.map(songToYouTubeItem), songToYouTubeItem(exploreMoodData.songs[0]), exploreMood.label)}
              >
                <Play size={13} fill="currentColor" /> Reproducir todo
              </button>
            ) : null}
          </div>
          {exploreSubBusy && <p className="music-service-message" role="status">Cargando categoría de YouTube Music…</p>}
          {exploreSubError && <p className="west-yt-error" role="alert">{exploreSubError}</p>}
          {exploreMoodData?.playlists.length ? (
            <div className="west-yt-playlist-grid">
              {exploreMoodData.playlists.map(pl => (
                <button key={pl.id} type="button" className="west-yt-playlist-card" onClick={() => void openExploreAlbum(pl)}>
                  <span className="west-yt-playlist-cover">
                    <SmoothArtworkImage sources={pl.cover ? [pl.cover] : []} fallback={<ListMusic size={28} />} />
                    <span className="west-yt-card-scrim" aria-hidden="true">
                      <span className="west-yt-card-play"><ListMusic size={17} /></span>
                    </span>
                  </span>
                  <strong title={pl.title}>{pl.title}</strong>
                  <small>{pl.subtitle}</small>
                </button>
              ))}
            </div>
          ) : null}
          {exploreMoodData?.songs.length ? renderTrackCardGrid(exploreMoodData.songs.map(songToYouTubeItem), exploreMood.label) : null}
        </div>
      )}

      {/* Personalized Explorar Home (Carousels for Para ti + Porque escuchas a... + Géneros y estados de ánimo) */}
      {showingOfficialExploreHome && exploreFeed && (
        <div className="west-yt-explore-sections">
          {exploreFeed.forYou.length > 0 && (() => {
            const forYouItems = exploreFeed.forYou.map(songToYouTubeItem);
            return (
              <ExploreCarousel
                title="Para ti"
                subtitle={
                  exploreFeed.seedArtists.length > 0
                    ? `Basado en ${exploreFeed.seedArtists.slice(0, 3).join(', ')} y tu historial`
                    : 'Según tus artistas y canciones recientes'
                }
                ariaLabel="Recomendado para ti en YouTube Music"
                actions={
                  <>
                    <button
                      type="button"
                      className="btn-secondary west-yt-shelf-cta"
                      disabled={loading}
                      onClick={() => {
                        setExploreRotation(v => v + 1);
                        setAttempt(v => v + 1);
                      }}
                      title="Rotar recomendaciones según tus gustos"
                    >
                      <RefreshCw size={12.5} className={loading ? 'spin' : ''} /> Rotar
                    </button>
                    <button
                      type="button"
                      className="btn-ghost west-yt-shelf-cta"
                      onClick={() => playFromPool(forYouItems, forYouItems[0], 'Para ti · YouTube Music')}
                    >
                      <Play size={13} fill="currentColor" /> Reproducir todo
                    </button>
                  </>
                }
              >
                {forYouItems.map(ytItem => renderTrackCard(ytItem, forYouItems, 'Para ti · YouTube Music', 'carousel'))}
              </ExploreCarousel>
            );
          })()}

          {exploreFeed.newSongs && exploreFeed.newSongs.length > 0 && (() => {
            const newItems = exploreFeed.newSongs!.map(songToYouTubeItem);
            return (
              <ExploreCarousel
                title="Nuevas canciones para ti"
                subtitle="Descubrimientos y estrenos seleccionados para tu estilo"
                ariaLabel="Nuevas canciones para ti"
                actions={
                  <button
                    type="button"
                    className="btn-ghost west-yt-shelf-cta"
                    onClick={() => playFromPool(newItems, newItems[0], 'Nuevas canciones · YouTube Music')}
                  >
                    <Play size={13} fill="currentColor" /> Reproducir todo
                  </button>
                }
              >
                {newItems.map(ytItem => renderTrackCard(ytItem, newItems, 'Nuevas canciones · YouTube Music', 'carousel'))}
              </ExploreCarousel>
            );
          })()}

          {exploreFeed.artistShelves.slice(0, 2).map(shelf => {
            if (!shelf.songs.length) return null;
            const shelfItems = shelf.songs.map(songToYouTubeItem);
            return (
              <ExploreCarousel
                key={shelf.id}
                title={shelf.title}
                subtitle={shelf.subtitle}
                avatar={shelf.artistAvatar}
                ariaLabel={shelf.title}
                actions={
                  <button
                    type="button"
                    className="btn-ghost west-yt-shelf-cta"
                    onClick={() => playFromPool(shelfItems, shelfItems[0], shelf.title)}
                  >
                    <Play size={13} fill="currentColor" /> Reproducir todo
                  </button>
                }
              >
                {shelfItems.map(ytItem => renderTrackCard(ytItem, shelfItems, shelf.title, 'carousel'))}
              </ExploreCarousel>
            );
          })}
        </div>
      )}

      {!showingOfficialExploreHome && !exploreAlbum && !exploreMood && !rows.length && !error && (
        <p className="music-service-message" role="status">
          {loading
            ? 'Consultando YouTube Music…'
            : !canSyncPersonal && !account.hydrating && tab !== 'discover'
              ? 'Tu sesión necesita renovación para descargar esta lista personal. Usa «Renovar sincronización» arriba o explora cualquier canción desde Explorar.'
              : 'Sin resultados en esta sección.'}
        </p>
      )}

      {/* Search results or fallback Explore card grid */}
      {showingExplore && !exploreAlbum && !exploreMood && !showingOfficialExploreHome && rows.length > 0 && renderTrackCardGrid(
        rows,
        search.trim() ? `Búsqueda: ${search.trim()}` : 'YouTube Music'
      )}

      {/* Tus listas: visual playlist grid */}
      {showingLists && rows.length > 0 && (
        <div className="west-yt-playlist-grid">
          {rows.map(item => {
            const listTitle = cleanTitle(item.title);
            const countText = item.itemCount && item.itemCount > 0 ? `${item.itemCount} canciones` : 'Lista de YouTube';
            const cachedList = readYtCache(`list:${item.id}::${musicOnly ?? 1}`) || readYtCache(`list:${item.id}::true`) || readYtCache(`list:${item.id}::1`);
            const cachedSongs = (cachedList?.items || []).filter(track => track.id.length === 11).map(offlineSong);
            return (
              <article key={item.id} className="west-yt-playlist-card">
                <button
                  type="button"
                  className="west-yt-playlist-open"
                  onClick={() => {
                    setList(item); setPage(undefined); setError('');
                    setItems(cachedList?.items || []);
                    setNext(cachedList?.next);
                  }}
                >
                  <span className="west-yt-playlist-cover">
                    <SmoothArtworkImage sources={item.thumbnail ? [item.thumbnail] : []} fallback={<ListMusic size={28} />} />
                    <span className="west-yt-card-scrim" aria-hidden="true">
                      <span className="west-yt-card-play"><ListMusic size={17} /></span>
                    </span>
                  </span>
                  <strong title={listTitle}>{listTitle}</strong>
                  <small>{countText}</small>
                </button>
                <div className="west-yt-playlist-foot">
                  <OfflineButton
                    className="west-yt-playlist-dl"
                    collection={`ytm:list:${item.id}`}
                    name={listTitle}
                    songs={cachedSongs}
                    label="Descargar esto"
                    partial
                    onPrepareSongs={async () => {
                      const cachedNow = readYtCache(`list:${item.id}::${musicOnly ?? 1}`) || readYtCache(`list:${item.id}::true`) || readYtCache(`list:${item.id}::1`);
                      if (cachedNow?.items?.length && !cachedNow.next) {
                        return cachedNow.items.filter(track => track.id.length === 11).map(offlineSong);
                      }
                      const res = await browseYouTube({ view: 'list', playlist: item.id, musicOnly: false, fetchAll: true });
                      writeYtCache(`list:${item.id}::${musicOnly ?? 1}`, { items: res.items, next: res.next, ts: Date.now() });
                      return res.items.filter(track => track.id.length === 11).map(offlineSong);
                    }}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Artistas: sleek circular artist card grid + save to West */}
      {showingArtists && rows.length > 0 && (
        <div className="west-yt-artist-grid">
          {rows.map(item => {
            const artistText = cleanChannelArtist(item.channel || item.title);
            const inWest = isArtistSavedInWest({ channelId: item.channelId, name: artistText });
            return (
              <article key={item.channelId || artistText} className="west-yt-artist-card">
                <button
                  type="button"
                  className="west-yt-artist-main"
                  onClick={() => {
                    setTab('discover');
                    setExploreAlbum(null);
                    setExploreMood(null);
                    setQuery(artistText);
                    setSearch(artistText);
                  }}
                >
                  <span className="west-yt-artist-avatar">
                    <SmoothArtworkImage sources={item.thumbnail ? [item.thumbnail] : []} fallback={<Music2 size={26} />} />
                  </span>
                  <strong title={artistText}>{artistText}</strong>
                  <small>YouTube Music</small>
                </button>
                <div className="west-yt-artist-actions">
                  <button
                    type="button"
                    className="btn-secondary west-yt-artist-save"
                    disabled={!hydrated || inWest}
                    onClick={() => saveArtistToWest(item)}
                  >
                    {inWest ? <><UserCheck size={13} /> En Artistas</> : <><UserPlus size={13} /> Guardar</>}
                  </button>
                  {item.channelId && (
                    <button
                      type="button"
                      className="west-yt-action-btn"
                      aria-label={`Abrir ${artistText} en YouTube Music`}
                      title="Abrir canal en YouTube Music"
                      onClick={() => void openExternal(`https://music.youtube.com/channel/${item.channelId}`)}
                    >
                      <ExternalLink size={13} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Me gusta & canciones dentro de una lista */}
      {!showingExplore && !showingLists && !showingArtists && rows.length > 0 && (
        <div className="west-youtube-list">
          {rows.map((item, idx) => {
            const parsed = parseYouTubeTrackMeta(item);
            const titleText = parsed.title;
            const artistText = parsed.artist;
            const mappedTrackId = allByYtId.get(item.id);
            const isCurrent = !!mappedTrackId && mappedTrackId === currentTrackId;
            const isSaved = savedByYtId.has(item.id);
            const durText = fmtDur(item.duration);
            return (
              <div key={item.id} className="west-yt-row" data-current={isCurrent || undefined}>
                <button
                  type="button"
                  className="west-yt-row-main"
                  onClick={() => playItem(item)}
                >
                  <span className="west-yt-index" aria-hidden="true">{idx + 1}</span>
                  <span className="west-youtube-thumb">
                    <CatalogSongArtwork title={titleText} artist={artistText} cover={item.thumbnail} duration={item.duration} youtube size={18} />
                    <span className="west-yt-thumb-play" aria-hidden="true"><Play size={15} fill="currentColor" /></span>
                  </span>
                  <span className="west-yt-meta">
                    <strong>{titleText}</strong>
                    <small>{artistText}</small>
                  </span>
                  {durText && <span className="west-yt-dur">{durText}</span>}
                </button>
                <div className="west-yt-row-actions">
                  <button
                    type="button"
                    className="west-yt-action-btn"
                    aria-label={isSaved ? `${titleText} guardada en Mis canciones` : `Guardar ${titleText} en Mis canciones`}
                    title={isSaved ? 'Guardada en Mis canciones' : 'Guardar en Mis canciones'}
                    data-saved={isSaved || undefined}
                    onClick={() => saveItemToLibrary(item)}
                  >
                    {isSaved ? <Check size={15} /> : <Plus size={15} />}
                  </button>
                  <button
                    type="button"
                    className="west-yt-action-btn"
                    aria-label={`Abrir ${titleText} en YouTube Music`}
                    title="Abrir en YouTube Music"
                    onClick={() => void openExternal(`https://music.youtube.com/watch?v=${item.id}`)}
                  >
                    <ExternalLink size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {next && canSyncPersonal && (!showingExplore || search.trim()) && (
        <button className="btn-secondary west-yt-more" type="button" disabled={loading} onClick={() => setPage(next)}>
          {loading ? 'Cargando…' : 'Cargar más'}
        </button>
      )}
    </section>
  );
}
