import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  Menu, Lock, Unlock, Hand, MousePointer, Square, Diamond, Circle,
  ArrowRight, Minus, Pencil, Type, Image as ImageIcon,
  Undo2, Redo2, ZoomIn, ZoomOut, FolderOpen, Save,
  ImageDown, Trash2, Copy, ArrowUp, ArrowDown, Plus, FileText,
  Layers, X, Check, Magnet, Search, Star, FileCode2,
  AlignLeft, AlignCenter, AlignRight, TrendingUp
} from 'lucide-react';
import 'katex/dist/katex.min.css';
import { useAppSlice } from '../../store/AppContext';
import { pluginsStore } from '../../lib/pluginsStore';
import {
  renderKatexHtml,
  buildCartesianGraphModel,
} from '../../lib/pizarraMath';
import toast from 'react-hot-toast';
import WestColorPicker from '../ui/WestColorPicker';
import { loadBoardProjects, saveBoardProjects } from '../../lib/boardProjects';
import { saveBlobWithDialog, saveTextWithDialog } from '../../lib/fileExport';
import './pizarra.css';

export type ExcaliTool =
  | 'hand'
  | 'select'
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'text'
  | 'image'
  | 'eraser'
  | 'laser';

export type ExcaliFillStyle = 'hachure' | 'cross-hatch' | 'solid';
export type ExcaliStrokeStyle = 'solid' | 'dashed' | 'dotted';
export type ExcaliRoundness = 'sharp' | 'round';
export type ExcaliRoughness = 0 | 1 | 2;
export type ExcaliFontFamily = 'hand' | 'sans' | 'mono';
export type ExcaliTextAlign = 'left' | 'center' | 'right';
export type ExcaliBgPattern = 'none' | 'dots' | 'grid' | 'lines';

export interface ExcaliElement {
  id: string;
  type: 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'freedraw' | 'text' | 'image' | 'math' | 'graph';
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  fillColor: string;
  fillStyle: ExcaliFillStyle;
  strokeWidth: number;
  strokeStyle: ExcaliStrokeStyle;
  roughness: ExcaliRoughness;
  roundness: ExcaliRoundness;
  opacity: number;
  seed: number;
  text?: string;
  fontSize?: number;
  fontFamily?: ExcaliFontFamily;
  textAlign?: ExcaliTextAlign;
  points?: { x: number; y: number }[];
  imageData?: string;
  latex?: string;
  graphExpr?: string;
  graphRange?: number;
}

export interface ExcaliBoardDoc {
  id: string;
  title: string;
  updatedAt: string;
  canvasBg: string;
  showDots: boolean;
  bgPattern?: ExcaliBgPattern;
  folder?: string;
  pinned?: boolean;
  mathMode?: boolean;
  elements: ExcaliElement[];
}

const STORAGE_KEY = 'west_angu_excalidraw_v1';
let pendingBoardSave: Promise<boolean> = Promise.resolve(true);

const STROKE_SWATCHES = ['#1e1e1e', '#e03131', '#2f9e44', '#1971c2', '#f08c00'];
const STROKE_SWATCHES_DARK = ['#f1f3f5', '#ff6b6b', '#51cf66', '#4dabf7', '#fcc419'];
const FILL_SWATCHES = ['transparent', '#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99'];
const CANVAS_BG_SWATCHES = [
  { id: 'auto', color: 'auto', label: 'Tema actual' },
  { id: '#ffffff', color: '#ffffff', label: 'Blanco' },
  { id: '#f8f9fa', color: '#f8f9fa', label: 'Gris claro' },
  { id: '#f5faff', color: '#f5faff', label: 'Azul suave' },
  { id: '#fffce8', color: '#fffce8', label: 'Crema' },
  { id: '#121212', color: '#121212', label: 'Oscuro' },
];

type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'end';

function CleanEraserIcon({ size = 16, strokeWidth = 1.75 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <path d="M15.8 3.6a2.4 2.4 0 0 1 3.4 0l1.2 1.2a2.4 2.4 0 0 1 0 3.4l-9.2 9.2a2 2 0 0 1-1.4.6H6.2a2 2 0 0 1-1.4-.6l-1.2-1.2a2.4 2.4 0 0 1 0-3.4z" />
      <path d="m11.5 7.9 4.6 4.6" />
      <path d="M4.5 20h15" opacity="0.65" />
    </svg>
  );
}

function LaserPointerIcon({ size = 16, strokeWidth = 1.75 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6.5" cy="6.5" r="2.2" fill="currentColor" stroke="none" />
      <path d="M6.5 2v1.6M2 6.5h1.6M3.4 3.4l1.1 1.1M9.8 3.4l-1.1 1.1M3.4 9.8l1.1-1.1" />
      <path d="M9.5 9.5 20 20" strokeWidth={strokeWidth + 0.5} />
      <path d="M13.5 13.5 17 17" strokeWidth={strokeWidth + 1.4} />
    </svg>
  );
}

function getFontFamilyCss(ff?: ExcaliFontFamily): string {
  if (ff === 'sans') return "'Geist', 'Inter', system-ui, -apple-system, sans-serif";
  if (ff === 'mono') return "'Cascadia Code', 'JetBrains Mono', ui-monospace, monospace";
  return "'Virgil', 'Caveat', 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive";
}

function resolveBgPattern(board?: ExcaliBoardDoc): ExcaliBgPattern {
  if (!board) return 'none';
  if (board.bgPattern === 'none' || board.bgPattern === 'dots' || board.bgPattern === 'grid' || board.bgPattern === 'lines') {
    return board.bgPattern;
  }
  return board.showDots ? 'dots' : 'none';
}

let textMeasureCtx: CanvasRenderingContext2D | null = null;
function measureTextBox(text: string, fontSize: number, fontFamily?: ExcaliFontFamily): { width: number; height: number } {
  const lines = (text || ' ').split('\n');
  const lineH = Math.round(fontSize * 1.32);
  if (!textMeasureCtx && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    textMeasureCtx = c.getContext('2d');
  }
  let maxW = 0;
  if (textMeasureCtx) {
    textMeasureCtx.font = `400 ${fontSize}px ${getFontFamilyCss(fontFamily)}`;
    for (const line of lines) {
      const m = textMeasureCtx.measureText(line || ' ');
      if (m.width > maxW) maxW = m.width;
    }
  } else {
    for (const line of lines) {
      maxW = Math.max(maxW, line.length * fontSize * 0.62);
    }
  }
  return {
    width: Math.max(48, Math.ceil(maxW + 18)),
    height: Math.max(lineH + 10, lines.length * lineH + 10),
  };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestElement(el: ExcaliElement, wx: number, wy: number, radius = 10, exactStrokeOnly = false): boolean {
  const pad = Math.max(radius, (el.strokeWidth || 2) / 2 + (exactStrokeOnly ? 4 : 6));
  if (el.type === 'arrow' || el.type === 'line') {
    return distToSegment(wx, wy, el.x, el.y, el.x + el.width, el.y + el.height) <= pad;
  }
  if (el.type === 'freedraw') {
    const pts = el.points || [];
    if (pts.length === 0) return false;
    if (pts.length === 1) return Math.hypot(wx - (el.x + pts[0].x), wy - (el.y + pts[0].y)) <= pad;
    for (let i = 1; i < pts.length; i++) {
      const d = distToSegment(
        wx,
        wy,
        el.x + pts[i - 1].x,
        el.y + pts[i - 1].y,
        el.x + pts[i].x,
        el.y + pts[i].y
      );
      if (d <= pad) return true;
    }
    return false;
  }
  const b = getElementBounds(el);
  if (exactStrokeOnly && el.fillColor === 'transparent' && !el.text?.trim()) {
    if (el.type === 'rectangle') {
      const x1 = b.x, y1 = b.y, x2 = b.x + b.width, y2 = b.y + b.height;
      return (
        distToSegment(wx, wy, x1, y1, x2, y1) <= pad ||
        distToSegment(wx, wy, x2, y1, x2, y2) <= pad ||
        distToSegment(wx, wy, x2, y2, x1, y2) <= pad ||
        distToSegment(wx, wy, x1, y2, x1, y1) <= pad
      );
    }
    if (el.type === 'diamond') {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const top = [cx, b.y] as const;
      const right = [b.x + b.width, cy] as const;
      const bottom = [cx, b.y + b.height] as const;
      const left = [b.x, cy] as const;
      return (
        distToSegment(wx, wy, top[0], top[1], right[0], right[1]) <= pad ||
        distToSegment(wx, wy, right[0], right[1], bottom[0], bottom[1]) <= pad ||
        distToSegment(wx, wy, bottom[0], bottom[1], left[0], left[1]) <= pad ||
        distToSegment(wx, wy, left[0], left[1], top[0], top[1]) <= pad
      );
    }
    if (el.type === 'ellipse') {
      const rx = Math.max(1, b.width / 2), ry = Math.max(1, b.height / 2);
      const cx = b.x + rx, cy = b.y + ry;
      const nx = (wx - cx) / rx, ny = (wy - cy) / ry;
      const rNorm = Math.hypot(nx, ny);
      if (rNorm === 0) return false;
      const approxDist = Math.abs(rNorm - 1) * Math.min(rx, ry);
      return approxDist <= pad;
    }
  }
  const tightPad = exactStrokeOnly ? Math.min(pad, 6) : pad;
  return wx >= b.x - tightPad && wx <= b.x + b.width + tightPad && wy >= b.y - tightPad && wy <= b.y + b.height + tightPad;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSeed(): number {
  return Math.floor(Math.random() * 2147483647) + 1;
}

function getElementBounds(el: ExcaliElement) {
  if (el.type === 'arrow' || el.type === 'line') {
    const minX = Math.min(el.x, el.x + el.width);
    const minY = Math.min(el.y, el.y + el.height);
    const maxX = Math.max(el.x, el.x + el.width);
    const maxY = Math.max(el.y, el.y + el.height);
    return {
      x: minX,
      y: minY,
      width: Math.max(12, maxX - minX),
      height: Math.max(12, maxY - minY),
    };
  }
  if (el.type === 'freedraw') {
    const pts = el.points || [{ x: 0, y: 0 }];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (!Number.isFinite(minX)) return { x: el.x, y: el.y, width: 20, height: 20 };
    return {
      x: el.x + minX,
      y: el.y + minY,
      width: Math.max(12, maxX - minX),
      height: Math.max(12, maxY - minY),
    };
  }
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

function roughSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  roughness: ExcaliRoughness,
  rand: () => number
): string {
  if (roughness === 0) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 2) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const amp = roughness === 1 ? Math.min(2.4, len * 0.018) : Math.min(4.6, len * 0.032);
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const mx = (x1 + x2) / 2 + nx * (rand() - 0.5) * amp * 2;
  const my = (y1 + y2) / 2 + ny * (rand() - 0.5) * amp * 2;
  const jx2 = x2 + (rand() - 0.5) * amp * 0.7;
  const jy2 = y2 + (rand() - 0.5) * amp * 0.7;
  const p1 = `M ${x1 + (rand() - 0.5) * amp * 0.5} ${y1 + (rand() - 0.5) * amp * 0.5} Q ${mx} ${my} ${jx2} ${jy2}`;
  if (roughness === 1) return p1;
  const mx2 = (x1 + x2) / 2 + nx * (rand() - 0.5) * amp * 2.2;
  const my2 = (y1 + y2) / 2 + ny * (rand() - 0.5) * amp * 2.2;
  return `${p1} M ${x1 + (rand() - 0.5) * amp} ${y1 + (rand() - 0.5) * amp} Q ${mx2} ${my2} ${x2 + (rand() - 0.5) * amp} ${y2 + (rand() - 0.5) * amp}`;
}

function buildRoughShapePaths(el: ExcaliElement): { fillPath: string; strokePath: string } {
  const w = el.width;
  const h = el.height;
  const rand = mulberry32(el.seed || 17);
  const r = el.roundness === 'round' ? Math.min(18, w * 0.18, h * 0.18) : 0;

  if (el.type === 'rectangle') {
    const fillPath =
      r > 0
        ? `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`
        : `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`;
    if (el.roughness === 0) return { fillPath, strokePath: fillPath };
    const top = roughSegment(r, 0, w - r, 0, el.roughness, rand);
    const right = roughSegment(w, r, w, h - r, el.roughness, rand);
    const bottom = roughSegment(w - r, h, r, h, el.roughness, rand);
    const left = roughSegment(0, h - r, 0, r, el.roughness, rand);
    const corners =
      r > 0
        ? `M 0 ${r} Q 0 0 ${r} 0 M ${w - r} 0 Q ${w} 0 ${w} ${r} M ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} M ${r} ${h} Q 0 ${h} 0 ${h - r}`
        : '';
    return { fillPath, strokePath: `${top} ${right} ${bottom} ${left} ${corners}` };
  }

  if (el.type === 'diamond') {
    const cx = w / 2;
    const cy = h / 2;
    const fillPath = `M ${cx} 0 L ${w} ${cy} L ${cx} ${h} L 0 ${cy} Z`;
    if (el.roughness === 0) return { fillPath, strokePath: fillPath };
    return {
      fillPath,
      strokePath: [
        roughSegment(cx, 0, w, cy, el.roughness, rand),
        roughSegment(w, cy, cx, h, el.roughness, rand),
        roughSegment(cx, h, 0, cy, el.roughness, rand),
        roughSegment(0, cy, cx, 0, el.roughness, rand),
      ].join(' '),
    };
  }

  // ellipse
  const rx = w / 2;
  const ry = h / 2;
  const fillPath = `M ${rx} 0 A ${rx} ${ry} 0 1 1 ${rx - 0.01} 0 Z`;
  if (el.roughness === 0) return { fillPath, strokePath: fillPath };
  const steps = 20;
  const passes = el.roughness === 2 ? 2 : 1;
  const amp = el.roughness === 1 ? 1.8 : 3.2;
  let d = '';
  for (let p = 0; p < passes; p++) {
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const jitter = 1 + (rand() - 0.5) * (amp / Math.max(18, Math.min(rx, ry)));
      pts.push({
        x: rx + Math.cos(a) * rx * jitter,
        y: ry + Math.sin(a) * ry * jitter,
      });
    }
    d += pts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ') + ' ';
  }
  return { fillPath, strokePath: d };
}

function boardColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && CSS.supports('color', value) && !/[<>&"'\\]/.test(value) ? value : fallback;
}

function boardCoordinate(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(-1e7, Math.min(1e7, value)) : fallback;
}

