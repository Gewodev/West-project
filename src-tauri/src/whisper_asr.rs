//! Local Spanish speech transcription powered by official ggml-org/whisper.cpp.
//! Downloads official whisper-cli.exe and GGML quantized Spanish models on demand
//! into %APPDATA%/com.west.studio/whisper/ and runs transcription strictly offline.

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};

const FALLBACK_WHISPER_ZIP_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip";
const MAX_WHISPER_SECONDS: u64 = 3600;

fn guard_decoded_audio_size(wav_bytes: u64) -> Result<(), String> {
    // 16 kHz, mono, 16-bit PCM, with room for the WAV header.
    if wav_bytes > MAX_WHISPER_SECONDS * 32_000 + 4096 {
        return Err("Whisper admite hasta 60 minutos por grabación. El audio original se conserva completo.".into());
    }
    Ok(())
}

#[derive(Clone, Copy)]
struct ModelSpec {
    id: &'static str,
    label: &'static str,
    description: &'static str,
    filename: &'static str,
    approx_mb: u32,
    recommended: bool,
}

const MODELS: &[ModelSpec] = &[
    ModelSpec {
        id: "tiny",
        label: "Ultra ligero (Recomendado)",
        description: "Descarga mínima (~31 MB) y transcripción local instantánea sin conexión.",
        filename: "ggml-tiny-q5_1.bin",
        approx_mb: 31,
        recommended: true,
    },
    ModelSpec {
        id: "base",
        label: "Ligero",
        description: "Buen equilibrio con peso muy reducido (~60 MB) para notas y clases.",
        filename: "ggml-base-q5_1.bin",
        approx_mb: 60,
        recommended: false,
    },
    ModelSpec {
        id: "small",
        label: "Estándar",
        description: "Alta precisión en español con velocidad local equilibrada.",
        filename: "ggml-small-q5_1.bin",
        approx_mb: 190,
        recommended: false,
    },
    ModelSpec {
        id: "large-v3-turbo",
        label: "Alta precisión",
        description: "Máxima fidelidad en clases largas, acentos y vocabulario técnico.",
        filename: "ggml-large-v3-turbo-q5_0.bin",
        approx_mb: 574,
        recommended: false,
    },
];

fn find_model_spec(id: &str) -> Option<&'static ModelSpec> {
    MODELS.iter().find(|m| m.id == id)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WhisperModelInfo {
    pub id: String,
    pub label: String,
    pub description: String,
    pub approx_mb: u32,
    pub recommended: bool,
    pub installed: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WhisperAsrStatus {
    pub binary_ready: bool,
    pub installed_models: Vec<String>,
    pub active_model: Option<String>,
    pub models: Vec<WhisperModelInfo>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PrepareProgressPayload {
    stage: String,
    model_id: String,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: u8,
    message: String,
}

static JOBS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
fn jobs() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    JOBS.get_or_init(Default::default)
}

static PREPARE_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
fn prepare_lock() -> &'static tokio::sync::Mutex<()> {
    PREPARE_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn main_only(w: &tauri::WebviewWindow) -> Result<(), String> {
    if w.label() == "main" {
        Ok(())
    } else {
        Err("La transcripción local solo está disponible en la ventana principal.".into())
    }
}

fn whisper_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|d| d.join("whisper"))
        .map_err(|_| "No se pudo localizar la carpeta de datos de la aplicación.".into())
}

fn whisper_bin_path(root: &Path) -> PathBuf {
    root.join("bin").join("whisper-cli.exe")
}

fn whisper_model_path(root: &Path, spec: &ModelSpec) -> PathBuf {
    root.join("models").join(spec.filename)
}

fn is_valid_file(path: &Path, min_bytes: u64) -> bool {
    std::fs::metadata(path)
        .map(|m| m.is_file() && m.len() >= min_bytes)
        .unwrap_or(false)
}

