const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';
async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      if (sessionStorage.getItem('west-doctor-sample')) return;
      const today = '2026-11-16';
      const settings = { notifications: false, navigationMode: 'pinned', musicOffline: true, pomodoroTime: 1500 };
      localStorage.setItem('owa_studio_data',JSON.stringify({
        _savedAt: Date.now(), settings, habits: [{ id:'water-legacy', name:'Agua', metricKind:'water', dailyGoal:8, amountOn:{[today]:1250}, completedOn:[today] }],
        weeklyStudyTime:{[today]:1260,'2026-11-15':960},
        tasks: [
          {id:'upcoming-delivery',title:'Entrega de prueba',dueDate:'2026-11-18',course:'Física',status:'pendiente'},
          {id:'later-delivery',title:'Entrega fuera del intervalo',dueDate:'2026-11-30',course:'Física',status:'pendiente'},
        ],
      }));
      localStorage.setItem('apheka_route_v2',JSON.stringify({view:'inicio',courseId:null}));
      localStorage.setItem('owa_planner_v3', JSON.stringify({
        classes: [], updatedAt: Date.now(), events: [
          { id: 'doctor-current', title: 'Bloque en curso de prueba', date: today, startTime: '13:00', durationMinutes: 120, color: '#068654' },
          { id: 'doctor-next', title: 'Bloque siguiente de prueba', date: today, startTime: '15:00', durationMinutes: 60, color: '#0761ad' },
        ],
      }));
      localStorage.setItem('west_home_bento_v9',JSON.stringify({
        density:'balanced',layoutMode:'custom',weatherCityId:'lima',updatedAt:Date.now(),widgets:[
          {id:'pomodoro_rapido',enabled:true,x:0,y:0,w:3,h:3},
          {id:'agua_ejercicio',enabled:true,x:3,y:0,w:3,h:2},
          {id:'meta_diaria',enabled:true,x:6,y:0,w:6,h:4},
          {id:'horario_tiempo_real',enabled:true,x:0,y:4,w:12,h:2},
          {id:'entregas_semana',enabled:true,x:0,y:6,w:5,h:3},
          {id:'progreso_semanal',enabled:true,x:5,y:6,w:7,h:2},
        ],
      }));
      sessionStorage.setItem('west-doctor-sample','1');
    });
    await page.clock.setFixedTime(new Date(2026, 10, 16, 14, 0));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const agua = page.locator('[data-widget-id="agua_ejercicio"]');
    await agua.waitFor();
    assert.match(await agua.innerText(), /5\s*\/\s*8\s*vasos/, 'Inicio debe convertir el registro previo de 1250 ml a 5 vasos');
    await agua.getByRole('button', { name: 'Registrar un vaso de agua' }).click();
    assert.match(await agua.innerText(), /6\s*\/\s*8\s*vasos/);
    await agua.getByRole('button', { name: 'Registrar diez minutos de ejercicio' }).click();
    assert.match(await agua.innerText(), /10\s*\/\s*30\s*min/, 'El primer registro cuenta al crear el hábito');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await agua.waitFor();
    assert.match(await agua.innerText(), /6\s*\/\s*8\s*vasos/, 'El vaso registrado persiste al reiniciar');
    assert.match(await agua.innerText(), /10\s*\/\s*30\s*min/);
    const horario = page.getByRole('region', { name: 'Horario de hoy' });
    const deadlines = page.getByRole('region', {name:'Entregas de la semana'});
    const rhythm = page.getByRole('region',{name:'Ritmo semanal'});
    await rhythm.getByText('2/7 días activos').waitFor();
    assert.equal(await rhythm.getByRole('listitem').count(),7);
    await deadlines.getByRole('button',{name:/Entrega de prueba/}).waitFor();
    assert.equal(await deadlines.getByText('Entrega fuera del intervalo').count(),0);
    await horario.getByRole('button', { name: /En curso.*Bloque en curso de prueba/i }).waitFor();
    await horario.getByRole('button', { name: /Siguiente.*Bloque siguiente de prueba/i }).waitFor();
    await horario.getByText('Quedan 1 h', { exact: true }).waitFor();
    await horario.getByRole('progressbar', { name: 'Progreso del bloque en curso' }).waitFor();
    await horario.getByRole('button', { name: 'Ver horario completo' }).click();
    await page.getByRole('heading', { name: 'Horario', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', {name:'Horario semanal'}).count(), 0);
    assert.equal(await page.getByRole('button', {name:'Configurar bloques'}).count(),0);
    await page.locator('aside').first().getByRole('button', { name: 'Inicio', exact: true }).click();
    await horario.waitFor();
    for (const width of [1366, 900, 720, 520]) {
      await page.setViewportSize({width,height:760});
      const pomodoro = page.locator('[data-widget-id="pomodoro_rapido"]');
      const start = pomodoro.getByRole('button', {name:'Iniciar temporizador'});
      await start.waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      for (const control of [start, agua.getByRole('button', { name: 'Registrar un vaso de agua' }), horario.getByRole('button', { name: 'Ver horario completo' })]) {
        const geometry = await control.evaluate(element => {
          const card = element.closest('article').getBoundingClientRect();
          const rect = element.getBoundingClientRect();
          return { card: card.toJSON(), control: rect.toJSON(), margin: Math.min(rect.left - card.left, card.right - rect.right, rect.top - card.top, card.bottom - rect.bottom) };
        });
        assert.ok(geometry.margin >= 5, `Control fuera de margen a ${width} px: ${JSON.stringify(geometry)}`);
      }
    }
    await page.locator('[data-widget-id="pomodoro_rapido"]').getByRole('button', {name:'Iniciar temporizador'}).click();
    await page.locator('[data-widget-id="pomodoro_rapido"]').getByRole('button', {name:'Pausar temporizador'}).click();
    assert.deepEqual(errors, []);
    const clean = await browser.newPage({ viewport: { width: 1366, height: 800 } });
    clean.on('pageerror', error => errors.push(error.message));
    await clean.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await clean.route('https://api.open-meteo.com/**', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { current: { temperature_2m: 18, apparent_temperature: 18, relative_humidity_2m: 45, weather_code: 2, wind_speed_10m: 3 } },
    }));
    await clean.route('https://geocoding-api.open-meteo.com/**', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { results: [{ id: 12, name: 'Arequipa', country: 'Perú', country_code: 'PE', latitude: -16.4, longitude: -71.54 }] },
    }));
    await clean.clock.setFixedTime(new Date(2026, 10, 16, 14, 0));
    await clean.addInitScript(() => {
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(), settings: {dailyGoal: 30, notifications:false},
        dailyStudyDate:'2026-11-16', dailyStudyTime:1200, weeklyStudyTime:{'2026-11-16':1200},
        tracks:[{id:'home-track',source:'local',title:'Tema de prueba',artist:'Intérprete',
          duration:180,isFavorite:false,listenedTime:0,
          coverImage:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#324453"/></svg>')}],
      }));
      localStorage.setItem('owa_planner_v3', JSON.stringify({
        updatedAt:Date.now(), classes:[], events:[
          {id:'default-current',title:'Proyecto y lectura',date:'2026-11-16',startTime:'13:00',durationMinutes:120,color:'#168459'},
        ],
      }));
      localStorage.setItem('west_schedule_store_v1', JSON.stringify({ activeProfileId: 'normal', profiles: [
        { id: 'normal', name: 'Horario del semestre', startHour: 6, endHour: 22, blocks: [] },
        { id: 'extra', name: 'Horario de verano', startHour: 6, endHour: 22, blocks: [] },
      ] }));
    });
    await clean.goto(base, { waitUntil: 'domcontentloaded' });
    const weather = clean.getByRole('region', { name: 'Clima local' });
    await weather.getByText('18°C',{exact:true}).waitFor();
    assert.equal(await weather.getByRole('button').count(), 0);
    assert.equal(await clean.locator('[data-widget-id="meta_diaria"]').count(), 0);
    const climate = clean.locator('[data-widget-id="clima_hora"]');
    const music = clean.locator('[data-widget-id="musica_reciente"]');
    assert.equal(await climate.getAttribute('data-widget-h'), '2');
    assert.equal(await music.evaluate(el => el.style.getPropertyValue('--gy')), '5');
    assert.ok(await climate.evaluate(el => Number(el.style.getPropertyValue('--gy'))) > 1);
    await music.getByText('Tema de prueba',{exact:true}).waitFor();
    await clean.waitForFunction(() => document.querySelector('.west-home-music-art img')?.naturalWidth === 64);
    await clean.waitForFunction(() => getComputedStyle(document.querySelector('.west-home-music-controls')).opacity === '0');
    await music.hover();
    await clean.waitForFunction(() => getComputedStyle(document.querySelector('.west-home-music-controls')).opacity === '1');
    await clean.mouse.move(4, 4);
    assert.equal(await clean.locator('[data-widget-id="agua_ejercicio"]').count(), 0);
    const activeBlock = clean.getByRole('button', { name: /En curso.*Proyecto y lectura/ });
    await activeBlock.waitFor();
    assert.equal(await clean.locator('[data-widget-id="calendario_mes"]').count(), 1);
    assert.equal(await clean.locator('[data-widget-id="constancia"]').count(), 1);
    if (process.env.WEST_HOME_QA_SCREENSHOT) await clean.screenshot({path:process.env.WEST_HOME_QA_SCREENSHOT,animations:'disabled'});
    const scheduleProfile = clean.getByRole('button', { name: 'Seleccionar horario activo' });
    for (const width of [1366, 960, 720, 520, 390]) {
      await clean.setViewportSize({width,height:760});
      await clean.waitForFunction(() => {
        const grid = document.querySelector('.west-bento-grid');
        const width = grid?.getBoundingClientRect().width || 0;
        const columns = width >= 960 ? 12 : width >= 640 ? 6 : width >= 420 ? 2 : 1;
        return grid?.dataset.cols === String(columns);
      });
      assert.match(await scheduleProfile.innerText(), /Horario del semestre/, `Perfil activo visible a ${width} px`);
      const cols = await clean.locator('.west-bento-grid').getAttribute('data-cols');
      assert.equal(await clean.locator('[data-widget-id="horario_tiempo_real"]').getAttribute('data-widget-h'), Number(cols) >= 6 ? '4' : '3', 'Horario predeterminado compacto al reducir el ancho');
      for (const [selector, items] of [
        ['[data-widget-id="horario_tiempo_real"]', 'button, strong, small, [role="progressbar"]'],
        ['[data-widget-id="pomodoro_rapido"]', '[role="timer"], button'],
        ['[data-widget-id="clima_hora"]', 'header, strong, p, li'],
        ['[data-widget-id="tareas_pendientes"]', 'h3, li, button'],
        ['[data-widget-id="calendario_mes"]', 'header, button'],
      ]) {
        const clipped = await clean.locator(selector).evaluate((root, items) => {
          const best = root.getBoundingClientRect();
          return [...root.querySelectorAll(items)].filter(el => el.getClientRects().length).flatMap(el => {
            const r = el.getBoundingClientRect();
            return r.left >= best.left - 1 && r.top >= best.top - 1 && r.right <= best.right + 1 && r.bottom <= best.bottom + 1
              ? [] : [{ part: el.className, card: best.toJSON(), element: r.toJSON() }];
          });
        }, items);
        assert.deepEqual(clipped, [], `${selector} queda recortado a ${width} px`);
      }
    }
    await clean.setViewportSize({ width: 1366, height: 800 });
    await clean.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await clean.getByRole('dialog', { name: 'Ajustes' }).getByRole('button', { name: 'Inicio', exact: true }).click();
    await clean.getByRole('textbox', { name: 'Buscar ciudad para el clima' }).fill('Arequipa');
    await clean.getByRole('button', { name: /Arequipa Perú/ }).click();
    await clean.getByRole('button', { name: 'Cerrar Ajustes' }).click();
    await weather.getByText('Arequipa', { exact: true }).waitFor();
    await clean.reload({ waitUntil: 'domcontentloaded' });
    await weather.getByText('Arequipa', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    const clockPage = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await clockPage.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await clockPage.addInitScript(() => {
      if (localStorage.getItem('west-clock-fixture')) return;
      localStorage.setItem('west-clock-fixture', '1');
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(),
        settings: { notifications: false, soundEffects: false, pomodoroTime: 2, shortBreakTime: 2 },
      }));
    });
    await clockPage.goto(base);
    await clockPage.locator('[data-widget-id="pomodoro_rapido"]').waitFor();
    assert.equal(await clockPage.getByRole('region', { name: 'Horario de hoy' }).count(), 0);
    await clockPage.getByRole('button', { name: 'Iniciar temporizador' }).click();
    await clockPage.getByRole('button', { name: 'Registrar sesión' }).waitFor();
    assert.equal(await clockPage.locator('[data-widget-id="pomodoro_rapido"] [role="timer"]').innerText(), '00:00');
    await clockPage.getByRole('button', { name: 'Registrar sesión' }).click();
    await clockPage.getByText('Te espera un descanso', { exact: true }).waitFor({ state: 'hidden' });
    await clockPage.locator('[data-apheka-view="estudio"]').waitFor();

    // Verify small Activity heatmap widget (w:4, h:3) works across 2m / 4m / 6m at narrow viewports
    const heatPage = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    heatPage.on('pageerror', error => errors.push(error.message));
    await heatPage.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await heatPage.addInitScript(() => {
      if (sessionStorage.getItem('west-heat-sample')) return;
      sessionStorage.setItem('west-heat-sample', '1');
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), settings: { notifications: false, musicOffline: true } }));
      localStorage.setItem('west_home_bento_v9', JSON.stringify({
        density: 'balanced',
        layoutMode: 'custom',
        heatmapMonths: 2,
        updatedAt: Date.now(),
        widgets: [
          { id: 'constancia', enabled: true, x: 0, y: 0, w: 4, h: 3 },
        ],
      }));
    });
    await heatPage.goto(base, { waitUntil: 'domcontentloaded' });
    const heatCard = heatPage.locator('[data-widget-id="constancia"]');
    await heatCard.waitFor();
    for (const width of [1200, 720, 520]) {
      await heatPage.setViewportSize({ width, height: 760 });
      // Six months fold into the shorter ranges with the button next to the title.
      let days = Infinity;
      for (const months of [2, 4, 6]) {
        await heatCard.getByRole('button', { name: `Periodo: ${months} meses. Cambiar` }).waitFor();
        const shown = await heatCard.locator('[data-level]').count();
        if (months > 2) assert.ok(shown > days, `${months} meses muestran más días a ${width}px`);
        assert.ok(shown >= months * 28 && shown <= months * 31 + 14, `${shown} días para ${months} meses a ${width}px`);
        days = shown;
        await heatCard.getByRole('button', { name: /^Periodo/ }).click();
      }
      const clippedHeat = await heatCard.evaluate(card => {
        const cb = card.getBoundingClientRect();
        return [...card.querySelectorAll('button, [role="img"], [data-level]')].some(el => {
          const r = el.getBoundingClientRect();
          return r.left < cb.left || r.right > cb.right + 1 || r.top < cb.top || r.bottom > cb.bottom + 1;
        });
      });
      assert.equal(clippedHeat, false, `Actividad recortada a ${width}px`);
    }
    await heatCard.getByRole('button', { name: /^Periodo/ }).click();
    await heatPage.reload({ waitUntil: 'domcontentloaded' });
    await heatCard.getByRole('button', { name: 'Periodo: 4 meses. Cambiar' }).waitFor();
    await heatPage.close();
    assert.deepEqual(errors, []);

    console.log('PASS Inicio: agua migrada, Actividad 2m/4m/6m en vista pequeña, ubicación persistente, horario y márgenes.');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