function migrateElement(raw: any): ExcaliElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawType = String(raw.type || 'rectangle');
  const type: ExcaliElement['type'] =
    rawType === 'diamond' ||
    rawType === 'ellipse' ||
    rawType === 'arrow' ||
    rawType === 'line' ||
    rawType === 'freedraw' ||
    rawType === 'text' ||
    rawType === 'image' ||
    rawType === 'math' ||
    rawType === 'graph'
      ? rawType
      : 'rectangle';
  return {
    id: String(raw.id || 'el-' + crypto.randomUUID().slice(0, 8)),
    type,
    x: boardCoordinate(raw.x),
    y: boardCoordinate(raw.y),
    width: type === 'line' || type === 'arrow' ? boardCoordinate(raw.width, 90)
      : Math.max(0, boardCoordinate(raw.width, type === 'graph' ? 380 : 120)),
    height: type === 'line' || type === 'arrow' ? boardCoordinate(raw.height)
      : Math.max(0, boardCoordinate(raw.height, type === 'graph' ? 270 : 80)),
    strokeColor: boardColor(raw.strokeColor, '#1e1e1e'),
    fillColor: boardColor(raw.fillColor ?? raw.backgroundColor, 'transparent'),
    fillStyle: raw.fillStyle === 'solid' || raw.fillStyle === 'cross-hatch' ? raw.fillStyle : 'hachure',
    strokeWidth: Math.max(0, Math.min(100, boardCoordinate(raw.strokeWidth, 2))),
    strokeStyle: raw.strokeStyle === 'dashed' || raw.strokeStyle === 'dotted' ? raw.strokeStyle : 'solid',
    roughness: raw.roughness === 0 || raw.roughness === 2 ? raw.roughness : 1,
    roundness: raw.roundness === 'sharp' ? 'sharp' : 'round',
    opacity: typeof raw.opacity === 'number' ? raw.opacity : 100,
    seed: Number(raw.seed) || makeSeed(),
    text: typeof raw.text === 'string' ? raw.text : undefined,
    fontSize: typeof raw.fontSize === 'number' ? raw.fontSize : 20,
    fontFamily: raw.fontFamily === 'sans' || raw.fontFamily === 'mono' ? raw.fontFamily : 'hand',
    textAlign: raw.textAlign === 'center' || raw.textAlign === 'right' ? raw.textAlign : 'left',
    points: Array.isArray(raw.points) ? raw.points.filter((point: unknown) => point && typeof point === 'object')
      .map((point: any) => ({ x: boardCoordinate(point.x ?? point[0]), y: boardCoordinate(point.y ?? point[1]) })) : undefined,
    imageData: typeof raw.imageData === 'string' ? raw.imageData : undefined,
    latex: typeof raw.latex === 'string' ? raw.latex : undefined,
    graphExpr: typeof raw.graphExpr === 'string' ? raw.graphExpr : undefined,
    graphRange: typeof raw.graphRange === 'number' ? raw.graphRange : undefined,
  };
}

