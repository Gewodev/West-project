import { useCallback, useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { catalogFetch } from './musicNetwork';

export type SpotifyLinkKind = 'track' | 'playlist' | 'album' | 'artist' | 'episode' | 'show';

export interface SavedSpotifyLink {
  id: string;
  kind: SpotifyLinkKind;
  spotifyId: string;
  url: string;
  embedUrl: string;
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
  addedAt: number;
}

const STORAGE_KEY = 'west_spotify_links_v1';
export const SPOTIFY_LINKS_EVENT = 'west-spotify-links-updated';

export interface ParsedSpotifyLink {
  kind: SpotifyLinkKind;
  spotifyId: string;
  url: string;
  embedUrl: string;
}

const VALID_KINDS = new Set<SpotifyLinkKind>([
  'track',
  'playlist',
  'album',
  'artist',
  'episode',
  'show',
]);

export function spotifyEmbedUrl(kind: SpotifyLinkKind, spotifyId: string): string {
  return `https://open.spotify.com/embed/${kind}/${encodeURIComponent(spotifyId)}?utm_source=generator&theme=0`;
}

export function parseSpotifyLink(rawInput: string): ParsedSpotifyLink | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  const uriMatch = trimmed.match(/^spotify:(track|playlist|album|artist|episode|show):([A-Za-z0-9]{22})$/i);
  if (uriMatch) {
    const kind = uriMatch[1].toLowerCase() as SpotifyLinkKind;
    const spotifyId = uriMatch[2];
    return {
      kind,
      spotifyId,
      url: `https://open.spotify.com/${kind}/${spotifyId}`,
      embedUrl: spotifyEmbedUrl(kind, spotifyId),
    };
  }

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'open.spotify.com' || parsed.username || parsed.password || parsed.port) {
      return null;
    }
    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleaned = segments[0]?.toLowerCase().startsWith('intl-') ? segments.slice(1) : segments;
    if (cleaned.length < 2) return null;
    const kindCandidate = cleaned[0].toLowerCase() as SpotifyLinkKind;
    const spotifyId = cleaned[1].split('?')[0];
    if (!VALID_KINDS.has(kindCandidate) || !/^[A-Za-z0-9]{22}$/.test(spotifyId)) {
      return null;
    }
    return {
      kind: kindCandidate,
      spotifyId,
      url: `https://open.spotify.com/${kindCandidate}/${spotifyId}`,
      embedUrl: spotifyEmbedUrl(kindCandidate, spotifyId),
    };
  } catch {
    return null;
  }
}

export async function openSpotifyResource(input: string): Promise<void> {
  const resource = parseSpotifyLink(input);
  if (!resource) throw new Error('El enlace de Spotify no es válido.');
  if (!isTauri()) {
    window.open(resource.url, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    await openUrl(`spotify:${resource.kind}:${resource.spotifyId}`);
  } catch {
    await openUrl(resource.url);
  }
}

export function loadSpotifyLinks(): SavedSpotifyLink[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSpotifyLink =>
        Boolean(item && typeof item.id === 'string' && typeof item.spotifyId === 'string' && typeof item.url === 'string')
    );
  } catch {
    return [];
  }
}

function persistSpotifyLinks(items: SavedSpotifyLink[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(SPOTIFY_LINKS_EVENT));
  } catch {
    // Ignore storage quota errors.
  }
}

function kindLabelEs(kind: SpotifyLinkKind): string {
  switch (kind) {
    case 'track':
      return 'Canción de Spotify';
    case 'playlist':
      return 'Playlist de Spotify';
    case 'album':
      return 'Álbum de Spotify';
    case 'artist':
      return 'Artista en Spotify';
    case 'episode':
      return 'Episodio en Spotify';
    case 'show':
      return 'Podcast en Spotify';
  }
}

function splitOembedTitle(rawTitle: string, kind: SpotifyLinkKind, fallbackSubtitle: string) {
  const clean = String(rawTitle || '').trim();
  if (!clean) {
    return { title: `${kindLabelEs(kind)}`, subtitle: fallbackSubtitle };
  }
  const byMatch = clean.match(/^(.+?)\s*-\s*song and lyrics by\s+(.+)$/i);
  if (byMatch) {
    return { title: byMatch[1].trim(), subtitle: byMatch[2].trim() };
  }
  const dashIdx = clean.indexOf(' - ');
  if (dashIdx > 0 && kind === 'track') {
    return {
      title: clean.slice(0, dashIdx).trim(),
      subtitle: clean.slice(dashIdx + 3).trim() || fallbackSubtitle,
    };
  }
  return { title: clean, subtitle: fallbackSubtitle };
}

export async function addSpotifyLinkByUrl(rawInput: string): Promise<SavedSpotifyLink> {
  const parsed = parseSpotifyLink(rawInput);
  if (!parsed) {
    throw new Error('Pega un enlace válido de Spotify (canción, álbum, playlist o artista).');
  }

  let title = `${kindLabelEs(parsed.kind)} (${parsed.spotifyId.slice(0, 6)})`;
  let subtitle = kindLabelEs(parsed.kind);
  let thumbnailUrl: string | undefined;

  try {
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.url)}`;
    const res = await catalogFetch(oembedUrl, { method: 'GET' });
    if (res.ok) {
      const json = (await res.json()) as {
        title?: string;
        thumbnail_url?: string;
        provider_name?: string;
        author_name?: string;
      };
      if (typeof json.thumbnail_url === 'string' && json.thumbnail_url.startsWith('http')) {
        thumbnailUrl = json.thumbnail_url;
      }
      const author = typeof json.author_name === 'string' ? json.author_name.trim() : '';
      const split = splitOembedTitle(json.title || '', parsed.kind, author || kindLabelEs(parsed.kind));
      title = split.title;
      subtitle = split.subtitle;
    }
  } catch {
    // Offline or oEmbed timeout: keep the normalized Spotify link and embed URL cleanly.
  }

  const nextItem: SavedSpotifyLink = {
    id: `${parsed.kind}:${parsed.spotifyId}`,
    kind: parsed.kind,
    spotifyId: parsed.spotifyId,
    url: parsed.url,
    embedUrl: parsed.embedUrl,
    title,
    subtitle,
    thumbnailUrl,
    addedAt: Date.now(),
  };

  const current = loadSpotifyLinks().filter((entry) => entry.id !== nextItem.id);
  persistSpotifyLinks([nextItem, ...current].slice(0, 60));
  return nextItem;
}

export function removeSpotifyLink(id: string): void {
  const next = loadSpotifyLinks().filter((entry) => entry.id !== id);
  persistSpotifyLinks(next);
}

export function useSpotifyLinks() {
  const [links, setLinks] = useState<SavedSpotifyLink[]>(() => loadSpotifyLinks());

  const reload = useCallback(() => {
    setLinks(loadSpotifyLinks());
  }, []);

  useEffect(() => {
    const handler = () => reload();
    window.addEventListener(SPOTIFY_LINKS_EVENT, handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener(SPOTIFY_LINKS_EVENT, handler);
      window.removeEventListener('storage', handler);
    };
  }, [reload]);

  return {
    links,
    addLink: addSpotifyLinkByUrl,
    removeLink: removeSpotifyLink,
    reload,
  };
}
