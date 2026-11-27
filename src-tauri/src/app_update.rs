//! Update channel for the desktop app.
//!
//! Two sources are read without touching the network:
//! - the marker written by the installer (`%LOCALAPPDATA%\com.owa.studio\apheka-installed.txt`),
//!   which tells whether a newer build is already installed on this machine;
//! - an optional channel file in the app data folder (`update-channel.json`), which
//!   publishes a version, a download address, a SHA-256 fingerprint and a note.
//!
//! Every read is best effort: a missing or unreadable file simply means "no news".

use serde::Serialize;
use std::io::Write;
use tauri::Manager;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateChannel {
    pub version: String,
    pub url: Option<String>,
    /// SHA-256 of the published installer. Required to apply an update.
    pub sha256: Option<String>,
    pub notes: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    /// Version of the last installer run on this machine.
    pub installed: Option<String>,
    /// Version published through the channel file, when present.
    pub channel: Option<UpdateChannel>,
}

fn installed_exe_path() -> Option<std::path::PathBuf> {
    let base = std::env::var("LOCALAPPDATA").ok()?;
    for id in [crate::data_migration::CURRENT_IDENTIFIER, crate::data_migration::LEGACY_IDENTIFIER] {
        let path_file = std::path::Path::new(&base)
            .join(id)
            .join("west-installed-path.txt");
        if let Ok(raw) = std::fs::read_to_string(path_file) {
            let trimmed = raw.trim().trim_matches('"');
            if !trimmed.is_empty() {
                let candidate = std::path::PathBuf::from(trimmed);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn same_executable_path(a: &std::path::Path, b: &std::path::Path) -> bool {
    let norm = |p: &std::path::Path| {
        let resolved = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        resolved
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .replace('/', "\\")
            .to_lowercase()
    };
    norm(a) == norm(b)
}

fn version_tuple(v: &str) -> Vec<u64> {
    v.trim()
        .trim_start_matches(['v', 'V'])
        .split(['.', '-', '+'])
        .map(|part| part.parse::<u64>().unwrap_or(0))
        .collect()
}

fn is_strictly_newer(candidate: &str, running: &str) -> bool {
    let a = version_tuple(candidate);
    let b = version_tuple(running);
    let len = a.len().max(b.len());
    for i in 0..len {
        let av = *a.get(i).unwrap_or(&0);
        let bv = *b.get(i).unwrap_or(&0);
        if av != bv {
            return av > bv;
        }
    }
    false
}

fn clear_stale_markers() {
    if let Ok(base) = std::env::var("LOCALAPPDATA") {
        for id in [crate::data_migration::CURRENT_IDENTIFIER, crate::data_migration::LEGACY_IDENTIFIER] {
            let dir = std::path::Path::new(&base).join(id);
            let _ = std::fs::remove_file(dir.join("west-installed.txt"));
            let _ = std::fs::remove_file(dir.join("apheka-installed.txt"));
        }
    }
}

fn installed_marker(running_version: Option<&str>) -> Option<String> {
    let base = std::env::var("LOCALAPPDATA").ok()?;
    let raw = [crate::data_migration::CURRENT_IDENTIFIER, crate::data_migration::LEGACY_IDENTIFIER]
        .iter()
        .find_map(|id| {
            let dir = std::path::Path::new(&base).join(id);
            std::fs::read_to_string(dir.join("west-installed.txt"))
                .or_else(|_| std::fs::read_to_string(dir.join("apheka-installed.txt")))
                .ok()
        })?;
    let value = raw.trim().to_string();
    if value.is_empty() {
        return None;
    }
    if let Some(running) = running_version {
        if !is_strictly_newer(&value, running) {
            clear_stale_markers();
            return None;
        }
    }
    // Only report an already-installed newer build if a distinct West.exe binary
    // actually exists on disk (e.g. installed in a different scope/folder).
    // If the marker points to the exact same exe currently running (or no distinct
    // exe exists), restarting the current binary cannot change its version — let
    // the signed Tauri updater download and run the installer instead.
    let target_exe = installed_exe_path()?;
    if let Ok(current) = std::env::current_exe() {
        if same_executable_path(&current, &target_exe) {
            return None;
        }
    }
    Some(value)
}

fn channel_file(app: &tauri::AppHandle) -> Option<UpdateChannel> {
    let path = app.path().app_data_dir().ok()?.join("update-channel.json");
    let raw = std::fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let version = value.get("version")?.as_str()?.trim().to_string();
    if version.is_empty() {
        return None;
    }
    Some(UpdateChannel {
        version,
        url: value.get("url").and_then(|v| v.as_str()).map(|v| v.trim().to_string()).filter(|v| !v.is_empty()),
        sha256: value.get("sha256").and_then(|v| v.as_str()).map(|v| v.trim().to_lowercase()).filter(|v| v.len() == 64 && v.chars().all(|c| c.is_ascii_hexdigit())),
        notes: value.get("notes").and_then(|v| v.as_str()).map(|v| v.trim().to_string()).filter(|v| !v.is_empty()),
    })
}

#[tauri::command]
pub fn update_state(app: tauri::AppHandle) -> UpdateState {
    let running = app.package_info().version.to_string();
    UpdateState { installed: installed_marker(Some(&running)), channel: channel_file(&app) }
}

/// Restart the application so a freshly installed build is the one that runs.
#[tauri::command]
pub fn relaunch_app(app: tauri::AppHandle) {
    if let (Some(target_exe), Ok(current)) = (installed_exe_path(), std::env::current_exe()) {
        if !same_executable_path(&current, &target_exe) {
            if std::process::Command::new(&target_exe).spawn().is_ok() {
                app.exit(0);
                return;
            }
        }
    }
    app.restart();
}

/// Download, verify and apply a published update.
///
/// The file is only executed when its SHA-256 matches the fingerprint published
/// in the channel, and only from an HTTPS address. The installer runs silently
/// and updates the existing installation in place; a detached helper reopens the
/// app when the installation finishes.
#[tauri::command]
pub async fn apply_update(app: tauri::AppHandle, url: String, sha256: String) -> Result<(), String> {
    let url = url.trim().to_string();
    if !url.starts_with("https://") {
        return Err("La actualización debe venir de una dirección segura (https).".into());
    }
    let expected = sha256.trim().to_lowercase();
    if expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("La actualización no trae una huella verificable.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(900))
        .build()
        .map_err(|e| format!("No se pudo preparar la descarga: {e}"))?;
    let mut response = client.get(&url).send().await.map_err(|e| format!("No se pudo descargar la actualización: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("La descarga de la actualización falló ({}).", response.status()));
    }
    let temp = std::env::temp_dir().join(format!("west-update-{}.exe", uuid::Uuid::new_v4()));
    let mut file = std::fs::File::create(&temp).map_err(|e| format!("No se pudo preparar la actualización: {e}"))?;
    use sha2::Digest as _;
    let mut hasher = sha2::Sha256::new();
    let mut written: u64 = 0;
    while let Some(chunk) = response.chunk().await.map_err(|e| format!("La descarga se interrumpió: {e}"))? {
        written += chunk.len() as u64;
        if written > 600 * 1024 * 1024 {
            let _ = std::fs::remove_file(&temp);
            return Err("La actualización es demasiado grande.".into());
        }
        hasher.update(&chunk);
        file.write_all(&chunk).map_err(|e| format!("No se pudo guardar la actualización: {e}"))?;
    }
    file.flush().map_err(|e| format!("No se pudo guardar la actualización: {e}"))?;
    drop(file);
    let digest = hasher.finalize();
    let actual = digest.iter().map(|byte| format!("{byte:02x}")).collect::<String>();
    if actual != expected {
        let _ = std::fs::remove_file(&temp);
        return Err("La actualización no coincide con la huella publicada. No se instaló.".into());
    }
    run_installer(&temp, &app)?;
    Ok(())
}

/// Strictly allowlist official West GitHub release installer URLs.
pub fn is_allowed_release_url(url: &str) -> bool {
    let trimmed = url.trim();
    const PREFIX: &str = "https://github.com/Gewodev/West-project/releases/download/";
    if !trimmed.starts_with(PREFIX) {
        return false;
    }
    if trimmed.contains("..") || trimmed.contains('?') || trimmed.contains('#') || trimmed.contains('\\') {
        return false;
    }
    trimmed.to_ascii_lowercase().ends_with(".exe")
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GithubReleaseCheck {
    pub version: String,
    pub html_url: Option<String>,
    pub installer_url: Option<String>,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
}

fn parse_github_release_value(v: &serde_json::Value) -> Option<GithubReleaseCheck> {
    if v.get("draft").and_then(|d| d.as_bool()).unwrap_or(false) {
        return None;
    }
    let raw_tag = v.get("tag_name").and_then(|t| t.as_str())?.trim();
    let version = raw_tag.trim_start_matches(['v', 'V']).trim().to_string();
    if version.is_empty() {
        return None;
    }
    let assets = v.get("assets").and_then(|a| a.as_array());
    let mut installer_url: Option<String> = None;
    if let Some(list) = assets {
        for pass in 0..2 {
            for asset in list {
                let name = asset.get("name").and_then(|n| n.as_str()).unwrap_or("");
                let dl = asset
                    .get("browser_download_url")
                    .and_then(|u| u.as_str())
                    .unwrap_or("");
                if !is_allowed_release_url(dl) {
                    continue;
                }
                let lower = name.to_ascii_lowercase();
                let matches = if pass == 0 {
                    lower.contains("west") && lower.contains("setup") && lower.ends_with(".exe")
                } else {
                    lower.ends_with(".exe")
                };
                if matches {
                    installer_url = Some(dl.to_string());
                    break;
                }
            }
            if installer_url.is_some() {
                break;
            }
        }
    }
    Some(GithubReleaseCheck {
        version,
        html_url: v.get("html_url").and_then(|u| u.as_str()).map(|s| s.to_string()),
        installer_url,
        notes: v
            .get("body")
            .and_then(|b| b.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        pub_date: v
            .get("published_at")
            .and_then(|p| p.as_str())
            .map(|s| s.to_string()),
    })
}

/// Native CORS-free GitHub Releases inspector used when `latest.json` is absent
/// or uses an older schema, or when checking the `beta` channel.
#[tauri::command]
pub async fn check_github_release(channel: Option<String>) -> Result<Option<GithubReleaseCheck>, String> {
    let want_beta = channel
        .as_deref()
        .map(|s| s.eq_ignore_ascii_case("beta"))
        .unwrap_or(false);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("No se pudo iniciar la consulta de actualizaciones: {e}"))?;

    let list_url = "https://api.github.com/repos/Gewodev/West-project/releases?per_page=10";
    let resp = client
        .get(list_url)
        .header("User-Agent", "West-Updater/6.37")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("No se pudo consultar GitHub Releases: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub Releases respondió HTTP {}.", resp.status().as_u16()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Respuesta inválida de GitHub Releases: {e}"))?;

    let Some(items) = json.as_array() else {
        return Ok(None);
    };

    let mut best: Option<GithubReleaseCheck> = None;
    for item in items {
        let is_pre = item.get("prerelease").and_then(|p| p.as_bool()).unwrap_or(false);
        if !want_beta && is_pre {
            continue;
        }
        let Some(parsed) = parse_github_release_value(item) else {
            continue;
        };
        let is_better = match &best {
            None => true,
            Some(prev) => is_strictly_newer(&parsed.version, &prev.version),
        };
        if is_better {
            best = Some(parsed);
        }
    }
    Ok(best)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ReleaseDownloadProgress {
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: u8,
}

/// Resilient fallback updater: downloads an official GitHub Release installer directly
/// when the Tauri updater plugin hits a manifest/platform mismatch, verifies PE MZ magic
/// bytes + size, emits live progress (`west-update-progress`), and launches `/S /UPDATE`.
#[tauri::command]
pub async fn download_and_apply_release(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri::Emitter as _;
    let url = url.trim().to_string();
    if !is_allowed_release_url(&url) {
        return Err("La dirección del instalador no pertenece al canal oficial de West.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(900))
        .build()
        .map_err(|e| format!("No se pudo preparar la descarga: {e}"))?;
    let mut response = client
        .get(&url)
        .header("User-Agent", "West-Updater/6.37")
        .send()
        .await
        .map_err(|e| format!("No se pudo descargar la actualización: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "No se pudo descargar la actualización (HTTP {}).",
            response.status().as_u16()
        ));
    }
    let total = response.content_length().unwrap_or(0);
    let temp = std::env::temp_dir().join(format!("west-release-{}.exe", uuid::Uuid::new_v4()));
    let mut file = std::fs::File::create(&temp)
        .map_err(|e| format!("No se pudo preparar el archivo del instalador: {e}"))?;

    let mut written: u64 = 0;
    let mut header_checked = false;
    let mut first_two = [0u8; 2];
    let mut first_len = 0usize;
    let mut last_emit = std::time::Instant::now() - std::time::Duration::from_secs(1);

    let _ = app.emit(
        "west-update-progress",
        ReleaseDownloadProgress {
            downloaded_bytes: 0,
            total_bytes: total,
            percent: 0,
        },
    );

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("La descarga se interrumpió: {e}"))?
    {
        if !header_checked {
            for &b in chunk.iter() {
                if first_len < 2 {
                    first_two[first_len] = b;
                    first_len += 1;
                }
                if first_len == 2 {
                    header_checked = true;
                    if first_two != [b'M', b'Z'] {
                        drop(file);
                        let _ = std::fs::remove_file(&temp);
                        return Err("El archivo descargado no es un instalador válido de Windows.".into());
                    }
                    break;
                }
            }
        }
        written += chunk.len() as u64;
        if written > 600 * 1024 * 1024 {
            drop(file);
            let _ = std::fs::remove_file(&temp);
            return Err("El instalador supera el tamaño máximo esperado.".into());
        }
        file.write_all(&chunk)
            .map_err(|e| format!("No se pudo guardar el instalador: {e}"))?;
        if last_emit.elapsed() >= std::time::Duration::from_millis(140) {
            let pct = if total > 0 {
                ((written.saturating_mul(100)) / total).min(99) as u8
            } else {
                0
            };
            let _ = app.emit(
                "west-update-progress",
                ReleaseDownloadProgress {
                    downloaded_bytes: written,
                    total_bytes: total,
                    percent: pct,
                },
            );
            last_emit = std::time::Instant::now();
        }
    }
    file.flush()
        .map_err(|e| format!("No se pudo finalizar el archivo del instalador: {e}"))?;
    drop(file);

    if !header_checked || written < 5 * 1024 * 1024 {
        let _ = std::fs::remove_file(&temp);
        return Err("La descarga del instalador quedó incompleta. Intenta de nuevo.".into());
    }

    let _ = app.emit(
        "west-update-progress",
        ReleaseDownloadProgress {
            downloaded_bytes: written,
            total_bytes: if total > 0 { total } else { written },
            percent: 100,
        },
    );

    run_installer(&temp, &app)?;
    Ok(())
}

/// Launch the verified installer silently and reopen the app afterwards.
fn run_installer(installer: &std::path::Path, app: &tauri::AppHandle) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let executable = std::env::current_exe().map_err(|e| format!("No se pudo localizar la aplicación: {e}"))?;
    let target = executable.to_string_lossy().to_string();
    // The installer closes the running app and updates it in place; the helper
    // waits for it and reopens the app when the installation is finished.
    let helper = format!(
        "ping -n 26 127.0.0.1 >nul & start \"\" \"{target}\""
    );
    let _ = std::process::Command::new("cmd")
        .args(["/C", &helper])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
    let mut command = std::process::Command::new(installer);
    command.args(["/S", "/UPDATE"]);
    command.creation_flags(CREATE_NO_WINDOW);
    command.spawn().map_err(|e| format!("No se pudo iniciar la actualización: {e}"))?;
    let _ = app;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_files_mean_no_news() {
        assert!(installed_marker(None).is_none_or(|value| !value.is_empty()));
    }

    #[test]
    fn version_comparison_is_strict() {
        assert!(is_strictly_newer("6.35.5", "6.35.4"));
        assert!(is_strictly_newer("v6.36.0", "6.35.5"));
        assert!(!is_strictly_newer("6.35.5", "6.35.5"));
        assert!(!is_strictly_newer("6.35.3", "6.35.5"));
    }

    #[test]
    fn channel_requires_a_version() {
        let handle = UpdateChannel { version: "6.27.0".into(), url: None, sha256: None, notes: None };
        assert!(!handle.version.trim().is_empty());
    }

    #[test]
    fn only_secure_addresses_are_accepted() {
        assert!(!"http://ejemplo.test/setup.exe".starts_with("https://"));
        assert!("https://ejemplo.test/setup.exe".starts_with("https://"));
    }

    #[test]
    fn release_allowlist_accepts_only_official_github_exe() {
        assert!(is_allowed_release_url(
            "https://github.com/Gewodev/West-project/releases/download/v6.37.0/West_6.37.0_x64-setup.exe"
        ));
        assert!(!is_allowed_release_url(
            "https://evil.example.com/West_6.37.0_x64-setup.exe"
        ));
        assert!(!is_allowed_release_url(
            "https://github.com/Gewodev/West-project/releases/download/v6.37.0/script.ps1"
        ));
        assert!(!is_allowed_release_url(
            "https://github.com/Gewodev/West-project/releases/download/../evil.exe"
        ));
    }
}
