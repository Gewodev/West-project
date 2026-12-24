import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { formatClock, reducePeaks, type AudioBookmark } from '../../lib/audioRecorderEngine';
import { RECENT_LEVELS, recorderSessionStore } from '../../lib/recorderSessionStore';
import type { ClipPlayer } from './useClipPlayer';

const BAR = 2;
const STEP = 4;

function prepare(canvas: HTMLCanvasElement) {
  const { width, height } = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const wide = Math.max(1, Math.round(width * scale));
  const tall = Math.max(1, Math.round(height * scale));
  if (canvas.width !== wide || canvas.height !== tall) {
    canvas.width = wide;
    canvas.height = tall;
  }
  const context = canvas.getContext('2d')!;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  const style = getComputedStyle(canvas);
  return { context, width, height, ink: style.color, accent: style.getPropertyValue('--accent').trim() || style.color };
}

function bar(context: CanvasRenderingContext2D, x: number, middle: number, size: number) {
  context.beginPath();
  context.roundRect(x, middle - size / 2, BAR, size, 1);
  context.fill();
}

/** The whole recording. Click or drag to move through it. */
export function PlayerWaveform({ peaks, bookmarks, player, onBookmark }: {
  peaks: readonly number[];
  bookmarks: readonly AudioBookmark[];
  player: ClipPlayer;
  onBookmark: (bookmark: AudioBookmark) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const duration = Math.max(0.1, player.durationSec);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let drawn = -1;
    const draw = (sec: number, force = false) => {
      const played = Math.round((sec / duration) * (element.clientWidth / STEP));
      slider.current?.setAttribute('aria-valuenow', String(Math.round(sec)));
      slider.current?.setAttribute('aria-valuetext', formatClock(sec));
      if (played === drawn && !force) return;
      drawn = played;
      const { context, width, height, ink, accent } = prepare(element);
      const count = Math.max(1, Math.floor(width / STEP));
      const shape = reducePeaks(peaks, count);
      const loudest = Math.max(0.02, ...shape);
      for (let i = 0; i < count; i++) {
        const level = shape[Math.floor((i * shape.length) / count)] ?? 0;
        context.fillStyle = i < played ? accent : ink;
        context.globalAlpha = i < played ? 1 : 0.24;
        bar(context, i * STEP, height / 2, Math.max(3, Math.sqrt(level / loudest) * (height - 6)));
      }
    };
    const redraw = () => draw(player.time(), true);
    redraw();
    const resize = new ResizeObserver(redraw);
    resize.observe(element);
    const stop = player.subscribe(sec => draw(sec));
    return () => {
      resize.disconnect();
      stop();
    };
  }, [peaks, player, duration]);

  const secondAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * duration;
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const sec = secondAt(event);
    if (hint.current) {
      hint.current.textContent = formatClock(sec);
      hint.current.style.left = `${(sec / duration) * 100}%`;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) player.seek(sec);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const jump: Record<string, number> = { ArrowLeft: -5, ArrowRight: 5, PageDown: -60, PageUp: 60 };
    if (event.key in jump) player.seek(player.time() + jump[event.key]);
    else if (event.key === 'Home') player.seek(0);
    else if (event.key === 'End') player.seek(duration);
    else return;
    event.preventDefault();
  };

  return (
    <div className="rec-wave">
      <div ref={slider} className="rec-wave-track" role="slider" tabIndex={0} aria-label="Posición de la grabación"
        aria-valuemin={0} aria-valuemax={Math.round(duration)}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          player.seek(secondAt(event));
        }}
        onPointerMove={onMove} onKeyDown={onKeyDown}>
        <canvas ref={canvas} aria-hidden="true" />
        <span ref={hint} className="rec-wave-hint" aria-hidden="true" />
      </div>
      {bookmarks.map(bookmark => (
        <button key={bookmark.id} type="button" className="unstyled-btn rec-plain rec-wave-mark" style={{ left: `${Math.min(100, (bookmark.sec / duration) * 100)}%` }}
          title={`${bookmark.label} · ${formatClock(bookmark.sec)}`} aria-label={`Ir a ${bookmark.label}, ${formatClock(bookmark.sec)}`}
          onClick={() => onBookmark(bookmark)} />
      ))}
    </div>
  );
}

/** The last seconds of the microphone, moving to the left. */
export function LiveWaveform({ paused }: { paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () => {
      if (document.hidden) return;
      const { context, width, height, ink, accent } = prepare(element);
      const { values, count } = recorderSessionStore.recentLevels();
      const bars = Math.min(RECENT_LEVELS, Math.floor(width / STEP));
      for (let i = 0; i < bars; i++) {
        const at = count - 1 - i;
        const value = at >= 0 ? values[at % RECENT_LEVELS] : 0;
        const voice = value > 0;
        context.fillStyle = voice ? accent : ink;
        context.globalAlpha = (voice ? 1 : 0.22) * (paused ? 0.45 : 1);
        bar(context, width - (i + 1) * STEP, height / 2, Math.max(3, Math.min(1, Math.sqrt(Math.abs(value)) * 1.15) * (height - 4)));
      }
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(element);
    // Paused, nothing moves and nothing is drawn. The level arrives ten times a second.
    const stop = paused ? undefined : recorderSessionStore.subscribeLevel(draw);
    return () => {
      resize.disconnect();
      stop?.();
    };
  }, [paused]);
  return <canvas ref={canvas} className="rec-live-wave" aria-hidden="true" />;
}
