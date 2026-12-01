const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('apheka_route_v2', JSON.stringify({ view: 'pizarra', courseId: null }));
      localStorage.setItem('west_angu_excalidraw_v1', JSON.stringify([{
        id: 'legacy', title: 'Tablero anterior', elements: [],
      }]));
      window.projectWrites = 0;
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'projects') window.projectWrites++;
        return put.apply(this, args);
      };
    });
    await page.goto(base);
    await page.getByRole('button', { name: 'Agregar Pizarra' }).click();
    const title = page.getByRole('textbox', { name: 'Nombre del proyecto' });
    await title.waitFor();
    assert.equal(await title.inputValue(), 'Tablero anterior');
    const menu = page.getByRole('button', { name: 'Menú de Pizarra' });
    await menu.click();
    const source = {
      title: 'Trazos de prueba', mathMode: true, canvasBg: '#ff0000',
      elements: [{ id: 'l', type: 'line', x: 0, y: 0, width: 100, height: 0, strokeWidth: 4, strokeColor: '#0088ff' },
        { id: 'r', type: 'rectangle', x: 0, y: 100, width: 100, height: 50, fillColor: '#ff0000' }],
    };
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Importar proyecto…' }).click();
    await (await chooser).setFiles({ name: 'prueba.pizarra.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(source)) });
    await page.waitForFunction(() => document.querySelector('[aria-label="Nombre del proyecto"]')?.value === 'Trazos de prueba');
    const download = async label => {
      await menu.click();
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: label }).click();
      return readFile(await (await event).path());
    };
    const exported = JSON.parse((await download('Exportar proyecto (.json)')).toString('utf8'));
    assert.equal(exported.mathMode, true);
    assert.equal(exported.elements.length, 2);
    assert.equal(exported.canvasBg, '#ff0000');
    const png = await download('Exportar trazos sin fondo');
    const pixels = await page.evaluate(async bytes => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return Array.from(ctx.getImageData(0, 0, image.width, image.height).data);
    }, Array.from(png));
    assert.equal(pixels[3], 0);
    assert.ok(pixels.some((value, i) => i % 4 === 3 && value > 0));
    assert.ok(!pixels.some((value, i) => i % 4 === 0 && value > 100 && pixels[i + 3] > 0));
    const before = await page.evaluate(() => window.projectWrites);
    const box = await page.locator('.wb-canvas').boundingBox();
    await page.keyboard.press('7');
    await page.mouse.move(box.x + box.width * .7, box.y + box.height * .65);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .8, box.y + box.height * .7, { steps: 30 });
    assert.equal(await page.evaluate(() => window.projectWrites), before, 'Un gesto activo no escribe en disco');
    await page.mouse.up();
    await page.waitForFunction(count => window.projectWrites > count, before);
    await page.waitForFunction(() => !document.body.textContent.includes('Guardado pendiente'));
    assert.equal(await page.evaluate(() => window.projectWrites), before + 1, 'Solo escribe el proyecto actualizado');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('[aria-label="Nombre del proyecto"]')?.value === 'Trazos de prueba');
    const roundTrip = JSON.parse((await download('Exportar proyecto (.json)')).toString('utf8'));
    assert.equal(roundTrip.elements.length, 3);
    assert.deepEqual(errors, []);
    console.log('PASS migración, proyecto editable, PNG transparente y guardado único por gesto con recuperación al reabrir.');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
