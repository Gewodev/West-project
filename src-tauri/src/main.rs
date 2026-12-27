#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod local_asr;
mod class_asr;
mod native_notifications;
mod charvis_stream;
mod music_network;
mod jev;
mod charvis;
mod charvis_web;
mod charvis_artifacts;
mod charvis_vault;
mod media_source;
mod playlist_import;
mod youtube_identity;
mod youtube_stream;


mod external_open;
mod workspace_pointer;
mod floating_timer;
mod media_controls;
mod app_update;
mod asr_setup;
mod rendering;
mod release_notice;
mod mcp;
mod catalog_download;
mod windows_identity;
mod data_migration;
mod west_ai;
mod storage_audit;
use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager};
mod youtube_account;
mod spotify_account;
mod system_media;
use tauri_plugin_shell::ShellExt;
use reqwest;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// CREATE_NO_WINDOW: sin esta flag, cada binario de consola (yt-dlp, where) abre
/// una ventana de terminal visible en la build de producción (windows_subsystem).
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Destroy only the retired video window, including a restored legacy instance.
#[tauri::command]
fn retire_legacy_media_windows(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("youtube-player") {
        window.destroy().map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    { cmd.creation_flags(CREATE_NO_WINDOW) }
    #[cfg(not(windows))]
    { cmd }
}

struct DownloadState {
    active: Mutex<HashMap<String, std::process::Child>>,
    path: Mutex<String>,
}

fn stop_download_child(child: &mut std::process::Child) {
    if matches!(child.try_wait(),Ok(Some(_))) {return;}
    #[cfg(windows)]
    { let process_id=child.id().to_string();let _=quiet(Command::new("taskkill").args(["/PID", &process_id, "/T", "/F"])).status(); }
    let _=child.kill();let _=child.wait();
}

fn resolve_binary(app: &tauri::AppHandle, name: &str) -> Result<std::path::PathBuf, String> {
    let triple = "x86_64-pc-windows-msvc";
    let candidates = [
        // An explicitly repaired managed tool takes precedence over the bundled copy.
        app.path().app_data_dir().ok().map(|r|r.join("bin")).unwrap_or_default(),
        app.path().resource_dir().ok().map(|r|r.join("bin")).unwrap_or_default(),
        // Never execute binaries from the developer checkout in an installed release.
        if cfg!(debug_assertions) {std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("bin")} else {std::path::PathBuf::new()},
    ];
    for dir in &candidates {
        if dir.as_os_str().is_empty() { continue; }
        let with_triple = dir.join(format!("{name}-{triple}.exe"));
        let without_triple = dir.join(format!("{name}.exe"));
        if without_triple.is_file() { return Ok(without_triple); }
        if with_triple.is_file() { return Ok(with_triple); }
    }
    // PATH del sistema: el usuario puede tener yt-dlp/ffmpeg ya instalados
    // (winget, scoop, chocolatey, Python Scripts…) — no duplicar descargas.
    // Solo carpetas absolutas: nunca un ejecutable de la carpeta actual.
    let path_list = std::env::var_os("PATH").unwrap_or_default();
    for dir in std::env::split_paths(&path_list).filter(|dir| dir.is_absolute()) {
        let found = dir.join(format!("{name}.exe"));
        if found.is_file() { return Ok(found); }
    }
    Err(format!(
        "{} no encontrado (Windows Defender pudo eliminarlo). Buscado en {:?}, {:?}, {:?} y PATH.",
        name, candidates[0], candidates[1], candidates[2],
    ))
}

struct PartialDownload(std::path::PathBuf);
impl Drop for PartialDownload {fn drop(&mut self){let _=std::fs::remove_file(&self.0);}}

static YTDLP_INSTALL_LOCK:tokio::sync::Mutex<()>=tokio::sync::Mutex::const_new(());

/// Explicit repair only; never install/download tools on app startup.
#[tauri::command]
async fn download_yt_dlp(app_handle: tauri::AppHandle) -> Result<String, String> {
    let _install_guard=YTDLP_INSTALL_LOCK.lock().await;
    // Si ya hay un yt-dlp funcional (app, bundle o PATH del sistema), no re-descargar
    if let Ok(bin) = resolve_binary(&app_handle, "yt-dlp") {
        if let Ok(out) = quiet(Command::new(&bin).args(["--version"])).output() {
            if out.status.success() {
                let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
                return Ok(format!("yt-dlp ya estaba instalado en {}. Versión: {}", bin.display(), version));
            }
        }
    }

    let app_data = app_handle.path().app_data_dir().map_err(|e| e.to_string())?;
    let bin_dir = app_data.join("bin");
    std::fs::create_dir_all(&bin_dir).map_err(|e| format!("No se pudo crear directorio bin: {e}"))?;

    let dest = bin_dir.join("yt-dlp.exe");

    // Get latest release URL from GitHub
    let client = reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(10)).timeout(std::time::Duration::from_secs(180)).build().map_err(|e|e.to_string())?;
    let release = client
        .get("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest")
        .header("User-Agent", "West")
        .send()
        .await
        .map_err(|e| format!("Error consultando release de yt-dlp: {e}"))?
        .error_for_status().map_err(|e|e.to_string())?
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Error parseando release: {e}"))?;

    let assets = release["assets"].as_array().ok_or("No assets in release")?;
    let asset = assets
        .iter()
        .find(|a| a["name"].as_str()==Some("yt-dlp.exe"))
        .ok_or("No yt-dlp.exe asset found")?;

    let download_url = asset["browser_download_url"].as_str().ok_or("No download URL")?;

    let mut resp = client
        .get(download_url)
        .header("User-Agent", "West")
        .send()
        .await
        .map_err(|e| format!("Error descargando yt-dlp: {e}"))?
        .error_for_status().map_err(|e|e.to_string())?;

    let temporary=bin_dir.join(format!("yt-dlp-{}.partial.exe",uuid::Uuid::new_v4()));
    let _cleanup=PartialDownload(temporary.clone());
    let mut downloaded_bytes=0usize;
    let mut file = std::fs::File::create(&temporary).map_err(|e| format!("No se pudo crear archivo: {e}"))?;
    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Error en chunk: {e}"))? {
        downloaded_bytes+=chunk.len();if downloaded_bytes>100_000_000 {return Err("La descarga supera el tamaño permitido".into());}
        std::io::Write::write_all(&mut file, &chunk).map_err(|e| format!("Error escribiendo: {e}"))?;
    }

    file.sync_all().map_err(|e|e.to_string())?;drop(file);
    // GitHub publishes the fingerprint of every asset: compare it before running the file.
    if let Some(expected) = asset["digest"].as_str().and_then(|digest| digest.strip_prefix("sha256:")) {
        use sha2::Digest as _;
        let bytes = std::fs::read(&temporary).map_err(|e| e.to_string())?;
        let actual: String = sha2::Sha256::digest(&bytes).iter().map(|byte| format!("{byte:02x}")).collect();
        if !actual.eq_ignore_ascii_case(expected) { return Err("yt-dlp no coincide con la huella publicada. No se instaló.".into()); }
    }
    // Verify the complete file before replacing the managed executable.
    let output = quiet(Command::new(&temporary).args(["--version"])).output().map_err(|e| format!("Error ejecutando yt-dlp: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let _ = std::fs::remove_file(&temporary);
        return Err(format!("yt-dlp descargado no funciona: {stderr}"));
    }

    std::fs::rename(&temporary,&dest).map_err(|e|e.to_string())?;
    let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
    Ok(format!("yt-dlp instalado en {}. Versión: {}", dest.display(), version))
}

fn decode_cp1252_byte(b: u8) -> char {
    match b {
        0x80 => '\u{20AC}',
        0x82 => '\u{201A}',
        0x83 => '\u{0192}',
        0x84 => '\u{201E}',
        0x85 => '\u{2026}',
        0x86 => '\u{2020}',
        0x87 => '\u{2021}',
        0x88 => '\u{02C6}',
        0x89 => '\u{2030}',
        0x8A => '\u{0160}',
        0x8B => '\u{2039}',
        0x8C => '\u{0152}',
        0x8E => '\u{017D}',
        0x91 => '\u{2018}',
        0x92 => '\u{2019}',
        0x93 => '\u{201C}',
        0x94 => '\u{201D}',
        0x95 => '\u{2022}',
        0x96 => '\u{2013}',
        0x97 => '\u{2014}',
        0x98 => '\u{02DC}',
        0x99 => '\u{2122}',
        0x9A => '\u{0161}',
        0x9B => '\u{203A}',
        0x9C => '\u{0153}',
        0x9E => '\u{017E}',
        0x9F => '\u{0178}',
        0x81 | 0x8D | 0x8F | 0x90 | 0x9D => ' ',
        other => char::from(other),
    }
}

fn decode_process_bytes(bytes: &[u8]) -> String {
    let raw = match std::str::from_utf8(bytes) {
        Ok(valid) => valid.to_string(),
        Err(_) => bytes
            .iter()
            .map(|&b| if b < 0x80 { char::from(b) } else { decode_cp1252_byte(b) })
            .collect(),
    };
    raw.replace('\u{FFFD}', "")
}

fn sanitize_published_filename(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch == '\u{FFFD}' || ch.is_control() {
            continue;
        }
        let mapped = match ch {
            '？' | '＂' | '＊' | '＜' | '＞' => continue,
            '：' | '｜' | '／' => '-',
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => ' ',
            other => other,
        };
        cleaned.push(mapped);
    }
    let collapsed: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c: char| c == ' ' || c == '.');
    if trimmed.is_empty() {
        "audio".to_string()
    } else {
        trimmed.to_string()
    }
}

