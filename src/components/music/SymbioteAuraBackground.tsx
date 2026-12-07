import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import { globalAudio } from '../../store/AppContext';
import { sampleAudioMetrics } from '../../lib/audioAnalyser';

export type RoomBackdropMode = 'mesh' | 'reactive' | 'ambient' | 'still' | 'clear';

export default function SymbioteAuraBackground({
  coverUrl,
  colors,
  paletteFrames,
  surfaceColor,
  isPlaying,
  visible,
  mode = 'mesh',
}: {
  coverUrl?: string;
  colors?: string[];
  paletteFrames?: string[][];
  surfaceColor?: string;
  isPlaying: boolean;
  visible: boolean;
  mode?: RoomBackdropMode;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const coverCanvasRef = useRef<HTMLCanvasElement>(null);
  const reactiveCanvasRef = useRef<HTMLCanvasElement>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const frameCount = paletteFrames?.length || 0;

  useEffect(() => {
    setFrameIdx(0);
  }, [coverUrl, frameCount]);

  useEffect(() => {
    if (frameCount <= 1 || !isPlaying || !visible || (mode !== 'mesh' && mode !== 'reactive')) return;
    const id = window.setInterval(() => {
      setFrameIdx(i => (i + 1) % frameCount);
    }, 5500);
    return () => window.clearInterval(id);
  }, [frameCount, isPlaying, visible, mode]);

  const activeColors = frameCount > 0 ? paletteFrames![frameIdx % frameCount] : colors;

  const resolvedCover = useMemo(() => {
    if (!coverUrl) return '';
    return isTauri() && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(coverUrl) ? convertFileSrc(coverUrl) : coverUrl;
  }, [coverUrl]);

  // Blurred cover backdrop for ambient / still / subtle mesh layer
  useEffect(() => {
    const canvas = coverCanvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const { width, height } = canvas;
    context.clearRect(0, 0, width, height);
    if (!resolvedCover) return;

    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) return;
      const overscan = 26;
      const scale = Math.max((width + overscan * 2) / image.naturalWidth, (height + overscan * 2) / image.naturalHeight);
      const imageWidth = image.naturalWidth * scale;
      const imageHeight = image.naturalHeight * scale;
      context.filter = 'blur(20px) saturate(1.42)';
      context.drawImage(image, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
    };
    image.src = resolvedCover;
    return () => {
      image.onload = null;
    };
  }, [resolvedCover]);

  // Spicetify-inspired lightweight 60fps reactive audio pulse canvas
  useEffect(() => {
    if (mode !== 'reactive' || !visible) return;
    const canvas = reactiveCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    const stage = stageRef.current;
    if (!canvas || !ctx) return;

    let raf = 0;
    let phase = 0;
    let smoothBass = 0.14;
    let smoothRms = 0.12;
    const bars = new Float32Array(24);
    const paletteColors = colors?.length ? colors : ['#3b82f6', '#8b5cf6', '#ec4899', '#10b981', '#0ea5e9'];

    const draw = () => {
      const sample = sampleAudioMetrics(globalAudio, isPlaying);
      phase += isPlaying ? 0.042 : 0.008;

      if (sample) {
        smoothBass = smoothBass * 0.72 + sample.bass * 0.28;
        smoothRms = smoothRms * 0.74 + sample.rms * 0.26;
        for (let i = 0; i < 24; i++) {
          const b = sample.bands[Math.floor((i / 24) * 8)] ?? sample.rms;
          const ripple = 0.85 + 0.15 * Math.sin(phase * 1.4 + i * 0.45);
          bars[i] = bars[i] * 0.65 + Math.min(1, b * ripple) * 0.35;
        }
      } else {
        const targetEnergy = isPlaying ? 0.24 + 0.12 * Math.sin(phase) + 0.08 * Math.cos(phase * 1.7) : 0.06;
        smoothBass = smoothBass * 0.86 + targetEnergy * 0.14;
        smoothRms = smoothRms * 0.86 + targetEnergy * 0.14;
        for (let i = 0; i < 24; i++) {
          const wave = isPlaying
            ? 0.16 + 0.18 * Math.max(0, Math.sin(phase + i * 0.42) * Math.cos(phase * 0.55 - i * 0.18))
            : 0.04;
          bars[i] = bars[i] * 0.82 + wave * 0.18;
        }
      }

      if (stage) {
        stage.style.setProperty('--aura-pulse', (1 + smoothBass * 0.22).toFixed(3));
      }

      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);

      // Reactive central harmonic halos + subtle symmetrical bottom visualizer bars
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.48,
        8,
        width * 0.5,
        height * 0.48,
        width * (0.38 + smoothBass * 0.24)
      );
      grad.addColorStop(0, paletteColors[0] + '44');
      grad.addColorStop(0.5, (paletteColors[2] || paletteColors[1] || paletteColors[0]) + '24');
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const barW = width / 30;
      const gap = (width - barW * 24) / 25;
      ctx.fillStyle = (paletteColors[1] || paletteColors[0]) + '42';
      for (let i = 0; i < 24; i++) {
        const h = Math.max(2, bars[i] * height * 0.28);
        const x = gap + i * (barW + gap);
        ctx.beginPath();
        ctx.roundRect(x, height - h - 4, barW, h, barW / 2);
        ctx.fill();
      }

      if (isPlaying) {
        raf = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      stage?.style.removeProperty('--aura-pulse');
    };
  }, [mode, isPlaying, visible, colors]);

  const showMesh = mode === 'mesh' || mode === 'reactive';
  const c0 = activeColors?.[0] || '#2b395c';
  const c1 = activeColors?.[1] || '#26444a';
  const c2 = activeColors?.[2] || c0;
  const c3 = activeColors?.[3] || c1;
  const c4 = activeColors?.[4] || c2;

  return (
    <div
      ref={stageRef}
      className="symbiote-aura-stage"
      data-mode={mode}
      data-moving={visible && isPlaying}
      aria-hidden="true"
      style={
        {
          '--aura-primary': c0,
          '--aura-secondary': c1,
          '--aura-tertiary': c2,
          '--aura-quaternary': c3,
          '--aura-highlight': c4,
          '--aura-surface': surfaceColor || '#101116',
        } as CSSProperties
      }
    >
      <canvas ref={coverCanvasRef} width={128} height={80} className="symbiote-aura-canvas" />
      {showMesh && (
        <div className="symbiote-mesh-layer">
          <span className="symbiote-orb orb-a" />
          <span className="symbiote-orb orb-b" />
          <span className="symbiote-orb orb-c" />
          <span className="symbiote-orb orb-d" />
        </div>
      )}
      {mode === 'reactive' && (
        <canvas ref={reactiveCanvasRef} width={280} height={140} className="symbiote-reactive-canvas" />
      )}
      <div className="symbiote-aura-veil" />
    </div>
  );
}