fn build_status(root: &Path) -> WhisperAsrStatus {
    let binary_ready = is_valid_file(&whisper_bin_path(root), 100_000);
    let mut installed_models = Vec::new();
    let mut models = Vec::new();
    for spec in MODELS {
        let installed = is_valid_file(&whisper_model_path(root, spec), 10_000_000);
        if installed {
            installed_models.push(spec.id.to_string());
        }
        models.push(WhisperModelInfo {
            id: spec.id.to_string(),
            label: spec.label.to_string(),
            description: spec.description.to_string(),
            approx_mb: spec.approx_mb,
            recommended: spec.recommended,
            installed,
        });
    }
    let active_model = if binary_ready {
        ["large-v3-turbo", "small", "base", "tiny"]
            .iter()
            .find(|id| installed_models.iter().any(|m| m == **id))
            .map(|s| (*s).to_string())
    } else {
        None
    };
    WhisperAsrStatus {
        binary_ready,
        installed_models,
        active_model,
        models,
    }
}

struct TempDir(PathBuf);
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn emit_progress(app: &tauri::AppHandle, payload: PrepareProgressPayload) {
    let _ = app.emit("whisper-prepare-progress", payload);
}

async fn resolve_latest_whisper_zip_url(client: &reqwest::Client) -> String {
    let api_url = "https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest";
    if let Ok(resp) = client
        .get(api_url)
        .header("User-Agent", "West-Desktop/6.37")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
                    for asset in assets {
                        let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let dl = asset
                            .get("browser_download_url")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        if name.eq_ignore_ascii_case("whisper-bin-x64.zip")
                            && dl.starts_with("https://github.com/ggml-org/whisper.cpp/")
                        {
                            return dl.to_string();
                        }
                    }
                }
            }
        }
    }
    FALLBACK_WHISPER_ZIP_URL.to_string()
}

async fn download_stream(
    client: &reqwest::Client,
    url: &str,
    dest_part: &Path,
    max_bytes: u64,
    app: &tauri::AppHandle,
    stage: &str,
    model_id: &str,
    message: &str,
) -> Result<u64, String> {
    let mut resp = client
        .get(url)
        .header("User-Agent", "West-Desktop/6.37")
        .send()
        .await
        .map_err(|e| format!("No se pudo descargar el componente local: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Error al descargar el componente local (HTTP {}).",
            resp.status().as_u16()
        ));
    }
    let total = resp.content_length().unwrap_or(0);
    let mut file = std::fs::File::create(dest_part)
        .map_err(|e| format!("No se pudo escribir el archivo temporal: {e}"))?;
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("La descarga se interrumpió: {e}"))?
    {
        downloaded += chunk.len() as u64;
        if downloaded > max_bytes {
            let _ = std::fs::remove_file(dest_part);
            return Err("El archivo descargado excede el tamaño esperado.".into());
        }
        file.write_all(&chunk)
            .map_err(|e| format!("Error guardando descarga local: {e}"))?;
        if last_emit.elapsed() >= Duration::from_millis(160) {
            let pct = if total > 0 {
                ((downloaded.saturating_mul(100)) / total).min(99) as u8
            } else {
                0
            };
            emit_progress(
                app,
                PrepareProgressPayload {
                    stage: stage.to_string(),
                    model_id: model_id.to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes: total,
                    percent: pct,
                    message: message.to_string(),
                },
            );
            last_emit = Instant::now();
        }
    }
    file.flush()
        .map_err(|e| format!("Error finalizando descarga local: {e}"))?;
    Ok(downloaded)
}