fn youtube_source(url:&str)->Result<(),String>{let url=reqwest::Url::parse(url).map_err(|_|"Enlace de música no válido")?;if url.scheme()!="https"||!url.username().is_empty()||url.password().is_some()||!matches!(url.host_str(),Some("youtube.com"|"www.youtube.com"|"music.youtube.com"|"m.youtube.com"|"youtu.be")){return Err("Usa un enlace HTTPS de YouTube o YouTube Music".into());}Ok(())}
fn run_ytdlp(app:&tauri::AppHandle,args:&[&str],proxy:Option<&str>)->Result<String,String>{let bin=resolve_binary(app,"yt-dlp")?;let mut cmd=Command::new(&bin);cmd.env("PYTHONUTF8","1").env("PYTHONIOENCODING","utf-8").args(["--ignore-config","--no-cache-dir","--no-update","--encoding","utf-8","--socket-timeout","15","--retries","1","--extractor-retries","1","--playlist-end","200"]);if let Some(proxy)=proxy{cmd.args(["--proxy",proxy]);}let output=quiet(cmd.args(args)).output().map_err(|_|"No se pudo iniciar la herramienta de audio")?;if !output.status.success(){return Err("No se pudo consultar ese enlace. Revisa la conexión y la disponibilidad del audio.".into());}let stdout=decode_process_bytes(&output.stdout).trim().to_string();if stdout.is_empty(){return Err("El enlace no devolvió audio disponible".into());}Ok(stdout)}
fn is_direct_playable_stream(line: &str) -> bool {
    (line.starts_with("https://") || line.starts_with("http://"))
        && !line.contains(".m3u8")
        && !line.contains("manifest.googlevideo.com")
        && !line.contains("c=IOS")
}
fn extract_youtube_stream(app: &tauri::AppHandle, value: &str, proxy: Option<&str>, quality: &str) -> Result<String, String> {
    let selector = match quality.trim().to_ascii_lowercase().as_str() {
        "saver" => "worstaudio[abr>=48][protocol^=http]/bestaudio[abr<=96][protocol^=http]/bestaudio[protocol^=http]/best[protocol^=http]",
        "balanced" => "bestaudio[ext=m4a][protocol^=http]/bestaudio[ext=webm][protocol^=http]/bestaudio[protocol^=http]/best[protocol^=http]",
        _ => "bestaudio[acodec^=opus][protocol^=http]/bestaudio[ext=webm][protocol^=http]/bestaudio[ext=m4a][protocol^=http]/bestaudio[protocol^=http]/best[protocol^=http]",
    };
    let attempts: [&[&str]; 2] = [
        &["--extractor-args", "youtube:player_client=android_vr,visionos", "-f", selector, "-g", "--no-playlist", "--no-warnings", "--", value],
        &["-f", selector, "-g", "--no-playlist", "--no-warnings", "--", value],
    ];
    let mut last_err = String::from("No se pudo obtener el flujo de audio.");
    for args in attempts {
        match run_ytdlp(app, args, proxy) {
            Ok(out) => {
                if let Some(url) = out.lines().map(str::trim).find(|line| is_direct_playable_stream(line)) {
                    return Ok(url.to_string());
                }
            }
            Err(err) => { last_err = err; }
        }
    }
    Err(last_err)
}
async fn media_query_with_quality(app:tauri::AppHandle,value:String,kind:&'static str,mode:Option<String>,proxy:Option<String>,quality:String)->Result<String,String>{if kind=="stream"{youtube_source(&value)?;}else if kind!="search"{media_source::validate(&value)?;}let proxy=music_network::proxy_value(mode.as_deref(),proxy.as_deref())?;static SLOTS:std::sync::OnceLock<std::sync::Arc<tokio::sync::Semaphore>>=std::sync::OnceLock::new();let permit=SLOTS.get_or_init(||std::sync::Arc::new(tokio::sync::Semaphore::new(2))).clone().acquire_owned().await.map_err(|_|"Consulta de audio cerrada")?;tauri::async_runtime::spawn_blocking(move||{let _permit=permit;match kind{"stream"=>extract_youtube_stream(&app,&value,proxy.as_deref(),&quality),"search"=>{let search=format!("ytsearch10:{}",value.chars().take(200).collect::<String>());run_ytdlp(&app,&["-J","--flat-playlist","--no-warnings",&search],proxy.as_deref())},_=>run_ytdlp(&app,&["-J","--flat-playlist","--no-warnings","--",&value],proxy.as_deref())}}).await.map_err(|_|"No se pudo completar la consulta de audio")?}
async fn media_query(app:tauri::AppHandle,value:String,kind:&'static str,mode:Option<String>,proxy:Option<String>)->Result<String,String>{media_query_with_quality(app,value,kind,mode,proxy,"max".into()).await}
#[tauri::command]
async fn stream_youtube_audio_info(app_handle:tauri::AppHandle,url:String,proxy_mode:Option<String>,proxy_url:Option<String>,force_refresh:Option<bool>,quality:Option<String>)->Result<youtube_stream::AudioStreamInfo,String>{
    youtube_source(&url)?;
    static INFO_CACHE: std::sync::OnceLock<Mutex<HashMap<String, (std::time::Instant, youtube_stream::AudioStreamInfo)>>> = std::sync::OnceLock::new();
    let q = quality.as_deref().unwrap_or("max");
    let cache_key = format!("{}|{}|{}|{}", url, proxy_mode.as_deref().unwrap_or(""), proxy_url.as_deref().unwrap_or(""), q);
    let bypass = force_refresh.unwrap_or(false);
    if !bypass {
        if let Ok(guard) = INFO_CACHE.get_or_init(|| Mutex::new(HashMap::new())).lock() {
            if let Some((ts, resolved)) = guard.get(&cache_key) {
                if ts.elapsed() < std::time::Duration::from_secs(1200) && !resolved.url.is_empty() {
                    return Ok(resolved.clone());
                }
            }
        }
    }
    let resolved = match youtube_stream::resolve_audio_stream_info(
        &url,
        proxy_mode.as_deref(),
        proxy_url.as_deref(),
        bypass,
        Some(q),
    ).await {
        Ok(direct) if !direct.url.is_empty() => direct,
        _ => {
            let fallback_url = media_query_with_quality(app_handle, url, "stream", proxy_mode, proxy_url, q.to_string()).await?;
            youtube_stream::AudioStreamInfo {
                url: fallback_url,
                codec: "Directo".into(),
                bitrate_kbps: 0,
                sample_rate_hz: 48_000,
                itag: 0,
                quality_label: "Audio directo".into(),
            }
        }
    };
    if !resolved.url.is_empty() {
        if let Ok(mut guard) = INFO_CACHE.get_or_init(|| Mutex::new(HashMap::new())).lock() {
            if guard.len() > 90 { guard.clear(); }
            guard.insert(cache_key, (std::time::Instant::now(), resolved.clone()));
        }
    }
    Ok(resolved)
}
#[tauri::command]
async fn stream_youtube_audio(app_handle:tauri::AppHandle,url:String,proxy_mode:Option<String>,proxy_url:Option<String>,force_refresh:Option<bool>,quality:Option<String>)->Result<String,String>{
    stream_youtube_audio_info(app_handle,url,proxy_mode,proxy_url,force_refresh,quality).await.map(|info|info.url)
}
#[tauri::command]
async fn read_comparison_audio(window:tauri::WebviewWindow,video_id:String,proxy_mode:Option<String>,proxy_url:Option<String>)->Result<tauri::ipc::Response,String>{
    if window.label()!="main"{return Err("El audio de comparación solo se lee desde la ventana principal".into());}
    youtube_stream::fetch_comparison_audio(&video_id,proxy_mode.as_deref(),proxy_url.as_deref()).await.map(tauri::ipc::Response::new)
}
#[tauri::command]
async fn warm_youtube_stream(proxy_mode: Option<String>, proxy_url: Option<String>) {
    youtube_stream::warm_visitor_session(proxy_mode.as_deref(), proxy_url.as_deref()).await;
}
#[tauri::command]
async fn get_youtube_video_canvas_stream(
    url: String,
    proxy_mode: Option<String>,
    proxy_url: Option<String>,
    quality: Option<String>,
) -> Result<youtube_stream::CanvasVideoStream, String> {
    youtube_source(&url)?;
    youtube_stream::resolve_canvas_video_stream_with_quality(&url, proxy_mode.as_deref(), proxy_url.as_deref(), quality.as_deref()).await
}
#[tauri::command]
async fn get_youtube_metadata(app_handle:tauri::AppHandle,url:String,proxy_mode:Option<String>,proxy_url:Option<String>)->Result<String,String>{media_query(app_handle,url,"metadata",proxy_mode,proxy_url).await}
#[tauri::command]
async fn search_youtube(app_handle:tauri::AppHandle,query:String,proxy_mode:Option<String>,proxy_url:Option<String>)->Result<String,String>{media_query(app_handle,query,"search",proxy_mode,proxy_url).await}
#[tauri::command]
async fn validate_url(app_handle:tauri::AppHandle,url:String,proxy_mode:Option<String>,proxy_url:Option<String>)->Result<String,String>{media_query(app_handle,url,"metadata",proxy_mode,proxy_url).await}

#[tauri::command]
async fn start_download(
    app_handle: tauri::AppHandle,
    url: String,
    download_id: String,
    output_dir: String,
    format: String,
    include_cover: bool,
    audio_quality: String,
    proxy_mode: Option<String>,
    proxy_url: Option<String>,
    video_quality: Option<String>,
) -> Result<(), String> {
    media_source::validate(&url)?;
    let proxy=music_network::proxy_value(proxy_mode.as_deref(),proxy_url.as_deref())?;
    let state = app_handle.state::<DownloadState>();
    let download_path = state.path.lock().map_err(|e| e.to_string())?;
    let out_dir = if output_dir.is_empty() {
        download_path.clone()
    } else {
        output_dir
    };
    drop(download_path);
    if out_dir.contains('\0') {
        return Err("Carpeta de descarga inválida".into());
    }
    let out_path = std::path::PathBuf::from(&out_dir);
    if !out_path.is_absolute()
        || out_path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("La carpeta de descarga debe ser una ruta absoluta segura".into());
    }

    let video = format == "mp4";
    let audio_format = if format == "mp3" { "mp3" } else { "m4a" };
    let height=match video_quality.as_deref(){Some("720")=>"720",Some("best")=>"2160",_=>"1080"};
    let video_selector=format!("bestvideo[ext=mp4][height<=?{height}]+bestaudio[ext=m4a]/best[ext=mp4][height<=?{height}]/best[height<=?{height}]");
    let yt_bin = resolve_binary(&app_handle, "yt-dlp")?;
    let ffmpeg_bin = resolve_binary(&app_handle, "ffmpeg")?;
    let ffmpeg_dir_str = ffmpeg_bin.to_string_lossy().to_string();
    let out_template = "%(title)s.%(ext)s".to_string();
    let workspace=DownloadWorkspace(std::env::temp_dir().join(format!("west-download-{}",uuid::Uuid::new_v4())));
    std::fs::create_dir_all(&workspace.0).map_err(|e|e.to_string())?;
    let work_home=workspace.0.to_string_lossy().to_string();
    let temp_path=format!("temp:{}",workspace.0.join("parts").to_string_lossy());
    std::fs::create_dir_all(&out_dir).map_err(|e|e.to_string())?;

    let receipt_path=std::env::temp_dir().join(format!("west-audio-{}.jsonl",uuid::Uuid::new_v4()));
    let receipt=DownloadReceipt(receipt_path.clone());
    let receipt_file=receipt_path.to_string_lossy().to_string();
    let mut args = vec![
        "--ffmpeg-location",
        &ffmpeg_dir_str,
        "--yes-playlist",
        "--no-ignore-errors",
        "-x",
        "--audio-format",
        audio_format,
        "--audio-quality",
        &audio_quality,
        "--socket-timeout",
        "15",
        "--retries",
        "2",
        "--fragment-retries",
        "2",
        "--extractor-retries",
        "1",
        "--concurrent-fragments",
        "1",
        "--postprocessor-args",
        "ffmpeg:-threads 2",
        "--no-warnings",
        "--windows-filenames",
        "--newline",
        "--replace-in-metadata",
        "title",
        r" \(Official.*\)",
        "",
        "--replace-in-metadata",
        "title",
        r" \[Official.*\]",
        "",
        "--replace-in-metadata",
        "title",
        r" \(.*Video\)",
        "",
        "--replace-in-metadata",
        "title",
        r" \(.*Audio\)",
        "",
        "--replace-in-metadata",
        "title",
        r" \(.*Lyrics\)",
        "",
        "--replace-in-metadata",
        "title",
        r" \(.*Remaster.*\)",
        "",
        "--paths",
        &work_home,
        "--paths",
        &temp_path,
        "--output",
        &out_template,
    ];

    if video {let extraction=args.iter().position(|arg|*arg=="-x").unwrap();args.drain(extraction..extraction+5);args.extend(["-f",&video_selector,"--merge-output-format","mp4","--remux-video","mp4"]);}
    args.extend(["--ignore-config","--no-cache-dir","--encoding","utf-8"]);
    if let Some(proxy)=proxy.as_deref(){args.extend(["--proxy",proxy]);}
    args.push("--embed-metadata");
    if include_cover && !video {
        args.push("--embed-thumbnail");
    }

    args.extend(["--no-simulate", "--progress", "--print", "after_move:APHEKA_FILE:%(filepath,_filename)j", "--print-to-file", "after_move:%(filepath,_filename)j", &receipt_file]);
    args.push("--");
    args.push(&url);

    let mut child = quiet(Command::new(&yt_bin).env("PYTHONUTF8", "1").env("PYTHONIOENCODING", "utf-8").args(&args))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            let msg = e.to_string();
            if msg.contains("Access is denied") || msg.contains("denied") || msg.contains("5") {
                format!("Windows Defender bloqueó yt-dlp. Agrega la carpeta a exclusiones de Windows Security: {msg}")
            } else if msg.contains("not found") || msg.contains("2") {
                format!("yt-dlp no encontrado (pudo ser eliminado por Windows Defender). Reinstala la app o agrega exclusiones: {msg}")
            } else {
                format!("Error al iniciar yt-dlp: {msg}")
            }
        })?;

    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let dl_id = download_id.clone();
    let emit = app_handle.clone();

    // Shared stderr capture (non-fatal lines filtered)
    let stderr_buf = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let completed_files = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let completed_paths=std::sync::Arc::new(Mutex::new(std::collections::HashSet::<std::path::PathBuf>::new()));

    // Read stderr for progress AND errors (yt-dlp writes progress to stderr by default)
    let stderr_buf_progress = stderr_buf.clone();
    let dl_id_progress = dl_id.clone();
    let emit_progress = emit.clone();
    let stderr_reader = std::thread::spawn(move || {
        let mut reader = std::io::BufReader::new(stderr);
        let mut raw = Vec::new();
        while reader.read_until(b'\n', &mut raw).unwrap_or(0) > 0 {
            let text = decode_process_bytes(&raw);
            raw.clear();
            let trimmed = text.trim();

            // Parse download progress from stderr
            if trimmed.starts_with("[download]") {
                if !trimmed.contains("Destination:") && !trimmed.contains("has already been downloaded") {
                    if let Some(pct) = parse_progress(trimmed) {
                        // Scale download progress to 0-80% — remaining 20% is for post-processing
                        let scaled = pct * 0.8;
                        let _ = emit_progress.emit(
                            "download:progress",
                            serde_json::json!({
                                "downloadId": dl_id_progress,
                                "progress": scaled,
                                "line": trimmed,
                            }),
                        );
                    }
                }
            }

            // Capture only genuine errors (NOT metadata-replace warnings)
            let is_metadata_error = trimmed.contains("is not a valid URL")
                || trimmed.contains("--replace-in-metadata")
                || trimmed.contains("don't self-terminate")
                || (trimmed.contains("not a valid URL") && trimmed.len() < 150);
            if !is_metadata_error && (trimmed.contains("ERROR:") || trimmed.contains("Error:")) {
                let mut buf = stderr_buf_progress.lock().unwrap();
                if buf.len()<4000 {buf.push_str(trimmed);buf.push('\n');}
            }
        }
    });

    // Also read stdout for destination info (e.g. "[download] Destination: ...")
    let dl_id_stdout = dl_id.clone();
    let emit_stdout = emit.clone();
    let output_count = completed_files.clone();
    let output_paths=completed_paths.clone();
    let output_root=out_dir.clone();
    let workspace_root=workspace.0.clone();
    let watcher_workspace=workspace.0.clone();
    let stdout_reader = std::thread::spawn(move || {
        let mut reader = std::io::BufReader::new(stdout);
        let mut raw = Vec::new();
        while reader.read_until(b'\n', &mut raw).unwrap_or(0) > 0 {
            let text = decode_process_bytes(&raw);
            raw.clear();
            let trimmed = text.trim();
            if let Some(final_path) = trimmed.strip_prefix("APHEKA_FILE:") {
                record_download_file(&emit_stdout,&dl_id_stdout,final_path,&output_root,&workspace_root,&output_paths,&output_count);
            } else if let Some(progress) = parse_progress(trimmed) {
                let _ = emit_stdout.emit("download:progress", serde_json::json!({
                    "downloadId": dl_id_stdout, "progress": progress * 0.8,
                }));
            }
        }
    });

    {
        let mut active = state.active.lock().map_err(|_| "Lock failed".to_string())?;
        active.insert(download_id.clone(), child);
    }

    // Spawn completion watcher
    let dl_id2 = download_id.clone();
    let emit2 = app_handle.clone();
    let stderr_buf_watcher = stderr_buf.clone();
    std::thread::spawn(move || {
        let _receipt=receipt;
        let _workspace=workspace;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(300));
            let outcome = {
                let state = emit2.state::<DownloadState>();
                let mut active = state.active.lock().unwrap();
                let Some(child) = active.get_mut(&dl_id2) else { break; };
                match child.try_wait() {
                    Ok(Some(status)) => { active.remove(&dl_id2); Some(Ok(status)) },
                    Ok(None) => None,
                    Err(error) => { active.remove(&dl_id2); Some(Err(error)) },
                }
            };
            let Some(outcome) = outcome else { continue; };
            let _ = stdout_reader.join();
            let _ = stderr_reader.join();
            if let Ok(contents)=std::fs::read_to_string(&receipt_path){for line in contents.lines(){record_download_file(&emit2,&dl_id2,line,&out_dir,&watcher_workspace,&completed_paths,&completed_files);}}
            let success = outcome.as_ref().map(|s| s.success()).unwrap_or(false) && completed_files.load(std::sync::atomic::Ordering::Relaxed)>0;
            let code = outcome.as_ref().ok().and_then(|s| s.code());
            let error = if success { String::new() } else {
                let captured = stderr_buf_watcher.lock().unwrap().clone();
                if captured.is_empty() { if code==Some(0){"La herramienta terminó sin confirmar un archivo de audio. Reintenta la descarga.".to_string()}else{"No se pudo completar la descarga. Revisa la conexión o la disponibilidad de la canción.".to_string()} } else { captured }
            };
            let _ = emit2.emit("download:complete", serde_json::json!({
                "downloadId": dl_id2, "success": success, "code": code, "errorMessage": error
            }));
            break;
        }
    });

    Ok(())
}

