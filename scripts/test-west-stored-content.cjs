// Lo que llega en notas guardadas o en un respaldo no puede ejecutar código, ni
// llevar o reemplazar claves, y una nota normal no cambia ni un carácter.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const base = process.env.WEST_QA_URL || 'http://127.0.0.1:1450';
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.route('**/west-empty', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
    await page.goto(base + '/west-empty');
    const result = await page.evaluate(async () => {
      const { safeStoredHtml } = await import('/src/lib/editorHtml.ts');
      const { renderFormula } = await import('/src/lib/latex.ts');
      const hostile = [
        '<p>hola</p><img src=x onerror="window.__ran=1">', '<img/src=x/onerror=window.__ran=2>',
        '<svg><script>window.__ran=3</script></svg>', '<svg onload="window.__ran=4"><circle r="4"/></svg>',
        '<iframe srcdoc="<script>parent.__ran=5</script>"></iframe>', '<details open ontoggle="window.__ran=6">x</details>',
        '<a href=" java\nscript:window.__ran=7">x</a>', '<svg><a xlink:href="javascript:window.__ran=8"><text>x</text></a></svg>',
        '<svg><a><animate attributeName="href" values="javascript:window.__ran=9"/><text>x</text></a></svg>',
        '<form action="javascript:window.__ran=10"><button>x</button></form>', '<math><mtext><table><mglyph><style><img src onerror=window.__ran=11></style></mglyph></table></mtext></math>',
        '<object data="data:text/html,<script>1</script>"></object><embed src="javascript:1"><base href="https://example.com/"><meta http-equiv="refresh" content="0;url=https://example.com">',
        '<noscript><p title="</noscript><img src=x onerror=window.__ran=12>"></noscript>',
      ];
      const left = [];
      for (const html of hostile) {
        const box = document.createElement('div'); document.body.append(box); box.innerHTML = safeStoredHtml(html);
        for (const link of box.querySelectorAll('a,button')) link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        for (const el of box.querySelectorAll('*')) if (/^(script|iframe|object|embed|base|meta|form|animate)$/i.test(el.localName) || el.getAttributeNames().some(name => /^on/i.test(name))) left.push(el.outerHTML);
      }
      await new Promise(done => setTimeout(done, 300));
      const normal = ['', 'sin etiquetas', '<p style="text-align:center;color:red">a&nbsp;b</p><p><br></p>', '<p>sin cerrar<li>x',
        '<div class="notes-attachment" data-path="C:\\a.pdf" contenteditable="false"><img src="data:image/png;base64,AAAA"></div><table><tbody><tr><td colspan="2">1</td></tr></tbody></table>',
        '<p>' + renderFormula('\\frac{a}{b}+\\sqrt{x}', true) + '</p>', '<ul><li><input type="checkbox" checked>tarea</li></ul>', '<p>const on = 1; javascript: es un lenguaje</p>',
        '<svg viewBox="0 0 10 10"><path d="M0 0L10 10" stroke="red"/></svg><video controls src="asset://localhost/x.mp4"></video>'];
      const changed = normal.filter(html => safeStoredHtml(html) !== html);
      const big = '<p>párrafo <b>largo</b></p>'.repeat(20000) + '<img src="data:image/png;base64,' + 'A'.repeat(4e6) + '">';
      const start = performance.now(); safeStoredHtml(big); const ms = performance.now() - start;
      return { ran: window.__ran ?? null, left, changed, ms: Math.round(ms) };
    });
    assert.equal(result.ran, null, 'ningún contenido guardado se ejecuta');
    assert.deepEqual(result.left, []);
    assert.deepEqual(result.changed, [], 'una nota normal queda idéntica');

    const backup = await page.evaluate(async () => {
      const { collectBackup, applyBackup } = await import('/src/lib/owaBackup.ts');
      localStorage.setItem('west_gemini_key_override_v1', 'clave-propia');
      localStorage.setItem('owa_auth_token', 'sesion-propia');
      localStorage.setItem('owa_theme_prueba', 'claro');
      const exported = await collectBackup();
      const restored = await applyBackup({ ...exported, localStorage: { owa_theme_prueba: 'oscuro', west_gemini_key_override_v1: 'ajena', owa_auth_token: 'ajena', apheka_mcp_enabled: '1', otra_app: 'x', owa_objeto: { a: 1 } } });
      return { keys: Object.keys(exported.localStorage), restored: restored.ok, values: ['owa_theme_prueba', 'west_gemini_key_override_v1', 'owa_auth_token', 'apheka_mcp_enabled', 'otra_app', 'owa_objeto'].map(key => localStorage.getItem(key)) };
    });
    assert.ok(backup.keys.includes('owa_theme_prueba'));
    assert.ok(!backup.keys.some(key => /gemini_key|token/.test(key)), 'el respaldo no lleva claves');
    assert.equal(backup.restored, true);
    assert.deepEqual(backup.values, ['oscuro', 'clave-propia', 'sesion-propia', null, null, null]);
    console.log('Stored content OK: hostile notes inert, normal notes unchanged, backups carry no keys (' + result.ms + ' ms for a 4 MB note)');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
