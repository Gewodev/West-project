const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');

async function run() {
  const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      const track = (id, video, title) => ({ id, title, source: 'youtube', url: `https://www.youtube.com/watch?v=${video}`,
        artist: 'Artista de prueba', duration: 205, librarySaved: true, listenedTime: 0 });
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(),
        settings: { notifications: false, musicOffline: false }, repeatMode: 'none',
        tracks: [track('first', 'dQw4w9WgXcQ', 'Primera pista'), track('chosen', 'A123456789z', 'Pista elegida')],
      }));
      window.YT = { Player: class {
        constructor(_host, config) {
          this.events = config.events;
          this.video = config.videoId;
          this.time = 0;
          this.state = 0;
          window.testPlayer = this;
          setTimeout(() => this.events.onReady({ target: this }), 25);
        }
        getIframe() { return null; }
        getCurrentTime() { return this.time; }
        getDuration() { return 205; }
        getPlayerState() { return this.state; }
        getVideoData() { return { video_id: this.video }; }
        setVolume() {}
        destroy() {}
        loadVideoById(id) { this.video = id; this.time = 0; this.state = 1; }
        playVideo() { this.state = 1; }
        pauseVideo() { this.state = 2; }
        emitError(data) { this.events.onError({ data, target: this }); }
        emitOldEnd() { this.events.onStateChange({ data: 0, target: { getVideoData: () => ({ video_id: 'dQw4w9WgXcQ' }) } }); }
      } };
    });
    await page.goto(base);
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    const first = page.getByRole('button', { name: 'Reproducir Primera pista', exact: true });
    const chosen = page.getByRole('button', { name: 'Reproducir Pista elegida', exact: true });
    await first.click();
    await page.waitForFunction(() => window.testPlayer?.video === 'dQw4w9WgXcQ' && window.testPlayer.state === 1);
    await page.evaluate(() => { window.testPlayer.time = 37; });
    await first.click();
    await page.waitForFunction(() => window.testPlayer.state === 2);
    await first.click();
    await page.waitForFunction(() => window.testPlayer.state === 1);
    assert.equal(await page.evaluate(() => window.testPlayer.time), 37);
    await chosen.click();
    await page.waitForFunction(() => window.testPlayer.video === 'A123456789z' && window.testPlayer.state === 1);
    await page.evaluate(() => window.testPlayer.emitOldEnd());
    assert.equal(await page.evaluate(() => localStorage.getItem('owa_current_track_id')), 'chosen');
    await page.evaluate(() => window.testPlayer.emitError(100));
    await page.waitForFunction(() => window.testPlayer.state === 2);
    assert.equal(await page.evaluate(() => localStorage.getItem('owa_current_track_id')), 'chosen');
    assert.deepEqual(errors, []);
    console.log('PASS Música: pausa con posición, cambio, fin obsoleto y fallo de la pista elegida con cola disponible.');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
