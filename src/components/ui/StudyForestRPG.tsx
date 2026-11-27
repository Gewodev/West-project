import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { StudySession } from '../../store/AppContext';

export type TreeSpecies = 'roble' | 'pino' | 'cerezo' | 'olivo';

interface StudyForestRPGProps {
  todaySessions: StudySession[];
  isRunning: boolean;
  sessionTime: number; // seconds elapsed in current session
  targetSeconds: number; // target seconds for full session maturity
  mode: 'pomodoro' | 'cronometro' | 'descanso';
}

interface StageDef {
  id: number;
  code: string;
  label: string;
  threshold: number;
}

const STAGES: StageDef[] = [
  { id: 0, code: '01', label: 'Inicio', threshold: 0 },
  { id: 1, code: '02', label: 'Pulso', threshold: 0.25 },
  { id: 2, code: '03', label: 'Enfoque', threshold: 0.5 },
  { id: 3, code: '04', label: 'Profundo', threshold: 0.75 },
  { id: 4, code: '05', label: 'Meta', threshold: 1 },
];

interface ThemeTokens {
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  surface1: string;
  canvas: string;
  accent: string;
}

function readThemeTokens(): ThemeTokens {
  if (typeof window === 'undefined') {
    return {
      ink: '#18181b',
      ink2: '#52525b',
      ink3: '#71717a',
      line: '#e4e4e7',
      surface1: '#f4f4f5',
      canvas: '#ffffff',
      accent: '#18181b',
    };
  }
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    ink: pick('--ink', '#18181b'),
    ink2: pick('--ink-2', '#52525b'),
    ink3: pick('--ink-3', '#71717a'),
    line: pick('--line', '#e4e4e7'),
    surface1: pick('--surface-1', '#f4f4f5'),
    canvas: pick('--canvas', '#ffffff'),
    accent: pick('--accent', '#18181b'),
  };
}