struct DownloadWorkspace(std::path::PathBuf);
impl Drop for DownloadWorkspace{fn drop(&mut self){if self.0.parent()==Some(std::env::temp_dir().as_path())&&self.0.file_name().and_then(|n|n.to_str()).map(|n|n.starts_with("west-download-")).unwrap_or(false){let _=std::fs::remove_dir_all(&self.0);}}}

// Hasta 6.55.2 estas carpetas temporales no se borraban al terminar cada descarga.
// Se retiran las de otros días; una descarga en curso siempre es reciente.
fn clean_old_download_workspaces(temp: &std::path::Path, now: std::time::SystemTime) {
    let Ok(entries) = std::fs::read_dir(temp) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let ours = name.to_str()
            .and_then(|name| name.strip_prefix("west-download-").or_else(|| name.strip_prefix("apheka-download-")))
            .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok());
        let old = entry.metadata().and_then(|meta| meta.modified()).ok()
            .and_then(|modified| now.duration_since(modified).ok())
            .is_some_and(|age| age > std::time::Duration::from_secs(2 * 24 * 3600));
        if ours && old && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}
/// Installers of past updates and audio copies of an interrupted transcription stay
/// in the temporary folder, tens of MB each. Only names West itself creates are removed.
fn clean_old_temp_leftovers(temp: &std::path::Path, now: std::time::SystemTime) {
    let Ok(entries) = std::fs::read_dir(temp) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let Ok(kind) = entry.file_type() else { continue };
        let uuid_between = |prefix: &str, suffix: &str| name.strip_prefix(prefix)
            .and_then(|rest| rest.strip_suffix(suffix))
            .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok());
        let file = kind.is_file() && (uuid_between("west-update-", ".exe")
            || uuid_between("west-release-", ".exe")
            || (name.starts_with("west-clase-") && name.ends_with(".audio")));
        let folder = kind.is_dir() && (name.starts_with("west-asr-")
            || name.strip_prefix("West-").is_some_and(|rest| rest.contains("-updater-")
                && rest.starts_with(|c: char| c.is_ascii_digit())));
        let old = entry.metadata().and_then(|meta| meta.modified()).ok()
            .and_then(|modified| now.duration_since(modified).ok())
            .is_some_and(|age| age > std::time::Duration::from_secs(2 * 24 * 3600));
        if !old { continue; }
        if file { let _ = std::fs::remove_file(entry.path()); }
        if folder { let _ = std::fs::remove_dir_all(entry.path()); }
    }
}
struct DownloadReceipt(std::path::PathBuf);
impl Drop for DownloadReceipt{fn drop(&mut self){let _=std::fs::remove_file(&self.0);}}
fn same_download_file(a:&std::path::Path,b:&std::path::Path)->bool{
    use std::io::Read;
    let (Ok(ma),Ok(mb))=(a.metadata(),b.metadata())else{return false;};
    if !ma.is_file()||!mb.is_file()||ma.len()!=mb.len(){return false;}
    let (Ok(mut left),Ok(mut right))=(std::fs::File::open(a),std::fs::File::open(b))else{return false;};
    let mut x=[0u8;65536];let mut y=[0u8;65536];
    loop{let (Ok(nx),Ok(ny))=(left.read(&mut x),right.read(&mut y))else{return false;};if nx!=ny||x[..nx]!=y[..ny]{return false;}if nx==0{return true;}}
}
fn publish_download(source:&std::path::Path,root:&std::path::Path)->Result<std::path::PathBuf,std::io::Error>{
    let name=source.file_name().ok_or_else(||std::io::Error::other("Archivo sin nombre"))?;
    let clean_stem=sanitize_published_filename(&source.file_stem().unwrap_or(name).to_string_lossy());let ext=source.extension().map(|e|format!(".{}",e.to_string_lossy())).unwrap_or_default();
    for index in 0..1000{
        let destination=if index==0{root.join(format!("{clean_stem}{ext}"))}else{root.join(format!("{clean_stem} ({}){ext}",index+1))};
        if destination.exists(){if destination.canonicalize()?.starts_with(root)&&same_download_file(source,&destination){return Ok(destination);}continue;}
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&destination){
            Ok(mut output)=>{let result=std::fs::File::open(source).and_then(|mut input|std::io::copy(&mut input,&mut output)).and_then(|_|output.sync_all());drop(output);if let Err(error)=result{let _=std::fs::remove_file(&destination);return Err(error);}return Ok(destination);},
            Err(error)if error.kind()==std::io::ErrorKind::AlreadyExists=>continue,
            Err(error)=>return Err(error),
        }
    }
    Err(std::io::Error::other("Demasiados archivos con el mismo nombre"))
}
fn record_download_file(app:&tauri::AppHandle,id:&str,raw:&str,root:&str,workspace:&std::path::Path,seen:&std::sync::Arc<Mutex<std::collections::HashSet<std::path::PathBuf>>>,count:&std::sync::Arc<std::sync::atomic::AtomicUsize>){
    let value=serde_json::from_str::<String>(raw.trim()).unwrap_or_else(|_|raw.trim().to_string());
    let Ok(source)=std::path::PathBuf::from(&value).canonicalize()else{return;};
    let (Ok(work),Ok(parent))=(workspace.canonicalize(),std::path::Path::new(root).canonicalize())else{return;};
    if !source.starts_with(work)||!source.metadata().map(|m|m.is_file()&&m.len()>0).unwrap_or(false){return;}
    let Ok(mut paths)=seen.lock()else{return;};if paths.contains(&source){return;}
    let Ok(file)=publish_download(&source,&parent)else{return;};paths.insert(source);
    count.fetch_add(1,std::sync::atomic::Ordering::Relaxed);
    let clean=file.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let _=app.emit("download:file",serde_json::json!({"downloadId":id,"file":clean,"type":"completed"}));
}

