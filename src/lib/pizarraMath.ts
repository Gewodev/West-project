/*
 * West · Pizarra Modo Matemática (KaTeX + Gráficos Cartesianos + Análisis de Trazos)
 * Motor completo y local (sin eval, sin IA externa) apoyado en KaTeX y mathEngine.ts.
 */
import katex from 'katex';
import { parseExpr, compile, recognizeStroke, niceStep, type Pt } from './mathEngine';

export interface MathTemplate {
  id: string;
  label: string;
  category: 'algebra' | 'calculo' | 'trig' | 'geometria';
  latex: string;
  preview: string;
  graphExpr?: string;
}

export const MATH_TEMPLATES: MathTemplate[] = [
  {
    id: 'slope',
    label: 'Pendiente',
    category: 'geometria',
    latex: 'm = \\frac{y_{2} - y_{1}}{x_{2} - x_{1}}',
    preview: 'm = (y₂−y₁)/(x₂−x₁)',
    graphExpr: 'y = 1.5x - 1',
  },
  {
    id: 'fraction',
    label: 'Fracción',
    category: 'algebra',
    latex: '\\frac{a + b}{c + d}',
    preview: 'a/b',
  },
  {
    id: 'trig_sq',
    label: 'cos²(x) + sen²(x)',
    category: 'trig',
    latex: '\\cos^{2}(x) + \\sin^{2}(x) = 1',
    preview: 'cos²(x)+sen²(x)=1',
    graphExpr: 'y = cos^2(x)',
  },
  {
    id: 'quadratic',
    label: 'Fórmula cuadrática',
    category: 'algebra',
    latex: 'x = \\frac{-b \\pm \\sqrt{b^{2} - 4ac}}{2a}',
    preview: '(-b±√Δ)/2a',
    graphExpr: 'y = x^2 - 2x - 3',
  },
  {
    id: 'sqrt',
    label: 'Raíz',
    category: 'algebra',
    latex: '\\sqrt{x^{2} + y^{2}}',
    preview: '√(x²+y²)',
  },
  {
    id: 'derivative',
    label: 'Derivada',
    category: 'calculo',
    latex: '\\frac{d}{dx}\\left(x^{n}\\right) = n x^{n-1}',
    preview: 'd/dx',
  },
  {
    id: 'integral',
    label: 'Integral definida',
    category: 'calculo',
    latex: '\\int_{a}^{b} f(x)\\,dx',
    preview: '∫ f(x) dx',
  },
  {
    id: 'limit',
    label: 'Límite',
    category: 'calculo',
    latex: '\\lim_{x \\to 0} \\frac{\\sin(x)}{x} = 1',
    preview: 'lim x→0',
    graphExpr: 'y = sin(x)/x',
  },
  {
    id: 'summation',
    label: 'Sumatoria',
    category: 'calculo',
    latex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}',
    preview: '∑ i',
  },
  {
    id: 'pythagoras',
    label: 'Pitágoras',
    category: 'geometria',
    latex: 'a^{2} + b^{2} = c^{2}',
    preview: 'a²+b²=c²',
  },
  {
    id: 'parabola',
    label: 'Parábola vértice',
    category: 'geometria',
    latex: 'y = a(x - h)^{2} + k',
    preview: 'y = a(x-h)²+k',
    graphExpr: 'y = 0.5(x - 1)^2 - 2',
  },
  {
    id: 'matrix',
    label: 'Matriz 2×2',
    category: 'algebra',
    latex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    preview: '[a b; c d]',
  },
];

export interface MathSuggestion {
  id: string;
  source: 'text' | 'stroke-fraction' | 'stroke-curve';
  targetElementIds: string[];
  x: number;
  y: number;
  title: string;
  latex: string;
  plottableExpr?: string;
  alternates?: { label: string; latex: string; plottableExpr?: string }[];
}

export function renderKatexHtml(latex: string, displayMode = true): string {
  try {
    return katex.renderToString(latex || '\\text{ }', {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'html',
    });
  } catch {
    return `<span>${(latex || '').replace(/</g, '&lt;')}</span>`;
  }
}

