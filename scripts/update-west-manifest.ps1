param(
  [string]$Version = '6.38.0'
)

# Publica el instalador NSIS como release/west_FINAL.exe, release/West_${Version}_x64-setup.exe,
# release/west_FINAL.json, release/latest.json y latest.json (manifiesto firmado de Tauri v2).

$root = Split-Path -Parent $PSScriptRoot
$bundle = Join-Path $root "src-tauri\target\release\bundle\nsis\West_${Version}_x64-setup.exe"
$bundleSig = "$bundle.sig"
$target = Join-Path $root 'release\west_FINAL.exe'
$versionedTarget = Join-Path $root "release\West_${Version}_x64-setup.exe"
$manifestPath = Join-Path $root 'release\west_FINAL.json'
$releaseLatestPath = Join-Path $root 'release\latest.json'
$rootLatestPath = Join-Path $root 'latest.json'

if (-not (Test-Path $bundle)) { throw "No se encontro el instalador: $bundle" }

$westExe = Join-Path $root 'src-tauri\target\release\West.exe'
if (Test-Path $westExe) {
  $exeVer = (Get-Item $westExe).VersionInfo.ProductVersion
  if ($exeVer -and ($exeVer.Trim() -ne $Version.Trim())) {
    throw "ERROR CRITICO: src-tauri\target\release\West.exe tiene version '$exeVer' pero se intenta empaquetar '$Version'. Compila siempre con 'pnpm exec tauri build --config src-tauri/tauri.prod.conf.json --bundles nsis' para actualizar West.exe."
  }
}

Copy-Item -LiteralPath $bundle -Destination $target -Force
Copy-Item -LiteralPath $bundle -Destination $versionedTarget -Force
$bytes = (Get-Item $target).Length
$sha = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash

$sig = ''
if (Test-Path $bundleSig) {
  $sig = (Get-Content -LiteralPath $bundleSig -Raw).Trim()
  Copy-Item -LiteralPath $bundleSig -Destination "$versionedTarget.sig" -Force
}

$assets = @()
$distAssets = Join-Path $root 'dist\assets'
if (Test-Path $distAssets) {
  $assets = Get-ChildItem $distAssets -File | Where-Object { $_.Name -match '^(index|charts|anim|tauri|storage|audio-meta|date)-.*\.(js|css)$' } | Sort-Object Name | ForEach-Object { "assets/$($_.Name)" }
}

$manifest = [ordered]@{
  version                 = $Version
  embeddedFrontendAssets  = $assets
  file                    = 'west_FINAL.exe'
  setupFile               = "West_${Version}_x64-setup.exe"
  legacyUpgrade           = 'Exact NSIS product identities and MSI upgrade GUIDs; /UPDATE preserves AppData'
  dataDirectory           = 'com.west.studio (automatic non-destructive migration from com.owa.studio and OWA Music)'
  manifestRewrittenBeforeFrontend = $false
  executable              = 'West.exe'
  product                 = 'West'
  buildCommand            = 'pnpm exec tauri build --config src-tauri/tauri.prod.conf.json --bundles nsis'
  bytes                   = $bytes
  sha256                  = $sha
  signedUpdater           = [bool]($sig.Length -gt 0)
  sourceLatestEditUtc     = (Get-Date).ToUniversalTime().ToString('o')
  modifiedAtUtc           = (Get-Item $target).LastWriteTimeUtc.ToString('o')
  identifier              = 'com.west.studio'
  updater                 = 'GitHub Releases (Gewodev/West-project, tauri-plugin-updater 2.12.0); pubkey embebida en plugins.updater'
}

$utf8NoBom = New-Object Text.UTF8Encoding($false)
$json = $manifest | ConvertTo-Json -Depth 6
[IO.File]::WriteAllText($manifestPath, $json, $utf8NoBom)

$iAcute = [char]0x00ED
$uAcute = [char]0x00FA
$oAcute = [char]0x00F3
$updaterUrl = "https://github.com/Gewodev/West-project/releases/download/v${Version}/West_${Version}_x64-setup.exe"
$aAcute = [char]0x00E1
$eAcute = [char]0x00E9
$nTilde = [char]0x00F1
$notesText = "West ${Version}: horario desde imagen con IA (Ajustes y Planificador) sincronizado al instante con Inicio; Grabadora con 'Usar audio en app' y 'Orden r${aAcute}pida' por voz (solo crear/editar con confirmaci${oAcute}n, sin borrar datos) y escucha continua mejorada; letras sincronizadas sin desfase inicio-fin y renderizado fluido 60fps; portadas oficiales de ${aAcute}lbumes/listas Spotify aplicadas a todas las canciones, badge 'Disponible' corregido y nueva tarjeta de carpeta de destino con Abrir/Cambiar; buscador musical refinado y modal de Artistas corregido; fix de recorte de texto en Plugins; selector WestColorPicker, Inicio renovado y actualizaciones autom${aAcute}ticas conectadas a Gewodev/West-project."
$platformEntry = [ordered]@{
  signature = $sig
  url       = $updaterUrl
}
$latestManifest = [ordered]@{
  version   = $Version
  notes     = $notesText
  pub_date  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  platforms = [ordered]@{
    'windows-x86_64'      = $platformEntry
    'windows-x86_64-nsis' = $platformEntry
  }
}
$latestJson = $latestManifest | ConvertTo-Json -Depth 6
[IO.File]::WriteAllText($releaseLatestPath, $latestJson, $utf8NoBom)
[IO.File]::WriteAllText($rootLatestPath, $latestJson, $utf8NoBom)
Write-Output "release/west_FINAL.exe ($bytes bytes) y latest.json listos (v$Version)"

