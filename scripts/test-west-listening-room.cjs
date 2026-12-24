const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');

async function main() {
  const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1472';
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith('https://www.youtube.com/youtubei/v1/search')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            contents: {
              twoColumnSearchResultsRenderer: {
                primaryContents: {
                  sectionListRenderer: {
                    contents: [{
                      itemSectionRenderer: {
                        contents: [{
                          videoRenderer: {
                            videoId: 'dQw4w9WgXcQ',
                            title: { simpleText: 'Artista de prueba - Sala de prueba (Video Oficial)' },
                            ownerText: { runs: [{ text: 'Artista de prueba' }] },
                            lengthText: { simpleText: '3:25' },
                            ownerBadges: [{ metadataBadgeRenderer: { tooltip: 'Official Artist Channel' } }],
                          },
                        }],
                      },
                    }],
                  },
                },
              },
            },
          },
        });
      }
      return url.startsWith(base) ? route.continue() : route.abort();
    });
    await page.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(),
        settings: { notifications: false, musicOffline: false }, repeatMode: 'none',
        tracks: [{ id: 'room-test', title: 'Sala de prueba', artist: 'Artista de prueba', source: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: 205, librarySaved: true }],
      }));
      window.YT = { Player: class {
        constructor(host, config) {
          this.events = config.events;
          this.video = config.videoId;
          this.time = config.playerVars.start || 0;
          this.state = config.playerVars.autoplay ? 1 : 2;
          this.frame = document.createElement('iframe');
          const isRoom = Boolean(host.closest('.quiet-room-video-host'));
          host.replaceWith(this.frame);
          window[isRoom ? 'roomVideo' : 'mainVideo'] = this;
          queueMicrotask(() => {
            this.events.onReady({ target: this });
            this.events.onStateChange({ target: this, data: this.state });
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
      } };
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    await page.getByRole('button', { name: 'Reproducir Sala de prueba', exact: true }).click();
    await page.waitForFunction(() => window.mainVideo?.state === 1);
    await page.evaluate(() => {
      window.mainVideo.time = 22.5;
      window.dispatchEvent(new Event('apheka:music-room'));
    });
    const room = page.getByRole('dialog', { name: 'Sala de escucha' });
    assert.equal(await room.locator('.quiet-room-display-options').count(), 0);
    await room.locator('.quiet-room-cover-stage').click({ button: 'right' });
    assert.equal(await page.getByRole('menuitemradio').count(), 0);
    assert.equal(await page.getByRole('menuitem').count(), 1);
    await page.getByRole('menuitem', { name: 'Ver videoclip y letra' }).click();
    try { await room.locator('iframe[title="Video de YouTube"]').waitFor(); }
    catch (error) {
      console.error(await page.evaluate(() => ({ mode: document.querySelector('.quiet-room')?.getAttribute('data-video'),
        frame: document.querySelector('.quiet-room-video-frame')?.getBoundingClientRect().toJSON(),
        iframe: document.querySelector('.quiet-room-video-host iframe')?.getBoundingClientRect().toJSON(),
        inRoom: Boolean(window.roomVideo), main: window.mainVideo?.state, errors: document.querySelector('.quiet-room-video-message')?.textContent })));
      throw error;
    }
    await room.getByRole('region', { name: 'Letra de la canción' }).waitFor();
    const layoutGeom = await page.evaluate(() => {
      const dlg = document.querySelector('.quiet-room');
      const vid = document.querySelector('.quiet-room-video');
      const frame = document.querySelector('.quiet-room-video-frame');
      const titleEl = document.querySelector('.quiet-room-video-title-bare');
      const navEl = document.querySelector('.quiet-room-video-nav');
      const lyricsEl = document.querySelector('.quiet-room-lyrics');
      const afterBg = vid ? getComputedStyle(vid, '::after').content : 'none';
      const dlgRect = dlg.getBoundingClientRect();
      const vidRect = vid.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      const titleRect = titleEl.getBoundingClientRect();
      const navRect = navEl.getBoundingClientRect();
      const lyricsRect = lyricsEl.getBoundingClientRect();
      const linesEl = document.querySelector('.lyrics-lines');
      const lyricsLinesRect = linesEl?.getBoundingClientRect();
      return {
        dlgBottom: dlgRect.bottom,
        frameBottom: frameRect.bottom,
        vidLeft: Math.abs(vidRect.left - dlgRect.left),
        vidWidthRatio: vidRect.width / dlgRect.width,
        titleCursor: getComputedStyle(titleEl).cursor,
        afterContent: afterBg,
        hostEvents: getComputedStyle(document.querySelector('.quiet-room-video-host')).pointerEvents,
        hasSwitchCoverBtn: Boolean(navEl?.querySelector('button[aria-label="Cambiar a portada"]')),
        navRightOfTitle: navRect.left > titleRect.right - 2,
        lyricsPadLeft: parseFloat(getComputedStyle(lyricsEl).paddingLeft),
        lyricsRightMargin: dlgRect.right - (lyricsLinesRect ? lyricsLinesRect.right : lyricsRect.right),
        lyricsClearFromDissolve: (lyricsLinesRect ? lyricsLinesRect.left : lyricsRect.left + parseFloat(getComputedStyle(lyricsEl).paddingLeft)) >= vidRect.right * 0.94,
      };
    });
    assert.equal(layoutGeom.hostEvents, 'none');
    assert.equal(layoutGeom.hasSwitchCoverBtn, false, 'El botón Cambiar a portada ya no debe aparecer en la barra de video');
    assert.equal(layoutGeom.navRightOfTitle, true, 'La píldora de controles debe ir a la derecha del título');
    assert.ok(layoutGeom.lyricsPadLeft >= 24 && layoutGeom.lyricsPadLeft <= 56, `Margen izquierdo equilibrado en modo video (paddingLeft=${layoutGeom.lyricsPadLeft})`);
    assert.ok(layoutGeom.lyricsRightMargin <= 85, `Sin exceso de margen derecho en letra (rightMargin=${layoutGeom.lyricsRightMargin})`);
    assert.equal(layoutGeom.lyricsClearFromDissolve, true, 'Las letras deben quedar separadas del borde difuminado del video');
    assert.ok(layoutGeom.vidLeft <= 1, `Sin margen vacío izquierdo en vista de video (left=${layoutGeom.vidLeft})`);
    assert.ok(layoutGeom.vidWidthRatio >= 0.53 && layoutGeom.vidWidthRatio <= 0.58, `Video un poco más amplio en columna izquierda (${layoutGeom.vidWidthRatio})`);
    assert.ok(Math.abs(layoutGeom.frameBottom - layoutGeom.dlgBottom) <= 2, 'Sin franja negra debajo del video');
    assert.equal(layoutGeom.titleCursor, 'default');
    assert.equal(layoutGeom.afterContent, 'none');
    assert.deepEqual(await page.evaluate(() => [window.mainVideo.state, window.roomVideo.state, window.roomVideo.time]), [2, 1, 22.5]);
    for (const width of [1366, 800, 390]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await room.evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    await page.evaluate(() => { window.roomVideo.time = 38.25; });
    await room.locator('.quiet-room-video-shield').click({ button: 'right' });
    assert.equal(await page.getByRole('menuitemradio').count(), 0);
    assert.equal(await page.getByRole('menuitem').count(), 1);
    await page.getByRole('menuitem', { name: 'Volver a la portada' }).click();
    await page.waitForFunction(() => window.roomVideo.destroyed && window.mainVideo.state === 1);
    assert.ok(Math.abs(await page.evaluate(() => window.mainVideo.time - 38.25)) < 0.01);
    await room.locator('.room-half-dock-zone').hover();
    await room.getByRole('button', { name: 'Pausar', exact: true }).click();
    await room.locator('.room-half-header').waitFor().catch(() => {});
    if (await room.locator('.quiet-room-cover-stage').count()) {
      await room.locator('.quiet-room-cover-stage').click({ button: 'right' });
    } else {
      await page.setViewportSize({ width: 1366, height: 820 });
      await room.locator('.quiet-room-cover-stage').click({ button: 'right' });
    }
    await page.getByRole('menuitem', { name: 'Ver videoclip y letra' }).click();
    await room.locator('iframe[title="Video de YouTube"]').waitFor();
    assert.equal(await page.evaluate(() => window.roomVideo.state), 2);
    await room.getByRole('button', { name: 'Cerrar sala de escucha' }).click();

    // Verify iTunes official Music Video Canvas excerpt resolves to native looping <video> without iframe overlays
    const canvasPage = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    canvasPage.setDefaultTimeout(18000);
    canvasPage.on('pageerror', error => errors.push(error.message));
    await canvasPage.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith('https://itunes.apple.com/search')) {
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            resultCount: 1,
            results: [{
              trackName: 'Cuando Nadie Ve',
              artistName: 'Morat',
              trackTimeMillis: 220000,
              previewUrl: 'https://video-ssl.itunes.apple.com/qa-canvas.1920w.h264lc.U.p.m4v',
            }],
          },
        });
      }
      if (url.startsWith('https://video-ssl.itunes.apple.com/')) {
        return new Promise(() => {});
      }
      return url.startsWith(base) ? route.continue() : route.abort();
    });
    await canvasPage.addInitScript(() => {
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(),
        settings: { notifications: false, musicOffline: false },
        repeatMode: 'none',
        currentTrackId: 'morat-canvas',
        tracks: [{
          id: 'morat-canvas',
          title: 'Cuando Nadie Ve',
          artist: 'Morat',
          source: 'local',
          url: 'morat.mp3',
          duration: 226,
          librarySaved: true,
        }],
      }));
    });
    await canvasPage.goto(base, { waitUntil: 'domcontentloaded' });
    await canvasPage.getByRole('button', { name: 'Música', exact: true }).click();
    await canvasPage.getByRole('heading', { name: 'Biblioteca' }).waitFor();
    await canvasPage.evaluate(() => window.dispatchEvent(new Event('apheka:music-room')));
    const canvasRoom = canvasPage.getByRole('dialog', { name: 'Sala de escucha' });
    await canvasRoom.locator('.quiet-room-cover-stage').hover();
    const switchBtn = canvasRoom.locator('.quiet-room-cover-overlay').getByRole('button', { name: 'Cambiar a video', exact: true });
    await switchBtn.waitFor();
    await switchBtn.click();
    const canvasVideo = canvasRoom.locator('video.quiet-room-canvas-video[src*="qa-canvas.1920w.h264lc"]');
    await canvasVideo.waitFor({ state: 'attached' });
    const backdropAnim = await canvasRoom.locator('.quiet-room-canvas-art').evaluate(el => getComputedStyle(el).animationName).catch(() => 'none');
    assert.equal(backdropAnim, 'none', 'La portada de respaldo no debe animarse como falso videoclip');
    assert.equal(await canvasVideo.evaluate(v => v.muted), true);
    assert.equal(await canvasRoom.locator('iframe[title="Video de YouTube"]').count(), 0);
    await canvasPage.close();

    assert.deepEqual(errors, []);
    console.log('PASS video y letra, Canvas nativo, menú mínimo, difuminado sin corte, posición compartida y diseño adaptable');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
