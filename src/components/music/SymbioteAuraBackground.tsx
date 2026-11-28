import React, { useEffect, useMemo, useRef } from 'react';
import { globalAudio } from '../../store/AppContext';

type MotionMode = 'drift' | 'intermittent' | 'orbit' | 'tide' | 'breathe' | 'surge';

interface SymbioteEntity {
  color: [number, number, number];
  mode: MotionMode;
  homeX: number;
  homeY: number;
  ampX: number;
  ampY: number;
  freqX: number;
  freqY: number;
  phaseX: number;
  phaseY: number;
  baseRadiusX: number;
  baseRadiusY: number;
  rotationSpeed: number;
  rotationPhase: number;
  lobeCount: number;
  lobeAmp: number;
  lobeFreq: number;
  lobePhase: number;
  pulseInterval: number;
  pulseDuty: number;
  pulsePhase: number;
  alpha: number;
  rhythmWeight: number;
}

interface SymbioteAuraBackgroundProps {
  trackSeed: string;
  colors?: string[];
  surfaceColor?: string;
  isPlaying: boolean;
  isYouTube?: boolean;
  visible?: boolean;
}

// Singleton Web Audio tap for local HTML5 audio (created lazily, never disrupts playback).
type AudioAnalyserTap = {
  ctx: AudioContext;
  analyser: AnalyserNode;
  bins: Uint8Array<ArrayBuffer>;
};
const audioTapHost = globalThis as typeof globalThis & { __westAudioTap?: AudioAnalyserTap | null };

function getAudioTap(): AudioAnalyserTap | null {
  if (audioTapHost.__westAudioTap !== undefined) return audioTapHost.__westAudioTap;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      audioTapHost.__westAudioTap = null;
      return null;
    }
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(globalAudio);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    const tap: AudioAnalyserTap = {
      ctx,
      analyser,
      bins: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
    };
    audioTapHost.__westAudioTap = tap;
    return tap;
  } catch {
    audioTapHost.__westAudioTap = null;
    return null;
  }
}

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHexColor(input: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (input || '').trim().replace(/^#/, '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return fallback;
}

const DEFAULT_SYMBIOTE_HEX = ['#334155', '#4c1d4f', '#1e3a5f', '#523428', '#1f4946'];

function buildSongChoreography(seedStr: string, paletteHex?: string[]): {
  entities: SymbioteEntity[];
  bpm: number;
  swing: number;
} {
  const seed = hashSeed(seedStr || 'west-symbiote');
  const rand = mulberry32(seed);
  const srcColors = paletteHex && paletteHex.length >= 3 ? paletteHex : DEFAULT_SYMBIOTE_HEX;
  const parsed = srcColors.map((c, i) => parseHexColor(c, parseHexColor(DEFAULT_SYMBIOTE_HEX[i % DEFAULT_SYMBIOTE_HEX.length], [48, 64, 88])));

  const allModes: MotionMode[] = ['drift', 'intermittent', 'orbit', 'tide', 'breathe', 'surge'];
  // Shuffle motion personalities uniquely per track
  const shuffledModes = [...allModes];
  for (let i = shuffledModes.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffledModes[i], shuffledModes[j]] = [shuffledModes[j], shuffledModes[i]];
  }

  const count = 5;
  const entities: SymbioteEntity[] = [];
  for (let i = 0; i < count; i++) {
    const color = parsed[i % parsed.length];
    // Guarantee non-uniform mix across the song: some intermittent, some smooth tide/drift, some orbiting/surging
    const mode: MotionMode = shuffledModes[i % shuffledModes.length];
    // Distribute anchors organically across the entire viewport (including corners and edges)
    const sectorX = ((i % 3) + 0.25 + rand() * 0.55) / 3;
    const sectorY = (Math.floor(i / 3) * 0.42 + 0.14 + rand() * 0.36);

    entities.push({
      color,
      mode,
      homeX: Math.min(0.92, Math.max(0.08, sectorX)),
      homeY: Math.min(0.9, Math.max(0.1, sectorY)),
      ampX: 0.14 + rand() * 0.24,
      ampY: 0.12 + rand() * 0.22,
      // Irrational-ish slow frequency multipliers so movement never feels mechanical or repetitive
      freqX: 0.11 + rand() * 0.18,
      freqY: 0.09 + rand() * 0.17,
      phaseX: rand() * Math.PI * 2,
      phaseY: rand() * Math.PI * 2,
      baseRadiusX: 0.30 + rand() * 0.24,
      baseRadiusY: 0.24 + rand() * 0.22,
      rotationSpeed: (rand() > 0.5 ? 1 : -1) * (0.04 + rand() * 0.12),
      rotationPhase: rand() * Math.PI * 2,
      lobeCount: 3 + Math.floor(rand() * 3), // 3..5 amorphous organic lobes
      lobeAmp: 0.14 + rand() * 0.18,
      lobeFreq: 0.35 + rand() * 0.55,
      lobePhase: rand() * Math.PI * 2,
      pulseInterval: 3.4 + rand() * 5.2,
      pulseDuty: 0.28 + rand() * 0.28,
      pulsePhase: rand() * 10,
      // Deep, very opaque atmospheric presence with distinct hues
      alpha: 0.38 + rand() * 0.18,
      rhythmWeight: 0.45 + rand() * 0.75,
    });
  }

  return {
    entities,
    bpm: 76 + Math.floor(rand() * 56), // 76..132 BPM fallback cadence for iframe tracks
    swing: 0.08 + rand() * 0.16,
  };
}