fn parse_progress(line: &str) -> Option<f64> {
    let line = line.trim();
    if !line.starts_with("[download]") {
        return None;
    }
    let rest = line.trim_start_matches("[download]").trim();
    if let Some(pct_end) = rest.find('%') {
        let pct_str = rest[..pct_end].trim();
        if let Ok(pct) = pct_str.replace(',', ".").parse::<f64>() {
            return Some(pct / 100.0);
        }
    }
    None
}

#[cfg(test)]mod download_publish_tests{
    use super::*;
    #[test]fn removes_only_old_download_folders(){
        let temp=std::env::temp_dir().join(format!("west-clean-{}",uuid::Uuid::new_v4()));
        let id=uuid::Uuid::new_v4();
        let ours=[format!("west-download-{id}"),format!("apheka-download-{id}")];
        let others=["west-download-notas".to_string(),format!("otra-app-{id}")];
        for name in ours.iter().chain(&others){std::fs::create_dir_all(temp.join(name).join("parts")).unwrap();}
        let now=std::time::SystemTime::now();
        clean_old_download_workspaces(&temp,now);
        assert!(ours.iter().all(|name|temp.join(name).exists()),"una descarga reciente no se toca");
        clean_old_download_workspaces(&temp,now+std::time::Duration::from_secs(3*24*3600));
        assert!(ours.iter().all(|name|!temp.join(name).exists()));
        assert!(others.iter().all(|name|temp.join(name).exists()));
        let _=std::fs::remove_dir_all(temp);
    }
    #[test]fn keeps_existing_files_and_reuses_identical_output(){
        let base=std::env::temp_dir().join(format!("apheka-publish-qa-{}",uuid::Uuid::new_v4()));
        let work=base.join("work");let output=base.join("output");std::fs::create_dir_all(&work).unwrap();std::fs::create_dir_all(&output).unwrap();
        let root=output.canonicalize().unwrap();let source=work.join("Canción á.mp3");
        std::fs::write(&source,b"first audio").unwrap();let first=publish_download(&source,&root).unwrap();
        assert_eq!(publish_download(&source,&root).unwrap(),first);assert_eq!(std::fs::read_dir(&output).unwrap().count(),1);
        std::fs::write(&source,b"different audio").unwrap();let second=publish_download(&source,&root).unwrap();
        assert_ne!(first,second);assert_eq!(std::fs::read(&first).unwrap(),b"first audio");assert_eq!(std::fs::read(&second).unwrap(),b"different audio");
        assert!(base.file_name().unwrap().to_string_lossy().starts_with("apheka-publish-qa-"));std::fs::remove_dir_all(base).unwrap();
    }
    #[test]fn decodes_cp1252_and_strips_replacement_chars(){
        let cp1252_bytes = [0x43, 0x61, 0x6E, 0x63, 0x69, 0xF3, 0x6E, 0x20, 0xF1, 0x61];
        assert_eq!(decode_process_bytes(&cp1252_bytes), "Canción ña");
        let utf8_with_fffd = format!("{}Hola \u{FFFD} Mundo", "Música ");
        assert_eq!(decode_process_bytes(utf8_with_fffd.as_bytes()), "Música Hola  Mundo");
    }
    #[test]fn sanitizes_published_filenames_without_broken_symbols(){
        assert_eq!(sanitize_published_filename("Corazón\u{FFFD} Español？：2026."), "Corazón Español-2026");
        assert_eq!(sanitize_published_filename("\u{FFFD}???"), "audio");
    }
}

#[tauri::command]
async fn cancel_download(app_handle: tauri::AppHandle, download_id: String) -> Result<(), String> {
    let state = app_handle.state::<DownloadState>();
    let mut active = state.active.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = active.remove(&download_id) {
        stop_download_child(&mut child);
        Ok(())
    } else {
        Err("Download not found".into())
    }
}

