const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');

async function run() {
  const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1472';
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(base)) return route.continue();
      if (url.startsWith('https://music.youtube.com/')) {
        return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { contents: {} } });
      }
      if (url.startsWith('https://api.deezer.com/')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: { id: 123, title: 'En Esta Habitación', artist: { name: 'Libido' }, duration: 230, album: { cover_xl: 'https://cdn-images.dzcdn.net/cover.jpg' }, data: [{ id: 123 }] },
        });
      }
      if (url.startsWith('https://itunes.apple.com/')) {
        return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { resultCount: 1, results: [] } });
      }
      if (url.startsWith('https://open.spotify.com/oembed')) {
        return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { provider_name: 'Spotify', thumbnail_url: 'https://i.scdn.co/image/cover' } });
      }
      if (url.startsWith('https://api.song.link/')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            linksByPlatform: {
              youtubeMusic: { url: 'https://www.youtube.com/watch?v=fQjwXKzI4Qo' },
              spotify: { url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' },
            },
            entitiesByUniqueId: {},
          },
        });
      }
      if (url.startsWith('https://lrclib.net/')) {
        return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [] });
      }
      if (url.startsWith('https://i.scdn.co/') || url.startsWith('https://cdn-images.dzcdn.net/')) {
        return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>' });
      }
      return route.abort();
    });

    await page.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(),
        settings: { notifications: false, musicOffline: false },
      }));
      let spStatus = {
        connected: false,
        clientId: '',
        redirectUri: 'http://127.0.0.1:47184/spotify-auth',
        displayName: '',
        email: '',
        avatar: '',
        product: '',
        canRefresh: false,
      };
      window.spCalls = [];
      window.isTauri = true;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (command, args) => {
          window.spCalls.push({ command, args });
          if (command === 'spotify_account_status') return spStatus;
          if (command === 'spotify_save_client_id') {
            spStatus = { ...spStatus, clientId: args.clientId };
            return spStatus;
          }
          if (command === 'spotify_account_connect') {
            spStatus = {
              ...spStatus,
              connected: true,
              displayName: 'Owa Spotify QA',
              product: 'premium',
              canRefresh: true,
            };
            return spStatus;
          }
          if (command === 'spotify_account_disconnect') {
            spStatus = { ...spStatus, connected: false, displayName: '', product: '', canRefresh: false };
            return spStatus;
          }
          if (command === 'spotify_browse') {
            const view = args?.args?.view;
            if (view === 'playlists') {
              return { items: [{ id: 'pl123', title: 'Lista Hi-Fi QA', owner: 'Owa', cover: 'https://i.scdn.co/image/cover', count: 1, url: 'https://open.spotify.com/playlist/pl123' }] };
            }
            if (view === 'playlist' || view === 'saved') {
              return { items: [{ id: 'spotify:4uLU6hMCjMI75M1A2tKUQC', title: 'En Esta Habitación', channel: 'Libido', duration: 230, thumbnail: 'https://i.scdn.co/image/cover', webpage_url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', isrc: 'PEQA12345678' }] };
            }
            return { items: [] };
          }
          if (command === 'music_catalog_request') {
            const u = args?.url || '';
            if (u.includes('api.song.link')) {
              return {
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  linksByPlatform: { youtubeMusic: { url: 'https://www.youtube.com/watch?v=fQjwXKzI4Qo' } },
                  entitiesByUniqueId: {},
                }),
              };
            }
            if (u.includes('api.deezer.com')) {
              return { status: 200, contentType: 'application/json', body: JSON.stringify({ id: 123, title: 'En Esta Habitación', artist: { name: 'Libido' }, album: { cover_xl: 'https://cdn-images.dzcdn.net/cover.jpg' }, data: [{ id: 123 }] }) };
            }
            if (u.includes('open.spotify.com/oembed')) {
              return { status: 200, contentType: 'application/json', body: JSON.stringify({ provider_name: 'Spotify' }) };
            }
            return { status: 200, contentType: 'application/json', body: '{}' };
          }
          return null;
        },
      };
    });

    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('button', { name: /Música y Audio/ }).click();

    // 1. Streaming quality, Canvas resolution & Sound preset persistence
    await page.getByRole('group', { name: 'Calidad de streaming' }).getByRole('button', { name: /Equilibrada/ }).click();
    await page.getByRole('group', { name: 'Resolución de Canvas oficial' }).getByRole('button', { name: /Full HD 1080p/ }).click();
    await page.getByRole('group', { name: 'Perfil de sonido' }).getByRole('button', { name: 'Estudio HD', exact: true }).click();
    await page.waitForFunction(() => {
      const prefs = JSON.parse(localStorage.getItem('west_audio_prefs_v1') || 'null');
      return prefs?.streamAudioQuality === 'balanced' && prefs?.canvasQuality === 'hd' && prefs?.audioPreset === 'studio';
    });

    // 2. Dedicated music servers health matrix
    await page.getByRole('button', { name: 'Comprobar servidores' }).click();
    const serverGrid = page.getByRole('region', { name: 'Estado de servidores dedicados' });
    await serverGrid.waitFor();
    assert.equal(await serverGrid.locator('.west-server-chip').count(), 6);

    // 3. Spotify official OAuth PKCE connect & browse
    const spSection = page.getByRole('region', { name: 'Cuenta oficial de Spotify' });
    await spSection.getByLabel('Client ID oficial de Spotify').fill('0123456789abcdef0123456789abcdef');
    await spSection.getByRole('button', { name: 'Guardar ID' }).click();
    await spSection.getByText(/Client ID guardado/).waitFor();
    await spSection.getByRole('button', { name: 'Conectar con Spotify' }).click();
    await spSection.getByText(/Owa Spotify QA/).waitFor();
    await page.getByRole('button', { name: 'Cerrar Ajustes' }).click();

    // 4. Open native Spotify tab inside Música and play via ISRC/Odesli bridge
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    await page.getByRole('button', { name: 'Spotify', exact: true }).click();
    await page.getByText('Lista Hi-Fi QA').waitFor();
    await page.getByRole('tab', { name: /Me gusta/ }).click();
    await page.getByRole('button', { name: /Reproducir En Esta Habitación/ }).click();
    await page.waitForFunction(() => !!localStorage.getItem('owa_current_track_id'));
    const calledSongLink = await page.evaluate(() =>
      window.spCalls.some(c => c.command === 'music_catalog_request' && String(c.args?.url || '').includes('api.song.link'))
    );
    assert.equal(calledSongLink, true, 'La reproducción desde Spotify debe consultar el puente ISRC/Odesli');
    await page.getByRole('button', { name: /Guardar En Esta Habitación/ }).click();
    await page.getByRole('button', { name: 'Mis canciones', exact: true }).click();
    await page.getByText('En Esta Habitación').first().waitFor();

    assert.deepEqual(errors, []);
    console.log('PASS streaming HD, servidores dedicados, Spotify OAuth PKCE e integración ISRC/Odesli');
  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
