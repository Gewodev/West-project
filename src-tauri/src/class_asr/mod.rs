//! Transcription of complete classes on this computer, without accounts and
//! without a length limit. The recognizer lives in a child process (`worker`),
//! its files in the app data folder (`store`), and this module starts, feeds
//! and stops the jobs.
//!
//! A job always ends with exactly one `done`, `cancelled` or `error` event.

mod store;
pub mod worker;

use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc, Arc, Mutex, MutexGuard,
    },
};
use tauri::{ipc::Channel, Manager};

/// Live audio waiting for the recognizer: ten minutes of 16 kHz mono.
const MAX_WAITING_BYTES: usize = 10 * 60 * 32_000;
const LIVE_IS_LATE: &str =
    "Este equipo no alcanza a transcribir en vivo. La grabación sigue y podrás transcribirla al terminar.";

struct Job {
    worker: Child,
    decoder: Option<Child>,
    /// Only live jobs have it. Dropping it ends the audio.
    live: Option<mpsc::Sender<Vec<u8>>>,
    waiting: Arc<AtomicUsize>,
    /// Why West stopped it, when West did.
    stopped: Option<Value>,
}

impl Job {
    fn stop(&mut self, reason: Value) {
        self.stopped.get_or_insert(reason);
        self.live = None;
        for child in self.decoder.iter_mut().chain([&mut self.worker]) {
            let _ = child.kill();
        }
    }
}

static JOBS: Mutex<Option<HashMap<String, Job>>> = Mutex::new(None);
static DOWNLOADS: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);
static ONE_DOWNLOAD: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static AWAKE: Mutex<Option<mpsc::Sender<()>>> = Mutex::new(None);

fn locked<T>(mutex: &'static Mutex<T>) -> MutexGuard<'static, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn main_only(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("La transcripción solo está disponible en la ventana principal.".into())
    }
}

/// Identifiers become file names, so only our own UUIDs are accepted.
fn checked_id(id: &str) -> Result<String, String> {
    uuid::Uuid::parse_str(id).map(|id| id.to_string()).map_err(|_| "Identificador no válido.".into())
}

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|_| "No se pudo localizar la carpeta de datos de West.".into())
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("asr-clases"))
}

/// Engine of West 6.55 and earlier. It is only removed when the user asks.
fn old_engine(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("whisper"))
}

fn upload_path(id: &str) -> PathBuf {
    std::env::temp_dir().join(format!("west-clase-{id}.audio"))
}

fn model(id: &str) -> Result<&'static store::Model, String> {
    store::model(id).ok_or_else(|| "Modelo de voz desconocido.".into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    id: &'static str,
    bytes: u64,
    ready: bool,
    pending_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    models: Vec<ModelStatus>,
    old_engine_bytes: u64,
}

fn status(app: &tauri::AppHandle) -> Result<Status, String> {
    let root = root(app)?;
    Ok(Status {
        models: store::MODELS
            .iter()
            .map(|model| ModelStatus {
                id: model.id,
                bytes: model.asset.bytes,
                ready: store::is_ready(&root, model),
                pending_bytes: store::pending(&root, model),
            })
            .collect(),
        old_engine_bytes: store::folder_bytes(&old_engine(app)?),
    })
}

#[tauri::command]
pub async fn class_asr_status(app: tauri::AppHandle) -> Result<Status, String> {
    status(&app)
}

#[tauri::command]
pub async fn class_asr_prepare(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request_id: String,
    model_id: String,
    on_progress: Channel<Value>,
) -> Result<Status, String> {
    main_only(&window)?;
    let id = checked_id(&request_id)?;
    let model = model(&model_id)?;
    let cancel = Arc::new(AtomicBool::new(false));
    locked(&DOWNLOADS).get_or_insert_default().insert(id.clone(), cancel.clone());
    let result = async {
        let _turn = ONE_DOWNLOAD.lock().await;
        let last_percent = AtomicUsize::new(usize::MAX);
        store::prepare(&root(&app)?, model, &cancel, &|done, total| {
            // The screen shows whole percents: sending every chunk would flood it.
            let percent = (done * 100 / total.max(1)) as usize;
            if last_percent.swap(percent, Ordering::Relaxed) != percent {
                let _ = on_progress.send(json!({ "doneBytes": done, "totalBytes": total }));
            }
        })
        .await
    }
    .await;
    locked(&DOWNLOADS).get_or_insert_default().remove(&id);
    result.and_then(|_| status(&app))
}

