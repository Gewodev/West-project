import MusicIdentityImage from './MusicIdentityImage';
import { markQueueManual } from '../../lib/queueResume';
import { useLayoutEffect, useRef, useState, useMemo } from 'react';
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  pointerWithin,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  arrayMove,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import MusicNowPlayingCard from './MusicNowPlayingCard';
import { AlignLeft, Shuffle, X } from 'lucide-react';
import { useAppSlice, type Track } from '../../store/AppContext';
import { useMusicTransport } from '../../lib/musicTransport';
import LyricsPanel from './LyricsPanel';

function QueueEnd({ active, id = 'queue-end' }: { active: boolean; id?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className="queue-drop-end"
      data-active={active}
      data-over={isOver}
      aria-label="Final de la cola visible"
    />
  );
}

function QueueRow({
  track,
  onPlay,
  onRemove,
  onMove,
}: {
  track: Track;
  onPlay: () => void;
  onRemove: () => void;
  onMove: (direction: number) => void;
}) {
  const sort = useSortable({ id: track.id });
  return (
    <article
      ref={sort.setNodeRef}
      className="queue-sortable-row"
      data-track-id={track.id}
      data-dragging={sort.isDragging}
      style={{ transform: CSS.Transform.toString(sort.transform), transition: sort.transition }}
    >
      <button
        className="queue-drag-handle"
        {...sort.attributes}
        {...sort.listeners}
        aria-label={'Reordenar ' + track.title}
        title="Reordenar"
        onKeyDown={event => {
          if (event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault();
            onMove(event.key === 'ArrowUp' ? -1 : 1);
          } else sort.listeners?.onKeyDown?.(event);
        }}
      >
        <span className="queue-track-art">
          <MusicIdentityImage src={track.coverImage || track.coverUrl} name={track.title} kind="song" />
        </span>
      </button>
      <button className="queue-track-play" aria-label={'Reproducir siguiente: ' + track.title} onClick={onPlay}>
        <span>
          <strong>{track.title}</strong>
          <small>{track.artist}</small>
        </span>
      </button>
      <button className="queue-remove" aria-label={'Quitar ' + track.title + ' de la cola'} onClick={onRemove}>
        <X size={14} />
      </button>
    </article>
  );
}

