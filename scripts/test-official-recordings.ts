import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (specifier.startsWith('.')) return next(specifier + '.ts', context);
      throw error;
    }
  },
});
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) } });

type Row = [id: string, title: string, artist: string, length: string, type: 'ATV' | 'OMV' | 'UGC'];
let tracks: Row[] = [];
let videos: Row[] = [];
let asked = 0;
const row = ([id, title, artist, length, type]: Row) => ({
  musicResponsiveListItemRenderer: {
    playlistItemData: { videoId: id },
    kind: { musicVideoType: 'MUSIC_VIDEO_TYPE_' + type },
    flexColumns: [title, `${artist} • Álbum • ${length}`].map((text, column) => ({
      musicResponsiveListItemFlexColumnRenderer: {
        text: { runs: column ? text.split(/(?= • )|(?<= • )/).map(part => ({ text: part, ...(part === artist ? { navigationEndpoint: { browseEndpoint: { browseId: 'UC' + artist } } } : {}) })) : [{ text }] },
      },
    })),
  },
});
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  asked++;
  const body = JSON.parse(String(init.body));
  return new Response(JSON.stringify({ contents: (body.params.startsWith('EgWKAQIQ') ? videos : tracks).map(row) }));
}) as typeof fetch;

const { findOfficialVideos, findOfficialRecording } = await import('../src/lib/youtubeRecording.ts');
const { findOfficialIdentity } = await import('../src/lib/officialIdentity.ts');
const signal = AbortSignal.timeout(5000);
const id = (n: number) => 'video-' + String(n).padStart(5, '0');

// Canvas: only this song, by this artist.
videos = [
  [id(1), 'Cariñito', 'Adolescentes', '5:16', 'OMV'],
  [id(2), 'Cariñito (Letra)', 'Los Hijos del Sol', '4:06', 'UGC'],
  [id(3), 'Cariñito - Los Hijos del Sol', 'Fan de la cumbia', '4:09', 'UGC'],
];
assert.deepEqual(await findOfficialVideos({ title: 'Cariñito', artist: 'Los Hijos del Sol', duration: 246 }, signal), [], 'none is better than a wrong one');
videos = [
  [id(4), 'Amorfoda', 'Bad Bunny', '2:57', 'OMV'],
  [id(5), 'Yonaguni (Live)', 'Bad Bunny', '3:40', 'OMV'],
  [id(6), 'Bad Bunny - Yonaguni (Official Video)', 'Bad Bunny', '3:31', 'OMV'],
  [id(7), 'Yonaguni x Dakiti Mix', 'Bad Bunny', '40:00', 'OMV'],
];
assert.deepEqual((await findOfficialVideos({ title: 'Yonaguni', artist: 'Bad Bunny', duration: 207 }, signal)).map(video => video.id), [id(6)]);
videos = [[id(8), 'Motor y Motivo', 'Grupo 5', '4:20', 'UGC']];
assert.deepEqual((await findOfficialVideos({ title: 'Motor y Motivo', artist: 'Grupo 5', duration: 230 }, signal)).map(video => video.id), [id(8)], 'the artist own channel counts');

// Names: whoever uploaded the file has no say.
tracks = [
  [id(20), 'Tusa', 'KAROL G', '3:21', 'ATV'],
  [id(21), 'Tusa (Remix)', 'DJ Otro', '4:00', 'ATV'],
];
const named = await findOfficialIdentity({ duration: 203, clues: [{ title: 'KAROL G - Tusa (Letra)', artist: 'LatinHype' }] }, signal);
assert.equal(`${named?.title}, ${named?.artist}, ${named?.proof}`, 'Tusa, KAROL G, name');
// The title alone is not proof; the sound is.
const lone = { duration: 202, clues: [{ title: 'tusa', artist: 'Descargas MP3' }] };
assert.equal(await findOfficialIdentity(lone, signal), null);
assert.equal((await findOfficialIdentity({ ...lone, sameSound: async () => true }, signal))?.artist, 'KAROL G');
assert.equal(await findOfficialIdentity({ ...lone, sameSound: async () => false }, signal), null);
assert.equal(await findOfficialRecording({ title: 'Tusa', artist: 'Otra Persona', duration: 201 }, signal), null);

// When YouTube asks to slow down, it is left alone.
globalThis.fetch = (async () => { asked++; return new Response('<html>We are sorry</html>'); }) as typeof fetch;
await assert.rejects(findOfficialRecording({ title: 'Otra canción', artist: 'Alguien' }, signal));
const before = asked;
await assert.rejects(findOfficialRecording({ title: 'Una más', artist: 'Alguien' }, signal));
assert.equal(asked, before);
console.log('PASS grabaciones oficiales: videos, nombres y pausas');