fn extract_whisper_zip(zip_path: &Path, bin_dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(bin_dir)
        .map_err(|e| format!("No se pudo crear la carpeta del motor local: {e}"))?;
    let file = std::fs::File::open(zip_path)
        .map_err(|e| format!("No se pudo abrir el paquete del motor local: {e}"))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("El paquete del motor local está dañado: {e}"))?;

    let mut found_cli = false;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("No se pudo leer una entrada del paquete: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let raw_name = entry.name().replace('\\', "/");
        if raw_name.contains("..") {
            continue;
        }
        let file_name = match Path::new(&raw_name).file_name().and_then(|n| n.to_str()) {
            Some(n) if !n.is_empty() => n.to_string(),
            _ => continue,
        };
        let lower = file_name.to_ascii_lowercase();
        let keep = lower == "whisper-cli.exe" || lower == "main.exe" || lower.ends_with(".dll");
        if !keep {
            continue;
        }
        let target_name = if lower == "main.exe" {
            "whisper-cli.exe"
        } else {
            &file_name
        };
        if target_name.eq_ignore_ascii_case("whisper-cli.exe") {
            found_cli = true;
        }
        let out_path = bin_dir.join(target_name);
        let mut out_file = std::fs::File::create(&out_path)
            .map_err(|e| format!("No se pudo extraer {target_name}: {e}"))?;
        std::io::copy(&mut entry, &mut out_file)
            .map_err(|e| format!("Error extrayendo {target_name}: {e}"))?;
    }

    if !found_cli || !is_valid_file(&bin_dir.join("whisper-cli.exe"), 100_000) {
        return Err("No se encontró el ejecutable del motor de transcripción en el paquete.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn whisper_asr_status(app: tauri::AppHandle) -> Result<WhisperAsrStatus, String> {
    let root = whisper_root(&app)?;
    Ok(build_status(&root))
}

#[tauri::command]
pub async fn whisper_asr_prepare(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    model_id: String,
) -> Result<WhisperAsrStatus, String> {
    main_only(&window)?;
    let spec = find_model_spec(model_id.trim())
        .ok_or_else(|| "Modelo de transcripción no reconocido.".to_string())?;
    let _guard = prepare_lock().lock().await;
    let root = whisper_root(&app)?;
    let bin_dir = root.join("bin");
    let models_dir = root.join("models");
    std::fs::create_dir_all(&bin_dir).map_err(|e| format!("No se pudo preparar carpeta bin: {e}"))?;
    std::fs::create_dir_all(&models_dir)
        .map_err(|e| format!("No se pudo preparar carpeta de modelos: {e}"))?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(1800))
        .build()
        .map_err(|e| format!("No se pudo iniciar la descarga: {e}"))?;

    // 1. Download whisper-cli.exe (+ DLLs) if missing
    if !is_valid_file(&whisper_bin_path(&root), 100_000) {
        emit_progress(
            &app,
            PrepareProgressPayload {
                stage: "binary".into(),
                model_id: spec.id.into(),
                downloaded_bytes: 0,
                total_bytes: 0,
                percent: 0,
                message: "Descargando motor de transcripción local…".into(),
            },
        );
        let zip_url = resolve_latest_whisper_zip_url(&client).await;
        let zip_part = root.join(format!("whisper-bin-{}.zip.part", uuid::Uuid::new_v4()));
        download_stream(
            &client,
            &zip_url,
            &zip_part,
            180 * 1024 * 1024,
            &app,
            "binary",
            spec.id,
            "Descargando motor de transcripción local…",
        )
        .await?;

        emit_progress(
            &app,
            PrepareProgressPayload {
                stage: "extracting".into(),
                model_id: spec.id.into(),
                downloaded_bytes: 0,
                total_bytes: 0,
                percent: 96,
                message: "Instalando motor local…".into(),
            },
        );
        let zip_clone = zip_part.clone();
        let bin_clone = bin_dir.clone();
        let extract_res = tokio::task::spawn_blocking(move || extract_whisper_zip(&zip_clone, &bin_clone))
            .await
            .map_err(|_| "Error interno instalando el motor local.".to_string())?;
        let _ = std::fs::remove_file(&zip_part);
        extract_res?;
    }

    // 2. Download official GGML Spanish-capable model if missing
    let model_dest = whisper_model_path(&root, spec);
    if !is_valid_file(&model_dest, 10_000_000) {
        let model_url = format!(
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{}",
            spec.filename
        );
        let model_part = models_dir.join(format!("{}.part", spec.filename));
        let _ = std::fs::remove_file(&model_part);
        emit_progress(
            &app,
            PrepareProgressPayload {
                stage: "model".into(),
                model_id: spec.id.into(),
                downloaded_bytes: 0,
                total_bytes: (spec.approx_mb as u64) * 1024 * 1024,
                percent: 0,
                message: format!("Descargando paquete {} (~{} MB)…", spec.label, spec.approx_mb),
            },
        );
        download_stream(
            &client,
            &model_url,
            &model_part,
            1200 * 1024 * 1024,
            &app,
            "model",
            spec.id,
            &format!("Descargando paquete {}…", spec.label),
        )
        .await?;
        if model_dest.exists() {
            let _ = std::fs::remove_file(&model_dest);
        }
        std::fs::rename(&model_part, &model_dest)
            .map_err(|e| format!("No se pudo guardar el paquete de voz local: {e}"))?;
    }

    emit_progress(
        &app,
        PrepareProgressPayload {
            stage: "ready".into(),
            model_id: spec.id.into(),
            downloaded_bytes: 1,
            total_bytes: 1,
            percent: 100,
            message: "Motor local listo para transcribir en español.".into(),
        },
    );

    Ok(build_status(&root))
}