/// Removes a model, or the engine of earlier versions when no model is named.
#[tauri::command]
pub async fn class_asr_remove(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    model_id: Option<String>,
) -> Result<Status, String> {
    main_only(&window)?;
    match model_id {
        Some(id) => {
            if locked(&JOBS).as_ref().is_some_and(|jobs| !jobs.is_empty()) {
                return Err("Espera a que termine la transcripción en curso.".into());
            }
            store::remove_model(&root(&app)?, model(&id)?)?;
        }
        None => {
            let folder = old_engine(&app)?;
            if folder.is_dir() {
                std::fs::remove_dir_all(folder).map_err(|error| format!("No se pudo borrar el motor anterior ({error})."))?;
            }
        }
    }
    status(&app)
}

/// Bytes of a raw request. Without the fast channel the webview sends numbers.
fn raw_body(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        tauri::ipc::InvokeBody::Json(value) => {
            serde_json::from_value(value.clone()).map_err(|_| "No se recibió el audio.".into())
        }
    }
}

fn header(request: &tauri::ipc::Request<'_>, name: &str) -> Option<String> {
    request.headers().get(name)?.to_str().ok().map(str::to_owned)
}

/// Receives a recording in pieces, so a three hour class never has to fit in a
/// single message. The piece at position 0 starts the file again.
#[tauri::command]
pub async fn class_asr_upload(window: tauri::WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    main_only(&window)?;
    let id = checked_id(&header(&request, "x-west-id").unwrap_or_default())?;
    let position: u64 = header(&request, "x-west-position").and_then(|v| v.parse().ok()).unwrap_or(0);
    append(&upload_path(&id), position, &raw_body(&request)?)
}

fn append(path: &Path, position: u64, bytes: &[u8]) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("No se pudo preparar el audio ({error}).");
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(position > 0)
        .truncate(position == 0)
        .open(path)
        .map_err(failed)?;
    if file.metadata().map_err(failed)?.len() != position {
        return Err("El audio llegó incompleto. Vuelve a intentarlo.".into());
    }
    file.write_all(bytes).map_err(failed)
}

fn half_the_cores(most: usize) -> usize {
    (std::thread::available_parallelism().map_or(4, |n| n.get()) / 2).clamp(2, most)
}

/// No window, and below the priority of what the student is using.
fn in_background(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x4000;
        command.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
    }
    command
}

fn worker_command(root: &Path, model: &store::Model, threads: usize, start: &str) -> Result<Command, String> {
    if !store::is_ready(root, model) {
        return Err("El motor de voz todavía no está preparado.".into());
    }
    if !store::runtime_is_genuine(root) {
        return Err("El motor de voz fue modificado por otro programa. Prepáralo de nuevo.".into());
    }
    let program = std::env::current_exe().map_err(|_| "No se pudo iniciar el motor de voz.".to_string())?;
    let mut command = Command::new(program);
    command
        .arg(worker::FLAG)
        .arg(store::runtime_dir(root))
        .arg(root.join(model.asset.file))
        .arg(store::detector_path(root))
        .args(["es", &threads.to_string(), start]);
    Ok(command)
}

