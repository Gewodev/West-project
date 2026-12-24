import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app imports without extensions; Node needs them.
registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (specifier.startsWith('.')) return next(specifier + '.ts', context);
      throw error;
    }
  },
});
const { duplicateGroups, findMissingFiles, mergedDuplicate, replaceTrackIds } = await import('../src/lib/musicUpkeep.ts');
const { displayTitle } = await import('../src/lib/officialIdentity.ts');

let next = 0;
const song = (extra: object) => ({ id: 's' + next++, title: 'Tusa', artist: 'KAROL G', duration: 200, source: 'youtube', isFavorite: false, ...extra }) as any;

// Titles without Latin letters are still titles.
assert.deepEqual(duplicateGroups([song({ title: '夜に駆ける', artist: 'YOASOBI' }), song({ title: 'アイドル', artist: 'YOASOBI' })]), []);
// Neither are two unnamed recordings of the same length the same song.
assert.deepEqual(duplicateGroups([song({ title: 'Audio', artist: '' }), song({ title: 'Audio', artist: '' })]), []);
// Another version is another song.
assert.deepEqual(duplicateGroups([song({}), song({ title: 'Tusa (En vivo)' }), song({ duration: 240 })]), []);
// A search result never replaces what was saved.
assert.deepEqual(duplicateGroups([song({ librarySaved: false }), song({})]), []);

const online = song({ isFavorite: true, coverUrl: 'c' });
const local = song({ source: 'local', url: 'C:\\Música\\Tusa.mp3', duration: 201 });
const [group] = duplicateGroups([online, local]);
assert.equal(group.keep, local);
assert.deepEqual(group.drop, [online]);
const merged = mergedDuplicate(group);
assert.equal(merged.isFavorite, true);
assert.equal(merged.coverUrl, 'c');
assert.deepEqual(replaceTrackIds(['x', online.id, 'y', local.id], new Map([[online.id, local.id]])), ['x', local.id, 'y']);

const files = new Set(['C:/Música', 'C:/Música/a.mp3']);
const disk = { exists: async (path: string) => files.has(path), musicDir: '', hasCopy: async (id: string) => id === 'copy' };
const found = await findMissingFiles([
  song({ id: 'here', source: 'local', url: 'C:/Música/a.mp3' }),
  song({ id: 'gone', source: 'local', url: 'C:/Música/b.mp3' }),
  song({ id: 'copy', source: 'local', url: 'C:/Música/c.mp3' }),
  song({ id: 'usb', source: 'local', url: 'E:/USB/d.mp3' }),
], disk);
assert.deepEqual(found.missing.map(track => track.id), ['gone']);
assert.deepEqual(found.unreachable.map(track => track.id), ['usb']);

assert.equal(displayTitle('De Música Ligera (Remasterizado 2007)'), 'De Música Ligera');
assert.equal(displayTitle('Titi (feat. KAROL G)', ['Bad Bunny', 'KAROL G']), 'Titi');
assert.equal(displayTitle('Hawái (Remix)', ['Maluma']), 'Hawái (Remix)');
assert.equal(displayTitle('Con altura (feat. J Balvin)', ['ROSALÍA']), 'Con altura (feat. J Balvin)');
console.log('PASS cuidado de la biblioteca: duplicados, archivos perdidos y títulos');
