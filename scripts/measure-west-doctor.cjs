const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';
const views = ['inicio', 'tareas', 'notas', 'estudio', 'planificacion', 'cursos', 'musica', 'pizarra', 'plugins'];

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      const view = new URLSearchParams(location.search).get('doctor');
      if (!view) return;
      localStorage.setItem('apheka_route_v2', JSON.stringify({ view, courseId: null }));
      localStorage.setItem('west_plugins_v2', JSON.stringify({
        installedIds: ['inicio', 'tareas', 'notas', 'estudio', 'planificacion', 'cursos', 'musica', 'pizarra'],
        updatedAt: Date.now(),
      }));
      const tasks = Array.from({ length: 150 }, (_, index) => ({
        id: 'doctor-task-' + index, title: 'Actividad de estudio ' + index,
        status: 'pendiente', priority: 'media', subtasks: [], files: [],
      }));
      const notes = Array.from({ length: 30 }, (_, index) => ({
        id: 'doctor-note-' + index, title: 'Apunte de estudio ' + index,
        content: '<p>Contenido de referencia</p>', course: '',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      }));
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(), tasks, notes,
        settings: { notifications: false, navigationMode: 'pinned', musicOffline: true, theme: 'dark' },
      }));
      window.doctorLongTasks = [];
      new PerformanceObserver(list => {
        window.doctorLongTasks.push(...list.getEntries().map(entry => ({ time: entry.startTime, duration: entry.duration })));
      }).observe({ type: 'longtask', buffered: true });
    });
    for (const view of views) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(base + '/?doctor=' + view, { waitUntil: 'domcontentloaded' });
      const root = page.locator(`[data-apheka-view="${view}"]:visible`).first();
      await root.waitFor();
      await page.waitForFunction(expected => Array.from(document.querySelectorAll('[data-apheka-view]'))
        .some(node => node.dataset.aphekaView === expected && node.getBoundingClientRect().width && node.childElementCount > 0), view);
      if (view === 'pizarra') await root.locator('.wb-canvas').waitFor();
      await page.waitForTimeout(300);
      const taskStart = await page.evaluate(() => performance.now());
      const count = await root.locator('*').count();
      assert.ok(count > 10, view + ' no montó su contenido');
      await page.setViewportSize({ width: 720, height: 768 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.waitForTimeout(400);
      const result = await root.evaluate((node, taskStart) => ({
        width: Math.round(node.getBoundingClientRect().width),
        pageOverflow: document.documentElement.scrollWidth - innerWidth,
        loadTasks: window.doctorLongTasks.filter(task => task.time < taskStart).length,
        resizeTasks: window.doctorLongTasks.filter(task => task.time >= taskStart).map(task => Math.round(task.duration)),
        crashes: JSON.parse(localStorage.getItem('owa_error_log_v1') || '[]').map(entry => entry.message),
      }), taskStart);
      assert.equal(result.pageOverflow, 0, 'Desbordamiento horizontal global en ' + view);
      assert.deepEqual(result.crashes, [], 'Error de módulo en ' + view);
      if (view === 'inicio') {
        assert.deepEqual(await page.evaluate(() => performance.getEntriesByType('resource')
          .map(entry => new URL(entry.name).pathname)
          .filter(path => /\/(Lienzo|Ajustes|Marketplace)-.*\.js$/.test(path))), []);
      }
      results.push({ view, ...result });
    }
    await page.locator('aside').first().getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('dialog', { name: 'Ajustes' }).waitFor();
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(results));
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