/// Starts the processes and forwards what the worker writes until it ends.
fn launch(
    id: String,
    mut command: Command,
    decoder: Option<Command>,
    upload: Option<PathBuf>,
    send: impl Fn(Value) + Send + 'static,
) -> Result<(), String> {
    let failed = |_| "No se pudo iniciar el motor de voz.".to_string();
    let mut jobs = locked(&JOBS);
    let jobs = jobs.get_or_insert_default();
    if jobs.contains_key(&id) {
        return Err("Esta transcripción ya está en curso.".into());
    }
    let mut decoder = match decoder {
        Some(mut decoder) => Some(
            in_background(&mut decoder)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| "No se pudo leer la grabación.".to_string())?,
        ),
        None => None,
    };
    let input = match decoder.as_mut().and_then(|decoder| decoder.stdout.take()) {
        Some(audio) => Stdio::from(audio),
        None => Stdio::piped(),
    };
    let mut worker = in_background(&mut command)
        .stdin(input)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| {
            if let Some(decoder) = decoder.as_mut() {
                let _ = decoder.kill();
                let _ = decoder.wait();
            }
            failed(error)
        })?;
    let output = worker.stdout.take().ok_or_else(|| "No se pudo iniciar el motor de voz.".to_string())?;
    let waiting = Arc::new(AtomicUsize::new(0));
    let live = worker.stdin.take().map(|mut stdin| {
        let (sender, receiver) = mpsc::channel::<Vec<u8>>();
        let waiting = waiting.clone();
        // The recognizer stops reading while it thinks: this thread waits for it.
        std::thread::spawn(move || {
            for audio in receiver {
                let written = stdin.write_all(&audio);
                waiting.fetch_sub(audio.len(), Ordering::Relaxed);
                if written.is_err() {
                    break;
                }
            }
        });
        sender
    });
    jobs.insert(id.clone(), Job { worker, decoder, live, waiting, stopped: None });

    std::thread::spawn(move || {
        let mut last = None;
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            let Ok(event) = serde_json::from_str::<Value>(&line) else { continue };
            if matches!(event["type"].as_str(), Some("done" | "error")) {
                last = Some(event);
            } else {
                send(event);
            }
        }
        let job = locked(&JOBS).as_mut().and_then(|jobs| jobs.remove(&id));
        if let Some(mut job) = job {
            let _ = job.worker.wait();
            let readable = job.decoder.as_mut().is_none_or(|decoder| {
                let _ = decoder.kill();
                decoder.wait().is_ok_and(|status| status.success())
            });
            if let Some(stopped) = job.stopped {
                last = Some(stopped);
            } else if !readable && last.as_ref().is_some_and(|event| event["durationSec"] == 0.0) {
                last = Some(json!({ "type": "error", "message": "No se pudo leer el audio de esta grabación." }));
            }
        }
        if let Some(upload) = upload {
            let _ = std::fs::remove_file(upload);
        }
        send(last.unwrap_or_else(|| json!({ "type": "error", "message": "El motor de voz se cerró de forma inesperada. Lo transcrito hasta aquí se conserva." })));
    });
    Ok(())
}

/// Transcribes the uploaded recording from `start_sec` on.
#[tauri::command]
pub async fn class_asr_transcribe(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request_id: String,
    model_id: String,
    start_sec: f64,
    on_event: Channel<Value>,
) -> Result<(), String> {
    main_only(&window)?;
    let id = checked_id(&request_id)?;
    let upload = upload_path(&id);
    let command = worker_command(&root(&app)?, model(&model_id)?, half_the_cores(6), &format!("{:.0}", start_sec.max(0.0) * 1000.0))?;
    let mut decoder = Command::new(crate::resolve_binary(&app, "ffmpeg")?);
    decoder
        .args(["-nostdin", "-v", "error", "-i"])
        .arg(&upload)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"]);
    launch(id, command, Some(decoder), Some(upload), move |event| {
        let _ = on_event.send(event);
    })
}

