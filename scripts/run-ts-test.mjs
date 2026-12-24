// Runs the unit tests in scripts/*.ts: node scripts/run-ts-test.mjs [name ...]
// They import the app without file extensions, so they are bundled first.
import { createRequire } from 'node:module';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
// Vite already ships esbuild; it is not a direct dependency.
const { build } = createRequire(createRequire(path.join(root, 'package.json')).resolve('vite/package.json'))('esbuild');
const wanted = process.argv.slice(2).map(name => path.basename(name, '.ts'));
const names = wanted.length ? wanted : (await readdir(path.join(root, 'scripts')))
  .filter(file => /^test-.*\.ts$/.test(file)).map(file => file.slice(0, -3));
const out = await mkdtemp(path.join(root, 'node_modules', '.ts-tests-'));
let failed = 0;
try {
  await Promise.all(names.map(async name => {
    const outfile = path.join(out, `${name}.mjs`);
    let log = '';
    let ok = false;
    try {
      await build({ entryPoints: [path.join(root, 'scripts', `${name}.ts`)], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' }, logLevel: 'silent' });
      ok = await new Promise(resolve => {
        const child = spawn(process.execPath, [outfile], { cwd: root });
        child.stdout.on('data', data => { log += data; });
        child.stderr.on('data', data => { log += data; });
        child.on('close', code => resolve(code === 0));
      });
    } catch (error) {
      log = String(error?.message || error);
    }
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n${log.trim().split('\n').slice(ok ? -1 : -25).map(line => '     ' + line).join('\n')}`);
  }));
} finally {
  await rm(out, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
