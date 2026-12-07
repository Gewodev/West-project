const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.WEST_PLAYWRIGHT_PATH || 'playwright');
const cdp = process.env.WEST_QA_CDP || 'http://127.0.0.1:9225';
const qaVersion = process.env.WEST_QA_VERSION || '6.41.5';
const qaTitle = process.env.WEST_QA_WINDOW_TITLE || `West ${qaVersion} QA`;
const qaUrl = process.env.WEST_QA_URL || 'http://127.0.0.1:1451';

const nativeFrame = () => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', `
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WestFrame {
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left,top,right,bottom; }
 [StructLayout(LayoutKind.Sequential)] public struct Point { public int x,y; }
 [StructLayout(LayoutKind.Sequential)] public struct Monitor { public int size; public Rect bounds,work; public int flags; }
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window,out Rect rect);
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window,ref Point point);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr window,uint flags);
 [DllImport("user32.dll", EntryPoint="GetMonitorInfoW")] public static extern bool GetMonitorInfo(IntPtr monitor,ref Monitor info);
 [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetStyle(IntPtr window,int index);
}
'@
$window = (Get-Process owa-studio,West -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle.Trim() -eq $env:WEST_QA_WINDOW_TITLE }).MainWindowHandle
if (-not $window) { throw 'Ventana de prueba no encontrada' }
$rect = New-Object WestFrame+Rect
$point = New-Object WestFrame+Point
$monitor = New-Object WestFrame+Monitor
$monitor.size = [Runtime.InteropServices.Marshal]::SizeOf($monitor)
if (-not [WestFrame]::GetClientRect($window,[ref]$rect) -or -not [WestFrame]::ClientToScreen($window,[ref]$point) -or -not [WestFrame]::GetMonitorInfo([WestFrame]::MonitorFromWindow($window,2),[ref]$monitor)) { throw 'No se pudo leer el area del monitor' }
$full = $point.x -eq $monitor.bounds.left -and $point.y -eq $monitor.bounds.top -and ($rect.right + $point.x) -eq $monitor.bounds.right -and ($rect.bottom + $point.y) -eq $monitor.bounds.bottom
$fitsWork = $point.x -ge $monitor.work.left -and $point.y -ge $monitor.work.top -and ($rect.right + $point.x) -le $monitor.work.right -and ($rect.bottom + $point.y) -le $monitor.work.bottom
$style = [WestFrame]::GetStyle($window,-16).ToInt64()
[pscustomobject]@{full=$full; fitsWork=$fitsWork; caption=($style -band 0x00c00000) -ne 0; resize=($style -band 0x00040000) -ne 0; rect=@($point.x,$point.y,$rect.right,$rect.bottom)} | ConvertTo-Json -Compress
`], {encoding:'utf8', env:{...process.env, WEST_QA_WINDOW_TITLE:qaTitle}}));

async function run() {
  const browser = await chromium.connectOverCDP(cdp);
  const page = browser.contexts()[0].pages().find(candidate => candidate.url().startsWith(qaUrl));
  assert.ok(page, 'No se encontró el WebView de prueba');
  const profile = await page.evaluate(async () => (await import('/node_modules/@tauri-apps/api/path.js')).appDataDir());
  assert.ok(profile.toLowerCase().includes('com.west.qa'+qaVersion.replaceAll('.','')));
  const actual = expected => page.waitForFunction(async expected => {
    const { invoke } = await import('/node_modules/@tauri-apps/api/core.js');
    return await invoke('get_workspace_fullscreen') === expected;
  }, expected);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByRole('button', { name:'Restaurar ventana' }).waitFor();
  await actual(false);
  const initial = nativeFrame();
  assert.equal(initial.fitsWork, true, 'El arranque maximizado respeta el área de trabajo del monitor');
  assert.equal(initial.caption, false);
  assert.equal(initial.resize, true);
  await page.keyboard.press('F11');
  await actual(true);
  const fullscreen = nativeFrame();
  assert.equal(fullscreen.full, true);
  assert.equal(fullscreen.caption, false);
  await page.getByRole('button', { name:'Restaurar ventana' }).click();
  await actual(false);
  assert.deepEqual(nativeFrame().rect, initial.rect);
  await page.evaluate(async () => {
    const { getCurrentWindow } = await import('/node_modules/@tauri-apps/api/window.js');
    await getCurrentWindow().maximize();
  });
  await page.waitForFunction(async () => (await import('/node_modules/@tauri-apps/api/window.js')).getCurrentWindow().isMaximized());
  assert.equal(nativeFrame().caption, false, 'Maximizar no restaura el título de Windows');
  await page.evaluate(async () => {
    const { getCurrentWindow } = await import('/node_modules/@tauri-apps/api/window.js');
    await getCurrentWindow().unmaximize();
  });
  await page.waitForFunction(async () => !await (await import('/node_modules/@tauri-apps/api/window.js')).getCurrentWindow().isMaximized());
  assert.equal(nativeFrame().resize, true);
  const restored = nativeFrame();
  await page.keyboard.press('F11');
  await actual(true);
  await page.keyboard.press('F11');
  await actual(false);
  assert.deepEqual(nativeFrame().rect, restored.rect);
  assert.deepEqual(errors, []);
  console.log('PASS arranque maximizado dentro del área de trabajo, F11 y restauración del tamaño nativo.');
}

run().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
