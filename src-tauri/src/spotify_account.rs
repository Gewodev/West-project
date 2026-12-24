use axum::{
    extract::Query,
    response::{Html, IntoResponse},
    routing::get,
    Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, watch, Mutex};

const DEFAULT_SPOTIFY_CLIENT_ID: &str = "4169a063370e40cbbc7ebc85ac18ecde";
const SPOTIFY_REDIRECT: &str = "http://127.0.0.1:47184/spotify-auth";
const SPOTIFY_SCOPES: &str = "user-read-private user-library-read playlist-read-private playlist-read-collaborative user-top-read";
const AUTH_CANCELLED_ERROR: &str = "Conexión con Spotify cancelada.";

type CallbackHandle = (
    u64,
    oneshot::Sender<()>,
    tokio::task::JoinHandle<Result<(), std::io::Error>>,
);

#[derive(Default)]
pub struct SpotifyState {
    busy: Mutex<()>,
    callback_stop: Arc<Mutex<Option<CallbackHandle>>>,
    active_cancel: Arc<Mutex<Option<(u64, watch::Sender<bool>)>>>,
    next_callback_id: AtomicU64,
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct SpotifySession {
    client_id: String,
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    refresh_token: String,
    #[serde(default)]
    valid_until: u64,
    #[serde(default)]
    display_name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    avatar: String,
    #[serde(default)]
    product: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyStatus {
    pub connected: bool,
    pub client_id: String,
    pub redirect_uri: &'static str,
    pub display_name: String,
    pub email: String,
    pub avatar: String,
    pub product: String,
    pub can_refresh: bool,
}

impl SpotifyStatus {
    fn from_session(session: Option<&SpotifySession>) -> Self {
        match session {
            Some(s) => Self {
                connected: !s.access_token.is_empty() && (!s.refresh_token.is_empty() || s.valid_until > now()),
                client_id: if s.client_id.trim().is_empty() {
                    DEFAULT_SPOTIFY_CLIENT_ID.to_string()
                } else {
                    s.client_id.clone()
                },
                redirect_uri: SPOTIFY_REDIRECT,
                display_name: s.display_name.clone(),
                email: s.email.clone(),
                avatar: s.avatar.clone(),
                product: s.product.clone(),
                can_refresh: !s.refresh_token.is_empty(),
            },
            None => Self {
                connected: false,
                client_id: DEFAULT_SPOTIFY_CLIENT_ID.to_string(),
                redirect_uri: SPOTIFY_REDIRECT,
                display_name: String::new(),
                email: String::new(),
                avatar: String::new(),
                product: String::new(),
                can_refresh: false,
            },
        }
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn session_path(window: &WebviewWindow) -> Result<PathBuf, String> {
    if window.label() != "main" {
        return Err("Spotify solo está disponible en la ventana principal.".into());
    }
    Ok(window
        .path()
        .app_data_dir()
        .map_err(|_| "No se pudo abrir la carpeta de West.")?
        .join("west-spotify.bin"))
}

fn load_session(path: &PathBuf) -> Result<Option<SpotifySession>, String> {
    let data = match std::fs::read(path) {
        Ok(data) => data,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("No se pudo leer la sesión de Spotify.".into()),
    };
    let raw = crate::charvis_vault::open_session(&data)
        .map_err(|_| "La sesión de Spotify no se puede abrir en esta cuenta de Windows.")?;
    serde_json::from_slice(&raw)
        .map(Some)
        .map_err(|_| "La sesión guardada de Spotify no es válida.".into())
}

fn save_session(path: &PathBuf, session: &SpotifySession) -> Result<(), String> {
    let bytes = serde_json::to_vec(session).map_err(|_| "No se pudo preparar la sesión de Spotify.")?;
    let encrypted =
        crate::charvis_vault::seal_session(&bytes).map_err(|_| "Windows no pudo cifrar la sesión de Spotify.")?;
    let parent = path.parent().ok_or("Carpeta de sesión no válida.")?;
    std::fs::create_dir_all(parent).map_err(|_| "No se pudo crear la carpeta de West.")?;
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, encrypted)
        .and_then(|_| std::fs::rename(&tmp, path))
        .map_err(|_| "No se pudo guardar la sesión de Spotify.".into())
}

pub fn validate_client_id(raw: &str) -> Result<String, String> {
    let clean = raw.trim();
    if !(20..=64).contains(&clean.len()) || !clean.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err("Introduce un Client ID válido de Spotify Developer (alfanumérico, 32 caracteres).".into());
    }
    Ok(clean.to_string())
}

pub fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

fn generate_verifier() -> String {
    let raw = format!(
        "{}{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    URL_SAFE_NO_PAD.encode(raw.as_bytes()).chars().take(96).collect()
}

fn build_spotify_client(
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(14))
        .redirect(reqwest::redirect::Policy::none());
    crate::music_network::apply_proxy(builder, proxy_mode, proxy_url)?
        .build()
        .map_err(|_| "No se pudo preparar la conexión segura con Spotify.".into())
}

async fn clear_active_cancel(slot: &Arc<Mutex<Option<(u64, watch::Sender<bool>)>>>, id: u64) {
    let mut guard = slot.lock().await;
    if guard.as_ref().is_some_and(|(active_id, _)| *active_id == id) {
        guard.take();
    }
}

async fn take_callback_if_id(slot: &Arc<Mutex<Option<CallbackHandle>>>, id: u64) {
    let handle = {
        let mut guard = slot.lock().await;
        if guard.as_ref().is_some_and(|(cid, _, _)| *cid == id) {
            guard.take()
        } else {
            None
        }
    };
    if let Some((_, stop, mut server)) = handle {
        shutdown_callback_server(stop, &mut server).await;
    }
}

async fn shutdown_callback_server(
    stop: oneshot::Sender<()>,
    server: &mut tokio::task::JoinHandle<Result<(), std::io::Error>>,
) {
    let _ = stop.send(());
    if tokio::time::timeout(Duration::from_millis(300), &mut *server)
        .await
        .is_err()
    {
        server.abort();
    }
}

fn raise_window(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_always_on_top(true);
    let _ = window.set_focus();
    let _ = window.set_always_on_top(false);
    let _ = window.set_focus();
}

fn callback_html(ok: bool, msg: &str) -> Html<String> {
    let badge = if ok { "Conectado" } else { "Error" };
    let color = if ok { "#1db954" } else { "#ef4444" };
    Html(format!(
        "<!doctype html><html lang='es'><head><meta charset='utf-8'><title>West · Spotify</title><style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0d12;color:#f3f6fa;font:500 15px/1.6 system-ui,-apple-system,sans-serif}}.card{{max-width:420px;padding:28px;border-radius:16px;background:#121722;border:1px solid rgba(255,255,255,.12);text-align:center}}.badge{{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:{color}22;color:{color};border:1px solid {color}55;margin-bottom:12px}}h1{{margin:0 0 8px;font-size:20px}}p{{margin:0;color:#b8c2d0;font-size:13.5px}}</style></head><body><div class='card'><span class='badge'>{badge}</span><h1>Spotify × West</h1><p>{msg}</p></div></body></html>"
    ))
}

#[derive(Deserialize)]
struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

async fn exchange_token(
    client: &reqwest::Client,
    params: &[(&str, &str)],
) -> Result<Value, String> {
    let res = client
        .post("https://accounts.spotify.com/api/token")
        .form(params)
        .send()
        .await
        .map_err(|_| "No se pudo conectar con cuentas de Spotify.".to_string())?;
    let status = res.status().as_u16();
    let body = res.text().await.unwrap_or_default();
    if status != 200 {
        return Err(format!("Spotify rechazó el token OAuth (HTTP {status}). Revisa tu Client ID y la URI {SPOTIFY_REDIRECT}."));
    }
    serde_json::from_str(&body).map_err(|_| "Spotify devolvió una respuesta OAuth inválida.".into())
}

async fn spotify_api_get(
    client: &reqwest::Client,
    url: &str,
    token: &str,
) -> Result<Value, (u16, String)> {
    let res = client
        .get(url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| (0u16, "No se pudo conectar con Spotify API.".to_string()))?;
    let status = res.status().as_u16();
    let bytes = res
        .bytes()
        .await
        .map_err(|_| (status, "La lectura desde Spotify se interrumpió.".to_string()))?;
    if status != 200 {
        let msg = match status {
            401 => "La sesión de Spotify caducó.",
            403 => "Spotify rechazó la consulta. Revisa permisos de la app en tu cuenta.",
            429 => "Límite de consultas de Spotify alcanzado. Espera unos segundos.",
            _ => "Spotify no pudo completar esta consulta.",
        };
        return Err((status, msg.to_string()));
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| (status, "Spotify devolvió datos inesperados.".to_string()))
}

async fn ensure_valid_session(
    path: &PathBuf,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<SpotifySession, String> {
    let mut session = load_session(path)?.ok_or("Spotify no está conectado en West.")?;
    if session.access_token.is_empty() && session.refresh_token.is_empty() {
        return Err("Conecta tu cuenta de Spotify con OAuth PKCE primero.".into());
    }
    if now() + 60 < session.valid_until && !session.access_token.is_empty() {
        return Ok(session);
    }
    if session.refresh_token.is_empty() || session.client_id.is_empty() {
        return Err("La sesión de Spotify caducó. Vuelve a conectar.".into());
    }
    let client = build_spotify_client(proxy_mode, proxy_url)?;
    let refreshed = exchange_token(
        &client,
        &[
            ("grant_type", "refresh_token"),
            ("refresh_token", &session.refresh_token),
            ("client_id", &session.client_id),
        ],
    )
    .await?;
    let access = refreshed["access_token"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or("Spotify no devolvió un token renovado.")?
        .to_string();
    session.access_token = access;
    if let Some(next_refresh) = refreshed["refresh_token"].as_str().filter(|s| !s.is_empty()) {
        session.refresh_token = next_refresh.to_string();
    }
    session.valid_until = now() + refreshed["expires_in"].as_u64().unwrap_or(3600).saturating_sub(30);
    save_session(path, &session)?;
    Ok(session)
}

/// Returns the active encrypted PKCE access token for reuse in playlist imports & searches.
pub async fn active_access_token(
    window: &WebviewWindow,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
) -> Option<String> {
    let path = session_path(window).ok()?;
    ensure_valid_session(&path, proxy_mode, proxy_url)
        .await
        .ok()
        .map(|s| s.access_token)
        .filter(|t| !t.is_empty())
}

pub fn normalize_spotify_track_item(track: &Value) -> Option<Value> {
    if track["type"] != "track" || track["is_local"] == true {
        return None;
    }
    let id = track["id"]
        .as_str()
        .filter(|id| id.len() == 22 && id.bytes().all(|c| c.is_ascii_alphanumeric()))?;
    let title = track["name"].as_str().map(str::trim).filter(|s| !s.is_empty())?;
    let artists = track["artists"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| a["name"].as_str())
        .collect::<Vec<_>>()
        .join(", ");
    if artists.is_empty() {
        return None;
    }
    let cover = track["album"]["images"]
        .as_array()
        .and_then(|imgs| imgs.first())
        .and_then(|img| img["url"].as_str())
        .unwrap_or_default();
    let isrc = track["external_ids"]["isrc"].as_str().unwrap_or_default();
    let album = track["album"]["name"].as_str().unwrap_or_default();
    let duration = track["duration_ms"].as_f64().unwrap_or_default() / 1000.0;
    Some(json!({
        "id": format!("spotify:{id}"),
        "rawId": id,
        "title": title,
        "channel": artists,
        "duration": duration,
        "thumbnail": cover,
        "webpage_url": format!("https://open.spotify.com/track/{id}"),
        "album": album,
        "isrc": isrc,
        "popularity": track["popularity"].as_u64(),
    }))
}

#[tauri::command]
pub async fn spotify_account_status(window: WebviewWindow) -> Result<SpotifyStatus, String> {
    let path = session_path(&window)?;
    let session = load_session(&path)?;
    Ok(SpotifyStatus::from_session(session.as_ref()))
}

#[tauri::command]
pub async fn spotify_save_client_id(
    window: WebviewWindow,
    client_id: String,
) -> Result<SpotifyStatus, String> {
    let path = session_path(&window)?;
    let validated = validate_client_id(&client_id)?;
    let mut session = load_session(&path)?.unwrap_or_default();
    if session.client_id != validated {
        session = SpotifySession {
            client_id: validated,
            ..SpotifySession::default()
        };
    } else {
        session.client_id = validated;
    }
    save_session(&path, &session)?;
    Ok(SpotifyStatus::from_session(Some(&session)))
}

#[tauri::command]
pub async fn spotify_account_cancel(
    window: WebviewWindow,
    state: tauri::State<'_, SpotifyState>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Spotify solo está disponible en la ventana principal.".into());
    }
    if let Some((_, cancel_tx)) = state.active_cancel.lock().await.take() {
        let _ = cancel_tx.send(true);
    }
    if let Some((_, stop, mut server)) = state.callback_stop.lock().await.take() {
        shutdown_callback_server(stop, &mut server).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn spotify_account_disconnect(
    window: WebviewWindow,
    state: tauri::State<'_, SpotifyState>,
) -> Result<SpotifyStatus, String> {
    let path = session_path(&window)?;
    let prev = load_session(&path)?;
    if let Some((_, cancel_tx)) = state.active_cancel.lock().await.take() {
        let _ = cancel_tx.send(true);
    }
    if let Some(mut s) = prev {
        s.access_token.clear();
        s.refresh_token.clear();
        s.valid_until = 0;
        s.display_name.clear();
        s.email.clear();
        s.avatar.clear();
        s.product.clear();
        save_session(&path, &s)?;
        return Ok(SpotifyStatus::from_session(Some(&s)));
    }
    Ok(SpotifyStatus::from_session(None))
}

#[tauri::command]
pub async fn spotify_account_connect(
    window: WebviewWindow,
    state: tauri::State<'_, SpotifyState>,
    client_id: Option<String>,
    proxy_mode: Option<String>,
    proxy_url: Option<String>,
) -> Result<SpotifyStatus, String> {
    let path = session_path(&window)?;
    let _busy = state
        .busy
        .try_lock()
        .map_err(|_| "Ya hay una conexión con Spotify en curso.".to_string())?;

    let saved = load_session(&path)?;
    let active_client_id = if let Some(cid) = client_id.as_deref().filter(|s| !s.trim().is_empty()) {
        validate_client_id(cid)?
    } else if let Some(existing) = saved.as_ref().map(|s| s.client_id.as_str()).filter(|s| !s.is_empty()) {
        existing.to_string()
    } else {
        DEFAULT_SPOTIFY_CLIENT_ID.to_string()
    };

    if let Some((_, prev_stop, mut prev_server)) = state.callback_stop.lock().await.take() {
        shutdown_callback_server(prev_stop, &mut prev_server).await;
    }

    let verifier = generate_verifier();
    let challenge = pkce_challenge(&verifier);
    let csrf_state = uuid::Uuid::new_v4().simple().to_string();

    let (code_tx, code_rx) = oneshot::channel::<Result<String, String>>();
    let code_slot = Arc::new(std::sync::Mutex::new(Some(code_tx)));
    let expected_state = csrf_state.clone();
    let app = Router::new().route(
        "/spotify-auth",
        get({
            let code_slot = code_slot.clone();
            move |Query(q): Query<CallbackQuery>| {
                let code_slot = code_slot.clone();
                let expected = expected_state.clone();
                async move {
                    // Sin el estado de este intento, otra página podría cancelar o colar una sesión.
                    if q.state.as_deref() != Some(expected.as_str()) {
                        return callback_html(false, "Estado de seguridad no válido. Intenta conectar otra vez desde West.")
                            .into_response();
                    }
                    if let Some(err) = q.error {
                        if let Some(tx) = code_slot.lock().ok().and_then(|mut g| g.take()) {
                            let _ = tx.send(Err(format!("Spotify canceló la autorización ({err}).")));
                        }
                        return callback_html(false, "Autorización cancelada en Spotify. Ya puedes cerrar esta pestaña.")
                            .into_response();
                    }
                    if let Some(code) = q.code.filter(|c| !c.is_empty()) {
                        if let Some(tx) = code_slot.lock().ok().and_then(|mut g| g.take()) {
                            let _ = tx.send(Ok(code));
                        }
                        return callback_html(true, "Cuenta vinculada correctamente. Regresando a West…")
                            .into_response();
                    }
                    callback_html(false, "Spotify no devolvió ningún código de autorización.").into_response()
                }
            }
        }),
    );

    let listener = tokio::net::TcpListener::bind("127.0.0.1:47184")
        .await
        .map_err(|_| "El puerto local 47184 está ocupado. Cierra otros intentos e inténtalo de nuevo.".to_string())?;
    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let callback_id = state.next_callback_id.fetch_add(1, Ordering::Relaxed) + 1;
    let server = tokio::spawn(async move {
        axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = stop_rx.await;
            })
            .await
    });
    *state.callback_stop.lock().await = Some((callback_id, stop_tx, server));

    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    *state.active_cancel.lock().await = Some((callback_id, cancel_tx));

    let auth_url = reqwest::Url::parse_with_params(
        "https://accounts.spotify.com/authorize",
        &[
            ("client_id", active_client_id.as_str()),
            ("response_type", "code"),
            ("redirect_uri", SPOTIFY_REDIRECT),
            ("code_challenge_method", "S256"),
            ("code_challenge", challenge.as_str()),
            ("scope", SPOTIFY_SCOPES),
            ("state", csrf_state.as_str()),
        ],
    )
    .map_err(|_| "No se pudo construir la dirección de autorización de Spotify.".to_string())?;

    if let Err(err) = window.app_handle().opener().open_url(auth_url.as_str(), None::<&str>) {
        take_callback_if_id(&state.callback_stop, callback_id).await;
        clear_active_cancel(&state.active_cancel, callback_id).await;
        return Err(format!("No se pudo abrir el navegador: {err}"));
    }

    let code_res = tokio::select! {
        _ = cancel_rx.wait_for(|&v| v) => Err(AUTH_CANCELLED_ERROR.to_string()),
        res = tokio::time::timeout(Duration::from_secs(180), code_rx) => {
            match res {
                Ok(Ok(inner)) => inner,
                Ok(Err(_)) => Err(AUTH_CANCELLED_ERROR.to_string()),
                Err(_) => Err("La autorización con Spotify agotó el tiempo de espera.".to_string()),
            }
        }
    };

    take_callback_if_id(&state.callback_stop, callback_id).await;
    clear_active_cancel(&state.active_cancel, callback_id).await;
    raise_window(&window);

    let code = code_res?;
    let client = build_spotify_client(proxy_mode.as_deref(), proxy_url.as_deref())?;
    let token_payload = exchange_token(
        &client,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", SPOTIFY_REDIRECT),
            ("client_id", &active_client_id),
            ("code_verifier", &verifier),
        ],
    )
    .await?;

    let access_token = token_payload["access_token"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or("Spotify no entregó token de acceso.")?
        .to_string();
    let refresh_token = token_payload["refresh_token"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    let valid_until = now()
        + token_payload["expires_in"]
            .as_u64()
            .unwrap_or(3600)
            .saturating_sub(30);

    let me = spotify_api_get(&client, "https://api.spotify.com/v1/me", &access_token)
        .await
        .unwrap_or_else(|_| json!({}));
    let display_name = me["display_name"]
        .as_str()
        .or_else(|| me["id"].as_str())
        .unwrap_or("Spotify")
        .to_string();
    let email = me["email"].as_str().unwrap_or_default().to_string();
    let avatar = me["images"]
        .as_array()
        .and_then(|imgs| imgs.first())
        .and_then(|img| img["url"].as_str())
        .filter(|u| u.starts_with("https://"))
        .unwrap_or_default()
        .to_string();
    let product = me["product"].as_str().unwrap_or_default().to_string();

    let session = SpotifySession {
        client_id: active_client_id,
        access_token,
        refresh_token,
        valid_until,
        display_name,
        email,
        avatar,
        product,
    };
    save_session(&path, &session)?;
    Ok(SpotifyStatus::from_session(Some(&session)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyBrowseArgs {
    pub view: String,
    pub id: Option<String>,
    pub query: Option<String>,
    pub proxy_mode: Option<String>,
    pub proxy_url: Option<String>,
}

#[tauri::command]
pub async fn spotify_browse(
    window: WebviewWindow,
    args: SpotifyBrowseArgs,
) -> Result<Value, String> {
    let path = session_path(&window)?;
    let pm = args.proxy_mode.as_deref();
    let pu = args.proxy_url.as_deref();
    let session = ensure_valid_session(&path, pm, pu).await?;
    let client = build_spotify_client(pm, pu)?;

    match args.view.as_str() {
        "playlists" => {
            let data = spotify_api_get(
                &client,
                "https://api.spotify.com/v1/me/playlists?limit=50",
                &session.access_token,
            )
            .await
            .map_err(|(_, e)| e)?;
            let items: Vec<Value> = data["items"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|p| {
                    let id = p["id"].as_str()?;
                    let title = p["name"].as_str()?;
                    let cover = p["images"]
                        .as_array()
                        .and_then(|imgs| imgs.first())
                        .and_then(|i| i["url"].as_str())
                        .unwrap_or_default();
                    let count = p["tracks"]["total"].as_u64().or_else(|| p["items"]["total"].as_u64()).unwrap_or(0);
                    Some(json!({
                        "id": id,
                        "title": title,
                        "owner": p["owner"]["display_name"].as_str().unwrap_or(""),
                        "cover": cover,
                        "count": count,
                        "url": format!("https://open.spotify.com/playlist/{id}"),
                    }))
                })
                .collect();
            Ok(json!({ "items": items }))
        }
        "playlist" => {
            let pid = args
                .id
                .as_deref()
                .map(str::trim)
                .filter(|id| !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric()))
                .ok_or("Identificador de lista de Spotify no válido.")?;
            let mut items = Vec::new();
            let mut route = "items";
            let mut offset = 0;
            loop {
                let url = format!("https://api.spotify.com/v1/playlists/{pid}/{route}?limit=50&offset={offset}");
                let data = match spotify_api_get(&client, &url, &session.access_token).await {
                    Ok(data) => data,
                    Err((404, _)) if offset == 0 && route == "items" => {
                        route = "tracks";
                        continue;
                    }
                    Err((_, error)) => return Err(error),
                };
                let rows = data["items"].as_array().ok_or("Spotify no devolvió una lista de pistas.")?;
                items.extend(rows.iter().filter_map(|row| {
                    let track = row.get("item").or_else(|| row.get("track")).unwrap_or(row);
                    normalize_spotify_track_item(track)
                }));
                if rows.is_empty() || data["next"].is_null() {
                    break;
                }
                offset += rows.len();
                if offset >= 10_000 {
                    return Err("La consulta alcanzó el límite de pistas de Spotify. Abre la lista completa en Spotify.".into());
                }
            }
            Ok(json!({ "items": items }))
        }
        "saved" => {
            let data = spotify_api_get(
                &client,
                "https://api.spotify.com/v1/me/tracks?limit=50",
                &session.access_token,
            )
            .await
            .map_err(|(_, e)| e)?;
            let items: Vec<Value> = data["items"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|row| normalize_spotify_track_item(row.get("track").unwrap_or(row)))
                .collect();
            Ok(json!({ "items": items }))
        }
        "top_artists" => {
            let data = spotify_api_get(
                &client,
                "https://api.spotify.com/v1/me/top/artists?limit=24&time_range=medium_term",
                &session.access_token,
            )
            .await
            .map_err(|(_, e)| e)?;
            let items: Vec<Value> = data["items"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|a| {
                    let id = a["id"].as_str()?;
                    let name = a["name"].as_str()?;
                    let cover = a["images"]
                        .as_array()
                        .and_then(|imgs| imgs.first())
                        .and_then(|i| i["url"].as_str())
                        .unwrap_or_default();
                    let genres = a["genres"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|g| g.as_str())
                        .take(3)
                        .collect::<Vec<_>>()
                        .join(" · ");
                    Some(json!({
                        "id": id,
                        "name": name,
                        "cover": cover,
                        "genres": genres,
                        "url": format!("https://open.spotify.com/artist/{id}"),
                    }))
                })
                .collect();
            Ok(json!({ "items": items }))
        }
        "search" => {
            let query = args.query.as_deref().map(str::trim).unwrap_or_default();
            if !(2..=180).contains(&query.chars().count()) {
                return Err("Escribe entre 2 y 180 caracteres para buscar en Spotify.".into());
            }
            let url = reqwest::Url::parse_with_params(
                "https://api.spotify.com/v1/search",
                &[("q", query), ("type", "track"), ("limit", "20")],
            )
            .map_err(|_| "Consulta de búsqueda no válida.")?;
            let data = spotify_api_get(&client, url.as_str(), &session.access_token)
                .await
                .map_err(|(_, e)| e)?;
            let items: Vec<Value> = data["tracks"]["items"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(normalize_spotify_track_item)
                .collect();
            Ok(json!({ "items": items }))
        }
        _ => Err("Vista de Spotify no compatible.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636() {
        // RFC 7636 Appendix B standard vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(pkce_challenge(verifier), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn validates_client_id_and_redirect_uri() {
        assert_eq!(
            validate_client_id("  0123456789abcdef0123456789abcdef  ").unwrap(),
            "0123456789abcdef0123456789abcdef"
        );
        assert!(validate_client_id("short").is_err());
        assert!(validate_client_id("bad-char-0123456789abcdef01234567").is_err());
        assert_eq!(SPOTIFY_REDIRECT, "http://127.0.0.1:47184/spotify-auth");
    }

    #[test]
    fn normalizes_spotify_track_with_isrc_and_skips_local_episodes() {
        let track = json!({
            "id": "4uLU6hMCjMI75M1A2tKUQC",
            "type": "track",
            "is_local": false,
            "name": "Never Gonna Give You Up",
            "duration_ms": 213573,
            "popularity": 82,
            "external_ids": { "isrc": "GBARL9300135" },
            "artists": [{ "name": "Rick Astley" }],
            "album": {
                "name": "Whenever You Need Somebody",
                "images": [{ "url": "https://i.scdn.co/image/cover640" }]
            }
        });
        let item = normalize_spotify_track_item(&track).expect("track normalized");
        assert_eq!(item["id"], "spotify:4uLU6hMCjMI75M1A2tKUQC");
        assert_eq!(item["isrc"], "GBARL9300135");
        assert_eq!(item["album"], "Whenever You Need Somebody");
        assert_eq!(item["channel"], "Rick Astley");

        let mut episode = track.clone();
        episode["type"] = json!("episode");
        assert!(normalize_spotify_track_item(&episode).is_none());

        let mut local = track;
        local["is_local"] = json!(true);
        assert!(normalize_spotify_track_item(&local).is_none());
    }
}
