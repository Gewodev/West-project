// Every ready-made layout of Inicio must respect the limits of its widgets and leave no holes at any column count.
import assert from 'node:assert/strict';
import { GRID_COLS, HOME_PRESETS, getWidgetConstraints, presetWidgets } from '../src/lib/homeCatalog.ts';
import { compactGridLayout, hasGridOverlap, projectLayoutToColumns, sortWidgetsByGrid } from '../src/lib/homeLayout.ts';

for (const preset of HOME_PRESETS) {
  const widgets = presetWidgets(preset.id);
  assert.deepEqual(compactGridLayout(widgets), widgets, `${preset.id}: hay huecos por cerrar`);
  for (const cols of [GRID_COLS, 6, 2, 1]) {
    const layout = projectLayoutToColumns(widgets, cols);
    const name = `${preset.id} a ${cols} columnas`;
    assert.equal(hasGridOverlap(layout), false, `${name}: widgets encimados`);
    assert.deepEqual(layout.map(item => item.id).sort(), widgets.filter(item => item.enabled).map(item => item.id).sort(), `${name}: faltan widgets`);
    const rows = Math.max(...layout.map(item => item.y + item.h));
    const area = layout.reduce((sum, item) => sum + item.w * item.h, 0);
    assert.equal(area, rows * cols, `${name}: quedan huecos`);
    for (const item of layout) {
      const limits = getWidgetConstraints(item.id);
      assert.ok(item.h >= limits.minH && item.h <= limits.maxH, `${name}: alto de ${item.id} fuera de límites (${item.h})`);
      if (cols === GRID_COLS) assert.ok(item.w >= limits.minW && item.w <= limits.maxW, `${name}: ancho de ${item.id} fuera de límites`);
    }
    if (process.argv.includes('--show')) {
      const map = Array.from({ length: rows }, () => Array(cols).fill('.'));
      sortWidgetsByGrid(layout).forEach(item => { for (let y = 0; y < item.h; y++) for (let x = 0; x < item.w; x++) map[item.y + y][item.x + x] = item.id.slice(0, 3); });
      console.log(`\n${name}\n${map.map(row => row.join(' ')).join('\n')}`);
    }
  }
}
console.log('Diseños de Inicio: sin huecos a 12, 6, 2 y 1 columnas.');
