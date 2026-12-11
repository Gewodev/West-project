import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Search, X, Flag } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppSlice } from '../../store/AppContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { resolveOfficialArtwork } from '../../lib/trackMetadataEnrich';
import { openQuickReport } from '../../lib/quickReport';
import SongArtwork from './SongArtwork';

export default function TrackArtworkDialog() {
  const { coverModalTrackId, setCoverModalTrackId, tracks, updateTrack, settings } = useAppSlice([
    'coverModalTrackId', 'setCoverModalTrackId', 'tracks', 'updateTrack', 'settings',
  ]);
  const track = tracks.find(item => item.id === coverModalTrackId);
  const dialog = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const lookup = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => setCoverModalTrackId(null);
  useDialogFocus(dialog, !!track, close);

  useEffect(() => {
    setBusy(false);
    return () => lookup.current?.abort();
  }, [coverModalTrackId]);

  if (!track) return null;

  const search = async () => {
    if (lookup.current && !lookup.current.signal.aborted) return;
    const request = new AbortController();
    lookup.current = request;
    setBusy(true);
    try {
      const cover = await resolveOfficialArtwork(track.title, track.artist, track.duration, request.signal, track.url, {
        bypassCache: true,
        coverHint: track.coverUrl,
      });
      if (request.signal.aborted) return;
      if (!cover) {
        toast.error('No encontramos una portada para esta grabación.');
        return;
      }
      await updateTrack(track.id, { coverImage: undefined, coverUrl: cover, coverSource: 'manual' }, true);
      if (!request.signal.aborted) toast.success('Portada actualizada');
    } finally {
      if (lookup.current === request) {
        lookup.current = null;
        if (!request.signal.aborted) setBusy(false);
      }
    }
  };

  return createPortal(
    <div className="desktop-edit-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) close(); }}>
      <div ref={dialog} className="track-artwork-dialog" role="dialog" aria-modal="true" aria-label="Portada de canción" aria-busy={busy}>
        <header><h2>{track.title}</h2><button type="button" aria-label="Cerrar portada" onClick={close}><X size={18} /></button></header>
        <div className="track-artwork-preview"><SongArtwork track={track} size="fill" eager /></div>
        <p>{track.artist}</p>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async event => {
          const image = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!image) return;
          if (image.size > 5_000_000) { toast.error('Elige una imagen de hasta 5 MB.'); return; }
          const reader = new FileReader();
          setBusy(true);
          reader.onload = async () => {
            try {
              if (typeof reader.result !== 'string') return;
              await updateTrack(track.id, { coverImage: reader.result, coverUrl: undefined, coverSource: 'manual' }, true);
              toast.success('Portada actualizada');
            } catch {
              toast.error('No se pudo cambiar la portada.');
            } finally { setBusy(false); }
          };
          reader.onerror = () => { setBusy(false); toast.error('No se pudo leer la imagen.'); };
          reader.readAsDataURL(image);
        }} />
        <footer>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => file.current?.click()}><ImagePlus size={15} /> Elegir imagen</button>
          <button type="button" className="btn-secondary" disabled={busy || settings.musicOffline} onClick={() => void search()}><Search size={15} /> {busy ? 'Actualizando…' : 'Buscar portada'}</button>
          <button type="button" className="btn-primary" onClick={close}>Listo</button>
        </footer>
        <button
          type="button"
          className="track-artwork-suggest-btn"
          disabled={busy}
          onClick={() => {
            const info = {
              title: track.title,
              artist: track.artist || 'Artista desconocido',
              source: track.source,
              coverUrl: track.coverUrl || 'sin portada',
            };
            close();
            requestAnimationFrame(() => {
              void openQuickReport({
                kind: 'suggestion',
                area: 'Música',
                title: 'Sugerir portada',
                summary: `Portada para "${info.title}" — ${info.artist}`,
                detail: `La portada de "${info.title}" (${info.artist}) no cambia o no coincide con la oficial.`,
                metadata: {
                  Canción: info.title,
                  Artista: info.artist,
                  Fuente: info.source,
                  Portada: info.coverUrl.slice(0, 140),
                },
              });
            });
          }}
        >
          <Flag size={12} />
          <span>¿No cambia o no es la oficial? Sugerir portada</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
