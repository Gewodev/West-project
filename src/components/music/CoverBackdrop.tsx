import { useEffect, useRef, useState, type RefObject } from 'react';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { readableVeil } from '../../lib/imagePalette';
import { usePerformanceProfile } from '../../lib/performanceProfile';

type Layer = { id: number; src: string; picture?: HTMLCanvasElement; veil: number };

/** Side of the blurred copy. Stretched to the window it stays soft and costs nothing to move. */
const SIDE = 320;
const FADE = 900;

/** The cover once, blurred: shapes and colours stay recognisable, letters do not. */
function blurred(image: HTMLImageElement): Pick<Layer, 'picture' | 'veil'> {
  const picture = document.createElement('canvas');
  picture.width = SIDE;
  picture.height = SIDE;
  const painter = picture.getContext('2d', { willReadFrequently: true });
  if (!painter) return { veil: 0.55 };
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  painter.filter = `blur(${SIDE * 0.032}px) saturate(1.18)`;
  // Drawn past the edges so the blur does not fade to nothing at the borders.
  const bleed = SIDE * 0.08;
  painter.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, -bleed, -bleed, SIDE + bleed * 2, SIDE + bleed * 2);
  let veil = 0.55;
  try {
    const data = painter.getImageData(0, 0, SIDE, SIDE).data;
    const sampled = new Uint8ClampedArray(Math.ceil(data.length / 64) * 4);
    let out = 0;
    for (let i = 0; i < data.length; i += 64) {
      sampled[out++] = data[i];
      sampled[out++] = data[i + 1];
      sampled[out++] = data[i + 2];
      sampled[out++] = data[i + 3];
    }
    veil = readableVeil(sampled.subarray(0, out));
  } catch { /* A cover without shared pixels keeps the usual veil. */ }
  return { picture, veil };
}

/**
 * The background of the listening room: the song's own cover, or the light of
 * the video that is playing. Nothing is added that is not in the picture.
 */
export default function CoverBackdrop({ cover, live, moving, still }: {
  cover?: string;
  /** The clip on screen, when there is one: its light spills over the room. */
  live?: RefObject<HTMLVideoElement | null>;
  moving: boolean;
  still?: boolean;
}) {
  const { tier } = usePerformanceProfile();
  const [layers, setLayers] = useState<Layer[]>([]);
  const next = useRef(0);
  const glow = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!cover) { setLayers([]); return; }
    const src = isTauri() && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(cover) ? convertFileSrc(cover) : cover;
    let active = true;
    let timer = 0;
    const show = (layer: Omit<Layer, 'id'>) => {
      if (!active) return;
      const id = ++next.current;
      setLayers(now => [...now.slice(-1), { id, ...layer }]);
      timer = window.setTimeout(() => setLayers(now => now.filter(item => item.id >= id)), FADE + 100);
    };
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    image.onload = () => show({ src, ...blurred(image) });
    // Some servers show a picture but do not share its pixels: the page blurs it instead.
    image.onerror = () => show({ src, veil: 0.55 });
    image.src = src;
    return () => { active = false; image.onload = image.onerror = null; window.clearTimeout(timer); };
  }, [cover]);

  useEffect(() => {
    const canvas = glow.current;
    const painter = canvas?.getContext('2d');
    if (!live || !canvas || !painter || tier === 'fluid') return;
    const paint = () => {
      const video = live.current;
      if (document.hidden || !video || video.readyState < 2 || (video.paused && canvas.dataset.lit)) return;
      // Each frame is laid lightly over the last, so cuts melt instead of flashing.
      painter.globalAlpha = canvas.dataset.lit ? 0.16 : 1;
      painter.filter = 'blur(9px) saturate(1.15)';
      painter.drawImage(video, -14, -9, canvas.width + 28, canvas.height + 18);
      canvas.dataset.lit = 'true';
    };
    paint();
    const timer = window.setInterval(paint, 160);
    return () => window.clearInterval(timer);
  }, [live, tier]);

  const drift = moving && !still && tier !== 'fluid';
  return (
    <div className="msc-backdrop" aria-hidden="true" data-drift={drift}>
      {layers.map(layer => (
        <div key={layer.id} className="msc-backdrop-layer" style={{ ['--veil' as string]: layer.veil }}>
          {layer.picture
            ? <span ref={host => { if (host && !host.firstChild) host.appendChild(layer.picture!); }} />
            : <img src={layer.src} alt="" referrerPolicy="no-referrer" />}
        </div>
      ))}
      {live && <canvas ref={glow} className="msc-backdrop-live" width={192} height={108} />}
    </div>
  );
}