function fmtMinsShort(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

export const StudyForestRPG: React.FC<StudyForestRPGProps> = ({
  todaySessions,
  isRunning,
  sessionTime,
  targetSeconds,
  mode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(320);
  const [tokens, setTokens] = useState<ThemeTokens>(() => readThemeTokens());
  const [hoveredStage, setHoveredStage] = useState<number | null>(null);
  const [pulsePhase, setPulsePhase] = useState(0);

  const safeTarget = Math.max(60, targetSeconds || 1500);
  const progress = Math.max(0, Math.min(1, sessionTime / safeTarget));
  const pct = Math.round(progress * 100);
  const remainingSec = Math.max(0, safeTarget - sessionTime);

  const completedFocusCount = useMemo(
    () => todaySessions.filter(s => s.type !== 'break' && !s.isDistraction && (s.duration || 0) >= 60).length,
    [todaySessions]
  );

  const activeStage = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < STAGES.length; i++) {
      if (progress >= STAGES[i].threshold) idx = i;
    }
    return STAGES[idx];
  }, [progress]);

  // Keep canvas palette synchronized with live CSS variables whenever theme/color changes
  useEffect(() => {
    const refresh = () => setTokens(readThemeTokens());
    refresh();
    const obs = new MutationObserver(refresh);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme', 'data-accent', 'data-palette'],
    });
    window.addEventListener('storage', refresh);
    return () => {
      obs.disconnect();
      window.removeEventListener('storage', refresh);
    };
  }, []);

  // Track container width for crisp pixel alignment
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const w = Math.floor(entries[0]?.contentRect?.width || 320);
      if (w >= 140) setCanvasWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Gentle 2Hz pixel cursor blink only while timer is actively running
  useEffect(() => {
    if (!isRunning) {
      setPulsePhase(0);
      return;
    }
    const id = window.setInterval(() => {
      setPulsePhase(p => (p + 1) % 4);
    }, 450);
    return () => window.clearInterval(id);
  }, [isRunning]);

  // Draw crisp monochrome pixel-grid progress map
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(180, canvasWidth);
    const cssH = 34;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, cssW, cssH);

    // Subtle monochrome pixel matrix backdrop
    const step = 4;
    ctx.fillStyle = tokens.line;
    ctx.globalAlpha = 0.42;
    for (let x = 4; x < cssW - 4; x += step * 2) {
      for (let y = 5; y < cssH - 4; y += step * 2) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    // Horizontal pixel track spanning 5 stage nodes
    const padX = 12;
    const trackY = 16;
    const trackW = cssW - padX * 2;
    const cellPitch = 5;
    const cellSize = 3;
    const totalCells = Math.max(10, Math.floor(trackW / cellPitch));
    const filledCells = Math.round(totalCells * progress);

    for (let i = 0; i < totalCells; i++) {
      const cx = Math.round(padX + i * cellPitch);
      const isFilled = i < filledCells;
      const isHead = isRunning && i === Math.min(totalCells - 1, filledCells);
      if (isFilled) {
        ctx.fillStyle = tokens.ink;
        ctx.globalAlpha = 0.88;
        ctx.fillRect(cx, trackY, cellSize, cellSize);
      } else if (isHead) {
        ctx.fillStyle = tokens.ink;
        ctx.globalAlpha = pulsePhase % 2 === 0 ? 0.95 : 0.35;
        ctx.fillRect(cx, trackY - 1, cellSize, cellSize + 2);
      } else {
        ctx.fillStyle = tokens.line;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(cx, trackY + 1, cellSize, 1);
      }
    }
    ctx.globalAlpha = 1;

    // Draw 5 geometric pixel milestone nodes
    STAGES.forEach((st, idx) => {
      const nx = Math.round(padX + st.threshold * trackW);
      const reached = progress >= st.threshold - 0.001;
      const isHovered = hoveredStage === idx;
      const isCurrent = activeStage.id === idx;

      // Outer halo pixel frame for hovered or current milestone
      if (isHovered || (isCurrent && isRunning)) {
        ctx.strokeStyle = tokens.ink;
        ctx.globalAlpha = isHovered ? 0.6 : 0.35;
        ctx.lineWidth = 1;
        ctx.strokeRect(nx - 5.5, trackY - 4.5, 12, 12);
        ctx.globalAlpha = 1;
      }

      // Square pixel node (solid monochrome ink when reached, surface+border when pending)
      ctx.fillStyle = reached ? tokens.ink : tokens.canvas;
      ctx.fillRect(nx - 3, trackY - 2, 7, 7);
      ctx.strokeStyle = reached ? tokens.ink : tokens.ink3;
      ctx.globalAlpha = reached ? 1 : 0.55;
      ctx.lineWidth = 1;
      ctx.strokeRect(nx - 3.5, trackY - 2.5, 8, 8);

      // Inner bright core pixel on active node
      if (isCurrent) {
        ctx.fillStyle = reached ? tokens.canvas : tokens.ink;
        ctx.globalAlpha = 1;
        ctx.fillRect(nx - 1, trackY, 3, 3);
      }
      ctx.globalAlpha = 1;
    });
  }, [canvasWidth, tokens, progress, isRunning, pulsePhase, hoveredStage, activeStage.id]);

  const inspectedStage = hoveredStage !== null ? STAGES[hoveredStage] : activeStage;
  const inspectedSec = Math.round(inspectedStage.threshold * safeTarget);

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left - 12) / Math.max(1, rect.width - 24)));
    let best = 0;
    let bestD = Infinity;
    STAGES.forEach((s, i) => {
      const d = Math.abs(s.threshold - rel);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHoveredStage(prev => (prev === best ? prev : best));
  };

  return (
    <div
      data-estudio-stage-map=""
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 5,
        padding: '10px 14px 9px',
        borderRadius: 12,
        background: 'var(--canvas)',
        border: '1px solid var(--line)',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* Compact monochrome header strip */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 16 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span
            style={{
              width: 6,
              height: 6,
              background: isRunning ? 'var(--ink)' : 'var(--ink-3)',
              opacity: isRunning ? 1 : 0.55,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              fontWeight: 620,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              color: 'var(--ink)',
              whiteSpace: 'nowrap',
            }}
          >
            {mode === 'descanso' ? 'Pausa' : `Etapa ${inspectedStage.code}`} · {inspectedStage.label}
          </span>
          <span
            style={{
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              color: 'var(--ink-3)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {hoveredStage !== null
              ? `Hito ${fmtMinsShort(inspectedSec)}`
              : remainingSec > 0
                ? `Restan ${fmtMinsShort(remainingSec)}`
                : 'Objetivo completado'}
          </span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {completedFocusCount > 0 && (
            <span
              title={`${completedFocusCount} ${completedFocusCount === 1 ? 'bloque completado hoy' : 'bloques completados hoy'}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                fontSize: 9.5,
                fontFamily: 'var(--font-mono)',
                color: 'var(--ink-3)',
              }}
            >
              {Array.from({ length: Math.min(6, completedFocusCount) }).map((_, i) => (
                <span key={i} style={{ width: 4, height: 4, background: 'var(--ink-2)', display: 'inline-block' }} />
              ))}
              {completedFocusCount > 6 && <span>+{completedFocusCount - 6}</span>}
            </span>
          )}
          <span
            style={{
              fontSize: 10,
              fontFamily: 'var(--font-mono)',
              fontWeight: 640,
              color: 'var(--ink)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {pct}%
          </span>
        </div>
      </div>

      {/* Crisp monochrome pixel-grid stage canvas */}
      <div
        ref={wrapRef}
        style={{
          width: '100%',
          height: 34,
          borderRadius: 7,
          background: 'var(--surface-1)',
          border: '1px solid var(--line-soft)',
          overflow: 'hidden',
        }}
      >
        <canvas
          ref={canvasRef}
          onMouseMove={handleCanvasMove}
          onMouseLeave={() => setHoveredStage(null)}
          style={{ width: '100%', height: 34, display: 'block', cursor: 'crosshair', imageRendering: 'pixelated' }}
        />
      </div>

      {/* Subtle 5-stage index row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
        {STAGES.map((st, idx) => {
          const reached = progress >= st.threshold - 0.001;
          const isHot = hoveredStage === idx || (hoveredStage === null && activeStage.id === idx);
          return (
            <span
              key={st.code}
              onMouseEnter={() => setHoveredStage(idx)}
              onMouseLeave={() => setHoveredStage(null)}
              style={{
                fontSize: 9,
                fontFamily: 'var(--font-mono)',
                fontWeight: isHot ? 650 : 500,
                color: isHot ? 'var(--ink)' : reached ? 'var(--ink-2)' : 'var(--ink-3)',
                opacity: isHot || reached ? 1 : 0.65,
                cursor: 'default',
                userSelect: 'none',
              }}
            >
              {st.code}
            </span>
          );
        })}
      </div>
    </div>
  );
};

export default StudyForestRPG;
