const assert = require('node:assert/strict');
let chromium;
try {
  chromium = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright').chromium;
} catch {
  chromium = require('C:/Users/USER/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright').chromium;
}

async function main() {
  const base = process.env.WEST_QA_URL || process.env.WEST_URL || 'http://127.0.0.1:1472';
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    let canvasSearchMode = 'junk';
    let itunesMvEnabled = false;

    const svgCover = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#2563eb"/></svg>';
    const sampleMp4Url = 'https://video-ssl.itunes.apple.com/itunes-assets/qa/qa-mock-canvas-1080p.m4v';

    await page.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith(sampleMp4Url) || url.startsWith(`${base}/qa-mock-canvas.mp4`)) {
        return route.fulfill({
          status: 200,
          contentType: 'video/mp4',
          headers: { 'access-control-allow-origin': '*' },
          body: Buffer.from('00000018667479706d703432', 'hex'),
        });
      }
      if (url.startsWith('https://music.youtube.com/youtubei/')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {},
        });
      }
      if (url.startsWith('https://www.youtube.com/youtubei/v1/search')) {
        const items = canvasSearchMode === 'junk'
          ? [
              {
                videoRenderer: {
                  videoId: 'lyricOnly01',
                  title: { simpleText: 'Artista Prueba 655 - Canción Prueba 655 (Letra / Lyrics Oficial)' },
                  ownerText: { runs: [{ text: 'Artista Prueba 655' }] },
                  lengthText: { simpleText: '3:25' },
                  ownerBadges: [{ metadataBadgeRenderer: { tooltip: 'Official Artist Channel' } }],
                },
              },
              {
                videoRenderer: {
                  videoId: 'audioOnly02',
                  title: { simpleText: 'Artista Prueba 655 - Canción Prueba 655 (Audio)' },
                  ownerText: { runs: [{ text: 'Artista Prueba 655 - Topic' }] },
                  lengthText: { simpleText: '3:25' },
                },
              },
            ]
          : [
              {
                videoRenderer: {
                  videoId: 'mv123456789',
                  title: { simpleText: 'Artista MV 655 - Canción MV Verificada (Official Music Video)' },
                  ownerText: { runs: [{ text: 'Artista MV 655' }] },
                  lengthText: { simpleText: '3:28' },
                  ownerBadges: [{ metadataBadgeRenderer: { tooltip: 'Official Artist Channel' } }],
                },
              },
            ];
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            contents: {
              twoColumnSearchResultsRenderer: {
                primaryContents: {
                  sectionListRenderer: {
                    contents: [{ itemSectionRenderer: { contents: items } }],
                  },
                },
              },
            },
          },
        });
      }
      if (url.startsWith('https://itunes.apple.com/search')) {
        const u = new URL(url);
        const entity = u.searchParams.get('entity') || '';
        const term = decodeURIComponent(u.searchParams.get('term') || '').toLowerCase();
        if (entity === 'musicVideo') {
          if (itunesMvEnabled && term.includes('apple mv')) {
            return route.fulfill({
              headers: { 'access-control-allow-origin': '*' },
              json: {
                resultCount: 1,
                results: [{
                  artistName: 'Artista Apple MV',
                  trackName: 'Canción Apple MV',
                  trackTimeMillis: 205000,
                  previewUrl: sampleMp4Url,
                  artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/bb/cc/100x100bb.jpg',
                }],
              },
            });
          }
          return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { resultCount: 0, results: [] } });
        }
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            resultCount: 1,
            results: [{
              artistName: 'Artista Metadata',
              trackName: 'Canción Metadata QA',
              collectionName: 'Álbum QA',
              trackTimeMillis: 206000, // 12 s difference from 218 s video version
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/bb/cc/100x100bb.jpg',
            }],
          },
        });
      }
      if (url.startsWith('https://lrclib.net/api/')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: [],
        });
      }
      if (url.startsWith('https://api.deezer.com/search')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            data: [{
              title: 'Canción Metadata QA',
              duration: 206,
              artist: { name: 'Artista Metadata' },
              album: { title: 'Álbum QA', cover_xl: 'https://e-cdns-images.dzcdn.net/images/cover/qa655/1000x1000-000000-80-0-0.jpg' },
            }],
          },
        });
      }
      if (
        url.includes('mzstatic.com/') ||
        url.includes('dzcdn.net/') ||
        url.startsWith('https://lh3.googleusercontent.com/')
      ) {
        return route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          headers: { 'access-control-allow-origin': '*' },
          body: svgCover,
        });
      }
      return url.startsWith(base) ? route.continue() : route.abort();
    });

    await page.addInitScript(() => {
      if (window !== window.top) return;
      const now = new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      window.isTauri = true;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
      window.__qaCanvasCalls = [];
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (cmd, args) => {
          if (cmd === 'get_hardware_profile') {
            return { totalRamGb: 5.0, availableRamGb: 2.0, logicalCores: 4, recommendedTier: 'fluid' };
          }
          if (cmd === 'music_catalog_request') {
            const resp = await fetch(args.url, {
              method: args.method || 'GET',
              headers: args.headers || {},
              body: args.body ? new Uint8Array(args.body) : undefined,
            });
            return {
              status: resp.status,
              body: await resp.text(),
              contentType: resp.headers.get('content-type') || 'application/json',
            };
          }
          if (cmd === 'stream_youtube_audio') {
            return {
              url: `${location.origin}/qa-mock-canvas.mp4`,
              durationSeconds: 205,
              codec: 'AAC',
              bitrateKbps: 160,
            };
          }
          if (cmd === 'get_youtube_video_canvas_stream') {
            window.__qaCanvasCalls.push(args);
            return {
              url: `${location.origin}/qa-mock-canvas.mp4`,
              durationSeconds: 208,
              width: 1280,
              height: 720,
              codec: 'H.264',
            };
          }
          return null;
        },
      };

      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(),
        settings: { notifications: false, musicOffline: false, performanceMode: 'auto' },
        courses: [{ id: 'calc-1', name: 'Cálculo I', color: '#3B82F6', icon: '📘' }],
        studySessions: [{ id: 'sess-live-1', type: 'pomodoro', startedAt: now.toISOString(), duration: 45 }],
        dailyStudyTime: 45,
        weeklyStudyTime: { [todayKey]: 45 },
        dailyMusicTime: { [todayKey]: 35 },
        tracks: [{
          id: 'room-655',
          title: 'Canción Prueba 655',
          artist: 'Artista Prueba 655',
          source: 'youtube',
          url: 'https://www.youtube.com/watch?v=abcdefghijk',
          duration: 205,
          librarySaved: true,
        }],
      }));

      window.YT = {
        Player: class {
          constructor(host, config) {
            this.events = config.events;
            this.video = config.videoId;
            this.time = config.playerVars?.start || 0;
            this.state = config.playerVars?.autoplay ? 1 : 2;
            this.frame = document.createElement('iframe');
            const isRoom = Boolean(host.closest('.quiet-room-video-host'));
            host.replaceWith(this.frame);
            window[isRoom ? 'roomVideo' : 'mainVideo'] = this;
            queueMicrotask(() => {
              this.events?.onReady?.({ target: this });
              this.events?.onStateChange?.({ target: this, data: this.state });
            });
          }
          getIframe() { return this.frame; }
          getCurrentTime() { return this.time; }
          getDuration() { return 205; }
          getPlayerState() { return this.state; }
          getVideoData() { return { video_id: this.video }; }
          setVolume() {}
          cueVideoById({ startSeconds }) { this.time = startSeconds; this.state = 2; }
          seekTo(seconds) { this.time = seconds; }
          playVideo() { this.state = 1; }
          pauseVideo() { this.state = 2; }
          destroy() { this.frame.remove(); this.destroyed = true; }
        },
      };
    });

    await page.goto(base, { waitUntil: 'domcontentloaded' });

    // ─── CHECK 1: 5 GB RAM auto profile -> 'fluid' + Ajustes selector ───
    await page.waitForFunction(() => document.documentElement.dataset.perfTier === 'fluid');
    assert.equal(
      await page.evaluate(() => document.body.classList.contains('west-perf-fluid')),
      true,
      '5 GB RAM must activate west-perf-fluid class automatically'
    );

    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('button', { name: /Sistema y Datos/ }).click();
    await page.getByRole('heading', { name: 'Rendimiento y memoria RAM' }).waitFor();

    const perfGroup = page.getByRole('radiogroup', { name: 'Perfil de rendimiento' }).first();
    await perfGroup.getByRole('radio', { name: /Automático/ }).waitFor();
    await perfGroup.getByRole('radio', { name: /Fluido/ }).waitFor();
    await perfGroup.getByRole('radio', { name: /Estilizado/ }).click();
    await page.waitForFunction(() => document.documentElement.dataset.perfTier === 'stylized');
    assert.equal(await page.evaluate(() => document.body.classList.contains('west-perf-fluid')), false);

    await perfGroup.getByRole('radio', { name: /Automático/ }).click();
    await page.waitForFunction(() => document.documentElement.dataset.perfTier === 'fluid');
    assert.equal(await page.evaluate(() => document.body.classList.contains('west-perf-fluid')), true);

    await page.getByRole('button', { name: /Apariencia/ }).click();
    await page.getByRole('heading', { name: 'Rendimiento y memoria RAM' }).waitFor();

    // ─── CHECK 3: Schedule AI import & smart course linking ───
    await page.getByRole('button', { name: /Planificador y Horario/ }).click();
    await page.getByRole('button', { name: 'Pegar respuesta' }).click();
    const pasteBox = page.locator('textarea[placeholder*="Semestre"]');
    await pasteBox.fill(JSON.stringify({
      name: 'Horario QA 655',
      blocks: [
        { title: 'Calculo 1 (Teoria)', days: 'Lun-Mie', startTime: '14h30', endTime: '16.00', room: 'A-101' },
        { title: 'Física Moderna', days: ['Jue'], startTime: '09:00', endTime: '11:00', room: 'Lab 2' },
      ],
    }));
    await page.getByRole('button', { name: 'Importar horario JSON' }).click();
    const modal = page.getByRole('dialog', { name: 'Vista previa del horario detectado' });
    await modal.waitFor();

    const calcSelect = modal.getByRole('combobox', { name: 'Curso para Cálculo I' });
    const physSelect = modal.getByRole('combobox', { name: 'Curso para Física Moderna' });
    assert.equal(await calcSelect.inputValue(), 'calc-1', 'Existing Cálculo I must be pre-linked automatically');
    assert.equal(await physSelect.inputValue(), '__create__', 'Unknown course must default to create new course');

    await modal.getByRole('button', { name: 'Aplicar horario' }).click();
    await modal.waitFor({ state: 'hidden' });

    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem('owa_studio_data') || '{}').courses?.some(c => c.name === 'Física Moderna')
    );
    const scheduleCheck = await page.evaluate(async () => {
      const { loadScheduleStore } = await import('/src/lib/scheduleProfiles.ts');
      const store = loadScheduleStore();
      const data = JSON.parse(localStorage.getItem('owa_studio_data') || '{}');
      const active = (store.profiles || []).find(p => p.id === store.activeProfileId) || store.profiles?.[0];
      return { blocks: active?.blocks || [], courses: data.courses || [] };
    });
    const calcBlocks = scheduleCheck.blocks.filter(b => b.courseId === 'calc-1');
    assert.equal(calcBlocks.length, 3, 'Lun-Mie must expand to 3 blocks linked to calc-1');
    assert.equal(calcBlocks[0].startTime, '14:30');
    assert.equal(calcBlocks[0].endTime, '16:00');
    assert.equal(scheduleCheck.courses.length, 2, 'Only Física Moderna should be added as a second course');
    assert.equal(scheduleCheck.courses.some(c => c.name === 'Física Moderna'), true);

    // ─── CHECK 2: Cover View fluid CSS & Strict Official MV Canvas filtering ───
    await page.getByRole('button', { name: 'Cerrar Ajustes' }).click();
    await page.getByRole('dialog', { name: 'Ajustes' }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    await page.getByRole('button', { name: 'Reproducir Canción Prueba 655', exact: true }).click();
    await page.waitForFunction(() => {
      const btn = document.querySelector('button[aria-label="Abrir sala de escucha"]');
      return Boolean(btn && !btn.hasAttribute('disabled'));
    });
    await page.evaluate(() => window.dispatchEvent(new Event('apheka:music-room')));

    const room = page.getByRole('dialog', { name: 'Sala de escucha' });
    await room.waitFor();
    const meshFilter = await room.locator('.symbiote-mesh-layer').evaluate(el => getComputedStyle(el).filter);
    assert.equal(meshFilter, 'none', 'Symbiote mesh layer must never run expensive blur(66px)');

    // Reject lyric/audio-only results even when directVideoId is provided
    const rejectedCanvas = await page.evaluate(async () => {
      const { resolveTrackCanvasClip } = await import('/src/lib/canvasClip.ts');
      return resolveTrackCanvasClip({
        title: 'Canción Prueba 655',
        artist: 'Artista Prueba 655',
        duration: 205,
        directVideoId: 'abcdefghijk',
      });
    });
    assert.equal(rejectedCanvas?.kind, 'none', 'Lyric/audio-only uploads and unverified directVideoId must be rejected');
    assert.equal(
      await page.evaluate(() => window.__qaCanvasCalls.length),
      0,
      'Rejected lyric/unverified directVideoId must never call native canvas stream resolve'
    );

    // Accept verified Official Music Video
    canvasSearchMode = 'mv';
    const verifiedMvCanvas = await page.evaluate(async () => {
      const { resolveTrackCanvasClip } = await import('/src/lib/canvasClip.ts');
      return resolveTrackCanvasClip({
        title: 'Canción MV Verificada',
        artist: 'Artista MV 655',
        duration: 208,
      });
    });
    assert.equal(verifiedMvCanvas?.kind, 'clip');
    assert.equal(verifiedMvCanvas?.source, 'yt-direct');
    assert.equal(verifiedMvCanvas?.paletteVideoId, 'mv123456789', 'Verified OAC Official Music Video must be accepted');
    assert.equal(
      await page.evaluate(() => window.__qaCanvasCalls.at(-1)?.quality),
      'balanced',
      'Fluid tier must request balanced quality for canvas stream'
    );

    // Verify Apple Music / iTunes MV clip in fluid mode resolves cleanly
    itunesMvEnabled = true;
    const itunesMvClip = await page.evaluate(async () => {
      const { resolveTrackCanvasClip } = await import('/src/lib/canvasClip.ts');
      return resolveTrackCanvasClip({
        title: 'Canción Apple MV',
        artist: 'Artista Apple MV',
        duration: 205,
      });
    });
    assert.equal(itunesMvClip?.kind, 'clip');
    assert.equal(itunesMvClip?.source, 'itunes-mv');
    assert.equal(itunesMvClip?.url, sampleMp4Url);

    // Trigger canvas mode inside listening room with Apple MV ready
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('owa_studio_data') || '{}');
      data.tracks = [{
        id: 'room-apple-mv',
        title: 'Canción Apple MV',
        artist: 'Artista Apple MV',
        source: 'youtube',
        url: 'https://www.youtube.com/watch?v=zz998877665',
        duration: 205,
        librarySaved: true,
      }, ...(data.tracks || [])];
      localStorage.setItem('owa_studio_data', JSON.stringify(data));
    });

    await page.keyboard.press('Escape');
    await room.waitFor({ state: 'hidden' });

    // ─── CHECK 4: Automatic Cover Art & Metadata ───
    const metaResult = await page.evaluate(async () => {
      const {
        upgradeGoogleArtworkUrl,
        lookupTrackMetadataOnline,
        resolveOfficialArtwork,
      } = await import('/src/lib/trackMetadataEnrich.ts');
      const upgradedGoogle = upgradeGoogleArtworkUrl('https://lh3.googleusercontent.com/abc-test=w120-h120-l90-rj');
      const meta = await lookupTrackMetadataOnline(
        'Artista Metadata - Canción Metadata QA (Official Audio) feat. Invitado',
        '',
        218
      );
      const artwork = await resolveOfficialArtwork(
        'Canción Metadata QA',
        'Artista Metadata',
        218,
        undefined,
        undefined,
        { bypassCache: true }
      );
      return { upgradedGoogle, meta, artwork };
    });
    assert.equal(metaResult.upgradedGoogle?.endsWith('=w600-h600-l90-rj'), true);
    assert.equal(metaResult.meta?.title, 'Canción Metadata QA');
    assert.equal(metaResult.meta?.artist, 'Artista Metadata');
    assert.ok(metaResult.artwork && metaResult.artwork.length > 0, 'Official artwork must resolve with 12s MV tolerance');

    // ─── CHECK 5: Real-Time Statistics (Estudio AnalyticsDrawer & ProfileUsage) ───
    await page.getByRole('button', { name: 'Estudio', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir panel completo de estadísticas' }).click();
    const analytics = page.getByRole('dialog', { name: 'Estadísticas detalladas de estudio' });
    await analytics.waitFor();
    await analytics.getByText('45 s').first().waitFor();
    await analytics.getByText(/Música hoy 35 s/).waitFor();
    await page.keyboard.press('Escape');
    await analytics.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Iniciar temporizador' }).click();
    await page.getByRole('button', { name: 'Abrir panel completo de estadísticas' }).click();
    await analytics.waitFor();
    await analytics.getByText(/En vivo ·/).waitFor();
    await page.keyboard.press('Escape');
    await analytics.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Pausar temporizador' }).click();

    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('button', { name: /Perfil y Cuenta/ }).click();
    const usage = page.getByRole('region', { name: 'Uso en este dispositivo' });
    await usage.waitFor();
    await usage.getByText(/4[5-9] s|5[0-9] s|1 min/).first().waitFor();
    await usage.getByText('35 s').first().waitFor();

    assert.deepEqual(errors, []);
    console.log('ALL_WEST_655_CHECKS_OK');
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