/** Verifica si una expresión de texto puede evaluarse y graficarse como f(x). */
export function extractPlottableExpr(raw: string): string | undefined {
  let s = raw.trim();
  if (!s || s.length > 90) return undefined;
  // Normalizar f(x) = ... o y = ...
  const eqMatch = s.match(/^(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\))\s*=\s*(.+)$/i);
  if (eqMatch) {
    s = eqMatch[1].trim();
  } else if (s.includes('=')) {
    return undefined;
  }
  if (!/[xX]/.test(s)) return undefined;
  // Convertir la sintaxis ligera de LaTeX a mathEngine si viene con \frac, \cos, etc.
  const normalized = s
    .replace(/\\left|\\right/g, '')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)')
    .replace(/\\(sin|cos|tan|sen|tg|ln|log|exp|abs|sec|csc|cot)\b/g, '$1')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\cdot/g, '*')
    .replace(/\{([^{}]+)\}/g, '($1)')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3');
  try {
    const ast = parseExpr(normalized);
    const fn = compile(ast, { current: {} });
    // Comprobar que produce al menos un valor finito en [-5, 5]
    let valid = 0;
    for (let x = -5; x <= 5; x += 1) {
      const y = fn({ x });
      if (Number.isFinite(y)) valid++;
    }
    if (valid >= 3) return normalized;
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Convierte expresiones matemáticas en texto plano (ej: m = (y2-y1)/(x2-x1),
 * cos^2(x) + sin^2(x) = 1, sqrt(a^2+b^2), int x^2 dx, lim_{x->0} sin(x)/x)
 * a código LaTeX real compatible con KaTeX.
 */
export function plainTextToLatex(raw: string): { latex: string; plottableExpr?: string; summary: string } | null {
  const input = raw.trim();
  if (!input || input.length < 2 || input.length > 200) return null;
  if (input.includes('\n')) return null;

  // Detectar si tiene rasgos matemáticos claros
  const hasMathCue =
    /[=^√∫∑∏±≤≥≠∞π]|\/|\b(?:sqrt|raiz|sin|cos|tan|sen|log|ln|lim|int|sum|frac|pi|theta|alpha|beta|delta)\b|[a-zA-Z]_[0-9a-zA-Z]|[xy][12]\s*[-+]\s*[xy][12]/i.test(
      input
    );
  if (!hasMathCue) return null;
  // Evitar disparar en URLs o fechas (ej. 12/04/2026 o https://...)
  if (/^https?:\/\//i.test(input) || /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(input)) return null;

  let s = input;

  // 1. Reemplazos de operadores y símbolos
  s = s
    .replace(/<=/g, ' \\le ')
    .replace(/>=/g, ' \\ge ')
    .replace(/!=/g, ' \\neq ')
    .replace(/\+-/g, ' \\pm ')
    .replace(/->/g, ' \\to ')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/√\(([^)]+)\)/g, '\\sqrt{$1}')
    .replace(/√([a-zA-Z0-9]+)/g, '\\sqrt{$1}')
    .replace(/\b(?:sqrt|raiz)\s*\(([^()]+)\)/gi, '\\sqrt{$1}')
    .replace(/\binf(?:inito|ty)?\b/gi, '\\infty')
    .replace(/\bpi\b/g, '\\pi')
    .replace(/\b(alpha|beta|gamma|delta|theta|lambda|sigma|omega|phi|mu)\b/gi, (_, g) => `\\${g.toLowerCase()}`);

  // 2. Subíndices naturales tipo y2 - y1, x2 - x1, a1, v0
  s = s.replace(/\b([xyabvpfnXY])([0-9])\b/g, '$1_{$2}');
  s = s.replace(/([a-zA-Z])_([a-zA-Z0-9]+)/g, '$1_{$2}');

  // 3. Límites: lim_{x->0} o lim x->0
  s = s.replace(/\blim(?:_\{([^}]+)\}|\s+([a-zA-Z]\s*\\to\s*[^\s]+))/gi, (_, a, b) => {
    const cond = (a || b || 'x \\to 0').replace(/->/g, '\\to');
    return `\\lim_{${cond}}`;
  });

  // 4. Integrales y sumatorias
  s = s.replace(/\bint(?:egral)?(?:_([^{\s]+|\{[^}]+\}))?(?:\^([^{\s]+|\{[^}]+\}))?\b/gi, (_, lo, hi) => {
    let out = '\\int';
    if (lo) out += `_{${lo.replace(/^\{|\}$/g, '')}}`;
    if (hi) out += `^{${hi.replace(/^\{|\}$/g, '')}}`;
    return out;
  });
  s = s.replace(/\bsum(?:atoria)?(?:_([^{\s]+|\{[^}]+\}))?(?:\^([^{\s]+|\{[^}]+\}))?\b/gi, (_, lo, hi) => {
    let out = '\\sum';
    if (lo) out += `_{${lo.replace(/^\{|\}$/g, '')}}`;
    if (hi) out += `^{${hi.replace(/^\{|\}$/g, '')}}`;
    return out;
  });

  // 5. Funciones trigonométricas y logarítmicas (incluyendo cos^2(x) → \cos^{2}(x))
  s = s.replace(
    /\b(sin|cos|tan|sen|cot|sec|csc|arcsin|arccos|arctan|ln|log)\s*\^\s*(\([^)]+\)|\{[^}]+\}|-?[a-zA-Z0-9]+)/gi,
    (_, fn, exp) => {
      const cleanFn = fn.toLowerCase() === 'sen' ? 'sin' : fn.toLowerCase();
      const cleanExp = exp.replace(/^\(|\)$|^\{|\}$/g, '');
      return `\\${cleanFn}^{${cleanExp}}`;
    }
  );
  s = s.replace(/(?<!\\)\b(sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|ln|log)\b/gi, (_, fn) => `\\${fn.toLowerCase()}`);
  s = s.replace(/(?<!\\)\bsen\b/gi, '\\sin');

  // 6. Exponentes generales: a^(b+c) o x^2 → a^{b+c}, x^{2}
  s = s.replace(/\^\s*\(([^()]+)\)/g, '^{$1}');
  s = s.replace(/\^\s*(-?[a-zA-Z0-9]+)(?!\})/g, '^{$1}');

  // 7. Fracciones parentetizadas primero: (y_{2} - y_{1}) / (x_{2} - x_{1})
  s = s.replace(/\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}');
  // (num) / denom simple
  s = s.replace(/\(([^()]+)\)\s*\/\s*([\\a-zA-Z0-9_{}^]+)/g, '\\frac{$1}{$2}');
  // num simple / (denom)
  s = s.replace(/([\\a-zA-Z0-9_{}^]+)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}');
  // Fracciones directas tipo dy/dx, a/b, sin(x)/x
  s = s.replace(/([\\a-zA-Z0-9_{}^]+(?:\([^()]+\))?)\s*\/\s*([\\a-zA-Z0-9_{}^]+(?:\([^()]+\))?)/g, '\\frac{$1}{$2}');

  // 8. Multiplicación explícita * → \cdot
  s = s.replace(/\s*\*\s*/g, ' \\cdot ');
  s = s.replace(/\s{2,}/g, ' ').trim();

  // Solo sugerir si el LaTeX aporta formato matemático real sobre texto plano
  const improved = /\\(frac|sqrt|cos|sin|tan|int|sum|lim|pi|le|ge|neq|pm|to|infty|cdot|alpha|beta|theta)|\^\{|_\{/.test(s);
  const plottableExpr = extractPlottableExpr(input);
  if (!improved && !plottableExpr) return null;

  return {
    latex: s,
    plottableExpr,
    summary: plottableExpr ? 'Fórmula KaTeX + gráfico f(x)' : 'Notación matemática KaTeX',
  };
}

export interface SimpleStroke {
  id: string;
  x: number;
  y: number;
  points: Pt[];
}

function strokeBounds(st: SimpleStroke) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of st.points) {
    const wx = st.x + p.x;
    const wy = st.y + p.y;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/**
 * Analiza los trazos recientes en Modo Matemática:
 * 1) Detecta estructura de fracción manuscrita (barra horizontal larga con trazos encima y debajo, como m = (y₂-y₁)/(x₂-x₁)).
 * 2) Detecta curvas matemáticas (parábola, recta con pendiente, circunferencia) mediante mathEngine.recognizeStroke.
 */
export function analyzeHandwrittenMathStrokes(recentStrokes: SimpleStroke[]): MathSuggestion | null {
  if (!recentStrokes.length) return null;

  // 1. Buscar barra divisoria horizontal (vinculum) entre los últimos 14 trazos
  const windowStrokes = recentStrokes.slice(-14).filter(s => s.points.length >= 2);
  const meta = windowStrokes.map(s => ({ stroke: s, b: strokeBounds(s) }));

  for (let i = meta.length - 1; i >= 0; i--) {
    const bar = meta[i];
    if (bar.b.w >= 48 && bar.b.w / Math.max(4, bar.b.h) >= 3.2) {
      const above = meta.filter(
        m =>
          m.stroke.id !== bar.stroke.id &&
          m.b.maxY <= bar.b.cy + 14 &&
          m.b.cy >= bar.b.minY - bar.b.w * 1.15 &&
          m.b.cx >= bar.b.minX - 24 &&
          m.b.cx <= bar.b.maxX + 24
      );
      const below = meta.filter(
        m =>
          m.stroke.id !== bar.stroke.id &&
          m.b.minY >= bar.b.cy - 14 &&
          m.b.cy <= bar.b.maxY + bar.b.w * 1.15 &&
          m.b.cx >= bar.b.minX - 24 &&
          m.b.cx <= bar.b.maxX + 24
      );

      if (above.length >= 1 && below.length >= 1) {
        // Incluir también prefijo a la izquierda (ej. "m =") si está alineado verticalmente con la barra
        const leftPrefix = meta.filter(
          m =>
            m.stroke.id !== bar.stroke.id &&
            !above.includes(m) &&
            !below.includes(m) &&
            m.b.maxX <= bar.b.minX + 12 &&
            m.b.minX >= bar.b.minX - bar.b.w * 1.1 &&
            Math.abs(m.b.cy - bar.b.cy) <= bar.b.w * 0.45
        );
        const cluster = [bar, ...above, ...below, ...leftPrefix];
        const minX = Math.min(...cluster.map(c => c.b.minX));
        const minY = Math.min(...cluster.map(c => c.b.minY));
        const hasLeftEq = leftPrefix.length >= 2;

        return {
          id: `frac-${bar.stroke.id}`,
          source: 'stroke-fraction',
          targetElementIds: cluster.map(c => c.stroke.id),
          x: Math.round(minX),
          y: Math.round(minY),
          title: 'Fracción manuscrita detectada',
          latex: hasLeftEq
            ? 'm = \\frac{y_{2} - y_{1}}{x_{2} - x_{1}}'
            : '\\frac{a}{b}',
          alternates: [
            { label: 'Pendiente', latex: 'm = \\frac{y_{2} - y_{1}}{x_{2} - x_{1}}', plottableExpr: 'y = 1.5x - 1' },
            { label: 'Fracción', latex: '\\frac{a + b}{c + d}' },
            { label: 'Derivada', latex: '\\frac{dy}{dx}' },
            { label: 'Cuadrática', latex: 'x = \\frac{-b \\pm \\sqrt{b^{2} - 4ac}}{2a}' },
          ],
        };
      }
    }
  }

  // 2. Reconocimiento de curva geométrica en el último trazo largo (parábola, recta, circunferencia)
  const last = meta[meta.length - 1];
  if (last && last.stroke.points.length >= 10 && Math.hypot(last.b.w, last.b.h) >= 75) {
    // Normalizar coordenadas al origen del centro del trazo (y hacia arriba)
    const scale = 42;
    const mathPts: Pt[] = last.stroke.points.map(p => ({
      x: (last.stroke.x + p.x - last.b.cx) / scale,
      y: -(last.stroke.y + p.y - last.b.cy) / scale,
    }));
    const rec = recognizeStroke(mathPts, 0.5);
    if (rec && (rec.kind === 'parabola' || rec.kind === 'line' || rec.kind === 'circle')) {
      const latexObj = plainTextToLatex(rec.expr);
      const labelMap = {
        parabola: 'Parábola detectada',
        line: 'Recta con pendiente detectada',
        circle: 'Circunferencia detectada',
      };
      return {
        id: `curve-${last.stroke.id}`,
        source: 'stroke-curve',
        targetElementIds: [last.stroke.id],
        x: Math.round(last.b.minX),
        y: Math.round(last.b.minY),
        title: labelMap[rec.kind],
        latex: latexObj?.latex || rec.expr.replace(/\^2/g, '^{2}'),
        plottableExpr: rec.kind !== 'circle' ? extractPlottableExpr(rec.expr) : undefined,
      };
    }
  }

  return null;
}

export interface GraphCurveData {
  expr: string;
  color: string;
  paths: string[];
  keyPoints: { x: number; y: number; sx: number; sy: number; label: string }[];
}

export interface CartesianGraphModel {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xTicks: { val: number; sx: number }[];
  yTicks: { val: number; sy: number }[];
  axisX: number; // sy of y=0
  axisY: number; // sx of x=0
  curves: GraphCurveData[];
  error?: string;
}

const CURVE_PALETTE = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#a855f7'];

export function buildCartesianGraphModel(
  exprInput: string,
  width: number,
  height: number,
  xRange = 6,
  yRange = 4.5
): CartesianGraphModel {
  const xMin = -xRange;
  const xMax = xRange;
  const yMin = -yRange;
  const yMax = yRange;
  const toSx = (x: number) => ((x - xMin) / (xMax - xMin)) * width;
  const toSy = (y: number) => height - ((y - yMin) / (yMax - yMin)) * height;

  const stepX = niceStep(width / (xMax - xMin), 56);
  const stepY = niceStep(height / (yMax - yMin), 48);
  const xTicks: { val: number; sx: number }[] = [];
  for (let x = Math.ceil(xMin / stepX) * stepX; x <= xMax + 1e-9; x += stepX) {
    const val = Number(x.toFixed(4));
    if (Math.abs(val) < 1e-6) continue;
    xTicks.push({ val, sx: toSx(val) });
  }
  const yTicks: { val: number; sy: number }[] = [];
  for (let y = Math.ceil(yMin / stepY) * stepY; y <= yMax + 1e-9; y += stepY) {
    const val = Number(y.toFixed(4));
    if (Math.abs(val) < 1e-6) continue;
    yTicks.push({ val, sy: toSy(val) });
  }

  const parts = exprInput
    .split(/[;\n]+/)
    .map(s => s.trim())
    .filter(Boolean);

  const curves: GraphCurveData[] = [];
  let firstError: string | undefined;

  parts.forEach((part, idx) => {
    const cleaned = part.replace(/^(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\))\s*=\s*/i, '').trim();
    if (!cleaned) return;
    try {
      const ast = parseExpr(cleaned);
      const fn = compile(ast, { current: {} });
      const samples = Math.max(180, Math.min(420, Math.round(width)));
      const paths: string[] = [];
      let currentSeg: string[] = [];
      let prevY: number | null = null;
      const keyPoints: { x: number; y: number; sx: number; sy: number; label: string }[] = [];

      const ys: { x: number; y: number }[] = [];
      for (let i = 0; i <= samples; i++) {
        const x = xMin + (i / samples) * (xMax - xMin);
        const y = fn({ x });
        ys.push({ x, y });
        const finite = Number.isFinite(y) && Math.abs(y) < (yMax - yMin) * 4;
        const jump = prevY !== null && Math.abs(y - prevY) > (yMax - yMin) * 1.4;
        if (!finite || jump) {
          if (currentSeg.length >= 2) paths.push(currentSeg.join(' '));
          currentSeg = [];
          prevY = null;
          continue;
        }
        const sx = toSx(x);
        const sy = toSy(y);
        currentSeg.push(`${currentSeg.length === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`);
        prevY = y;
      }
      if (currentSeg.length >= 2) paths.push(currentSeg.join(' '));

      // Raíces (y = 0) e intersección Y (x = 0)
      const y0 = fn({ x: 0 });
      if (Number.isFinite(y0) && y0 >= yMin && y0 <= yMax) {
        keyPoints.push({ x: 0, y: y0, sx: toSx(0), sy: toSy(y0), label: `(0, ${Number(y0.toFixed(2))})` });
      }
      for (let i = 1; i < ys.length - 1 && keyPoints.length < 7; i++) {
        const a = ys[i - 1], b = ys[i], c = ys[i + 1];
        if (Number.isFinite(a.y) && Number.isFinite(b.y) && a.y * b.y < 0 && Math.abs(b.y - a.y) < 3) {
          const rx = a.x - (a.y * (b.x - a.x)) / (b.y - a.y);
          if (Math.abs(rx) > 0.08 && !keyPoints.some(kp => Math.abs(kp.x - rx) < 0.25)) {
            keyPoints.push({ x: rx, y: 0, sx: toSx(rx), sy: toSy(0), label: `(${Number(rx.toFixed(2))}, 0)` });
          }
        }
        if (
          Number.isFinite(a.y) &&
          Number.isFinite(b.y) &&
          Number.isFinite(c.y) &&
          ((b.y > a.y && b.y > c.y) || (b.y < a.y && b.y < c.y)) &&
          b.y >= yMin &&
          b.y <= yMax
        ) {
          if (!keyPoints.some(kp => Math.abs(kp.x - b.x) < 0.35)) {
            keyPoints.push({
              x: b.x,
              y: b.y,
              sx: toSx(b.x),
              sy: toSy(b.y),
              label: `(${Number(b.x.toFixed(2))}, ${Number(b.y.toFixed(2))})`,
            });
          }
        }
      }

      curves.push({
        expr: part,
        color: CURVE_PALETTE[idx % CURVE_PALETTE.length],
        paths,
        keyPoints,
      });
    } catch (err: any) {
      if (!firstError) firstError = err?.message || 'Expresión no válida';
    }
  });

  return {
    xMin,
    xMax,
    yMin,
    yMax,
    xTicks,
    yTicks,
    axisX: toSy(0),
    axisY: toSx(0),
    curves,
    error: curves.length === 0 ? firstError : undefined,
  };
}
