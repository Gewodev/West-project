const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1240, height: 690 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      if (sessionStorage.getItem('schedule-scroll-qa')) return;
      sessionStorage.setItem('schedule-scroll-qa','1');
      localStorage.setItem('apheka_route_v2', JSON.stringify({view:'planificacion',courseId:null}));
      localStorage.setItem('owa_show_schedule','true');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1450"><rect width="900" height="1450" fill="gold"/></svg>';
      localStorage.setItem('owa_sched_images_v3', JSON.stringify([{id:'qa',title:'Horario de prueba',dataUrl:'data:image/svg+xml,'+encodeURIComponent(svg)}]));
    });
    await page.goto(base, { waitUntil:'domcontentloaded' });
    const sheet = page.locator('.west-schedule-sheet');
    await sheet.getByRole('img',{name:'Horario de prueba'}).waitFor();
    await page.waitForFunction(() => document.querySelector('.west-schedule-sheet img')?.naturalHeight === 1450);
    const state = await sheet.evaluate(element => ({
      overflow:getComputedStyle(element).overflowY, required:element.scrollHeight, available:element.clientHeight,
    }));
    assert.equal(state.overflow, 'auto');
    assert.ok(state.required > state.available + 200, JSON.stringify(state));
    await sheet.hover();
    await page.mouse.wheel(0,1200);
    await page.waitForFunction(() => document.querySelector('.west-schedule-sheet').scrollTop > 100);
    await page.getByRole('button',{name:'Ampliar imagen'}).click();
    await sheet.hover();
    await page.mouse.wheel(600,0);
    await page.waitForFunction(() => document.querySelector('.west-schedule-sheet').scrollLeft > 40);
    await sheet.focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => {
      const area = document.querySelector('.west-schedule-sheet');
      return area.scrollTop >= area.scrollHeight - area.clientHeight - 2;
    });
    assert.equal(await page.getByRole('button',{name:'Configurar bloques'}).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS Horario con imagen alta, rueda, desplazamiento horizontal tras zoom y teclado.');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
