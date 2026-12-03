const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');

async function run() {
  const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.route('https://www.youtube.com/embed/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Vídeo de prueba</title>' }));
    await page.addInitScript(() => localStorage.setItem('owa_studio_data', JSON.stringify({
      _savedAt: Date.now(), settings: { notifications: false, musicOffline: false },
    })));
    await page.goto(base);
    await page.locator('[data-apheka-view="inicio"]').waitFor();
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    await page.locator('.west-youtube-fold > summary').click();
    await page.getByRole('button', { name: 'Ir a Ajustes de Música' }).click();
    const account = page.getByRole('region', { name: 'Cuenta de YouTube Music' });
    await account.getByRole('button', { name: 'Autorizar YouTube Music' }).waitFor();
    await page.evaluate(() => {
      let musicOnly = true;
      let connected = false;
      const status = { connected: true, youtubeReady: true, name: 'Cuenta de prueba' };
      const song = { id: 'dQw4w9WgXcQ', title: 'Canción de prueba', channel: 'Canal de prueba', channelId: 'UCfixture', embeddable: true };
      window.westTestCalls = [];
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args) => {
          window.westTestCalls.push({ command, args });
          if (command === 'west_account_connect') { connected = true; return status; }
          if (command === 'west_account_status') return connected ? status : { connected: false, youtubeReady: false, name: '' };
          if (command === 'west_account_music_preference') {
            musicOnly = args.musicOnly ?? musicOnly;
            return musicOnly;
          }
          if (command === 'west_youtube_browse') {
            if (args.args.view === 'lists') return { items: [{ id: 'PLfixture', title: 'Lista de prueba' }] };
            if (args.args.view === 'list') return { items: [song] };
            return { items: [] };
          }
          return null;
        },
      };
    });
    await account.getByRole('button', { name: 'Autorizar YouTube Music' }).click();
    await account.getByText(/Cuenta de prueba.*Lectura de YouTube activa/).waitFor();
    assert.equal(await page.evaluate(() => window.westTestCalls.find(call => call.command === 'west_account_connect').args.grant), 'youtube');
    const filter = account.getByRole('checkbox', { name: 'Mostrar solo música en listas y favoritos' });
    await filter.uncheck();
    await page.waitForFunction(() => window.westTestCalls.some(call => call.command === 'west_account_music_preference' && call.args.musicOnly === false));
    await page.getByRole('button', { name: 'Cerrar Ajustes' }).click();
    if (!await page.locator('.west-youtube-fold').evaluate(details => details.open)) {
      await page.locator('.west-youtube-fold > summary').click();
    }
    await page.getByRole('button', { name: 'Listas', exact: true }).click();
    await page.getByRole('button', { name: 'Lista de prueba' }).click();
    await page.getByRole('button', { name: /Canción de prueba/ }).click();
    const frame = page.getByTitle('Canción de prueba', { exact: true });
    await frame.waitFor();
    assert.match(await frame.getAttribute('src'), /youtube\.com\/embed\/dQw4w9WgXcQ/);
    await page.getByRole('button', { name: 'Favoritas', exact: true }).click();
    await frame.waitFor({ state: 'detached' });
    await page.getByRole('heading', { name: 'Me gusta en YouTube' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS YouTube: conexión simulada, filtro, apertura de lista y retirada del reproductor al cambiar de vista.');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
