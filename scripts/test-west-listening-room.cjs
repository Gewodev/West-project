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
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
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
    await page.getByRole('menuitemradio', { name: 'Limpio' }).click();
    assert.equal(await page.evaluate(() => localStorage.getItem('west_room_effect')), 'clear');
    await room.locator('.quiet-room-cover-stage').click({ button: 'right' });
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
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.quiet-room-video-host')).pointerEvents), 'none');
    assert.deepEqual(await page.evaluate(() => [window.mainVideo.state, window.roomVideo.state, window.roomVideo.time]), [2, 1, 22.5]);
    for (const width of [1366, 800, 390]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await room.evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    await page.evaluate(() => { window.roomVideo.time = 38.25; });
    await room.locator('.quiet-room-video-shield').click({ button: 'right' });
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
    assert.deepEqual(errors, []);
    console.log('PASS video y letra, posición compartida, un solo audio, efecto persistente y diseño adaptable');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