export default function MusicQueuePanel({ suspended = false }: { suspended?: boolean }) {
  const a = useAppSlice([
    'tracks',
    'currentTrackId',
    'playTrack',
    'musicQueue',
    'setMusicQueue',
    'queueSource',
    'setQueueSource',
    'shuffleMode',
    'updateTrack',
  ]);
  const transport = useMusicTransport();
  const track = a.tracks.find(t => t.id === a.currentTrackId);
  const root = useRef<HTMLDivElement>(null);
  const [draggingContext, setDraggingContext] = useState(false);
  const [draggingUpNext, setDraggingUpNext] = useState(false);

  const upNext = transport.upNext;
  const upcoming = transport.contextUpcoming;
  const byId = useMemo(() => new Map(a.tracks.map(t => [t.id, t])), [a.tracks]);
  const visibleUpNext = upNext.slice(0, 8);
  const visibleContext = upcoming.slice(0, 6);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const moveContext = (id: string, target: number) => {
    const from = upcoming.indexOf(id);
    if (from < 0 || target < 0 || target >= upcoming.length || from === target) return;
    a.setMusicQueue(arrayMove(upcoming, from, target));
    markQueueManual();
  };

  const removeContext = (id: string) => {
    a.setMusicQueue(upcoming.filter(value => value !== id));
    a.setQueueSource({
      name: a.queueSource?.name || 'Tu biblioteca',
      pool: (a.queueSource?.pool || a.tracks.filter(t => t.librarySaved !== false).map(t => t.id)).filter(
        value => value !== id
      ),
    });
    markQueueManual();
  };

  const moveUpNext = (id: string, target: number) => {
    const from = upNext.indexOf(id);
    if (from < 0 || target < 0 || target >= upNext.length || from === target) return;
    transport.reorderUpNext(arrayMove(upNext, from, target));
  };

  useLayoutEffect(() => {
    const el = root.current;
    const panel = el?.parentElement;
    if (!el || !panel) return;
    let frame = 0;
    const player = document.querySelector<HTMLElement>('.integrated-player');
    const widget = el.querySelector<HTMLElement>('.music-current-widget');
    const measure = () => {
      const lyrics = el.querySelector<HTMLElement>('.quiet-inspector-lyrics');
      let bottom = window.innerHeight - 14;
      if (player?.dataset.expanded === 'true') bottom = Math.min(bottom, player.getBoundingClientRect().top - 10);
      const panelTop = panel.getBoundingClientRect().top;
      const stacked = panel.clientWidth > (panel.parentElement?.clientWidth || Infinity) * 0.8;
      if (stacked) bottom = Math.min(bottom, panelTop + Math.max(480, Math.min(700, window.innerHeight * 0.8)));
      else if (panel.parentElement) bottom = Math.min(bottom, panel.parentElement.getBoundingClientRect().bottom);
      const panelHeight = stacked ? Math.max(240, bottom - panelTop) : Math.max(0, bottom - panelTop);
      panel.style.setProperty('--inspector-height', panelHeight + 'px');
      panel.style.maxHeight = panelHeight + 'px';
      if (lyrics) {
        const height = Math.max(80, Math.min(520, bottom - lyrics.getBoundingClientRect().top - panel.scrollTop - 8));
        el.style.setProperty('--lyrics-visible-height', height + 'px');
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(schedule);
    if (widget) observer.observe(widget);
    if (panel.parentElement) observer.observe(panel.parentElement);
    if (player) observer.observe(player);
    const header = document.querySelector('.music-unified .workspace-header');
    if (header) observer.observe(header);
    const changes = new MutationObserver(schedule);
    if (player) changes.observe(player, { attributes: true, attributeFilter: ['data-expanded'] });
    window.addEventListener('resize', schedule);
    player?.addEventListener('transitionend', schedule);
    return () => {
      observer.disconnect();
      changes.disconnect();
      window.removeEventListener('resize', schedule);
      player?.removeEventListener('transitionend', schedule);
      cancelAnimationFrame(frame);
      panel.style.maxHeight = '';
      panel.style.removeProperty('--inspector-height');
    };
  }, [track?.id, track?.lyricsHidden]);

  const totalPending = upNext.length + upcoming.length;

  return (
    <div ref={root} className="quiet-inspector">
      <MusicNowPlayingCard />
      {track && !track.lyricsHidden && (
        <div className="quiet-inspector-lyrics">
          <LyricsPanel key={track.id} suspended={suspended} />
        </div>
      )}
      {track?.lyricsHidden && (
        <button className="lyrics-restore" onClick={() => void a.updateTrack(track.id, { lyricsHidden: false }, true)}>
          <AlignLeft size={15} />
          Mostrar letra de esta canción
        </button>
      )}
      <section className="quiet-inspector-queue" aria-label="Cola de reproducción">
        {upNext.length > 0 && (
          <div className="west-upnext-group" style={{ marginBottom: 12 }}>
            <h3
              aria-live="polite"
              className="music-queue-heading"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
            >
              <span>Siguiente en cola</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <small className="music-queue-count">{upNext.length}</small>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ fontSize: 11, height: 22, padding: '0 6px' }}
                  onClick={transport.clearUpNext}
                  aria-label="Limpiar cola siguiente"
                >
                  Limpiar
                </button>
              </span>
            </h3>
            <DndContext
              sensors={sensors}
              modifiers={[restrictToVerticalAxis]}
              collisionDetection={args => {
                const pointer = pointerWithin(args);
                return pointer.length ? pointer : closestCenter(args);
              }}
              onDragStart={() => setDraggingUpNext(true)}
              onDragCancel={() => setDraggingUpNext(false)}
              onDragEnd={event => {
                const from = String(event.active.id);
                const over = String(event.over?.id);
                if (event.over) {
                  moveUpNext(
                    from,
                    over === 'upnext-end' ? Math.min(visibleUpNext.length - 1, upNext.length - 1) : upNext.indexOf(over)
                  );
                }
                setDraggingUpNext(false);
              }}
            >
              <SortableContext items={visibleUpNext} strategy={verticalListSortingStrategy}>
                {visibleUpNext.map((id, index) => {
                  const item = byId.get(id);
                  return item ? (
                    <QueueRow
                      key={'up-' + id}
                      track={item}
                      onMove={direction => moveUpNext(id, index + direction)}
                      onRemove={() => transport.removeFromUpNext(id)}
                      onPlay={() => {
                        transport.removeFromUpNext(id);
                        a.playTrack(id, true);
                      }}
                    />
                  ) : null;
                })}
              </SortableContext>
              <QueueEnd active={draggingUpNext} id="upnext-end" />
            </DndContext>
          </div>
        )}

        <h3 aria-live="polite" className="music-queue-heading">
          <span>
            {a.shuffleMode ? (
              <>
                <Shuffle size={14} /> Aleatorio · {transport.queueContextName}
              </>
            ) : upNext.length > 0 ? (
              `A continuación · ${transport.queueContextName}`
            ) : (
              'A continuación'
            )}
          </span>
          {upcoming.length > 0 && <small className="music-queue-count">{upcoming.length}</small>}
        </h3>
        <DndContext
          sensors={sensors}
          modifiers={[restrictToVerticalAxis]}
          collisionDetection={args => {
            const pointer = pointerWithin(args);
            return pointer.length ? pointer : closestCenter(args);
          }}
          onDragStart={() => setDraggingContext(true)}
          onDragCancel={() => setDraggingContext(false)}
          onDragEnd={event => {
            const from = String(event.active.id);
            const over = String(event.over?.id);
            if (event.over) {
              moveContext(
                from,
                over === 'queue-end' ? Math.min(5, upcoming.length - 1) : upcoming.indexOf(over)
              );
            }
            setDraggingContext(false);
          }}
        >
          <SortableContext items={visibleContext} strategy={verticalListSortingStrategy}>
            {visibleContext.map((id, index) => {
              const item = byId.get(id);
              return item ? (
                <QueueRow
                  key={id}
                  track={item}
                  onMove={direction => moveContext(id, index + direction)}
                  onRemove={() => removeContext(id)}
                  onPlay={() => {
                    a.setMusicQueue(upcoming.filter(value => value !== id));
                    a.playTrack(id, true);
                  }}
                />
              ) : null;
            })}
          </SortableContext>
          <QueueEnd active={draggingContext} />
        </DndContext>
        {totalPending === 0 && <p>Agrega más canciones para mantener la cola continua.</p>}
      </section>
    </div>
  );
}