#[tauri::command]
fn get_download_path(app_handle: tauri::AppHandle) -> Result<String, String> {
    let state = app_handle.state::<DownloadState>();
    state.path.lock().map(|p| p.clone()).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_download_path(app_handle: tauri::AppHandle, path: String) -> Result<(), String> {
    use std::path::Component;
    let folder = std::path::Path::new(&path);
    if !folder.is_absolute() || folder.components().any(|part| part == Component::ParentDir) {
        return Err("Elige una carpeta de descargas válida.".into());
    }
    let state = app_handle.state::<DownloadState>();
    let mut p = state.path.lock().map_err(|e| e.to_string())?;
    *p = path;
    Ok(())
}

async fn run_powershell_json(app_handle: &tauri::AppHandle, cmd: &str) -> Result<serde_json::Value, String> {
    let output = app_handle
        .shell()
        .command("powershell")
        .args(["-Command", cmd])
        .output()
        .await
        .map_err(|e| format!("PowerShell failed: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() || stdout == "null" || stdout == "{}" {
        return Err("No output".into());
    }
    serde_json::from_str(&stdout).map_err(|e| format!("JSON parse failed: {e}"))
}

async fn run_powershell_raw(app_handle: &tauri::AppHandle, cmd: &str) -> Result<String, String> {
    let output = app_handle
        .shell()
        .command("powershell")
        .args(["-Command", cmd])
        .output()
        .await
        .map_err(|e| format!("PowerShell failed: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() { Err("No output".into()) } else { Ok(stdout) }
}

#[tauri::command]
async fn get_system_stats(app_handle: tauri::AppHandle) -> Result<serde_json::Value, String> {
    // CPU usage via performance counter (real-time sample over 1s)
    let cpu = run_powershell_json(&app_handle,
        "$s = (Get-Counter '\\Processor(_Total)\\% Processor Time' -SampleInterval 1 -MaxSamples 1 -ErrorAction SilentlyContinue).CounterSamples[0].CookedValue; if ($null -ne $s) { [math]::Round($s, 1) } else { (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average | Select-Object -ExpandProperty Average) }"
    ).await.ok().and_then(|v| v.as_f64()).unwrap_or(0.0);

    // RAM in GB (more accurate)
    let mem = run_powershell_json(&app_handle,
        "$cs = Get-CimInstance Win32_ComputerSystem; $os = Get-CimInstance Win32_OperatingSystem; @{Total=[math]::Round($cs.TotalPhysicalMemory/1GB,1); Free=[math]::Round(($os.FreePhysicalMemory*1024)/1GB,1); Used=[math]::Round(($cs.TotalPhysicalMemory - $os.FreePhysicalMemory*1024)/1GB,1); Pct=[math]::Round((1 - ($os.FreePhysicalMemory*1024)/$cs.TotalPhysicalMemory)*100,1)} | ConvertTo-Json"
    ).await.unwrap_or(serde_json::json!({}));

    // Disk: all fixed drives summed
    let disk = run_powershell_json(&app_handle,
        "Get-CimInstance Win32_LogicalDisk -Filter \"DriveType=3\" | Select-Object DeviceID, @{N='SizeGB';E={[math]::Round($_.Size/1GB,1)}}, @{N='FreeGB';E={[math]::Round($_.FreeSpace/1GB,1)}} | ConvertTo-Json"
    ).await.unwrap_or(serde_json::json!([]));

    // Battery
    let battery = run_powershell_json(&app_handle,
        "Get-CimInstance Win32_Battery | Select-Object @{N='Pct';E={$_.EstimatedChargeRemaining}} | ConvertTo-Json"
    ).await.ok();

    // Network: actual current bandwidth usage via performance counters
    let net = run_powershell_json(&app_handle,
        "$i = (Get-Counter '\\Network Interface(*)\\Bytes Total/sec' -ErrorAction SilentlyContinue).CounterSamples | Where-Object {$_.InstanceName -notmatch '_isatap|_teredo|Loopback|Pseudo'} | Select-Object -First 1; if ($i) { $mbps = [math]::Round($i.CookedValue * 8 / 1MB, 1); [PSCustomObject]@{Name=$i.InstanceName;SpeedMbps=$mbps} | ConvertTo-Json } else { '{}' }"
    ).await.unwrap_or(serde_json::json!({}));

    // CPU temperature via performance counter
    let cpu_temp_str = run_powershell_raw(&app_handle,
        "$t = Get-Counter '\\Thermal Zone Information\\*' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty CounterSamples | Where-Object {$_.InstanceName -match 'CPU|TZ\\d+'} | Select-Object -First 1 -ExpandProperty CookedValue; if ($null -ne $t -and $t -gt 0) { [math]::Round($t, 1) } else { try { $z = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Where-Object { $_.InstanceName -match 'CPU' } | Select-Object -First 1 -ExpandProperty CurrentTemperature; if ($null -ne $z) { [math]::Round(($z/10)-273.15, 1) } else { 'null' } } catch { 'null' } }"
    ).await.unwrap_or_default();
    let cpu_temp: f64 = cpu_temp_str.trim().parse().unwrap_or(-1.0);

    // CPU model/name
    let cpu_name = run_powershell_raw(&app_handle,
        "Get-CimInstance Win32_Processor | Select-Object -ExpandProperty Name"
    ).await.unwrap_or_default().trim().to_string();

    // GPU temperature via nvidia-smi or performance counter
    let gpu_temp_str = run_powershell_raw(&app_handle,
        "$t = & nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader 2>$null; if ($t) { $t.Trim() } else { try { $c = Get-Counter '\\GPU Core Temperature' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty CounterSamples | Select-Object -First 1 -ExpandProperty CookedValue; if ($null -ne $c -and $c -gt 0) { [math]::Round($c, 1) } else { 'null' } } catch { 'null' } }"
    ).await.unwrap_or_default();
    let gpu_temp: f64 = gpu_temp_str.trim().parse().unwrap_or(-1.0);

    // GPU name
    let gpu_name = run_powershell_raw(&app_handle,
        "Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name"
    ).await.unwrap_or_default().trim().to_string();

    // Laptop model
    let laptop_model = run_powershell_raw(&app_handle,
        "$cs = Get-CimInstance Win32_ComputerSystem; ($cs.Manufacturer + ' ' + $cs.Model).Trim()"
    ).await.unwrap_or_default().trim().to_string();

    // OS info
    let os_info = run_powershell_raw(&app_handle,
        "$os = Get-CimInstance Win32_OperatingSystem; $os.Caption + ' | Build ' + $os.BuildNumber"
    ).await.unwrap_or_default().trim().to_string();

    // Parse disk
    let (disk_total, disk_free) = match &disk {
        serde_json::Value::Array(arr) => {
            let total: f64 = arr.iter().filter_map(|d| d.get("SizeGB")?.as_f64()).sum();
            let free: f64 = arr.iter().filter_map(|d| d.get("FreeGB")?.as_f64()).sum();
            (total, free)
        }
        serde_json::Value::Object(obj) => {
            (obj.get("SizeGB").and_then(|v| v.as_f64()).unwrap_or(0.0),
             obj.get("FreeGB").and_then(|v| v.as_f64()).unwrap_or(0.0))
        }
        _ => (0.0, 0.0),
    };
    let disk_used = disk_total - disk_free;
    let disk_pct = if disk_total > 0.0 { (disk_used / disk_total * 100.0).round() } else { 0.0 };

    let battery_pct = battery.and_then(|b| {
        if let serde_json::Value::Object(ref obj) = b {
            obj.get("Pct").and_then(|v| v.as_f64())
        } else if let serde_json::Value::Array(ref arr) = b {
            arr.first().and_then(|v| v.get("Pct")).and_then(|v| v.as_f64())
        } else { None }
    }).unwrap_or(-1.0);

    let net_speed = net.get("SpeedMbps").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let net_name = net.get("Name").and_then(|v| v.as_str()).unwrap_or("").to_string();

    // RAM: parse from our structured JSON
    let ram_total = mem.get("Total").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let ram_pct = mem.get("Pct").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let ram_used_gb = mem.get("Used").and_then(|v| v.as_f64()).unwrap_or(0.0);

    let res = serde_json::json!({
        "cpu": cpu,
        "cpuTemp": if cpu_temp >= 0.0 { serde_json::json!(cpu_temp) } else { serde_json::Value::Null },
        "cpuName": cpu_name,
        "gpuTemp": if gpu_temp >= 0.0 { serde_json::json!(gpu_temp) } else { serde_json::Value::Null },
        "gpuName": gpu_name,
        "ram": ram_pct,
        "ramTotal": ram_total,
        "ramUsed": ram_used_gb,
        "disk": disk_pct,
        "diskTotal": disk_total,
        "diskUsed": disk_used,
        "battery": battery_pct,
        "netSpeed": net_speed,
        "netName": net_name,
        "laptopModel": laptop_model,
        "osInfo": os_info,
    });
    Ok(res)
}

#[derive(serde::Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct HardwareProfile {
    total_ram_gb: f64,
    available_ram_gb: f64,
    logical_cores: usize,
    recommended_tier: String,
}

fn classify_hardware_tier(total_ram_gb: f64, available_ram_gb: f64, logical_cores: usize) -> &'static str {
    if total_ram_gb <= 8.5 || available_ram_gb < 2.2 || logical_cores <= 4 {
        "fluid"
    } else {
        "stylized"
    }
}

#[cfg(windows)]
fn read_physical_memory_gb() -> (f64, f64) {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
    }
    let mut mem = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };
    let ok = unsafe { GlobalMemoryStatusEx(&mut mem) };
    if ok == 0 || mem.ull_total_phys == 0 {
        return (8.0, 4.0);
    }
    let gib = 1024.0 * 1024.0 * 1024.0;
    let total = (mem.ull_total_phys as f64 / gib * 10.0).round() / 10.0;
    let avail = (mem.ull_avail_phys as f64 / gib * 10.0).round() / 10.0;
    (total, avail)
}

