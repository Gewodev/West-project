param(
  [string]$ClientSecret = $env:GOOGLE_CLIENT_SECRET,
  [string]$ProjectRef = "nnvicndxxxeusekmavxd",
  [string]$ClientId = "743758722856-4jjbpcvhou91sa8377n76hrgb247q8td.apps.googleusercontent.com",
  [switch]$SkipGoogleCheck
)

# Despliega y configura la Edge Function west-google-refresh en Supabase.
# - Nunca imprime el Client Secret.
# - No requiere Docker: el empaquetado se hace en el servidor (--use-api).
# - Separa stdout (JSON) de stderr (avisos del CLI) para no romper el análisis.

$ErrorActionPreference = "Stop"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$supabase = Get-Command supabase -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue
if (-not $supabase -and (Test-Path "C:\Developer\supabase-cli\supabase.exe")) {
  $supabase = "C:\Developer\supabase-cli\supabase.exe"
}
if (-not $supabase) {
  throw "No se encontró Supabase CLI (supabase.exe). Instálalo o agrégalo al PATH."
}

function Invoke-SupabaseCapture {
  param([string[]]$Arguments)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $errFile = [IO.Path]::GetTempFileName()
  try {
    $raw = & $supabase @Arguments 2> $errFile
    $code = if ($null -eq $LASTEXITCODE) { 0 } else { [int]$LASTEXITCODE }
    $stdout = (@($raw) | ForEach-Object { "$_" }) -join [Environment]::NewLine
    $stderr = ""
    if (Test-Path -LiteralPath $errFile) {
      $stderr = (Get-Content -LiteralPath $errFile -Raw -ErrorAction SilentlyContinue)
      if ($null -eq $stderr) { $stderr = "" }
    }
    $relevantErr = (($stderr -split "`r?`n") | Where-Object {
        $_ -and $_ -notmatch 'new version of Supabase CLI' -and $_ -notmatch 'recommend updating' -and $_ -notmatch 'getting-started#updating'
      }) -join [Environment]::NewLine
    return @{ ExitCode = $code; Output = $stdout.Trim(); Error = $relevantErr.Trim() }
  } finally {
    Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
    $ErrorActionPreference = $prev
  }
}

function Invoke-SupabaseInteractive {
  param([string[]]$Arguments)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    # Start-Process conserva la consola (necesario para 'supabase login') y
    # devuelve solo el código de salida, sin mezclarlo con la salida del CLI.
    $quoted = @($Arguments | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } })
    $proc = Start-Process -FilePath $supabase -ArgumentList $quoted -NoNewWindow -Wait -PassThru
    return [int]$proc.ExitCode
  } finally {
    $ErrorActionPreference = $prev
  }
}

function ConvertFrom-JsonSafe {
  param([string]$Text)
  if ([string]::IsNullOrWhiteSpace($Text)) { return $null }
  $start = $Text.IndexOfAny([char[]]@('[', '{'))
  if ($start -lt 0) { return $null }
  try { return ($Text.Substring($start) | ConvertFrom-Json) } catch { return $null }
}

function Get-ExistingSecretNames {
  param([string]$Ref)
  $res = Invoke-SupabaseCapture @("secrets", "list", "--project-ref", $Ref, "--output", "json")
  if ($res.ExitCode -ne 0) { return @() }
  $parsed = ConvertFrom-JsonSafe $res.Output
  if ($null -eq $parsed) { return @() }
  $items = if ($parsed.PSObject.Properties.Name -contains "secrets") { $parsed.secrets } else { $parsed }
  return @(@($items) | ForEach-Object { $_.name } | Where-Object { $_ })
}

function Test-SupabaseAccess {
  param([string]$Ref)
  $res = Invoke-SupabaseCapture @("projects", "list", "--output", "json")
  if ($res.ExitCode -ne 0) { return $false }
  $parsed = ConvertFrom-JsonSafe $res.Output
  if ($null -eq $parsed) { return ($res.Output -match [regex]::Escape($Ref)) }
  $items = if ($parsed.PSObject.Properties.Name -contains "projects") { $parsed.projects } else { $parsed }
  return [bool](@($items) | Where-Object { $_.ref -eq $Ref -or $_.id -eq $Ref })
}