#[tauri::command]
pub fn whisper_asr_cancel(window: tauri::WebviewWindow, request_id: String) -> Result<(), String> {
    main_only(&window)?;
    if let Some(flag) = jobs()
        .lock()
        .map_err(|_| "Motor ocupado.")?
        .get(&request_id)
    {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

fn run_cancellable(
    mut command: Command,
    cancel: &AtomicBool,
    seconds: u64,
    failure: &str,
) -> Result<(), String> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    crate::quiet(&mut command);
    let mut child = command
        .spawn()
        .map_err(|_| format!("{failure} (no se pudo iniciar el proceso)."))?;
    let stderr = child.stderr.take();
    let err_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(s) = stderr {
            let _ = s.take(16384).read_to_end(&mut buf);
        }
        String::from_utf8_lossy(&buf).trim().to_string()
    });
    let started = Instant::now();
    let status = loop {
        if cancel.load(Ordering::Relaxed) || started.elapsed() > Duration::from_secs(seconds) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = err_reader.join();
            return Err(if cancel.load(Ordering::Relaxed) {
                "Transcripción cancelada.".into()
            } else {
                "La transcripción excedió el tiempo máximo permitido.".into()
            });
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(Duration::from_millis(45)),
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = err_reader.join();
                return Err("La transcripción se interrumpió.".into());
            }
        }
    };
    let err_txt = err_reader.join().unwrap_or_default();
    if !status.success() {
        let snippet: String = err_txt.chars().take(180).collect();
        if snippet.is_empty() {
            return Err(format!("{failure} (código {}).", status.code().unwrap_or(-1)));
        }
        return Err(format!("{failure}: {snippet}"));
    }
    Ok(())
}

fn is_special_whisper_token(raw: &str) -> bool {
    let t = raw.trim();
    if t.is_empty() {
        return true;
    }
    let lower = t.to_lowercase();
    if (t.starts_with("[_") && t.ends_with(']'))
        || lower == "[blank_audio]"
        || lower == "[silence]"
        || lower == "[silencio]"
        || lower == "(silencio)"
        || lower == "[música]"
        || lower == "[musica]"
        || lower == "(música)"
        || lower == "(musica)"
        || lower == "[risas]"
        || lower == "(risas)"
        || lower == "[aplausos]"
        || lower == "(aplausos)"
    {
        return true;
    }
    false
}

