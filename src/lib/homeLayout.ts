import { GRID_COLS, getWidgetConstraints, type BentoWidgetId, type BentoWidgetItem } from './homeCatalog.ts';

export function clampWidgetRect(w: BentoWidgetItem): BentoWidgetItem {
  const { minW, maxW, minH, maxH } = getWidgetConstraints(w.id);
  const clampedW = Math.max(minW, Math.min(maxW, Math.min(GRID_COLS, Math.round(w.w))));
  const clampedH = Math.max(minH, Math.min(maxH, Math.round(w.h)));
  const clampedX = Math.max(0, Math.min(GRID_COLS - clampedW, Math.round(w.x)));
  const clampedY = Math.max(0, Math.round(w.y));
  return {
    ...w,
    x: clampedX,
    y: clampedY,
    w: clampedW,
    h: clampedH,
  };
}

export function rectsCollide(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

/**
 * Resolves overlaps on the 12-column grid deterministically.
 * If `priorityId` is supplied, that item keeps its exact coordinates, supports
 * clean direct swapping when dropped onto an occupied peer slot, shifts colliding
 * widgets downward and keeps the position of neighbors that do not collide.
 */
export function resolveGridLayout(
  items: BentoWidgetItem[],
  priorityId?: BentoWidgetId,
  priorOrigin?: { x: number; y: number; w: number; h: number }
): BentoWidgetItem[] {
  const clamped = items.map(clampWidgetRect);
  const enabled = clamped.filter(i => i.enabled);
  const disabled = clamped.filter(i => !i.enabled);

  const placed: BentoWidgetItem[] = [];
  let prioItem: BentoWidgetItem | undefined;

  if (priorityId) {
    prioItem = enabled.find(i => i.id === priorityId);
    if (prioItem) placed.push({ ...prioItem });
  }

  let others = enabled.filter(i => i.id !== priorityId);

  // Direct swap assist: if priority widget moved onto a single widget's center/area
  // and `priorOrigin` was provided, try placing that displaced widget into `priorOrigin.y / priorOrigin.x`
  if (prioItem && priorOrigin && (prioItem.x !== priorOrigin.x || prioItem.y !== priorOrigin.y)) {
    const directHits = others.filter(o => rectsCollide(prioItem!, o));
    if (directHits.length === 1) {
      const targetHit = directHits[0];
      const swapX = Math.max(0, Math.min(GRID_COLS - targetHit.w, priorOrigin.x));
      const swapY = Math.max(0, priorOrigin.y);
      const swapCandidate = { ...targetHit, x: swapX, y: swapY };
      if (!rectsCollide(swapCandidate, prioItem)) {
        others = others.map(o => (o.id === targetHit.id ? swapCandidate : o));
      }
    }
  }

  others.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));

  for (const item of others) {
    const cur = { ...item };
    let guard = 0;
    while (guard < 80) {
      const hit = placed.find(p => rectsCollide(cur, p));
      if (!hit) break;
      cur.y = hit.y + hit.h;
      guard++;
    }
    placed.push(cur);
  }

  const byId = new Map<BentoWidgetId, BentoWidgetItem>();
  for (const widget of [...placed, ...disabled]) byId.set(widget.id, widget);
  return clamped.map(orig => byId.get(orig.id) || orig);
}

/**
 * Packs enabled widgets upward without changing relative ordering, removing empty gaps.
 */
export function compactGridLayout(items: BentoWidgetItem[]): BentoWidgetItem[] {
  const clamped = resolveGridLayout(items);
  const enabled = clamped
    .filter(i => i.enabled)
    .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  const disabled = clamped.filter(i => !i.enabled);

  const placed: BentoWidgetItem[] = [];
  for (const item of enabled) {
    let bestY = 0;
    while (bestY < item.y) {
      const candidate = { ...item, y: bestY };
      if (!placed.some(p => rectsCollide(candidate, p))) break;
      bestY++;
    }
    placed.push({ ...item, y: bestY });
  }

  const byId = new Map<BentoWidgetId, BentoWidgetItem>();
  for (const p of [...placed, ...disabled]) byId.set(p.id, p);
  return clamped.map(orig => byId.get(orig.id) || orig);
}

export function findFirstFreeSlot(
  enabledItems: BentoWidgetItem[],
  w: number,
  h: number
): { x: number; y: number } {
  const maxY = enabledItems.reduce((acc, it) => Math.max(acc, it.y + it.h), 0);
  for (let y = 0; y <= maxY + 2; y++) {
    for (let x = 0; x <= GRID_COLS - w; x++) {
      const box = { x, y, w, h };
      if (!enabledItems.some(it => rectsCollide(box, it))) {
        return { x, y };
      }
    }
  }
  return { x: 0, y: maxY };
}

