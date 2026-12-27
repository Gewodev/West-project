const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');

const root = path.resolve('dist');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + path.sep)) return response.writeHead(403).end();
  fs.readFile(file, (error, data) => {
    if (error) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }).end(data);
  });
});

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream', '--mute-audio'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, permissions: ['microphone'] });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('apheka_route_v2', JSON.stringify({ view: 'inicio', courseId: null }));
      localStorage.setItem('west_plugins_v2', JSON.stringify({ installedIds: ['inicio', 'plugin_grabadora'], updatedAt: Date.now() }));
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), settings: { notifications: false, musicOffline: true } }));
      Object.defineProperty(window, 'SpeechRecognition', { value: undefined });
      Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined });
      window.recorderAudit = { draws: 0 };
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.closest('[data-grabadora-studio]')) window.recorderAudit.draws++;
        return clear.apply(this, args);
      };
    });
    await page.goto(base);
    await page.locator('[data-apheka-view="inicio"]').waitFor();
    await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('keyval-store');
        request.onupgradeneeded = () => request.result.createObjectStore('keyval');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('keyval', 'readwrite');
        const store = tx.objectStore('keyval');
        store.delete('west_voice_clip_index_v2');
        store.put(Array.from({ length: 10 }, (_, i) => ({
          id: 'qa-legacy-' + i, title: 'Grabación anterior ' + i,
          createdAt: new Date(Date.now() - i * 1000).toISOString(), durationSec: 15,
          dataUrl: 'data:audio/webm;base64,AAAA', waveformPeaks: [0.1, 0.5],
          waveformMaxPeaks: [0.15, 0.7], speechRegions: [], transcriptText: 'Apunte anterior',
        })), 'west_voice_clips_v1');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      window.recorderReads = [];
      window.recorderWrites = [];
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        if (typeof key === 'string' && key.startsWith('west_voice_')) window.recorderReads.push(key);
        return get.call(this, key);
      };
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (typeof key === 'string' && key.startsWith('west_voice_')) window.recorderWrites.push(key);
        return put.call(this, value, key);
      };
      const remove = IDBObjectStore.prototype.delete;
      let interruptMigration = true;
      IDBObjectStore.prototype.delete = function (key) {
        const request = remove.call(this, key);
        if (key === 'west_voice_clips_v1' && interruptMigration) {
          interruptMigration = false;
          this.transaction.abort();
        }
        return request;
      };
    });
    await page.keyboard.press('Control+Shift+F');
    const studio = page.locator('[data-grabadora-studio]');
    await page.getByText('No se pudo abrir el historial de Grabadora. Tus audios guardados se conservan.').waitFor();
    await page.locator('aside').first().getByRole('button', { name: 'Inicio', exact: true }).click();
    await studio.waitFor({ state: 'hidden' });
    await page.evaluate(() => { window.recorderReads = []; });
    await page.keyboard.press('Control+Shift+F');
    await studio.getByText('Grabación anterior 9', { exact: true }).first().waitFor();
    assert.ok((await page.evaluate(() => window.recorderReads)).includes('west_voice_clip_index_v2'), 'El historial legado debe migrar a un índice independiente');
    await page.waitForFunction(() => window.recorderReads.includes('west_voice_clip_audio_v2:qa-legacy-0'));
    assert.deepEqual((await page.evaluate(() => window.recorderReads)).filter(key => key.startsWith('west_voice_clip_audio_v2:')), ['west_voice_clip_audio_v2:qa-legacy-0']);
    await page.evaluate(() => { window.recorderWrites = []; });
    const title = studio.getByRole('textbox', { name: 'Título de la grabación' });
    await title.fill('Grabación migrada');
    await title.press('Enter');
    await studio.getByText('Grabación migrada', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.recorderWrites), ['west_voice_clip_index_v2']);
    await studio.getByText('Grabación anterior 9', { exact: true }).click();
    await page.waitForFunction(() => window.recorderReads.includes('west_voice_clip_audio_v2:qa-legacy-9'));
    await studio.locator('.rec-row', { hasText: 'Grabación anterior 9' }).hover();
    await studio.getByRole('button', { name: 'Eliminar Grabación anterior 9', exact: true }).click();
    await page.getByRole('dialog', { name: 'Confirmar eliminación de grabación' }).getByRole('button', { name: 'Sí, eliminar', exact: true }).click();
    await studio.getByText('Grabación anterior 9', { exact: true }).waitFor({ state: 'hidden' });
    const measure = phase => page.evaluate(async phase => {
      const before = { ...window.recorderAudit };
      const start = performance.now();
      await new Promise(resolve => setTimeout(resolve, 1800));
      const seconds = (performance.now() - start) / 1000;
      return { phase, drawsPerSecond: Math.round((window.recorderAudit.draws - before.draws) / seconds) };
    }, phase);
    await studio.getByRole('button', { name: 'Empezar a grabar', exact: true }).first().click();
    const pause = studio.getByTitle('Pausar grabación', { exact: true });
    await pause.waitFor();
    await studio.getByRole('group', { name: 'Marcas rápidas' }).getByRole('button', { name: '+ Examen', exact: true }).waitFor();
    for (const width of [1200, 720, 520]) {
      await page.setViewportSize({ width, height: 760 });
      const overflow = await studio.evaluate(element => element.scrollWidth - element.clientWidth);
      assert.ok(overflow <= 0, `La grabación en curso cabe a ${width} px`);
      await studio.getByRole('button', { name: 'Detener', exact: true }).waitFor({ timeout: 5000 });
    }
    await page.setViewportSize({ width: 1200, height: 760 });
    const active = await measure('grabando');
    await pause.click();
    const resume = studio.getByTitle('Reanudar grabación', { exact: true });
    await resume.waitFor();
    const paused = await measure('pausada');
    await resume.click();
    const resumed = await measure('reanudada');
    await studio.getByRole('button', { name: 'Detener', exact: true }).first().click();
    await studio.getByRole('button', { name: 'Empezar a grabar', exact: true }).first().waitFor();
    await studio.locator('.rec-row').nth(9).waitFor();
    assert.equal(await studio.locator('.rec-row').count(), 10);
    await studio.locator('[role="slider"]').waitFor();
    await studio.getByRole('button', { name: 'Reproducir', exact: true }).click();
    const playback = await measure('reproduciendo');
    console.log(JSON.stringify({ active, paused, resumed, playback, errors }));
    assert.ok(active.drawsPerSecond > 0 && active.drawsPerSecond <= 11, 'La onda en vivo se dibuja con cada nivel, diez veces por segundo');
    assert.equal(paused.drawsPerSecond, 0);
    assert.ok(resumed.drawsPerSecond > 0 && resumed.drawsPerSecond <= 11);
    assert.ok(playback.drawsPerSecond <= 61);
    await page.reload();
    await page.locator('aside').first().getByRole('button', { name: 'Grabadora', exact: true }).click();
    await studio.getByText('Grabación migrada', { exact: true }).waitFor();
    assert.equal(await studio.getByText('Grabación anterior 9', { exact: true }).count(), 0);
    const persisted = await page.evaluate(async () => {
      const db = await new Promise(resolve => {
        const request = indexedDB.open('keyval-store');
        request.onsuccess = () => resolve(request.result);
      });
      try {
        const store = db.transaction('keyval').objectStore('keyval');
        return await Promise.all(['west_voice_clips_v1', 'west_voice_clip_audio_v2:qa-legacy-9', 'west_voice_clip_index_v2']
          .map(key => new Promise(resolve => {
            const request = store.get(key);
            request.onsuccess = () => resolve(request.result);
          })));
      } finally { db.close(); }
    });
    assert.equal(persisted[0], undefined, 'El array legado se retira al migrar');
    assert.equal(persisted[1], undefined, 'Eliminar una grabación retira también su audio');
    assert.equal(persisted[2].length, 10);
    assert.ok(persisted[2].every(clip => !Object.hasOwn(clip, 'dataUrl')));

    await page.evaluate(() => {
      window.recorderMeterContexts = [];
      window.AudioContext = class extends AudioContext {
        resumeCalls = 0;
        get state() { return 'suspended'; }
        resume() {
          this.resumeCalls++;
          return new Promise(() => {});
        }
        createMediaStreamSource(stream) {
          window.recorderMeterContexts.push(this);
          return super.createMediaStreamSource(stream);
        }
      };
    });
    await studio.getByRole('button', { name: 'Empezar a grabar', exact: true }).first().click();
    await pause.waitFor({ timeout: 10000 });
    await page.waitForFunction(() => window.recorderMeterContexts.length === 1);
    assert.deepEqual(await page.evaluate(() => window.recorderMeterContexts.map(context => context.resumeCalls)), [1]);
    await studio.locator('.rec-clock').getByText(/^(?!00:00)\d{2}:\d{2}$/).waitFor();
    await studio.getByRole('button', { name: 'Detener', exact: true }).first().click();
    await studio.locator('.rec-row').nth(10).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