#[cfg(not(windows))]
fn read_physical_memory_gb() -> (f64, f64) {
    (8.0, 4.0)
}

#[tauri::command]
fn get_hardware_profile() -> HardwareProfile {
    let (total_ram_gb, available_ram_gb) = read_physical_memory_gb();
    let logical_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let recommended_tier = classify_hardware_tier(total_ram_gb, available_ram_gb, logical_cores).to_string();
    HardwareProfile {
        total_ram_gb,
        available_ram_gb,
        logical_cores,
        recommended_tier,
    }
}

#[tauri::command]
async fn export_to_zip(app_handle: tauri::AppHandle, save_path: String) -> Result<String, String> {
    let target = std::path::Path::new(&save_path);
    if !target.is_absolute() || !target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("zip")) {
        return Err("Guarda la copia como un archivo .zip.".into());
    }
    let state = app_handle.state::<DownloadState>();
    let download_dir = state.path.lock().map_err(|e| e.to_string())?.clone();

    let dir = std::path::Path::new(&download_dir);
    if !dir.exists() {
        return Err("Download directory does not exist".into());
    }

    let file = std::fs::File::create(&save_path)
        .map_err(|e| format!("Cannot create ZIP file: {e}"))?;
    let mut zip = zip::ZipWriter::new(file);

    let mut entries: Vec<std::path::PathBuf> = Vec::new();
    for entry in std::fs::read_dir(dir).map_err(|e| format!("Cannot read directory: {e}"))? {
        let entry = entry.map_err(|e| format!("Cannot read entry: {e}"))?;
        let path = entry.path();
        if path.is_file() {
            if let Some(ext) = path.extension() {
                let ext_lower = ext.to_string_lossy().to_lowercase();
                if ext_lower == "mp3" || ext_lower == "m4a" || ext_lower == "wav" || ext_lower == "flac" || ext_lower == "ogg" {
                    entries.push(path);
                }
            }
        }
    }

    if entries.is_empty() {
        return Err("No audio files found in the download directory".into());
    }

    for entry in &entries {
        let name = entry.file_name().unwrap().to_string_lossy().to_string();
        zip.start_file(&name, zip::write::FileOptions::<()>::default())
            .map_err(|e| format!("ZIP add file error: {e}"))?;
        let data = std::fs::read(entry).map_err(|e| format!("Read error: {e}"))?;
        zip.write_all(&data).map_err(|e| format!("Write error: {e}"))?;
    }

    zip.finish().map_err(|e| format!("ZIP finish error: {e}"))?;

    Ok(save_path)
}

#[derive(serde::Serialize)]
struct FoundBrowser {
    id: String,
    name: String,
    exe: String,
}

// Detecta navegadores INSTALADOS en el sistema revisando sus rutas conocidas.
// Solo se devuelven los que realmente existen — nada de listas fijas en la UI.
#[tauri::command]
fn detect_installed_browsers() -> Vec<FoundBrowser> {
    find_installed(&[
        ("chrome", "Google Chrome", &[
            "{PF}\\Google\\Chrome\\Application\\chrome.exe",
            "{PFX}\\Google\\Chrome\\Application\\chrome.exe",
            "{LAD}\\Google\\Chrome\\Application\\chrome.exe",
        ]),
        ("edge", "Microsoft Edge", &[
            "{PFX}\\Microsoft\\Edge\\Application\\msedge.exe",
            "{PF}\\Microsoft\\Edge\\Application\\msedge.exe",
        ]),
        ("brave", "Brave", &[
            "{PF}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
            "{PFX}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
            "{LAD}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
        ]),
        ("firefox", "Firefox", &[
            "{PF}\\Mozilla Firefox\\firefox.exe",
            "{PFX}\\Mozilla Firefox\\firefox.exe",
        ]),
        ("opera", "Opera", &[
            "{LAD}\\Programs\\Opera\\opera.exe",
            "{PF}\\Opera\\opera.exe",
        ]),
        ("operagx", "Opera GX", &[
            "{LAD}\\Programs\\Opera GX\\launcher.exe",
        ]),
        ("vivaldi", "Vivaldi", &[
            "{LAD}\\Vivaldi\\Application\\vivaldi.exe",
        ]),
    ])
}

/// Lectores de PDF instalados, con la misma detección que los navegadores.
#[tauri::command]
fn detect_installed_pdf_apps() -> Vec<FoundBrowser> {
    find_installed(&[
        ("acrobat", "Adobe Acrobat", &[
            "{PF}\\Adobe\\Acrobat DC\\Acrobat\\Acrobat.exe",
            "{PFX}\\Adobe\\Acrobat DC\\Acrobat\\Acrobat.exe",
            "{PF}\\Adobe\\Adobe Acrobat\\Acrobat\\Acrobat.exe",
        ]),
        ("acroread", "Adobe Reader", &[
            "{PFX}\\Adobe\\Reader 11.0\\Reader\\AcroRd32.exe",
            "{PF}\\Adobe\\Reader 11.0\\Reader\\AcroRd32.exe",
            "{PFX}\\Adobe\\Reader 10.0\\Reader\\AcroRd32.exe",
        ]),
        ("foxit", "Foxit PDF", &[
            "{PFX}\\Foxit Software\\Foxit PDF Reader\\FoxitPDFReader.exe",
            "{PF}\\Foxit Software\\Foxit PDF Reader\\FoxitPDFReader.exe",
            "{PFX}\\Foxit Software\\Foxit Reader\\FoxitReader.exe",
            "{PF}\\Foxit Software\\Foxit Reader\\FoxitReader.exe",
        ]),
        ("sumatra", "Sumatra PDF", &[
            "{PF}\\SumatraPDF\\SumatraPDF.exe",
            "{PFX}\\SumatraPDF\\SumatraPDF.exe",
            "{LAD}\\SumatraPDF\\SumatraPDF.exe",
        ]),
        ("foxitLad", "Foxit PDF", &[
            "{LAD}\\Foxit Software\\Foxit PDF Reader\\FoxitPDFReader.exe",
            "{LAD}\\Foxit Software\\Foxit Reader\\FoxitReader.exe",
        ]),
    ])
}

fn find_installed(defs: &[(&str, &str, &[&str])]) -> Vec<FoundBrowser> {
    let pf = std::env::var("ProgramFiles").unwrap_or_default();
    let pfx86 = std::env::var("ProgramFiles(x86)").unwrap_or_default();
    let lad = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let mut out: Vec<FoundBrowser> = Vec::new();
    for (id, name, paths) in defs {
        for p in *paths {
            let full = p.replace("{PF}", &pf).replace("{PFX}", &pfx86).replace("{LAD}", &lad);
            if std::path::Path::new(&full).exists() {
                out.push(FoundBrowser { id: id.to_string(), name: name.to_string(), exe: full });
                break;
            }
        }
    }
    out
}

// Abre un URL EN UN NAVEGADOR CONCRETO (no el predeterminado del sistema).
#[tauri::command]
fn open_url_in_browser(window: tauri::WebviewWindow, exe: String, url: String) -> Result<(), String> {
    if window.label() != "main" { return Err("Solo disponible en la ventana principal.".into()); }
    let target = external_open::target(&url)?;
    // Solo se inicia un programa que West mismo detectó, nunca una ruta cualquiera.
    let known = detect_installed_browsers().into_iter().chain(detect_installed_pdf_apps());
    let Some(app) = known.into_iter().find(|app| app.exe.eq_ignore_ascii_case(&exe)) else {
        return Err("Ese programa ya no está disponible en el sistema".into());
    };
    std::process::Command::new(&app.exe)
        .arg(&target)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("No se pudo abrir con ese navegador: {e}"))
}

#[cfg(windows)]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: *mut core::ffi::c_void,
        dwattribute: u32,
        pvattribute: *const core::ffi::c_void,
        cbattribute: u32,
    ) -> i32;
}

#[cfg(windows)]
fn apply_native_window_chrome(window: &tauri::WebviewWindow, dark: bool) {
    let Ok(handle) = window.hwnd() else { return; };
    let hwnd = handle.0 as usize;
    let _ = window.run_on_main_thread(move || unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::IsWindow;
        let hwnd = hwnd as *mut core::ffi::c_void;
        if IsWindow(hwnd) == 0 {
            return;
        }
        // DWMWA_USE_IMMERSIVE_DARK_MODE (20): keeps native Win11 border/shadow matched to theme.
        const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
        let dark_val: i32 = if dark { 1 } else { 0 };
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&dark_val as *const i32).cast(),
            std::mem::size_of::<i32>() as u32,
        );
        // DWMWA_WINDOW_CORNER_PREFERENCE (33): DWMWCP_ROUND (2) gives native Win11 rounded corners when restored.
        const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
        let corner_pref: u32 = 2;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&corner_pref as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        // DWMWA_BORDER_COLOR (34): DWMWA_COLOR_NONE (0xFFFFFFFE) hides the OS border so West draws its own integrated borderless frame.
        const DWMWA_BORDER_COLOR: u32 = 34;
        let no_os_border: u32 = 0xFFFFFFFE;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            (&no_os_border as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
    });
}

#[cfg(not(windows))]
fn apply_native_window_chrome(_window: &tauri::WebviewWindow, _dark: bool) {}

