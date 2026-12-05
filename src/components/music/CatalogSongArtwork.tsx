import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Music } from 'lucide-react';
import { getCachedOfficialArtwork, isOfficialSquareCoverUrl, resolveOfficialArtwork } from '../../lib/trackMetadataEnrich';
import { SmoothArtworkImage } from './SongArtwork';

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
  if (lookupsRunning < 2) run();
  else waiting.push(run);
}

export default memo(function CatalogSongArtwork({ title, artist, duration, cover, youtube, size = 24 }: {
  title: string;
  artist: string;
  duration?: number;
  cover?: string;
  youtube: boolean;
  size?: number;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const [resolved, setResolved] = useState<{ key: string; url: string }>();
  const [failed, setFailed] = useState<string[]>([]);
  const markFailed = useCallback((url: string) => setFailed(previous => [...previous, url]), []);
  const catalogCover = (!youtube || isOfficialSquareCoverUrl(cover)) && cover && !failed.includes(cover) ? cover : undefined;
  const key = `${title}\n${artist}\n${duration ?? ''}`;
  const resolvedCover = resolved?.key === key ? resolved.url : getCachedOfficialArtwork(title, artist, duration);
  const cached = catalogCover || (resolvedCover && !failed.includes(resolvedCover) ? resolvedCover : undefined);

  useEffect(() => {
    if (!youtube || cached || !artist || !host.current || (resolvedCover && failed.includes(resolvedCover))) return;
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
  }, [artist, cached, duration, failed, key, resolvedCover, title, youtube]);

  return <span ref={host} className="catalog-song-artwork" style={{ display: 'block', width: '100%', height: '100%' }}>
    <SmoothArtworkImage sources={cached ? [cached] : []} onSourceError={markFailed} fallback={<Music size={size} strokeWidth={1.3} />} />
  </span>;
});