/** Smooth organic intermittent burst envelope: quiet rests interrupted by fluid surges. */
function intermittentEnvelope(t: number, interval: number, duty: number, phase: number): number {
  const cyc = ((t + phase) % interval) / interval;
  if (cyc > duty) return 0;
  const u = cyc / duty;
  // Smooth bell curve sin^2(pi*u)
  const s = Math.sin(u * Math.PI);
  return s * s;
}

/** Draws an amorphous, soft-stroked symbiote mass onto the low-res atmospheric canvas. */
function drawSymbioteMass(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  lobes: number,
  lobeAmp: number,
  lobePhase: number,
  color: [number, number, number],
  alpha: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  const steps = 20;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    // Layered harmonics produce organic non-circular amoeba/symbiote contours
    const deform =
      1 +
      lobeAmp * Math.sin(theta * lobes + lobePhase) +
      lobeAmp * 0.55 * Math.cos(theta * (lobes + 2) - lobePhase * 1.37) +
      lobeAmp * 0.28 * Math.sin(theta * 2 + lobePhase * 0.63);
    const px = Math.cos(theta) * rx * deform;
    const py = Math.sin(theta) * ry * deform;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const maxR = Math.max(rx, ry) * (1 + lobeAmp * 1.4);
  const grad = ctx.createRadialGradient(rx * 0.12, -ry * 0.1, maxR * 0.04, 0, 0, maxR);
  const [r, g, b] = color;
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.54, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.52).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