export function hasGridOverlap(items: BentoWidgetItem[]): boolean {
  const enabled = items.filter(i => i.enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      if (rectsCollide(enabled[i], enabled[j])) return true;
    }
  }
  return false;
}

export function sortWidgetsByGrid(items: BentoWidgetItem[]): BentoWidgetItem[] {
  return [...items].sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

interface Block {
  /** One widget, or two short ones stacked. */
  items: BentoWidgetItem[];
  heights: number[];
  height: number;
  /** Preferred and smallest width in narrow columns. */
  want: number;
  min: number;
}

/**
 * Lays the 12-column layout out on fewer columns, in reading order and without holes.
 *
 * Every row is filled edge to edge: the best split into rows is the one that keeps widths and heights
 * closest to what the person chose. The saved 12-column coordinates never change.
 */
export function projectLayoutToColumns(items: BentoWidgetItem[], cols: number): BentoWidgetItem[] {
  if (cols >= GRID_COLS) return sortWidgetsByGrid(items.filter(item => item.enabled));
  return fillRows(items, cols);
}

/** The same widgets in the same order, resized just enough to leave no holes on 12 columns. */
export function tidyLayout(items: BentoWidgetItem[]): BentoWidgetItem[] {
  const byId = new Map(fillRows(items, GRID_COLS).map(item => [item.id, clampWidgetRect(item)]));
  return compactGridLayout(items.map(item => byId.get(item.id) ?? item));
}

function fillRows(items: BentoWidgetItem[], cols: number): BentoWidgetItem[] {
  const ordered = sortWidgetsByGrid(items.filter(item => item.enabled));
  const heightOf = (item: BentoWidgetItem) => {
    if (cols === GRID_COLS) return item.h;
    const { minH } = getWidgetConstraints(item.id);
    return Math.max(minH, Math.min(item.h, item.id === 'horario_tiempo_real' ? 3 : cols === 1 ? 5 : 6));
  };
  const widthOf = (item: BentoWidgetItem) => {
    if (cols === GRID_COLS) return { want: item.w, min: getWidgetConstraints(item.id).minW };
    if (cols === 1) return { want: 1, min: 1 };
    if (cols === 2) return item.w <= 3 ? { want: 1, min: 1 } : { want: 2, min: 1 };
    const { minW } = getWidgetConstraints(item.id);
    const min = minW <= 2 ? 2 : 3;
    return { want: Math.max(min, item.w >= 7 ? 6 : item.w === 6 ? 4 : item.w <= 2 ? 2 : 3), min };
  };
  const blocksAt = (index: number): Block[] => {
    const first = ordered[index], second = ordered[index + 1];
    const h = heightOf(first);
    const single: Block = { items: [first], heights: [h], height: h, ...widthOf(first) };
    if (cols === 1 || !second || h > 3 || heightOf(second) > 3) return [single];
    const a = widthOf(first), b = widthOf(second);
    const heights = [h, heightOf(second)];
    return [single, { items: [first, second], heights, height: heights[0] + heights[1], want: Math.max(a.want, b.want), min: Math.max(a.min, b.min) }];
  };

  /** Best rows from `index` to the end, with their cost. */
  const memo = new Map<number, { cost: number; rows: Block[][] }>();
  const best = (index: number): { cost: number; rows: Block[][] } => {
    if (index >= ordered.length) return { cost: 0, rows: [] };
    const known = memo.get(index);
    if (known) return known;
    let result = { cost: Infinity, rows: [] as Block[][] };
    const grow = (row: Block[], at: number) => {
      const used = row.reduce((sum, block) => sum + block.min, 0);
      if (used > cols) return;
      if (row.length) {
        const cost = rowCost(row, cols);
        if (cost < result.cost) {
          const rest = best(at);
          if (cost + rest.cost < result.cost) result = { cost: cost + rest.cost, rows: [row, ...rest.rows] };
        }
      }
      if (at < ordered.length) for (const block of blocksAt(at)) grow([...row, block], at + block.items.length);
    };
    grow([], index);
    memo.set(index, result);
    return result;
  };

  const placed: BentoWidgetItem[] = [];
  let y = 0;
  for (const row of best(0).rows) {
    const height = rowHeight(row);
    const widths = rowWidths(row, cols);
    let x = 0;
    row.forEach((block, index) => {
      let top = y;
      block.items.forEach((item, position) => {
        const last = position === block.items.length - 1;
        const h = last ? y + height - top : block.heights[position];
        placed.push({ ...item, x, y: top, w: widths[index], h });
        top += h;
      });
      x += widths[index];
    });
    y += height;
  }
  return placed;
}

function rowHeight(row: Block[]): number {
  return Math.max(...row.map(block => block.height));
}

/** Widths that add up to `cols`, taking or giving columns to the block that is furthest from its wish. */
function rowWidths(row: Block[], cols: number): number[] {
  const widths = row.map(block => block.want);
  let left = cols - widths.reduce((sum, width) => sum + width, 0);
  while (left !== 0) {
    const step = Math.sign(left);
    let pick = -1;
    row.forEach((block, index) => {
      if (step < 0 && widths[index] <= block.min) return;
      const gap = (widths[index] - block.want) * step;
      const bigger = pick < 0 || gap < (widths[pick] - row[pick].want) * step || (gap === (widths[pick] - row[pick].want) * step && block.want > row[pick].want);
      if (bigger) pick = index;
    });
    widths[pick] += step;
    left -= step;
  }
  return widths;
}

function rowCost(row: Block[], cols: number): number {
  const widths = rowWidths(row, cols);
  const height = rowHeight(row);
  return row.reduce((cost, block, index) => {
    const last = block.items[block.items.length - 1];
    const lastHeight = height - block.height + block.heights[block.heights.length - 1];
    const tooTall = Math.max(0, lastHeight - getWidgetConstraints(last.id).maxH);
    const stretch = Math.abs(widths[index] - block.want) / cols;
    const tooWide = cols === GRID_COLS ? Math.max(0, widths[index] - Math.min(...block.items.map(item => getWidgetConstraints(item.id).maxW))) : 0;
    return cost + tooWide * 50 + stretch * stretch * 30 + (height - block.height) ** 2 + tooTall * 50 + (block.items.length > 1 ? .4 : 0);
  }, height * .15);
}

/**
 * Drops a widget at `rect` and lets the others settle around it.
 *
 * It only looks at where the widget is held, never at the previous step, so dragging back and forth
 * always gives the same result: it goes under whatever has its middle above the held top edge.
 */
export function placeWidget(items: BentoWidgetItem[], id: BentoWidgetId, rect: { x: number; y: number; w?: number; h?: number }): BentoWidgetItem[] {
  const current = items.find(item => item.id === id);
  if (!current) return items;
  const rest = compactGridLayout(items.filter(item => item.id !== id));
  const held = clampWidgetRect({ ...current, ...rect, enabled: true });
  let y = 0;
  for (const other of rest) {
    const sameColumns = other.enabled && other.x < held.x + held.w && other.x + other.w > held.x;
    if (sameColumns && other.y + other.h / 2 <= rect.y) y = Math.max(y, other.y + other.h);
  }
  const placed = resolveGridLayout([...rest, { ...held, y }], id);
  const byId = new Map(compactGridLayout(placed).map(item => [item.id, item]));
  return items.map(item => byId.get(item.id)!);
}

/** One step with the keyboard: over the neighbour above or below, or one column to the side. */
export function nudgeWidget(items: BentoWidgetItem[], id: BentoWidgetId, dx: number, dy: number): BentoWidgetItem[] {
  const item = items.find(widget => widget.id === id);
  if (!item) return items;
  if (!dy) return placeWidget(items, id, { x: item.x + dx, y: item.y });
  const column = items.filter(other => other.enabled && other.id !== id && other.x < item.x + item.w && other.x + other.w > item.x);
  const neighbour = dy > 0
    ? column.filter(other => other.y >= item.y + item.h).sort((a, b) => a.y - b.y)[0]
    : column.filter(other => other.y + other.h <= item.y).sort((a, b) => b.y + b.h - a.y - a.h)[0];
  if (!neighbour) return items;
  // `placeWidget` compares with the layout once this widget is gone, where the one below has moved up.
  const settled = compactGridLayout(items.filter(other => other.id !== id)).find(other => other.id === neighbour.id)!;
  return placeWidget(items, id, { x: item.x, y: dy > 0 ? settled.y + settled.h : settled.y });
}

/** Column where a held widget should land: the nearest edge of a neighbour when one is close, or the nearest column. */
export function snapColumn(items: BentoWidgetItem[], id: BentoWidgetId, held: number, w: number): number {
  const edges = items.flatMap(other => (other.enabled && other.id !== id ? [other.x, other.x + other.w, other.x - w] : []));
  let best = Math.round(held), distance = 0.95;
  for (const edge of [0, GRID_COLS - w, ...edges]) {
    if (edge < 0 || edge > GRID_COLS - w || Math.abs(edge - held) >= distance) continue;
    distance = Math.abs(edge - held);
    best = edge;
  }
  return Math.max(0, Math.min(GRID_COLS - w, best));
}
