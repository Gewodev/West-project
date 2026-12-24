const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.route(base + '/qa-download', route => route.fulfill({ contentType: 'text/html', body: '<main id="root"></main>' }));
    await page.route('**/src/lib/youtubeMusic.ts*', async route => {
      if (route.request().url().includes('original=1')) return route.continue();
      return route.fulfill({ contentType: 'application/javascript', body: `
        export * from '/src/lib/youtubeMusic.ts?original=1';
        export async function searchMusicCatalog() {
          return { songs: [
            {id:'wrong000001',title:'Otro título',artist:'Grupo QA',duration:184,provider:'youtube'},
            {id:'original123',title:'Canción QA',artist:'Grupo QA',duration:184,provider:'youtube'},
            {id:'replaced123',title:'Canción QA',artist:'Grupo QA',duration:184,provider:'youtube'},
          ],artists:[],albums:[] };
        }
        export const musicRecommendations = searchMusicCatalog;
      ` });
    });
    await page.goto(base + '/qa-download');
    await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const bridge = await fetch('/src/components/music/MediaDownloadBridge.tsx').then(response => response.text());
      const contextPath = bridge.match(/"([^"]*\/store\/AppContext\.tsx(?:\?t=\d+)?)"/)[1];
      const { AppProvider, useAppSnapshot } = await import(contextPath);
      const { default: Bridge } = await import('/src/components/music/MediaDownloadBridge.tsx');
      const { default: Downloads } = await import('/src/components/music/MusicDownloads.tsx');
      const { default: Discover } = await import('/src/components/music/MusicDiscover.tsx');
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(),
        settings: { notifications: false, musicOffline: false }
      }));
      const h = React.createElement;
      const root = ReactDOM.createRoot(document.querySelector('#root'));
      function Fixture({ enabled }) {
        window.snapshot = useAppSnapshot();
        return enabled ? h(React.Fragment, null, h(Bridge), h(Downloads), h(Discover)) : null;
      }
      window.render = enabled => root.render(h(AppProvider, null, h(Fixture, { enabled })));
      window.render(false);
      window.enableBridge = () => {
        window.isTauri = true;
        const callbacks = new Map();
        const events = new Map();
        let next = 0;
        window.urls = [];
        window.opened = [];
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
        const emit = (event, payload) => callbacks.get(events.get(event))?.({ payload });
        window.__TAURI_INTERNALS__ = {
          transformCallback: cb => { callbacks.set(++next, cb); return next; },
          invoke: async (cmd, data) => {
            if (cmd === 'plugin:event|listen') { events.set(data.event, data.handler); return data.handler; }
            if (cmd === 'get_download_path') return 'C:/West Music';
            if (cmd.startsWith('plugin:opener|') || cmd === 'open_document') { window.opened.push(data); return true; }
            if (cmd !== 'start_download') return null;
            if (['download:progress', 'download:file', 'download:complete'].some(event => !events.has(event))) {
              throw new Error('La descarga empezó antes de conectar sus eventos');
            }
            window.urls.push(data.url);
            const id = data.downloadId;
            if (data.url.endsWith('original123')) {
              emit('download:complete', { downloadId: id, success: false, errorMessage: 'Video unavailable' });
            } else {
              emit('download:file', { downloadId: id, type: 'completed', file: 'C:/West Music/Cancion QA.mp4' });
              emit('download:complete', { downloadId: id, success: true });
            }
          },
        };
        window.render(true);
      };
    });
    await page.waitForFunction(() => window.snapshot?.().hydrated);
    await page.evaluate(() => {
      window.enableBridge();
      window.snapshot().addToDownloadQueue({ url: 'https://www.youtube.com/watch?v=original123', type: 'video',
        title: 'Canción QA', artist: 'Grupo QA', totalItems: 1, duration: 184, format: 'mp4' });
    });
    await page.getByRole('button', { name: 'Abrir Canción QA', exact: true }).click();
    await page.waitForFunction(() => window.opened.length > 0);
    assert.deepEqual(await page.evaluate(() => window.urls.map(url => new URL(url).searchParams.get('v'))),
      ['original123', 'replaced123']);
    assert.equal(await page.evaluate(() => window.snapshot().downloadQueue[0].status), 'completed');
    await page.getByRole('button', { name: 'Abrir canción: Canción QA' }).first().click();
    const song = page.getByRole('dialog', { name: 'Opciones de la canción' });
    await song.getByRole('button', { name: 'Reproducir', exact: true }).waitFor();
    await song.getByRole('button', { name: 'Descargar', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS conexión de eventos antes de descargar, copia pública equivalente y apertura del archivo final.');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
