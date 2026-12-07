import { memo, useRef } from 'react';
import { Music } from 'lucide-react';
import { useCatalogSongArtwork, type CatalogArtwork } from '../../hooks/useCatalogSongArtwork';
import { SmoothArtworkImage } from './SongArtwork';

export default memo(function CatalogSongArtwork({ size = 24, ...metadata }: CatalogArtwork & { size?: number }) {
  const host = useRef<HTMLSpanElement>(null);
  const { cover, isYtPreview, markFailed } = useCatalogSongArtwork(metadata, host);

  return <span ref={host} className="catalog-song-artwork" data-yt-preview={isYtPreview ? 'true' : undefined} style={{ display: 'block', width: '100%', height: '100%' }}>
    <SmoothArtworkImage sources={cover ? [cover] : []} onSourceError={markFailed} fallback={<Music size={size} strokeWidth={1.3} />} />
  </span>;
});
