/*
 * West · Motor matemático de la Pizarra
 * ------------------------------------------------------------
 * Analizador seguro (sin eval) de expresiones con multiplicación implícita,
 * clasificación de enunciados al estilo de las calculadoras gráficas,
 * análisis numérico (raíces, extremos, intersecciones) y reconocimiento
 * de trazos a mano alzada (recta, parábola, circunferencia, elipse).
 */

export type MathNode =
  | { t: 'num'; v: number }
  | { t: 'var'; n: string }
  | { t: 'neg'; a: MathNode }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: MathNode; b: MathNode }
  | { t: 'call'; f: string; a: MathNode; prime?: number }
  | { t: 'fact'; a: MathNode };

type Tok =
  | { k: 'num'; v: number }
  | { k: 'id'; v: string }
  | { k: 'op'; v: string };

export type Scope = Record<string, number>;
export type UserFns = Record<string, (x: number) => number>;
export type Compiled = (scope: Scope) => number;

const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => 1 / Math.tan(x),
  sen: Math.sin, tg: Math.tan,
  sqrt: Math.sqrt, raiz: Math.sqrt, cbrt: Math.cbrt,
  abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
};
const CONSTS: Record<string, number> = { pi: Math.PI, tau: Math.PI * 2, e: Math.E };
const NAMES = [...Object.keys(FUNCS), 'pi', 'tau'].sort((a, b) => b.length - a.length);

function normalize(src: string): string {
  return src
    .replace(/[×·∙]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=');
}

function tokenize(src: string): Tok[] {
  const s = normalize(src);
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      if (s[j] === 'E' && /[0-9+-]/.test(s[j + 1] || '')) {
        j++;
        if (s[j] === '+' || s[j] === '-') j++;
        while (j < s.length && /[0-9]/.test(s[j])) j++;
      }
      const v = Number(s.slice(i, j));
      if (!Number.isFinite(v)) throw new Error(`Número no válido: ${s.slice(i, j)}`);
      out.push({ k: 'num', v });
      i = j;
      continue;
    }
    if (/[a-zA-Z_\u00C0-\u024F\u0370-\u03FF]/.test(c)) {
      let j = i;
      while (j < s.length && /[a-zA-Z_\u00C0-\u024F\u0370-\u03FF]/.test(s[j])) j++;
      let word = s.slice(i, j);
      // Divide identificadores encadenados: "ax" → a·x, "sinx" → sin·x, "2pix" → 2·pi·x
      while (word.length) {
        const lower = word.toLowerCase();
        const known = NAMES.find(n => lower.startsWith(n));
        if (known && (known.length > 1)) {
          out.push({ k: 'id', v: known });
          word = word.slice(known.length);
          continue;
        }
        out.push({ k: 'id', v: word[0] });
        word = word.slice(1);
      }
      i = j;
      continue;
    }
    if (c === '<' || c === '>') {
      if (s[i + 1] === '=') { out.push({ k: 'op', v: c + '=' }); i += 2; continue; }
      out.push({ k: 'op', v: c }); i++; continue;
    }
    if ('+-*/^(),=|!\'[]'.includes(c)) {
      out.push({ k: 'op', v: c === '[' ? '(' : c === ']' ? ')' : c });
      i++;
      continue;
    }
    throw new Error(`Símbolo no reconocido: «${c}»`);
  }
  return out;
}

class Parser {
  private p = 0;
  constructor(private toks: Tok[], private userFns: Set<string>) {}
  private peek(): Tok | undefined { return this.toks[this.p]; }
  private isOp(v: string) { const t = this.peek(); return !!t && t.k === 'op' && t.v === v; }
  private eat(v: string) {
    if (!this.isOp(v)) throw new Error(`Se esperaba «${v}»`);
    this.p++;
  }
  done() { return this.p >= this.toks.length; }

  parse(): MathNode {
    const n = this.expr();
    if (!this.done()) {
      const t = this.peek()!;
      throw new Error(`Símbolo inesperado «${t.k === 'num' ? t.v : t.v}»`);
    }
    return n;
  }

