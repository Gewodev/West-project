import { useCallback, useEffect, useState, type RefObject } from 'react';
import { getCachedOfficialArtwork, isOfficialSquareCoverUrl, resolveOfficialArtwork } from '../lib/trackMetadataEnrich';
import { getPerformanceTier } from '../lib/performanceProfile';

let lookupsRunning = 0;
const waiting: Array<() => void> = [];

function queueArtworkLookup(lookup: () => Promise<void>) {
  const run = () => {
    lookupsRunning++;
    void lookup().finally(() => {
      lookupsRunning--;
      waiting.shift()?.();
    });
  };
  const limit = getPerformanceTier() === 'fluid' ? 2 : 4;
  if (lookupsRunning < limit) run();
  else waiting.push(run);
}

export type CatalogArtwork = {
  title: string;
  artist?: string;
  duration?: number;
  cover?: string;
  youtube: boolean;
};

export function useCatalogSongArtwork({ title, artist, duration, cover, youtube }: CatalogArtwork, host: RefObject<HTMLSpanElement | null>) {
  const [resolved, setResolved] = useState<{ key: string; url: string }>();
  const [failed, setFailed] = useState<string[]>([]);
  const markFailed = useCallback((url: string) => setFailed(previous => (previous.includes(url) ? previous : [...previous, url])), []);
  // Album art published with the song is already the right cover; only video stills need a better one.
  const verifiedProviderArt = isOfficialSquareCoverUrl(cover);
  const catalogFallback = cover && !failed.includes(cover) ? cover : undefined;
  const key = `${title}\n${artist}\n${duration ?? ''}`;
  const resolvedCover = youtube && !verifiedProviderArt ? (resolved?.key === key ? resolved.url : getCachedOfficialArtwork(title, artist, duration)) : null;
  const cleanResolved = resolvedCover && !failed.includes(resolvedCover) ? resolvedCover : undefined;
  const shouldLookup = youtube && !verifiedProviderArt && !cleanResolved;
  // The released cover when it is known; meanwhile the still, so the slot is never blank.
  const preferredCover = cleanResolved || catalogFallback;
  const isYtPreview = Boolean(preferredCover && /i\.ytimg\.com|img\.youtube\.com/i.test(preferredCover));

  useEffect(() => {
    if (!shouldLookup || !navigator.onLine || !artist || !host.current || (resolvedCover && failed.includes(resolvedCover))) return;
    const controller = new AbortController();
    const lookup = () => queueArtworkLookup(async () => {
      if (controller.signal.aborted) return;
      const url = await resolveOfficialArtwork(title, artist, duration, controller.signal).catch(() => null);
      if (url && !controller.signal.aborted) setResolved({ key, url });
    });
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer?.disconnect();
      lookup();
    }, { rootMargin: '120px' }) : undefined;
    if (observer) observer.observe(host.current);
    else lookup();
    return () => { controller.abort(); observer?.disconnect(); };
  }, [artist, duration, failed, host, key, resolvedCover, shouldLookup, title]);
  return { cover: preferredCover, isYtPreview, markFailed };
}
