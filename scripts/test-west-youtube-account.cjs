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
    await page.addInitScript(() => localStorage.setItem('owa_studio_data', JSON.stringify({
      _savedAt: Date.now(), settings: { notifications: false, musicOffline: false },
    })));
    await page.goto(base);
    await page.locator('[data-apheka-view="inicio"]').waitFor();
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    // Verify the ugly top fold is gone and replaced by the native YouTube Music tab.
    assert.equal(await page.locator('.west-youtube-fold').count(), 0);
    await page.getByRole('button', { name: 'YouTube Music', exact: true }).click();
    await page.getByRole('button', { name: 'Ajustes de Música' }).click();
    const account = page.getByRole('region', { name: 'Cuenta de YouTube Music' });
    await account.getByRole('button', { name: 'Autorizar YouTube Music' }).waitFor();
    await page.evaluate(() => {
      let musicOnly = true;
      let connected = false;
      const status = { connected: true, youtubeReady: true, name: 'Cuenta de prueba' };
      const song = { id: 'dQw4w9WgXcQ', title: 'Canción de prueba', channel: 'Canal de prueba', channelId: 'UCfixture', embeddable: false, duration: 213 };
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
            return { items: [song] };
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
    // Verify Explorar is the first and default tab without the massive Genres/Moods wall.
    const firstTab = page.locator('.west-yt-subtabs button').first();
    assert.equal((await firstTab.innerText()).trim(), 'Explorar');
    assert.equal(await firstTab.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByText('Géneros y estados de ánimo').count(), 0);
    // Inside the native YouTube Music tab: browse playlists, open a list, play even non-embeddable track in West's unified player.
    await page.getByRole('button', { name: 'Tus listas', exact: true }).click();
    await page.locator('.west-yt-playlist-card').getByRole('button', { name: 'Descargar esto', exact: true }).waitFor();
    await page.getByRole('button', { name: /Lista de prueba/ }).click();
    await page.locator('.west-yt-hero-actions').getByRole('button', { name: 'Descargar esto', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Canción de prueba/ }).click();
    await page.waitForFunction(() => !!localStorage.getItem('owa_current_track_id'));
    await page.getByRole('button', { name: /Guardar Canción de prueba/ }).click();
    await page.getByRole('button', { name: 'Volver a listas' }).click();
    await page.getByRole('button', { name: 'Me gusta', exact: true }).click();
    await page.locator('.west-yt-header-right').getByRole('button', { name: 'Descargar todo', exact: true }).waitFor();
    await page.locator('.west-yt-row-main', { hasText: 'Canción de prueba' }).waitFor();
    // Verify Listas and Favoritas do NOT show YouTube Music's Me gusta section or tile.
    await page.getByRole('button', { name: 'Listas', exact: true }).click();
    await page.locator('.music-playlists').waitFor();
    assert.equal(await page.locator('.msc-youtube-cover').count(), 0);
    assert.equal(await page.getByText('YouTube Music', { exact: true }).count(), 1); // only top nav tab
    await page.getByRole('button', { name: 'Favoritas', exact: true }).click();
    await page.locator('.msc-favorites').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Me gusta de YouTube Music' }).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS YouTube: pestaña nativa sin desplegable superior, conexión, filtro, Descargar todo y separación de Listas/Favoritas.');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
