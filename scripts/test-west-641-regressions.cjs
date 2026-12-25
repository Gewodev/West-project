const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');

const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1432';

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 780, height: 580 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
    await page.route('**/qa-west-regressions', route => route.fulfill({
      contentType: 'text/html',
      body: '<div id="root" style="display:flex;width:100%;height:96vh"></div>',
    }));
    await page.route('**/covers/invalid.png', route => route.fulfill({ status: 404, body: '' }));
    await page.route('**/vi/abcdefghijk/hqdefault.jpg', route => route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"/>',
    }));
    const officialCover = 'https://cdn-images.dzcdn.net/qa-cover.svg';
    await page.route('https://api.deezer.com/search?**', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { data: [{ title: 'Canción de prueba', artist: { name: 'Artista de prueba' }, duration: 180, album: { cover_xl: officialCover } }] },
    }));
    await page.route(officialCover, route => route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150"/>',
    }));
    await page.goto(base + '/qa-west-regressions');
    await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { AppProvider, useAppSnapshot } = await import('/src/store/AppContext.tsx');
      const { default: Board } = await import('/src/components/views/ExcalidrawBoard.tsx');
      const { default: Playlists } = await import('/src/components/music/MusicPlaylists.tsx');
      const { default: WestSelect } = await import('/src/components/ui/WestSelect.tsx');
      const { default: WestDatePicker } = await import('/src/components/ui/WestDatePicker.tsx');
      const { default: WestTimePicker } = await import('/src/components/ui/WestTimePicker.tsx');
      const { default: CommandsSettings } = await import('/src/components/ui/CommandsSettings.tsx');
      const { default: LyricsPanel } = await import('/src/components/music/LyricsPanel.tsx');
      const { default: ProfileUsage } = await import('/src/components/ui/ProfileUsage.tsx');
      const { default: AnalyticsDrawer } = await import('/src/components/ui/AnalyticsDrawer.tsx');
      const { default: CoverBackdrop } = await import('/src/components/music/CoverBackdrop.tsx');
      const { default: GlobalPlayer } = await import('/src/components/GlobalPlayer.tsx');
      const { default: TrackArtworkDialog } = await import('/src/components/music/TrackArtworkDialog.tsx');
      const { default: MusicListeningRoom } = await import('/src/components/music/MusicListeningRoom.tsx');
      const { default: MusicRoomCanvasClip } = await import('/src/components/music/MusicRoomCanvasClip.tsx');
      await import('/src/components/music/music-studio.css');
      await import('/src/components/music/music-services.css');
      const { saveTrackLyricsOverride } = await import('/src/lib/lyrics.ts');
      const put = IDBObjectStore.prototype.put;
      window.boardWrites = 0;
      window.boardRenders = 0;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'projects') window.boardWrites++;
        return put.apply(this, args);
      };
      const h = React.createElement;
      const id = 'qa-track';
      await saveTrackLyricsOverride(id, {
        source: 'prueba', fetchedAt: Date.now(), plain: 'Una frase de prueba',
        lines: [{ time: 0, text: 'Una frase de prueba', words: [
          { time: 0, endTime: 0.3, text: 'Una' },
          { time: 0.3, endTime: 0.7, text: 'frase' },
          { time: 0.7, endTime: 0.9, text: 'de' },
          { time: 0.9, endTime: 1.5, text: 'prueba' },
        ] }],
      });
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(),
        currentTrackId: id,
        settings: { musicOffline: false, notifications: false, timeFormat: '12h' },
        studySessions: [{ id: 'study', duration: 1200, type: 'pomodoro', startedAt: new Date().toISOString() }],
        tracks: [{ id, title: 'Canción de prueba', artist: 'Artista de prueba', duration: 180, source: 'youtube', catalogId: 'ytm:abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', coverUrl: '/covers/invalid.png', isFavorite: false, listenedTime: 0 }],
        playlists: [{ id: 'qa-list', name: 'Lista de prueba', trackIds: [id], createdAt: Date.now() }],
      }));
      function Picker() {
        const [value, setValue] = React.useState('1');
        const [date, setDate] = React.useState('2026-11-20');
        const [time, setTime] = React.useState('14:00');
        return h('div', { style: { position: 'fixed', inset: 0, zIndex: 110000, background: '#151515', padding: 18 } },
          h(WestSelect, { value, onChange: setValue, ariaLabel: 'Formato QA', options: [{ value: '1', label: 'Opción 1' }, { value: '2', label: 'Opción 2' }] }),
          h(WestDatePicker, { value: date, onChange: setDate, ariaLabel: 'Fecha QA' }),
          h(WestTimePicker, { value: time, onChange: setTime, ariaLabel: 'Hora QA' }),
          h('output', { id: 'picker-values' }, `${date} ${time}`),
        );
      }
      function Analytics() {
        const sample = new Date().toISOString();
        const studySessions = [
          { id: 'p1', type: 'pomodoro', startedAt: sample, duration: 1200, pauseDuration: 60, pauseCount: 1 },
          { id: 'c2', type: 'chrono', startedAt: sample, duration: 2700, pauseDuration: 300, pauseCount: 2 },
        ];
        return h(AnalyticsDrawer, { isOpen: true, onClose: () => {}, studySessions, tasks: [] });
      }
      function Aura() {
        const cover = document.createElement('canvas');
        cover.width = cover.height = 40;
        const paint = cover.getContext('2d');
        paint.fillStyle = '#c02020'; paint.fillRect(0, 0, 40, 40);
        paint.fillStyle = '#2040c0'; paint.fillRect(20, 0, 20, 40);
        return h(CoverBackdrop, { cover: cover.toDataURL(), moving: true });
      }
      function CanvasClip() {
        return h(MusicRoomCanvasClip, {
          clip: { kind: 'clip', url: window.qaVideo, loopStart: 0, loopDuration: 6 },
          playing: true,
          videoRef: window.qaClipRef ||= { current: null },
          onFramePalette: (url, palette) => { window.qaClipPalettes.push({ url, palette }); },
          onFallback: () => { window.qaVideoFallback = true; },
        });
      }
      const fixtures = { board: Board, list: Playlists, picker: Picker, chords: CommandsSettings, lyrics: LyricsPanel, usage: ProfileUsage, analytics: Analytics, aura: Aura, canvas: CanvasClip,
        music: () => h(React.Fragment, null, h(GlobalPlayer, { sidebarCollapsed: false }), h(TrackArtworkDialog)),
        room: () => h(MusicListeningRoom, { onBack: () => { window.closedRoom = true; } }),
      };
      function Fixture({ story }) {
        window.qaSnapshot = useAppSnapshot();
        if (story === 'board') return h(React.Profiler, { id: 'board', onRender: () => window.boardRenders++ }, h(Board));
        return h(fixtures[story]);
      }
      window.renderFixture = story => root.render(h(AppProvider, null, h(Fixture, { story })));
      const root = ReactDOM.createRoot(document.querySelector('#root'));
      window.renderFixture('board');
    });
    const board = page.locator('.wb-canvas');
    await board.waitFor();
    await page.waitForFunction(() => window.boardWrites > 0 && window.qaSnapshot().hydrated);
    const { x, y } = await board.boundingBox();
    const beforeHover = await page.evaluate(() => window.boardRenders);
    for (let step = 1; step <= 24; step++) {
      await board.dispatchEvent('pointermove', { clientX: x + 240 + step * 5, clientY: y + 200, pointerId: 1, buttons: 0 });
    }
    await page.waitForFunction(() => /^-?\d+, -?\d+$/.test(document.querySelector('.wb-cursor-coordinates')?.textContent));
    const idleRenders = await page.evaluate(before => window.boardRenders - before, beforeHover);
    assert.equal(idleRenders, 0, 'El puntero inactivo conserva las coordenadas sin volver a renderizar el tablero');
    await page.keyboard.press('2');
    await page.waitForFunction(() => document.querySelector('.wb-canvas')?.dataset.wbTool === 'rectangle');
    assert.ok(await page.evaluate(([px, py]) =>
      document.elementFromPoint(px, py)?.closest('.wb-canvas') !== null, [x + 390, y + 245]));
    await page.mouse.move(x + 390, y + 245);
    await page.mouse.down();
    const beforeDrag = await page.evaluate(() => window.boardWrites);
    for (let step = 1; step <= 28; step++) {
      await page.mouse.move(x + 390 + step * 8, y + 245 + step * 5);
    }
    const writesDuringDrag = await page.evaluate(before => window.boardWrites - before, beforeDrag);
    await page.mouse.up();
    await page.waitForFunction(before => window.boardWrites > before, beforeDrag);
    await page.evaluate(() => window.renderFixture('list'));
    await page.getByRole('button', { name: /Lista de prueba/ }).click();
    const row = page.getByRole('button', { name: /Reproducir Canción de prueba/ });
    await row.waitFor();
    await row.locator('img').evaluate(image => image.decode()).catch(() => {});
    const artwork = await row.locator('img').getAttribute('src');
    const storedBoard = await page.evaluate(async () => (await import('/src/lib/boardProjects.ts')).loadBoardProjects());
    assert.deepEqual(errors, []);
    assert.ok(storedBoard.some(board => board.elements.some(element => element.width >= 190)), 'Persiste el final del trazo al salir');
    assert.equal(writesDuringDrag, 0, 'Arrastrar no escribe en el almacenamiento');
    assert.match(artwork, /(?:\/vi\/abcdefghijk\/hqdefault\.jpg|https:\/\/cdn-images\.dzcdn\.net\/qa-cover\.svg)$/, 'Recupera la portada oficial o miniatura de la grabación exacta');
    await page.evaluate(() => window.renderFixture('picker'));
    const picker = page.getByRole('button', { name: 'Formato QA' });
    await picker.click();
    await page.getByRole('option', { name: 'Opción 2' }).click({ timeout: 3000 });
    assert.match(await picker.textContent(), /Opción 2/);
    await picker.click();
    await page.keyboard.press('Escape');
    assert.equal(await picker.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Fecha QA', exact: true }).click();
    await page.getByRole('button', { name: 'Hoy', exact: true }).click({ timeout: 3000 });
    assert.doesNotMatch(await page.locator('#picker-values').textContent(), /2026-11-20/);
    await page.getByRole('button', { name: 'Hora QA', exact: true }).click();
    const timeInput = page.getByRole('textbox', { name: 'Escribir hora' });
    await timeInput.fill('3:27 PM');
    await timeInput.press('Enter');
    assert.match(await page.locator('#picker-values').textContent(), /15:27/);
    await page.getByRole('button', { name: 'Hora QA', exact: true }).click();
    await page.getByRole('button', { name: '4 PM', exact: true }).click();
    assert.match(await page.locator('#picker-values').textContent(), /15:27/, 'La hora no debe cambiar antes de confirmar');
    await page.getByRole('button', { name: '31', exact: true }).click();
    await page.getByRole('button', { name: 'Aplicar hora', exact: true }).click();
    assert.match(await page.locator('#picker-values').textContent(), /16:31/);

    await page.evaluate(() => window.renderFixture('chords'));
    await page.getByRole('button', { name: 'Personalizar atajo de Horario rápido' }).click();
    const capture = page.getByRole('textbox', { name: 'Capturar atajo de Horario rápido' });
    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    assert.equal(await capture.count(), 1);
    await page.keyboard.down('J');
    assert.equal(await capture.getAttribute('data-captured-combo'), 'Ctrl+Shift+J');
    assert.equal(await capture.count(), 1, 'La combinación debe confirmarse al soltar las teclas');
    await page.keyboard.up('J');
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');
    await capture.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => localStorage.getItem('apheka_schedule_shortcut')), 'Ctrl+Shift+J');

    await page.evaluate(() => window.renderFixture('usage'));
    await page.getByRole('region', { name: 'Uso en este dispositivo' }).waitFor();
    await page.getByText('20 min', { exact: true }).waitFor();

    await page.evaluate(() => {
      window.qaSnapshot().playTrack('qa-track', true);
      window.renderFixture('lyrics');
    });
    const lyrics = page.getByRole('region', { name: 'Letra de la canción' });
    const highlighted = lyrics.locator('[data-active="true"] .lyric-char');
    await highlighted.first().waitFor({ state: 'attached' }).catch(async error => {
      console.error(await lyrics.textContent().catch(() => ''), await page.evaluate(() => window.qaSnapshot().currentTrackId));
      throw error;
    });
    await lyrics.and(page.locator('[data-highlight-mode=word]')).waitFor();
    assert.equal(await highlighted.count(), 4);
    await page.evaluate(() => window.qaSnapshot().updateSettings({ lyricsHighlightMode: 'character' }));
    await lyrics.and(page.locator('[data-highlight-mode=character]')).waitFor();
    assert.equal(await highlighted.count(), 19);
    await page.evaluate(() => window.qaSnapshot().updateSettings({ lyricsHighlightMode: 'phrase' }));
    await lyrics.and(page.locator('[data-highlight-mode=phrase]')).waitFor();
    assert.equal(await highlighted.count(), 0);
    const savedHighlight = await page.evaluate(async () => {
      await window.qaSnapshot().persistWorkspace();
      return JSON.parse(localStorage.getItem('owa_studio_data')).settings.lyricsHighlightMode;
    });
    assert.equal(savedHighlight, 'phrase');

    const voicePlan = await page.evaluate(async () => {
      const { planVoiceActionsWithAi } = await import('/src/lib/westAi.ts');
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        invoke: async () => ({ summary: 'Una tarea y un apunte', actions: [
          { type: 'create_note', title: 'Mitosis', content: 'Etapas de la división celular' },
          { type: 'create_task', title: 'Resolver los ejercicios', dueDate: '2026-11-30' },
          { type: 'create_event', title: 'Fecha ausente' },
          { type: 'create_event', title: 'Fecha imposible', date: '2026-11-31' },
          { type: 'create_event', title: 'Examen', date: '2026-12-02' },
        ] }),
      };
      try {
        return await planVoiceActionsWithAi('Explicación de un docente de prueba', { courses: [], noteFolders: [], tasks: [], events: [] }, 'quick_order');
      } finally {
        delete window.__TAURI_INTERNALS__;
        delete window.isTauri;
      }
    });
    assert.deepEqual(voicePlan.actions.map(action => action.title), ['Mitosis', 'Resolver los ejercicios', 'Examen']);

    await page.evaluate(() => window.renderFixture('analytics'));
    await page.getByRole('button', { name: 'Dispersión y Enfoque' }).click();
    const scatter = page.locator('[data-analytics-scatter-model]');
    await scatter.locator('[data-analytics-point=pomodoro]').waitFor();
    assert.equal(await scatter.locator('[data-analytics-point]').count(), 2);
    await page.getByRole('button', { name: 'Cronómetro', exact: true }).click();
    const chrono = scatter.locator('[data-analytics-point=chrono]');
    await chrono.focus();
    await scatter.getByText(/45 min ·/).waitFor();
    assert.equal(await scatter.locator('[data-analytics-point]').count(), 1);

    await page.evaluate(() => window.renderFixture('aura'));
    // The room shows the cover itself, blurred: its red side stays left and its blue side right.
    const backdrop = page.locator('.msc-backdrop-layer canvas');
    await backdrop.waitFor({ state: 'attached' });
    const sides = await backdrop.evaluate(canvas => {
      const paint = canvas.getContext('2d');
      return [0.1, 0.5, 0.9].map(x => [...paint.getImageData(Math.round(canvas.width * x), canvas.height >> 1, 1, 1).data]);
    });
    assert.ok(sides[0][0] > 150 && sides[0][2] < 80, 'left side keeps the red of the cover');
    assert.ok(sides[2][2] > 150 && sides[2][0] < 80, 'right side keeps the blue of the cover');
    assert.ok(sides[1][0] > 60 && sides[1][2] > 60, 'the edge between both is blurred');

    // A three-frame, 64×36 VP8 clip of a solid red color.
    const redClip = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJEEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEyTbuMU6uEHFO7a1OsggIu7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjMuMS4xMDFXQYxMYXZmNjMuMS4xMDFEiYhAf0AAAAAAABZUrmvXrgEAAAAAAABO14EBc8WIV0dL0PeODgicgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QJ7yGq4JCwgUC6gSSagQJVsIRVuYEBVe6BAOwBAAAAAAAAAgAAElTDZ/pzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYzLjEuMTAxc3PVY8CLY8WIV0dL0PeODghnyKBFo4dFTkNPREVSRIeTTGF2YzYzLjEuMTAxIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuNTAwMDAwMDAwAB9DtnX454EAo8OBAACAUAMAnQEqQAAkAABHCIWFiIWEiAICAnWqA/gCBwjVZ5mPN9IA/vp5X/9/qvf1Xv6r/dp/+6BP3QJ+6BP/c2gAo5aBAKcA0QEABRCsABgAGFgv9AAIjAAAo5aBAU0A0QEABRCsABgAGFgv9AAIjAAAHFO7a5G7j7OBALeK94EB8YIBsfCBAw==';
    await page.evaluate(clip => {
      const bytes = Uint8Array.from(atob(clip), character => character.charCodeAt(0));
      window.qaVideo = URL.createObjectURL(new Blob([bytes], {type:'video/webm'}));
      window.qaClipPalettes = [];
      window.renderFixture('canvas');
    }, redClip);
    await page.waitForFunction(() => window.qaClipPalettes.length === 1 || window.qaVideoFallback);
    assert.equal(await page.evaluate(() => window.qaVideoFallback), undefined);
    const colors = await page.evaluate(() => {
      const rgb = window.qaClipPalettes[0].palette.symbioteColors[0].match(/[0-9a-f]{2}/g).map(hex => parseInt(hex,16));
      return {rgb, match:window.qaClipPalettes[0].url===window.qaVideo};
    });
    assert.equal(colors.match,true);
    assert.ok(colors.rgb[0] > colors.rgb[1] * 1.5, 'El fondo refleja los rojos del fotograma real');
    await page.locator('.quiet-room-canvas-video').dispatchEvent('seeked');
    assert.equal(await page.evaluate(() => window.qaClipPalettes.length), 1, 'Buscar no vuelve a muestrear el vídeo');

    await page.evaluate(() => window.renderFixture('room'));
    await page.locator('.lyrics-hover-dock-zone').hover();
    await page.getByRole('button', { name: 'Arreglar letra', exact: true }).click();
    const lyricsDialog = page.getByRole('dialog', { name: 'Arreglar letra de esta canción' });
    await lyricsDialog.getByRole('tab', { name: 'Pegar LRC o texto' }).click();
    await lyricsDialog.locator('textarea').fill('[00:03.20] Esta corrección se guarda');
    await lyricsDialog.getByRole('button', { name: 'Guardar letra' }).click();
    await lyricsDialog.waitFor({ state: 'detached' });
    assert.match(await page.evaluate(async () => {
      const { getTrackLyricsOverride } = await import('/src/lib/lyrics.ts');
      return (await getTrackLyricsOverride('qa-track')).plain;
    }), /Esta corrección se guarda/);
    assert.equal(await page.evaluate(() => Boolean(window.closedRoom)), false);

    await page.evaluate(async () => {
      await import('/src/index.css');
      window.renderFixture('music');
    });
    await page.waitForFunction(() => window.qaSnapshot().tracks.some(track =>
      track.id === 'qa-track' && track.coverUrl === 'https://cdn-images.dzcdn.net/qa-cover.svg'));
    await page.evaluate(() => window.qaSnapshot().setCoverModalTrackId('qa-track'));
    const artworkDialog = page.getByRole('dialog', { name: 'Portada de canción' });
    await artworkDialog.getByRole('button', { name: 'Buscar portada' }).click();
    await artworkDialog.locator('img[src*="qa-cover.svg"]').waitFor();
    await artworkDialog.getByRole('button', { name: 'Listo' }).click();
    await page.evaluate(async () => {
      const { generalYtControl } = await import('/src/lib/ytEngine.ts');
      const { globalAudio } = await import('/src/store/AppContext.tsx');
      const state = window.qaSnapshot();
      state.setYoutubeVideoUrl(null);
      state.setIsPlayingMusic(false);
      const wav = new Uint8Array(44 + 8000 * 2 * 25);
      const header = new DataView(wav.buffer);
      const write = (offset, text) => [...text].forEach((char, index) => wav[offset + index] = char.charCodeAt(0));
      write(0, 'RIFF');
      header.setUint32(4, wav.length - 8, true);
      write(8, 'WAVEfmt ');
      header.setUint32(16, 16, true);
      header.setUint16(20, 1, true);
      header.setUint16(22, 1, true);
      header.setUint32(24, 8000, true);
      header.setUint32(28, 16000, true);
      header.setUint16(32, 2, true);
      header.setUint16(34, 16, true);
      write(36, 'data');
      header.setUint32(40, wav.length - 44, true);
      const loaded = new Promise(resolve => globalAudio.addEventListener('loadedmetadata', resolve, { once: true }));
      generalYtControl.directAudioTrackId = 'qa-track';
      globalAudio.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      globalAudio.load();
      await loaded;
      globalAudio.currentTime = 12;
    });
    await page.getByRole('button', { name: 'Desplegar reproductor' }).click();
    await page.getByRole('button', { name: 'Reproducir música' }).click();
    await page.waitForFunction(() => !window.__aphekaAudio.paused && window.__aphekaAudio.currentTime >= 12);
    await page.getByRole('button', { name: 'Pausar música' }).click();
    const pausedTime = await page.evaluate(() => window.__aphekaAudio.currentTime);
    await page.getByRole('button', { name: 'Reproducir música' }).click();
    assert.ok(await page.evaluate(() => window.__aphekaAudio.currentTime) >= pausedTime - 0.05);
    assert.equal(await page.evaluate(() => window.qaSnapshot().youtubeVideoUrl), null);
    await page.route('https://**/*', route => route.abort());
    await page.evaluate(async () => {
      const { clearTrackLyricsOverride } = await import('/src/lib/lyrics.ts');
      await clearTrackLyricsOverride('qa-track');
      const state = window.qaSnapshot();
      await state.updateTrack('qa-track', { title: 'Pista local sin letra', source: 'local', url: 'qa.wav', catalogId: undefined }, true);
      state.updateSettings({ musicOffline: true });
      document.documentElement.dataset.theme = 'claro';
      window.renderFixture('lyrics');
    });
    const emptyMessage = page.locator('.lyrics-empty-msg');
    await emptyMessage.waitFor();
    const color = await emptyMessage.evaluate(element => getComputedStyle(element).color);
    const channels = color.match(/\d+/g).slice(0, 3).map(Number);
    assert.ok(channels.every(channel => channel < 145), 'El mensaje sin letra debe leerse en tema claro');
    await page.evaluate(() => window.qaSnapshot().deleteTrack('qa-track'));
    await page.waitForFunction(() => {
      const state = window.qaSnapshot();
      return !state.tracks.some(track => track.id === 'qa-track') &&
        !state.playlists.some(list => list.trackIds.includes('qa-track')) && state.currentTrackId === null;
    });
    assert.deepEqual(errors, []);
    console.log(`Pizarra: ${idleRenders} renders en reposo y ${writesDuringDrag} escrituras durante el arrastre. Fondo con la portada difuminada. Ajustes, selectores, atajos, gráficas, letras y voz verificados.`);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
