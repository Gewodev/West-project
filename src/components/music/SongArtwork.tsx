import { type CSSProperties, type ReactNode, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Music } from 'lucide-react';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { extractYouTubeId } from '../../lib/ytEngine';
import { getCachedOfficialArtwork, isOfficialSquareCoverUrl } from '../../lib/trackMetadataEnrich';
import { useCatalogSongArtwork } from '../../hooks/useCatalogSongArtwork';

type ArtworkTrack = {
  title: string;
  artist?: string;
  duration?: number;
  coverImage?: string;
  coverUrl?: string;
  coverSource?: string;
  catalogId?: string;
  source?: string;
  url?: string;
};

const MAX_DECODED_URLS = 600;
const decodedArtworkUrls = new Set<string>();
const preloadInFlight = new Map<string, Promise<boolean>>();

const COVER_IMG_STYLE: CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  objectPosition: 'center',
  display: 'block',
};

function rememberDecodedUrl(url: string) {
  if (!url || decodedArtworkUrls.has(url)) return;
  if (decodedArtworkUrls.size >= MAX_DECODED_URLS) {
    const first = decodedArtworkUrls.values().next().value;
    if (first !== undefined) decodedArtworkUrls.delete(first);
  }
  decodedArtworkUrls.add(url);
}

function isImmediateArtworkUrl(url: string): boolean {
  return /^(?:data:|blob:|asset:|https?:\/\/(?:asset\.localhost|127\.0\.0\.1))/i.test(url) || decodedArtworkUrls.has(url);
}

function preloadCoverUrl(url: string, rejectTinyYt = false): Promise<boolean> {
  if (!url) return Promise.resolve(false);
  if (isImmediateArtworkUrl(url)) return Promise.resolve(true);
  const key = `${rejectTinyYt ? '1' : '0'}:${url}`;
  const pending = preloadInFlight.get(key);
  if (pending) return pending;

  const task = new Promise<boolean>((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      if (ok) rememberDecodedUrl(url);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), 10000);
    img.onload = () => {
      window.clearTimeout(timer);
      if (rejectTinyYt && /i\.ytimg\.com/i.test(url) && img.naturalWidth <= 120 && img.naturalHeight <= 90) {
        finish(false);
        return;
      }
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true), () => finish(img.naturalWidth > 0));
      } else {
        finish(img.naturalWidth > 0);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(false);
    };
    img.src = url;
  }).finally(() => {
    preloadInFlight.delete(key);
  });
  preloadInFlight.set(key, task);
  return task;
}