fn compute_maximized_work_area(
    monitor: (i32, i32, i32, i32),
    work: (i32, i32, i32, i32),
    autohide_edge: Option<u32>,
) -> (i32, i32, i32, i32) {
    let (ml, mt, mr, mb) = monitor;
    let (mut wl, mut wt, mut wr, mut wb) = work;
    // Standard visible taskbar already shrinks rcWork away from rcMonitor.
    if wl != ml || wt != mt || wr != mr || wb != mb {
        return (wl, wt, wr, wb);
    }
    // Auto-hide taskbar equals rcMonitor: trim 1 px on the taskbar edge so it can reveal on hover.
    if let Some(edge) = autohide_edge {
        match edge {
            0 => wl = (wl + 1).min(wr - 1), // ABE_LEFT
            1 => wt = (wt + 1).min(wb - 1), // ABE_TOP
            2 => wr = (wr - 1).max(wl + 1), // ABE_RIGHT
            _ => wb = (wb - 1).max(wt + 1), // ABE_BOTTOM
        }
    }
    (wl, wt, wr, wb)
}

#[cfg(windows)]
unsafe fn detect_autohide_taskbar_edge() -> Option<u32> {
    use windows_sys::Win32::UI::Shell::{
        SHAppBarMessage, ABE_BOTTOM, ABM_GETSTATE, ABM_GETTASKBARPOS, ABS_AUTOHIDE, APPBARDATA,
    };
    let mut abd: APPBARDATA = std::mem::zeroed();
    abd.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
    let state = SHAppBarMessage(ABM_GETSTATE, &mut abd);
    if (state & ABS_AUTOHIDE as usize) == 0 {
        return None;
    }
    let mut pos: APPBARDATA = std::mem::zeroed();
    pos.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
    if SHAppBarMessage(ABM_GETTASKBARPOS, &mut pos) != 0 {
        Some(pos.uEdge)
    } else {
        Some(ABE_BOTTOM)
    }
}

#[cfg(windows)]
pub(crate) fn preserve_window_frame(window: &tauri::WebviewWindow, tool: bool) -> Result<(), String> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, IsIconic, IsZoomed, SetWindowLongPtrW, SetWindowPos, GWL_STYLE,
        MINMAXINFO, NCCALCSIZE_PARAMS, STYLESTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, SWP_NOZORDER, WM_GETMINMAXINFO, WM_NCACTIVATE, WM_NCCALCSIZE, WM_NCDESTROY,
        WM_NCPAINT, WM_STYLECHANGING, WS_CAPTION, WS_THICKFRAME,
    };

    unsafe extern "system" fn app_frame(
        hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, id: usize, tool: usize,
    ) -> LRESULT {
        if message == WM_STYLECHANGING && wparam as i32 == GWL_STYLE && lparam != 0 {
            // Tao can restore the caption bits on focus, maximize and fullscreen exit.
            // Keep the resize frame and all unrelated styles.
            (*(lparam as *mut STYLESTRUCT)).styleNew &= !WS_CAPTION;
            if tool != 0 {
                (*(lparam as *mut STYLESTRUCT)).styleNew &= !WS_THICKFRAME;
            }
        }
        if message == WM_GETMINMAXINFO && tool == 0 && lparam != 0 && !workspace_pointer::workspace_fullscreen_active() {
            let ret = DefSubclassProc(hwnd, message, wparam, lparam);
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(monitor, &mut mi) != 0 {
                let (wl, wt, wr, wb) = compute_maximized_work_area(
                    (mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right, mi.rcMonitor.bottom),
                    (mi.rcWork.left, mi.rcWork.top, mi.rcWork.right, mi.rcWork.bottom),
                    detect_autohide_taskbar_edge(),
                );
                let mmi = &mut *(lparam as *mut MINMAXINFO);
                mmi.ptMaxPosition.x = wl - mi.rcMonitor.left;
                mmi.ptMaxPosition.y = wt - mi.rcMonitor.top;
                mmi.ptMaxSize.x = wr - wl;
                mmi.ptMaxSize.y = wb - wt;
            }
            let _ = ret;
            return 0;
        }
        if message == WM_NCCALCSIZE {
            if tool != 0 || workspace_pointer::workspace_fullscreen_active() {
                return 0;
            }
            if wparam != 0 && lparam != 0 && IsZoomed(hwnd) != 0 {
                let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                let mut mi: MONITORINFO = std::mem::zeroed();
                mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(monitor, &mut mi) != 0 {
                    let (wl, wt, wr, wb) = compute_maximized_work_area(
                        (mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right, mi.rcMonitor.bottom),
                        (mi.rcWork.left, mi.rcWork.top, mi.rcWork.right, mi.rcWork.bottom),
                        detect_autohide_taskbar_edge(),
                    );
                    let params = &mut *(lparam as *mut NCCALCSIZE_PARAMS);
                    params.rgrc[0] = RECT { left: wl, top: wt, right: wr, bottom: wb };
                    return 0;
                }
            }
        }
        if message == WM_NCDESTROY {
            RemoveWindowSubclass(hwnd, Some(app_frame), id);
        }
        if message == WM_NCACTIVATE && IsIconic(hwnd) == 0 {
            // Keep Tao's focus handling while suppressing Win32's activation repaint.
            return DefSubclassProc(hwnd, message, wparam, -1);
        }
        if message == WM_NCPAINT && IsIconic(hwnd) == 0 {
            return 0;
        }
        DefSubclassProc(hwnd, message, wparam, lparam)
    }

    let hwnd = window.hwnd().map_err(|error| error.to_string())?.0 as HWND;
    // Setup runs on the window's thread, as required by SetWindowSubclass.
    unsafe {
        if SetWindowSubclass(hwnd, Some(app_frame), 1, usize::from(tool)) == 0 {
            return Err("No se pudo configurar el marco de la ventana".into());
        }
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        if style & WS_CAPTION as isize != 0 {
            SetWindowLongPtrW(hwnd, GWL_STYLE, style & !(WS_CAPTION as isize));
            SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 0, 0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
        }
    }
    Ok(())
}

#[tauri::command]
fn set_window_chrome_theme(window: tauri::WebviewWindow, dark: bool) {
    apply_native_window_chrome(&window, dark);
}

