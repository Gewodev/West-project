const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1432';
const stateKey = 'west_home_bento_v9';

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    page.setDefaultTimeout(25000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('west-workspace-test')) {
        localStorage.setItem('apheka_route_v2', JSON.stringify({ view: 'tareas', courseId: null }));
        localStorage.setItem('owa_studio_data', JSON.stringify({
          _savedAt: Date.now(),
          settings: { notifications: false, navigationMode: 'pinned', timeFormat: '12h', musicOffline: true },
          tasks: [{ id: 'qa-task', title: 'Preparar una sesión de prueba', status: 'pendiente', priority: 'media' }],
          notes: Array.from({ length: 10 }, (_, index) => ({
            id: 'qa-note-' + index, title: 'Apunte de prueba para la pestaña ' + index,
            content: '<p>Nota de prueba</p>', course: '', courseColor: '#2563eb',
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), isPinned: false,
          })),
        }));
        localStorage.setItem('angu_open_note_tabs_v1', JSON.stringify(Array.from({ length: 10 }, (_, index) => 'qa-note-' + index)));
        sessionStorage.setItem('west-workspace-test', '1');
      }
    });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const nav = page.locator('aside').first();
    const settings = page.getByRole('dialog', { name: 'Ajustes' });
    const layout = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), stateKey);
    const openSettings = async () => {
      await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
      await settings.getByRole('button', { name: 'Editar cuadrícula en Inicio' }).waitFor();
    };

    await openSettings();
    await settings.getByRole('button', { name: 'Elegir widgets' }).click();
    const shortcuts = settings.getByRole('switch', { name: 'Accesos rápidos' });
    assert.equal(await shortcuts.isChecked(), false);
    await shortcuts.check();
    assert.equal((await layout()).widgets.find(widget => widget.id === 'accesos_rapidos').enabled, true);
    await settings.getByRole('button', { name: 'Editar cuadrícula en Inicio' }).click();
    const editor = page.getByRole('region', { name: 'Editor de cuadrícula de Inicio' });
    await editor.waitFor();
    assert.equal(await page.locator('.west-grid-trigger-pill').count(), 0);
    const widget = page.locator('[data-widget-id=pomodoro_rapido]');
    await widget.scrollIntoViewIfNeeded();
    const before = await layout();
    const card = await widget.boundingBox();
    await page.mouse.move(card.x + card.width / 2, card.y + 15);
    await page.mouse.down();
    await page.mouse.move(card.x + card.width / 2, card.y + 95, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(({ key, saved }) =>
      localStorage.getItem(key) !== saved && JSON.parse(localStorage.getItem(key)).widgets.find(item => item.id === 'pomodoro_rapido').y !==
      JSON.parse(saved).widgets.find(item => item.id === 'pomodoro_rapido').y,
      { key: stateKey, saved: JSON.stringify(before) },
    );
    const after = await layout();

    await nav.getByRole('button', { name: 'Planificador', exact: true }).click();
    await page.getByRole('button', { name: 'Horario', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Configurar bloques', exact: true }).count(), 0);
    const openWeeklySettings = async () => {
      await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
      await settings.getByRole('button', { name: /Planificador y Horario/ }).click();
    };
    await openWeeklySettings();
    const time = page.getByRole('button', { name: 'Hora inicio', exact: true });
    await time.click();
    const picker = page.getByRole('dialog', { name: 'Hora inicio', exact: true });
    await picker.getByRole('button', { name: 'PM', exact: true }).click();
    await picker.getByRole('button', { name: '4 PM', exact: true }).click();
    await picker.getByRole('button', { name: '17', exact: true }).click();
    await picker.getByRole('button', { name: 'Aplicar hora' }).click();
    assert.match(await time.textContent(), /4:17pm/);
    await page.getByRole('button', { name: 'Hora fin', exact: true }).click();
    const end = page.getByRole('textbox', { name: 'Escribir hora' });
    await end.fill('6:00 PM');
    await end.press('Enter');
    await page.getByRole('textbox', { name: 'Actividad' }).fill('Bloque de prueba');
    await page.getByRole('button', { name: 'Añadir bloque', exact: true }).click();
    await page.getByText('Bloque de prueba', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    const monthly = page.getByRole('button', { name: 'Vista Mensual', exact: true });
    await monthly.click();
    assert.equal(await monthly.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Horario', exact: true }).click();
    await openWeeklySettings();
    await page.getByText('Bloque de prueba', { exact: true }).waitFor();
    await page.keyboard.press('Escape');

    await nav.getByRole('button', { name: 'Estudio', exact: true }).click();
    const upcoming = page.locator('[data-estudio-upcoming]');
    await upcoming.getByRole('button', { name: 'Vincular Preparar una sesión de prueba' }).click();
    await upcoming.getByRole('button', { name: 'Desvincular Preparar una sesión de prueba' }).waitFor();
    const stages = page.getByRole('region', { name: 'Progreso de la sesión' });
    await stages.getByRole('button', { name: 'Enfoque', exact: true }).click();
    await stages.getByText(/desde el inicio/).waitFor();

    await nav.getByRole('button', { name: 'Inicio', exact: true }).click();
    await widget.waitFor();
    assert.deepEqual((await layout()).widgets, after.widgets);
    assert.equal(await widget.evaluate(element => Number(element.style.getPropertyValue('--gy')) - 1),
      after.widgets.find(item => item.id === 'pomodoro_rapido').y);
    await page.reload();
    await widget.waitFor();
    assert.deepEqual((await layout()).widgets, after.widgets);
    for (const width of [1366, 900, 720]) {
      await page.setViewportSize({ width, height: 760 });
      await page.waitForFunction(() => {
        const grid = document.querySelector('.west-bento-grid');
        if (!grid) return false;
        const { width } = grid.getBoundingClientRect();
        const columns = width >= 960 ? 12 : width >= 640 ? 6 : width >= 420 ? 2 : 1;
        return width > 0 && Number(grid.dataset.cols) === columns;
      });
      const dimensions = await page.locator('.west-bento-grid').evaluate(grid => ({
        cols: grid.dataset.cols,
        container: grid.clientWidth,
        pageWidth: document.documentElement.scrollWidth,
        misplaced: [...grid.querySelectorAll('[data-widget-id]')].filter(card => {
          const bounds = card.getBoundingClientRect();
          const parent = grid.getBoundingClientRect();
          return !card.clientWidth || bounds.left < parent.left - 1 || bounds.right > parent.right + 1;
        }).map(card => card.dataset.widgetId),
      }));
      assert.ok(dimensions.pageWidth <= width + 2 && dimensions.misplaced.length === 0,
        `Inicio desborda a ${width}px: ${JSON.stringify(dimensions)}`);
    }

    await page.evaluate(() => sessionStorage.setItem('apheka_open_note', 'qa-note-0'));
    await nav.getByRole('button', { name: 'Notas', exact: true }).click();
    const strip = page.getByRole('group', { name: 'Pestañas de notas' });
    await strip.waitFor();
    assert.equal(await strip.locator('button[title="Cerrar pestaña"]').count(), 10);
    assert.ok(await strip.evaluate(element => element.scrollWidth > element.clientWidth));
    await strip.hover();
    await page.mouse.wheel(0, 640);
    await page.waitForFunction(() => document.querySelector('.west-note-tab-strip').scrollLeft > 0);
    const newTab = await page.getByRole('button', { name: 'Abrir nueva nota en pestaña' }).boundingBox();
    assert.ok(newTab && newTab.x + newTab.width <= 720);

    assert.deepEqual(errors, []);
    console.log('PASS: widgets persistentes, editor desde otra vista, arrastre, recarga, horario y rueda en 10 pestañas de Notas.');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