function Test-GoogleClientSecret {
  param([string]$Id, [string]$Secret)
  # Pide un refresh con un token falso: Google responde invalid_grant si el par
  # client_id/secret es correcto e invalid_client si el secreto no es válido.
  $body = "client_id=$([uri]::EscapeDataString($Id))&client_secret=$([uri]::EscapeDataString($Secret))&refresh_token=west-deploy-probe&grant_type=refresh_token"
  try {
    Invoke-WebRequest -UseBasicParsing -Method Post -Uri "https://oauth2.googleapis.com/token" -ContentType "application/x-www-form-urlencoded" -Body $body -TimeoutSec 15 | Out-Null
    return "ok"
  } catch [System.Net.WebException] {
    $resp = $_.Exception.Response
    if ($null -eq $resp) { return "offline" }
    $text = ""
    try {
      $reader = New-Object IO.StreamReader($resp.GetResponseStream())
      $text = $reader.ReadToEnd()
      $reader.Dispose()
    } catch { }
    if ($text -match '"invalid_grant"') { return "ok" }
    if ($text -match '"invalid_client"' -or $text -match '"unauthorized_client"') { return "invalid" }
    return "unknown"
  } catch {
    return "offline"
  }
}

function Read-GoogleClientSecret {
  Write-Host ""
  Write-Host "Dónde obtener el Client Secret de Google OAuth:" -ForegroundColor Cyan
  Write-Host "  1. Abre Google Cloud Console -> APIs y servicios -> Credenciales"
  Write-Host "  2. Entra en el cliente OAuth: $ClientId"
  Write-Host "  3. Copia el 'Secreto del cliente' (suele empezar por GOCSPX-...)"
  Write-Host "  Nota: por seguridad no verás caracteres en pantalla al escribir o pegar; solo pega y pulsa Enter." -ForegroundColor DarkGray
  Write-Host ""
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    $sec = Read-Host "Ingresa el Client Secret de Google OAuth para West" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
      $val = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
      [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    if (-not [string]::IsNullOrWhiteSpace($val)) {
      return $val.Trim()
    }
    if ($attempt -lt 3) {
      Write-Host "Entrada vacía. Pega el secreto del cliente e inténtalo de nuevo ($attempt/3)." -ForegroundColor Yellow
    }
  }
  return ""
}

function Test-LiveRefreshFunction {
  param([string]$Ref)
  $endpoint = "https://$Ref.supabase.co/functions/v1/west-google-refresh"
  for ($attempt = 1; $attempt -le 6; $attempt++) {
    $code = 0
    $text = ""
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $endpoint -ContentType "application/json" -Body "{}" -TimeoutSec 20
      $code = [int]$r.StatusCode
      $text = $r.Content
    } catch [System.Net.WebException] {
      $resp = $_.Exception.Response
      if ($null -ne $resp) {
        $code = [int]$resp.StatusCode
        try {
          $reader = New-Object IO.StreamReader($resp.GetResponseStream())
          $text = $reader.ReadToEnd()
          $reader.Dispose()
        } catch { }
      }
    } catch { }

    if ($code -eq 401 -and $text -match 'invalid_supabase_session') {
      Write-Host "Verificación en vivo OK: west-google-refresh responde HTTP 401 sin sesión (función activa y secretos cargados)." -ForegroundColor Green
      return
    }
    if ($code -eq 500 -and $text -match 'missing_server_config') {
      throw "west-google-refresh está desplegada pero no ve GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET. Vuelve a ejecutar este script."
    }
    Start-Sleep -Seconds 4
  }
  throw "No se pudo confirmar en vivo west-google-refresh (último HTTP $code). Revisa el panel de Edge Functions en Supabase."
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$stagingSecretPath = Join-Path $repoRoot ".west-signing\google-oauth.secret"
$functionEntry = Join-Path $repoRoot "supabase\functions\west-google-refresh\index.ts"
if (-not (Test-Path -LiteralPath $functionEntry)) {
  throw "No se encontró $functionEntry."
}