fn clean_segment_text(raw: &str) -> String {
    let mut s = raw.replace('\n', " ").replace('\r', " ");
    for tag in [
        "[BLANK_AUDIO]",
        "[SILENCE]",
        "[SILENCIO]",
        "[MÚSICA]",
        "[MUSICA]",
        "(música)",
        "(musica)",
        "(silencio)",
        "[risas]",
        "(risas)",
        "[aplausos]",
        "(aplausos)",
        "♪",
    ] {
        s = s.replace(tag, " ");
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_for_dedup(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() || c.is_whitespace() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_hallucinated_spanish_segment(text: &str) -> bool {
    let norm = normalize_for_dedup(text);
    if norm.is_empty() {
        return true;
    }
    // Well-known Whisper phantom YouTube/subtitle credits generated over silence or mic hiss
    const PHANTOM_PATTERNS: &[&str] = &[
        "subtitulos realizados por",
        "subtítulos realizados por",
        "subtitulos por la comunidad",
        "subtítulos por la comunidad",
        "amara org",
        "traducido por",
        "gracias por ver el video",
        "gracias por ver este video",
        "gracias por ver el vídeo",
        "suscribete al canal",
        "suscríbete al canal",
        "no olvides suscribirte",
        "dale like y suscribete",
        "dale like y suscríbete",
        "fin de la transmision",
        "fin de la transmisión",
        "copyright",
    ];
    let word_count = norm.split_whitespace().count();
    if word_count <= 14 && PHANTOM_PATTERNS.iter().any(|pat| norm.contains(pat)) {
        return true;
    }
    // Single-word degenerate loop inside one segment (e.g. "sí sí sí sí sí")
    let words: Vec<&str> = norm.split_whitespace().collect();
    if words.len() >= 5 {
        let mut run = 1usize;
        for w in words.windows(2) {
            if w[0] == w[1] {
                run += 1;
                if run >= 4 {
                    return true;
                }
            } else {
                run = 1;
            }
        }
    }
    // 2- or 3-word phrase looping 3+ consecutive times inside one segment
    for n in [2usize, 3usize] {
        if words.len() >= n * 3 {
            for start in 0..=(words.len() - n * 3) {
                let pat = &words[start..start + n];
                let mut repeats = 1usize;
                let mut idx = start + n;
                while idx + n <= words.len() && &words[idx..idx + n] == pat {
                    repeats += 1;
                    idx += n;
                }
                if repeats >= 3 {
                    return true;
                }
            }
        }
    }
    false
}

fn has_low_speech_token_confidence(tokens: &[Value]) -> bool {
    let (sum, count) = tokens
        .iter()
        .filter_map(|token| {
            let text = token.get("text")?.as_str()?;
            if is_special_whisper_token(text) || !text.chars().any(char::is_alphanumeric) {
                return None;
            }
            token.get("p")?.as_f64()
        })
        .fold((0.0, 0), |(sum, count), p| (sum + p, count + 1));
    count >= 2 && sum / f64::from(count) < 0.35
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptWord {
    pub start_sec: f64,
    pub end_sec: f64,
    pub text: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSegment {
    pub start_sec: f64,
    pub end_sec: f64,
    pub text: String,
    pub words: Vec<TranscriptWord>,
}

/// Parse whisper.cpp `-ojf` (full JSON) output into clean segments with word-level timestamps.
pub fn parse_whisper_ojf_json(raw: &str, engine_id: &str) -> Result<Value, String> {
    let root: Value = serde_json::from_str(raw)
        .map_err(|_| "No se pudo interpretar el resultado de la transcripción.".to_string())?;
    let items = root
        .get("transcription")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "El motor local no devolvió segmentos de transcripción.".to_string())?;

    let mut segments: Vec<TranscriptSegment> = Vec::new();
    let mut full_parts: Vec<String> = Vec::new();
    for item in items {
        let seg_start = item
            .pointer("/offsets/from")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0)
            / 1000.0;
        let seg_end = item
            .pointer("/offsets/to")
            .and_then(|v| v.as_f64())
            .unwrap_or(seg_start * 1000.0)
            / 1000.0;
        let raw_text = item.get("text").and_then(|v| v.as_str()).unwrap_or("");
        let clean = clean_segment_text(raw_text);
        let tokens = item
            .get("tokens")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        if clean.is_empty()
            || is_special_whisper_token(&clean)
            || !clean.chars().any(char::is_alphanumeric)
            || (has_low_speech_token_confidence(tokens) && is_hallucinated_spanish_segment(&clean))
        {
            continue;
        }

        if segments.last().is_some_and(|last| {
            last.start_sec == seg_start && last.end_sec == seg_end && last.text == clean
        }) {
            continue;
        }

        // Reconstruct word-level timestamps from whisper.cpp `tokens` array
        let mut words: Vec<TranscriptWord> = Vec::new();
        if !tokens.is_empty() {
            for tok in tokens {
                let piece = tok.get("text").and_then(|v| v.as_str()).unwrap_or("");
                if piece.is_empty() || is_special_whisper_token(piece) {
                    continue;
                }
                let t_from = tok
                    .pointer("/offsets/from")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(seg_start * 1000.0)
                    / 1000.0;
                let t_to = tok
                    .pointer("/offsets/to")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(t_from * 1000.0)
                    / 1000.0;
                let starts_new = piece.starts_with(' ')
                    || piece.starts_with('\u{2581}')
                    || words.is_empty();
                let trimmed = piece.trim_start_matches([' ', '\u{2581}']).trim();
                if trimmed.is_empty() {
                    continue;
                }
                if starts_new {
                    words.push(TranscriptWord {
                        start_sec: t_from.max(0.0),
                        end_sec: t_to.max(t_from),
                        text: trimmed.to_string(),
                    });
                } else if let Some(last) = words.last_mut() {
                    last.text.push_str(trimmed);
                    last.end_sec = last.end_sec.max(t_to);
                }
            }
        }

        full_parts.push(clean.clone());
        segments.push(TranscriptSegment {
            start_sec: seg_start.max(0.0),
            end_sec: seg_end.max(seg_start),
            text: clean,
            words,
        });
    }

    Ok(json!({
        "text": full_parts.join(" "),
        "segments": segments,
        "language": "es",
        "engine": format!("whisper-{engine_id}"),
    }))
}

#[tauri::command]
pub async fn whisper_local_transcribe(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    request_id: String,
    audio_base64: String,
    model_id: Option<String>,
) -> Result<Value, String> {
    main_only(&window)?;
    if uuid::Uuid::parse_str(&request_id).is_err() || audio_base64.len() > 96 * 1024 * 1024 {
        return Err("Grabación fuera de los límites admitidos.".into());
    }
    let root = whisper_root(&app)?;
    let cli_bin = whisper_bin_path(&root);
    if !is_valid_file(&cli_bin, 100_000) {
        return Err("El motor de transcripción local aún no está instalado.".into());
    }

    let chosen_spec = if let Some(ref req) = model_id {
        let s = find_model_spec(req.trim())
            .ok_or_else(|| "Modelo de transcripción no reconocido.".to_string())?;
        if !is_valid_file(&whisper_model_path(&root, s), 10_000_000) {
            return Err(format!("El paquete {} aún no está descargado.", s.label));
        }
        s
    } else {
        ["large-v3-turbo", "small", "base"]
            .iter()
            .filter_map(|id| find_model_spec(id))
            .find(|s| is_valid_file(&whisper_model_path(&root, s), 10_000_000))
            .ok_or_else(|| "No hay ningún paquete de idioma español descargado.".to_string())?
    };
    let model_path = whisper_model_path(&root, chosen_spec);
    let chosen_id = chosen_spec.id.to_string();

    let flag = Arc::new(AtomicBool::new(false));
    {
        let mut active = jobs().lock().map_err(|_| "Motor ocupado.")?;
        if active.len() >= 2 {
            return Err("Ya hay una transcripción local en curso.".into());
        }
        active.insert(request_id.clone(), flag.clone());
    }

    let id = request_id.clone();
    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(audio_base64.trim())
            .map_err(|_| "No se pudo leer el audio grabado.".to_string())?;
        if bytes.is_empty() || bytes.len() > 72 * 1024 * 1024 {
            return Err("La grabación está vacía o supera el tamaño máximo.".into());
        }
        let temp_path = std::env::temp_dir().join(format!("west-whisper-{id}"));
        std::fs::create_dir_all(&temp_path).map_err(|_| "No se pudo preparar el audio.")?;
        let temp = TempDir(temp_path);
        let input = temp.0.join("input.audio");
        let wav = temp.0.join("voice.wav");
        let out_prefix = temp.0.join("transcript");
        std::fs::write(&input, bytes).map_err(|_| "No se pudo preparar el audio.")?;

        // Speech-optimized 16kHz mono PCM preprocessing with loudness normalization
        // so quiet microphone recordings don't trigger Whisper silence hallucinations.
        let ffmpeg_bin = crate::resolve_binary(&app_clone, "ffmpeg")?;
        let filter_chains: &[Option<&str>] = &[
            Some("highpass=f=80,lowpass=f=7600,loudnorm=I=-16:TP=-1.5:LRA=11"),
            Some("highpass=f=80,dynaudnorm=f=150:g=15"),
            None,
        ];
        let mut decoded = false;
        let mut last_decode_err = String::from("No se pudo leer el audio grabado");
        for chain in filter_chains {
            if flag.load(Ordering::Relaxed) {
                return Err("Transcripción cancelada.".into());
            }
            let mut cmd = Command::new(&ffmpeg_bin);
            // Decode one second past the limit so oversized inputs cannot succeed with a partial result.
            cmd.args(["-nostdin", "-v", "error", "-threads", "2", "-i"])
                .arg(&input)
                .arg("-t")
                .arg((MAX_WHISPER_SECONDS + 1).to_string())
                .args(["-vn", "-map_metadata", "-1"]);
            if let Some(af) = chain {
                cmd.args(["-af", af]);
            }
            cmd.args(["-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-y"])
                .arg(&wav);
            match run_cancellable(cmd, &flag, 90, "No se pudo decodificar el audio") {
                Ok(()) => {
                    decoded = true;
                    break;
                }
                Err(e) => {
                    if flag.load(Ordering::Relaxed) {
                        return Err("Transcripción cancelada.".into());
                    }
                    last_decode_err = e;
                }
            }
        }
        if !decoded {
            return Err(last_decode_err);
        }
        let decoded_bytes = std::fs::metadata(&wav)
            .map_err(|_| "El motor local no pudo leer el audio preparado.")?
            .len();
        guard_decoded_audio_size(decoded_bytes)?;

        let threads = std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 6))
            .unwrap_or(4)
            .to_string();

        // High-precision Spanish decoding: beam search (-bs 5 -bo 5), no cross-segment hallucination carry-over (-mc 0),
        // strict no-speech threshold (-nth 0.6) & entropy/logprob guards.
        let mut whisper = Command::new(&cli_bin);
        whisper
            .current_dir(cli_bin.parent().unwrap_or(&root))
            .args(["-m"])
            .arg(&model_path)
            .args(["-f"])
            .arg(&wav)
            .args(["-l", "es", "-ojf", "-of"])
            .arg(&out_prefix)
            .args([
                "-t",
                &threads,
                "--no-prints",
                "-sow",
                "-bs",
                "5",
                "-bo",
                "5",
                "-mc",
                "0",
                "-nth",
                "0.6",
                "-et",
                "2.2",
                "-lpt",
                "-0.8",
                "--suppress-nst",
                "--prompt",
                "Transcripción clara y fiel en español con ortografía, acentos y puntuación natural.",
            ]);
        if let Err(primary_err) = run_cancellable(whisper, &flag, 900, "Error durante la transcripción local") {
            if flag.load(Ordering::Relaxed) {
                return Err("Transcripción cancelada.".into());
            }
            // Compatibility fallback in case an older whisper-cli binary doesn't support a newer flag
            let mut compat = Command::new(&cli_bin);
            compat
                .current_dir(cli_bin.parent().unwrap_or(&root))
                .args(["-m"])
                .arg(&model_path)
                .args(["-f"])
                .arg(&wav)
                .args(["-l", "es", "-ojf", "-of"])
                .arg(&out_prefix)
                .args(["-t", &threads, "--no-prints", "-sow", "-mc", "0"]);
            run_cancellable(compat, &flag, 900, &primary_err)?;
        }

        let json_path = temp.0.join("transcript.json");
        let raw_json = std::fs::read_to_string(&json_path)
            .map_err(|_| "El motor local no generó archivo de transcripción.".to_string())?;
        parse_whisper_ojf_json(&raw_json, &chosen_id)
    })
    .await
    .map_err(|_| "La transcripción local se detuvo inesperadamente.".to_string())?;

    if let Ok(mut active) = jobs().lock() {
        active.remove(&request_id);
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_whisper_ojf_segments_and_words() {
        let sample = r#"{
          "transcription": [
            {
              "offsets": { "from": 0, "to": 2400 },
              "text": " Hola clase, bienvenidos.",
              "tokens": [
                { "text": "[_BEG_]", "offsets": { "from": 0, "to": 0 } },
                { "text": " Hola", "offsets": { "from": 100, "to": 500 } },
                { "text": " cl", "offsets": { "from": 500, "to": 700 } },
                { "text": "ase,", "offsets": { "from": 700, "to": 1100 } },
                { "text": " bienvenidos.", "offsets": { "from": 1150, "to": 2350 } }
              ]
            },
            {
              "offsets": { "from": 2500, "to": 3000 },
              "text": " [BLANK_AUDIO] ",
              "tokens": []
            }
          ]
        }"#;
        let parsed = parse_whisper_ojf_json(sample, "small").expect("should parse");
        assert_eq!(parsed["text"], "Hola clase, bienvenidos.");
        assert_eq!(parsed["language"], "es");
        assert_eq!(parsed["engine"], "whisper-small");
        let segs = parsed["segments"].as_array().unwrap();
        assert_eq!(segs.len(), 1);
        let words = segs[0]["words"].as_array().unwrap();
        assert_eq!(words.len(), 3);
        assert_eq!(words[0]["text"], "Hola");
        assert_eq!(words[1]["text"], "clase,");
        assert_eq!(words[2]["text"], "bienvenidos.");
    }

    #[test]
    fn filters_special_tokens_and_spanish_hallucinations() {
        assert!(is_special_whisper_token("[_BEG_]"));
        assert!(is_special_whisper_token("[BLANK_AUDIO]"));
        assert!(is_special_whisper_token("(música)"));
        assert!(!is_special_whisper_token("ecuación"));

        assert!(is_hallucinated_spanish_segment("Subtítulos realizados por la comunidad de Amara.org"));
        assert!(is_hallucinated_spanish_segment("Gracias por ver el video, suscríbete al canal."));
        assert!(is_hallucinated_spanish_segment("sí sí sí sí sí"));
        assert!(is_hallucinated_spanish_segment("por favor por favor por favor"));
        assert!(!is_hallucinated_spanish_segment("Hoy revisaremos el teorema fundamental del cálculo."));
    }

    #[test]
    fn drops_low_confidence_phantoms_and_non_speech_tags() {
        let sample = r#"{
          "transcription": [
            { "offsets": { "from": 0, "to": 2000 }, "text": " Subtítulos realizados por la comunidad de Amara.org", "tokens": [
                { "text": " Subtítulos", "p": 0.11 }, { "text": " realizados", "p": 0.19 }
            ] },
            { "offsets": { "from": 2000, "to": 5000 }, "text": " La derivada mide la razón de cambio.", "tokens": [] },
            { "offsets": { "from": 5000, "to": 6000 }, "text": " Gracias por ver este video.", "tokens": [
                { "text": " Gracias", "p": 0.17 }, { "text": " video", "p": 0.13 }
            ] },
            { "offsets": { "from": 6000, "to": 7000 }, "text": " (música) ", "tokens": [] }
          ]
        }"#;
        let parsed = parse_whisper_ojf_json(sample, "large-v3-turbo").expect("should parse");
        assert_eq!(parsed["text"], "La derivada mide la razón de cambio.");
        assert_eq!(parsed["segments"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn preserves_spoken_spanish_phrases_repetitions_and_punctuation() {
        let sample = r#"{
          "transcription": [
            { "offsets": { "from": 0, "to": 2000 }, "text": " Traducido por Marta, con copyright vigente.", "tokens": [
                { "text": " Traducido", "p": 0.94 }, { "text": " copyright", "p": 0.86 }
            ] },
            { "offsets": { "from": 2000, "to": 3000 }, "text": " Sí sí sí sí sí.", "tokens": [] },
            { "offsets": { "from": 3000, "to": 3500 }, "text": " Uno.", "tokens": [] },
            { "offsets": { "from": 3500, "to": 4000 }, "text": " Uno.", "tokens": [] },
            { "offsets": { "from": 4000, "to": 4500 }, "text": " Uno.", "tokens": [] },
            { "offsets": { "from": 4500, "to": 5000 }, "text": " ¿Listos?", "tokens": [
                { "text": " ¿", "offsets": { "from": 4500, "to": 4500 } },
                { "text": "Listos", "offsets": { "from": 4500, "to": 4970 } },
                { "text": "?", "offsets": { "from": 4970, "to": 5000 } }
            ] }
          ]
        }"#;
        let parsed = parse_whisper_ojf_json(sample, "base").unwrap();
        assert_eq!(
            parsed["text"],
            "Traducido por Marta, con copyright vigente. Sí sí sí sí sí. Uno. Uno. Uno. ¿Listos?"
        );
        let words = parsed["segments"][5]["words"].as_array().unwrap();
        assert_eq!(words[0]["text"], "¿Listos?");
        assert_eq!(words[0]["endSec"], 5.0);
    }

    #[test]
    fn decoded_audio_limit_accepts_sixty_minutes_and_rejects_truncation_sentinel() {
        let one_hour_pcm_with_header = 3600 * 32_000 + 78;
        assert!(guard_decoded_audio_size(one_hour_pcm_with_header).is_ok());
        let error = guard_decoded_audio_size(one_hour_pcm_with_header + 32_000).unwrap_err();
        assert!(error.contains("60 minutos"));
    }
}