  private expr(): MathNode {
    let n = this.term();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.toks[this.p++] as { v: string }).v as '+' | '-';
      n = { t: 'bin', op, a: n, b: this.term() };
    }
    return n;
  }

  private startsPrimary(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.k === 'num' || t.k === 'id') return true;
    return t.k === 'op' && t.v === '(';
  }

  private term(): MathNode {
    let n = this.unary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/')) {
        const op = (this.toks[this.p++] as { v: string }).v as '*' | '/';
        n = { t: 'bin', op, a: n, b: this.unary() };
      } else if (this.startsPrimary()) {
        n = { t: 'bin', op: '*', a: n, b: this.power() };
      } else break;
    }
    return n;
  }

  private unary(): MathNode {
    if (this.isOp('-')) { this.p++; return { t: 'neg', a: this.unary() }; }
    if (this.isOp('+')) { this.p++; return this.unary(); }
    return this.power();
  }

  private power(): MathNode {
    let base = this.postfix();
    if (this.isOp('^')) {
      this.p++;
      const exp = this.unary();
      base = { t: 'bin', op: '^', a: base, b: exp };
    }
    return base;
  }

  private postfix(): MathNode {
    let n = this.primary();
    while (this.isOp('!')) { this.p++; n = { t: 'fact', a: n }; }
    return n;
  }

  private primary(): MathNode {
    const t = this.peek();
    if (!t) throw new Error('Expresión incompleta');
    if (t.k === 'num') { this.p++; return { t: 'num', v: t.v }; }
    if (t.k === 'op' && t.v === '(') {
      this.p++;
      const n = this.expr();
      this.eat(')');
      return n;
    }
    if (t.k === 'op' && t.v === '|') {
      this.p++;
      const n = this.expr();
      this.eat('|');
      return { t: 'call', f: 'abs', a: n };
    }
    if (t.k === 'id') {
      this.p++;
      const name = t.v;
      const lower = name.toLowerCase();
      if (FUNCS[lower]) {
        if (this.isOp('^')) {
          // sin^2(x) → (sin x)^2
          this.p++;
          const exp = this.unary();
          const arg = this.fnArg();
          return { t: 'bin', op: '^', a: { t: 'call', f: lower, a: arg }, b: exp };
        }
        return { t: 'call', f: lower, a: this.fnArg() };
      }
      if (this.userFns.has(name) && (this.isOp('(') || this.isOp('\''))) {
        let prime = 0;
        while (this.isOp('\'')) { this.p++; prime++; }
        this.eat('(');
        const a = this.expr();
        this.eat(')');
        return { t: 'call', f: name, a, prime };
      }
      if (lower in CONSTS && name !== 'E') return { t: 'num', v: CONSTS[lower] };
      return { t: 'var', n: name };
    }
    throw new Error(`Símbolo inesperado «${t.v}»`);
  }

  private fnArg(): MathNode {
    if (this.isOp('(')) {
      this.p++;
      const n = this.expr();
      this.eat(')');
      return n;
    }
    return this.power();
  }
}

