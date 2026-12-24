// En la app instalada, un diálogo abierto no tapa los botones de la ventana.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 680 } });
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      window.isTauri = true;
      window.windowCalls = [];
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: () => 1,
        invoke: async name => { if (name.startsWith('plugin:window|')) window.windowCalls.push(name.slice(14)); return name === 'west_account_status' ? { connected: false } : null; },
      };
      localStorage.setItem('apheka_route_v2', JSON.stringify({ view: 'tareas', courseId: null }));
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), settings: { notifications: false, navigationMode: 'pinned', musicOffline: true },
        tasks: [{ id: 'qa', title: 'Tarea de prueba', status: 'inicio', priority: 'medium', course: 'Sin curso', subtasks: [], files: [], notes: '', apuntes: '', studyTime: 0, createdAt: new Date().toISOString() }] }));
    });
    await page.goto(base);
    const minimize = page.getByRole('button', { name: 'Minimizar ventana' });
    await minimize.waitFor({ timeout: 45000 });
    const usable = async name => {
      const dialog = page.getByRole('dialog', { name }).first();
      await dialog.waitFor();
      await page.waitForFunction(label => document.querySelector(`[role=dialog][aria-label="${label}"]`).getBoundingClientRect().top >= 41, name);
      assert.ok((await dialog.boundingBox()).y + (await dialog.boundingBox()).height <= 681, name + ' cabe en la ventana');
      const before = await page.evaluate(() => window.windowCalls.filter(call => call === 'minimize').length);
      await minimize.click({ timeout: 3000 });
      await page.waitForFunction(count => window.windowCalls.filter(call => call === 'minimize').length === count, before + 1, { timeout: 10000 });
    };
    await page.getByText('Tarea de prueba').first().click();
    await usable('Detalle de tarea');
    await page.reload();
    await minimize.waitFor({ timeout: 45000 });
    await page.getByRole('button', { name: 'Ajustes', exact: true }).first().click();
    await usable('Ajustes');
    console.log('Window frame OK: controls stay usable with a dialog open');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