function simplifyRdp(pts: Array<{ x: number; y: number }>, epsilon: number): Array<{ x: number; y: number }> {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let maxIdx = 0;
  const start = pts[0];
  const end = pts[pts.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    let dist: number;
    if (lenSq < 1e-6) {
      dist = Math.hypot(p.x - start.x, p.y - start.y);
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / lenSq));
      dist = Math.hypot(p.x - (start.x + t * dx), p.y - (start.y + t * dy));
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyRdp(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyRdp(pts.slice(maxIdx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

function chaikinSmooth(pts: Array<{ x: number; y: number }>, iterations = 1): Array<{ x: number; y: number }> {
  if (pts.length < 3) return pts;
  let curr = pts;
  for (let iter = 0; iter < iterations; iter++) {
    const next: Array<{ x: number; y: number }> = [curr[0]];
    for (let i = 0; i < curr.length - 1; i++) {
      const a = curr[i];
      const b = curr[i + 1];
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

function pointsToSmoothSvgPath(pts: Array<{ x: number; y: number }>, offsetX = 0, offsetY = 0): string {
  if (!pts || pts.length === 0) return '';
  if (pts.length === 1) {
    const x = pts[0].x + offsetX;
    const y = pts[0].y + offsetY;
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.1).toFixed(1)} ${(y + 0.1).toFixed(1)}`;
  }
  if (pts.length === 2) {
    const x0 = pts[0].x + offsetX;
    const y0 = pts[0].y + offsetY;
    const x1 = pts[1].x + offsetX;
    const y1 = pts[1].y + offsetY;
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  let d = `M ${(pts[0].x + offsetX).toFixed(1)} ${(pts[0].y + offsetY).toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const px = pts[i].x + offsetX;
    const py = pts[i].y + offsetY;
    const nx = pts[i + 1].x + offsetX;
    const ny = pts[i + 1].y + offsetY;
    const midX = (px + nx) * 0.5;
    const midY = (py + ny) * 0.5;
    d += ` Q ${px.toFixed(1)} ${py.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const lastX = pts[pts.length - 1].x + offsetX;
  const lastY = pts[pts.length - 1].y + offsetY;
  d += ` L ${lastX.toFixed(1)} ${lastY.toFixed(1)}`;
  return d;
}

function createEmptyBoard(idx = 1, folder = 'General'): ExcaliBoardDoc {
  const cfg = pluginsStore.getPluginConfig('pizarra');
  const bgPat: ExcaliBgPattern =
    cfg.defaultBg === 'dots' || cfg.defaultBg === 'grid' || cfg.defaultBg === 'lines'
      ? cfg.defaultBg
      : 'none';
  return {
    id: 'board-' + crypto.randomUUID().slice(0, 8),
    title: idx === 1 ? 'Sin título' : `Proyecto ${idx}`,
    updatedAt: new Date().toISOString(),
    canvasBg: 'auto',
    showDots: bgPat === 'dots',
    bgPattern: bgPat,
    folder,
    pinned: false,
    mathMode: false,
    elements: [],
  };
}

function loadBoards(): ExcaliBoardDoc[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [createEmptyBoard(1)];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [createEmptyBoard(1)];
    return parsed.map((b: any, i: number) => {
      const legacyDots = typeof b.showDots === 'boolean' ? b.showDots : Boolean(b.showGrid);
      const bgPattern: ExcaliBgPattern =
        b.bgPattern === 'none' || b.bgPattern === 'dots' || b.bgPattern === 'grid' || b.bgPattern === 'lines'
          ? b.bgPattern
          : legacyDots
            ? 'dots'
            : 'none';
      return {
        id: String(b.id || `board-${i + 1}`),
        title: String(b.title || `Proyecto ${i + 1}`),
        updatedAt: String(b.updatedAt || new Date().toISOString()),
        canvasBg: boardColor(b.canvasBg, 'auto'),
        showDots: bgPattern === 'dots',
        bgPattern,
        folder: typeof b.folder === 'string' && b.folder ? b.folder : 'General',
        pinned: Boolean(b.pinned),
        mathMode: Boolean(b.mathMode),
        elements: Array.isArray(b.elements)
          ? b.elements.map(migrateElement).filter((x: ExcaliElement | null): x is ExcaliElement => Boolean(x))
          : [],
      };
    });
  } catch {
    return [createEmptyBoard(1)];
  }
}

function isDarkThemeActive(): boolean {
  const t = document.documentElement.dataset.theme;
  if (t === 'claro' || t === 'pastel' || t === 'dia') return false;
  return true;
}

const SHAPES_MARK = 'west-board-shapes';
const isTypingTarget = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

export default function ExcalidrawBoard() {
  const { addNote, settings } = useAppSlice(['addNote', 'settings']);
  const pluginCfg = pluginsStore.getPluginConfig('pizarra');
  const [isDark, setIsDark] = useState<boolean>(isDarkThemeActive);

  useEffect(() => {
    const syncTheme = () => setIsDark(isDarkThemeActive());
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const [boards, setBoards] = useState<ExcaliBoardDoc[]>([]);
  const [projectsReady, setProjectsReady] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [activeBoardId, setActiveBoardId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem('west_pizarra_active_board_v1');
      if (savedId && boards.some(b => b.id === savedId)) return savedId;
    } catch { /* ignore */ }
    return boards[0]?.id || 'board-1';
  });
  const [tool, setTool] = useState<ExcaliTool>('select');
  // Mantener herramienta activa siempre hasta que el usuario cambie de opción (Esc o V/1 vuelve a seleccionar)
  const [toolLocked, setToolLocked] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('west_pizarra_tool_lock_v2');
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch { /* ignore */ }
    return true;
  });
  const toggleToolLocked = useCallback(() => {
    setToolLocked(prev => {
      const next = !prev;
      try { localStorage.setItem('west_pizarra_tool_lock_v2', String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');

  // Style Inspector Defaults
  const [strokeColor, setStrokeColor] = useState<string>(() => (isDarkThemeActive() ? '#f1f3f5' : '#1e1e1e'));
  const [fillColor, setFillColor] = useState<string>('transparent');
  const [fillStyle, setFillStyle] = useState<ExcaliFillStyle>('hachure');
  const [strokeWidth, setStrokeWidth] = useState<number>(() => Number(pluginCfg.defaultStrokeWidth) || 2.5);
  const [strokeStyle, setStrokeStyle] = useState<ExcaliStrokeStyle>('solid');
  const [roughness, setRoughness] = useState<ExcaliRoughness>(() => {
    const r = Number(pluginCfg.roughness);
    return r === 0 || r === 2 ? r : 1;
  });
  const [roundness, setRoundness] = useState<ExcaliRoundness>('round');
  const [opacity, setOpacity] = useState<number>(100);
  const [fontSize, setFontSize] = useState<number>(20);
  const [fontFamily, setFontFamily] = useState<ExcaliFontFamily>('hand');
  const [textAlign, setTextAlign] = useState<ExcaliTextAlign>('left');

  useEffect(() => {
    setStrokeColor(prev => {
      if (isDark && prev === '#1e1e1e') return '#f1f3f5';
      if (!isDark && prev === '#f1f3f5') return '#1e1e1e';
      return prev;
    });
  }, [isDark]);

  // Overlays & Project Gallery State
  const [menuOpen, setMenuOpen] = useState(false);
  const [boardsOpen, setBoardsOpen] = useState(false);
  const [boardSearch, setBoardSearch] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState<Date>(() => new Date());
  const [spacePressed, setSpacePressed] = useState(false);

  // Cursor & Laser Pointer State
  const cursorPreviewRef = useRef<HTMLDivElement>(null);
  const cursorReadoutRef = useRef<HTMLSpanElement>(null);
  const [laserTrail, setLaserTrail] = useState<{ x: number; y: number; ts: number }[]>([]);
  const laserDrawingRef = useRef(false);

  // Pan & Zoom + Marquee
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [history, setHistory] = useState<ExcaliElement[][]>([]);
  const [future, setFuture] = useState<ExcaliElement[][]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const boardsRef = useRef<HTMLDivElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  const interactionRef = useRef<{
    mode: 'pan' | 'move' | 'resize' | 'create' | 'freedraw' | 'marquee' | 'erase';
    startX: number;
    startY: number;
    lastX?: number;
    lastY?: number;
    origPanX?: number;
    origPanY?: number;
    elementId?: string;
    resizeDir?: ResizeDir;
    origElements?: Map<string, ExcaliElement>;
    origEl?: ExcaliElement;
    prevSnapshot?: ExcaliElement[];
    snapshotSaved?: boolean;
  } | null>(null);
  const pointerFrame = useRef(0);
  const queuedPointer = useRef<React.PointerEvent | null>(null);
  useEffect(() => () => cancelAnimationFrame(pointerFrame.current), []);

  const activeBoard = useMemo(
    () => boards.find(b => b.id === activeBoardId) || boards[0],
    [boards, activeBoardId]
  );

  const selectedElements = useMemo(
    () => activeBoard?.elements.filter(e => selectedIds.includes(e.id)) || [],
    [activeBoard, selectedIds]
  );
  const primarySelected = selectedElements.length === 1 ? selectedElements[0] : selectedElements[0] || null;

  const pendingBoards = useRef(boards);
  const savedBoards = useRef<ExcaliBoardDoc[]>([]);
  const storageOpen = useRef(false);
  useEffect(() => {
    let alive = true;
    void pendingBoardSave.then(loadBoardProjects).then(stored => {
      if (!alive) return;
      const initial = stored?.length ? stored : loadBoards();
      let selected: string | null = null;
      try { selected = localStorage.getItem('west_pizarra_active_board_v1'); } catch { /* optional preference */ }
      savedBoards.current = stored ?? [];
      storageOpen.current = true;
      setBoards(initial);
      setActiveBoardId(initial.find(board => board.id === selected)?.id ?? initial[0].id);
      setProjectsReady(true);
    }).catch(() => {
      if (!alive) return;
      setBoards(loadBoards());
      setSaveFailed(true);
      setProjectsReady(true);
    });
    return () => { alive = false; };
  }, []);

  const persistBoards = useCallback((showTimestamp: boolean) => {
    if (!storageOpen.current) return Promise.resolve(false);
    pendingBoardSave = pendingBoardSave.then(async () => {
      if (!storageOpen.current) return false;
      const snapshot = pendingBoards.current;
      if (snapshot === savedBoards.current) return true;
      try {
        await saveBoardProjects(snapshot, savedBoards.current);
        savedBoards.current = snapshot;
        if (showTimestamp) {
          setLastSavedAt(new Date());
          setSaveFailed(false);
        }
        return true;
      } catch {
        if (showTimestamp) setSaveFailed(true);
        return false;
      }
    });
    return pendingBoardSave;
  }, []);

  useLayoutEffect(() => { pendingBoards.current = boards; }, [boards]);
  useEffect(() => {
    if (!projectsReady || interactionRef.current) return;
    const timer = window.setTimeout(() => { void persistBoards(true); }, 180);
    return () => window.clearTimeout(timer);
  }, [boards, persistBoards, projectsReady]);
  useEffect(() => {
    const flush = () => { persistBoards(false); };
    const onVisibility = () => { if (document.hidden) flush(); };
    const onPurge = (event: Event) => {
      if ((event as CustomEvent).detail?.id === 'pizarra') storageOpen.current = false;
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('west:purge-plugin-content', onPurge);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('west:purge-plugin-content', onPurge);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [persistBoards]);

  const prevBoardIdRef = useRef<string>(activeBoardId);
  useEffect(() => {
    try {
      if (projectsReady && activeBoardId) localStorage.setItem('west_pizarra_active_board_v1', activeBoardId);
    } catch { /* ignore */ }
    if (prevBoardIdRef.current !== activeBoardId) {
      prevBoardIdRef.current = activeBoardId;
      setHistory([]);
      setFuture([]);
      setSelectedIds([]);
      setEditingId(null);
      setEditingText('');
      setMarquee(null);
    }
  }, [activeBoardId, projectsReady]);

  // Smooth fade-out for laser pointer trail
  useEffect(() => {
    if (laserTrail.length === 0) return;
    let raf = 0;
    const tick = () => {
      const now = Date.now();
      setLaserTrail(prev => {
        const next = prev.filter(pt => now - pt.ts < 720);
        return next.length === prev.length ? prev : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [laserTrail.length > 0]);

  const resetView = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setPan({ x: Math.round(rect.width / 2), y: Math.round(rect.height / 2) });
    setZoom(1);
  }, []);

  useEffect(() => {
    resetView();
  }, [activeBoardId, projectsReady, resetView]);

  // Close popups on outside click
  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [menuOpen]);

  const updateBoard = useCallback(
    (updater: (b: ExcaliBoardDoc) => ExcaliBoardDoc, recordHistory = true) => {
      setBoards(prev =>
        prev.map(b => {
          if (b.id !== activeBoard?.id) return b;
          if (recordHistory) {
            setHistory(h => [...h.slice(-39), b.elements]);
            setFuture([]);
          }
          return { ...updater(b), updatedAt: new Date().toISOString() };
        })
      );
    },
    [activeBoard?.id]
  );

  const pushHistorySnapshot = useCallback((els: ExcaliElement[]) => {
    setHistory(h => [...h.slice(-39), els]);
    setFuture([]);
  }, []);

  const handleUndo = useCallback(() => {
    if (!history.length || !activeBoard) return;
    const prev = history[history.length - 1];
    setHistory(h => h.slice(0, -1));
    setFuture(f => [activeBoard.elements, ...f]);
    updateBoard(b => ({ ...b, elements: prev }), false);
    setSelectedIds([]);
  }, [history, activeBoard, updateBoard]);

  const handleRedo = useCallback(() => {
    if (!future.length || !activeBoard) return;
    const next = future[0];
    setFuture(f => f.slice(1));
    setHistory(h => [...h, activeBoard.elements]);
    updateBoard(b => ({ ...b, elements: next }), false);
    setSelectedIds([]);
  }, [future, activeBoard, updateBoard]);

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const set = new Set(selectedIds);
    updateBoard(b => ({ ...b, elements: b.elements.filter(e => !set.has(e.id)) }));
    setSelectedIds([]);
  }, [selectedIds, updateBoard]);

  const duplicateSelected = useCallback(() => {
    if (!selectedElements.length) return;
    const copies = selectedElements.map(el => ({
      ...el,
      id: 'el-' + crypto.randomUUID().slice(0, 8),
      seed: makeSeed(),
      x: el.x + 22,
      y: el.y + 22,
    }));
    updateBoard(b => ({ ...b, elements: [...b.elements, ...copies] }));
    setSelectedIds(copies.map(c => c.id));
  }, [selectedElements, updateBoard]);

  const bringForward = useCallback(() => {
    if (!selectedIds.length) return;
    const set = new Set(selectedIds);
    updateBoard(b => {
      const rest = b.elements.filter(e => !set.has(e.id));
      const picked = b.elements.filter(e => set.has(e.id));
      return { ...b, elements: [...rest, ...picked] };
    });
  }, [selectedIds, updateBoard]);

  const sendBackward = useCallback(() => {
    if (!selectedIds.length) return;
    const set = new Set(selectedIds);
    updateBoard(b => {
      const picked = b.elements.filter(e => set.has(e.id));
      const rest = b.elements.filter(e => !set.has(e.id));
      return { ...b, elements: [...picked, ...rest] };
    });
  }, [selectedIds, updateBoard]);

  const applyStylePatch = useCallback(
    (patch: Partial<ExcaliElement>) => {
      if (patch.strokeColor !== undefined) setStrokeColor(patch.strokeColor);
      if (patch.fillColor !== undefined) setFillColor(patch.fillColor);
      if (patch.fillStyle !== undefined) setFillStyle(patch.fillStyle);
      if (patch.strokeWidth !== undefined) setStrokeWidth(patch.strokeWidth);
      if (patch.strokeStyle !== undefined) setStrokeStyle(patch.strokeStyle);
      if (patch.roughness !== undefined) setRoughness(patch.roughness);
      if (patch.roundness !== undefined) setRoundness(patch.roundness);
      if (patch.opacity !== undefined) setOpacity(patch.opacity);
      if (patch.fontSize !== undefined) setFontSize(patch.fontSize);
      if (patch.fontFamily !== undefined) setFontFamily(patch.fontFamily);
      if (patch.textAlign !== undefined) setTextAlign(patch.textAlign);
      const targetIds = editingId ? [editingId] : selectedIds;
      if (targetIds.length) {
        const set = new Set(targetIds);
        updateBoard(b => ({
          ...b,
          elements: b.elements.map(el => {
            if (!set.has(el.id)) return el;
            const merged = { ...el, ...patch };
            if (merged.type === 'text' && (patch.fontSize !== undefined || patch.fontFamily !== undefined)) {
              const txt = el.id === editingId ? editingText : (merged.text || '');
              const dims = measureTextBox(txt || 'Texto', merged.fontSize || 20, merged.fontFamily);
              return { ...merged, width: Math.max(dims.width, 48), height: dims.height };
            }
            return merged;
          }),
        }));
      }
    },
    [selectedIds, editingId, editingText, updateBoard]
  );

  // Keyboard shortcuts for Pizarra
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (e.key === 'Escape') {
        setSelectedIds([]);
        setEditingId(null);
        setMenuOpen(false);
        setBoardsOpen(false);
        setTool('select');
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length) {
          e.preventDefault();
          deleteSelected();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void persistBoards(true).then(saved => {
          if (saved) toast.success('Proyecto guardado');
          else toast.error('No se pudo guardar el tablero.');
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedIds.length) {
          e.preventDefault();
          duplicateSelected();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (activeBoard) setSelectedIds(activeBoard.elements.map(el => el.id));
        return;
      }
      const nudge = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
      if (nudge && selectedIds.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        updateBoard(
          b => ({ ...b, elements: b.elements.map(el => (selectedIds.includes(el.id) ? { ...el, x: el.x + nudge[0] * step, y: el.y + nudge[1] * step } : el)) }),
          !e.repeat
        );
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'h') setTool('hand');
        else if (k === 'v' || k === '1') setTool('select');
        else if (k === 'r' || k === '2') setTool('rectangle');
        else if (k === 'd' || k === '3') setTool('diamond');
        else if (k === 'o' || k === '4') setTool('ellipse');
        else if (k === 'a' || k === '5') setTool('arrow');
        else if (k === 'l' || k === '6') setTool('line');
        else if (k === 'p' || k === '7') setTool('freedraw');
        else if (k === 't' || k === '8') setTool('text');
        else if (k === '9') imageInputRef.current?.click();
        else if (k === 'e' || k === '0') setTool('eraser');
        else if (k === 'z') setTool('laser');
        else if (k === 'g') {
          setSnapToGrid(v => {
            const next = !v;
            toast(next ? 'Ajuste a cuadrícula activado' : 'Ajuste a cuadrícula desactivado');
            return next;
          });
        }
        else if (k === 'q') toggleToolLocked();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [selectedIds, activeBoard, persistBoards, deleteSelected, duplicateSelected, handleUndo, handleRedo, toggleToolLocked]);

  const copiedShapes = useRef<ExcaliElement[]>([]);
  const clipboardRef = useRef<{ copy: (e: ClipboardEvent) => void; paste: (e: ClipboardEvent) => void } | null>(null);
  clipboardRef.current = {
    copy: e => {
      if (isTypingTarget() || !selectedElements.length || !e.clipboardData) return;
      e.preventDefault();
      copiedShapes.current = selectedElements;
      e.clipboardData.setData('text/plain', SHAPES_MARK);
    },
    paste: e => {
      if (isTypingTarget() || !e.clipboardData) return;
      if (e.clipboardData.getData('text/plain') === SHAPES_MARK && copiedShapes.current.length) {
        e.preventDefault();
        const copies = copiedShapes.current.map(el => ({ ...el, id: 'el-' + crypto.randomUUID().slice(0, 8), seed: makeSeed(), x: el.x + 22, y: el.y + 22 }));
        copiedShapes.current = copies; // pasting again cascades instead of stacking
        updateBoard(b => ({ ...b, elements: [...b.elements, ...copies] }));
        setSelectedIds(copies.map(c => c.id));
        return;
      }
      const image = Array.from(e.clipboardData.files).find(file => file.type.startsWith('image/'));
      if (image) {
        e.preventDefault();
        addImageFile(image);
      }
    },
  };
  useEffect(() => {
    const copy = (e: ClipboardEvent) => clipboardRef.current?.copy(e);
    const paste = (e: ClipboardEvent) => clipboardRef.current?.paste(e);
    window.addEventListener('copy', copy);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('copy', copy);
      window.removeEventListener('paste', paste);
    };
  }, []);

  const snapCoord = useCallback(
    (v: number) => (snapToGrid ? Math.round(v / 20) * 20 : Math.round(v)),
    [snapToGrid]
  );

  const screenToWorld = (clientX: number, clientY: number, applySnap = false) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const rawX = (clientX - rect.left - pan.x) / zoom;
    const rawY = (clientY - rect.top - pan.y) / zoom;
    return {
      x: applySnap ? snapCoord(rawX) : Math.round(rawX),
      y: applySnap ? snapCoord(rawY) : Math.round(rawY),
    };
  };

  const handleLiveTextChange = useCallback(
    (nextVal: string) => {
      setEditingText(nextVal);
      if (!editingId) return;
      updateBoard(
        b => ({
          ...b,
          elements: b.elements.map(item => {
            if (item.id !== editingId) return item;
            if (item.type === 'text') {
              const dims = measureTextBox(nextVal || ' ', item.fontSize || 20, item.fontFamily);
              return { ...item, text: nextVal, width: dims.width, height: dims.height };
            }
            return { ...item, text: nextVal };
          }),
        }),
        false
      );
    },
    [editingId, updateBoard]
  );

  const commitTextEdit = useCallback(() => {
    if (!editingId) return;
    const targetId = editingId;
    const val = editingText;
    const existing = activeBoard?.elements.find(item => item.id === targetId);
    updateBoard(b => ({
      ...b,
      elements: val.trim()
        ? b.elements.map(item => {
            if (item.id !== targetId) return item;
            if (item.type === 'text') {
              const dims = measureTextBox(val, item.fontSize || 20, item.fontFamily);
              return { ...item, text: val, width: dims.width, height: dims.height };
            }
            return { ...item, text: val };
          })
        : b.elements.filter(item => !(item.id === targetId && item.type === 'text')),
    }));
    if (!val.trim()) {
      setSelectedIds(prev => prev.filter(id => id !== targetId));
    }
    setEditingId(null);
  }, [editingId, editingText, activeBoard, updateBoard]);

  const eraseAlongSegment = useCallback(
    (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      _clientX: number,
      _clientY: number,
      act: NonNullable<typeof interactionRef.current>
    ) => {
      const dist = Math.hypot(x2 - x1, y2 - y1);
      const steps = Math.max(1, Math.min(20, Math.ceil(dist / 6)));
      const hitIds = new Set<string>();
      const radius = Math.max(8, 10 / zoom);

      // Comprobación geométrica precisa sobre el trazo real (nunca sobre el bounding-box DOM completo)
      const currentEls = activeBoard?.elements || [];
      for (const el of currentEls) {
        if (hitIds.has(el.id)) continue;
        for (let s = 0; s <= steps; s++) {
          const t = steps === 0 ? 1 : s / steps;
          const px = x1 + (x2 - x1) * t;
          const py = y1 + (y2 - y1) * t;
          if (hitTestElement(el, px, py, radius, true)) {
            hitIds.add(el.id);
            break;
          }
        }
      }

      if (hitIds.size > 0) {
        if (!act.snapshotSaved) {
          pushHistorySnapshot(act.prevSnapshot || currentEls);
          act.snapshotSaved = true;
        }
        updateBoard(
          b => ({ ...b, elements: b.elements.filter(el => !hitIds.has(el.id)) }),
          false
        );
        setSelectedIds(prev => prev.filter(id => !hitIds.has(id)));
      }
    },
    [activeBoard?.elements, zoom, pushHistorySnapshot, updateBoard]
  );

  const handlePointerDown = (e: React.PointerEvent) => {
    if (editingId) {
      commitTextEdit();
      if (tool !== 'text') return;
    }
    const world = screenToWorld(e.clientX, e.clientY, tool !== 'laser' && tool !== 'hand' && tool !== 'select' && tool !== 'eraser');
    if (e.button === 0 || e.button === 1) e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'hand' || spacePressed || e.button === 1) {
      interactionRef.current = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    if (tool === 'laser') {
      laserDrawingRef.current = true;
      const pt = screenToWorld(e.clientX, e.clientY, false);
      setLaserTrail(prev => [...prev.slice(-48), { x: pt.x, y: pt.y, ts: Date.now() }]);
      return;
    }

    if (tool === 'eraser') {
      e.preventDefault();
      const rawWorld = screenToWorld(e.clientX, e.clientY, false);
      const act: NonNullable<typeof interactionRef.current> = {
        mode: 'erase',
        startX: rawWorld.x,
        startY: rawWorld.y,
        lastX: rawWorld.x,
        lastY: rawWorld.y,
        prevSnapshot: activeBoard?.elements ? [...activeBoard.elements] : [],
        snapshotSaved: false,
      };
      interactionRef.current = act;
      eraseAlongSegment(rawWorld.x, rawWorld.y, rawWorld.x, rawWorld.y, e.clientX, e.clientY, act);
      return;
    }

    if (tool === 'select') {
      const resizeHandle = (e.target as HTMLElement).closest('[data-resize-dir]') as HTMLElement | null;
      if (resizeHandle && primarySelected) {
        const dir = resizeHandle.getAttribute('data-resize-dir') as ResizeDir;
        pushHistorySnapshot(activeBoard.elements);
        interactionRef.current = {
          mode: 'resize',
          startX: world.x,
          startY: world.y,
          elementId: primarySelected.id,
          resizeDir: dir,
          origEl: { ...primarySelected },
          snapshotSaved: true,
        };
        return;
      }

      const targetEl = (e.target as HTMLElement).closest('[data-excali-id]') as HTMLElement | null;
      const hitId = targetEl?.getAttribute('data-excali-id') || null;

      if (hitId) {
        let nextSel = selectedIds;
        if (e.shiftKey) {
          nextSel = selectedIds.includes(hitId)
            ? selectedIds.filter(id => id !== hitId)
            : [...selectedIds, hitId];
          setSelectedIds(nextSel);
        } else if (!selectedIds.includes(hitId)) {
          nextSel = [hitId];
          setSelectedIds(nextSel);
        }

        const origMap = new Map<string, ExcaliElement>();
        for (const el of activeBoard.elements) {
          if (nextSel.includes(el.id)) origMap.set(el.id, { ...el });
        }
        interactionRef.current = {
          mode: 'move',
          startX: world.x,
          startY: world.y,
          origElements: origMap,
          snapshotSaved: false,
        };
      } else {
        setSelectedIds([]);
        setMarquee({ x: world.x, y: world.y, w: 0, h: 0 });
        interactionRef.current = {
          mode: 'marquee',
          startX: world.x,
          startY: world.y,
        };
      }
      return;
    }

    if (tool === 'image') {
      imageInputRef.current?.click();
      return;
    }

    // Create new element on canvas
    const id = 'el-' + crypto.randomUUID().slice(0, 8);
    if (tool === 'freedraw') {
      pushHistorySnapshot(activeBoard.elements);
      const newEl: ExcaliElement = {
        id,
        type: 'freedraw',
        x: world.x,
        y: world.y,
        width: 1,
        height: 1,
        strokeColor,
        fillColor: 'transparent',
        fillStyle,
        strokeWidth,
        strokeStyle,
        roughness,
        roundness,
        opacity,
        seed: makeSeed(),
        points: [{ x: 0, y: 0 }],
      };
      updateBoard(b => ({ ...b, elements: [...b.elements, newEl] }), false);
      interactionRef.current = {
        mode: 'freedraw',
        startX: world.x,
        startY: world.y,
        elementId: id,
        origEl: newEl,
        snapshotSaved: true,
      };
      return;
    }

    if (tool === 'text') {
      e.preventDefault();
      // If clicking an existing text element with the Text tool, edit it directly (Excalidraw behavior)
      const targetEl = (e.target as HTMLElement).closest('[data-excali-id]') as HTMLElement | null;
      const hitId = targetEl?.getAttribute('data-excali-id');
      const existingText = hitId ? activeBoard.elements.find(el => el.id === hitId && el.type === 'text') : null;
      if (existingText) {
        setSelectedIds([existingText.id]);
        setEditingId(existingText.id);
        setEditingText(existingText.text || '');
        requestAnimationFrame(() => textAreaRef.current?.focus());
        return;
      }

      const initDims = measureTextBox(' ', fontSize, fontFamily);
      const newEl: ExcaliElement = {
        id,
        type: 'text',
        x: world.x,
        y: Math.round(world.y - initDims.height / 2),
        width: Math.max(80, initDims.width),
        height: initDims.height,
        strokeColor,
        fillColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth,
        strokeStyle: 'solid',
        roughness: 0,
        roundness: 'sharp',
        opacity,
        seed: makeSeed(),
        text: '',
        fontSize,
        fontFamily,
        textAlign,
      };
      updateBoard(b => ({ ...b, elements: [...b.elements, newEl] }));
      setSelectedIds([id]);
      setEditingId(id);
      setEditingText('');
      if (!toolLocked) setTool('select');
      requestAnimationFrame(() => textAreaRef.current?.focus());
      return;
    }

    pushHistorySnapshot(activeBoard.elements);
    const newEl: ExcaliElement = {
      id,
      type: tool,
      x: world.x,
      y: world.y,
      width: 2,
      height: 2,
      strokeColor,
      fillColor,
      fillStyle,
      strokeWidth,
      strokeStyle,
      roughness,
      roundness,
      opacity,
      seed: makeSeed(),
    };
    updateBoard(b => ({ ...b, elements: [...b.elements, newEl] }), false);
    setSelectedIds([id]);
    interactionRef.current = {
      mode: 'create',
      startX: world.x,
      startY: world.y,
      elementId: id,
      origEl: newEl,
      snapshotSaved: true,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const rawWorld = screenToWorld(e.clientX, e.clientY, false);
    const preview = cursorPreviewRef.current;
    if (preview) {
      preview.style.visibility = 'visible';
      preview.style.transform = `translate3d(${rawWorld.x}px, ${rawWorld.y}px, 0)`;
    }
    const readout = cursorReadoutRef.current;
    if (readout) {
      const label = snapToGrid ? `${snapCoord(rawWorld.x)}, ${snapCoord(rawWorld.y)}` : `${rawWorld.x}, ${rawWorld.y}`;
      if (readout.textContent !== label) readout.textContent = label;
    }

    if (tool === 'laser' && laserDrawingRef.current) {
      setLaserTrail(prev => [...prev.slice(-48), { x: rawWorld.x, y: rawWorld.y, ts: Date.now() }]);
      return;
    }

    const act = interactionRef.current;
    if (!act) return;

    if (act.mode === 'erase') {
      const lx = act.lastX ?? rawWorld.x;
      const ly = act.lastY ?? rawWorld.y;
      eraseAlongSegment(lx, ly, rawWorld.x, rawWorld.y, e.clientX, e.clientY, act);
      act.lastX = rawWorld.x;
      act.lastY = rawWorld.y;
      return;
    }

    if (act.mode === 'pan') {
      setPan({
        x: (act.origPanX || 0) + (e.clientX - act.startX),
        y: (act.origPanY || 0) + (e.clientY - act.startY),
      });
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY, act.mode !== 'marquee' && act.mode !== 'freedraw');

    if (act.mode === 'marquee') {
      const x = Math.min(act.startX, world.x);
      const y = Math.min(act.startY, world.y);
      const w = Math.abs(world.x - act.startX);
      const h = Math.abs(world.y - act.startY);
      setMarquee({ x, y, w, h });
      return;
    }

    if (act.mode === 'freedraw' && act.elementId) {
      const relX = world.x - act.startX;
      const relY = world.y - act.startY;
      updateBoard(
        b => ({
          ...b,
          elements: b.elements.map(el => {
            if (el.id !== act.elementId) return el;
            const prevPts = el.points || [];
            const last = prevPts[prevPts.length - 1];
            if (!last) return { ...el, points: [{ x: relX, y: relY }] };
            const dx = relX - last.x;
            const dy = relY - last.y;
            if (dx * dx + dy * dy < 2.56) return el;
            const alpha = 0.44;
            const sx = last.x + dx * alpha;
            const sy = last.y + dy * alpha;
            return { ...el, points: [...prevPts, { x: sx, y: sy }] };
          }),
        }),
        false
      );
      return;
    }

    if (act.mode === 'move' && act.origElements) {
      const dx = world.x - act.startX;
      const dy = world.y - act.startY;
      if (!act.snapshotSaved && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) {
        pushHistorySnapshot(activeBoard.elements);
        act.snapshotSaved = true;
      }
      updateBoard(
        b => ({
          ...b,
          elements: b.elements.map(el => {
            const orig = act.origElements!.get(el.id);
            if (!orig) return el;
            const nx = snapToGrid ? snapCoord(orig.x + dx) : orig.x + dx;
            const ny = snapToGrid ? snapCoord(orig.y + dy) : orig.y + dy;
            return { ...el, x: nx, y: ny };
          }),
        }),
        false
      );
      return;
    }

    if (act.mode === 'create' && act.origEl && act.elementId) {
      const dx = world.x - act.startX;
      const dy = world.y - act.startY;
      updateBoard(
        b => ({
          ...b,
          elements: b.elements.map(el => {
            if (el.id !== act.elementId) return el;
            if (el.type === 'arrow' || el.type === 'line') {
              return { ...el, width: dx, height: dy };
            }
            const x = dx < 0 ? world.x : act.startX;
            const y = dy < 0 ? world.y : act.startY;
            return {
              ...el,
              x,
              y,
              width: Math.max(12, Math.abs(dx)),
              height: Math.max(12, Math.abs(dy)),
            };
          }),
        }),
        false
      );
      return;
    }

    if (act.mode === 'resize' && act.origEl && act.elementId && act.resizeDir) {
      const dx = world.x - act.startX;
      const dy = world.y - act.startY;
      const o = act.origEl;
      const dir = act.resizeDir;
      updateBoard(
        b => ({
          ...b,
          elements: b.elements.map(el => {
            if (el.id !== act.elementId) return el;
            if (el.type === 'arrow' || el.type === 'line') {
              return { ...el, width: o.width + dx, height: o.height + dy };
            }
            // Excalidraw-style proportional font-size scaling on corner drag for text elements
            if (el.type === 'text' && (dir === 'nw' || dir === 'ne' || dir === 'se' || dir === 'sw')) {
              const signX = dir.includes('e') ? 1 : -1;
              const signY = dir.includes('s') ? 1 : -1;
              const scaleW = Math.max(0.35, (o.width + signX * dx) / Math.max(24, o.width));
              const scaleH = Math.max(0.35, (o.height + signY * dy) / Math.max(20, o.height));
              const scale = (scaleW + scaleH) / 2;
              const origFs = o.fontSize || 20;
              const nextFs = Math.max(11, Math.min(120, Math.round(origFs * scale)));
              const dims = measureTextBox(el.text || ' ', nextFs, el.fontFamily);
              const nx = dir.includes('w') ? o.x + (o.width - dims.width) : o.x;
              const ny = dir.includes('n') ? o.y + (o.height - dims.height) : o.y;
              return { ...el, x: nx, y: ny, width: dims.width, height: dims.height, fontSize: nextFs };
            }
            let nx = o.x;
            let ny = o.y;
            let nw = o.width;
            let nh = o.height;
            if (dir.includes('e')) nw = Math.max(24, o.width + dx);
            if (dir.includes('s')) nh = Math.max(20, o.height + dy);
            if (dir.includes('w')) {
              const nextW = Math.max(24, o.width - dx);
              nx = o.x + (o.width - nextW);
              nw = nextW;
            }
            if (dir.includes('n')) {
              const nextH = Math.max(20, o.height - dy);
              ny = o.y + (o.height - nextH);
              nh = nextH;
            }
            return { ...el, x: nx, y: ny, width: nw, height: nh };
          }),
        }),
        false
      );
    }
  };

  const handlePointerUp = () => {
    if (pointerFrame.current) {
      cancelAnimationFrame(pointerFrame.current);
      pointerFrame.current = 0;
      const pending = queuedPointer.current;
      queuedPointer.current = null;
      if (pending) handlePointerMove(pending);
    }
    laserDrawingRef.current = false;
    const act = interactionRef.current;
    if (!act) return;

    if (act.mode === 'marquee' && marquee && activeBoard) {
      if (marquee.w > 4 || marquee.h > 4) {
        const hits = activeBoard.elements
          .filter(el => {
            const b = getElementBounds(el);
            return (
              b.x < marquee.x + marquee.w &&
              b.x + b.width > marquee.x &&
              b.y < marquee.y + marquee.h &&
              b.y + b.height > marquee.y
            );
          })
          .map(e => e.id);
        setSelectedIds(hits);
      }
      setMarquee(null);
    }

    if (act.mode === 'create' && act.elementId) {
      updateBoard(b => ({
        ...b,
        elements: b.elements.map(el => {
          if (el.id !== act.elementId) return el;
          if (el.type === 'arrow' || el.type === 'line') {
            return Math.hypot(el.width, el.height) < 10 ? { ...el, width: 110, height: 0 } : el;
          }
          return el.width < 14 && el.height < 14 ? { ...el, width: 120, height: 84 } : el;
        }),
      }), false);
      if (!toolLocked) setTool('select');
    }

    if (act.mode === 'freedraw' && act.elementId) {
      const finishedId = act.elementId;
      updateBoard(
        b => ({
          ...b,
          elements: b.elements.map(el => {
            if (el.id !== finishedId || !el.points || el.points.length < 3) return el;
            const simplified = simplifyRdp(el.points, 0.85);
            const smoothed = chaikinSmooth(simplified);
            return { ...el, points: smoothed };
          }),
        }),
        false
      );
      // Mantener el lápiz activo para escritura continua sin cambiar a selección
    }

    interactionRef.current = null;
    window.setTimeout(() => { void persistBoards(true); }, 0);
  };

  const handleImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) addImageFile(file);
  };

  const addImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = ev => {
      const src = ev.target?.result as string;
      if (!src) return;
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, 360 / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale) || 220;
        const h = Math.round(img.height * scale) || 160;
        const rect = containerRef.current?.getBoundingClientRect();
        const cx = rect ? Math.round((rect.width / 2 - pan.x) / zoom - w / 2) : -w / 2;
        const cy = rect ? Math.round((rect.height / 2 - pan.y) / zoom - h / 2) : -h / 2;
        const id = 'el-' + crypto.randomUUID().slice(0, 8);
        const newEl: ExcaliElement = {
          id,
          type: 'image',
          x: cx,
          y: cy,
          width: w,
          height: h,
          strokeColor: 'transparent',
          fillColor: 'transparent',
          fillStyle: 'solid',
          strokeWidth: 0,
          strokeStyle: 'solid',
          roughness: 0,
          roundness: 'round',
          opacity: 100,
          seed: makeSeed(),
          imageData: src,
        };
        updateBoard(b => ({ ...b, elements: [...b.elements, newEl] }));
        setSelectedIds([id]);
        if (!toolLocked) setTool('select');
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  const exportJson = async (board = activeBoard) => {
    if (!board) return;
    setMenuOpen(false);
    const saved = await saveTextWithDialog(JSON.stringify(board), {
      defaultName: `${board.title || 'Pizarra'}.pizarra.json`, mime: 'application/json',
      filters: [{ name: 'Proyecto de Pizarra', extensions: ['json'] }],
    });
    if (saved) toast.success('Proyecto exportado');
  };

  const exportSvg = async (board = activeBoard) => {
    if (!board) return;
    const els = board.elements;
    const pad = 36;
    let minX = 0, minY = 0, maxX = 800, maxY = 500;
    if (els.length > 0) {
      minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
      for (const el of els) {
        const b = getElementBounds(el);
        if (b.x < minX) minX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.x + b.width > maxX) maxX = b.x + b.width;
        if (b.y + b.height > maxY) maxY = b.y + b.height;
      }
    }
    const width = Math.max(320, Math.round(maxX - minX + pad * 2));
    const height = Math.max(240, Math.round(maxY - minY + pad * 2));
    const bgHex =
      board.canvasBg && board.canvasBg !== 'auto'
        ? board.canvasBg
        : isDark ? '#121212' : '#ffffff';

    const nodes = els.map(el => {
      const op = (el.opacity ?? 100) / 100;
      const dash = el.strokeStyle === 'dashed' ? '8 6' : el.strokeStyle === 'dotted' ? '2 5' : '';
      const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
      if (el.type === 'arrow' || el.type === 'line') {
        const x1 = el.x, y1 = el.y, x2 = el.x + el.width, y2 = el.y + el.height;
        const angle = Math.atan2(el.height, el.width);
        const hl = 12;
        const hx1 = x2 - hl * Math.cos(angle - Math.PI / 6);
        const hy1 = y2 - hl * Math.sin(angle - Math.PI / 6);
        const hx2 = x2 - hl * Math.cos(angle + Math.PI / 6);
        const hy2 = y2 - hl * Math.sin(angle + Math.PI / 6);
        return `<g opacity="${op}" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}" fill="none" stroke-linecap="round"${dashAttr}><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>${el.type === 'arrow' ? `<path d="M ${hx1} ${hy1} L ${x2} ${y2} L ${hx2} ${hy2}" stroke-linejoin="round"/>` : ''}</g>`;
      }
      if (el.type === 'freedraw' && el.points?.length) {
        const d = el.points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${el.x + p.x} ${el.y + p.y}`).join(' ');
        return `<path d="${d}" opacity="${op}" fill="none" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`;
      }
      const fill = el.fillColor === 'transparent' ? 'none' : el.fillColor;
      const shape = el.type === 'ellipse'
        ? `<ellipse cx="${el.x + el.width / 2}" cy="${el.y + el.height / 2}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${fill}" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}"${dashAttr}/>`
        : el.type === 'diamond'
          ? `<polygon points="${el.x + el.width / 2},${el.y} ${el.x + el.width},${el.y + el.height / 2} ${el.x + el.width / 2},${el.y + el.height} ${el.x},${el.y + el.height / 2}" fill="${fill}" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}"${dashAttr}/>`
          : el.type === 'rectangle'
            ? `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${el.roundness === 'round' ? 10 : 0}" fill="${fill}" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}"${dashAttr}/>`
            : '';
      const fs = el.fontSize || 20;
      const lineH = Math.round(fs * 1.32);
      const align = el.type === 'text' ? (el.textAlign || 'left') : 'center';
      const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
      const tx = align === 'left' ? el.x + 6 : align === 'right' ? el.x + el.width - 6 : el.x + el.width / 2;
      const rawLines = (el.text || '').split('\n');
      const startY = el.y + el.height / 2 - ((rawLines.length - 1) * lineH) / 2;
      const fontAttr = getFontFamilyCss(el.fontFamily).replace(/"/g, '&quot;');
      const txt = el.text
        ? `<text x="${tx}" y="${startY}" fill="${el.strokeColor}" font-family="${fontAttr}" font-size="${fs}" font-weight="400" text-anchor="${anchor}" dominant-baseline="central">${rawLines
            .map((ln, idx) => {
              const esc = ln.replace(/&/g, '&amp;').replace(/</g, '&lt;');
              return `<tspan x="${tx}" dy="${idx === 0 ? 0 : lineH}">${esc || ' '}</tspan>`;
            })
            .join('')}</text>`
        : '';
      return `<g opacity="${op}">${shape}${txt}</g>`;
    }).join('');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX - pad} ${minY - pad} ${width} ${height}" width="${width}" height="${height}"><rect x="${minX - pad}" y="${minY - pad}" width="${width}" height="${height}" fill="${bgHex}"/>${nodes}</svg>`;
    setMenuOpen(false);
    const saved = await saveTextWithDialog(svg, {
      defaultName: `${board.title || 'Pizarra'}.svg`, mime: 'image/svg+xml',
      filters: [{ name: 'Vector SVG', extensions: ['svg'] }],
    });
    if (saved) toast.success('Vector SVG exportado');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}'));
        if (!Array.isArray(parsed?.elements)) throw new Error('Proyecto sin elementos');
        const elements = parsed.elements.filter((element: any) => !element?.isDeleted)
          .map(migrateElement).filter((x: ExcaliElement | null): x is ExcaliElement => Boolean(x));
        const elementIds = new Set<string>();
        for (const element of elements) {
          if (elementIds.has(element.id)) element.id = crypto.randomUUID();
          elementIds.add(element.id);
        }
        const id = 'board-' + crypto.randomUUID().slice(0, 8);
        const doc: ExcaliBoardDoc = {
          id,
          title: String(parsed.title || file.name.replace(/\.(pizarra|excalidraw)(\.json)?$/i, '') || 'Importado'),
          updatedAt: new Date().toISOString(),
          canvasBg: boardColor(parsed.canvasBg ?? parsed.appState?.viewBackgroundColor, 'auto'),
          showDots: Boolean(parsed.showDots),
          bgPattern:
            parsed.bgPattern === 'none' || parsed.bgPattern === 'dots' || parsed.bgPattern === 'grid' || parsed.bgPattern === 'lines'
              ? parsed.bgPattern
              : parsed.showDots
                ? 'dots'
                : 'none',
          folder: typeof parsed.folder === 'string' && parsed.folder ? parsed.folder : 'General',
          pinned: Boolean(parsed.pinned),
          mathMode: Boolean(parsed.mathMode),
          elements,
        };
        setBoards(prev => [doc, ...prev]);
        setActiveBoardId(id);
        setMenuOpen(false);
        toast.success('Proyecto importado');
      } catch {
        toast.error('Archivo de proyecto inválido');
      }
    };
    reader.onerror = () => toast.error('No se pudo leer el proyecto');
    if (file.size > 64 * 1024 * 1024) toast.error('El proyecto supera los 64 MB');
    else reader.readAsText(file);
  };

  const exportPng = async (strokesOnly = false) => {
    if (!activeBoard) return;
    const els = strokesOnly
      ? activeBoard.elements.filter(el => el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow')
      : activeBoard.elements;
    if (strokesOnly && !els.length) { toast.error('No hay trazos para exportar'); return; }
    const pad = 40;
    let minX = 0, minY = 0, maxX = 800, maxY = 500;
    if (els.length > 0) {
      minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
      for (const el of els) {
        const b = getElementBounds(el);
        if (b.x < minX) minX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.x + b.width > maxX) maxX = b.x + b.width;
        if (b.y + b.height > maxY) maxY = b.y + b.height;
      }
    }
    const width = Math.max(320, Math.round(maxX - minX + pad * 2));
    const height = Math.max(240, Math.round(maxY - minY + pad * 2));
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 8192 / Math.max(width, height), Math.sqrt(24_000_000 / (width * height)));
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    const bgHex =
      activeBoard.canvasBg && activeBoard.canvasBg !== 'auto'
        ? activeBoard.canvasBg
        : isDark
          ? '#121212'
          : '#ffffff';
    if (!strokesOnly) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.translate(-minX + pad, -minY + pad);

    for (const el of els) {
      ctx.save();
      ctx.globalAlpha = (el.opacity ?? 100) / 100;
      ctx.strokeStyle = el.strokeColor;
      ctx.fillStyle = el.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : el.fillColor;
      ctx.lineWidth = el.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (el.strokeStyle === 'dashed') ctx.setLineDash([8, 6]);
      else if (el.strokeStyle === 'dotted') ctx.setLineDash([2, 5]);

      if (el.type === 'rectangle') {
        if (el.fillColor !== 'transparent') ctx.fillRect(el.x, el.y, el.width, el.height);
        ctx.strokeRect(el.x, el.y, el.width, el.height);
      } else if (el.type === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(el.x + el.width / 2, el.y + el.height / 2, el.width / 2, el.height / 2, 0, 0, Math.PI * 2);
        if (el.fillColor !== 'transparent') ctx.fill();
        ctx.stroke();
      } else if (el.type === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(el.x + el.width / 2, el.y);
        ctx.lineTo(el.x + el.width, el.y + el.height / 2);
        ctx.lineTo(el.x + el.width / 2, el.y + el.height);
        ctx.lineTo(el.x, el.y + el.height / 2);
        ctx.closePath();
        if (el.fillColor !== 'transparent') ctx.fill();
        ctx.stroke();
      } else if (el.type === 'line' || el.type === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(el.x, el.y);
        ctx.lineTo(el.x + el.width, el.y + el.height);
        ctx.stroke();
        if (el.type === 'arrow') {
          const angle = Math.atan2(el.height, el.width);
          const hl = 12;
          ctx.beginPath();
          ctx.moveTo(el.x + el.width - hl * Math.cos(angle - Math.PI / 6), el.y + el.height - hl * Math.sin(angle - Math.PI / 6));
          ctx.lineTo(el.x + el.width, el.y + el.height);
          ctx.lineTo(el.x + el.width - hl * Math.cos(angle + Math.PI / 6), el.y + el.height - hl * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
        }
      } else if (el.type === 'freedraw' && el.points?.length) {
        ctx.beginPath();
        if (el.points.length === 1) {
          ctx.fillStyle = el.strokeColor;
          ctx.arc(el.x + el.points[0].x, el.y + el.points[0].y, el.strokeWidth / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        el.points.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(el.x + p.x, el.y + p.y);
          else ctx.lineTo(el.x + p.x, el.y + p.y);
        });
        ctx.stroke();
      }

      if (el.text && !strokesOnly) {
        const fs = el.fontSize || 20;
        const lineH = Math.round(fs * 1.32);
        const align = el.type === 'text' ? (el.textAlign || 'left') : 'center';
        ctx.fillStyle = el.strokeColor;
        ctx.font = `400 ${fs}px ${getFontFamilyCss(el.fontFamily)}`;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        const lines = el.text.split('\n');
        const tx =
          align === 'left'
            ? el.x + 6
            : align === 'right'
              ? el.x + el.width - 6
              : el.x + el.width / 2;
        const startY = el.y + el.height / 2 - ((lines.length - 1) * lineH) / 2;
        lines.forEach((line, i) => ctx.fillText(line, tx, startY + i * lineH));
      }
      ctx.restore();
    }

    setMenuOpen(false);
    try {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Lienzo no exportable');
      const saved = await saveBlobWithDialog(blob, {
        defaultName: `${activeBoard.title || 'Pizarra'}${strokesOnly ? '-trazos' : ''}.png`,
        filters: [{ name: 'Imagen PNG', extensions: ['png'] }],
      });
      if (saved) toast.success('Imagen PNG exportada');
    } catch {
      toast.error('No se pudo preparar la imagen');
    }
  };

  const exportBoardToNotes = () => {
    if (!activeBoard) return;
    const textItems = activeBoard.elements
      .filter(el => el.text && el.text.trim())
      .map(el => `<li>${el.text!.replace(/</g, '&lt;')}</li>`)
      .join('');
    const html = `<h2>${activeBoard.title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</h2><p><em>Diagrama de Pizarra con ${activeBoard.elements.length} elementos</em></p>${textItems ? `<ul>${textItems}</ul>` : '<p>Elementos gráficos guardados.</p>'}`;
    addNote({
      title: `Pizarra: ${activeBoard.title}`,
      subtitle: `${activeBoard.elements.length} elementos`,
      content: html,
      course: 'General',
      courseColor: '#64748b',
      isPinned: false,
      tags: ['pizarra'],
    });
    setMenuOpen(false);
    toast.success('Resumen enviado a Notas');
  };

  const TOOLS: { id: ExcaliTool; label: string; hint: string; icon: React.ComponentType<any> }[] = [
    { id: 'hand', label: 'Desplazar lienzo', hint: 'H', icon: Hand },
    { id: 'select', label: 'Seleccionar', hint: '1', icon: MousePointer },
    { id: 'rectangle', label: 'Rectángulo', hint: '2', icon: Square },
    { id: 'diamond', label: 'Rombo', hint: '3', icon: Diamond },
    { id: 'ellipse', label: 'Elipse', hint: '4', icon: Circle },
    { id: 'arrow', label: 'Flecha', hint: '5', icon: ArrowRight },
    { id: 'line', label: 'Línea', hint: '6', icon: Minus },
    { id: 'freedraw', label: 'Dibujo libre', hint: '7', icon: Pencil },
    { id: 'text', label: 'Texto', hint: '8', icon: Type },
    { id: 'image', label: 'Insertar imagen', hint: '9', icon: ImageIcon },
    { id: 'eraser', label: 'Borrador de precisión', hint: '0', icon: CleanEraserIcon },
    { id: 'laser', label: 'Puntero láser', hint: 'Z', icon: LaserPointerIcon },
  ];

  const editingElement = editingId ? activeBoard?.elements.find(el => el.id === editingId) || null : null;
  const inspectedElement = editingElement || primarySelected;
  const isTextContext = tool === 'text' || inspectedElement?.type === 'text';

  const showInspector =
    selectedIds.length > 0 ||
    editingId !== null ||
    (tool !== 'select' && tool !== 'hand' && tool !== 'eraser' && tool !== 'image' && tool !== 'laser');

  const activeStrokeColor = inspectedElement ? inspectedElement.strokeColor : strokeColor;
  const activeFillColor = inspectedElement ? inspectedElement.fillColor : fillColor;
  const activeFillStyle = inspectedElement ? inspectedElement.fillStyle : fillStyle;
  const activeStrokeWidth = inspectedElement ? inspectedElement.strokeWidth : strokeWidth;
  const activeStrokeStyle = inspectedElement ? inspectedElement.strokeStyle : strokeStyle;
  const activeRoughness = inspectedElement ? inspectedElement.roughness : roughness;
  const activeRoundness = inspectedElement ? inspectedElement.roundness : roundness;
  const activeOpacity = inspectedElement ? inspectedElement.opacity : opacity;
  const activeFontSize = inspectedElement?.fontSize ?? fontSize;
  const activeFontFamily = inspectedElement?.fontFamily ?? fontFamily;
  const activeTextAlign = inspectedElement?.textAlign ?? textAlign;

  const canvasBgStyle =
    activeBoard?.canvasBg && activeBoard.canvasBg !== 'auto' ? activeBoard.canvasBg : 'var(--canvas)';
  const canvasIsDark =
    activeBoard?.canvasBg === '#121212'
      ? true
      : activeBoard?.canvasBg && activeBoard.canvasBg !== 'auto'
        ? false
        : isDark;
  const strokeSwatches = canvasIsDark ? STROKE_SWATCHES_DARK : STROKE_SWATCHES;

  const activeBgPattern = resolveBgPattern(activeBoard);
  const effectivePattern: ExcaliBgPattern =
    activeBgPattern !== 'none' ? activeBgPattern : snapToGrid ? 'dots' : 'none';
  const dotColor = canvasIsDark ? 'rgba(255,255,255,0.17)' : 'rgba(15,23,42,0.18)';
  const gridLineColor = canvasIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const ruledLineColor = canvasIsDark ? 'rgba(255,255,255,0.11)' : 'rgba(59,130,246,0.16)';
  const canvasHintColor = canvasIsDark ? 'rgba(241,245,249,0.44)' : 'rgba(15,23,42,0.38)';

  const canvasBgImage =
    effectivePattern === 'dots'
      ? `radial-gradient(${dotColor} ${snapToGrid ? '1.35px' : '1.1px'}, transparent 1.1px)`
      : effectivePattern === 'grid'
        ? `linear-gradient(to right, ${gridLineColor} 1px, transparent 1px), linear-gradient(to bottom, ${gridLineColor} 1px, transparent 1px)`
        : effectivePattern === 'lines'
          ? `linear-gradient(to bottom, ${ruledLineColor} 1px, transparent 1px)`
          : 'none';
  const canvasBgSize =
    effectivePattern === 'dots'
      ? `${22 * zoom}px ${22 * zoom}px`
      : effectivePattern === 'grid'
        ? `${28 * zoom}px ${28 * zoom}px`
        : effectivePattern === 'lines'
          ? `100% ${Math.max(14, 32 * zoom)}px`
          : undefined;
  const canvasBgPos =
    effectivePattern === 'lines' ? `0px ${pan.y}px` : `${pan.x}px ${pan.y}px`;

  const elementCursor = tool === 'select' && !spacePressed ? 'move' : 'inherit';

  if (!projectsReady) return <p role="status" className="wb-loading">Abriendo Pizarra…</p>;

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: canvasBgStyle,
        color: 'var(--ink)',
        fontFamily: 'var(--font-primary)',
        userSelect: 'none',
      }}
    >
      <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePicked} />
      <input ref={jsonInputRef} type="file" accept=".json,.excalidraw" style={{ display: 'none' }} onChange={handleImportJson} />

      {/* ─── Interactive Infinite Pizarra Canvas ─── */}
      <div
        ref={containerRef}
        className="wb-canvas"
        data-wb-tool={tool}
        data-wb-panning={spacePressed || tool === 'hand' ? '1' : '0'}
        onPointerDown={handlePointerDown}
        onPointerMove={event => {
          queuedPointer.current = event;
          if (pointerFrame.current) return;
          pointerFrame.current = requestAnimationFrame(() => {
            pointerFrame.current = 0;
            const pending = queuedPointer.current;
            queuedPointer.current = null;
            if (pending) handlePointerMove(pending);
          });
        }}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={handlePointerUp}
        onPointerLeave={() => {
          laserDrawingRef.current = false;
          if (cursorPreviewRef.current) cursorPreviewRef.current.style.visibility = 'hidden';
          if (cursorReadoutRef.current) cursorReadoutRef.current.textContent = '';
        }}
        onWheel={e => {
          e.preventDefault();
          if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
            const rect = containerRef.current?.getBoundingClientRect();
            if (!rect) return;
            const factor = e.deltaY < 0 ? 1.08 : 0.92;
            const nextZoom = Math.min(3.5, Math.max(0.2, Number((zoom * factor).toFixed(2))));
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const wx = (mx - pan.x) / zoom;
            const wy = (my - pan.y) / zoom;
            setPan({ x: Math.round(mx - wx * nextZoom), y: Math.round(my - wy * nextZoom) });
            setZoom(nextZoom);
          }
        }}
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'hidden',
          cursor:
            spacePressed || tool === 'hand'
              ? 'grab'
              : tool === 'select'
                ? 'default'
                : tool === 'text'
                  ? 'text'
                  : tool === 'laser'
                    ? 'none'
                    : 'crosshair',
          backgroundImage: canvasBgImage,
          backgroundSize: canvasBgSize,
          backgroundPosition: canvasBgPos,
        }}
      >
        {/* Subtle Empty Canvas Hint */}
        {activeBoard?.elements.length === 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <div style={{ fontSize: 12, color: canvasHintColor, textAlign: 'center', letterSpacing: '0.01em' }}>
              Elige una herramienta (teclas 2 a 8) · Espacio para mover · Rueda para zoom
            </div>
          </div>
        )}

        {/* World Layer */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            width: 1,
            height: 1,
          }}
        >
          {activeBoard?.elements.map(el => {
            const isSelected = selectedIds.includes(el.id);
            const isEditing = editingId === el.id;

            if (el.type === 'arrow' || el.type === 'line') {
              const x2 = el.width;
              const y2 = el.height;
              const angle = Math.atan2(y2, x2);
              const hl = 13;
              const hx1 = x2 - hl * Math.cos(angle - Math.PI / 6);
              const hy1 = y2 - hl * Math.sin(angle - Math.PI / 6);
              const hx2 = x2 - hl * Math.cos(angle + Math.PI / 6);
              const hy2 = y2 - hl * Math.sin(angle + Math.PI / 6);
              const rand = mulberry32(el.seed || 11);
              const linePath = roughSegment(0, 0, x2, y2, el.roughness, rand);
              const dash =
                el.strokeStyle === 'dashed'
                  ? '8 6'
                  : el.strokeStyle === 'dotted'
                    ? '2 6'
                    : undefined;

              return (
                <div
                  key={el.id}
                  data-excali-id={el.id}
                  style={{
                    position: 'absolute',
                    left: el.x,
                    top: el.y,
                    width: 1,
                    height: 1,
                    overflow: 'visible',
                    opacity: (el.opacity ?? 100) / 100,
                    cursor: elementCursor,
                  }}
                >
                  <svg style={{ overflow: 'visible', position: 'absolute', left: 0, top: 0 }} width={1} height={1}>
                    <line x1={0} y1={0} x2={x2} y2={y2} stroke="transparent" strokeWidth={18} />
                    <path
                      d={linePath}
                      fill="none"
                      stroke={el.strokeColor}
                      strokeWidth={el.strokeWidth}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                    />
                    {el.type === 'arrow' && (
                      <path
                        d={`M ${hx1} ${hy1} L ${x2} ${y2} L ${hx2} ${hy2}`}
                        fill="none"
                        stroke={el.strokeColor}
                        strokeWidth={el.strokeWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                  {isSelected && selectedIds.length === 1 && (
                    <>
                      <div
                        style={{
                          position: 'absolute',
                          left: -4,
                          top: -4,
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: '#fff',
                          border: '1.5px solid var(--accent)',
                          pointerEvents: 'none',
                        }}
                      />
                      <div
                        data-resize-dir="end"
                        style={{
                          position: 'absolute',
                          left: x2 - 5,
                          top: y2 - 5,
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: '#fff',
                          border: '2px solid var(--accent)',
                          cursor: 'grab',
                          zIndex: 5,
                        }}
                      />
                    </>
                  )}
                </div>
              );
            }

            if (el.type === 'freedraw') {
              const pts = el.points || [];
              const d = pointsToSmoothSvgPath(pts);
              const bounds = getElementBounds(el);
              return (
                <div
                  key={el.id}
                  data-excali-id={el.id}
                  style={{
                    position: 'absolute',
                    left: el.x,
                    top: el.y,
                    overflow: 'visible',
                    opacity: (el.opacity ?? 100) / 100,
                    cursor: elementCursor,
                  }}
                >
                  <svg style={{ overflow: 'visible' }} width={1} height={1}>
                    <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                    <path
                      d={d}
                      fill="none"
                      stroke={el.strokeColor}
                      strokeWidth={el.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        el.strokeStyle === 'dashed'
                          ? '8 6'
                          : el.strokeStyle === 'dotted'
                            ? '2 6'
                            : undefined
                      }
                    />
                  </svg>
                  {isSelected && (
                    <div
                      style={{
                        position: 'absolute',
                        left: bounds.x - el.x - 5,
                        top: bounds.y - el.y - 5,
                        width: bounds.width + 10,
                        height: bounds.height + 10,
                        border: '1px solid var(--accent)',
                        pointerEvents: 'none',
                      }}
                    />
                  )}
                </div>
              );
            }

            if (el.type === 'image' && el.imageData) {
              return (
                <div
                  key={el.id}
                  data-excali-id={el.id}
                  style={{
                    position: 'absolute',
                    left: el.x,
                    top: el.y,
                    width: el.width,
                    height: el.height,
                    opacity: (el.opacity ?? 100) / 100,
                    cursor: elementCursor,
                  }}
                >
                  <img
                    src={el.imageData}
                    alt=""
                    draggable={false}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      borderRadius: el.roundness === 'round' ? 8 : 0,
                      display: 'block',
                      pointerEvents: 'none',
                    }}
                  />
                  {isSelected && <SelectionBox single={selectedIds.length === 1} />}
                </div>
              );
            }

            if (el.type === 'math') {
              const html = renderKatexHtml(el.latex || 'x^{2}', true);
              const mathSize = Math.max(18, el.fontSize || 24);
              return (
                <div
                  key={el.id}
                  data-excali-id={el.id}
                  style={{
                    position: 'absolute',
                    left: el.x,
                    top: el.y,
                    minWidth: Math.max(100, el.width),
                    minHeight: Math.max(48, el.height),
                    opacity: (el.opacity ?? 100) / 100,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '6px 14px',
                    borderRadius: 14,
                    background: el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'transparent',
                    color: el.strokeColor,
                    fontSize: mathSize,
                    cursor: elementCursor,
                    userSelect: 'none',
                  }}
                >
                  <div
                    className="wb-katex-node"
                    style={{ pointerEvents: 'none', lineHeight: 1.2, color: el.strokeColor }}
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                  {isSelected && <SelectionBox single={selectedIds.length === 1} />}
                </div>
              );
            }

            if (el.type === 'graph') {
              const w = Math.max(240, el.width || 390);
              const h = Math.max(180, el.height || 276);
              const range = el.graphRange || 6;
              const yRange = Number(((range * h) / w).toFixed(2));
              const model = buildCartesianGraphModel(el.graphExpr || 'y = x^2', w, h, range, yRange);
              const gridColor = canvasIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
              const axisColor = canvasIsDark ? 'rgba(241,245,249,0.52)' : 'rgba(15,23,42,0.55)';
              const labelColor = canvasIsDark ? 'rgba(226,232,240,0.62)' : 'rgba(30,41,59,0.62)';
              const cardBg = canvasIsDark ? 'rgba(18,18,22,0.88)' : 'rgba(255,255,255,0.92)';
              return (
                <div
                  key={el.id}
                  data-excali-id={el.id}
                  style={{
                    position: 'absolute',
                    left: el.x,
                    top: el.y,
                    width: w,
                    height: h,
                    opacity: (el.opacity ?? 100) / 100,
                    borderRadius: 12,
                    border: `1px solid ${canvasIsDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)'}`,
                    background: cardBg,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.14)',
                    overflow: 'hidden',
                    cursor: elementCursor,
                    userSelect: 'none',
                  }}
                >
                  <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', pointerEvents: 'none' }}>
                    {/* Cuadrícula cartesiana */}
                    {model.xTicks.map(t => (
                      <g key={`gx-${t.val}`}>
                        <line x1={t.sx} y1={0} x2={t.sx} y2={h} stroke={gridColor} strokeWidth={1} />
                        <text x={t.sx + 2} y={Math.min(h - 6, Math.max(12, model.axisX + 13))} fill={labelColor} fontSize={9.5} fontFamily="var(--font-mono)">
                          {t.val}
                        </text>
                      </g>
                    ))}
                    {model.yTicks.map(t => (
                      <g key={`gy-${t.val}`}>
                        <line x1={0} y1={t.sy} x2={w} y2={t.sy} stroke={gridColor} strokeWidth={1} />
                        <text x={Math.min(w - 22, Math.max(6, model.axisY + 5))} y={t.sy - 3} fill={labelColor} fontSize={9.5} fontFamily="var(--font-mono)">
                          {t.val}
                        </text>
                      </g>
                    ))}
                    {/* Ejes X e Y */}
                    <line x1={0} y1={model.axisX} x2={w} y2={model.axisX} stroke={axisColor} strokeWidth={1.4} />
                    <line x1={model.axisY} y1={0} x2={model.axisY} y2={h} stroke={axisColor} strokeWidth={1.4} />
                    <text x={w - 13} y={Math.max(14, model.axisX - 6)} fill={axisColor} fontSize={11} fontStyle="italic">x</text>
                    <text x={Math.min(w - 14, model.axisY + 7)} y={14} fill={axisColor} fontSize={11} fontStyle="italic">y</text>

                    {/* Curvas evaluadas */}
                    {model.curves.map((curve, ci) => (
                      <g key={`curve-${ci}`}>
                        {curve.paths.map((d, pi) => (
                          <path
                            key={pi}
                            d={d}
                            fill="none"
                            stroke={curve.color}
                            strokeWidth={2.4}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ))}
                        {curve.keyPoints.map((kp, ki) => (
                          <g key={`kp-${ki}`}>
                            <circle cx={kp.sx} cy={kp.sy} r={3.5} fill={curve.color} stroke={cardBg} strokeWidth={1.4} />
                            <text
                              x={Math.min(w - 54, kp.sx + 6)}
                              y={Math.max(12, kp.sy - 6)}
                              fill={curve.color}
                              fontSize={9}
                              fontWeight={600}
                              fontFamily="var(--font-mono)"
                            >
                              {kp.label}
                            </text>
                          </g>
                        ))}
                      </g>
                    ))}
                  </svg>
                  {/* Etiqueta de ecuación */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 7,
                      left: 8,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '3px 8px',
                      borderRadius: 7,
                      background: canvasIsDark ? 'rgba(12,12,16,0.78)' : 'rgba(255,255,255,0.86)',
                      border: `1px solid ${canvasIsDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)'}`,
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                      color: canvasIsDark ? '#e2e8f0' : '#0f172a',
                      pointerEvents: 'none',
                    }}
                  >
                    <TrendingUp size={11} style={{ color: '#3b82f6' }} />
                    <span>{el.graphExpr || 'y = x^2'}</span>
                  </div>
                  {isSelected && <SelectionBox single={selectedIds.length === 1} />}
                </div>
              );
            }

            // Rectangle, Diamond, Ellipse, Text
            const isShape = el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse';
            const paths = isShape ? buildRoughShapePaths(el) : null;
            const patternId = `ex-pat-${el.id}`;
            const dash =
              el.strokeStyle === 'dashed'
                ? '8 6'
                : el.strokeStyle === 'dotted'
                  ? '2 5'
                  : undefined;
            const elFontCss = getFontFamilyCss(el.fontFamily);
            const elFontSize = el.fontSize || 20;
            const elTextAlign = el.type === 'text' ? (el.textAlign || 'left') : 'center';

            return (
              <div
                key={el.id}
                data-excali-id={el.id}
                onDoubleClick={e => {
                  if (tool === 'eraser') return;
                  e.stopPropagation();
                  setSelectedIds([el.id]);
                  setEditingId(el.id);
                  setEditingText(el.text || '');
                  requestAnimationFrame(() => textAreaRef.current?.focus());
                }}
                style={{
                  position: 'absolute',
                  left: el.x,
                  top: el.y,
                  width: el.width,
                  height: el.height,
                  opacity: (el.opacity ?? 100) / 100,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent:
                    el.type === 'text'
                      ? elTextAlign === 'right'
                        ? 'flex-end'
                        : elTextAlign === 'center'
                          ? 'center'
                          : 'flex-start'
                      : 'center',
                  padding: el.type === 'text' ? '4px 6px' : 10,
                  cursor: elementCursor,
                }}
              >
                {isShape && paths && (
                  <svg
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      overflow: 'visible',
                      pointerEvents: 'none',
                    }}
                  >
                    <defs>
                      {(el.fillStyle === 'hachure' || el.fillStyle === 'cross-hatch') && el.fillColor !== 'transparent' && (
                        <pattern
                          id={patternId}
                          width="10"
                          height="10"
                          patternTransform="rotate(45)"
                          patternUnits="userSpaceOnUse"
                        >
                          <line x1="0" y1="0" x2="0" y2="10" stroke={el.fillColor} strokeWidth="2.4" />
                          {el.fillStyle === 'cross-hatch' && (
                            <line x1="0" y1="0" x2="10" y2="0" stroke={el.fillColor} strokeWidth="2.4" />
                          )}
                        </pattern>
                      )}
                    </defs>
                    {el.fillColor !== 'transparent' && (
                      <path
                        d={paths.fillPath}
                        fill={el.fillStyle === 'solid' ? el.fillColor : `url(#${patternId})`}
                        stroke="none"
                      />
                    )}
                    <path
                      d={paths.strokePath}
                      fill="none"
                      stroke={el.strokeColor}
                      strokeWidth={el.strokeWidth}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}

                {isEditing ? (
                  <textarea
                    ref={textAreaRef}
                    autoFocus
                    className="wb-text-editor"
                    value={editingText}
                    onPointerDown={e => e.stopPropagation()}
                    onChange={e => handleLiveTextChange(e.target.value)}
                    onBlur={commitTextEdit}
                    onKeyDown={e => {
                      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                        e.preventDefault();
                        commitTextEdit();
                      }
                    }}
                    placeholder=""
                    style={{
                      position: 'relative',
                      zIndex: 3,
                      width: '100%',
                      height: '100%',
                      color: el.strokeColor,
                      fontSize: elFontSize,
                      fontWeight: 400,
                      lineHeight: 1.32,
                      fontFamily: elFontCss,
                      textAlign: elTextAlign,
                      caretColor: el.strokeColor,
                    }}
                  />
                ) : (
                  el.text && (
                    <div
                      style={{
                        position: 'relative',
                        zIndex: 2,
                        width: '100%',
                        fontSize: elFontSize,
                        fontWeight: 400,
                        lineHeight: 1.32,
                        fontFamily: elFontCss,
                        color: el.strokeColor,
                        textAlign: elTextAlign,
                        whiteSpace: 'pre',
                        pointerEvents: 'none',
                      }}
                    >
                      {el.text}
                    </div>
                  )
                )}

                {isSelected && !isEditing && <SelectionBox single={selectedIds.length === 1} />}
              </div>
            );
          })}

          {marquee && marquee.w > 2 && marquee.h > 2 && (
            <div
              style={{
                position: 'absolute',
                left: marquee.x,
                top: marquee.y,
                width: marquee.w,
                height: marquee.h,
                background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                border: '1px solid var(--accent)',
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Laser Pointer Fading Trail + Active Dot */}
          {laserTrail.length > 1 && (
            <svg
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: 1,
                height: 1,
                overflow: 'visible',
                pointerEvents: 'none',
                zIndex: 40,
              }}
            >
              {laserTrail.slice(1).map((pt, idx) => {
                const prev = laserTrail[idx];
                const age = Math.min(1, (Date.now() - pt.ts) / 720);
                const alpha = Math.max(0, 1 - age);
                return (
                  <line
                    key={`${pt.ts}-${idx}`}
                    x1={prev.x}
                    y1={prev.y}
                    x2={pt.x}
                    y2={pt.y}
                    stroke={`rgba(255, 59, 92, ${(alpha * 0.9).toFixed(2)})`}
                    strokeWidth={Math.max(1.5, 4.5 * alpha)}
                    strokeLinecap="round"
                  />
                );
              })}
            </svg>
          )}
          {tool === 'laser' && (
            <div
              ref={cursorPreviewRef}
              style={{
                position: 'absolute',
                left: -6,
                top: -6,
                visibility: 'hidden',
                width: 12,
                height: 12,
                borderRadius: '50%',
                background: '#ff3b5c',
                boxShadow: '0 0 0 3px rgba(255, 59, 92, 0.25), 0 0 14px rgba(255, 59, 92, 0.75)',
                pointerEvents: 'none',
                zIndex: 45,
              }}
            />
          )}
          {tool === 'eraser' && (() => {
            const r = Math.max(8, 10 / zoom);
            return (
              <div
                ref={cursorPreviewRef}
                style={{
                  position: 'absolute',
                  left: -r,
                  top: -r,
                  visibility: 'hidden',
                  width: r * 2,
                  height: r * 2,
                  borderRadius: '50%',
                  border: '1.5px solid var(--accent)',
                  background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                  boxShadow: '0 0 0 1px rgba(0,0,0,0.2)',
                  pointerEvents: 'none',
                  zIndex: 45,
                }}
              />
            );
          })()}
        </div>
      </div>

      {/* ─── TOP-LEFT PIZARRA ISLAND: Menu + Title + Autosave Pill ─── */}
      <div
        ref={menuRef}
        onPointerDown={e => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: 14,
          left: 14,
          zIndex: 30,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: 'var(--frame)',
            border: '1px solid var(--line-strong)',
            borderRadius: 14,
            padding: 4,
            boxShadow: '0 2px 10px rgba(0,0,0,0.16)',
          }}
        >
          <button
            type="button"
            onClick={() => setMenuOpen(v => !v)}
            title="Menú de Pizarra"
            aria-label="Menú de Pizarra"
            style={{
              width: 32,
              height: 32,
              borderRadius: 7,
              border: 'none',
              background: menuOpen ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent',
              color: menuOpen ? 'var(--accent)' : 'var(--ink-2)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Menu size={16} />
          </button>
          <div style={{ width: 1, height: 18, background: 'var(--line)' }} />
          <input
            type="text"
            aria-label="Nombre del proyecto"
            value={activeBoard?.title || ''}
            onChange={e => updateBoard(b => ({ ...b, title: e.target.value }), false)}
            style={{
              height: 30,
              width: 146,
              padding: '0 8px',
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink)',
              fontSize: 12.5,
              fontWeight: 560,
              outline: 'none',
            }}
          />
          <span
            title="Guardado automático local"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '0 7px',
              height: 22,
              borderRadius: 6,
              background: 'var(--surface-1)',
              color: 'var(--ink-3)',
              fontSize: 10.5,
              fontFamily: 'var(--font-mono)',
              marginRight: 2,
              whiteSpace: 'nowrap',
            }}
          >
            {saveFailed ? 'Guardado pendiente' : <>
              <Check size={11} style={{ color: '#22c55e' }} />
              {lastSavedAt.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: settings?.timeFormat === '12h' })}
            </>}
          </span>
        </div>

        {/* WestBoard Menu Dropdown */}
        {menuOpen && (
          <div
            style={{
              position: 'absolute',
              top: 46,
              left: 0,
              width: 248,
              background: 'var(--frame)',
              border: '1px solid var(--line-strong)',
              borderRadius: 12,
              padding: 8,
              boxShadow: '0 14px 40px rgba(0,0,0,0.32)',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              zIndex: 40,
            }}
          >
            <ExcaliMenuItem icon={FolderOpen} label="Importar proyecto…" onClick={() => jsonInputRef.current?.click()} />
            <ExcaliMenuItem
              icon={Save}
              label="Guardar ahora (Ctrl+S)"
              onClick={async () => {
                if (await persistBoards(true)) {
                  setMenuOpen(false);
                  toast.success(`Proyecto "${activeBoard?.title || 'Sin título'}" guardado`);
                } else toast.error('No se pudo guardar el tablero.');
              }}
            />
            <ExcaliMenuItem icon={FileCode2} label="Exportar proyecto (.json)" onClick={() => void exportJson()} />
            <ExcaliMenuItem icon={FileCode2} label="Exportar vector SVG" onClick={() => exportSvg()} />
            <ExcaliMenuItem icon={ImageDown} label="Exportar imagen PNG" onClick={() => void exportPng()} />
            <ExcaliMenuItem icon={ImageDown} label="Exportar trazos sin fondo" onClick={() => void exportPng(true)} />
            <ExcaliMenuItem icon={FileText} label="Enviar resumen a Notas" onClick={exportBoardToNotes} />
            <div style={{ height: 1, background: 'var(--line)', margin: '5px 4px' }} />
            <div style={{ padding: '4px 10px 6px' }}>
              <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 6 }}>Guía del lienzo</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4 }}>
                {(
                  [
                    { id: 'none', label: 'Liso' },
                    { id: 'dots', label: 'Puntos' },
                    { id: 'grid', label: 'Cuadrícula' },
                    { id: 'lines', label: 'Líneas' },
                  ] as const
                ).map(opt => (
                  <InspectorChip
                    key={opt.id}
                    active={activeBgPattern === opt.id}
                    label={opt.label}
                    onClick={() =>
                      updateBoard(
                        b => ({ ...b, bgPattern: opt.id, showDots: opt.id === 'dots' }),
                        false
                      )
                    }
                  />
                ))}
              </div>
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 10px',
                borderRadius: 7,
                fontSize: 12.5,
                color: 'var(--ink-2)',
                cursor: 'pointer',
              }}
            >
              <span>Ajustar a cuadrícula (G)</span>
              <input
                type="checkbox"
                checked={snapToGrid}
                onChange={e => setSnapToGrid(e.target.checked)}
              />
            </label>
            <div style={{ padding: '6px 10px 4px' }}>
              <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 6 }}>Fondo del lienzo</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {CANVAS_BG_SWATCHES.map(sw => {
                  const active = (activeBoard?.canvasBg || 'auto') === sw.id;
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      title={sw.label}
                      onClick={() => updateBoard(b => ({ ...b, canvasBg: sw.id }), false)}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        background: sw.color === 'auto' ? 'var(--canvas)' : sw.color,
                        border: active ? '2px solid var(--accent)' : '1px solid var(--line-strong)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 9,
                        color: 'var(--ink-3)',
                      }}
                    >
                      {sw.color === 'auto' ? 'A' : null}
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ height: 1, background: 'var(--line)', margin: '5px 4px' }} />
            <ExcaliMenuItem
              icon={Trash2}
              label="Restablecer lienzo"
              danger
              onClick={() => {
                updateBoard(b => ({ ...b, elements: [] }));
                setSelectedIds([]);
                setMenuOpen(false);
                toast.success('Lienzo limpio');
              }}
            />
          </div>
        )}
      </div>

      {/* ─── TOP-CENTER WESTBOARD TOOLBAR ISLAND ─── */}
      <div
        onPointerDown={e => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: 14,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 30,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          background: 'var(--frame)',
          border: '1px solid var(--line-strong)',
          borderRadius: 16,
          padding: '4px 6px',
          boxShadow: '0 4px 16px rgba(0,0,0,0.16)',
          maxWidth: 'calc(100vw - 380px)',
          overflowX: 'auto',
          scrollbarWidth: 'none',
        }}
      >
        <button
          type="button"
          onClick={() => toggleToolLocked()}
          title={toolLocked ? 'Herramienta fijada: sigue activa tras dibujar (Q)' : 'Bloquear herramienta tras dibujar (Q)'}
          style={{
            width: 34,
            height: 34,
            borderRadius: 8,
            border: 'none',
            background: toolLocked ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent',
            color: toolLocked ? 'var(--accent)' : 'var(--ink-3)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          {toolLocked ? <Lock size={14.5} /> : <Unlock size={14.5} />}
        </button>

        <button
          type="button"
          onClick={() => setSnapToGrid(v => !v)}
          title={snapToGrid ? 'Desactivar ajuste a cuadrícula (G)' : 'Ajuste magnético a cuadrícula (G)'}
          aria-pressed={snapToGrid}
          style={{
            width: 34,
            height: 34,
            borderRadius: 8,
            border: 'none',
            background: snapToGrid ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent',
            color: snapToGrid ? 'var(--accent)' : 'var(--ink-3)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Magnet size={14.5} />
        </button>

        <div style={{ width: 1, height: 20, background: 'var(--line)', margin: '0 3px', flexShrink: 0 }} />

        {TOOLS.map(t => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                if (t.id === 'image') {
                  imageInputRef.current?.click();
                } else {
                  setTool(t.id);
                }
              }}
              title={`${t.label} (${t.hint})`}
              aria-label={t.label}
              aria-pressed={active}
              style={{
                position: 'relative',
                width: 36,
                height: 34,
                borderRadius: 8,
                border: active ? '1px solid color-mix(in srgb, var(--accent) 32%, transparent)' : '1px solid transparent',
                background: active ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--ink-2)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
                transition: 'background 120ms ease, color 120ms ease, border-color 120ms ease',
              }}
            >
              <Icon size={15.5} strokeWidth={1.75} />
              <span
                style={{
                  position: 'absolute',
                  bottom: 2,
                  right: 3.5,
                  fontSize: 8,
                  lineHeight: 1,
                  opacity: active ? 0.9 : 0.48,
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {t.hint}
              </span>
            </button>
          );
        })}
      </div>

      {/* ─── TOP-RIGHT ISLAND: Projects Drawer Toggle ─── */}
      <div
        ref={boardsRef}
        onPointerDown={e => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: 14,
          right: 14,
          zIndex: 30,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <button
          type="button"
          onClick={() => setBoardsOpen(v => !v)}
          style={{
            height: 36,
            padding: '0 13px',
            borderRadius: 14,
            background: boardsOpen ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--frame)',
            border: boardsOpen ? '1px solid var(--accent)' : '1px solid var(--line-strong)',
            color: boardsOpen ? 'var(--ink)' : 'var(--ink-2)',
            fontSize: 12.5,
            fontWeight: 540,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
            boxShadow: '0 2px 10px rgba(0,0,0,0.12)',
          }}
        >
          <Layers size={14} /> Proyectos ({boards.length})
        </button>
      </div>

      {/* ─── PROYECTOS: SMOOTH RIGHT-EDGE SLIDE DRAWER (NO DARK OVERLAY) ─── */}
      <div
        role="dialog"
        aria-modal={boardsOpen}
        aria-hidden={!boardsOpen}
        aria-label="Proyectos guardados"
        className={`wb-drawer-backdrop ${boardsOpen ? 'is-open' : ''}`}
        onPointerDown={e => {
          e.stopPropagation();
          if (e.target === e.currentTarget) setBoardsOpen(false);
        }}
      >
        <aside
          className="wb-drawer-panel"
          onPointerDown={e => e.stopPropagation()}
        >
          {/* Top Action Bar: Nueva pizarra · Importar · Cerrar + Search */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
              padding: '13px 14px 12px',
              borderBottom: '1px solid var(--line-soft)',
              background: 'var(--frame)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1, height: 33, padding: '0 12px', fontSize: 12, gap: 6, justifyContent: 'center' }}
                onClick={() => {
                  const nb = createEmptyBoard(boards.length + 1, 'General');
                  setBoards(prev => [nb, ...prev]);
                  setActiveBoardId(nb.id);
                  setSelectedIds([]);
                  setBoardsOpen(false);
                }}
              >
                <Plus size={14} /> Nueva pizarra
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ height: 33, padding: '0 11px', fontSize: 12, gap: 5 }}
                onClick={() => jsonInputRef.current?.click()}
              >
                <FolderOpen size={13.5} /> Importar
              </button>
              <button
                type="button"
                onClick={() => setBoardsOpen(false)}
                aria-label="Cerrar panel de proyectos"
                style={{
                  width: 33,
                  height: 33,
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink-2)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <X size={15} />
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                background: 'var(--canvas)',
                border: '1px solid var(--line)',
                borderRadius: 8,
                padding: '0 10px',
                height: 32,
              }}
            >
              <Search size={13} style={{ color: 'var(--ink-3)', flexShrink: 0 }} />
              <input
                type="text"
                value={boardSearch}
                onChange={e => setBoardSearch(e.target.value)}
                placeholder="Buscar pizarra..."
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink)',
                  fontSize: 12,
                  outline: 'none',
                  width: '100%',
                }}
              />
            </div>
          </div>

          {/* Saved Boards List */}
          <div
            className="no-scrollbar"
            style={{
              flex: 1,
              padding: 12,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            {boards
              .filter(b => {
                if (boardSearch.trim()) {
                  const q = boardSearch.toLowerCase();
                  if (!b.title.toLowerCase().includes(q)) return false;
                }
                return true;
              })
              .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
              .map(b => {
                const isCur = b.id === activeBoard?.id;
                return (
                  <div
                    key={b.id}
                    style={{
                      borderRadius: 10,
                      border: isCur ? '1.5px solid var(--accent)' : '1px solid var(--line)',
                      background: 'var(--surface-1)',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      transition: 'border-color 140ms ease',
                    }}
                  >
                    {/* Compact Thumbnail Preview */}
                    <div
                      onClick={() => {
                        setActiveBoardId(b.id);
                        setSelectedIds([]);
                        setBoardsOpen(false);
                      }}
                      style={{
                        position: 'relative',
                        height: 76,
                        background: b.canvasBg && b.canvasBg !== 'auto' ? b.canvasBg : 'var(--canvas)',
                        borderBottom: '1px solid var(--line-soft)',
                        cursor: 'pointer',
                        overflow: 'hidden',
                      }}
                    >
                      <BoardMiniPreview board={b} isDark={isDark} />
                      <button
                        type="button"
                        title={b.pinned ? 'Quitar de fijados' : 'Fijar pizarra'}
                        onClick={e => {
                          e.stopPropagation();
                          setBoards(prev => prev.map(x => (x.id === b.id ? { ...x, pinned: !x.pinned } : x)));
                        }}
                        style={{
                          position: 'absolute',
                          top: 6,
                          right: 6,
                          width: 24,
                          height: 24,
                          borderRadius: 6,
                          border: '1px solid var(--line)',
                          background: 'var(--frame)',
                          color: b.pinned ? '#f59e0b' : 'var(--ink-3)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Star size={11.5} fill={b.pinned ? '#f59e0b' : 'none'} />
                      </button>
                      {isCur && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 6,
                            left: 6,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'var(--accent)',
                            color: 'var(--accent-text, #fff)',
                            fontSize: 10,
                            fontWeight: 600,
                          }}
                        >
                          Activa
                        </span>
                      )}
                    </div>

                    {/* Card Info & Right-Aligned Actions */}
                    <div style={{ padding: '9px 11px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <input
                          type="text"
                          aria-label="Renombrar pizarra"
                          value={b.title}
                          onChange={e =>
                            setBoards(prev =>
                              prev.map(x => (x.id === b.id ? { ...x, title: e.target.value, updatedAt: new Date().toISOString() } : x))
                            )
                          }
                          style={{
                            width: '100%',
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--ink)',
                            fontSize: 12.5,
                            fontWeight: 600,
                            outline: 'none',
                            padding: 0,
                          }}
                        />
                        <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--ink-3)' }}>
                          {b.elements.length} elem. · {new Date(b.updatedAt).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          title="Duplicar pizarra"
                          onClick={() => {
                            const copy: ExcaliBoardDoc = {
                              ...b,
                              id: 'board-' + crypto.randomUUID().slice(0, 8),
                              title: `${b.title} (copia)`,
                              updatedAt: new Date().toISOString(),
                              pinned: false,
                              elements: b.elements.map(el => ({ ...el, id: 'el-' + crypto.randomUUID().slice(0, 8) })),
                            };
                            setBoards(prev => [copy, ...prev]);
                            toast.success('Pizarra duplicada');
                          }}
                          style={{
                            width: 27,
                            height: 27,
                            borderRadius: 6,
                            border: '1px solid var(--line)',
                            background: 'var(--canvas)',
                            color: 'var(--ink-2)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Copy size={12} />
                        </button>
                        <button
                          type="button"
                          title="Exportar .json"
                          onClick={() => exportJson(b)}
                          style={{
                            width: 27,
                            height: 27,
                            borderRadius: 6,
                            border: '1px solid var(--line)',
                            background: 'var(--canvas)',
                            color: 'var(--ink-2)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Save size={12} />
                        </button>
                        {boards.length > 1 && (
                          <button
                            type="button"
                            title="Eliminar pizarra"
                            onClick={() => {
                              const next = boards.filter(x => x.id !== b.id);
                              setBoards(next);
                              if (isCur && next[0]) setActiveBoardId(next[0].id);
                              toast.success('Pizarra eliminada');
                            }}
                            style={{
                              width: 27,
                              height: 27,
                              borderRadius: 6,
                              border: '1px solid var(--line)',
                              background: 'var(--canvas)',
                              color: '#ef4444',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </aside>
      </div>

      {/* ─── LEFT FLOATING STYLE INSPECTOR ─── */}
      {showInspector && (
        <aside
          onPointerDown={e => e.stopPropagation()}
          onMouseDown={e => {
            if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault();
          }}
          style={{
            position: 'absolute',
            top: 66,
            left: 14,
            width: 214,
            maxHeight: 'calc(100% - 140px)',
            overflowY: 'auto',
            scrollbarWidth: 'none',
            background: 'var(--frame)',
            border: '1px solid var(--line-strong)',
            borderRadius: 11,
            padding: '12px 12px 14px',
            boxShadow: '0 8px 28px rgba(0,0,0,0.18)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            zIndex: 25,
          }}
        >
          {/* Trazo / Color de texto */}
          <InspectorGroup label={isTextContext ? 'Color de texto' : 'Trazo'}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              {strokeSwatches.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => applyStylePatch({ strokeColor: c })}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: c,
                    border: activeStrokeColor === c ? '2px solid var(--accent)' : '1px solid var(--line-strong)',
                    cursor: 'pointer',
                  }}
                />
              ))}
              <WestColorPicker
                ariaLabel="Color de trazo personalizado"
                value={activeStrokeColor.startsWith('#') ? activeStrokeColor : '#1e1e1e'}
                onChange={(hex) => applyStylePatch({ strokeColor: hex })}
                swatchSize={16}
                style={{ width: 24, height: 22, padding: 2, border: '1px solid var(--line)', borderRadius: 6, background: 'transparent', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
              />
            </div>
          </InspectorGroup>

          {/* Excalidraw Typography Controls when in Text tool or editing/selecting text */}
          {isTextContext && (
            <>
              <InspectorGroup label="Tipografía">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {(
                    [
                      { id: 'hand', label: 'A mano' },
                      { id: 'sans', label: 'Normal' },
                      { id: 'mono', label: 'Código' },
                    ] as const
                  ).map(opt => (
                    <InspectorChip
                      key={opt.id}
                      active={activeFontFamily === opt.id}
                      label={opt.label}
                      onClick={() => applyStylePatch({ fontFamily: opt.id })}
                    />
                  ))}
                </div>
              </InspectorGroup>

              <InspectorGroup label={`Tamaño · ${activeFontSize}px`}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                  {[
                    { fs: 16, label: 'S' },
                    { fs: 20, label: 'M' },
                    { fs: 28, label: 'L' },
                    { fs: 36, label: 'XL' },
                  ].map(opt => (
                    <InspectorChip
                      key={opt.fs}
                      active={activeFontSize === opt.fs}
                      label={opt.label}
                      onClick={() => applyStylePatch({ fontSize: opt.fs })}
                    />
                  ))}
                </div>
              </InspectorGroup>

              <InspectorGroup label="Alineación">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {(
                    [
                      { id: 'left', icon: AlignLeft, title: 'Izquierda' },
                      { id: 'center', icon: AlignCenter, title: 'Centro' },
                      { id: 'right', icon: AlignRight, title: 'Derecha' },
                    ] as const
                  ).map(opt => {
                    const Icon = opt.icon;
                    const active = activeTextAlign === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.title}
                        onClick={() => applyStylePatch({ textAlign: opt.id })}
                        style={{
                          height: 26,
                          borderRadius: 6,
                          border: active ? '1px solid var(--accent)' : '1px solid var(--line)',
                          background: active ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--surface-1)',
                          color: active ? 'var(--ink)' : 'var(--ink-2)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Icon size={13} />
                      </button>
                    );
                  })}
                </div>
              </InspectorGroup>
            </>
          )}

          {!isTextContext && (
            <>
              {/* Fondo */}
              <InspectorGroup label="Fondo">
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  {FILL_SWATCHES.map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => applyStylePatch({ fillColor: c })}
                      title={c === 'transparent' ? 'Transparente' : c}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 6,
                        background:
                          c === 'transparent'
                            ? 'repeating-conic-gradient(var(--surface-1) 0% 25%, var(--canvas) 0% 50%) 50% / 8px 8px'
                            : c,
                        border: activeFillColor === c ? '2px solid var(--accent)' : '1px solid var(--line-strong)',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </InspectorGroup>

              {/* Relleno */}
              <InspectorGroup label="Relleno">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {(
                    [
                      { id: 'hachure', label: 'Rayado' },
                      { id: 'cross-hatch', label: 'Trama' },
                      { id: 'solid', label: 'Sólido' },
                    ] as const
                  ).map(opt => (
                    <InspectorChip
                      key={opt.id}
                      active={activeFillStyle === opt.id}
                      label={opt.label}
                      onClick={() => applyStylePatch({ fillStyle: opt.id })}
                    />
                  ))}
                </div>
              </InspectorGroup>

              {/* Grosor del trazo */}
              <InspectorGroup label="Grosor del trazo">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {[
                    { w: 1.5, label: 'Fino' },
                    { w: 2.5, label: 'Medio' },
                    { w: 4, label: 'Grueso' },
                  ].map(opt => (
                    <InspectorChip
                      key={opt.w}
                      active={activeStrokeWidth === opt.w}
                      label={opt.label}
                      onClick={() => applyStylePatch({ strokeWidth: opt.w })}
                    />
                  ))}
                </div>
              </InspectorGroup>

              {/* Estilo de trazo */}
              <InspectorGroup label="Estilo de trazo">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {(
                    [
                      { id: 'solid', label: 'Sólido' },
                      { id: 'dashed', label: 'Guiones' },
                      { id: 'dotted', label: 'Puntos' },
                    ] as const
                  ).map(opt => (
                    <InspectorChip
                      key={opt.id}
                      active={activeStrokeStyle === opt.id}
                      label={opt.label}
                      onClick={() => applyStylePatch({ strokeStyle: opt.id })}
                    />
                  ))}
                </div>
              </InspectorGroup>

              {/* Trazado */}
              <InspectorGroup label="Trazado">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {(
                    [
                      { id: 0, label: 'Limpio' },
                      { id: 1, label: 'Artista' },
                      { id: 2, label: 'Boceto' },
                    ] as const
                  ).map(opt => (
                    <InspectorChip
                      key={opt.id}
                      active={activeRoughness === opt.id}
                      label={opt.label}
                      onClick={() => applyStylePatch({ roughness: opt.id })}
                    />
                  ))}
                </div>
              </InspectorGroup>

              {/* Bordes */}
              <InspectorGroup label="Bordes">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4 }}>
                  <InspectorChip active={activeRoundness === 'sharp'} label="Rectos" onClick={() => applyStylePatch({ roundness: 'sharp' })} />
                  <InspectorChip active={activeRoundness === 'round'} label="Redondos" onClick={() => applyStylePatch({ roundness: 'round' })} />
                </div>
              </InspectorGroup>
            </>
          )}

          {/* Opacidad */}
          <InspectorGroup label={`Opacidad · ${activeOpacity}%`}>
            <input
              type="range"
              min={10}
              max={100}
              step={10}
              value={activeOpacity}
              onChange={e => applyStylePatch({ opacity: Number(e.target.value) })}
              style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
            />
          </InspectorGroup>

          {selectedIds.length > 0 && (
            <>
              <InspectorGroup label="Capas">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4 }}>
                  <button type="button" className="btn-secondary" style={{ height: 27, fontSize: 11, justifyContent: 'center', gap: 4 }} onClick={sendBackward}>
                    <ArrowDown size={11.5} /> Atrás
                  </button>
                  <button type="button" className="btn-secondary" style={{ height: 27, fontSize: 11, justifyContent: 'center', gap: 4 }} onClick={bringForward}>
                    <ArrowUp size={11.5} /> Frente
                  </button>
                </div>
              </InspectorGroup>
              <InspectorGroup label="Acciones">
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ flex: 1, height: 28, fontSize: 11, justifyContent: 'center', gap: 4 }}
                    onClick={duplicateSelected}
                  >
                    <Copy size={11.5} /> Duplicar
                  </button>
                  <button
                    type="button"
                    onClick={deleteSelected}
                    title="Eliminar selección"
                    style={{
                      height: 28,
                      padding: '0 9px',
                      borderRadius: 7,
                      background: 'rgba(239,68,68,0.12)',
                      color: '#ef4444',
                      border: '1px solid rgba(239,68,68,0.22)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={12.5} />
                  </button>
                </div>
              </InspectorGroup>
            </>
          )}
        </aside>
      )}

      {/* ─── BOTTOM-LEFT PIZARRA ISLANDS: Zoom + History + Cursor HUD ─── */}
      <div
        onPointerDown={e => e.stopPropagation()}
        style={{
          position: 'absolute',
          bottom: 14,
          left: 14,
          zIndex: 30,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            background: 'var(--frame)',
            border: '1px solid var(--line-strong)',
            borderRadius: 10,
            padding: 3,
            boxShadow: '0 2px 10px rgba(0,0,0,0.16)',
          }}
        >
          <button
            type="button"
            onClick={() => setZoom(z => Math.max(0.2, Number((z - 0.1).toFixed(2))))}
            title="Alejar"
            style={{ width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <ZoomOut size={13.5} />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Restablecer zoom a 100%"
            style={{
              height: 28,
              minWidth: 48,
              padding: '0 6px',
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink)',
              fontSize: 11.5,
              fontFamily: 'var(--font-mono)',
              cursor: 'pointer',
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(z => Math.min(3.5, Number((z + 0.1).toFixed(2))))}
            title="Acercar"
            style={{ width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <ZoomIn size={13.5} />
          </button>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            background: 'var(--frame)',
            border: '1px solid var(--line-strong)',
            borderRadius: 10,
            padding: 3,
            boxShadow: '0 2px 10px rgba(0,0,0,0.16)',
          }}
        >
          <button
            type="button"
            onClick={handleUndo}
            disabled={!history.length}
            title="Deshacer (Ctrl+Z)"
            style={{
              width: 30,
              height: 28,
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink-2)',
              opacity: history.length ? 1 : 0.35,
              cursor: history.length ? 'pointer' : 'default',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Undo2 size={13.5} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!future.length}
            title="Rehacer (Ctrl+Shift+Z)"
            style={{
              width: 30,
              height: 28,
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink-2)',
              opacity: future.length ? 1 : 0.35,
              cursor: future.length ? 'pointer' : 'default',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Redo2 size={13.5} />
          </button>
        </div>

          <div
            className="wb-cursor-status"
            data-grid={snapToGrid}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              height: 34,
              padding: '0 10px',
              background: 'var(--frame)',
              border: '1px solid var(--line-strong)',
              borderRadius: 10,
              boxShadow: '0 2px 10px rgba(0,0,0,0.16)',
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: 'var(--ink-3)',
            }}
          >
            <span ref={cursorReadoutRef} className="wb-cursor-coordinates"/>
            {snapToGrid && (
              <span style={{ color: 'var(--accent)', fontWeight: 600 }}>Cuadrícula</span>
            )}
          </div>
      </div>

    </div>
  );
}

function BoardMiniPreview({ board, isDark }: { board: ExcaliBoardDoc; isDark: boolean }) {
  const els = board.elements;
  if (els.length === 0) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 10.5,
          color: 'var(--ink-3)',
          opacity: 0.34,
          letterSpacing: '0.02em',
        }}
      >
        Sin trazos
      </div>
    );
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of els) {
    const b = getElementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  const pad = 28;
  const vbX = minX - pad;
  const vbY = minY - pad;
  const vbW = Math.max(120, maxX - minX + pad * 2);
  const vbH = Math.max(80, maxY - minY + pad * 2);

  return (
    <svg viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`} style={{ width: '100%', height: '100%', display: 'block' }}>
      {els.slice(0, 60).map(el => {
        const stroke = el.strokeColor || (isDark ? '#e5e7eb' : '#1f2937');
        const fill = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'none';
        const sw = Math.max(2, el.strokeWidth || 2);
        if (el.type === 'arrow' || el.type === 'line') {
          return <line key={el.id} x1={el.x} y1={el.y} x2={el.x + el.width} y2={el.y + el.height} stroke={stroke} strokeWidth={sw} strokeLinecap="round" />;
        }
        if (el.type === 'freedraw' && el.points?.length) {
          const d = pointsToSmoothSvgPath(el.points, el.x, el.y);
          return <path key={el.id} d={d} fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />;
        }
        if (el.type === 'ellipse') {
          return <ellipse key={el.id} cx={el.x + el.width / 2} cy={el.y + el.height / 2} rx={el.width / 2} ry={el.height / 2} fill={fill} stroke={stroke} strokeWidth={sw} />;
        }
        if (el.type === 'diamond') {
          const pts = `${el.x + el.width / 2},${el.y} ${el.x + el.width},${el.y + el.height / 2} ${el.x + el.width / 2},${el.y + el.height} ${el.x},${el.y + el.height / 2}`;
          return <polygon key={el.id} points={pts} fill={fill} stroke={stroke} strokeWidth={sw} />;
        }
        if (el.type === 'text') {
          return <rect key={el.id} x={el.x} y={el.y + el.height * 0.35} width={Math.max(40, el.width * 0.7)} height={8} rx={3} fill={stroke} opacity={0.45} />;
        }
        return <rect key={el.id} x={el.x} y={el.y} width={el.width} height={el.height} rx={el.roundness === 'round' ? 8 : 0} fill={fill} stroke={stroke} strokeWidth={sw} />;
      })}
    </svg>
  );
}

function SelectionBox({ single }: { single: boolean }) {
  const handleBase: React.CSSProperties = {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 2,
    background: '#ffffff',
    border: '1.5px solid var(--accent)',
    zIndex: 6,
  };
  return (
    <>
      <div
        style={{
          position: 'absolute',
          inset: -5,
          border: '1px solid var(--accent)',
          pointerEvents: 'none',
        }}
      />
      {single && (
        <>
          <div data-resize-dir="nw" style={{ ...handleBase, top: -9, left: -9, cursor: 'nwse-resize' }} />
          <div data-resize-dir="n" style={{ ...handleBase, top: -9, left: '50%', transform: 'translateX(-50%)', cursor: 'ns-resize' }} />
          <div data-resize-dir="ne" style={{ ...handleBase, top: -9, right: -9, cursor: 'nesw-resize' }} />
          <div data-resize-dir="e" style={{ ...handleBase, top: '50%', right: -9, transform: 'translateY(-50%)', cursor: 'ew-resize' }} />
          <div data-resize-dir="se" style={{ ...handleBase, bottom: -9, right: -9, cursor: 'nwse-resize' }} />
          <div data-resize-dir="s" style={{ ...handleBase, bottom: -9, left: '50%', transform: 'translateX(-50%)', cursor: 'ns-resize' }} />
          <div data-resize-dir="sw" style={{ ...handleBase, bottom: -9, left: -9, cursor: 'nesw-resize' }} />
          <div data-resize-dir="w" style={{ ...handleBase, top: '50%', left: -9, transform: 'translateY(-50%)', cursor: 'ew-resize' }} />
        </>
      )}
    </>
  );
}

function InspectorGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ fontSize: 10.5, fontWeight: 560, color: 'var(--ink-2)' }}>{label}</div>
      {children}
    </div>
  );
}

function InspectorChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        height: 26,
        borderRadius: 6,
        fontSize: 11,
        fontWeight: active ? 600 : 460,
        border: active ? '1px solid var(--accent)' : '1px solid var(--line)',
        background: active ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--surface-1)',
        color: active ? 'var(--ink)' : 'var(--ink-2)',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );
}

function ExcaliMenuItem({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ComponentType<any>;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        width: '100%',
        padding: '7px 10px',
        borderRadius: 7,
        border: 'none',
        background: 'transparent',
        color: danger ? '#ef4444' : 'var(--ink-2)',
        fontSize: 12.5,
        cursor: 'pointer',
        textAlign: 'left',
      }}
      onMouseEnter={e => (e.currentTarget.style.background = 'color-mix(in srgb, var(--ink) 6%, transparent)')}
      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
    >
      <Icon size={14} />
      <span>{label}</span>
    </button>
  );
}