function gamma(z: number): number {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

export function parseExpr(src: string, userFns: Set<string> = new Set()): MathNode {
  const toks = tokenize(src);
  if (!toks.length) throw new Error('Expresión vacía');
  return new Parser(toks, userFns).parse();
}

export function freeVars(n: MathNode, acc: Set<string> = new Set()): Set<string> {
  switch (n.t) {
    case 'var': acc.add(n.n); break;
    case 'neg': case 'fact': freeVars(n.a, acc); break;
    case 'bin': freeVars(n.a, acc); freeVars(n.b, acc); break;
    case 'call': freeVars(n.a, acc); break;
  }
  return acc;
}

let callDepth = 0;
export function compile(n: MathNode, fns: { current: UserFns }): Compiled {
  switch (n.t) {
    case 'num': { const v = n.v; return () => v; }
    case 'var': { const k = n.n; return s => (k in s ? s[k] : NaN); }
    case 'neg': { const a = compile(n.a, fns); return s => -a(s); }
    case 'fact': { const a = compile(n.a, fns); return s => { const v = a(s); return v < 0 && Number.isInteger(v) ? NaN : gamma(v + 1); }; }
    case 'bin': {
      const a = compile(n.a, fns), b = compile(n.b, fns);
      switch (n.op) {
        case '+': return s => a(s) + b(s);
        case '-': return s => a(s) - b(s);
        case '*': return s => a(s) * b(s);
        case '/': return s => a(s) / b(s);
        case '^': return s => {
          const base = a(s), ex = b(s);
          if (base < 0 && !Number.isInteger(ex)) {
            // raíces impares reales: x^(1/3)
            const inv = 1 / ex;
            if (Math.abs(inv - Math.round(inv)) < 1e-9 && Math.round(inv) % 2 !== 0) return -Math.pow(-base, ex);
          }
          return Math.pow(base, ex);
        };
      }
      break;
    }
    case 'call': {
      const a = compile(n.a, fns);
      const builtin = FUNCS[n.f];
      if (builtin) return s => builtin(a(s));
      const name = n.f, prime = n.prime || 0;
      return s => {
        const f = fns.current[name];
        if (!f || callDepth > 24) return NaN;
        callDepth++;
        try {
          const x = a(s);
          if (prime === 0) return f(x);
          const h = 1e-4 * Math.max(1, Math.abs(x));
          if (prime === 1) return (f(x + h) - f(x - h)) / (2 * h);
          return (f(x + h) - 2 * f(x) + f(x - h)) / (h * h);
        } finally { callDepth--; }
      };
    }
  }
  return () => NaN;
}

/* ───────────────────────── Enunciados ───────────────────────── */

export type StatementKind =
  | 'empty' | 'error'
  | 'fnX'       // y = f(x)
  | 'fnY'       // x = g(y)
  | 'vline'     // x = c
  | 'implicit'  // F(x,y) = 0
  | 'points'    // (a,b), (c,d)
  | 'value'     // 2 + 3 → 5
  | 'solve'     // 2x + 3 = 7 → x = 2
  | 'param'     // a = 2
  | 'ineqX';    // y > f(x), y <= f(x)

export interface Statement {
  kind: StatementKind;
  error?: string;
  fnName?: string;          // nombre de función de usuario (f en f(x)=...)
  paramName?: string;
  f?: Compiled;             // según tipo: f(x), g(y), F(x,y), valor, etc.
  pointExprs?: [Compiled, Compiled][];
  ineq?: '<' | '>' | '<=' | '>=';
  params: string[];         // variables libres distintas de x, y
}

const RESERVED = new Set(['x', 'y']);

function splitTopLevel(src: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of src) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function isWrapped(s: string): boolean {
  if (!s.startsWith('(') || !s.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') {
      depth--;
      if (depth === 0 && i !== s.length - 1) return false;
    }
  }
  return depth === 0;
}

