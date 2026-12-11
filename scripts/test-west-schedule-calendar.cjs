const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1472';

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
    page.setDefaultTimeout(30_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      if (sessionStorage.getItem('schedule-calendar-qa')) return;
      sessionStorage.setItem('schedule-calendar-qa', '1');
      localStorage.setItem('apheka_route_v2', JSON.stringify({ view: 'planificacion', courseId: null }));
      localStorage.setItem('owa_show_schedule', 'false');
      localStorage.setItem('owa_planner_view', 'week');
      const course = { id: 'math', name: 'Cálculo I', color: '#123456', progress: 0, totalTasks: 0, completedTasks: 0, hoursStudied: 0, studyTopics: [] };
      const now = new Date();
      const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), courses: [course], plannedSessions: [
        { id: 'planned', courseId: 'math', date, startTime: '12:00', title: 'Sesión coincidente', durationMinutes: 60, type: 'estudio', completed: false },
      ] }));
      const today = (now.getDay() + 6) % 7;
      localStorage.setItem('west_schedule_store_v1', JSON.stringify({ activeProfileId: 'regular', profiles: [
        { id: 'regular', name: 'Semestre', startHour: 6, endHour: 22, blocks: [
          { id: 'today', title: 'Clase vinculada', day: today, startTime: '12:00', endTime: '13:00', color: '#aabbcc', courseId: 'math', room: 'Aula 3' },
          { id: 'tomorrow', title: 'Clase del día siguiente', day: (today + 1) % 7, startTime: '12:00', endTime: '13:00', color: '#abcdef' },
        ] },
        { id: 'extra', name: 'Verano', startHour: 6, endHour: 22, blocks: [
          { id: 'today', title: 'Clase de verano', day: today, startTime: '12:00', endTime: '13:00', color: '#aaaaaa' },
        ] },
      ] }));
    });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.getByRole('button', { name: 'Vista Semanal', exact: true }).waitFor();
    const linked = page.getByRole('button', { name: /Clase vinculada/ });
    const next = page.getByRole('button', { name: /Clase del día siguiente/ });
    await linked.waitFor();
    await next.waitFor();
    const session = page.getByText('Sesión coincidente', { exact: true });
    await session.waitFor();
    const sessionBox = await session.boundingBox();
    const linkedBox = await linked.boundingBox();
    assert.ok(linkedBox.x + linkedBox.width <= sessionBox.x || sessionBox.x + sessionBox.width <= linkedBox.x, 'An overlapping session and class remain individually reachable');
    assert.equal(await linked.evaluate(element => getComputedStyle(element).borderLeftColor), 'rgb(18, 52, 86)');
    assert.notEqual(await linked.evaluate(element => element.parentElement.offsetLeft), await next.evaluate(element => element.parentElement.offsetLeft));
    const summer = page.getByRole('button', { name: /Clase de verano/ });
    assert.equal(await summer.count(), 0, 'Existing profiles default to showing only the active one');
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('button', { name: /Planificador y Horario/ }).click();
    const showSummer = page.getByRole('button', { name: 'Vincular Verano al planificador' });
    await showSummer.click();
    assert.equal(await showSummer.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: /^Verano/ }).click();
    await page.getByRole('button', { name: 'Cerrar Ajustes' }).click();
    await summer.waitFor();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    await summer.waitFor();
    await linked.waitFor();
    await page.getByRole('button', { name: 'Vista Diaria', exact: true }).click();
    await linked.waitFor();
    assert.equal(await next.count(), 0, 'Tomorrow’s class is absent from today’s view');
    await linked.click();
    const detail = page.getByRole('dialog', { name: 'Detalle del planificador' });
    await detail.getByText('Aula 3').waitFor();
    await detail.getByRole('button', { name: 'Abrir Cálculo I' }).waitFor();
    await detail.getByRole('button', { name: 'Editar bloque' }).click();
    await detail.getByRole('button', { name: 'Curso vinculado' }).click();
    await page.getByRole('option', { name: 'Sin curso vinculado' }).click();
    await detail.getByRole('button', { name: 'Guardar cambios' }).click();
    const profiles = await page.evaluate(() => JSON.parse(localStorage.getItem('west_schedule_store_v1')).profiles);
    assert.equal(profiles[0].blocks[0].courseId, undefined, 'Unlinking persists on the edited profile');
    assert.equal(profiles[1].blocks[0].title, 'Clase de verano', 'A reused block ID in another profile is untouched');
    assert.deepEqual(errors, []);
    console.log('PASS schedule week/day placement, linked course color and persisted block editing');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
