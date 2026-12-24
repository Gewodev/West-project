import assert from 'node:assert/strict';
import { readStartupCopies, type StartupIssue, type StartupSource } from '../src/lib/startupCopies.ts';

const snapshot = (savedAt: number, title: string) => JSON.stringify({ _savedAt: savedAt, tasks: [{ id: title, title }] });
const source = (name: string, value: string | null | Error, delay = 0): StartupSource => ({
  name,
  read: () => new Promise((resolve, reject) => {
    setTimeout(() => (value instanceof Error ? reject(value) : resolve(value)), delay);
  }),
});

async function run(sources: StartupSource[], openAfter?: number) {
  const issues: (StartupIssue | null)[] = [];
  const late: string[] = [];
  const openAnyway = new Promise<void>(resolve => { if (openAfter !== undefined) setTimeout(resolve, openAfter); });
  const result = await readStartupCopies(sources, {
    patienceMs: 30,
    onIssue: issue => issues.push(issue),
    openAnyway,
    onLateCopy: copy => late.push(copy.name),
  });
  return { result, issues, late };
}

// Instalación nueva: nadie falló y no hay datos, se empieza en blanco sin avisos.
let test = await run([source('idb', null), source('local', null)]);
assert.equal(test.result.best, null);
assert.deepEqual(test.issues, [null]);

// Gana la copia más reciente; con el mismo guardado, la primera de la lista.
test = await run([source('idb', snapshot(1, 'vieja')), source('local', snapshot(2, 'nueva'))]);
assert.equal(test.result.best?.name, 'local');
test = await run([source('idb', snapshot(5, 'a'), 10), source('local', snapshot(5, 'a'))]);
assert.equal(test.result.best?.name, 'idb');

// La base lenta trae los datos: se avisa, pero nunca se confunde con «sin datos».
test = await run([source('idb', snapshot(9, 'real'), 80), source('local', null)]);
assert.equal(test.issues[0]?.problem, 'slow');
assert.equal(test.issues[0]?.best, null);
assert.equal(test.result.best?.name, 'idb');

// Una copia vieja disponible no gana por llegar antes que la base lenta.
test = await run([source('idb', snapshot(9, 'real'), 80), source('local', snapshot(3, 'vieja'))]);
assert.equal(test.issues[0]?.best?.name, 'local');
assert.equal(test.result.best?.name, 'idb');

// Un error de lectura sin otra copia espera la decisión de la persona.
test = await run([source('idb', new Error('bloqueada')), source('local', null)], 60);
assert.equal(test.issues[0]?.problem, 'unreadable');
assert.equal(test.result.best, null);

// Un error con otra copia buena no detiene el arranque, pero queda anotado para avisar.
test = await run([source('idb', new Error('bloqueada')), source('disk', snapshot(4, 'disco'))]);
assert.deepEqual(test.issues, [null]);
assert.equal(test.result.best?.name, 'disk');
assert.deepEqual(test.result.failed, ['idb']);

// Datos dañados: se devuelven para conservarlos antes de guardar encima.
test = await run([source('disk', '{"tasks":[{"id":'), source('local', null)], 60);
assert.equal(test.issues[0]?.problem, 'unreadable');
assert.deepEqual(test.result.damaged.map(copy => copy.name), ['disk']);

// Si se abre sin esperar, la copia más reciente que llega tarde se entrega para rescatarla.
test = await run([source('idb', snapshot(9, 'real'), 120), source('local', snapshot(3, 'vieja'))], 50);
assert.equal(test.result.best?.name, 'local');
await new Promise(resolve => setTimeout(resolve, 120));
assert.deepEqual(test.late, ['idb']);

console.log('Copias de arranque: correcto');
