const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const cdp = process.env.WEST_QA_CDP || 'http://127.0.0.1:9224';

const frame = () => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', `
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class TimerFrame {
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int l,t,r,b; }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern IntPtr FindWindow(string kind,string title);
 public static IntPtr FindTimer() { return FindWindow(null,"Temporizador"); }
 [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetStyle(IntPtr h,int index);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out Rect rect);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h,out Rect rect);
}
'@
$h = [TimerFrame]::FindTimer()
if ($h -eq [IntPtr]::Zero) { throw 'No se encontró la ventana flotante' }
$outer = New-Object TimerFrame+Rect
$client = New-Object TimerFrame+Rect
[void][TimerFrame]::GetWindowRect($h,[ref]$outer)
[void][TimerFrame]::GetClientRect($h,[ref]$client)
$style = [TimerFrame]::GetStyle($h,-16).ToInt64()
[pscustomobject]@{ caption=($style -band 0x00c00000) -ne 0; outerW=$outer.r-$outer.l; outerH=$outer.b-$outer.t; innerW=$client.r; innerH=$client.b } | ConvertTo-Json -Compress
`], { encoding: 'utf8' }));

async function run() {
  const browser = await chromium.connectOverCDP(cdp);
  const context = browser.contexts()[0];
  let main;
  for (const page of context.pages()) {
    if (page.url().includes(':1451') && await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label === 'main')) main = page;
  }
  assert.ok(main, 'App QA no encontrada');
  const profile = await main.evaluate(async () => {
    const { appDataDir } = await import('/node_modules/@tauri-apps/api/path.js');
    return appDataDir();
  });
  assert.match(profile,/com\.west\.qa6413/i);
  await main.evaluate(async () => {
    const { invoke } = await import('/node_modules/@tauri-apps/api/core.js');
    await invoke('close_floating_timer');
  });
  const errors = [];
  const checkTrack = await main.evaluate(async () => {
    const { invoke } = await import('/node_modules/@tauri-apps/api/core.js');
    return invoke('read_external_playlist', { url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' });
  });
  assert.equal(checkTrack.channel, 'Rick Astley');
  assert.ok(checkTrack.thumbnail.startsWith('https://'));
  for (const mode of ['restored','maximized','fullscreen']) {
    await main.evaluate(async mode => {
      const { getCurrentWindow } = await import('/node_modules/@tauri-apps/api/window.js');
      const window = getCurrentWindow();
      await window.setFullscreen(mode === 'fullscreen');
      if (mode === 'maximized') await window.maximize();
      if (mode === 'restored') await window.unmaximize();
    }, mode);
    const shown = context.waitForEvent('page');
    await main.evaluate(async () => {
      const { invoke } = await import('/node_modules/@tauri-apps/api/core.js');
      if (!await invoke('toggle_floating_timer')) throw Error('El temporizador no se abrió');
    });
    const timer = await shown;
    timer.on('pageerror', error => errors.push(error.message));
    await timer.locator('.floating-timer-surface').waitFor();
    const native = frame();
    assert.equal(native.caption,false,JSON.stringify(native));
    assert.equal(native.outerW,native.innerW,JSON.stringify(native));
    assert.equal(native.outerH,native.innerH,JSON.stringify(native));
    for (const style of ['circular','wall','minimal','led']) {
      await main.evaluate(async style => {
        const { emitTo } = await import('/node_modules/@tauri-apps/api/event.js');
        await emitTo('floating-timer','settings:sync',{floatingClockStyle:style,floatingBgColor:'#faf7f1'});
      }, style);
      await timer.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const fit = await timer.locator('.floating-timer-surface').evaluate(root =>
        [...root.querySelectorAll(':scope > button, :scope > div')].every(child => {
          const rect = child.getBoundingClientRect();
          const area = root.getBoundingClientRect();
          return rect.top >= area.top && rect.bottom <= area.bottom + 1 && rect.left >= area.left && rect.right <= area.right + 1;
        })
      );
      assert.ok(fit, style + ' recortado en ' + mode);
    }
    const closed = timer.waitForEvent('close');
    await timer.getByRole('button',{name:'Cerrar timer',exact:true}).click();
    await closed;
    console.log(JSON.stringify({mode,...native}));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS ventana nativa sin marco, cuatro estilos, cerrar/reabrir y canción real de Spotify.');
}
run().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