export function SmoothArtworkImage({
  sources,
  fallback,
  className,
  style,
  eager = false,
  rejectTinyYt = false,
  onSourceError,
  host,
}: {
  sources: string[];
  fallback: ReactNode;
  className?: string;
  style?: CSSProperties;
  eager?: boolean;
  rejectTinyYt?: boolean;
  onSourceError?: (url: string) => void;
  host?: React.RefObject<HTMLSpanElement | null>;
}) {
  const sourcesKey = sources.filter(Boolean).join('\n');
  const stableSources = useMemo(
    () => (sourcesKey ? sourcesKey.split('\n') : []),
    [sourcesKey]
  );

  const [failedVersion, setFailedVersion] = useState(0);
  const failedRef = useRef(new Set<string>());
  const markFailed = (url: string) => {
    if (!url || failedRef.current.has(url)) return;
    failedRef.current.add(url);
    setFailedVersion(v => v + 1);
    onSourceError?.(url);
  };

  const targetSrc = useMemo(() => {
    for (const candidate of stableSources) {
      if (candidate && !failedRef.current.has(candidate)) return candidate;
    }
    return '';
  }, [stableSources, failedVersion]);

  const [activeSrc, setActiveSrc] = useState<string>(() =>
    targetSrc && (!rejectTinyYt || !/i\.ytimg\.com/i.test(targetSrc) || isImmediateArtworkUrl(targetSrc))
      ? targetSrc
      : ''
  );
  const [incomingSrc, setIncomingSrc] = useState<string>('');
  const [incomingVisible, setIncomingVisible] = useState(false);
  const displayedSrc = stableSources.includes(activeSrc) && !failedRef.current.has(activeSrc) ? activeSrc : '';

  useEffect(() => {
    if (!targetSrc) {
      setActiveSrc('');
      setIncomingSrc('');
      setIncomingVisible(false);
      return;
    }
    if (targetSrc === activeSrc) {
      setIncomingSrc('');
      setIncomingVisible(false);
      return;
    }
    if (!displayedSrc || isImmediateArtworkUrl(targetSrc)) {
      setActiveSrc(targetSrc);
      setIncomingSrc('');
      setIncomingVisible(false);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let commitTimer = 0;
    void preloadCoverUrl(targetSrc, rejectTinyYt).then((ok) => {
      if (cancelled) return;
      if (!ok) {
        markFailed(targetSrc);
        return;
      }
      setIncomingSrc(targetSrc);
      setIncomingVisible(false);
      rafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        setIncomingVisible(true);
        commitTimer = window.setTimeout(() => {
          if (cancelled) return;
          setActiveSrc(targetSrc);
          setIncomingSrc('');
          setIncomingVisible(false);
        }, 190);
      });
    });

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (commitTimer) window.clearTimeout(commitTimer);
    };
  }, [targetSrc, activeSrc, displayedSrc, rejectTinyYt]);

  return (
    <span
      ref={host}
      className={className}
      aria-hidden="true"
      style={{
        position: 'relative',
        display: 'grid',
        placeItems: 'center',
        overflow: 'hidden',
        width: '100%',
        height: '100%',
        ...style,
      }}
    >
      {displayedSrc ? (
        <img
          src={activeSrc}
          alt=""
          referrerPolicy="no-referrer"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          style={COVER_IMG_STYLE}
          onError={() => markFailed(activeSrc)}
          onLoad={e => {
            rememberDecodedUrl(activeSrc);
            if (
              rejectTinyYt &&
              /i\.ytimg\.com/i.test(activeSrc) &&
              e.currentTarget.naturalWidth <= 120 &&
              e.currentTarget.naturalHeight <= 90
            ) {
              markFailed(activeSrc);
            }
          }}
        />
      ) : (
        fallback
      )}
      {incomingSrc && incomingSrc !== activeSrc && stableSources.includes(incomingSrc) && (
        <img
          src={incomingSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          decoding="async"
          style={{
            ...COVER_IMG_STYLE,
            position: 'absolute',
            inset: 0,
            opacity: incomingVisible ? 1 : 0,
            transition: 'opacity 180ms ease-out',
            pointerEvents: 'none',
          }}
        />
      )}
    </span>
  );
}

/** Metadata first, cached official square art when available, then video thumbnail. Never flashes on upgrade. */
const SongArtwork = memo(function SongArtwork({
  track,
  size = 50,
  className,
  eager = false,
}: {
  track: ArtworkTrack;
  size?: number | 'fill';
  className?: string;
  eager?: boolean;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const manualOrLocal = Boolean(track.coverImage || track.coverSource === 'manual');
  const needsOfficialLookup = track.source === 'youtube' && !manualOrLocal;
  const verified = useCatalogSongArtwork({
    title: track.title,
    artist: track.artist,
    duration: track.duration,
    cover: needsOfficialLookup ? track.coverUrl : undefined,
    youtube: needsOfficialLookup,
  }, host);
  const cachedOfficial = useMemo(() => {
    if (manualOrLocal || isOfficialSquareCoverUrl(track.coverUrl)) return '';
    return getCachedOfficialArtwork(track.title, track.artist, track.duration, track.url) || '';
  }, [manualOrLocal, track.coverUrl, track.title, track.artist, track.duration, track.url]);

  const sources = useMemo(() => {
    const id = extractYouTubeId(track.url || '') || (track.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4) : '') || '';
    const video = track.source === 'youtube' && /^[\w-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined;
    return [
      ...new Set(
        [track.coverImage, verified.cover, cachedOfficial, track.coverUrl, video]
          .filter((v): v is string => !!v)
          .map(v => (isTauri() && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(v) ? convertFileSrc(v) : v))
      ),
    ];
  }, [track.coverImage, verified.cover, cachedOfficial, track.coverUrl, track.catalogId, track.source, track.url]);

  const dimension = size === 'fill' ? '100%' : size;
  const fallback = <Music size={size === 'fill' ? 26 : Math.max(18, size * 0.44)} strokeWidth={1.2} />;

  return (
    <SmoothArtworkImage
      host={host}
      sources={sources}
      onSourceError={needsOfficialLookup ? verified.markFailed : undefined}
      fallback={fallback}
      className={['song-artwork', className].filter(Boolean).join(' ')}
      style={{ width: dimension, height: dimension, flexShrink: 0 }}
      eager={eager}
      rejectTinyYt={track.source === 'youtube'}
    />
  );
});

export default SongArtwork;