export function parseStatement(raw: string, userFnNames: Set<string>, fns: { current: UserFns }): Statement {
  const src = normalize(raw.trim());
  if (!src) return { kind: 'empty', params: [] };
  try {
    // Lista de puntos: (1,2), (3,4)
    if (/^\(/.test(src) && /\)$/.test(src)) {
      const items = splitTopLevel(src, ',').map(s => s.trim());
      if (items.every(isWrapped)) {
        const coordsList = items.map(it => splitTopLevel(it.slice(1, -1), ','));
        if (coordsList.every(c => c.length === 2)) {
          const pts: [Compiled, Compiled][] = [];
          const params = new Set<string>();
          for (const coords of coordsList) {
            const ax = parseExpr(coords[0], userFnNames), ay = parseExpr(coords[1], userFnNames);
            freeVars(ax, params); freeVars(ay, params);
            pts.push([compile(ax, fns), compile(ay, fns)]);
          }
          return { kind: 'points', pointExprs: pts, params: [...params].filter(p => !RESERVED.has(p)) };
        }
      }
    }

    const ineqMatch = src.match(/^(.*?)(<=|>=|<|>)(.*)$/);
    if (ineqMatch) {
      const lhs = ineqMatch[1].trim(), op = ineqMatch[2] as Statement['ineq'], rhs = ineqMatch[3].trim();
      if (lhs === 'y') {
        const node = parseExpr(rhs, userFnNames);
        const vars = freeVars(node);
        if (vars.has('y')) throw new Error('La desigualdad debe despejar y');
        return { kind: 'ineqX', ineq: op, f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v)) };
      }
      throw new Error('Escribe la desigualdad como y < f(x) o y ≥ f(x)');
    }

    const eqParts = splitTopLevel(src, '=');
    if (eqParts.length > 2) throw new Error('Usa un solo signo «=»');
    if (eqParts.length === 2) {
      const lhs = eqParts[0].trim(), rhs = eqParts[1].trim();
      if (!lhs || !rhs) throw new Error('Falta un lado de la igualdad');
      const fnDef = lhs.match(/^([a-zA-Z])\s*\(\s*x\s*\)$/);
      if (lhs === 'y' || fnDef) {
        const node = parseExpr(rhs, userFnNames);
        const vars = freeVars(node);
        if (vars.has('y')) {
          const L = parseExpr(lhs === 'y' ? 'y' : '0', userFnNames);
          return implicitFrom(L, node, fns);
        }
        return { kind: 'fnX', fnName: fnDef ? fnDef[1] : undefined, f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v)) };
      }
      if (lhs === 'x') {
        const node = parseExpr(rhs, userFnNames);
        const vars = freeVars(node);
        if (vars.has('x')) {
          return implicitFrom(parseExpr('x', userFnNames), node, fns);
        }
        if (vars.has('y')) return { kind: 'fnY', f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v)) };
        return { kind: 'vline', f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v)) };
      }
      if (/^[a-wzA-Z]$/.test(lhs) && lhs !== 'e') {
        const node = parseExpr(rhs, userFnNames);
        const vars = freeVars(node);
        if (!vars.has('x') && !vars.has('y')) {
          return { kind: 'param', paramName: lhs, f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v) && v !== lhs) };
        }
      }
      const L = parseExpr(lhs, userFnNames), R = parseExpr(rhs, userFnNames);
      const vars = new Set([...freeVars(L), ...freeVars(R)]);
      if (!vars.has('y')) {
        const cl = compile(L, fns), cr = compile(R, fns);
        return { kind: 'solve', f: s => cl(s) - cr(s), params: [...vars].filter(v => !RESERVED.has(v)) };
      }
      return implicitFrom(L, R, fns);
    }

    const node = parseExpr(src, userFnNames);
    const vars = freeVars(node);
    if (vars.has('x') && vars.has('y')) return implicitFrom(node, { t: 'num', v: 0 }, fns);
    if (vars.has('x')) return { kind: 'fnX', f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v)) };
    if (vars.has('y')) return { kind: 'fnY', f: compile(node, fns), params: [...vars].filter(v => !RESERVED.has(v)) };
    return { kind: 'value', f: compile(node, fns), params: [...vars] };
  } catch (err) {
    return { kind: 'error', error: err instanceof Error ? err.message : 'Expresión no válida', params: [] };
  }
}

function implicitFrom(L: MathNode, R: MathNode, fns: { current: UserFns }): Statement {
  const vars = new Set([...freeVars(L), ...freeVars(R)]);
  const cl = compile(L, fns), cr = compile(R, fns);
  return { kind: 'implicit', f: s => cl(s) - cr(s), params: [...vars].filter(v => !RESERVED.has(v)) };
}

/* ───────────────────────── Análisis numérico ───────────────────────── */

export interface NotablePoint { x: number; y: number; label: string; kind: 'root' | 'max' | 'min' | 'yint' | 'cross' | 'vertex' }

