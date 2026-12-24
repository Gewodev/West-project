import assert from 'node:assert/strict';
import { enoughCopies } from '../src/lib/closingCopies.ts';

const wait = (ms: number, fail = false) => new Promise((ok, no) => setTimeout(fail ? no : ok, ms));
const stuck = new Promise(() => {});
const timed = async (writes: Promise<unknown>[]) => {
  const start = Date.now();
  const safe = await enoughCopies(writes, 60, 300);
  return { safe, ms: Date.now() - start };
};

const both = await timed([wait(10), wait(30)]);
assert.ok(both.safe && both.ms >= 25 && both.ms < 55, 'espera a las dos copias y nada más');
const oneStuck = await timed([wait(10), stuck]);
assert.ok(oneStuck.safe && oneStuck.ms < 150, 'una copia atascada no retiene el cierre');
assert.equal((await timed([wait(5, true), wait(20)])).safe, true);
assert.equal((await timed([wait(5, true), wait(5, true)])).safe, false, 'si nada se guardó, no se cierra');
const none = await timed([stuck, stuck]);
assert.ok(!none.safe && none.ms >= 290, 'sin ninguna copia espera hasta el límite');
console.log('Closing copies OK');
