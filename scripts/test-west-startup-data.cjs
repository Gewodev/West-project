// Los datos guardados sobreviven a una base local lenta o que no responde.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';
const KEY = 'owa_studio_data';

const seed = async page => {
  // Página sin la app: solo prepara el almacenamiento del mismo origen.
  await page.route('**/preparar-datos', route => route.fulfill({ contentType: 'text/html', body: '<title>datos</title>' }));
  await page.goto(base + '/preparar-datos');
  await page.evaluate(async key => {
    const tasks = Array.from({ length: 300 }, (_, i) => ({ id: 't' + i, title: 'Tarea ' + i, status: 'inicio', subtasks: [], files: [], notes: 'x'.repeat(20000) }));
    const json = JSON.stringify({ _savedAt: Date.now() - 1000, tasks, settings: { notifications: false } });
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('keyval-store');
      open.onupgradeneeded = () => open.result.createObjectStore('keyval');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('keyval', 'readwrite');
        tx.objectStore('keyval').put(json, key);
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = tx.onabort = () => reject(tx.error);
      };
    });
  }, KEY);
};
const savedTasks = page => page.evaluate(key => new Promise((resolve, reject) => {
  const open = indexedDB.open('keyval-store');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const read = open.result.transaction('keyval').objectStore('keyval').get(key);
    read.onsuccess = () => { open.result.close(); const value = read.result; resolve((typeof value === 'string' ? JSON.parse(value) : value)?.tasks?.length ?? null); };
    read.onerror = () => reject(read.error);
  };
}), KEY);
const rescuedCopies = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('keyval-store');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const read = open.result.transaction('keyval').objectStore('keyval').getAllKeys();
    read.onsuccess = () => { open.result.close(); resolve(read.result.filter(name => String(name).startsWith('west_rescate-')).length); };
    read.onerror = () => reject(read.error);
  };
}));
// Retrasa solo la lectura del espacio de trabajo; `fail` la hace fallar.
const slowDatabase = ({ key, delay, fail }) => {
  const get = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (wanted) {
    const request = get.call(this, wanted);
    if (wanted !== key || window.__qaReading) return request;
    const proxy = { set onsuccess(run) { request.onsuccess = () => setTimeout(() => (fail ? proxy.fail?.() : run()), delay); }, set onerror(run) { proxy.fail = run; }, get result() { return request.result; }, get error() { return new DOMException('bloqueada', 'UnknownError'); } };
    return proxy;
  };
};

async function scenario(browser, options, check) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await seed(page);
  if (options.damaged) {
    await page.evaluate(({ key, damaged }) => {
      localStorage.setItem(key, damaged[0]);
      localStorage.setItem('owa_studio_data_backup', damaged[1]);
    }, { key: KEY, damaged: options.damaged });
  }
  await page.addInitScript(slowDatabase, { key: KEY, ...options });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await check(page);
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    await Promise.all([
      scenario(browser, { delay: 9000 }, async page => {
        const notice = page.getByRole('alert').filter({ hasText: 'Tus datos están tardando en cargar' });
        await notice.waitFor();
        await notice.waitFor({ state: 'detached' });
        await page.waitForTimeout(1500);
        await page.evaluate(() => { window.__qaReading = true; });
        assert.equal(await savedTasks(page), 300, 'Una base lenta no se reemplaza por un espacio vacío');
      }),
      scenario(browser, { delay: 100, fail: true }, async page => {
        await page.getByRole('alert').filter({ hasText: 'No pudimos leer tus datos' }).waitFor();
        await page.waitForTimeout(7000);
        await page.evaluate(() => { window.__qaReading = true; });
        assert.equal(await savedTasks(page), 300, 'Mientras no se decide, no se guarda nada encima');
        assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), null);
      }),
      scenario(browser, { delay: 0, damaged: ['{"tasks":[1', '{"tasks":[2'] }, async page => {
        await page.waitForFunction(() => !document.querySelector('.desktop-startup'));
        await page.waitForTimeout(1500);
        assert.equal(await rescuedCopies(page), 2, 'Dos copias dañadas del mismo tamaño se conservan las dos');
        assert.equal(await savedTasks(page), 300);
      }),
    ]);
    console.log('Datos de arranque: correcto');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
