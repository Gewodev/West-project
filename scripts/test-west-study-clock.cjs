const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function run() {
  const browser = await chromium.launch({ channel:'msedge', headless:true });
  try {
    const page = await browser.newPage({viewport:{width:1100,height:720}});
    page.setDefaultTimeout(12000);
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.clock.setFixedTime(new Date(2026, 10, 16, 14));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const mode = new URL(location.href).searchParams.get('studyQA');
      localStorage.setItem('apheka_route_v2', JSON.stringify({view:mode === 'planner' ? 'planificacion' : 'estudio',courseId:null}));
      localStorage.setItem('owa_studio_data', JSON.stringify({
        _savedAt: Date.now(), settings:{notifications:false,timeFormat:'12h',pomodoroTime:1500},
        studySessions:Array.from({length:17}, (_,i) => ({
          id:'study-'+i, taskTitle:i < 4 ? 'Bloque de hoy '+i : 'Bloque anterior '+i, type:'pomodoro', duration:900,
          startedAt:new Date(Date.now() - (i < 4 ? (i+1)*20 : 1440+i*20)*60_000).toISOString(),
        })),
      }));
    });
    await page.goto(base);
    const preview = page.getByRole('region',{name:'Actividad de hoy'});
    try { await preview.getByText('4 bloques',{exact:true}).waitFor(); }
    catch (error) {
      const diagnosis = await page.locator('[data-apheka-view="estudio"]').innerText({timeout:2000}).catch(() => '');
      throw new Error(`Estudio: ${errors.join('; ')} ${diagnosis.slice(0,900)}`, {cause:error});
    }
    assert.equal(await preview.locator('[data-study-activity-row]').count(),3);
    assert.equal(await preview.getByText(/Bloque anterior/).count(),0);
    await preview.getByRole('button',{name:'Ver todo'}).click();
    const history = page.getByRole('dialog',{name:'Actividad reciente'});
    await history.waitFor();
    assert.equal(await history.locator('[data-study-activity-row]').count(),15);
    await history.getByText('Bloque anterior 14',{exact:true}).scrollIntoViewIfNeeded();
    await page.keyboard.press('Escape');
    await history.waitFor({state:'hidden'});
    await page.locator('.pomodoro-timer-panel').click({button:'right'});
    const settings = page.getByRole('dialog',{name:'Duración del pomodoro'});
    await settings.getByRole('tab',{name:/Termina a/}).click();
    const trigger = settings.getByRole('button',{name:'Hora en que termina el pomodoro'});
    assert.equal(await trigger.evaluate(button => {
      const label = button.querySelector('span').getBoundingClientRect();
      const icon = button.querySelector('svg').getBoundingClientRect();
      return getComputedStyle(button).display.includes('flex') && icon.left >= label.right &&
        Math.abs((label.top + label.bottom) - (icon.top + icon.bottom)) <= 2;
    }),true,'La hora y el icono deben compartir una fila centrada.');
    await trigger.click();
    const picker = page.getByRole('dialog',{name:'Hora en que termina el pomodoro'});
    const hours = picker.getByRole('group',{name:'Horas'});
    const minutes = picker.getByRole('group',{name:'Minutos'});
    for (const column of [hours,minutes]) {
      assert.equal(await column.evaluate(el => el.scrollHeight > el.clientHeight),true);
    }
    const earlier = await minutes.evaluate(el => el.scrollTop);
    await minutes.hover();
    await page.mouse.wheel(0, 160);
    await minutes.evaluate((el, earlier) => new Promise((resolve, reject) => {
      if (el.scrollTop !== earlier) return resolve(null);
      const timeout = setTimeout(() => reject(Error('La columna de minutos no se movió')),3000);
      el.addEventListener('scroll', () => { clearTimeout(timeout); resolve(null); }, {once:true});
    }), earlier);
    assert.equal(await settings.isVisible(),true);
    await picker.getByRole('button',{name:'PM',exact:true}).click();
    await hours.getByRole('button',{name:'4 PM',exact:true}).click();
    const minute = minutes.getByRole('button',{name:'47',exact:true});
    await minute.click();
    await minute.press('ArrowDown');
    assert.equal(await picker.getByRole('textbox',{name:'Escribir hora'}).inputValue(),'4:48pm');
    await picker.getByRole('button',{name:'Aplicar hora'}).click();
    assert.match(await trigger.textContent(),/4:48pm/);
    assert.equal(await trigger.evaluate(el => document.activeElement === el),true);
    await settings.getByRole('button',{name:'Cerrar duración'}).click();
    await page.goto(`${base}/?studyQA=planner`);
    await page.getByRole('button',{name:'Nuevo Evento',exact:true}).click();
    const eventTrigger = page.getByRole('button',{name:'Hora de inicio del evento'});
    await eventTrigger.click();
    const eventPicker = page.getByRole('dialog',{name:'Hora de inicio del evento'});
    const eventTime = eventPicker.getByRole('textbox',{name:'Escribir hora'});
    await eventTime.fill('6:29 AM');
    await eventTime.press('Enter');
    assert.match(await eventTrigger.textContent(),/6:29am/);
    const emptyPage = await browser.newPage({viewport:{width:1100,height:720}});
    emptyPage.on('pageerror', error => errors.push(error.message));
    await emptyPage.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await emptyPage.addInitScript(() => localStorage.setItem('apheka_route_v2', JSON.stringify({view:'estudio',courseId:null})));
    await emptyPage.goto(base);
    const empty = emptyPage.getByRole('region',{name:'Actividad de hoy'});
    await empty.locator('[data-study-activity-empty]').waitFor();
    assert.equal(await empty.locator('[data-study-activity-row]').count(),0);
    assert.ok((await empty.boundingBox()).height < 180,'La tarjeta vacía debe conservar una altura compacta.');
    assert.deepEqual(errors,[]);
    console.log('PASS tres bloques de hoy, quince recientes y selector compartido en el ajuste de Pomodoro.');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
