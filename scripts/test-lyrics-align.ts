import assert from 'node:assert/strict';
import { chooseTimedLyrics, compareTimelines, graftWords, shiftLines, type TimedCandidate } from '../src/lib/lyricsAlign.ts';
import { alignRecordings, describeAudio } from '../src/lib/audioAlign.ts';

const verses = ['Ya no quiero verte más por aquí', 'Que la noche se hizo para los dos', 'Dime dónde está tu corazón', 'Si mañana vuelve a salir el sol', 'Yo te espero en la misma estación', 'Nadie sabe lo que pasó', 'Y si llueve me quedo contigo', 'Hasta que se apague la voz'];
const at = (offset = 0) => verses.map((text, index) => ({ time: 10 + index * 6 + offset, text }));
const syllables = (offset = 0) =>
  at(offset).map(line => {
    const parts = line.text.split(' ');
    return { ...line, words: parts.map((part, index) => ({ time: line.time + index * 0.4, endTime: line.time + index * 0.4 + 0.35, text: part + (index < parts.length - 1 ? ' ' : '') })) };
  });
const candidate = (origin: TimedCandidate['origin'], lines: TimedCandidate['lines'], duration: number, exact = false): TimedCandidate => ({ origin, lines, duration, exact });

// The same song split into other verses is still measured by its words.
const joined = [{ time: 12.5, text: verses.slice(0, 2).join(' ') }, ...at(2.5).slice(2)];
const compared = compareTimelines(at(), joined);
assert.ok(Math.abs(compared.offset - 2.5) < 0.01 && compared.textMatch === 1);

// Syllable timing with the right length wins over three late copies of one source.
const apple = chooseTimedLyrics([candidate('kugou', syllables(0.5), 200), candidate('lrclib', at(0.5), 200), candidate('lrclib', at(0.5), 200), candidate('apple', syllables(), 200.4)], 200);
assert.equal(apple?.candidate.origin, 'apple');
assert.equal(apple?.lines[0].time, 10);

// A lyric made for another cut is moved to where the sources for this one agree.
const moved = chooseTimedLyrics([candidate('apple', syllables(), 188), candidate('youtube', at(12), 200, true)], 200);
assert.equal(moved?.candidate.origin, 'apple');
assert.ok(Math.abs(moved!.lines[0].time - 22) < 0.05 && Math.abs(moved!.lines[0].words![1].time - 22.4) < 0.05);

// Nothing made for this length: the text is kept, the timing is not trusted.
assert.equal(chooseTimedLyrics([candidate('lrclib', at(), 230)], 200)?.confidence, 0);

// Good spelling plus somebody else's word timing.
const plain = syllables(0.4).map(line => ({ ...line, text: line.text.toLowerCase(), words: line.words.map(word => ({ ...word, text: word.text.normalize('NFD').replace(/\p{M}/gu, '') })) }));
const grafted = graftWords(at(), plain);
assert.equal(grafted[2].text, 'Dime dónde está tu corazón');
assert.equal(grafted[2].words?.length, 5);
assert.ok(Math.abs(grafted[2].words![1].time - (at()[2].time + 0.4)) < 0.05);

assert.deepEqual(shiftLines(at(), [{ from: -Infinity, offset: 1 }, { from: 30, offset: -5 }]).map(line => line.time).slice(0, 5), [11, 17, 23, 29, 29]);

// Audio: noise bursts with a random rhythm stand in for a recording.
const RATE = 11025;
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const song = (seconds: number) => {
  const samples = new Float32Array(seconds * RATE);
  let level = 0;
  let tone = 0.1;
  for (let index = 0; index < samples.length; index++) {
    if (random() < 3 / RATE) { level = 0.3 + random() * 0.7; tone = 0.02 + random() * 0.6; }
    level *= 0.9997;
    samples[index] = level * (Math.sin(index * tone) * 0.6 + (random() - 0.5) * 0.5);
  }
  return samples;
};
const join = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let from = 0;
  for (const part of parts) { out.set(part, from); from += part.length; }
  return out;
};
const master = song(120);
const shape = await describeAudio(master, RATE);
const intro = await alignRecordings(shape, await describeAudio(join(song(9), master), RATE));
assert.ok(intro && intro.segments.length === 1 && Math.abs(intro.segments[0].offset - 9) < 0.03);
const shorter = await alignRecordings(shape, await describeAudio(join(master.subarray(0, 50 * RATE), master.subarray(70 * RATE)), RATE));
assert.ok(shorter && shorter.segments.length === 2 && Math.abs(shorter.segments[1].offset + 20) < 0.03 && Math.abs(shorter.gaps[0].from - 50) < 2);
assert.equal(await alignRecordings(shape, await describeAudio(song(120), RATE)), null);
console.log('PASS letra: comparación por palabras, consenso entre fuentes y ajuste por audio');