export default function SymbioteAuraBackground({
  trackSeed,
  colors,
  surfaceColor,
  isPlaying,
  isYouTube = false,
  visible = true,
}: SymbioteAuraBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isYouTubeRef = useRef(isYouTube);
  isYouTubeRef.current = isYouTube;

  const colorSignature = (colors || []).join(',');
  const choreography = useMemo(
    () => buildSongChoreography(trackSeed, colors),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trackSeed, colorSignature]
  );

  const baseBgRgb = useMemo(() => {
    const surf = parseHexColor(surfaceColor || '#0c0f14', [12, 15, 20]);
    // Deep, very opaque obsidian foundation gently tinted with the cover's dark surface
    return [
      Math.round(5 + surf[0] * 0.22),
      Math.round(6 + surf[1] * 0.22),
      Math.round(9 + surf[2] * 0.22),
    ] as [number, number, number];
  }, [surfaceColor]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    // Ultra-lightweight internal buffer: GPU bilinear upscaling creates a silky-smooth
    // atmospheric aura with zero costly CSS blur() filter overhead in WebView2.
    const W = 72;
    const H = 44;
    canvas.width = W;
    canvas.height = H;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let simTime = 0;
    let lastTs = performance.now();
    let lastDrawTs = 0;
    let smoothEnergy = 0.14;
    let smoothBass = 0.12;
    let smoothMid = 0.12;
    let smoothHigh = 0.1;
    let prevBass = 0.12;
    let prevMid = 0.12;
    let beatImpulse = 0;

    // Per-entity organic momentum offsets so every beat pushes masses smoothly in shifting directions
    const entityMomentum = choreography.entities.map((e, idx) => ({
      ox: 0,
      oy: 0,
      vx: 0,
      vy: 0,
      dirAngle: (idx * 2.399963) + e.phaseX, // golden-angle spread so each mass has its own natural vector
      swell: 0,
    }));

    const sampleRhythm = (dt: number): { energy: number; bass: number; mid: number; high: number; onset: number } => {
      const playing = isPlayingRef.current;
      if (!playing) {
        smoothEnergy += (0.04 - smoothEnergy) * Math.min(1, dt * 2.8);
        smoothBass += (0.03 - smoothBass) * Math.min(1, dt * 2.8);
        smoothMid += (0.03 - smoothMid) * Math.min(1, dt * 2.8);
        smoothHigh += (0.02 - smoothHigh) * Math.min(1, dt * 2.8);
        beatImpulse *= Math.max(0, 1 - dt * 5);
        return { energy: smoothEnergy, bass: smoothBass, mid: smoothMid, high: smoothHigh, onset: 0 };
      }

      // Real-time 3-band Web Audio FFT (bass + mid + treble + transient onset detection)
      if (!isYouTubeRef.current && globalAudio && !globalAudio.paused) {
        const tap = getAudioTap();
        if (tap) {
          if (tap.ctx.state === 'suspended') {
            void tap.ctx.resume().catch(() => {});
          }
          tap.analyser.getByteFrequencyData(tap.bins);
          let lowSum = 0;
          let midSum = 0;
          let highSum = 0;
          for (let i = 1; i < 11; i++) lowSum += tap.bins[i];
          for (let i = 11; i < 36; i++) midSum += tap.bins[i];
          for (let i = 36; i < 82; i++) highSum += tap.bins[i];
          const rawBass = lowSum / (10 * 255);
          const rawMid = midSum / (25 * 255);
          const rawHigh = highSum / (46 * 255);
          if (rawBass > 0.004 || rawMid > 0.004) {
            const targetBass = Math.min(1, rawBass * 1.65);
            const targetMid = Math.min(1, rawMid * 1.75);
            const targetHigh = Math.min(1, rawHigh * 2.1);
            const targetEnergy = Math.min(1, targetBass * 0.48 + targetMid * 0.36 + targetHigh * 0.16);
            const bassDelta = Math.max(0, targetBass - prevBass - 0.045);
            const midDelta = Math.max(0, targetMid - prevMid - 0.05);
            prevBass += (targetBass - prevBass) * Math.min(1, dt * 5.2);
            prevMid += (targetMid - prevMid) * Math.min(1, dt * 5.8);
            const rawOnset = Math.min(1, (bassDelta * 3.4 + midDelta * 2.2));
            beatImpulse = Math.max(beatImpulse * Math.max(0, 1 - dt * 4.5), rawOnset);
            smoothBass += (targetBass - smoothBass) * Math.min(1, dt * 10.5);
            smoothMid += (targetMid - smoothMid) * Math.min(1, dt * 9.5);
            smoothHigh += (targetHigh - smoothHigh) * Math.min(1, dt * 8.5);
            smoothEnergy += (targetEnergy - smoothEnergy) * Math.min(1, dt * 8.5);
            return { energy: smoothEnergy, bass: smoothBass, mid: smoothMid, high: smoothHigh, onset: beatImpulse };
          }
        }
      }

      // Dynamic song-seeded rhythmic cadence fallback (for YouTube iframe tracks)
      const beatSec = 60 / choreography.bpm;
      const beatPhase = (simTime / beatSec) * Math.PI * 2;
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(beatPhase + Math.sin(beatPhase * 0.5) * choreography.swing), 3.1);
      const offBeat = Math.pow(0.5 + 0.5 * Math.sin(beatPhase * 1.5 + 1.2), 2.4);
      const phrase = 0.5 + 0.5 * Math.sin(simTime * 0.42 + 1.1) * Math.cos(simTime * 0.23);
      const targetBass = 0.14 + pulse * 0.56 * (0.62 + phrase * 0.58);
      const targetMid = 0.14 + offBeat * 0.42 * (0.55 + phrase * 0.5);
      const targetHigh = 0.1 + phrase * 0.34;
      const targetEnergy = Math.min(1, targetBass * 0.5 + targetMid * 0.35 + targetHigh * 0.15);
      const syntheticOnset = Math.max(0, pulse - 0.62) * 2.1;
      beatImpulse = Math.max(beatImpulse * Math.max(0, 1 - dt * 4.2), syntheticOnset);
      smoothBass += (targetBass - smoothBass) * Math.min(1, dt * 8);
      smoothMid += (targetMid - smoothMid) * Math.min(1, dt * 7);
      smoothHigh += (targetHigh - smoothHigh) * Math.min(1, dt * 6);
      smoothEnergy += (targetEnergy - smoothEnergy) * Math.min(1, dt * 6.5);
      return { energy: smoothEnergy, bass: smoothBass, mid: smoothMid, high: smoothHigh, onset: beatImpulse };
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.055, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const { energy, bass, mid, high, onset } = sampleRhythm(dt);
      // Motion breathes organically with track energy and slows gently when paused
      const timeScale = isPlayingRef.current ? 0.52 + energy * 1.38 + onset * 0.55 : 0.1;
      simTime += dt * timeScale;

      // 1. Opaque deep obsidian-tinted base
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgb(${baseBgRgb[0]}, ${baseBgRgb[1]}, ${baseBgRgb[2]})`;
      ctx.fillRect(0, 0, W, H);

      // 2. Soft painterly symbiote masses with omnidirectional rhythm-driven impulse physics
      ctx.globalCompositeOperation = 'screen';

      for (let i = 0; i < choreography.entities.length; i++) {
        const e = choreography.entities[i];
        const m = entityMomentum[i];
        const t = simTime;
        const burst = intermittentEnvelope(t, e.pulseInterval, e.pulseDuty, e.pulsePhase);

        // Continuously curl each mass's direction angle so beats push organically in ANY direction
        m.dirAngle += dt * (0.38 + mid * 1.35 + high * 0.7) * (i % 2 === 0 ? 1 : -1) + onset * 0.42 * e.rhythmWeight;
        const bandDrive = i % 3 === 0 ? bass : i % 3 === 1 ? mid : (bass * 0.55 + high * 0.45);
        const kick = (onset * 0.58 + Math.max(0, bandDrive - 0.34) * 0.38) * e.rhythmWeight;

        if (isPlayingRef.current && kick > 0.01) {
          m.vx += Math.cos(m.dirAngle) * kick * 0.42 * dt * 18;
          m.vy += Math.sin(m.dirAngle) * kick * 0.42 * dt * 18;
        }
        // Soft spring back toward home zone + viscous fluid drag (smooth, never jittery)
        m.vx += (-m.ox * 1.45) * dt;
        m.vy += (-m.oy * 1.45) * dt;
        const damp = Math.exp(-dt * 2.6);
        m.vx *= damp;
        m.vy *= damp;
        m.ox = Math.max(-0.24, Math.min(0.24, m.ox + m.vx * dt));
        m.oy = Math.max(-0.22, Math.min(0.22, m.oy + m.vy * dt));
        m.swell += ((bandDrive * 0.42 + onset * 0.32) * e.rhythmWeight - m.swell) * Math.min(1, dt * 8);

        let dx = 0;
        let dy = 0;
        let scaleX = 1;
        let scaleY = 1;
        let rot = e.rotationPhase + t * e.rotationSpeed + m.ox * 1.6;
        let localLobe = e.lobePhase + t * e.lobeFreq + m.swell * 2.4;
        let alphaBoost = 1;

        switch (e.mode) {
          case 'intermittent': {
            const surgeDir = Math.sin(t * 0.25 + e.phaseX);
            dx = Math.sin(t * e.freqX * 0.45 + e.phaseX) * e.ampX * 0.32 + surgeDir * burst * e.ampX * 1.05;
            dy = Math.cos(t * e.freqY * 0.45 + e.phaseY) * e.ampY * 0.32 + Math.cos(t * 0.31 + e.phaseY) * burst * e.ampY * 0.95;
            scaleX = 0.92 + burst * 0.36 + m.swell * 0.65;
            scaleY = 0.92 + (1 - burst * 0.2) * 0.12 + energy * 0.26 * e.rhythmWeight;
            localLobe += burst * 2.1;
            alphaBoost = 0.84 + burst * 0.38 + m.swell * 0.42;
            break;
          }
          case 'tide': {
            dx = Math.sin(t * e.freqX * 0.72 + e.phaseX) * e.ampX * 1.35;
            dy = Math.sin(t * e.freqY * 1.28 + e.phaseY) * e.ampY * 0.52;
            scaleX = 1.2 + energy * 0.34 * e.rhythmWeight + m.swell * 0.35;
            scaleY = 0.78 + bass * 0.32 * e.rhythmWeight;
            rot = Math.sin(t * 0.22 + e.rotationPhase) * 0.55 + m.oy * 1.4;
            alphaBoost = 0.9 + energy * 0.3;
            break;
          }
          case 'orbit': {
            const rMod = 1 + 0.26 * Math.sin(t * 0.32 + e.phaseY) + m.swell * 0.55;
            dx = Math.sin(t * e.freqX + e.phaseX) * e.ampX * rMod;
            dy = Math.sin(t * e.freqY * 1.618 + e.phaseY) * e.ampY * rMod;
            scaleX = 0.98 + Math.sin(t * 0.44 + e.phaseX) * 0.18 + m.swell * 0.52;
            scaleY = 0.98 + Math.cos(t * 0.39 + e.phaseY) * 0.18 + energy * 0.24 * e.rhythmWeight;
            alphaBoost = 0.88 + bass * 0.34;
            break;
          }
          case 'breathe': {
            const breath = 0.5 + 0.5 * Math.sin(t * 0.5 + e.phaseX);
            dx = Math.sin(t * e.freqX * 0.5 + e.phaseX) * e.ampX * 0.52;
            dy = Math.cos(t * e.freqY * 0.5 + e.phaseY) * e.ampY * 0.52;
            scaleX = 0.8 + breath * 0.46 + m.swell * 0.62;
            scaleY = 0.8 + (0.5 + 0.5 * Math.cos(t * 0.45 + e.phaseY)) * 0.44 + m.swell * 0.48;
            alphaBoost = 0.78 + breath * 0.34 + m.swell * 0.44;
            break;
          }
          case 'surge': {
            const diag = Math.sin(t * e.freqX * 0.9 + e.phaseX) + 0.45 * Math.sin(t * e.freqY * 2.1 + e.phaseY);
            dx = diag * e.ampX * 0.82;
            dy = Math.cos(t * e.freqY * 0.85 + e.phaseY) * e.ampY * 0.9;
            scaleX = 0.9 + bass * 0.52 * e.rhythmWeight + burst * 0.24 + onset * 0.22;
            scaleY = 0.88 + mid * 0.42 * e.rhythmWeight;
            rot += bass * 0.68 + m.ox * 1.8;
            localLobe += bass * 1.85;
            alphaBoost = 0.84 + bass * 0.44;
            break;
          }
          case 'drift':
          default: {
            dx =
              Math.sin(t * e.freqX + e.phaseX) * e.ampX +
              Math.cos(t * e.freqY * 0.61 + e.phaseY) * e.ampX * 0.45;
            dy =
              Math.cos(t * e.freqY + e.phaseY) * e.ampY +
              Math.sin(t * e.freqX * 0.73 + e.phaseX) * e.ampY * 0.45;
            scaleX = 0.95 + m.swell * 0.54;
            scaleY = 0.95 + energy * 0.34 * e.rhythmWeight;
            alphaBoost = 0.88 + energy * 0.28;
            break;
          }
        }

        const cx = (e.homeX + dx + m.ox) * W;
        const cy = (e.homeY + dy + m.oy) * H;
        const rx = e.baseRadiusX * W * scaleX;
        const ry = e.baseRadiusY * H * scaleY;
        const finalAlpha = Math.min(0.76, Math.max(0.18, e.alpha * alphaBoost));

        drawSymbioteMass(
          ctx,
          cx,
          cy,
          rx,
          ry,
          rot,
          e.lobeCount,
          e.lobeAmp + bass * 0.12 + onset * 0.07,
          localLobe,
          e.color,
          finalAlpha
        );
      }

      // 3. Soft dark opaque atmospheric veil so colors pop richly while lyrics stay super legible
      ctx.globalCompositeOperation = 'source-over';
      const veil = ctx.createRadialGradient(W * 0.5, H * 0.48, W * 0.14, W * 0.5, H * 0.5, W * 0.82);
      veil.addColorStop(0, 'rgba(5, 7, 11, 0.22)');
      veil.addColorStop(0.68, 'rgba(4, 6, 10, 0.42)');
      veil.addColorStop(1, 'rgba(3, 4, 7, 0.68)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, W, H);
    };

    // Paint initial frame immediately
    renderFrame(performance.now());
    if (reducedMotion || !visible) return;

    const loop = (now: number) => {
      const minInterval = isPlayingRef.current ? 33 : 85;
      if (now - lastDrawTs >= minInterval) {
        lastDrawTs = now;
        renderFrame(now);
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [choreography, baseBgRgb, visible]);

  return (
    <div className="symbiote-aura-stage" aria-hidden="true">
      <canvas ref={canvasRef} className="symbiote-aura-canvas" />
      <div className="symbiote-aura-veil" />
    </div>
  );
}