Push-Location $repoRoot
$resolvedSecret = ""
try {
  Write-Host "Verificando sesión de Supabase CLI para el proyecto $ProjectRef..."
  $hasAccess = Test-SupabaseAccess $ProjectRef
  if (-not $hasAccess -and -not [string]::IsNullOrEmpty($env:SUPABASE_ACCESS_TOKEN)) {
    Write-Host "El SUPABASE_ACCESS_TOKEN de esta sesión fue rechazado; probando la sesión guardada en Windows..." -ForegroundColor Yellow
    Remove-Item Env:\SUPABASE_ACCESS_TOKEN -ErrorAction SilentlyContinue
    $hasAccess = Test-SupabaseAccess $ProjectRef
  }

  if (-not $hasAccess) {
    $userToken = [Environment]::GetEnvironmentVariable("SUPABASE_ACCESS_TOKEN", "User")
    if (-not [string]::IsNullOrEmpty($userToken)) {
      [Environment]::SetEnvironmentVariable("SUPABASE_ACCESS_TOKEN", $null, "User")
      Remove-Item Env:\SUPABASE_ACCESS_TOKEN -ErrorAction SilentlyContinue
      Write-Host "Se eliminó el SUPABASE_ACCESS_TOKEN vencido/inválido de tus variables de usuario para que 'supabase login' tenga efecto." -ForegroundColor Yellow
    }
    Write-Host "Iniciando 'supabase login' en tu navegador..." -ForegroundColor Yellow
    $loginExit = Invoke-SupabaseInteractive @("login")
    if ($loginExit -ne 0) {
      throw "No se pudo completar 'supabase login' (código $loginExit)."
    }
    if (-not (Test-SupabaseAccess $ProjectRef)) {
      throw "La sesión de Supabase CLI no tiene acceso al proyecto $ProjectRef. Inicia sesión con la cuenta dueña del proyecto West-app."
    }
  }
  Write-Host "Sesión de Supabase CLI válida." -ForegroundColor DarkGray

  $existingSecretNames = Get-ExistingSecretNames $ProjectRef
  $hasClientId = $existingSecretNames -contains "GOOGLE_CLIENT_ID"
  $hasClientSecret = $existingSecretNames -contains "GOOGLE_CLIENT_SECRET"

  $usedStagingFile = $false
  if (-not [string]::IsNullOrWhiteSpace($ClientSecret)) {
    $resolvedSecret = $ClientSecret.Trim()
  } elseif (Test-Path -LiteralPath $stagingSecretPath) {
    $staged = [IO.File]::ReadAllText($stagingSecretPath, [Text.UTF8Encoding]::new($false)).Trim()
    if (-not [string]::IsNullOrWhiteSpace($staged)) {
      $resolvedSecret = $staged
      $usedStagingFile = $true
    }
  }

  if ([string]::IsNullOrWhiteSpace($resolvedSecret) -and -not ($hasClientId -and $hasClientSecret)) {
    $resolvedSecret = Read-GoogleClientSecret
    if ([string]::IsNullOrWhiteSpace($resolvedSecret)) {
      throw "Se requiere GOOGLE_CLIENT_SECRET para configurar west-google-refresh en Supabase."
    }
  }

  if (-not [string]::IsNullOrWhiteSpace($resolvedSecret)) {
    if (-not $SkipGoogleCheck) {
      Write-Host "Comprobando el Client Secret con Google..."
      $check = Test-GoogleClientSecret -Id $ClientId -Secret $resolvedSecret
      switch ($check) {
        "ok" { Write-Host "Google acepta el par Client ID / Client Secret." -ForegroundColor DarkGray }
        "invalid" { throw "Google rechazó el Client Secret (invalid_client). Copia de nuevo el secreto del cliente $ClientId en Google Cloud Console." }
        default { Write-Host "Aviso: no se pudo confirmar el secreto con Google ($check); se continúa." -ForegroundColor Yellow }
      }
    }
    Write-Host "Configurando secretos OAuth en Supabase..."
    $setRes = Invoke-SupabaseCapture @("secrets", "set", "--project-ref", $ProjectRef, "GOOGLE_CLIENT_ID=$ClientId", "GOOGLE_CLIENT_SECRET=$resolvedSecret")
    $resolvedSecret = ""
    if ($setRes.ExitCode -ne 0) {
      throw "No se pudieron guardar los secretos en Supabase (código $($setRes.ExitCode)). $($setRes.Error)"
    }
    $after = Get-ExistingSecretNames $ProjectRef
    if (-not (($after -contains "GOOGLE_CLIENT_ID") -and ($after -contains "GOOGLE_CLIENT_SECRET"))) {
      throw "Supabase no muestra GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET tras guardarlos."
    }
    Write-Host "Secretos GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET guardados en Supabase." -ForegroundColor DarkGray
    if ($usedStagingFile -and (Test-Path -LiteralPath $stagingSecretPath)) {
      Remove-Item -LiteralPath $stagingSecretPath -Force -ErrorAction SilentlyContinue
      Write-Host "Archivo temporal local del secreto eliminado." -ForegroundColor DarkGray
    }
  } else {
    Write-Host "Los secretos GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET ya están configurados en Supabase."
  }

  Write-Host "Desplegando Edge Function west-google-refresh (empaquetado en servidor, sin Docker)..."
  $deployArgs = @("functions", "deploy", "west-google-refresh", "--project-ref", $ProjectRef, "--no-verify-jwt", "--use-api")
  $deployExit = Invoke-SupabaseInteractive $deployArgs
  if ($deployExit -ne 0) {
    throw "Falló el despliegue de west-google-refresh (código $deployExit)."
  }

  Test-LiveRefreshFunction -Ref $ProjectRef
  Write-Host "Edge Function west-google-refresh desplegada y configurada correctamente." -ForegroundColor Green
} finally {
  $resolvedSecret = ""
  $ClientSecret = ""
  Pop-Location
}
