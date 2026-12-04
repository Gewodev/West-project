param(
  [string]$Version = '',
  [string]$Notes = '',
  [string]$Target = 'main',
  [switch]$SkipBuild
)

# Publica una versión de West en GitHub Releases con el auto-actualizador.
#
#   1. Compila el instalador NSIS y genera los artefactos firmados
#      (latest.json + West_<Version>_x64-setup.exe.sig) usando la clave privada.
#   2. Crea (o actualiza) la etiqueta y el release en GitHub.
#   3. Sube el instalador, la firma y el manifiesto latest.json.
#
# La app consulta https://github.com/Gewodev/West-project/releases/latest/download/latest.json
# y como respaldo https://raw.githubusercontent.com/Gewodev/West-project/versions/release/latest.json.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $Version) {
  $cfg = Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
  $Version = $cfg.version
}

$repo = 'Gewodev/West-project'
$keyPath = Join-Path $root '.west-signing\west.key'
$keyPassword = Join-Path $root '.west-signing\west.key.password'
if (-not (Test-Path $keyPath)) { throw "Falta la clave privada: $keyPath" }
$password = if (Test-Path $keyPassword) { (Get-Content $keyPassword -Raw).Trim() } else { '' }

if (-not $SkipBuild) {
  & (Join-Path $PSScriptRoot 'set-release-version.ps1') -Version $Version
  $env:TAURI_SIGNING_PRIVATE_KEY = [IO.File]::ReadAllText($keyPath)
  if ($password) { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $password }
  Write-Output "Compilando West $Version con artefactos firmados..."
  pnpm exec tauri build --config src-tauri/tauri.prod.conf.json --bundles nsis
  if ($LASTEXITCODE -ne 0) { throw 'La compilacion del instalador fallo.' }
  Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}

$westExe = Join-Path $root 'src-tauri\target\release\West.exe'
if (Test-Path $westExe) {
  $exeVer = (Get-Item $westExe).VersionInfo.ProductVersion
  if ($exeVer -and ($exeVer.Trim() -ne $Version.Trim())) {
    throw "West.exe tiene version '$exeVer' en lugar de '$Version'. Ejecuta sin -SkipBuild."
  }
}

$bundle = Join-Path $root "src-tauri\target\release\bundle\nsis"
$installer = Join-Path $bundle "West_${Version}_x64-setup.exe"
$sigPath = Join-Path $bundle "West_${Version}_x64-setup.exe.sig"
$signed = Join-Path $bundle "West_${Version}_x64-setup.exe.nsis.zip"
$manifest = Join-Path $bundle 'latest.json'
if (-not (Test-Path $installer)) { throw "No se encontro el instalador: $installer" }
if (-not (Test-Path $sigPath)) { throw "No se encontro la firma del actualizador: $sigPath" }

$tag = "v$Version"
$body = if ($Notes) { $Notes } else { @"
West $Version.

La app comprueba este release al iniciar, cada 6 horas y al recuperar conexión,
y ofrece actualizar desde la insignia superior, la campanita o Ajustes.
Todos tus datos (notas, cursos, música y actividad) se conservan durante la actualización.
"@ }

$sigContent = (Get-Content -LiteralPath $sigPath -Raw).Trim()
$platformEntry = [ordered]@{
  signature = $sigContent
  url       = "https://github.com/$repo/releases/download/$tag/West_${Version}_x64-setup.exe"
}
$latestPayload = [ordered]@{
  version  = $Version
  notes    = $body
  pub_date = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  platforms = [ordered]@{
    'windows-x86_64'      = $platformEntry
    'windows-x86_64-nsis' = $platformEntry
  }
}
[IO.File]::WriteAllText($manifest, ($latestPayload | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))

$assets = @($installer, $sigPath, $manifest)
if (Test-Path $signed) { $assets += $signed }

$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
gh release view $tag --repo $repo *> $null
$releaseExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEap

if ($releaseExists) {
  Write-Output "La etiqueta $tag ya existe: se actualizan los assets."
  gh release upload $tag $assets --repo $repo --clobber
  gh release edit $tag --repo $repo --title "West $Version" --notes $body --latest
} else {
  Write-Output "Creando la etiqueta y el release $tag..."
  gh release create $tag $assets --repo $repo --title "West $Version" --notes $body --target $Target --latest
}

& (Join-Path $PSScriptRoot 'update-west-manifest.ps1') -Version $Version -Notes $body

Write-Output ''
Write-Output "Release publicado: https://github.com/$repo/releases/tag/$tag"
Write-Output "Manifiesto:          https://github.com/$repo/releases/latest/download/latest.json"
