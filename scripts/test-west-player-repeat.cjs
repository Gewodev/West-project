const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 740 } });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(base + '/qa-repeat', route => route.fulfill({ contentType: 'text/html', body: '<main id="root"></main>' }));
    const pcm = Buffer.alloc(44 + 8000 * 2 * 12);
    pcm.write('RIFF'); pcm.writeUInt32LE(pcm.length - 8, 4);
    pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16);
    pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
    pcm.writeUInt32LE(8000, 24); pcm.writeUInt32LE(16000, 28);
    pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34);
    pcm.write('data', 36); pcm.writeUInt32LE(pcm.length - 44, 40);
    await page.route(base + '/qa-repeat.wav', route => route.fulfill({ contentType: 'audio/wav', body: pcm }));
    await page.goto(base + '/qa-repeat');
    const preferences = await page.evaluate(async () => {
      const { dailyMusicOrder } = await import('/src/lib/dailyMusicOrder.ts');
      const { representativeMusicSearch } = await import('/src/lib/combinedMusic.ts');
      const { randomMusicQueue } = await import('/src/lib/musicRadio.ts');
      const { savePersistedLyricsOffset, getPersistedLyricsOffset } = await import('/src/lib/lyrics.ts');
      const items = Array.from({length: 12}, (_, index) => ({id: String(index)}));
      const dayOne = dailyMusicOrder(items, '2026-12-01').map(track => track.id);
      const ids = items.map(track => track.id);
      savePersistedLyricsOffset(1.2, 'first', 'Canción', 'Artista');
      savePersistedLyricsOffset(-0.8, 'second', 'Canción', 'Artista');
      savePersistedLyricsOffset(0, 'first', 'Canción', 'Artista');
      return {
        stable: dayOne.join() === dailyMusicOrder(items.slice().reverse(), '2026-12-01').map(track => track.id).join(),
        nextDay: dayOne.join() !== dailyMusicOrder(items, '2026-12-02').map(track => track.id).join(),
        shuffle: randomMusicQueue(ids, ['0', '5'], () => 0),
        offsets: [getPersistedLyricsOffset('first'), getPersistedLyricsOffset('second')],
        representative: representativeMusicSearch([
          { id: 'original', title: 'Yo Perreo Sola', artist: 'Bad Bunny' },
          { id: 'homonym', title: 'Yo Perreo Sola', artist: 'Otro artista' },
        ], [
          { id: 'adjacent', title: 'EoO', artist: 'Bad Bunny' },
          { id: 'unrelated', title: 'Tema ajeno', artist: 'Otro artista' },
        ], 'yo perreo sola').map(song => song.id),
      };
    });
    assert.equal(preferences.stable, true);
    assert.equal(preferences.nextDay, true);
    assert.equal(preferences.shuffle.length, 10);
    assert.equal(new Set(preferences.shuffle).size, 10);
    assert.ok(!preferences.shuffle.includes('0') && !preferences.shuffle.includes('5'));
    assert.deepEqual(preferences.offsets, [0, -0.8]);
    assert.deepEqual(preferences.representative, ['original', 'adjacent']);
    await page.reload();
    assert.equal(await page.evaluate(async () => (await import('/src/lib/lyrics.ts')).getPersistedLyricsOffset('second')), -0.8);
    const sequence = await page.evaluate(async () => {
      const { nextMusicSelection } = await import('/src/lib/musicRadio.ts');
      const tracks = ['a', 'b', 'fuera'].map(id => ({ id, title: id, artist: id, source: 'local', duration: 60 }));
      const state = { tracks, currentId: 'b', queue: [], sourcePool: ['a','b'], shuffle: false, cyclePlayed: ['a','b'] };
      return {
        none: nextMusicSelection({ ...state, repeat: 'none' }).id,
        all: nextMusicSelection({ ...state, repeat: 'all' }).id,
        one: nextMusicSelection({ ...state, repeat: 'one' }).id,
        onlyTrack: nextMusicSelection({ ...state, sourcePool: ['b'], repeat: 'all' }).id,
        empty: nextMusicSelection({ ...state, sourcePool: [], repeat: 'all' }).id,
        pending: nextMusicSelection({ ...state, currentId: 'a', cyclePlayed: ['a'], repeat: 'none' }).id,
        earlierOnly: nextMusicSelection({ ...state, cyclePlayed: ['b'], repeat: 'none' }).id,
      };
    });
    assert.deepEqual(sequence, { none: null, all: 'a', one: 'b', onlyTrack: 'b', empty: null, pending: 'b', earlierOnly: null });

    await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const playerSource = await fetch('/src/components/GlobalPlayer.tsx').then(response => response.text());
      const contextPath = playerSource.match(/"([^"]*\/store\/AppContext\.tsx(?:\?t=\d+)?)"/)[1];
      const { AppProvider, globalAudio, useAppSnapshot } = await import(contextPath);
      const { default: Player } = await import('/src/components/GlobalPlayer.tsx');
      await import('/src/quiet.css');
      const tracks = ['a','b','fuera'].map(id => ({ id, title: id, artist: 'QA', source: 'local', url: location.origin + '/qa-repeat.wav', duration: 12, isFavorite: false, listenedTime: 0 }));
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(), tracks, currentTrackId: 'b', settings: { notifications: false, musicOffline: true },
      }));
      localStorage.setItem('owa_player_expanded', '0');
      window.audio = globalAudio;
      function Fixture() {
        window.playerState = useAppSnapshot();
        return React.createElement(Player,{sidebarCollapsed:false});
      }
      ReactDOM.createRoot(document.querySelector('#root')).render(React.createElement(AppProvider,null,React.createElement(Fixture)));
    });
    try { await page.waitForFunction(() => window.playerState?.().hydrated); }
    catch (error) { throw new Error('No se pudo hidratar el reproductor: '+errors.join('; '), { cause: error }); }
    await page.evaluate(() => {
      const state = window.playerState();
      state.setQueueSource({pool:['a','b'], name:'Colección de prueba'});
      state.resetMusicCycle(['a','b']);
      state.playTrack('b', true);
    });
    await page.waitForFunction(() => window.playerState().currentTrackId === 'b' && window.audio.readyState >= 2);
    const openPlayer = async () => {
      await page.locator('.player-reveal-zone').hover();
      await page.getByRole('button', { name: 'Desplegar reproductor' }).click();
    };
    await openPlayer();
    const repeat = page.getByRole('button', { name: 'Repetición', exact: true });
    for (const mode of ['all', 'one', 'once', 'none']) {
      await repeat.click();
      assert.equal(await repeat.getAttribute('data-repeat'), mode);
      assert.equal(await page.evaluate(() => window.playerState().repeatMode), mode);
    }
    await repeat.click();
    await repeat.click();
    await page.getByRole('button', { name: 'Contraer reproductor' }).click();
    await openPlayer();
    assert.equal(await repeat.getAttribute('data-repeat'), 'one');
    await page.evaluate(() => {
      window.audio.currentTime = 5;
      window.audio.dispatchEvent(new Event('ended'));
    });
    await page.waitForFunction(() => window.playerState().currentTrackId === 'b' && window.audio.currentTime < 1 && !window.audio.paused);
    await repeat.click();
    await page.evaluate(() => {
      window.audio.currentTime = 4;
      window.audio.dispatchEvent(new Event('ended'));
    });
    await page.waitForFunction(() => window.playerState().repeatMode === 'none' &&
      window.playerState().currentTrackId === 'b' && window.audio.currentTime < 1);
    await page.evaluate(() => window.audio.dispatchEvent(new Event('ended')));
    await page.waitForFunction(() => !window.playerState().isPlayingMusic);
    assert.equal(await page.evaluate(() => window.playerState().currentTrackId), 'b');
    await repeat.click();
    await page.evaluate(() => window.audio.dispatchEvent(new Event('ended')));
    await page.waitForFunction(() => window.playerState().currentTrackId === 'a');
    const missing = await page.evaluate(() => window.playerState().addTrack({
      title: 'Archivo movido QA', artist: 'QA', source: 'local', url: '',
      duration: 12, isFavorite: false, listenedTime: 0,
    }));
    await page.waitForFunction(id => window.playerState().tracks.some(track => track.id === id), missing);
    await page.evaluate(id => window.playerState().playTrack(id, true), missing);
    await page.waitForFunction(id => window.playerState().currentTrackId === id &&
      !window.playerState().isPlayingMusic && !window.audio.getAttribute('src'), missing);
    await page.evaluate(async id => {
      await window.playerState().updateTrack(id, { url: location.origin + '/qa-repeat.wav' }, true);
      window.playerState().playTrack(id, true);
    }, missing);
    await page.waitForFunction(id => window.playerState().currentTrackId === id &&
      window.playerState().isPlayingMusic && !window.audio.paused, missing);
    assert.deepEqual(errors, []);
    console.log('PASS orden diario, desfase persistente, ambos bucles y reproducción recuperada tras corregir un archivo movido.');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
