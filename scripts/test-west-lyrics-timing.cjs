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
      const { parseLrc, parseLyricsPlusPayload, scoreLyricsCandidate, lyricsCacheMatches } = await import('/src/lib/lyrics.ts');
      const { buildLyricSweep, buildDirectWordTimings, computeAutoIntroAlignment, createLyricMediaClock, detectLyricGap, lyricSweepProgress } = await import('/src/lib/lyricsTiming.ts');
      const clock = createLyricMediaClock();
      const iframeProgress = [clock(1, 100, true), clock(1.2, 300, true), clock(1.2, 600, true),
        clock(1.2, 900, true), clock(0.4, 940, true), clock(0.4, 990, false), clock(NaN, 1300, true)];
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

      // Instrumental lines stripped while sealing prev.endTime
      const instLrc = parseLrc('[00:08.00]Primer verso cantado\n[00:10.00] ♪\n[00:25.00] [Instrumental]\n[00:28.00]Segundo verso cantado\n[00:40.00] (Guitar Solo)\n[00:52.00]Tercer verso final');

      // Gap detection scenarios
      const gapIntro = detectLyricGap([{ time: 8.0, text: 'Inicio' }], -1, 4.0, 180);
      const gapExplicit = detectLyricGap(instLrc, 0, 16.0, 180);
      const lrcNoEnd = [
        { time: 5.0, text: 'Corto verso' },
        { time: 22.0, text: 'Después del silencio' },
      ];
      const gapAcoustic = detectLyricGap(lrcNoEnd, 0, 9.5, 180, { silentOrInstrumentalMs: 1450, vocalActive: false });
      const gapDet = detectLyricGap(lrcNoEnd, 0, 13.0, 180);
      const gapOutro = detectLyricGap([{ time: 10, endTime: 14, text: 'Última frase' }], 0, 24.0, 42.0);

      // Variant / duration mismatch rejection & scoring parity
      const scoreVariant = scoreLyricsCandidate({
        trackName: 'Song (Live)',
        artistName: 'Artist',
        duration: 180,
        syncedLyrics: '[00:05.00]Hola\n[00:10.00]Mundo\n[00:15.00]Final',
      }, 'Song', 'Artist', 180);
      const scoreOverflow = scoreLyricsCandidate({
        trackName: 'Song',
        artistName: 'Artist',
        duration: 180,
        syncedLyrics: '[00:05.00]Hola\n[00:10.00]Mundo\n[03:15.00]Pasado de duración',
      }, 'Song', 'Artist', 180);
      const scoreExactLine = scoreLyricsCandidate({
        trackName: 'Song',
        artistName: 'Artist',
        duration: 180,
        syncedLyrics: '[00:05.00]Hola\n[00:60.00]Medio\n[02:45.00]Final',
      }, 'Song', 'Artist', 180);
      const scoreDriftedWord = scoreLyricsCandidate({
        trackName: 'Song',
        artistName: 'Artist',
        duration: 185,
        syncedLyrics: '[00:05.00]<00:05.10>Hola\n[00:60.00]<00:60.10>Medio\n[02:45.00]<02:45.10>Final',
      }, 'Song', 'Artist', 180);
      const suspicious = (trackName, artistName, duration, targetDuration) => scoreLyricsCandidate({
        trackName, artistName, duration,
        syncedLyrics: '[00:05.00]Primera frase\n[01:20.00]Segunda frase\n[02:45.00]Final',
      }, trackName, artistName, targetDuration);
      const wrongRecordingScores = [
        suspicious('Es un secreto', 'Plan B', 216, 212),
        suspicious('Te Amo', 'Piso 21', 213, 209),
        suspicious('Drogada en Brasil', 'Ozcar Horna', 330, 327),
      ];
      const wrongCache = lyricsCacheMatches('["Es un secreto","Plan B",216]', { recordingDuration: 216 }, 'Es un secreto', 'Plan B', 212);
      const lineOnlySweep = buildLyricSweep({ time: 8, text: 'Vuelvo a casa.' }, 16);

      // Auto intro alignment
      const alignOk = computeAutoIntroAlignment(10.1, [{ time: 8.0, text: 'A' }, { time: 140.0, text: 'Z' }], 180);
      const alignOutOfBounds = computeAutoIntroAlignment(10.1, [{ time: 8.0, text: 'A' }, { time: 179.0, text: 'Z' }], 180);

      return {
        iframeProgress,
        lines,
        direct,
        lpWordCount: lp?.preparsedLines?.[0]?.words?.length || 0,
        exact: [5.1, 5.45, 6.15].map(seconds => lyricSweepProgress(exact, seconds)),
        pause: [2, 4, 5.5].map(seconds => lyricSweepProgress(pause, seconds)),
        estimatedEnd: lyricSweepProgress(buildLyricSweep({ time: 2, text: 'Vuelvo a casa.' }, 40), 6),
        bracket: parseLrc('[00:05.00]Esto [sí] es letra')[0].text,
        instLrc,
        gapIntro,
        gapExplicit,
        gapAcoustic,
        gapDet,
        gapOutro,
        scoreVariant,
        scoreOverflow,
        scoreExactLine,
        scoreDriftedWord,
        wrongRecordingScores,
        wrongCache,
        lineOnlySweep,
        alignOk,
        alignOutOfBounds,
      };
    });
    assert.deepEqual(data.iframeProgress, [1, 1.2, 1.24, 1.24, 0.4, 0.4, 0.4]);
    assert.equal(data.instLrc.length, 3, 'Líneas puramente instrumentales deben filtrarse');
    assert.equal(data.instLrc[0].endTime, 10.0, 'Primer marcador instrumental sella prev.endTime');
    assert.equal(data.instLrc[1].endTime, 40.0, 'Solo instrumental sella prev.endTime del segundo verso');
    assert.equal(data.gapIntro.active && data.gapIntro.kind === 'intro' && data.gapIntro.beforeIndex === 0, true);
    assert.equal(data.gapExplicit.active && data.gapExplicit.beforeIndex === 1 && data.gapExplicit.kind === 'interlude', true);
    assert.equal(data.gapAcoustic.active && data.gapAcoustic.beforeIndex === 1, true);
    assert.equal(data.gapDet.active && data.gapDet.beforeIndex === 1, true);
    assert.equal(data.gapOutro.active && data.gapOutro.kind === 'outro' && data.gapOutro.beforeIndex === 1, true);
    assert.equal(data.scoreVariant, 0, 'Variante Live debe rechazarse frente al audio de estudio');
    assert.equal(data.scoreOverflow, 0, 'Letra que excede duration + 2s pertenece a otro audio');
    assert.ok(data.scoreExactLine > data.scoreDriftedWord, `Coincidencia exacta de duración (${data.scoreExactLine}) debe superar corte desfasado (${data.scoreDriftedWord})`);
    assert.deepEqual(data.wrongRecordingScores, [0, 0, 0]);
    assert.equal(data.wrongCache, false);
    assert.deepEqual(data.lineOnlySweep, [{ start: 8, end: 8, from: 0, to: 1 }]);
    assert.equal(data.alignOk, 2.1);
    assert.equal(data.alignOutOfBounds, 0);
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
