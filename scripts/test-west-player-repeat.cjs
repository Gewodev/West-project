const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function checkDesktopSources(browser, pcm) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === base + '/qa-desktop-audio') return route.fulfill({ contentType: 'text/html', body: '<main id="root"></main>' });
    if (url === base + '/qa-repeat.wav' || url === 'https://qa-audio.example.com/remote.wav') {
      return route.fulfill({ contentType: 'audio/wav', body: pcm });
    }
    return url.startsWith(base) ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    window.isTauri = true;
    window.qaStreamRequests = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      unregisterCallback() {},
      invoke: async (command, args) => {
        if (command === 'stream_youtube_audio_info') {
          const videoId = new URL(args.url).searchParams.get('v');
          window.qaStreamRequests.push(videoId);
          if (videoId === 'qa_online01') return { url: 'https://qa-audio.example.com/remote.wav', codec: 'PCM', qualityLabel: 'QA' };
        }
        return null;
      },
    };
    window.YT = { Player: class {
      constructor(_holder, config) {
        this.config = config;
        this.id = config.videoId;
        this.state = -1;
        window.qaIframe = this;
        queueMicrotask(() => config.events.onReady({ target: this }));
      }
      loadVideoById(id) { this.id = typeof id === 'string' ? id : id.videoId; this.playVideo(); }
      getIframe() { return document.createElement('iframe'); }
      getVideoData() { return { video_id: this.id }; }
      getDuration() { return 60; }
      getCurrentTime() { return this.state === 1 ? 2 : 0; }
      getPlayerState() { return this.state; }
      playVideo() {
        if (this.id === 'qa_broken01') {
          this.state = -1;
          this.config.events.onError({ target: this, data: 100 });
          return;
        }
        this.state = 1;
        this.config.events.onStateChange({ target: this, data: 1 });
      }
      pauseVideo() { this.state = 2; }
      destroy() {}
    } };
    const tracks = [
      { id: 'qa-local', title: 'Local QA', artist: 'QA', source: 'local', url: location.origin + '/qa-repeat.wav' },
      { id: 'qa-remote', title: 'Directo QA', artist: 'QA', source: 'youtube', url: 'https://www.youtube.com/watch?v=qa_online01&list=RDqa_online01' },
      { id: 'qa-embed', title: 'Integrado QA', artist: 'QA', source: 'youtube', url: 'https://www.youtube.com/watch?v=qa_embed001' },
      { id: 'qa-broken', title: 'No disponible QA', artist: 'QA', source: 'youtube', url: 'https://www.youtube.com/watch?v=qa_broken01&list=RDqa_broken01' },
    ].map(track => ({ ...track, duration: 12, isFavorite: false, listenedTime: 0 }));
    localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), tracks, settings: { musicOffline: false, notifications: false } }));
  });
  try {
    await page.goto(base + '/qa-desktop-audio');
    await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const appSource = await fetch('/src/App.tsx').then(response => response.text());
      const contextPath = appSource.match(/"([^"]*\/store\/AppContext\.tsx(?:\?t=\d+)?)"/)[1];
      const [{ default: React }, { default: ReactDOM }, context, { AppContent }, { sampleAudioMetrics }] = await Promise.all([
        import('/node_modules/.vite/deps/react.js'), import('/node_modules/.vite/deps/react-dom_client.js'),
        import(contextPath), import('/src/App.tsx'), import('/src/lib/audioAnalyser.ts'),
      ]);
      window.qaMedia = () => context.globalAudio;
      window.qaAttachAudio = () => sampleAudioMetrics(context.globalAudio, true);
      function Fixture() {
        window.qaState = context.useAppSnapshot();
        return React.createElement(AppContent);
      }
      ReactDOM.createRoot(document.querySelector('#root')).render(React.createElement(context.AppProvider, null, React.createElement(Fixture)));
    });
    try { await page.waitForFunction(() => window.qaState?.().hydrated, undefined, { timeout: 12000 }); }
    catch (error) { throw new Error('Desktop fixture failed to hydrate: ' + errors.join('; '), { cause: error }); }
    await page.evaluate(() => window.qaState().playTrack('qa-local', true));
    await page.waitForFunction(() => window.qaMedia().currentTime > 0.15);
    assert.equal(await page.evaluate(() => {
      window.qaLocal = window.qaMedia();
      return Boolean(window.qaAttachAudio());
    }), true, 'local playback must create an analyser before the switch');
    await page.evaluate(() => window.qaState().playTrack('qa-remote', true));
    await page.waitForFunction(() => window.qaState().currentTrackId === 'qa-remote' &&
      !window.qaState().youtubeVideoUrl && window.qaMedia().currentTime > 0.15);
    assert.equal(await page.evaluate(() => window.qaMedia() !== window.qaLocal && window.qaLocal.paused && !window.qaAttachAudio()), true);
    await page.evaluate(() => window.qaState().playTrack('qa-embed', true));
    await page.waitForFunction(() => window.qaIframe?.getVideoData().video_id === 'qa_embed001' && window.qaIframe.getPlayerState() === 1);
    assert.equal(await page.evaluate(() => window.qaState().currentTrackId === 'qa-embed' && window.qaMedia().paused), true);
    await page.evaluate(() => window.qaState().playTrack('qa-broken', true));
    await page.waitForFunction(() => window.qaState().currentTrackId === 'qa-broken' && !window.qaState().isPlayingMusic &&
      window.qaState().notifications?.some(notice => notice.message.includes('ya no está disponible')));
    const failed = await page.evaluate(() => ({
      video: new URL(window.qaState().youtubeVideoUrl).searchParams.get('v'),
      requests: window.qaStreamRequests,
    }));
    assert.equal(failed.video, 'qa_broken01');
    assert.deepEqual([...new Set(failed.requests)], ['qa_online01', 'qa_embed001', 'qa_broken01']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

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
      const { extractPlaylistId, extractYouTubeId } = await import('/src/lib/ytEngine.ts');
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
        offsets: [getPersistedLyricsOffset('first'), getPersistedLyricsOffset('second'), getPersistedLyricsOffset('third', 'Canción', 'Artista')],
        linkTypes: [
          extractYouTubeId('https://music.youtube.com/watch?v=qa_online01&list=RDqa_online01'),
          extractPlaylistId('https://music.youtube.com/watch?v=qa_online01&list=RDqa_online01'),
          extractPlaylistId('https://www.youtube.com/playlist?list=PLplaylist'),
          extractYouTubeId('https://example.test/watch?v=qa_online01'),
          extractPlaylistId('https://www.youtube.com/watch?v=invalid&list=PLplaylist'),
        ],
        representative: representativeMusicSearch([
          { id: 'original', title: 'Yo Perreo Sola', artist: 'Bad Bunny' },
          { id: 'homonym', title: 'Yo Perreo Sola', artist: 'Otro artista' },
        ], [
          { id: 'adjacent', title: 'EoO', artist: 'Bad Bunny', duration: 206 },
          { id: 'unrelated', title: 'Tema ajeno', artist: 'Otro artista' },
        ], 'yo perreo sola').map(song => song.id),
        creditedAdjacent: representativeMusicSearch([
          { id: 'original', title: 'Yo Perreo Sola', artist: 'Bad Bunny', artistId: 'UCcorrect', provider: 'youtube' },
        ], [
          { id: 'homonym-artist', title: 'Distinta', artist: 'Bad Bunny', artistId: 'UCwrong', duration: 210 },
          { id: 'edit', title: 'EoO (Karaoke)', artist: 'Bad Bunny', artistId: 'UCcorrect', duration: 210 },
          { id: 'adjacent', title: 'EoO', artist: 'Bad Bunny', artistId: 'UCcorrect', duration: 206 },
        ], 'yo perreo sola de bad bunny').map(song => song.id),
      };
    });
    assert.equal(preferences.stable, true);
    assert.equal(preferences.nextDay, true);
    assert.equal(preferences.shuffle.length, 10);
    assert.equal(new Set(preferences.shuffle).size, 10);
    assert.ok(!preferences.shuffle.includes('0') && !preferences.shuffle.includes('5'));
    assert.deepEqual(preferences.offsets, [0, -0.8, 0]);
    assert.deepEqual(preferences.linkTypes, ['qa_online01', null, 'PLplaylist', null, null]);
    assert.deepEqual(preferences.representative, ['original', 'adjacent']);
    assert.deepEqual(preferences.creditedAdjacent, ['original', 'adjacent']);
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
        manualShuffle: nextMusicSelection({ ...state, shuffle: true, repeat: 'all' }, true).id,
      };
    });
    assert.deepEqual(sequence, { none: null, all: 'a', one: 'b', onlyTrack: 'b', empty: null, pending: 'b', earlierOnly: null, manualShuffle: 'a' });

    const rotations = await page.evaluate(async () => {
      const { nextMusicSelection } = await import('/src/lib/musicRadio.ts');
      const tracks = Array.from({ length: 17 }, (_, index) => ({ id: `track-${index}`, artist: `artist-${index % 4}`, source: 'local' }));
      const sourcePool = tracks.slice(0, 16).map(track => track.id);
      let currentId = sourcePool[0], queue = [], cyclePlayed = [currentId], history = [currentId];
      const cycles = [[currentId]];
      for (let i = 1; i < sourcePool.length * 3; i++) {
        const result = nextMusicSelection({ tracks, sourcePool, currentId, queue, cyclePlayed, history, shuffle: true, repeat: 'all' });
        if (result.cycleReset) { cycles.push([]); cyclePlayed = []; }
        cycles.at(-1).push(result.id);
        cyclePlayed.push(result.id);
        currentId = result.id;
        queue = result.queue;
        history.unshift(currentId);
      }
      return { cycles, sourcePool };
    });
    assert.equal(rotations.cycles.length, 3);
    for (const cycle of rotations.cycles) assert.deepEqual(cycle.slice().sort(), rotations.sourcePool.slice().sort());
    for (let i = 1; i < rotations.cycles.length; i++) assert.ok(!rotations.cycles[i - 1].slice(-4).includes(rotations.cycles[i][0]));

    const restored = await page.evaluate(async () => {
      const { readQueueIntent, rememberQueueSource, resumeLibraryQueue } = await import('/src/lib/queueResume.ts');
      const pool = Array.from({length: 2005}, (_, index) => `song-${index}`);
      rememberQueueSource({ pool, name: 'Lista importada' });
      const resumed = resumeLibraryQueue([pool[0]], pool[0], pool.slice(1), readQueueIntent(), 'qa', pool);
      localStorage.removeItem('apheka_queue_intent_v1');
      return { pool: resumed.source.pool.length, queue: resumed.queue.length };
    });
    assert.deepEqual(restored, { pool: 2005, queue: 2004 });

    const audioIsolation = await page.evaluate(async () => {
      const { default: refresh } = await import('/@react-refresh');
      refresh.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const context = await import('/src/store/AppContext.tsx');
      const initial = context.globalAudio;
      const remote = context.selectGlobalAudioSource?.('https://example.com/stream.webm') ?? initial;
      const changed = initial !== remote && remote === context.globalAudio;
      const returned = context.selectGlobalAudioSource?.(location.origin + '/qa-repeat.wav') === initial;
      return { changed, returned };
    });
    assert.deepEqual(audioIsolation, { changed: true, returned: true });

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
    await checkDesktopSources(browser, pcm);
    console.log('PASS orden diario, desfase persistente, ambos bucles y reproducción recuperada tras corregir un archivo movido.');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