function bisect(f: (x: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2, fm = f(m);
    if (fm === 0) return m;
    if ((fa < 0) === (fm < 0)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}

function golden(f: (x: number) => number, a: number, b: number, findMax: boolean): number {
  const g = (Math.sqrt(5) - 1) / 2;
  const sgn = findMax ? -1 : 1;
  let c = b - g * (b - a), d = a + g * (b - a);
  for (let i = 0; i < 60; i++) {
    if (sgn * f(c) < sgn * f(d)) b = d; else a = c;
    c = b - g * (b - a); d = a + g * (b - a);
  }
  return (a + b) / 2;
}

export function findRoots(f: (x: number) => number, xmin: number, xmax: number, samples = 800, tol = 1e-6): number[] {
  const roots: number[] = [];
  const dx = (xmax - xmin) / samples;
  let px = xmin, py = f(px);
  for (let i = 1; i <= samples; i++) {
    const x = xmin + i * dx, y = f(x);
    if (Number.isFinite(py) && Number.isFinite(y)) {
      if (py === 0) roots.push(px);
      else if ((py < 0) !== (y < 0) && y !== 0) {
        const r = bisect(f, px, x);
        const fr = Math.abs(f(r));
        // descarta asíntotas (cambio de signo sin pasar por cero)
        if (fr < Math.max(tol, 1e-3 * Math.max(Math.abs(py), Math.abs(y)))) roots.push(r);
      }
    }
    px = x; py = y;
  }
  const out: number[] = [];
  for (const r of roots) if (!out.some(o => Math.abs(o - r) < dx * 0.75)) out.push(r);
  return out;
}

export function findExtrema(f: (x: number) => number, xmin: number, xmax: number, samples = 600): { x: number; y: number; max: boolean }[] {
  const out: { x: number; y: number; max: boolean }[] = [];
  const dx = (xmax - xmin) / samples;
  const ys: number[] = [];
  for (let i = 0; i <= samples; i++) ys.push(f(xmin + i * dx));
  for (let i = 1; i < samples; i++) {
    const a = ys[i - 1], b = ys[i], c = ys[i + 1];
    if (![a, b, c].every(Number.isFinite)) continue;
    const isMax = b > a && b >= c, isMin = b < a && b <= c;
    if (!isMax && !isMin) continue;
    // descarta picos de asíntota
    if (Math.abs(b - a) > (xmax - xmin) * 50) continue;
    const x = golden(f, xmin + (i - 1) * dx, xmin + (i + 1) * dx, isMax);
    const y = f(x);
    if (Number.isFinite(y)) out.push({ x, y, max: isMax });
  }
  return out;
}

export interface PolyInfo { degree: 0 | 1 | 2; a: number; b: number; c: number }

/** Detecta si f es polinómica de grado ≤ 2 comprobando diferencias finitas. */
export function detectPoly(f: (x: number) => number): PolyInfo | null {
  const c = f(0), p1 = f(1), m1 = f(-1);
  if (![c, p1, m1].every(Number.isFinite)) return null;
  const a = (p1 + m1 - 2 * c) / 2, b = (p1 - m1) / 2;
  const probe = [2, -2.5, 3.7, 0.37, -7.1, 11.3];
  for (const x of probe) {
    const v = f(x), expected = a * x * x + b * x + c;
    if (!Number.isFinite(v) || Math.abs(v - expected) > 1e-7 * Math.max(1, Math.abs(expected))) return null;
  }
  const clean = (v: number) => (Math.abs(v) < 1e-10 ? 0 : v);
  const A = clean(a), B = clean(b), C = clean(c);
  return { degree: A !== 0 ? 2 : B !== 0 ? 1 : 0, a: A, b: B, c: C };
}

/* ───────────────────────── Formato ───────────────────────── */

export function fmtNum(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : 'indefinido';
  if (Math.abs(v) < 1e-10) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e7 || abs < 1e-4) return v.toExponential(3).replace('e+', '·10^').replace('e-', '·10^-');
  const r = Number(v.toFixed(digits));
  return String(r);
}

function term(coef: number, body: string, first: boolean): string {
  if (Math.abs(coef) < 1e-12) return '';
  const sign = coef < 0 ? (first ? '-' : ' - ') : (first ? '' : ' + ');
  const abs = Math.abs(coef);
  const k = body && Math.abs(abs - 1) < 1e-12 ? '' : fmtNum(abs);
  return sign + k + body;
}

export function fmtLinear(m: number, b: number): string {
  const s = term(m, 'x', true) + term(b, '', !(Math.abs(m) > 1e-12));
  return `y = ${s || '0'}`;
}

export function fmtQuadratic(a: number, b: number, c: number): string {
  let s = term(a, 'x^2', true);
  s += term(b, 'x', !s);
  s += term(c, '', !s);
  return `y = ${s || '0'}`;
}

function shifted(v: string, h: number): string {
  if (Math.abs(h) < 1e-12) return v;
  return h > 0 ? `(${v} - ${fmtNum(h)})` : `(${v} + ${fmtNum(-h)})`;
}

export function fmtVertexForm(a: number, h: number, k: number): string {
  const base = `${shifted('x', h)}^2`.replace(/^x\^2$/, 'x^2');
  const coef = Math.abs(a - 1) < 1e-12 ? '' : Math.abs(a + 1) < 1e-12 ? '-' : fmtNum(a);
  const kk = Math.abs(k) < 1e-12 ? '' : k > 0 ? ` + ${fmtNum(k)}` : ` - ${fmtNum(-k)}`;
  return `y = ${coef}${base}${kk}`;
}

export function fmtCircle(h: number, k: number, r: number): string {
  const xs = Math.abs(h) < 1e-12 ? 'x^2' : `${shifted('x', h)}^2`;
  const ys = Math.abs(k) < 1e-12 ? 'y^2' : `${shifted('y', k)}^2`;
  return `${xs} + ${ys} = ${fmtNum(r * r)}`;
}

export function fmtEllipse(h: number, k: number, a: number, b: number): string {
  const xs = Math.abs(h) < 1e-12 ? 'x' : shifted('x', h);
  const ys = Math.abs(k) < 1e-12 ? 'y' : shifted('y', k);
  return `${xs}^2/${fmtNum(a * a)} + ${ys}^2/${fmtNum(b * b)} = 1`;
}

/* ───────────────────────── Ajuste y reconocimiento ───────────────────────── */

export type Pt = { x: number; y: number };

function solve3(m: number[][], v: number[]): number[] | null {
  const A = m.map((row, i) => [...row, v[i]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-12) return null;
    [A[col], A[piv]] = [A[piv], A[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const fct = A[r][col] / A[col][col];
      for (let c = col; c < 4; c++) A[r][c] -= fct * A[col][c];
    }
  }
  return [A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2]];
}

export function fitLine(pts: Pt[]): { m: number; b: number; r2: number } | null {
  const n = pts.length;
  if (n < 2) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of pts) { sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; }
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-12) return null;
  const m = (n * sxy - sx * sy) / den, b = (sy - m * sx) / n;
  return { m, b, r2: rSquared(pts, x => m * x + b) };
}

