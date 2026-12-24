// Sincronización con Google contra un servidor simulado: lo que la persona edita,
// borra o distingue mientras la red responde no se pierde.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';

// Google simulado: guarda solo el día de entrega y tarda lo que se le pida.
const fakeGoogle = () => {
  const google = { tasks: new Map(), events: new Map(), delay: 0, requests: [] };
  window.google = google;
  window.isTauri = true;
  let count = 0;
  const reply = async ({ path, method, body }) => {
    google.requests.push(method + ' ' + path);
    if (google.delay) await new Promise(done => setTimeout(done, google.delay));
    const data = body ? JSON.parse(body) : {};
    const id = decodeURIComponent(path.split('?')[0].split('/').pop());
    if (path.includes('/users/@me/lists')) return { items: [{ id: 'lista', title: 'West' }] };
    const store = path.startsWith('/calendar') ? google.events : google.tasks;
    if (method === 'GET') return { items: [...store.values()].map(item => ({ ...item })) };
    if (method === 'DELETE') { store.delete(id); return null; }
    const item = method === 'POST' ? { id: 'g' + ++count, status: store === google.events ? 'confirmed' : 'needsAction', ...data } : { ...store.get(id), ...data };
    if (item.due) item.due = item.due.slice(0, 10) + 'T00:00:00.000Z';
    if (item.due === null) delete item.due;
    store.set(item.id, item);
    return { ...item };
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (name, args) => {
      if (name === 'west_account_status') return { connected: true, youtubeReady: true, workspaceReady: true, name: 'Prueba', email: 'prueba@west.test' };
      if (name === 'west_google_request') return reply(args.args);
      return null;
    },
  };
};

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ timezoneId: 'America/Lima' });
    await page.addInitScript(fakeGoogle);
    await page.route('**/west-empty', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
    await page.goto(base + '/west-empty');
    const tasks = await page.evaluate(async () => {
      const { restoreSession } = await import('/src/lib/google/index.ts');
      await restoreSession();
      const { syncTasksTwoWay } = await import('/src/lib/google/tasks.ts');
      const { applyTasksSync } = await import('/src/lib/google/applySync.ts');
      const { dedupeAppTasks } = await import('/src/lib/google/syncDedupe.ts');
      const { dismissGoogleItems } = await import('/src/lib/google/syncLedger.ts');
      const task = (id, extra) => ({ id, title: 'Leer', course: '', courseColor: '', status: 'inicio', priority: 'medium', urgent: false, important: false, createdAt: '', subtasks: [], files: [], notes: '', apuntes: '', studyTime: 0, ...extra });
      let state = [
        task('historia', { course: 'Historia', subtasks: [{ id: 's1', title: 'Capítulo 1', done: true }] }),
        task('biologia', { course: 'Biología', files: [{ id: 'f1', name: 'celula.pdf', path: 'C:\\celula.pdf', type: 'pdf' }], studyTime: 900 }),
        task('informe', { title: 'Informe', dueDate: '2026-12-28T22:30', status: 'progreso', notes: 'Borrador' }),
      ];
      const sync = async during => {
        const sent = dedupeAppTasks(state).tasks;
        const pending = syncTasksTwoWay(sent.map(t => ({ ...t, status: t.status === 'completado' ? 'completed' : t.status === 'progreso' ? 'in_progress' : 'pending' })));
        during?.();
        const res = await pending;
        state = applyTasksSync(state, sent, res);
        res.commit();
        return res;
      };
      const out = {};
      const by = id => state.find(t => t.id === id);
      await sync(); await sync();
      out.distinct = state.map(t => [t.id, t.course, t.subtasks.length, t.files.length, t.studyTime]);
      out.linked = new Set(state.map(t => t.googleTaskId)).size;
      out.due = [by('informe').dueDate, google.tasks.get(by('informe').googleTaskId).due.slice(0, 10)];

      // En el teléfono cambia el título; en West sigue en progreso y con su hora.
      google.tasks.get(by('informe').googleTaskId).title = 'Informe final';
      await sync();
      out.remote = [by('informe').title, by('informe').status, by('informe').dueDate];

      // Cambia en Google y, mientras la red responde, también en West: gana lo recién escrito aquí.
      google.tasks.get(by('informe').googleTaskId).notes = 'Texto del teléfono';
      await sync(() => { state = state.map(t => t.id === 'informe' ? { ...t, notes: 'Escrito ahora' } : t); });
      out.during = by('informe').notes;
      await sync();
      out.pushed = [by('informe').notes, google.tasks.get(by('informe').googleTaskId).notes];

      // Una tarea nueva creada durante la sincronización, y otra borrada, quedan como la persona las dejó.
      await sync(() => { state = [...state, task('nueva', { title: 'Nueva' })]; });
      out.added = !!by('nueva');
      await sync();
      const removed = by('nueva');
      dismissGoogleItems([removed.googleTaskId]);
      state = state.filter(t => t.id !== 'nueva');
      await sync(); await sync();
      out.returned = state.some(t => t.title === 'Nueva');
      out.stillInGoogle = google.tasks.has(removed.googleTaskId);

      // Notas de West frente a la misma tarea en Google, vacía, la primera vez que se ven.
      google.tasks.set('previa', { id: 'previa', title: 'Ensayo', status: 'needsAction' });
      state = [...state, task('ensayo', { title: 'Ensayo', notes: 'Mis ideas', course: 'Lengua' })];
      await sync();
      out.kept = by('ensayo').notes;
      await sync();
      out.sentNotes = google.tasks.get('previa').notes;

      out.done = dedupeAppTasks([task('a', { googleTaskId: 'x', course: 'Física' }), task('b', { googleTaskId: 'x', status: 'completado' })]).tasks.map(t => [t.id, t.status]);

      // Clones que dejó una versión anterior: se unen sin perder nada.
      out.clones = dedupeAppTasks([task('a', { title: 'Repaso', googleTaskId: 'x', course: 'Física', subtasks: [{ id: '1', title: 'uno', done: false }] }), task('b', { title: 'Repaso', googleTaskId: 'y' })]).tasks.map(t => [t.id, t.course, t.subtasks.length]);
      return out;
    });
    assert.deepEqual(tasks.distinct, [['historia', 'Historia', 1, 0, 0], ['biologia', 'Biología', 0, 1, 900], ['informe', '', 0, 0, 0]], 'dos tareas con el mismo título siguen siendo dos');
    assert.equal(tasks.linked, 3);
    assert.deepEqual(tasks.due, ['2026-12-28T22:30', '2026-12-28'], 'la hora de entrega se conserva y Google recibe el día correcto');
    assert.deepEqual(tasks.remote, ['Informe final', 'progreso', '2026-12-28T22:30']);
    assert.equal(tasks.during, 'Escrito ahora');
    assert.deepEqual(tasks.pushed, ['Escrito ahora', 'Escrito ahora']);
    assert.equal(tasks.added, true);
    assert.equal(tasks.returned, false, 'una tarea borrada no vuelve');
    assert.equal(tasks.stillInGoogle, true, 'West no borra nada en Google Tasks');
    assert.equal(tasks.kept, 'Mis ideas');
    assert.equal(tasks.sentNotes, 'Mis ideas');
    assert.deepEqual(tasks.done, [['a', 'completado']]);
    assert.deepEqual(tasks.clones, [['a', 'Física', 1]]);
    await page.close();

    // En la app real: un evento creado mientras Google Calendar tarda en responder.
    const app = await browser.newPage({ viewport: { width: 1200, height: 800 }, timezoneId: 'America/Lima' });
    await app.addInitScript(fakeGoogle);
    await app.addInitScript(() => {
      window.google.delay = 2500;
      const today = new Date().toLocaleDateString('sv');
      window.google.events.set('ext', { id: 'ext', summary: 'Dentista', status: 'confirmed', start: { date: today }, end: { date: today } });
      const event = { id: 'uno', title: 'Clase de danza', date: today, allDay: false, startTime: '10:00', endTime: '11:00', color: '#0a0', repeat: 'weekly' };
      if (!localStorage.getItem('owa_planner_v3')) localStorage.setItem('owa_planner_v3', JSON.stringify({ events: [event], classes: [], updatedAt: 1 }));
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), settings: { notifications: false } }));
      localStorage.setItem('owa_calendar_sync_enabled', '1');
    });
    await app.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await app.goto(base);
    await app.waitForFunction(() => window.google.requests.some(line => line.includes('/calendar/')), null, { timeout: 45000 });
    await app.evaluate(async () => {
      const { loadPlanner, savePlanner } = await import('/src/lib/plannerStore.ts');
      const now = await loadPlanner();
      await savePlanner([...now.events, { ...now.events[0], id: 'dos', title: 'Creado durante la sincronización', startTime: '15:00', endTime: '16:00' }], now.classes);
    });
    await app.waitForFunction(() => (JSON.parse(localStorage.getItem('owa_planner_v3')).events || []).some(event => event.title === 'Dentista'), null, { timeout: 20000 });
    const titles = await app.evaluate(() => JSON.parse(localStorage.getItem('owa_planner_v3')).events.map(event => [event.title, event.repeat]));
    assert.deepEqual(titles, [['Clase de danza', 'weekly'], ['Creado durante la sincronización', 'weekly'], ['Dentista', 'none']]);
    console.log('Google sync OK: edits made while syncing, due times, same-title tasks and deletions survive');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