/// Transcribes the audio that `class_asr_live_push` sends while it is recorded.
#[tauri::command]
pub async fn class_asr_live_start(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request_id: String,
    model_id: String,
    on_event: Channel<Value>,
) -> Result<(), String> {
    main_only(&window)?;
    let command = worker_command(&root(&app)?, model(&model_id)?, half_the_cores(4), worker::LIVE)?;
    launch(checked_id(&request_id)?, command, None, None, move |event| {
        let _ = on_event.send(event);
    })
}

#[tauri::command]
pub fn class_asr_live_push(window: tauri::WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    main_only(&window)?;
    push(&header(&request, "x-west-id").unwrap_or_default(), raw_body(&request)?)
}

fn push(id: &str, audio: Vec<u8>) -> Result<(), String> {
    let mut jobs = locked(&JOBS);
    let Some(job) = jobs.as_mut().and_then(|jobs| jobs.get_mut(id)) else {
        return Err("La transcripción en vivo ya terminó.".into());
    };
    if job.live.is_none() {
        return Err("La transcripción en vivo ya terminó.".into());
    }
    if job.waiting.fetch_add(audio.len(), Ordering::Relaxed) + audio.len() > MAX_WAITING_BYTES {
        job.stop(json!({ "type": "error", "message": LIVE_IS_LATE }));
        return Err(LIVE_IS_LATE.into());
    }
    if let Some(live) = &job.live {
        let _ = live.send(audio);
    }
    Ok(())
}

/// No more audio will come: the worker finishes what it has and says `done`.
#[tauri::command]
pub fn class_asr_live_finish(window: tauri::WebviewWindow, request_id: String) -> Result<(), String> {
    main_only(&window)?;
    if let Some(job) = locked(&JOBS).as_mut().and_then(|jobs| jobs.get_mut(&request_id)) {
        job.live = None;
    }
    Ok(())
}

#[tauri::command]
pub fn class_asr_cancel(window: tauri::WebviewWindow, request_id: String) -> Result<(), String> {
    main_only(&window)?;
    let id = checked_id(&request_id)?;
    if let Some(cancel) = locked(&DOWNLOADS).as_ref().and_then(|downloads| downloads.get(&id)) {
        cancel.store(true, Ordering::Relaxed);
    }
    match locked(&JOBS).as_mut().and_then(|jobs| jobs.get_mut(&id)) {
        Some(job) => job.stop(json!({ "type": "cancelled" })),
        // Cancelled between the upload and the start.
        None => {
            let _ = std::fs::remove_file(upload_path(&id));
        }
    }
    Ok(())
}

/// Saves a copy that any phone or player opens. The format is the extension.
#[tauri::command]
pub async fn class_audio_export(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request_id: String,
    path: String,
) -> Result<(), String> {
    main_only(&window)?;
    let upload = upload_path(&checked_id(&request_id)?);
    let target = PathBuf::from(path);
    let extension = target.extension().and_then(|e| e.to_str()).unwrap_or_default().to_lowercase();
    let encoding: &[&str] = match extension.as_str() {
        "m4a" => &["-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart"],
        "wav" => &["-c:a", "pcm_s16le"],
        _ => return Err("Formato de audio no admitido.".into()),
    };
    let mut encoder = Command::new(crate::resolve_binary(&app, "ffmpeg")?);
    encoder
        .args(["-nostdin", "-v", "error", "-y", "-i"])
        .arg(&upload)
        .arg("-vn")
        .args(encoding)
        .arg(&target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let saved = tokio::task::spawn_blocking(move || in_background(&mut encoder).status().is_ok_and(|status| status.success()))
        .await
        .unwrap_or(false);
    let _ = std::fs::remove_file(upload);
    if saved {
        Ok(())
    } else {
        let _ = std::fs::remove_file(target);
        Err("No se pudo guardar el audio en ese lugar.".into())
    }
}

/// Windows must not go to sleep in the middle of a class. The screen may.
#[tauri::command]
pub fn class_keep_awake(window: tauri::WebviewWindow, on: bool) -> Result<(), String> {
    main_only(&window)?;
    let mut awake = locked(&AWAKE);
    if !on {
        *awake = None;
    } else if awake.is_none() {
        let (sender, receiver) = mpsc::channel::<()>();
        // Windows ties the request to the thread that makes it.
        std::thread::spawn(move || {
            set_awake(true);
            let _ = receiver.recv();
            set_awake(false);
        });
        *awake = Some(sender);
    }
    Ok(())
}

fn set_awake(_on: bool) {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
        SetThreadExecutionState(if _on { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS });
    }
}

