import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Music, Pencil, ListPlus, ListMusic, Image, Trash2, ArrowLeft, Sparkles, ImagePlus, Loader2 } from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import MusicPlaylistPicker from './MusicPlaylistPicker';
import SongArtwork from './SongArtwork';
import { isJunkUploaderArtist, isUnknownArtist, enrichTrackMetadata, splitArtistTitle } from '../../lib/trackMetadataEnrich';
import toast from 'react-hot-toast';

export default function MusicTrackDialog({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const a = useAppSlice([
    'tracks',
    'updateTrack',
    'deleteTrack',
    'addToUpNext',
    // single up-next handled via addToUpNext
    'setCoverModalTrackId',
  ]);
  const track = a.tracks.find(t => t.id === trackId);
  const [mode, setMode] = useState<'menu' | 'edit' | 'lists'>('menu');
  const [title, setTitle] = useState(track?.title || '');
  const [artist, setArtist] = useState(track?.artist || '');
  const [draftCoverImage, setDraftCoverImage] = useState<string | undefined>(track?.coverImage);
  const [draftCoverUrl, setDraftCoverUrl] = useState<string | undefined>(track?.coverUrl);
  const [coverChanged, setCoverChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [remove, setRemove] = useState(false);
  const dialog = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useDialogFocus(dialog, true, () => {
    if (!busy && !detecting) onClose();
  });

  useEffect(() => {
    if (!track) onClose();
  }, [track?.id]);

  useLayoutEffect(() => {
    if (mode === 'edit') input.current?.focus();
  }, [mode]);

  if (!track) return null;
  const artwork = mode === 'edit' && coverChanged ? { ...track, coverImage: draftCoverImage, coverUrl: draftCoverUrl } : track;

  const handlePickCover = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5_000_000) {
      toast.error('Elige una imagen de hasta 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraftCoverImage(reader.result);
        setCoverChanged(true);
      }
    };
    reader.onerror = () => toast.error('No se pudo leer la imagen.');
    reader.readAsDataURL(file);
  };

  const handleAutoDetect = async () => {
    const rawTitle = title.trim() || track.title;
    if (!rawTitle || detecting) return;
    let queryTitle = rawTitle;
    let queryArtist = artist.trim();
    if (!queryArtist || isUnknownArtist(queryArtist) || isJunkUploaderArtist(queryArtist)) {
      const split = splitArtistTitle(rawTitle);
      if (split.title && split.artist) {
        queryTitle = split.title;
        queryArtist = split.artist;
      }
    }
    setDetecting(true);
    try {
      const { patch, official } = await enrichTrackMetadata(
        { ...track, title: queryTitle, artist: queryArtist, coverSource: undefined },
        { preferOnlineTitle: true, deepNormalize: true }
      );
      const nextTitle = patch.title || queryTitle;
      const nextArtist = patch.artist || queryArtist;
      if (!official && !patch.title && !patch.artist && !patch.coverUrl) {
        toast('No se encontró la grabación original de esta canción.');
        return;
      }
      setTitle(nextTitle);
      setArtist(nextArtist);
      if (patch.coverUrl) {
        setDraftCoverImage(patch.coverImage);
        setDraftCoverUrl(patch.coverUrl);
        setCoverChanged(true);
      }
      toast.success(`${nextTitle}, de ${nextArtist}`);
    } catch {
      toast.error('No se pudo consultar el catálogo en línea.');
    } finally {
      setDetecting(false);
    }
  };

  return createPortal(
    <div
      className="desktop-edit-backdrop"
      onPointerDown={e => {
        if (e.target === e.currentTarget && !busy && !detecting) onClose();
      }}
    >
      <form
        ref={dialog}
        className="music-song-dialog music-track-actions"
        role="dialog"
        aria-modal="true"
        aria-label="Opciones de canción"
        aria-busy={busy || detecting}
        onSubmit={async e => {
          e.preventDefault();
          if (mode !== 'edit' || busy || detecting || !title.trim()) return;
          setBusy(true);
          try {
            const patch: Partial<typeof track> = {
              title: title.trim(),
              artist: artist.trim() || 'Artista desconocido',
            };
            if (coverChanged) {
              patch.coverImage = draftCoverImage;
              patch.coverUrl = draftCoverUrl;
              patch.coverSource = 'manual';
            }
            await a.updateTrack(trackId, patch, false);
            toast.success('Canción actualizada');
            onClose();
          } catch {
            toast.error('No se pudieron guardar los cambios.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <div>
            {mode !== 'menu' && (
              <button
                type="button"
                aria-label="Volver a opciones de canción"
                disabled={busy || detecting}
                onClick={() => {
                  setMode('menu');
                  setRemove(false);
                }}
              >
                <ArrowLeft size={17} />
              </button>
            )}
            <h2>
              {mode === 'edit' ? 'Editar canción' : mode === 'lists' ? 'Añadir a una lista' : 'Opciones de canción'}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy || detecting}
            aria-label="Cerrar opciones de canción"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        {mode !== 'edit' && (
          <div className="music-action-identity">
            <SongArtwork track={track} size={46} eager />
            <div>
              <strong>{track.title}</strong>
              <span>{track.artist || 'Artista desconocido'}</span>
            </div>
          </div>
        )}

        {mode === 'menu' ? (
          <>
            <div className="music-action-list">
              <button type="button" onClick={() => setMode('edit')}>
                <Pencil size={17} />
                <span>Editar canción y portada</span>
              </button>
              <button type="button" onClick={() => setMode('lists')}>
                <ListPlus size={17} />
                <span>Añadir a una lista</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  a.addToUpNext(trackId);
                  toast.success('Añadida a Siguiente en cola');
                  onClose();
                }}
              >
                <ListMusic size={17} />
                <span>A continuación</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  a.setCoverModalTrackId(trackId);
                }}
              >
                <Image size={17} />
                <span>Ver portada grande</span>
              </button>
            </div>
            {remove ? (
              <div className="music-inline-confirm">
                <span>¿Eliminar esta canción de la biblioteca?</span>
                <div>
                  <button type="button" className="btn-secondary" disabled={busy || detecting} onClick={() => setRemove(false)}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy || detecting}
                    onClick={async () => {
                      if (busy || detecting) return;
                      setBusy(true);
                      try {
                        const deleted = await a.deleteTrack(trackId);
                        if (deleted) toast.success('Canción eliminada');
                        onClose();
                      } catch {
                        toast.error('No se pudo eliminar la canción.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {busy ? 'Eliminando…' : 'Eliminar canción'}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="music-delete-song" onClick={() => setRemove(true)}>
                <Trash2 size={16} />
                Eliminar canción
              </button>
            )}
          </>
        ) : mode === 'edit' ? (
          <div className="music-edit-song-form">
            <div className="music-edit-cover-row">
              <button
                type="button"
                className="music-edit-cover-picker"
                onClick={() => fileRef.current?.click()}
                disabled={busy || detecting}
                title="Cambiar portada desde imagen"
              >
                <SongArtwork track={artwork} size="fill" eager />
                <span className="music-edit-cover-overlay">
                  <ImagePlus size={16} />
                </span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={e => handlePickCover(e.target.files?.[0])}
              />
              <div className="music-edit-cover-actions">
                <button
                  type="button"
                  className="btn-secondary music-detect-meta-btn"
                  disabled={busy || detecting}
                  onClick={() => void handleAutoDetect()}
                >
                  {detecting ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                  <span>{detecting ? 'Buscando metadatos…' : 'Detectar artista y portada'}</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy || detecting}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus size={14} />
                  <span>Elegir imagen</span>
                </button>
              </div>
            </div>
            <label>
              Título
              <input
                ref={input}
                aria-label="Título de canción"
                value={title}
                onChange={e => setTitle(e.target.value)}
                maxLength={300}
                disabled={busy || detecting}
              />
            </label>
            <label>
              Artista
              <input
                aria-label="Artista de canción"
                value={artist}
                onChange={e => setArtist(e.target.value)}
                maxLength={200}
                placeholder="Nombre del artista"
                disabled={busy || detecting}
              />
            </label>
            <footer>
              <button type="button" className="btn-secondary" disabled={busy || detecting} onClick={onClose}>
                Cancelar
              </button>
              <button className="btn-primary" disabled={busy || detecting || !title.trim()}>
                {busy ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </footer>
          </div>
        ) : (
          <MusicPlaylistPicker trackId={trackId} resolveTrack={() => trackId} onClose={onClose} />
        )}
      </form>
    </div>,
    document.body
  );
}
