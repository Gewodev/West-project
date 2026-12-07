const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'C:/Users/USER/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1472';
    await page.route(base + '/__lyrics_test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Lyrics timing</title>' }));
    await page.goto(base + '/__lyrics_test');
    const data = await page.evaluate(async () => {
      const { parseLrc, parseLyricsPlusPayload } = await import('/src/lib/lyrics.ts');
      const { buildLyricSweep, buildDirectWordTimings, lyricSweepProgress } = await import('/src/lib/lyricsTiming.ts');
      const lines = parseLrc('[00:05.00][00:30.00]<00:05.20>Hola <00:05.45>mundo<00:06.15>\n[00:42.00]<00:42.10>Adiós<00:42.70>');
      const exact = buildLyricSweep(lines[0], lines[1].time);
      const direct = buildDirectWordTimings(lines[0], lines[1].time);
      const lp = parseLyricsPlusPayload({
        metadata: { title: 'Test', artist: 'Artist', duration: 180 },
        lyrics: [
          { time: 1000, duration: 2500, text: 'Pero aquí estoy yo', syllabus: [
            { time: 1000, duration: 500, text: 'Pero ' },
            { time: 1500, duration: 500, text: 'aquí ' },
            { time: 2000, duration: 700, text: 'estoy ' },
            { time: 2700, duration: 800, text: 'yo', isBackground: false },
          ]},
          { time: 4000, duration: 2000, text: 'con todo mi dolor' },
          { time: 7000, duration: 2000, text: 'final' },
        ],
      }, 'Test', 'Artist', 180);
      const pause = buildLyricSweep({ time: 1, text: 'Hola mundo', words: [{ time: 1, text: 'Hola' }, { time: 5, text: 'mundo' }] }, 20);
      return {
        lines,
        direct,
        lpWordCount: lp?.preparsedLines?.[0]?.words?.length || 0,
        exact: [5.1, 5.45, 6.15].map(seconds => lyricSweepProgress(exact, seconds)),
        pause: [2, 4, 5.5].map(seconds => lyricSweepProgress(pause, seconds)),
        estimatedEnd: lyricSweepProgress(buildLyricSweep({ time: 2, text: 'Vuelvo a casa.' }, 40), 6),
        bracket: parseLrc('[00:05.00]Esto [sí] es letra')[0].text,
      };
    });
    assert.equal(data.lines[0].endTime, 6.15);
    assert.equal(data.lines[1].words[0].time, 30.2);
    assert.equal(data.lines[1].endTime, 31.15);
    assert.equal(data.lines[2].words.length, 1);
    assert.equal(data.direct?.length, 2);
    assert.equal(data.lpWordCount, 4);
    assert.equal(data.exact[0], 0);
    assert.ok(Math.abs(data.exact[1] - 0.5) < 0.001);
    assert.equal(data.exact[2], 1);
    assert.equal(data.pause[0], data.pause[1]);
    assert.ok(data.pause[2] > data.pause[1]);
    assert.equal(data.estimatedEnd, 1);
    assert.equal(data.bracket, 'Esto [sí] es letra');

    // Verify future words in active word-mode line have data-word-state="idle" and NO gradient white bleed
    const cssPage = await browser.newPage();
    await cssPage.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await cssPage.route(base + '/__word_css_test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }));
    await cssPage.goto(base + '/__word_css_test');
    const idleWordBg = await cssPage.evaluate(async () => {
      await import('/src/components/music/music-services.css');
      document.querySelector('#root').innerHTML = `
        <section class="lyrics-pane" data-highlight-mode="word" style="--room-text:#ffffff;">
          <button class="lyrics-row" data-active="true">
            <span class="lyrics-col-original">
              <span class="lyric-char lyric-word" data-word-state="done">estoy </span>
              <span class="lyric-char lyric-word" data-word-state="idle" style="--w:0">todo</span>
            </span>
          </button>
        </section>`;
      const idleEl = document.querySelector('[data-word-state="idle"]');
      return getComputedStyle(idleEl).backgroundImage;
    });
    assert.equal(idleWordBg, 'none', 'Palabra futura inactiva no debe tener gradiente blanco ni sangrado');
    await cssPage.close();
    console.log('PASS tiempos explícitos, versos repetidos, LyricsPlus word sync, silencios y cero sangrado blanco');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