/// The main window closed: nothing may keep working behind.
pub fn stop_all() {
    *locked(&AWAKE) = None;
    for cancel in locked(&DOWNLOADS).iter().flat_map(HashMap::values) {
        cancel.store(true, Ordering::Relaxed);
    }
    for job in locked(&JOBS).iter_mut().flat_map(HashMap::values_mut) {
        job.stop(json!({ "type": "cancelled" }));
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::Duration;

    fn shell(script: &str) -> Command {
        let mut command = Command::new("sh");
        command.args(["-c", script]);
        command
    }

    fn events(start: impl FnOnce(mpsc::Sender<Value>)) -> Vec<Value> {
        let (sender, receiver) = mpsc::channel();
        start(sender);
        let mut events = Vec::new();
        while let Ok(event) = receiver.recv_timeout(Duration::from_secs(10)) {
            events.push(event);
        }
        events
    }

    fn sender(events: mpsc::Sender<Value>) -> impl Fn(Value) + Send + 'static {
        move |event| {
            let _ = events.send(event);
        }
    }

    #[test]
    fn a_worker_that_dies_is_reported_and_its_text_kept() {
        let got = events(|tx| launch("muere".into(), shell(r#"echo '{"type":"piece"}'; exit 3"#), None, None, sender(tx)).unwrap());
        assert_eq!(got.len(), 2);
        assert_eq!((got[0]["type"].as_str(), got[1]["type"].as_str()), (Some("piece"), Some("error")));
    }

    #[test]
    fn unreadable_audio_is_not_an_empty_transcript() {
        let got = events(|tx| {
            launch("roto".into(), shell(r#"cat >/dev/null; echo '{"type":"done","durationSec":0.0}'"#), Some(shell("exit 1")), None, sender(tx)).unwrap()
        });
        assert_eq!(got[0]["message"], "No se pudo leer el audio de esta grabación.");
    }

    #[test]
    fn live_audio_arrives_in_order_and_ends_when_asked() {
        let got = events(|tx| {
            launch("vivo".into(), shell(r#"echo "{\"type\":\"done\",\"text\":\"$(cat)\"}""#), None, None, sender(tx)).unwrap();
            push("vivo", b"uno ".to_vec()).unwrap();
            push("vivo", b"dos".to_vec()).unwrap();
            locked(&JOBS).as_mut().unwrap().get_mut("vivo").unwrap().live = None;
        });
        assert_eq!(got, [json!({ "type": "done", "text": "uno dos" })]);
        assert!(push("vivo", vec![0]).is_err());
    }

    #[test]
    fn a_computer_that_falls_behind_stops_the_live_text() {
        let got = events(|tx| {
            launch("lento".into(), shell("exec sleep 30"), None, None, sender(tx)).unwrap();
            assert!(push("lento", vec![0; MAX_WAITING_BYTES]).is_ok());
            assert_eq!(push("lento", vec![0; 2]).unwrap_err(), LIVE_IS_LATE);
        });
        assert_eq!(got, [json!({ "type": "error", "message": LIVE_IS_LATE })]);
    }

    #[test]
    fn an_upload_with_a_missing_piece_is_refused() {
        let path = upload_path(&uuid::Uuid::new_v4().to_string());
        append(&path, 0, b"abc").unwrap();
        append(&path, 3, b"def").unwrap();
        assert!(append(&path, 9, b"xyz").is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"abcdef");
        append(&path, 0, b"z").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"z");
        let _ = std::fs::remove_file(path);
    }
}