#[tauri::command]
fn capture_window_snapshot(window: tauri::WebviewWindow) -> Result<String, String> {
    #[cfg(windows)]
    {
        use base64::Engine as _;
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
            SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
        };
        use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

        extern "system" {
            fn PrintWindow(hwnd: *mut std::ffi::c_void, hdc_blt: *mut std::ffi::c_void, n_flags: u32) -> i32;
        }

        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as *mut std::ffi::c_void;
        if hwnd.is_null() {
            return Err("missing-hwnd".into());
        }
        unsafe {
            let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetClientRect(hwnd, &mut rect) == 0 {
                return Err("client-rect-failed".into());
            }
            let width = rect.right - rect.left;
            let height = rect.bottom - rect.top;
            if width <= 8 || height <= 8 || width > 3840 || height > 2400 {
                return Err("invalid-dimensions".into());
            }
            let row_stride = ((width as usize * 3 + 3) / 4) * 4;
            let pixel_bytes = row_stride * (height as usize);
            let mut bmi: BITMAPINFO = std::mem::zeroed();
            bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bmi.bmiHeader.biWidth = width;
            bmi.bmiHeader.biHeight = height;
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 24;
            bmi.bmiHeader.biCompression = BI_RGB;
            bmi.bmiHeader.biSizeImage = pixel_bytes as u32;

            let screen_dc = GetDC(hwnd);
            if screen_dc.is_null() {
                return Err("get-dc-failed".into());
            }
            let mem_dc = CreateCompatibleDC(screen_dc);
            if mem_dc.is_null() {
                ReleaseDC(hwnd, screen_dc);
                return Err("compat-dc-failed".into());
            }
            let mut bits: *mut std::ffi::c_void = std::ptr::null_mut();
            let dib = CreateDIBSection(mem_dc, &bmi, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            if dib.is_null() || bits.is_null() {
                DeleteDC(mem_dc);
                ReleaseDC(hwnd, screen_dc);
                return Err("dib-failed".into());
            }
            let old_obj = SelectObject(mem_dc, dib);
            let printed = PrintWindow(hwnd, mem_dc, 2) != 0;
            let ok = printed || BitBlt(mem_dc, 0, 0, width, height, screen_dc, 0, 0, SRCCOPY) != 0;
            if !ok {
                SelectObject(mem_dc, old_obj);
                DeleteObject(dib);
                DeleteDC(mem_dc);
                ReleaseDC(hwnd, screen_dc);
                return Err("capture-failed".into());
            }
            let raw = std::slice::from_raw_parts(bits as *const u8, pixel_bytes);
            let step = (pixel_bytes / 64).max(3);
            let has_pixels = raw.iter().step_by(step).any(|&b| b > 4);
            if !has_pixels {
                SelectObject(mem_dc, old_obj);
                DeleteObject(dib);
                DeleteDC(mem_dc);
                ReleaseDC(hwnd, screen_dc);
                return Err("blank-capture".into());
            }
            let file_size = 54 + pixel_bytes;
            let mut bmp = Vec::with_capacity(file_size);
            bmp.extend_from_slice(b"BM");
            bmp.extend_from_slice(&(file_size as u32).to_le_bytes());
            bmp.extend_from_slice(&[0u8; 4]);
            bmp.extend_from_slice(&54u32.to_le_bytes());
            bmp.extend_from_slice(&40u32.to_le_bytes());
            bmp.extend_from_slice(&width.to_le_bytes());
            bmp.extend_from_slice(&height.to_le_bytes());
            bmp.extend_from_slice(&1u16.to_le_bytes());
            bmp.extend_from_slice(&24u16.to_le_bytes());
            bmp.extend_from_slice(&0u32.to_le_bytes());
            bmp.extend_from_slice(&(pixel_bytes as u32).to_le_bytes());
            bmp.extend_from_slice(&[0u8; 16]);
            bmp.extend_from_slice(raw);

            SelectObject(mem_dc, old_obj);
            DeleteObject(dib);
            DeleteDC(mem_dc);
            ReleaseDC(hwnd, screen_dc);

            let encoded = base64::engine::general_purpose::STANDARD.encode(&bmp);
            Ok(format!("data:image/bmp;base64,{encoded}"))
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Err("unsupported".into())
    }
}

fn main() {
    if std::env::args().nth(1).as_deref()==Some("--apheka-asr-worker"){local_asr::worker_main();return;}
    if std::env::args().nth(1).as_deref()==Some(class_asr::worker::FLAG){class_asr::worker::main();return;}
    if std::env::args().any(|arg| arg == "--mcp") { mcp::stdio_main(); return; }
    let context=tauri::generate_context!();
    // Only the installed product owns the real Windows identity and data migration.
    // A separate profile for native tests must never migrate that user's data.
    if context.config().identifier == data_migration::CURRENT_IDENTIFIER {
        data_migration::ensure_migrated();
        windows_identity::init();
    }
    let rendering=rendering::configure(&context.config().identifier);
    let default_download_path = dirs::download_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("West Music")
        .to_string_lossy()
        .to_string();

    tauri::Builder::default()
        .manage(rendering)
        .manage(youtube_account::AccountState::default())
        .manage(spotify_account::SpotifyState::default())
        .setup(|app|{
            youtube_identity::configure(app.handle());
            let _=retire_legacy_media_windows(app.handle().clone());
            let _=media_controls::media_controls_clear(app.handle().clone());
            std::thread::spawn(|| {
                let (temp, now) = (std::env::temp_dir(), std::time::SystemTime::now());
                clean_old_download_workspaces(&temp, now);
                clean_old_temp_leftovers(&temp, now);
            });
            if let Some(main_win) = app.get_webview_window("main") {
                #[cfg(windows)]
                if let Err(error) = preserve_window_frame(&main_win, false) {
                    eprintln!("{error}");
                }
                apply_native_window_chrome(&main_win, true);
                #[cfg(windows)]
                if app.config().app.windows.iter().any(|window| {
                    window.label == "main" && window.maximized && !window.fullscreen
                }) {
                    let _ = main_win.maximize();
                }
            }
            Ok(())
        })
        .manage(music_network::MusicNetwork::default())
        .manage(jev::JevState::default())
        .manage(charvis::CharvisState::default())
        .manage(charvis_web::WebState::default())
        .manage(mcp::McpState::default())
        .manage(catalog_download::CatalogDownloads::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _=retire_legacy_media_windows(app.clone());
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        // Auto-actualizador: comprueba GitHub Releases, descarga el instalador
        // firmado y lo aplica en caliente conservando los datos del usuario.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(DownloadState {
            active: Mutex::new(HashMap::new()),
            path: Mutex::new(default_download_path),
        })
        .invoke_handler(tauri::generate_handler![
            youtube_account::west_account_status,
            youtube_account::west_account_connect,
            youtube_account::west_account_cancel,
            youtube_account::west_account_disconnect,
            youtube_account::west_account_music_preference,
            youtube_account::west_google_request,
            youtube_account::west_account_data,
            youtube_account::west_youtube_browse,
            spotify_account::spotify_account_status,
            spotify_account::spotify_save_client_id,
            spotify_account::spotify_account_connect,
            spotify_account::spotify_account_cancel,
            spotify_account::spotify_account_disconnect,
            spotify_account::spotify_browse,
            system_media::system_media_snapshot,
            system_media::system_media_command,
            native_notifications::send_workspace_notification,
            playlist_import::read_external_playlist,
            playlist_import::search_spotify_tracks,
            retire_legacy_media_windows,
            music_network::music_catalog_request, music_network::cancel_music_catalog_request,
            jev::jev_status, jev::jev_connect, jev::jev_disconnect, jev::jev_decide,
            charvis::charvis_credential, charvis::charvis_request, local_asr::charvis_local_transcribe, local_asr::charvis_asr_cancel, charvis::charvis_cancel,
            charvis_web::charvis_web_request, charvis_web::charvis_web_cancel,
            charvis_artifacts::charvis_create_artifact, charvis_artifacts::charvis_artifact_bytes,
            charvis_vault::charvis_vault,
            catalog_download::download_catalog_track, catalog_download::cancel_catalog_download, catalog_download::catalog_download_usage,
            mcp::mcp_status, mcp::mcp_start, mcp::mcp_stop, mcp::mcp_register,
            mcp::mcp_connection, mcp::mcp_rotate, mcp::mcp_claim, mcp::mcp_resolve,
            release_notice::get_release_notice,
            release_notice::acknowledge_release,
            stream_youtube_audio,
            stream_youtube_audio_info,
            warm_youtube_stream,
            read_comparison_audio,
            get_youtube_video_canvas_stream,
            get_youtube_metadata,
            search_youtube,
            validate_url,
            start_download,
            cancel_download,
            get_download_path,
            set_download_path,
            get_system_stats,
            get_hardware_profile,
            export_to_zip,
            detect_installed_browsers,
            detect_installed_pdf_apps,
            open_url_in_browser,
            external_open::open_document,
            set_window_chrome_theme,
            capture_window_snapshot,
            workspace_pointer::restore_workspace_pointer,
            workspace_pointer::refresh_workspace_cursor,
            workspace_pointer::get_workspace_fullscreen,
            workspace_pointer::set_workspace_fullscreen,
            floating_timer::toggle_floating_timer, floating_timer::close_floating_timer,
            media_controls::media_controls_update, media_controls::media_controls_clear,
            app_update::update_state, app_update::relaunch_app, app_update::apply_update, app_update::check_github_release, app_update::download_and_apply_release,
            asr_setup::asr_status, asr_setup::asr_prepare,
            class_asr::class_asr_status, class_asr::class_asr_prepare, class_asr::class_asr_remove, class_asr::class_asr_upload,
            class_asr::class_asr_transcribe, class_asr::class_asr_live_start, class_asr::class_asr_live_push, class_asr::class_asr_live_finish,
            class_asr::class_asr_cancel, class_asr::class_audio_export, class_asr::class_keep_awake,
            west_ai::west_ai_parse_schedule_image, west_ai::west_ai_plan_voice_actions,
            west_ai::west_ai_transcribe_uploaded, west_ai::west_ai_transcribe_cancel,
            rendering::graphics_status, rendering::graphics_set_mode,
            storage_audit::inspect_storage_usage, storage_audit::clean_app_storage,
            download_yt_dlp,
        ])
        .on_window_event(|window,event| {
            #[cfg(windows)]
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Resized(_)) {
                if let Some(wv) = window.app_handle().get_webview_window("main") {
                    let wv_sync = wv.clone();
                    let _ = wv.run_on_main_thread(move || {
                        workspace_pointer::sync_main_webview_bounds(&wv_sync);
                    });
                }
            }
            if window.label()=="floating-timer" && matches!(event,tauri::WindowEvent::Destroyed) {
                workspace_pointer::recover_after_timer_close(window.app_handle());
            }
            // Auxiliary windows cannot keep a headless main instance alive.
            // Main's close-requested handler flushes the editors before this event.
            if window.label()=="main" && matches!(event,tauri::WindowEvent::Destroyed) {
                // Clean up SMTC media session so no stale "unknown application" player remains
                let _ = media_controls::media_controls_clear(window.app_handle().clone());
                local_asr::stop_all();
                class_asr::stop_all();
                let mut children:Vec<_>=window.state::<DownloadState>().active.lock().map(|mut active|active.drain().map(|(_,child)|child).collect()).unwrap_or_default();
                for child in &mut children {stop_download_child(child); }
                for (label,auxiliary) in window.app_handle().webview_windows() {
                    if label!="main" {let _=auxiliary.destroy();}
                }
            }
        })
        .run(context)
        .expect("error while running tauri application");
}

#[cfg(test)]
mod window_frame_tests {
    use super::compute_maximized_work_area;

    #[test]
    fn maximized_work_area_respects_taskbar_and_autohide() {
        // Bottom taskbar (1920x1080 monitor with 48px bottom taskbar)
        assert_eq!(
            compute_maximized_work_area((0, 0, 1920, 1080), (0, 0, 1920, 1032), None),
            (0, 0, 1920, 1032)
        );
        // Top taskbar
        assert_eq!(
            compute_maximized_work_area((0, 0, 1920, 1080), (0, 48, 1920, 1080), None),
            (0, 48, 1920, 1080)
        );
        // Auto-hide bottom taskbar trims 1px so Windows can still reveal the bar
        assert_eq!(
            compute_maximized_work_area((0, 0, 1920, 1080), (0, 0, 1920, 1080), Some(3)),
            (0, 0, 1920, 1079)
        );
        // Auto-hide left taskbar trims 1px on left edge
        assert_eq!(
            compute_maximized_work_area((0, 0, 1920, 1080), (0, 0, 1920, 1080), Some(0)),
            (1, 0, 1920, 1080)
        );
    }

    #[test]
    fn hardware_profile_recommends_fluid_for_5gb_ram() {
        assert_eq!(super::classify_hardware_tier(5.0, 2.8, 8), "fluid");
        assert_eq!(super::classify_hardware_tier(8.0, 4.0, 8), "fluid");
        assert_eq!(super::classify_hardware_tier(16.0, 1.8, 8), "fluid");
        assert_eq!(super::classify_hardware_tier(16.0, 8.0, 4), "fluid");
        assert_eq!(super::classify_hardware_tier(16.0, 8.0, 8), "stylized");
    }
}