export function fitQuadratic(pts: Pt[]): { a: number; b: number; c: number; r2: number } | null {
  if (pts.length < 3) return null;
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (const { x, y } of pts) {
    const x2 = x * x;
    s0++; s1 += x; s2 += x2; s3 += x2 * x; s4 += x2 * x2;
    t0 += y; t1 += x * y; t2 += x2 * y;
  }
  const sol = solve3([[s4, s3, s2], [s3, s2, s1], [s2, s1, s0]], [t2, t1, t0]);
  if (!sol) return null;
  const [a, b, c] = sol;
  return { a, b, c, r2: rSquared(pts, x => a * x * x + b * x + c) };
}

export function fitCircle(pts: Pt[]): { h: number; k: number; r: number; err: number } | null {
  if (pts.length < 5) return null;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, sxz = 0, syz = 0;
  for (const { x, y } of pts) {
    const z = x * x + y * y;
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z;
  }
  const n = pts.length;
  const sol = solve3([[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], [-sxz, -syz, -sz]);
  if (!sol) return null;
  const [D, E, F] = sol;
  const h = -D / 2, k = -E / 2, r2 = h * h + k * k - F;
  if (r2 <= 0) return null;
  const r = Math.sqrt(r2);
  let err = 0;
  for (const p of pts) err += Math.abs(Math.hypot(p.x - h, p.y - k) - r);
  return { h, k, r, err: err / n / r };
}

function rSquared(pts: Pt[], f: (x: number) => number): number {
  const mean = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let ssr = 0, sst = 0;
  for (const p of pts) { ssr += (p.y - f(p.x)) ** 2; sst += (p.y - mean) ** 2; }
  return sst < 1e-12 ? 1 : 1 - ssr / sst;
}

/** Redondea a valores «bonitos» dentro de una tolerancia (imán algebraico). */
export function snapNice(v: number, unit: number, tol = 0.18): number {
  const candidates = [unit, unit / 2, unit / 4, unit / 10];
  for (const u of candidates) {
    const r = Math.round(v / u) * u;
    if (Math.abs(r - v) <= u * tol) return Number(r.toFixed(6));
  }
  return Number(v.toFixed(3));
}

export interface Recognized { expr: string; kind: 'line' | 'vline' | 'parabola' | 'sideParabola' | 'circle' | 'ellipse' }

/**
 * Reconoce un trazo a mano alzada (en coordenadas matemáticas) y devuelve la
 * ecuación equivalente. `unit` es el paso de cuadrícula visible para redondear.
 */
export function recognizeStroke(raw: Pt[], unit: number): Recognized | null {
  if (raw.length < 6) return null;
  // reduce a ~120 puntos equiespaciados
  const pts = resample(raw, 120);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, len = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    if (i) len += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
  }
  const w = maxX - minX, h = maxY - minY, diag = Math.hypot(w, h);
  if (diag < unit * 0.4) return null;
  const closed = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < diag * 0.22 && len > diag * 2;

  if (closed) {
    const c = fitCircle(pts);
    const ratio = Math.min(w, h) / Math.max(w, h);
    if (c && c.err < 0.09 && ratio > 0.8) {
      const hh = snapNice(c.h, unit), kk = snapNice(c.k, unit), r = snapNice(c.r, unit);
      return { kind: 'circle', expr: fmtCircle(hh, kk, r) };
    }
    const cx = snapNice((minX + maxX) / 2, unit), cy = snapNice((minY + maxY) / 2, unit);
    const a = snapNice(w / 2, unit), b = snapNice(h / 2, unit);
    let err = 0;
    for (const p of pts) {
      const d = Math.sqrt(((p.x - cx) / a) ** 2 + ((p.y - cy) / b) ** 2);
      err += Math.abs(d - 1);
    }
    if (err / pts.length < 0.12 && a > 0 && b > 0) return { kind: 'ellipse', expr: fmtEllipse(cx, cy, a, b) };
    return null;
  }

  // Recta por componentes principales (sirve para rectas empinadas)
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let cxx = 0, cyy = 0, cxy = 0;
  for (const p of pts) { cxx += (p.x - mx) ** 2; cyy += (p.y - my) ** 2; cxy += (p.x - mx) * (p.y - my); }
  const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const dirX = Math.cos(theta), dirY = Math.sin(theta);
  let perp = 0;
  for (const p of pts) perp += ((p.x - mx) * -dirY + (p.y - my) * dirX) ** 2;
  const rmsPerp = Math.sqrt(perp / pts.length);
  if (rmsPerp < diag * 0.028) {
    if (Math.abs(dirX) < Math.sin(Math.PI / 36)) return { kind: 'vline', expr: `x = ${fmtNum(snapNice(mx, unit))}` };
    let m = dirY / dirX;
    const niceSlopes = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (const s of niceSlopes) {
      for (const sg of [1, -1]) {
        const c = s * sg;
        if (Math.abs(Math.atan(m) - Math.atan(c)) < 0.035) { m = c; break; }
      }
    }
    const b = snapNice(my - m * mx, unit);
    return { kind: 'line', expr: fmtLinear(Number(m.toFixed(4)), b) };
  }

  // Parábola vertical y = a(x-h)^2 + k
  const qx = fitQuadratic(pts);
  const swapped = pts.map(p => ({ x: p.y, y: p.x }));
  const qy = fitQuadratic(swapped);
  const best = (qx?.r2 ?? 0) >= (qy?.r2 ?? 0) ? 'x' : 'y';
  const q = best === 'x' ? qx : qy;
  if (q && q.r2 > 0.975 && Math.abs(q.a) > 1e-4) {
    const hv = -q.b / (2 * q.a);
    const kv = q.c - (q.b * q.b) / (4 * q.a);
    const hh = snapNice(hv, unit), kk = snapNice(kv, unit);
    const aNice = snapNice(q.a, 0.5, 0.22) || Number(q.a.toFixed(2));
    if (best === 'x') return { kind: 'parabola', expr: fmtVertexForm(aNice, hh, kk) };
    // x = a(y-h)^2 + k
    const coef = Math.abs(aNice - 1) < 1e-12 ? '' : Math.abs(aNice + 1) < 1e-12 ? '-' : fmtNum(aNice);
    const base = Math.abs(hh) < 1e-12 ? 'y^2' : `${shifted('y', hh)}^2`;
    const kk2 = Math.abs(kk) < 1e-12 ? '' : kk > 0 ? ` + ${fmtNum(kk)}` : ` - ${fmtNum(-kk)}`;
    return { kind: 'sideParabola', expr: `x = ${coef}${base}${kk2}` };
  }
  return null;
}

function resample(pts: Pt[], n: number): Pt[] {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (total === 0) return pts.slice();
  const step = total / (n - 1);
  const out: Pt[] = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let d = Math.hypot(b.x - a.x, b.y - a.y);
    while (acc + d >= step && d > 0) {
      const t = (step - acc) / d;
      const q = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      out.push(q);
      a = q;
      d = Math.hypot(b.x - a.x, b.y - a.y);
      acc = 0;
    }
    acc += d;
  }
  if (out.length < n) out.push(pts[pts.length - 1]);
  return out;
}

/** Elige un paso de cuadrícula agradable (1, 2, 5 × 10^k) para `targetPx` píxeles. */
export function niceStep(scale: number, targetPx = 80): number {
  const raw = targetPx / scale;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  const m = n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10;
  return m * pow;
}
