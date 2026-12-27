const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://localhost:1420';

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 920, height: 700 } });
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.goto(base);
    await page.locator('[data-apheka-view="inicio"]').waitFor();
    await page.evaluate(() => {
      const fixture = { privacyAvailable: false, consent: false, backup: null, report: null };
      window.westAccountFixture = fixture;
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (name, args) => {
          if (name === 'west_account_status') return { connected: true, youtubeReady: true, workspaceReady: true, name: 'Cuenta de prueba' };
          if (name !== 'west_account_data') return null;
          if (args.name === 'west_usage_consent') {
            if (!fixture.privacyAvailable) throw Error('Sin conexión de prueba');
            if (typeof args.data.p_enabled === 'boolean') fixture.consent = args.data.p_enabled;
            return fixture.consent;
          }
          if (args.name === 'west_backup') {
            if (args.data.p_payload) fixture.backup = { revision: 1, updatedAt: new Date().toISOString() };
            return fixture.backup;
          }
          if (args.name === 'west_feedback') fixture.report = args.data;
          return null;
        },
      };
    });
    await page.getByRole('button', { name: 'Ajustes', exact: true }).first().click();
    await page.getByRole('button', { name: /Perfil y Cuenta/ }).click();
    const copy = page.getByRole('region', { name: 'Copia en la cuenta' });
    const privacy = page.getByRole('region', { name: 'Privacidad y métricas' });
    const support = page.getByRole('region', { name: 'Soporte' });
    await privacy.getByRole('alert').getByText(/Puedes reintentar/).waitFor();
    await page.evaluate(() => { window.westAccountFixture.privacyAvailable = true; });
    await privacy.getByRole('button', { name: 'Consultar preferencia' }).click();
    const consent = privacy.getByRole('switch');
    await consent.click();
    await privacy.getByText('Compartir estadísticas está activado.').waitFor();
    assert.equal(await consent.getAttribute('aria-checked'), 'true');
    await consent.click();
    await privacy.getByText(/Permiso retirado/).waitFor();
    assert.equal(await consent.getAttribute('aria-checked'), 'false');
    await copy.getByRole('button', { name: 'Consultar' }).click();
    await copy.getByText('Aún puedes guardar tu primera copia.').waitFor();
    await copy.getByRole('button', { name: 'Guardar copia' }).click();
    await copy.getByText('Copia guardada en tu cuenta.').waitFor();
    await copy.getByRole('button', { name: 'Restaurar copia' }).click();
    await copy.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await copy.getByRole('button', { name: 'Confirmar restauración' }).count(), 0);
    await support.getByRole('button', { name: 'Tipo de reporte' }).click();
    await page.getByRole('listbox').getByRole('option', { name: 'Error', exact: true }).click();
    await support.getByRole('button', { name: 'Apartado del reporte' }).click();
    await page.getByRole('listbox').getByRole('option', { name: 'Música', exact: true }).click();
    await support.getByRole('textbox', { name: 'Descripción' }).fill('Un reporte de prueba del apartado Música.');
    await support.getByRole('button', { name: 'Enviar reporte' }).click();
    await support.getByText(/Reporte recibido/).waitFor();
    assert.deepEqual(await page.evaluate(() => {
      const { p_kind, p_area } = window.westAccountFixture.report;
      return [p_kind, p_area];
    }), ['problem', 'Música']);

    // Una cuenta con correo no comparte nada hasta que la persona contesta, aunque una versión anterior lo activara sola
    const defaultPage = await browser.newPage({ viewport: { width: 920, height: 700 } });
    await defaultPage.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await defaultPage.addInitScript(() => {
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), settings: { notifications: false, musicOffline: false } }));
      const fixture = { consent: true, answers: [], records: 0 };
      window.westDefaultFixture = fixture;
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (name, args) => {
          if (name === 'west_account_status') return { connected: true, youtubeReady: true, workspaceReady: true, name: 'Cuenta Nueva', email: 'nuevo@west.test' };
          if (name !== 'west_account_data') return null;
          if (args.name === 'west_usage_consent') {
            if (typeof args.data.p_enabled === 'boolean') { fixture.consent = args.data.p_enabled; fixture.answers.push(args.data.p_enabled); }
            return fixture.consent;
          }
          if (args.name === 'west_usage_record') { fixture.records++; return fixture.consent; }
          return null;
        },
      };
    });
    await defaultPage.goto(base);
    const question = defaultPage.getByRole('region', { name: 'Permiso para estadísticas de uso' });
    await question.waitFor();
    await defaultPage.evaluate(() => window.dispatchEvent(new CustomEvent('west:download-recorded', { detail: 1 })));
    await defaultPage.waitForTimeout(3200);
    const usage = () => defaultPage.evaluate(() => ({ answers: window.westDefaultFixture.answers, sent: window.westDefaultFixture.records > 0 }));
    assert.deepEqual(await usage(), { answers: [], sent: false }, 'Sin respuesta no se guarda permiso ni se envía nada');
    const openPrivacy = async () => {
      await defaultPage.getByRole('button', { name: 'Ajustes', exact: true }).first().click();
      await defaultPage.getByRole('button', { name: /Perfil y Cuenta/ }).click();
      const control = defaultPage.getByRole('region', { name: 'Privacidad y métricas' }).getByRole('switch');
      await control.waitFor();
      return control;
    };
    assert.equal(await (await openPrivacy()).getAttribute('aria-checked'), 'false');
    await defaultPage.keyboard.press('Escape');
    await defaultPage.getByRole('dialog', { name: 'Ajustes' }).waitFor({ state: 'detached' });
    await question.getByRole('button', { name: 'Compartir', exact: true }).click();
    await question.waitFor({ state: 'detached' });
    await defaultPage.waitForFunction(() => window.westDefaultFixture.records > 0);
    assert.deepEqual((await usage()).answers, [true]);
    // La respuesta se recuerda y retirarla desde Ajustes no vuelve a preguntar.
    await defaultPage.reload();
    const control = await openPrivacy();
    await defaultPage.waitForFunction(() => document.querySelector('.west-privacy-switch')?.getAttribute('aria-checked') === 'true');
    await control.click();
    await defaultPage.getByText(/Permiso retirado/).waitFor();
    assert.equal(await control.getAttribute('aria-checked'), 'false');
    assert.equal(await question.count(), 0);
    await defaultPage.close();

    // Sin conexión o con RPC caída, pulsar "No compartir" o la X cierra el aviso al instante y no reaparece al recargar
    const offlinePage = await browser.newPage({ viewport: { width: 920, height: 700 } });
    await offlinePage.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await offlinePage.addInitScript(() => {
      localStorage.setItem('owa_studio_data', JSON.stringify({ _savedAt: Date.now(), settings: { notifications: false, musicOffline: false } }));
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (name) => {
          if (name === 'west_account_status') return { connected: true, youtubeReady: true, workspaceReady: true, name: 'Cuenta Offline', email: 'offline@west.test' };
          if (name === 'west_account_data') throw Error('Sin red');
          return null;
        },
      };
    });
    await offlinePage.goto(base);
    const offlineQ = offlinePage.getByRole('region', { name: 'Permiso para estadísticas de uso' });
    await offlineQ.waitFor();
    await offlineQ.getByRole('button', { name: 'No compartir', exact: true }).click();
    await offlineQ.waitFor({ state: 'detached' });
    await offlinePage.reload();
    await offlinePage.locator('[data-apheka-view="inicio"]').waitFor();
    await offlinePage.waitForTimeout(300);
    assert.equal(await offlineQ.count(), 0, 'Una negativa sin conexión no vuelve a mostrar el aviso al recargar');
    await offlinePage.close();

    console.log('PASS estado de la copia, recuperación de privacidad, permiso de estadísticas y menús de soporte con backend simulado.');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
