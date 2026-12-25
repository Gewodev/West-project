use axum::{
    extract::Query,
    http::{header, StatusCode},
    response::{Html, IntoResponse, Redirect, Response},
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
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, watch, Mutex};

const WEST_MARK_PNG: &[u8] = include_bytes!("../icons/64x64.png");
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

const PROJECT: &str = "https://nnvicndxxxeusekmavxd.supabase.co";
const KEY: &str = "sb_publishable_NHJyxNxU_pM3kSl21s0g2w__tjYXNW4";
const REDIRECT: &str = "http://127.0.0.1:47183/west-auth";
const ACCOUNT_CONNECTED_PAGE: &str = "https://west.authomia.cloud/cuenta-conectada.html";
const READ_SCOPE: &str = "https://www.googleapis.com/auth/youtube.readonly";
const WORKSPACE_SCOPES: &str = concat!(
    "https://www.googleapis.com/auth/calendar.events ",
    "https://www.googleapis.com/auth/tasks ",
    "https://www.googleapis.com/auth/classroom.courses.readonly ",
    "https://www.googleapis.com/auth/classroom.coursework.me.readonly ",
    "https://www.googleapis.com/auth/classroom.topics.readonly ",
    "https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly ",
    "https://www.googleapis.com/auth/drive.file"
);

fn google_scopes(grant: &str) -> Option<&'static str> {
    match grant {
        "account" => Some(""),
        "workspace" => Some(WORKSPACE_SCOPES),
        "youtube" => Some(READ_SCOPE),
        _ => None,
    }
}

type CallbackHandle = (
    u64,
    oneshot::Sender<()>,
    tokio::task::JoinHandle<Result<(), std::io::Error>>,
);

#[derive(Default)]
pub struct AccountState {
    busy: Mutex<()>,
    callback_stop: Arc<Mutex<Option<CallbackHandle>>>,
    active_cancel: Arc<Mutex<Option<(u64, watch::Sender<bool>)>>>,
    next_callback_id: AtomicU64,
    refresh_endpoint_missing: AtomicBool,
}

const AUTH_CANCELLED_ERROR: &str = "Conexión con Google cancelada.";

fn is_cancelled(cancel_rx: &watch::Receiver<bool>) -> bool {
    *cancel_rx.borrow()
}

async fn wait_cancelled(cancel_rx: &mut watch::Receiver<bool>) {
    let _ = cancel_rx.wait_for(|&cancelled| cancelled).await;
}

async fn clear_active_cancel(
    slot: &Arc<Mutex<Option<(u64, watch::Sender<bool>)>>>,
    id: u64,
) {
    let mut guard = slot.lock().await;
    if guard.as_ref().is_some_and(|(active_id, _)| *active_id == id) {
        guard.take();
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

#[derive(Serialize, Deserialize)]
struct Session {
    access: String,
    refresh: String,
    valid_until: u64,
    youtube: Option<String>,
    youtube_until: u64,
    #[serde(default)]
    youtube_refresh: Option<String>,
    name: String,
    #[serde(default)]
    user_id: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    photo: String,
    #[serde(default)]
    workspace: Option<String>,
    #[serde(default)]
    workspace_until: u64,
    #[serde(default)]
    workspace_refresh: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    connected: bool,
    youtube_ready: bool,
    youtube_linked: bool,
    youtube_can_refresh: bool,
    name: String,
    email: String,
    photo: String,
    workspace_ready: bool,
    workspace_linked: bool,
    workspace_can_refresh: bool,
    refresh_endpoint_missing: bool,
}

impl AccountStatus {
    #[cfg(test)]
    fn from(session: Option<&Session>) -> Self {
        Self::from_with_missing(session, false)
    }

    fn from_with_state(session: Option<&Session>, state: &AccountState) -> Self {
        Self::from_with_missing(
            session,
            state.refresh_endpoint_missing.load(Ordering::Relaxed),
        )
    }

    fn from_with_missing(session: Option<&Session>, refresh_endpoint_missing: bool) -> Self {
        Self {
            connected: session.is_some(),
            youtube_ready: session.is_some_and(|s| s.youtube.is_some() && s.youtube_until > now()),
            youtube_linked: session
                .is_some_and(|s| s.youtube.is_some() || s.youtube_refresh.is_some()),
            youtube_can_refresh: session.is_some_and(|s| s.youtube_refresh.is_some()),
            name: session.map(|s| s.name.clone()).unwrap_or_default(),
            email: session.map(|s| s.email.clone()).unwrap_or_default(),
            photo: session.map(|s| s.photo.clone()).unwrap_or_default(),
            workspace_ready: session
                .is_some_and(|s| s.workspace.is_some() && s.workspace_until > now()),
            workspace_linked: session
                .is_some_and(|s| s.workspace.is_some() || s.workspace_refresh.is_some()),
            workspace_can_refresh: session.is_some_and(|s| s.workspace_refresh.is_some()),
            refresh_endpoint_missing,
        }
    }
}

fn decode_html_entities(raw: &str) -> String {
    if !raw.contains('&') {
        return raw.to_string();
    }
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let after = &rest[pos + 1..];
        if let Some(semi) = after.find(';').filter(|&i| i > 0 && i <= 10) {
            let entity = &after[..semi];
            let replacement = if let Some(num) = entity.strip_prefix('#') {
                if let Some(hex) = num.strip_prefix(['x', 'X']) {
                    u32::from_str_radix(hex, 16)
                        .ok()
                        .and_then(char::from_u32)
                        .filter(|c| !c.is_control())
                } else {
                    num.parse::<u32>()
                        .ok()
                        .and_then(char::from_u32)
                        .filter(|c| !c.is_control())
                }
            } else {
                match entity.to_ascii_lowercase().as_str() {
                    "amp" => Some('&'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    _ => None,
                }
            };
            if let Some(ch) = replacement {
                out.push(ch);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after;
    }
    out.push_str(rest);
    out
}

fn escape_html(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn session_path(window: &WebviewWindow) -> Result<PathBuf, String> {
    if window.label() != "main" {
        return Err("Cuenta disponible en la ventana principal.".into());
    }
    Ok(window
        .path()
        .app_data_dir()
        .map_err(|_| "No se pudo abrir la carpeta de West.")?
        .join("west-account.bin"))
}

fn load(path: &PathBuf) -> Result<Option<Session>, String> {
    let data = match std::fs::read(path) {
        Ok(data) => data,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("No se pudo leer la sesión de West.".into()),
    };
    let raw = crate::charvis_vault::open_session(&data)
        .map_err(|_| "La sesión no se puede abrir con esta cuenta de Windows.")?;
    serde_json::from_slice(&raw)
        .map(Some)
        .map_err(|_| "La sesión guardada no es válida.".into())
}

fn save(path: &PathBuf, session: &Session) -> Result<(), String> {
    let bytes = serde_json::to_vec(session).map_err(|_| "No se pudo preparar la sesión.")?;
    let encrypted =
        crate::charvis_vault::seal_session(&bytes).map_err(|_| "Windows no pudo proteger la sesión.")?;
    let parent = path.parent().ok_or("Carpeta de sesión no válida.")?;
    std::fs::create_dir_all(parent).map_err(|_| "No se pudo crear la carpeta de West.")?;
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, encrypted)
        .and_then(|_| std::fs::rename(&tmp, path))
        .map_err(|_| "No se pudo guardar la sesión de West.".into())
}

fn client() -> Result<reqwest::Client, String> {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client.clone());
    }
    let built = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "No se pudo preparar la conexión.")?;
    Ok(CLIENT.get_or_init(|| built).clone())
}

async fn request(req: reqwest::RequestBuilder) -> Result<Value, String> {
    let response = req
        .send()
        .await
        .map_err(|_| "No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.")?;
    match response.status().as_u16() {
        200..=299 => response.json().await.map_err(|_| "El servicio devolvió datos inesperados.".into()),
        401 => Err("La autorización ha caducado. Vuelve a vincular la cuenta.".into()),
        403 => Err("El servicio rechazó esta consulta. Revisa los permisos o la cuota de YouTube Data API.".into()),
        429 => Err("Se alcanzó el límite de consultas. Inténtalo más tarde.".into()),
        _ => Err("El servicio no pudo completar la consulta.".into()),
    }
}

fn parse_session(value: Value, previous: Option<&Session>, grant: &str) -> Result<Session, String> {
    let access = value["access_token"]
        .as_str()
        .ok_or("Falta la sesión de West.")?
        .to_owned();
    let refresh = value["refresh_token"]
        .as_str()
        .ok_or("Falta la renovación de la sesión.")?
        .to_owned();
    let user = &value["user"];
    let user_id = user["id"].as_str().unwrap_or_default().to_owned();
    if user_id.is_empty() {
        return Err("Supabase no devolvió la identidad de la cuenta de West.".into());
    }
    if previous.is_some_and(|session| !session.user_id.is_empty() && session.user_id != user_id) {
        return Err("Elige la misma cuenta de Google que ya usas en West. Para cambiar de cuenta, primero cierra la sesión en Perfil y Cuenta.".into());
    }
    let previous = previous.filter(|session| {
        session.user_id == user_id || (grant.is_empty() && session.user_id.is_empty())
    });
    let provider = value["provider_token"].as_str().map(str::to_owned);
    let provider_refresh = value["provider_refresh_token"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let youtube = if grant == "youtube" {
        provider.clone()
    } else {
        None
    };
    let workspace = if grant == "workspace" { provider } else { None };
    if (grant == "youtube" && youtube.is_none()) || (grant == "workspace" && workspace.is_none()) {
        return Err("Google no devolvió el permiso solicitado. Revisa el consentimiento e inténtalo otra vez.".into());
    }
    let youtube_until = if youtube.is_some() {
        now() + 3300
    } else {
        previous.map(|s| s.youtube_until).unwrap_or(0)
    };
    let youtube_refresh = if grant == "youtube" && provider_refresh.is_some() {
        provider_refresh.clone()
    } else {
        previous.and_then(|s| s.youtube_refresh.clone())
    };
    let workspace_refresh = if grant == "workspace" && provider_refresh.is_some() {
        provider_refresh
    } else {
        previous.and_then(|s| s.workspace_refresh.clone())
    };
    Ok(Session {
        access,
        refresh,
        valid_until: now()
            + value["expires_in"]
                .as_u64()
                .unwrap_or(3600)
                .saturating_sub(30),
        youtube: youtube.or_else(|| previous.and_then(|s| s.youtube.clone())),
        youtube_until,
        youtube_refresh,
        workspace_until: if workspace.is_some() {
            now() + 3300
        } else {
            previous.map(|s| s.workspace_until).unwrap_or(0)
        },
        workspace: workspace.or_else(|| previous.and_then(|s| s.workspace.clone())),
        workspace_refresh,
        name: user["user_metadata"]["full_name"]
            .as_str()
            .map(|name| name.chars().take(80).collect())
            .or_else(|| previous.map(|s| s.name.clone()))
            .unwrap_or_default(),
        photo: user["user_metadata"]["avatar_url"]
            .as_str()
            .filter(|url| url.starts_with("https://lh3.googleusercontent.com/"))
            .or_else(|| previous.map(|s| s.photo.as_str()))
            .unwrap_or_default()
            .to_owned(),
        email: user["email"]
            .as_str()
            .or_else(|| previous.map(|s| s.email.as_str()))
            .unwrap_or_default()
            .to_owned(),
        user_id,
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum RefreshOutcome {
    Refreshed,
    Unauthorized,
    Transient,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum RefreshErrorKind {
    SupabaseSessionInvalid,
    GoogleRefreshRejected,
    EndpointUnavailable,
    Transient,
}

fn classify_refresh_error(status: u16, body: &str) -> RefreshErrorKind {
    if status == 404
        || status == 500
        || body.contains("NOT_FOUND")
        || body.contains("missing_server_config")
        || body.contains("Missing server configuration")
    {
        return RefreshErrorKind::EndpointUnavailable;
    }
    if status == 401 {
        if body.contains("google_refresh_rejected")
            || body.contains("Refresh rejected by Google")
            || body.contains("invalid_grant")
        {
            return RefreshErrorKind::GoogleRefreshRejected;
        }
        if body.contains("invalid_supabase_session")
            || body.contains("Invalid session")
            || body.contains("Unauthorized")
            || body.contains("Invalid JWT")
        {
            return RefreshErrorKind::SupabaseSessionInvalid;
        }
        return RefreshErrorKind::GoogleRefreshRejected;
    }
    RefreshErrorKind::Transient
}

fn clear_revoked_grant(session: &mut Session, grant: &str) {
    match grant {
        "youtube" => {
            session.youtube = None;
            session.youtube_until = 0;
            session.youtube_refresh = None;
        }
        "workspace" => {
            session.workspace = None;
            session.workspace_until = 0;
            session.workspace_refresh = None;
        }
        _ => {}
    }
}

fn apply_refresh_success(session: &mut Session, grant: &str, data: &Value) -> bool {
    let Some(new_token) = data["access_token"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return false;
    };
    let expires_in = data["expires_in"]
        .as_u64()
        .unwrap_or(3600)
        .saturating_sub(120)
        .max(60);
    let rotated_refresh = data["refresh_token"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    match grant {
        "youtube" => {
            session.youtube = Some(new_token.to_string());
            session.youtube_until = now() + expires_in;
            if let Some(rt) = rotated_refresh {
                session.youtube_refresh = Some(rt);
            }
        }
        "workspace" => {
            session.workspace = Some(new_token.to_string());
            session.workspace_until = now() + expires_in;
            if let Some(rt) = rotated_refresh {
                session.workspace_refresh = Some(rt);
            }
        }
        _ => return false,
    }
    true
}

async fn require_session(
    window: &WebviewWindow,
    http: &reqwest::Client,
) -> Result<Session, String> {
    let path = session_path(window)?;
    let session = load(&path)?.ok_or("Conecta tu cuenta en Ajustes → Perfil y Cuenta.")?;
    if session.valid_until > now() + 300 {
        return Ok(session);
    }
    let data = request(
        http.post(format!("{PROJECT}/auth/v1/token?grant_type=refresh_token"))
            .header("apikey", KEY)
            .json(&json!({ "refresh_token": session.refresh })),
    )
    .await?;
    let next = parse_session(data, Some(&session), "")?;
    save(&path, &next)?;
    Ok(next)
}

async fn refresh_supabase_session_in_place(http: &reqwest::Client, session: &mut Session) -> bool {
    if session.refresh.trim().is_empty() {
        return false;
    }
    let Ok(data) = request(
        http.post(format!("{PROJECT}/auth/v1/token?grant_type=refresh_token"))
            .header("apikey", KEY)
            .json(&json!({ "refresh_token": session.refresh })),
    )
    .await
    else {
        return false;
    };
    let Ok(next) = parse_session(data, Some(session), "") else {
        return false;
    };
    *session = next;
    true
}

async fn send_google_refresh_once(
    http: &reqwest::Client,
    supabase_access: &str,
    grant: &str,
    refresh_token: &str,
) -> Result<reqwest::Response, reqwest::Error> {
    http.post(format!("{PROJECT}/functions/v1/west-google-refresh"))
        .header("apikey", KEY)
        .bearer_auth(supabase_access)
        .timeout(Duration::from_secs(10))
        .json(&json!({ "grant": grant, "refresh_token": refresh_token }))
        .send()
        .await
}

async fn try_refresh_google_grant(
    http: &reqwest::Client,
    session: &mut Session,
    grant: &str,
    endpoint_missing: Option<&AtomicBool>,
) -> RefreshOutcome {
    let Some(refresh_token) = (match grant {
        "youtube" => session.youtube_refresh.clone(),
        "workspace" => session.workspace_refresh.clone(),
        _ => None,
    })
    .filter(|s| !s.trim().is_empty()) else {
        return RefreshOutcome::Transient;
    };

    if session.valid_until <= now() + 300 {
        let _ = refresh_supabase_session_in_place(http, session).await;
    }

    let Ok(res) = send_google_refresh_once(http, &session.access, grant, &refresh_token).await
    else {
        return RefreshOutcome::Transient;
    };
    if res.status().is_success() {
        let Ok(data) = res.json::<Value>().await else {
            return RefreshOutcome::Transient;
        };
        if apply_refresh_success(session, grant, &data) {
            if let Some(flag) = endpoint_missing {
                flag.store(false, Ordering::Relaxed);
            }
            return RefreshOutcome::Refreshed;
        }
        return RefreshOutcome::Transient;
    }

    let status = res.status().as_u16();
    let body = res.text().await.unwrap_or_default();
    match classify_refresh_error(status, &body) {
        RefreshErrorKind::EndpointUnavailable => {
            if let Some(flag) = endpoint_missing {
                flag.store(true, Ordering::Relaxed);
            }
            RefreshOutcome::Transient
        }
        RefreshErrorKind::SupabaseSessionInvalid => {
            if !refresh_supabase_session_in_place(http, session).await {
                return RefreshOutcome::Transient;
            }
            let Ok(retry) =
                send_google_refresh_once(http, &session.access, grant, &refresh_token).await
            else {
                return RefreshOutcome::Transient;
            };
            if retry.status().is_success() {
                let Ok(data) = retry.json::<Value>().await else {
                    return RefreshOutcome::Transient;
                };
                if apply_refresh_success(session, grant, &data) {
                    if let Some(flag) = endpoint_missing {
                        flag.store(false, Ordering::Relaxed);
                    }
                    return RefreshOutcome::Refreshed;
                }
                return RefreshOutcome::Transient;
            }
            let r_status = retry.status().as_u16();
            let r_body = retry.text().await.unwrap_or_default();
            match classify_refresh_error(r_status, &r_body) {
                RefreshErrorKind::EndpointUnavailable => {
                    if let Some(flag) = endpoint_missing {
                        flag.store(true, Ordering::Relaxed);
                    }
                    RefreshOutcome::Transient
                }
                RefreshErrorKind::GoogleRefreshRejected => {
                    if let Some(flag) = endpoint_missing {
                        flag.store(false, Ordering::Relaxed);
                    }
                    clear_revoked_grant(session, grant);
                    RefreshOutcome::Unauthorized
                }
                RefreshErrorKind::SupabaseSessionInvalid | RefreshErrorKind::Transient => {
                    RefreshOutcome::Transient
                }
            }
        }
        RefreshErrorKind::GoogleRefreshRejected => {
            if let Some(flag) = endpoint_missing {
                flag.store(false, Ordering::Relaxed);
            }
            clear_revoked_grant(session, grant);
            RefreshOutcome::Unauthorized
        }
        RefreshErrorKind::Transient => RefreshOutcome::Transient,
    }
}

#[tauri::command]
pub async fn west_account_status(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
) -> Result<AccountStatus, String> {
    let path = session_path(&window)?;
    let loaded = load(&path)?;
    if let Some(ref existing) = loaded {
        let fallback_status = AccountStatus::from_with_state(Some(existing), &state);
        let now_s = now();
        let need_supabase = existing.valid_until <= now_s + 900;
        let need_yt = existing.youtube_until <= now_s + 1200 && existing.youtube_refresh.is_some();
        let need_ws =
            existing.workspace_until <= now_s + 1200 && existing.workspace_refresh.is_some();
        if need_supabase || need_yt || need_ws {
            if let Ok(_guard) = tokio::time::timeout(Duration::from_secs(4), state.busy.lock()).await
            {
                if let Ok(http) = client() {
                    let window_ref = &window;
                    let endpoint_flag = &state.refresh_endpoint_missing;
                    let refreshed = tokio::time::timeout(Duration::from_secs(10), async {
                        let mut sess = load(&path)?.ok_or("Sin sesión".to_string())?;
                        let check_now = now();
                        let prev_access = sess.access.clone();
                        if sess.valid_until <= check_now + 900 {
                            if let Ok(next) = require_session(window_ref, &http).await {
                                sess = next;
                            }
                        }
                        let mut changed = sess.access != prev_access;
                        let refresh_now = now();
                        if sess.youtube_until <= refresh_now + 1200
                            && sess.youtube_refresh.is_some()
                        {
                            let outcome = try_refresh_google_grant(
                                &http,
                                &mut sess,
                                "youtube",
                                Some(endpoint_flag),
                            )
                            .await;
                            if outcome != RefreshOutcome::Transient || sess.access != prev_access {
                                changed = true;
                            }
                        }
                        if sess.workspace_until <= refresh_now + 1200
                            && sess.workspace_refresh.is_some()
                        {
                            let outcome = try_refresh_google_grant(
                                &http,
                                &mut sess,
                                "workspace",
                                Some(endpoint_flag),
                            )
                            .await;
                            if outcome != RefreshOutcome::Transient || sess.access != prev_access {
                                changed = true;
                            }
                        }
                        if changed {
                            let _ = save(&path, &sess);
                        }
                        Ok::<AccountStatus, String>(AccountStatus::from_with_state(
                            Some(&sess),
                            &state,
                        ))
                    })
                    .await;
                    if let Ok(Ok(status)) = refreshed {
                        return Ok(status);
                    }
                    if let Ok(Some(reloaded)) = load(&path) {
                        return Ok(AccountStatus::from_with_state(Some(&reloaded), &state));
                    }
                }
            }
        }
        return Ok(fallback_status);
    }
    Ok(AccountStatus::from_with_state(None, &state))
}

#[derive(Deserialize)]
struct Callback {
    code: Option<String>,
    error: Option<String>,
}

fn account_connected_redirect() -> Response {
    (
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        Redirect::to(ACCOUNT_CONNECTED_PAGE),
    )
        .into_response()
}

fn callback_page(
    tone: &'static str,
    badge: &'static str,
    title: &'static str,
    detail: &'static str,
    chips: &[&'static str],
    account_hint: Option<&str>,
) -> ([(header::HeaderName, String); 3], Html<String>) {
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    let csp = format!(
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-{nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    );
    let headers = [
        (header::CACHE_CONTROL, "no-store".to_string()),
        (header::REFERRER_POLICY, "no-referrer".to_string()),
        (header::CONTENT_SECURITY_POLICY, csp),
    ];
    let icon = match tone {
        "ok" => r#"<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="check-path" d="M20 6 9 17l-5-5"/></svg>"#,
        "err" => r#"<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".7" fill="currentColor"/></svg>"#,
        _ => r#"<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity=".28"/><path class="spin-arc" d="M21 12a9 9 0 0 0-9-9"/></svg>"#,
    };
    let account_html = match account_hint.map(str::trim).filter(|s| !s.is_empty()) {
        Some(acc) => format!(
            r#"<div class="account-pill"><i aria-hidden="true"></i><span>{}</span></div>"#,
            escape_html(acc)
        ),
        None => String::new(),
    };
    let chips_html = if chips.is_empty() {
        String::new()
    } else {
        let items = chips
            .iter()
            .map(|c| format!(r#"<span><i></i>{c}</span>"#))
            .collect::<String>();
        format!(r#"<div class="chips" aria-label="Servicios vinculados">{items}</div>"#)
    };
    let actions_html = match tone {
        "ok" => {
            r#"<div class="progress-track" aria-hidden="true"><div class="progress-bar"></div></div>
<div class="actions">
  <button type="button" id="open-west-btn" class="button button-primary">Abrir West ahora</button>
  <button type="button" id="close-tab-btn" class="button button-quiet">Cerrar pestaña</button>
</div>"#
        }
        "err" => {
            r#"<div class="actions">
  <button type="button" id="open-west-btn" class="button button-primary">Volver a West</button>
  <button type="button" id="close-tab-btn" class="button button-quiet">Cerrar pestaña</button>
</div>"#
        }
        _ => "",
    };
    let eyebrow_label = match tone {
        "ok" => "CONEXIÓN ACTIVA · ESCRITORIO",
        "err" => "AUTORIZACIÓN DETENIDA · ESCRITORIO",
        _ => "VALIDANDO ACCESO · ESCRITORIO",
    };
    let footer_hint = match tone {
        "ok" => "Redirigiendo automáticamente a West…",
        "err" => "Revisa el aviso dentro de West para reintentar.",
        _ => "Validando credenciales de forma segura…",
    };
    let script_html = match tone {
        "ok" => format!(
            r#"<script nonce="{nonce}">
(() => {{
  const hint = document.getElementById('status-hint');
  const openBtn = document.getElementById('open-west-btn');
  const closeBtn = document.getElementById('close-tab-btn');
  const openWest = () => {{
    try {{ fetch('/west-open', {{ method: 'POST', keepalive: true }}).catch(() => {{}}); }} catch {{}}
  }};
  const tryClose = () => {{
    try {{ window.close(); }} catch {{}}
    window.setTimeout(() => {{
      if (hint) hint.textContent = 'Sesión guardada · West ya está al frente y puedes cerrar esta pestaña.';
    }}, 280);
  }};
  openBtn?.addEventListener('click', () => {{
    if (hint) hint.textContent = 'Abriendo West…';
    openWest();
    window.setTimeout(tryClose, 180);
  }});
  closeBtn?.addEventListener('click', tryClose);
  window.setTimeout(() => {{
    openWest();
    if (hint) hint.textContent = 'Sesión guardada · West ya está al frente y puedes cerrar esta pestaña.';
    try {{ window.close(); }} catch {{}}
  }}, 1600);
}})();
</script>"#
        ),
        "err" => format!(
            r#"<script nonce="{nonce}">
(() => {{
  const hint = document.getElementById('status-hint');
  const openBtn = document.getElementById('open-west-btn');
  const closeBtn = document.getElementById('close-tab-btn');
  openBtn?.addEventListener('click', () => {{
    try {{ fetch('/west-open', {{ method: 'POST', keepalive: true }}).catch(() => {{}}); }} catch {{}}
    window.setTimeout(() => {{
      try {{ window.close(); }} catch {{}}
      if (hint) hint.textContent = 'West quedó al frente. Puedes cerrar esta pestaña.';
    }}, 200);
  }});
  closeBtn?.addEventListener('click', () => {{ try {{ window.close(); }} catch {{}} }});
}})();
</script>"#
        ),
        _ => String::new(),
    };
    (
        headers,
        Html(format!(
            r#"<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/png" href="/west-mark.png">
<title>{title} · West v{APP_VERSION}</title><style>
:root{{color-scheme:dark;--bg:#07080b;--bg-deep:#05060a;--panel:#0e1117;--ink:#f2f5f8;--muted:#a3aeb9;--soft:#707d8a;--accent:#ef233c;--accent-hot:#ff5964;--cyan:#06b6d4;--blue:#2563eb;--green:#16a34a;--ok:#16a34a;--err:#ef233c;--warn:#f59e0b;--border:#242b34;--sans:'Geist',-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;--display:'Archivo Narrow','Arial Narrow','Bahnschrift Condensed',sans-serif;--mono:'Geist Mono','Cascadia Mono',ui-monospace,Consolas,monospace;--ease-out:cubic-bezier(.2,.75,.25,1)}}
*{{box-sizing:border-box}}
html,body{{margin:0;min-height:100%}}
body{{min-height:100vh;display:flex;flex-direction:column;background-color:var(--bg);background-image:radial-gradient(760px circle at 18% 18%,rgba(239,35,60,.14),transparent 58%),radial-gradient(640px circle at 82% 76%,rgba(6,182,212,.11),transparent 60%),linear-gradient(to right,rgba(255,255,255,.022) 1px,transparent 1px),linear-gradient(to bottom,rgba(255,255,255,.022) 1px,transparent 1px);background-size:auto,auto,40px 40px,40px 40px;color:var(--ink);font:15px/1.55 var(--sans);-webkit-font-smoothing:antialiased}}
.site-header{{position:sticky;top:0;z-index:4;background:rgba(7,8,11,.92);backdrop-filter:blur(16px);border-bottom:1px solid var(--border)}}
.header-inner{{width:min(100% - 32px,960px);margin-inline:auto;min-height:62px;display:flex;align-items:center;justify-content:space-between;gap:16px}}
.brand{{display:inline-flex;align-items:center;gap:10px;font:700 23px/1 var(--display);letter-spacing:-.02em;color:var(--ink)}}
.brand img{{width:28px;height:28px;border-radius:4px;display:block;object-fit:contain}}
.header-meta{{display:inline-flex;align-items:center;border:1px solid #243040;border-radius:3px;background:#0c1118;overflow:hidden}}
.version-tag{{padding:0 11px;min-height:34px;display:inline-flex;align-items:center;font:12px/1 var(--mono);color:var(--ink);border-right:1px solid #243040}}
.badge{{min-height:34px;padding:0 12px;display:inline-flex;align-items:center;font:550 11.5px/1 var(--mono);letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}}
.badge[data-tone="ok"]{{color:#4ade80;background:rgba(22,163,74,.10)}}
.badge[data-tone="err"]{{color:var(--accent-hot);background:rgba(239,35,60,.11)}}
.badge[data-tone="wait"]{{color:#67e8f9;background:rgba(6,182,212,.10)}}
.hero-stage{{flex:1;display:grid;place-items:center;padding:32px 16px}}
.hero-shell{{width:100%;max-width:560px;display:grid;gap:0}}
.hero-card{{position:relative;padding:30px 28px 26px;border-radius:4px;background:linear-gradient(180deg,rgba(14,17,23,.97),rgba(8,10,15,.98));border:1px solid var(--border);box-shadow:0 28px 80px rgba(0,0,0,.62),inset 0 1px 0 rgba(255,255,255,.04);display:grid;gap:18px;animation:arrive .45s var(--ease-out) both}}
.hero-card::before{{content:"";position:absolute;inset:0 0 auto 0;height:2px;background:linear-gradient(90deg,var(--accent),var(--blue),var(--cyan))}}
.hero-card[data-tone="err"]::before{{background:linear-gradient(90deg,var(--accent),#f97316)}}
.hero-card::after{{content:"";position:absolute;inset:10px;pointer-events:none;background:linear-gradient(90deg,#6fd9e844,transparent) top left/48px 1px no-repeat,linear-gradient(#6fd9e844,transparent) top left/1px 32px no-repeat,linear-gradient(270deg,#6fd9e844,transparent) bottom right/48px 1px no-repeat,linear-gradient(0deg,#6fd9e844,transparent) bottom right/1px 32px no-repeat}}
@keyframes arrive{{from{{opacity:0;transform:translateY(14px)}}to{{opacity:1;transform:none}}}}
.eyebrow{{display:flex;align-items:center;gap:9px;font:500 11px/1.4 var(--mono);letter-spacing:.105em;text-transform:uppercase;color:var(--accent)}}
.signal-dot{{width:7px;height:7px;flex:none;border-radius:50%;background:var(--accent);box-shadow:0 0 12px rgba(239,35,60,.8)}}
.hero-card[data-tone="ok"] .signal-dot{{background:var(--cyan);box-shadow:0 0 12px rgba(6,182,212,.85)}}
.hero-card[data-tone="ok"] .eyebrow{{color:#67e8f9}}
.hero{{display:flex;align-items:flex-start;gap:16px}}
.emblem{{width:44px;height:44px;border-radius:3px;flex:none;display:grid;place-items:center;border:1px solid #243040;background:#0c1118;color:var(--ink)}}
.emblem[data-tone="ok"]{{color:#4ade80;border-color:rgba(22,163,74,.45);background:rgba(22,163,74,.11)}}
.emblem[data-tone="err"]{{color:var(--accent-hot);border-color:rgba(239,35,60,.45);background:rgba(239,35,60,.11)}}
.emblem[data-tone="wait"]{{color:var(--cyan);border-color:rgba(6,182,212,.45);background:rgba(6,182,212,.11)}}
.check-path{{stroke-dasharray:26;stroke-dashoffset:26;animation:draw .42s .12s var(--ease-out) forwards}}
@keyframes draw{{to{{stroke-dashoffset:0}}}}
.spin-arc{{transform-origin:12px 12px;animation:spin 1s linear infinite}}
@keyframes spin{{to{{transform:rotate(360deg)}}}}
h1{{margin:0 0 8px;font:600 clamp(26px,4vw,34px)/1.02 var(--display);letter-spacing:-.025em;color:var(--ink)}}
p{{margin:0;color:var(--muted);font-size:14px;line-height:1.6}}
.account-pill{{display:inline-flex;align-items:center;gap:9px;width:fit-content;max-width:100%;padding:6px 12px;border-radius:3px;background:#0c1118;border:1px solid #243040;font:12.5px/1.2 var(--mono);color:var(--ink)}}
.account-pill i{{width:6px;height:6px;border-radius:50%;background:var(--green);box-shadow:0 0 8px rgba(22,163,74,.7);flex:none}}
.account-pill span{{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.chips{{display:flex;flex-wrap:wrap;gap:8px}}
.chips span{{display:inline-flex;align-items:center;gap:7px;font:550 12px/1 var(--sans);padding:7px 11px;border-radius:3px;background:#0c1118;border:1px solid #243040;color:var(--ink)}}
.chips span i{{width:5px;height:5px;border-radius:50%;background:var(--cyan);display:inline-block}}
.progress-track{{height:2px;width:100%;background:#1a222d;overflow:hidden}}
.progress-bar{{height:100%;width:100%;background:linear-gradient(90deg,var(--accent),var(--blue),var(--cyan));transform-origin:left center;animation:fill 1.6s cubic-bezier(.2,0,.2,1) forwards}}
@keyframes fill{{from{{transform:scaleX(.08)}}to{{transform:scaleX(1)}}}}
.actions{{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding-top:2px}}
.button{{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 18px;border:1px solid transparent;border-radius:2px;font:600 13.5px/1.2 var(--sans);cursor:pointer;transition:transform .19s var(--ease-out),background-color .19s ease,border-color .19s ease,box-shadow .19s ease}}
.button:active{{transform:translateY(1px)}}
.button-primary{{flex:1;min-width:190px;background:#f2f5f8;border-color:#f2f5f8;color:#0a0d12;box-shadow:inset 0 -2px #ef233c66}}
.button-primary:hover{{background:#fff;box-shadow:0 4px 18px #ef233c55,inset 0 -2px #ef233c66;transform:translateY(-1px)}}
.button-quiet{{background:#0f1520d9;border-color:#2c3b4d;color:var(--ink)}}
.button-quiet:hover{{background:#16202e;border-color:#3f5f7a;transform:translateY(-1px)}}
.hero-rail{{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:12px 6px 0;font:12px/1.5 var(--mono);color:var(--soft)}}
.hero-meta{{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}}
.hero-meta strong{{font-weight:500;color:var(--muted)}}
.status-meta{{display:inline-flex;align-items:center;gap:8px;color:var(--muted)}}
.status-meta i{{width:6px;height:6px;border-radius:50%;background:var(--green);flex:none;display:inline-block}}
.status-meta[data-tone="err"] i{{background:var(--accent)}}
.status-meta[data-tone="wait"] i{{background:var(--cyan)}}
@media(prefers-reduced-motion:reduce){{.hero-card,.check-path,.spin-arc,.progress-bar{{animation:none;stroke-dashoffset:0}}}}
</style></head><body>
<header class="site-header"><div class="header-inner">
  <span class="brand"><img src="/west-mark.png" width="28" height="28" alt=""><span>West</span></span>
  <div class="header-meta"><span class="version-tag">v{APP_VERSION}</span><span class="badge" data-tone="{tone}">{badge}</span></div>
</div></header>
<section class="hero-stage"><div class="hero-shell">
  <main class="hero-card" data-tone="{tone}">
    <div class="eyebrow"><span class="signal-dot" aria-hidden="true"></span><span>{eyebrow_label}</span></div>
    <section class="hero"><div class="emblem" data-tone="{tone}">{icon}</div><div><h1>{title}</h1><p>{detail}</p></div></section>
    {account_html}
    {chips_html}
    {actions_html}
  </main>
  <footer class="hero-rail">
    <span class="hero-meta"><strong>Windows x64</strong><span aria-hidden="true">/</span><span>v{APP_VERSION}</span><span aria-hidden="true">/</span><span>Sesión cifrada DPAPI</span></span>
    <span class="status-meta" data-tone="{tone}"><i aria-hidden="true"></i><span id="status-hint">{footer_hint}</span></span>
  </footer>
</div></section>{script_html}</body></html>"#
        )),
    )
}

fn prompt_mode_for_grant(grant: &str, has_email: bool) -> &'static str {
    match grant {
        "account" => "select_account",
        _ if has_email => "consent",
        _ => "consent select_account",
    }
}

async fn authorize(
    http: &reqwest::Client,
    window: &WebviewWindow,
    state: &AccountState,
    grant: &str,
    previous: Option<&Session>,
) -> Result<Session, String> {
    let scope = google_scopes(grant).ok_or("Opción de conexión no válida.")?;
    let my_id = state.next_callback_id.fetch_add(1, Ordering::Relaxed) + 1;
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    *state.active_cancel.lock().await = Some((my_id, cancel_tx));

    let outcome = authorize_inner(
        http,
        window,
        state,
        scope,
        grant,
        previous,
        my_id,
        &mut cancel_rx,
    )
    .await;
    clear_active_cancel(&state.active_cancel, my_id).await;
    outcome
}

#[allow(clippy::too_many_arguments)]
async fn authorize_inner(
    http: &reqwest::Client,
    window: &WebviewWindow,
    state: &AccountState,
    scope: &str,
    grant: &str,
    previous: Option<&Session>,
    my_id: u64,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<Session, String> {
    let settings = tokio::select! {
        biased;
        _ = wait_cancelled(cancel_rx) => return Err(AUTH_CANCELLED_ERROR.into()),
        res = request(
            http.get(format!("{PROJECT}/auth/v1/settings"))
                .header("apikey", KEY),
        ) => res?,
    };
    if settings["external"]["google"].as_bool() != Some(true) {
        return Err("El inicio con Google todavía no está habilitado para West.".into());
    }
    if let Some((_, prev_stop, mut prev_server)) = state.callback_stop.lock().await.take() {
        shutdown_callback_server(prev_stop, &mut prev_server).await;
    }
    let listener = {
        let mut bound = None;
        for _ in 0..8 {
            if is_cancelled(cancel_rx) {
                return Err(AUTH_CANCELLED_ERROR.into());
            }
            if let Ok(found) = tokio::net::TcpListener::bind("127.0.0.1:47183").await {
                bound = Some(found);
                break;
            }
            tokio::select! {
                biased;
                _ = wait_cancelled(cancel_rx) => return Err(AUTH_CANCELLED_ERROR.into()),
                _ = tokio::time::sleep(Duration::from_millis(45)) => {}
            }
        }
        bound.ok_or("El puerto local de conexión está ocupado. Cierra el otro intento de West.")?
    };
    let verifier = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url = reqwest::Url::parse(&format!("{PROJECT}/auth/v1/authorize"))
        .map_err(|_| "URL de West no válida.")?;
    let has_email = previous.is_some_and(|p| !p.email.trim().is_empty());
    let prompt_mode = prompt_mode_for_grant(grant, has_email);
    {
        let mut qp = url.query_pairs_mut();
        qp.extend_pairs([
            ("provider", "google"),
            ("redirect_to", REDIRECT),
            ("scopes", scope),
            ("code_challenge", &challenge),
            ("code_challenge_method", "s256"),
            ("access_type", "offline"),
            ("prompt", prompt_mode),
            ("include_granted_scopes", "false"),
        ]);
        if let Some(email) = previous.map(|p| p.email.trim()).filter(|s| !s.is_empty()) {
            qp.append_pair("login_hint", email);
        }
    }
    let grant_label: &'static str = match grant {
        "youtube" => "youtube",
        "workspace" => "workspace",
        _ => "account",
    };
    let (send, receive) = oneshot::channel();
    let (outcome, observed) = watch::channel(None::<(bool, String)>);
    let callback = Arc::new(Mutex::new(Some(send)));
    let window_for_open = window.clone();
    let router = Router::new()
        .route(
            "/west-mark.png",
            get(|| async {
                (
                    [
                        (header::CONTENT_TYPE, "image/png"),
                        (header::CACHE_CONTROL, "no-store"),
                    ],
                    WEST_MARK_PNG,
                )
            }),
        )
        .route(
            "/west-open",
            get({
                let w = window_for_open.clone();
                move || async move {
                    raise_window(&w);
                    StatusCode::NO_CONTENT
                }
            })
            .post({
                let w = window_for_open.clone();
                move || async move {
                    raise_window(&w);
                    StatusCode::NO_CONTENT
                }
            }),
        )
        .route(
            "/west-auth",
            get(move |Query(params): Query<Callback>| {
                let callback = callback.clone();
                let mut observed = observed.clone();
                async move {
                    let valid = params.code.filter(|s| !s.is_empty() && s.len() < 2048);
                    if valid.is_none() && params.error.is_none() {
                        return callback_page(
                            "err",
                            "Incompleta",
                            "Respuesta incompleta",
                            "No se recibió el código de autorización. Vuelve a West e inicia la conexión otra vez.",
                            &[],
                            None,
                        )
                        .into_response();
                    }
                    if let Some(send) = callback.lock().await.take() {
                        let _ = send.send(valid);
                    }
                    let _ = tokio::time::timeout(
                        Duration::from_secs(20),
                        observed.wait_for(|value| value.is_some()),
                    )
                    .await;
                    let result_pair = observed.borrow().clone();
                    match result_pair {
                        Some((true, _)) if grant_label == "account" => {
                            return account_connected_redirect();
                        }
                        Some((true, account_hint)) => match grant_label {
                            "youtube" => callback_page(
                                "ok",
                                "YouTube Music listo",
                                "YouTube Music conectado",
                                "Tus listas, canciones que te gustan y canales ya están integrados directamente en West.",
                                &["YouTube Music", "Listas", "Me gusta", "Reproductor West"],
                                Some(&account_hint),
                            ),
                            _ => callback_page(
                                "ok",
                                "Servicios listos",
                                "Google Workspace conectado",
                                "Tu cuenta y tus servicios quedaron vinculados con sincronización bidireccional en West.",
                                &["Calendar", "Tasks", "Classroom", "Drive"],
                                Some(&account_hint),
                            ),
                        },
                        Some((false, _)) => callback_page(
                            "err",
                            "No completada",
                            "Conexión no completada",
                            "Google no concedió todos los permisos o se interrumpió el enlace. Revisa el aviso dentro de West e inténtalo otra vez.",
                            &[],
                            None,
                        ),
                        None => callback_page(
                            "wait",
                            "Verificando",
                            "Verificando tu cuenta",
                            "West está terminando de validar tu sesión en segundo plano.",
                            &[],
                            None,
                        ),
                    }
                    .into_response()
                }
            }),
        );
    let (stop, stopped) = oneshot::channel();
    let mut server = tokio::spawn(async move {
        axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = stopped.await;
            })
            .await
    });
    if window.opener().open_url(url.to_string(), None::<String>).is_err() {
        shutdown_callback_server(stop, &mut server).await;
        return Err("No se pudo abrir el navegador.".into());
    }
    let callback_wait = tokio::select! {
        biased;
        _ = wait_cancelled(cancel_rx) => None,
        _ = &mut server => {
            let _ = stop.send(());
            return Err("La conexión local se interrumpió.".into());
        }
        res = tokio::time::timeout(Duration::from_secs(300), receive) => Some(res),
    };
    let Some(result) = callback_wait else {
        let _ = outcome.send(Some((false, String::new())));
        shutdown_callback_server(stop, &mut server).await;
        return Err(AUTH_CANCELLED_ERROR.into());
    };
    let session = async {
        let code = result
            .map_err(|_| "Se agotó el tiempo para conectar. Puedes intentarlo otra vez.")?
            .map_err(|_| "La conexión se interrumpió.")?
            .ok_or("No se concedió el permiso de Google.")?;
        let response = tokio::select! {
            biased;
            _ = wait_cancelled(cancel_rx) => return Err(AUTH_CANCELLED_ERROR.into()),
            res = request(
                http.post(format!("{PROJECT}/auth/v1/token?grant_type=pkce"))
                    .header("apikey", KEY)
                    .json(&json!({"auth_code": code, "code_verifier": verifier})),
            ) => res?,
        };
        if is_cancelled(cancel_rx) {
            return Err(AUTH_CANCELLED_ERROR.into());
        }
        let session = parse_session(response, previous, grant)?;
        save(&session_path(window)?, &session)?;
        Ok(session)
    }
    .await;
    let hint = session
        .as_ref()
        .map(|s| {
            if !s.email.is_empty() {
                s.email.clone()
            } else {
                s.name.clone()
            }
        })
        .unwrap_or_default();
    let _ = outcome.send(Some((session.is_ok(), hint)));
    if grant != "account" || session.is_err() {
        raise_window(window);
    }
    *state.callback_stop.lock().await = Some((my_id, stop, server));
    let stop_slot = state.callback_stop.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        let taken = {
            let mut slot = stop_slot.lock().await;
            if slot.as_ref().is_some_and(|(id, _, _)| *id == my_id) {
                slot.take()
            } else {
                None
            }
        };
        if let Some((_, tx, mut srv)) = taken {
            shutdown_callback_server(tx, &mut srv).await;
        }
    });
    session
}

#[tauri::command]
pub async fn west_account_cancel(
    state: tauri::State<'_, AccountState>,
) -> Result<bool, String> {
    let tx = state.active_cancel.lock().await.take().map(|(_, tx)| tx);
    if let Some(tx) = tx {
        let _ = tx.send(true);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn west_account_connect(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    grant: Option<String>,
) -> Result<AccountStatus, String> {
    let path = session_path(&window)?;
    let _busy = state
        .busy
        .try_lock()
        .map_err(|_| "West ya está procesando una conexión.")?;
    let previous = load(&path).ok().flatten();
    let session = authorize(
        &client()?,
        &window,
        &state,
        grant.as_deref().unwrap_or("account"),
        previous.as_ref(),
    )
    .await?;
    state.refresh_endpoint_missing.store(false, Ordering::Relaxed);
    Ok(AccountStatus::from_with_state(Some(&session), &state))
}

#[tauri::command]
pub async fn west_account_disconnect(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
) -> Result<(), String> {
    let _busy = state
        .busy
        .try_lock()
        .map_err(|_| "Espera a que termine la conexión actual.")?;
    let path = session_path(&window)?;
    let previous = load(&path).ok().flatten();
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err("No se pudo retirar la sesión guardada.".into()),
    }
    if let Some(session) = previous {
        if let Ok(http) = client() {
            let _ = http
                .post(format!("{PROJECT}/auth/v1/logout?scope=local"))
                .header("apikey", KEY)
                .bearer_auth(session.access)
                .send()
                .await;
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleRequest {
    path: String,
    method: String,
    body: Option<String>,
    content_type: Option<String>,
}

fn google_url(path: &str, method: &reqwest::Method) -> Option<reqwest::Url> {
    if path.len() > 4096 || path.contains(['\\', '#']) || path.chars().any(char::is_control) {
        return None;
    }
    let host = if path.starts_with("/v1/courses") {
        "classroom.googleapis.com"
    } else {
        "www.googleapis.com"
    };
    let url = reqwest::Url::parse(&format!("https://{host}{path}")).ok()?;
    if url.host_str() != Some(host) || !url.username().is_empty() || url.port().is_some() {
        return None;
    }
    let route = url.path();
    let allowed = route == "/calendar/v3/calendars/primary/events"
        || route.starts_with("/calendar/v3/calendars/primary/events/")
        || route.starts_with("/tasks/v1/")
        || route == "/drive/v3/files"
        || route.starts_with("/drive/v3/files/")
        || route == "/upload/drive/v3/files"
        || (*method == reqwest::Method::GET
            && (route == "/v1/courses" || route.starts_with("/v1/courses/")));
    allowed.then_some(url)
}

#[tauri::command]
pub async fn west_google_request(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    args: GoogleRequest,
) -> Result<Value, String> {
    let method = match args.method.as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "PATCH" => reqwest::Method::PATCH,
        "DELETE" => reqwest::Method::DELETE,
        _ => return Err("Operación de Google no válida.".into()),
    };
    let url = google_url(&args.path, &method).ok_or("Ruta de Google no disponible en West.")?;
    let http = client()?;
    let mut session = {
        let _guard = state.busy.lock().await;
        let mut s = require_session(&window, &http).await?;
        if (s.workspace.is_none() || s.workspace_until <= now() + 600)
            && s.workspace_refresh.is_some()
        {
            let outcome = try_refresh_google_grant(
                &http,
                &mut s,
                "workspace",
                Some(&state.refresh_endpoint_missing),
            )
            .await;
            if outcome != RefreshOutcome::Transient {
                if let Ok(path) = session_path(&window) {
                    let _ = save(&path, &s);
                }
            }
        }
        s
    };
    let mut token = session
        .workspace
        .clone()
        .filter(|_| session.workspace_until > 0)
        .ok_or("Renueva el acceso a los servicios de Google desde Perfil y Cuenta.")?;
    if let Some(ref body) = args.body {
        if body.len() > 8_000_000 {
            return Err("El contenido supera el límite de esta operación.".into());
        }
        let content = args.content_type.as_deref().unwrap_or("application/json");
        if content != "application/json"
            && !content.starts_with("multipart/related; boundary=drv_bnd_")
        {
            return Err("Tipo de contenido no permitido.".into());
        }
    }
    let build_req = |tok: &str| {
        let mut r = http.request(method.clone(), url.clone()).bearer_auth(tok);
        if let Some(ref body) = args.body {
            // A backup of several MB does not fit in the short default limit.
            r = r.timeout(Duration::from_secs(90));
            let content = args.content_type.as_deref().unwrap_or("application/json");
            r = r.header("content-type", content).body(body.clone());
        }
        r
    };
    let mut first = build_req(&token).send().await;
    // Reading again is harmless, so a passing network or server fault gets one retry.
    // Writes are never repeated: they could create the same event or file twice.
    if method == reqwest::Method::GET
        && first.as_ref().map_or(true, |r| matches!(r.status().as_u16(), 429 | 500 | 502 | 503 | 504))
    {
        tokio::time::sleep(Duration::from_millis(1200)).await;
        first = build_req(&token).send().await;
    }
    let mut res = first.map_err(|_| "Google no respondió. Revisa la conexión.")?;
    let mut refresh_outcome = RefreshOutcome::Transient;
    if res.status().as_u16() == 401 {
        refresh_outcome = {
            let _guard = state.busy.lock().await;
            let outcome = try_refresh_google_grant(
                &http,
                &mut session,
                "workspace",
                Some(&state.refresh_endpoint_missing),
            )
            .await;
            if outcome != RefreshOutcome::Transient {
                if let Ok(path) = session_path(&window) {
                    let _ = save(&path, &session);
                }
            }
            outcome
        };
        if refresh_outcome == RefreshOutcome::Refreshed {
            if let Some(new_tok) = session.workspace.clone() {
                token = new_tok;
                res = build_req(&token)
                    .send()
                    .await
                    .map_err(|_| "Google no respondió. Revisa la conexión.")?;
            }
        }
    }
    if !res.status().is_success() {
        let status_code = res.status().as_u16();
        let should_clear = status_code == 401
            && (session.workspace_refresh.is_none()
                || refresh_outcome == RefreshOutcome::Unauthorized
                || refresh_outcome == RefreshOutcome::Refreshed);
        if should_clear {
            let _guard = state.busy.lock().await;
            session.workspace_until = 0;
            if let Ok(path) = session_path(&window) {
                let _ = save(&path, &session);
            }
        }
        return Err(format!("Google API error: {}", status_code));
    }
    if res.status() == reqwest::StatusCode::NO_CONTENT {
        return Ok(Value::Null);
    }
    res.json()
        .await
        .map_err(|_| "Google devolvió datos inesperados.".into())
}

fn map_account_data_error(status: u16, message: Option<&str>, code: Option<&str>) -> String {
    let msg = message.unwrap_or("").trim();
    match msg {
        "La copia cambió en otro equipo" => {
            "La copia cambió en otro equipo. Actualiza su estado antes de guardar.".into()
        }
        "Límite diario de reportes alcanzado" => {
            "Alcanzaste el límite diario de 10 reportes. Podrás enviar más mañana.".into()
        }
        "Acceso reservado" => {
            "Este panel está reservado para la cuenta administradora de West.".into()
        }
        "Cuenta requerida" => {
            "Tu sesión de West expiró. Reconecta tu cuenta en Ajustes → Perfil y Cuenta.".into()
        }
        _ if status == 401 => {
            "Tu sesión de West expiró. Reconecta tu cuenta en Ajustes → Perfil y Cuenta.".into()
        }
        _ if msg.contains("feedback_detail_check")
            || msg.contains("feedback_area_check")
            || code == Some("23514") =>
        {
            "Revisa que el mensaje tenga entre 12 y 4000 caracteres y un apartado válido.".into()
        }
        _ => format!(
            "West-app rechazó la operación (HTTP {status}). Comprueba la cuenta y vuelve a intentarlo."
        ),
    }
}

async fn send_account_data_rpc(
    http: &reqwest::Client,
    name: &str,
    access_token: &str,
    body: Vec<u8>,
) -> Result<reqwest::Response, String> {
    http.post(format!("{PROJECT}/rest/v1/rpc/{name}"))
        .header("apikey", KEY)
        .bearer_auth(access_token)
        .header("content-type", "application/json")
        .timeout(Duration::from_secs(15))
        .body(body)
        .send()
        .await
        .map_err(|_| "No se pudo contactar con West-app.".to_string())
}

#[tauri::command]
pub async fn west_account_data(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    name: String,
    data: Value,
) -> Result<Value, String> {
    if !matches!(
        name.as_str(),
        "west_is_owner"
            | "west_feedback"
            | "west_usage_consent"
            | "west_usage_record"
            | "west_backup"
            | "west_admin_summary"
    ) {
        return Err("Operación de cuenta no reconocida.".into());
    }
    let body = serde_json::to_vec(&data).map_err(|_| "Datos de cuenta no válidos.")?;
    if body.len()
        > if name == "west_backup" {
            6_000_000
        } else {
            24_000
        }
    {
        return Err("Los datos superan el tamaño permitido.".into());
    }
    let http = client()?;
    let mut session = {
        let _guard = state.busy.lock().await;
        require_session(&window, &http).await?
    };
    let mut response = send_account_data_rpc(&http, &name, &session.access, body.clone()).await?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        let refreshed_access = {
            let _guard = state.busy.lock().await;
            if let Ok(path) = session_path(&window) {
                if let Ok(Some(latest)) = load(&path) {
                    session = latest;
                }
                if refresh_supabase_session_in_place(&http, &mut session).await {
                    let _ = save(&path, &session);
                    Some(session.access.clone())
                } else {
                    None
                }
            } else {
                None
            }
        };
        if let Some(token) = refreshed_access {
            response = send_account_data_rpc(&http, &name, &token, body).await?;
        }
    }
    let status = response.status();
    if !status.is_success() {
        let error = response.json::<Value>().await.unwrap_or_default();
        return Err(map_account_data_error(
            status.as_u16(),
            error["message"].as_str(),
            error["code"].as_str(),
        ));
    }
    response
        .json()
        .await
        .map_err(|_| "West-app devolvió datos inesperados.".into())
}

#[tauri::command]
pub async fn west_account_music_preference(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    music_only: Option<bool>,
) -> Result<bool, String> {
    let _busy = state.busy.lock().await;
    let http = client()?;
    let session = require_session(&window, &http).await?;
    let url = format!("{PROJECT}/rest/v1/west_music_preferences");
    if let Some(value) = music_only {
        let response = http
            .post(&url)
            .header("apikey", KEY)
            .bearer_auth(&session.access)
            .header(
                "Prefer",
                "resolution=merge-duplicates,missing=default,return=minimal",
            )
            .json(&json!({"music_only":value}))
            .send()
            .await
            .map_err(|_| "No se pudo guardar el filtro.")?;
        if response.status().is_success() {
            return Ok(value);
        }
        return Err("No se pudo guardar el filtro de música.".into());
    }
    let data = request(
        http.get(url)
            .header("apikey", KEY)
            .bearer_auth(session.access)
            .query(&[("select", "music_only"), ("limit", "1")]),
    )
    .await?;
    Ok(data[0]["music_only"].as_bool().unwrap_or(true))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Browse {
    view: String,
    query: Option<String>,
    playlist: Option<String>,
    page: Option<String>,
    music_only: Option<bool>,
    #[serde(default)]
    fetch_all: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    title: String,
    channel: String,
    channel_id: String,
    thumbnail: String,
    embeddable: bool,
    duration: u32,
    #[serde(default)]
    item_count: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    items: Vec<Item>,
    next: Option<String>,
}

fn parse_iso_duration(raw: &str) -> u32 {
    if !raw.starts_with("PT") {
        return 0;
    }
    let mut total: u32 = 0;
    let mut num: u32 = 0;
    for ch in raw[2..].chars() {
        if let Some(d) = ch.to_digit(10) {
            num = num.saturating_mul(10).saturating_add(d);
        } else {
            match ch {
                'H' => total = total.saturating_add(num.saturating_mul(3600)),
                'M' => total = total.saturating_add(num.saturating_mul(60)),
                'S' => total = total.saturating_add(num),
                _ => {}
            }
            num = 0;
        }
    }
    total
}

fn item_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 100
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn allowed_yt_thumbnail(url: &str) -> bool {
    url.starts_with("https://i.ytimg.com/")
        || url.starts_with("https://yt3.ggpht.com/")
        || url.starts_with("https://yt3.googleusercontent.com/")
}

fn is_junk_music_channel_name(title: &str) -> bool {
    let lower = title.trim().to_ascii_lowercase();
    if lower.len() < 2 {
        return true;
    }
    const JUNK_PHRASES: &[&str] = &[
        "lyrics",
        "letras hd",
        "con letra",
        "sub español",
        "sub espanol",
        "subtitulad",
        "traducid",
        "karaoke",
        "nightcore",
        "8d audio",
        "slowed + reverb",
        "slowed and reverb",
        "full album",
        "recopilacion",
        "recopilación",
        "compilation",
        "top 50",
        "top 100",
        "musica variada",
        "música variada",
        "no copyright",
        "copyright free",
    ];
    if JUNK_PHRASES.iter().any(|p| lower.contains(p)) {
        return true;
    }
    matches!(
        lower.as_str(),
        "youtube" | "youtube music" | "music" | "música" | "audio" | "varios artistas" | "various artists" | "gameplay" | "gaming"
    )
}

fn is_music_artist_channel(
    channel_row: &Value,
    known_music_ids: &std::collections::HashSet<String>,
) -> bool {
    let cid = channel_row["id"].as_str().unwrap_or("");
    let raw_title = channel_row["snippet"]["title"].as_str().unwrap_or("");
    let title = decode_html_entities(raw_title);
    if title.trim().is_empty() || is_junk_music_channel_name(&title) {
        return false;
    }
    if !cid.is_empty() && known_music_ids.contains(cid) {
        return true;
    }
    let lower = title.trim().to_ascii_lowercase();
    if lower.ends_with(" - topic") || (lower.len() > 5 && lower.ends_with("vevo")) {
        return true;
    }
    if let Some(cats) = channel_row["topicDetails"]["topicCategories"].as_array() {
        return cats.iter().filter_map(|v| v.as_str()).any(|url| {
            let u = url.to_ascii_lowercase();
            u.ends_with("/music")
                || u.contains("_music")
                || u.contains("music_of_")
                || u.ends_with("/musician")
                || u.ends_with("/singing")
                || u.ends_with("/rhythm_and_blues")
                || u.ends_with("/reggae")
                || u.ends_with("/jazz")
                || u.ends_with("/hip_hop")
                || u.ends_with("/heavy_metal")
        });
    }
    false
}

fn channel_item_from_row(row: &Value) -> Option<Item> {
    let cid = row["id"].as_str()?;
    if !item_id(cid) {
        return None;
    }
    let title: String = decode_html_entities(row["snippet"]["title"].as_str()?)
        .chars()
        .take(150)
        .collect();
    if title.trim().is_empty() {
        return None;
    }
    let thumbnail = ["high", "medium", "default"]
        .iter()
        .find_map(|key| row["snippet"]["thumbnails"][*key]["url"].as_str())
        .filter(|url| allowed_yt_thumbnail(url))
        .unwrap_or("");
    Some(Item {
        id: cid.into(),
        title: title.clone(),
        channel: title,
        channel_id: cid.into(),
        thumbnail: thumbnail.into(),
        embeddable: true,
        duration: 0,
        item_count: 0,
    })
}

fn read_item(row: &Value, kind: &str, filter_music: bool) -> Option<Item> {
    let snippet = &row["snippet"];
    if kind == "subscriptions" {
        let cid = snippet["resourceId"]["channelId"].as_str()?;
        if !item_id(cid) {
            return None;
        }
        let title: String = decode_html_entities(snippet["title"].as_str()?)
            .chars()
            .take(150)
            .collect();
        if title.trim().is_empty() {
            return None;
        }
        let thumbnail = ["high", "medium", "default"]
            .iter()
            .find_map(|key| snippet["thumbnails"][*key]["url"].as_str())
            .filter(|url| allowed_yt_thumbnail(url))
            .unwrap_or("");
        return Some(Item {
            id: cid.into(),
            title: title.clone(),
            channel: title,
            channel_id: cid.into(),
            thumbnail: thumbnail.into(),
            embeddable: true,
            duration: 0,
            item_count: 0,
        });
    }
    if filter_music && snippet["categoryId"].as_str() != Some("10") {
        return None;
    }
    let id = if kind == "search" {
        row["id"]["videoId"].as_str()?
    } else {
        row["id"].as_str()?
    };
    if !item_id(id) || kind != "playlists" && id.len() != 11 {
        return None;
    }
    let thumbnail = ["high", "medium", "standard", "default"]
        .iter()
        .find_map(|key| snippet["thumbnails"][*key]["url"].as_str())
        .filter(|url| allowed_yt_thumbnail(url))
        .unwrap_or("");
    let duration = row["contentDetails"]["duration"]
        .as_str()
        .map(parse_iso_duration)
        .unwrap_or(0);
    let item_count = if kind == "playlists" {
        row["contentDetails"]["itemCount"].as_u64().unwrap_or(0) as u32
    } else {
        0
    };
    Some(Item {
        id: id.into(),
        title: decode_html_entities(snippet["title"].as_str()?).chars().take(200).collect(),
        channel: decode_html_entities(snippet["channelTitle"].as_str().unwrap_or(""))
            .chars()
            .take(150)
            .collect(),
        channel_id: snippet["channelId"]
            .as_str()
            .filter(|id| item_id(id))
            .unwrap_or("")
            .into(),
        thumbnail: thumbnail.into(),
        embeddable: row["status"]["embeddable"].as_bool().unwrap_or(true),
        duration,
        item_count,
    })
}

async fn youtube(
    http: &reqwest::Client,
    token: &str,
    resource: &str,
    params: &[(&str, &str)],
) -> Result<Value, String> {
    request(
        http.get(format!("https://www.googleapis.com/youtube/v3/{resource}"))
            .bearer_auth(token)
            .query(params),
    )
    .await
}

async fn youtube_authorized(
    window: &WebviewWindow,
    http: &reqwest::Client,
    session: &mut Session,
    token: &mut String,
    resource: &str,
    params: &[(&str, &str)],
    endpoint_missing: &AtomicBool,
) -> Result<Value, String> {
    match youtube(http, token, resource, params).await {
        Ok(d) => Ok(d),
        Err(err) => {
            if !err.contains("caducado") {
                return Err(err);
            }
            let outcome =
                try_refresh_google_grant(http, session, "youtube", Some(endpoint_missing)).await;
            match outcome {
                RefreshOutcome::Refreshed => {
                    if let Ok(path) = session_path(window) {
                        let _ = save(&path, session);
                    }
                    let Some(new_tok) = session.youtube.clone() else {
                        return Err(err);
                    };
                    *token = new_tok;
                    match youtube(http, token, resource, params).await {
                        Ok(retried) => Ok(retried),
                        Err(retry_err) => {
                            if retry_err.contains("caducado") {
                                session.youtube_until = 0;
                                if let Ok(path) = session_path(window) {
                                    let _ = save(&path, session);
                                }
                            }
                            Err(retry_err)
                        }
                    }
                }
                RefreshOutcome::Unauthorized => {
                    if let Ok(path) = session_path(window) {
                        let _ = save(&path, session);
                    }
                    Err(err)
                }
                RefreshOutcome::Transient => {
                    if session.youtube_refresh.is_none() {
                        session.youtube_until = 0;
                        if let Ok(path) = session_path(window) {
                            let _ = save(&path, session);
                        }
                    }
                    Err(err)
                }
            }
        }
    }
}

async fn fetch_youtube_pages(
    window: &WebviewWindow,
    http: &reqwest::Client,
    session: &mut Session,
    token: &mut String,
    resource: &str,
    base_params: &[(&str, &str)],
    start_page: Option<&str>,
    max_pages: usize,
    endpoint_missing: &AtomicBool,
) -> Result<(Vec<Value>, Option<String>), String> {
    let mut rows = Vec::new();
    let mut page_tok = start_page.map(str::to_owned);
    for _ in 0..max_pages.max(1) {
        let mut params: Vec<(&str, &str)> = base_params.to_vec();
        if let Some(ref p) = page_tok {
            params.push(("pageToken", p.as_str()));
        }
        let data = youtube_authorized(
            window,
            http,
            session,
            token,
            resource,
            &params,
            endpoint_missing,
        )
        .await?;
        if let Some(items) = data["items"].as_array() {
            rows.extend(items.iter().cloned());
        }
        page_tok = data["nextPageToken"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        if page_tok.is_none() {
            break;
        }
    }
    Ok((rows, page_tok))
}

#[tauri::command]
pub async fn west_youtube_browse(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    args: Browse,
) -> Result<Page, String> {
    let _busy = state.busy.lock().await;
    let http = client()?;
    let mut session = require_session(&window, &http).await?;
    if (session.youtube.is_none() || session.youtube_until <= now() + 600)
        && session.youtube_refresh.is_some()
    {
        let outcome = try_refresh_google_grant(
            &http,
            &mut session,
            "youtube",
            Some(&state.refresh_endpoint_missing),
        )
        .await;
        if outcome != RefreshOutcome::Transient {
            if let Ok(path) = session_path(&window) {
                let _ = save(&path, &session);
            }
        }
    }
    let mut token = session
        .youtube
        .clone()
        .filter(|_| session.youtube_until > 0)
        .ok_or("Vuelve a vincular la cuenta para renovar el permiso de lectura de YouTube.")?;
    if let Some(page) = args.page.as_deref() {
        if page.len() > 512 {
            return Err("Página de YouTube no válida.".into());
        }
    }
    let fetch_all = args.fetch_all || matches!(args.view.as_str(), "lists" | "artists");
    let max_pages: usize = if fetch_all { 6 } else { 1 };

    if args.view == "artists" {
        let mut known_music_ids = std::collections::HashSet::<String>::new();
        let mut fallback_by_channel = std::collections::HashMap::<String, Item>::new();

        // 1. Strictly collect music channel IDs from liked music videos (categoryId == "10").
        let like_res = fetch_youtube_pages(
            &window,
            &http,
            &mut session,
            &mut token,
            "videos",
            &[("part", "snippet,status,contentDetails"), ("myRating", "like"), ("maxResults", "50")],
            None,
            if fetch_all { 3 } else { 1 },
            &state.refresh_endpoint_missing,
        )
        .await;
        let like_err = match like_res {
            Ok((like_rows, _)) => {
                for row in &like_rows {
                    if let Some(mut item) = read_item(row, "videos", true) {
                        if !item.channel_id.is_empty() && !is_junk_music_channel_name(&item.channel) {
                            known_music_ids.insert(item.channel_id.clone());
                            item.title = item.channel.clone();
                            fallback_by_channel.entry(item.channel_id.clone()).or_insert(item);
                        }
                    }
                }
                None
            }
            Err(err) => Some(err),
        };

        // 2. Also inspect user playlists for additional saved music artists (categoryId == "10" only).
        if fetch_all {
            if let Ok((pl_rows, _)) = fetch_youtube_pages(
                &window,
                &http,
                &mut session,
                &mut token,
                "playlists",
                &[("part", "contentDetails"), ("mine", "true"), ("maxResults", "25")],
                None,
                1,
                &state.refresh_endpoint_missing,
            )
            .await
            {
                let mut pl_video_ids: Vec<String> = Vec::new();
                for pl in pl_rows.iter().take(4) {
                    let Some(pl_id) = pl["id"].as_str().filter(|id| item_id(id)) else {
                        continue;
                    };
                    if let Ok((pl_items, _)) = fetch_youtube_pages(
                        &window,
                        &http,
                        &mut session,
                        &mut token,
                        "playlistItems",
                        &[("part", "contentDetails"), ("playlistId", pl_id), ("maxResults", "50")],
                        None,
                        1,
                        &state.refresh_endpoint_missing,
                    )
                    .await
                    {
                        for row in &pl_items {
                            if let Some(vid) = row["contentDetails"]["videoId"].as_str().filter(|id| item_id(id) && id.len() == 11) {
                                if !pl_video_ids.iter().any(|v| v == vid) {
                                    pl_video_ids.push(vid.to_owned());
                                }
                            }
                            if pl_video_ids.len() >= 100 {
                                break;
                            }
                        }
                    }
                    if pl_video_ids.len() >= 100 {
                        break;
                    }
                }
                for chunk in pl_video_ids.chunks(50) {
                    let joined = chunk.join(",");
                    if let Ok(detail) = youtube_authorized(
                        &window,
                        &http,
                        &mut session,
                        &mut token,
                        "videos",
                        &[("part", "snippet,status,contentDetails"), ("id", &joined)],
                        &state.refresh_endpoint_missing,
                    )
                    .await
                    {
                        if let Some(rows) = detail["items"].as_array() {
                            for row in rows {
                                if let Some(mut item) = read_item(row, "videos", true) {
                                    if !item.channel_id.is_empty() && !is_junk_music_channel_name(&item.channel) {
                                        known_music_ids.insert(item.channel_id.clone());
                                        item.title = item.channel.clone();
                                        fallback_by_channel.entry(item.channel_id.clone()).or_insert(item);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Collect subscribed channel IDs, then verify topicDetails/Music classification in batches of 50.
        let mut candidate_ids: Vec<String> = known_music_ids.iter().cloned().collect();
        let mut sub_by_channel = std::collections::HashMap::<String, Item>::new();
        if let Ok((sub_rows, _)) = fetch_youtube_pages(
            &window,
            &http,
            &mut session,
            &mut token,
            "subscriptions",
            &[("part", "snippet"), ("mine", "true"), ("maxResults", "50")],
            args.page.as_deref(),
            if fetch_all { 4 } else { 1 },
            &state.refresh_endpoint_missing,
        )
        .await
        {
            for row in &sub_rows {
                if let Some(item) = read_item(row, "subscriptions", false) {
                    if !candidate_ids.iter().any(|id| id == &item.channel_id) {
                        candidate_ids.push(item.channel_id.clone());
                    }
                    sub_by_channel.entry(item.channel_id.clone()).or_insert(item);
                }
            }
        }

        if candidate_ids.is_empty() {
            if let Some(err) = like_err {
                return Err(err);
            }
            return Ok(Page { items: vec![], next: None });
        }

        let mut out: Vec<Item> = Vec::new();
        let mut seen_channels = std::collections::HashSet::<String>::new();
        let mut verified_via_channels = false;
        for chunk in candidate_ids.chunks(50) {
            let joined = chunk.join(",");
            if let Ok(detail) = youtube_authorized(
                &window,
                &http,
                &mut session,
                &mut token,
                "channels",
                &[("part", "snippet,topicDetails"), ("id", &joined)],
                &state.refresh_endpoint_missing,
            )
            .await
            {
                verified_via_channels = true;
                if let Some(rows) = detail["items"].as_array() {
                    for row in rows {
                        if is_music_artist_channel(row, &known_music_ids) {
                            if let Some(item) = channel_item_from_row(row) {
                                if seen_channels.insert(item.channel_id.clone()) {
                                    out.push(item);
                                }
                            }
                        }
                    }
                }
            }
        }

        // If the channels metadata lookup failed, never blindly dump non-music subscriptions:
        // emit only verified music-video channels plus obvious Topic/VEVO channels.
        if !verified_via_channels {
            for (cid, item) in sub_by_channel {
                let lower = item.title.trim().to_ascii_lowercase();
                if !is_junk_music_channel_name(&item.title)
                    && (known_music_ids.contains(&cid) || lower.ends_with(" - topic") || (lower.len() > 5 && lower.ends_with("vevo")))
                    && seen_channels.insert(cid)
                {
                    out.push(item);
                }
            }
        }
        for (cid, item) in fallback_by_channel {
            if known_music_ids.contains(&cid) && seen_channels.insert(cid) {
                out.push(item);
            }
        }

        return Ok(Page { items: out, next: None });
    }

    let query = args.query.as_deref().unwrap_or("").trim();
    let mut base_params: Vec<(&str, &str)> = vec![("part", "snippet,status,contentDetails"), ("maxResults", "50")];
    let resource = match args.view.as_str() {
        "lists" => {
            base_params[0].1 = "snippet,contentDetails";
            base_params.push(("mine", "true"));
            "playlists"
        }
        "list" => {
            let playlist = args
                .playlist
                .as_deref()
                .filter(|id| item_id(id))
                .ok_or("Lista no válida.")?;
            base_params[0].1 = "contentDetails";
            base_params.push(("playlistId", playlist));
            "playlistItems"
        }
        "favorites" | "library" => {
            base_params.push(("myRating", "like"));
            "videos"
        }
        "discover" if query.is_empty() => {
            base_params.extend([("chart", "mostPopular"), ("videoCategoryId", "10")]);
            "videos"
        }
        "discover" if query.chars().count() <= 150 => {
            base_params[0].1 = "snippet";
            base_params[1].1 = "25";
            base_params.extend([
                ("q", query),
                ("type", "video"),
                ("videoCategoryId", "10"),
            ]);
            "search"
        }
        _ => return Err("Consulta de YouTube no válida.".into()),
    };

    let (mut rows, next) = fetch_youtube_pages(
        &window,
        &http,
        &mut session,
        &mut token,
        resource,
        &base_params,
        args.page.as_deref(),
        max_pages,
        &state.refresh_endpoint_missing,
    )
    .await?;

    let filter_music =
        matches!(args.view.as_str(), "favorites" | "library") && args.music_only.unwrap_or(true);
    let mut effective_resource = resource;
    if resource == "playlistItems" || resource == "search" {
        let ids: Vec<String> = rows
            .iter()
            .filter_map(|row| {
                if resource == "search" {
                    row["id"]["videoId"].as_str()
                } else {
                    row["contentDetails"]["videoId"].as_str()
                }
            })
            .filter(|id| item_id(id) && id.len() == 11)
            .map(str::to_owned)
            .collect();
        if ids.is_empty() {
            return Ok(Page {
                items: vec![],
                next,
            });
        }
        let mut detail_rows = Vec::with_capacity(ids.len());
        for chunk in ids.chunks(50) {
            let ordered = chunk.join(",");
            match youtube_authorized(
                &window,
                &http,
                &mut session,
                &mut token,
                "videos",
                &[("part", "snippet,status,contentDetails"), ("id", &ordered)],
                &state.refresh_endpoint_missing,
            )
            .await
            {
                Ok(detail) => {
                    if let Some(items) = detail["items"].as_array() {
                        detail_rows.extend(items.iter().cloned());
                    }
                }
                Err(err) if resource == "playlistItems" && detail_rows.is_empty() => return Err(err),
                Err(_) => break,
            }
        }
        if !detail_rows.is_empty() {
            rows = ids
                .iter()
                .filter_map(|id| {
                    detail_rows
                        .iter()
                        .find(|row| row["id"].as_str() == Some(id.as_str()))
                        .cloned()
                })
                .collect();
            effective_resource = "videos";
        } else if resource == "playlistItems" {
            rows.clear();
        }
    }
    Ok(Page {
        items: rows
            .iter()
            .filter_map(|row| read_item(row, effective_resource, filter_music))
            .collect(),
        next,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_redirect_uses_the_public_west_page_without_session_data() {
        let response = account_connected_redirect();
        assert_eq!(response.status(), StatusCode::SEE_OTHER);
        assert_eq!(
            response.headers()[header::LOCATION],
            "https://west.authomia.cloud/cuenta-conectada.html"
        );
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        assert_eq!(response.headers()[header::REFERRER_POLICY], "no-referrer");
    }

    fn auth_response(id: &str, token: &str) -> Value {
        json!({"access_token":"supabase", "refresh_token":"combined-session-refresh", "provider_token":token, "user":{"id":id}})
    }

    #[test]
    fn authorizes_drive_and_youtube_in_separate_google_requests() {
        let workspace = google_scopes("workspace").unwrap();
        assert!(workspace.split_whitespace().any(|scope| scope.ends_with("/drive.file")));
        assert!(!workspace.contains("youtube"));
        assert_eq!(google_scopes("youtube"), Some(READ_SCOPE));
        assert!(google_scopes("full").is_none());
    }

    #[test]
    fn retains_both_grants_for_the_same_account_in_either_order() {
        for (first, second) in [("workspace", "youtube"), ("youtube", "workspace")] {
            let account = parse_session(auth_response("test-user", first), None, first).unwrap();
            let joined = parse_session(auth_response("test-user", second), Some(&account), second).unwrap();
            let refreshed = parse_session(auth_response("test-user", "ignored"), Some(&joined), "").unwrap();
            assert_eq!(refreshed.workspace.as_deref(), Some("workspace"));
            assert_eq!(refreshed.youtube.as_deref(), Some("youtube"));
            assert!(parse_session(auth_response("other-user", "other"), Some(&joined), second).is_err());
        }
    }

    #[test]
    fn parses_music_and_respects_embedding_restrictions() {
        let mut row = json!({
            "id": "A123456789z",
            "snippet": {
                "title": "Canción",
                "categoryId": "10",
                "thumbnails": {"medium": {"url": "https://i.ytimg.com/vi/A123456789z/mqdefault.jpg"}}
            },
            "status": {"embeddable": false}
        });
        let music = read_item(&row, "videos", true).unwrap();
        assert!(!music.embeddable);
        assert!(!music.thumbnail.is_empty());
        row["snippet"]["categoryId"] = json!("22");
        assert!(read_item(&row, "videos", true).is_none());
        assert!(read_item(&row, "videos", false).is_some());
        row["id"] = json!("not/a/video");
        assert!(read_item(&row, "videos", false).is_none());
    }

    #[test]
    fn parses_iso_durations_and_renders_styled_callback() {
        assert_eq!(parse_iso_duration("PT3M42S"), 222);
        assert_eq!(parse_iso_duration("PT1H2M5S"), 3725);
        assert_eq!(parse_iso_duration("PT45S"), 45);
        assert_eq!(parse_iso_duration("invalid"), 0);
        assert_eq!(escape_html("<a&b>"), "&lt;a&amp;b&gt;");
        assert_eq!(decode_html_entities("Rock &amp; Roll &#39;Live&#39; &quot;HD&quot; &#x27;26&#x27;"), "Rock & Roll 'Live' \"HD\" '26'");
        assert_eq!(decode_html_entities("Sin &unknown; entidades"), "Sin &unknown; entidades");
        let (headers, html) = callback_page(
            "ok",
            "Listo",
            "Conectado",
            "Detalle",
            &["Calendar", "YouTube Music"],
            Some("user@example.com"),
        );
        assert!(headers[2].1.contains("nonce-"));
        assert!(headers[2].1.contains("img-src 'self'"));
        assert!(html.0.contains("/west-mark.png"));
        assert!(html.0.contains("/west-open"));
        assert!(html.0.contains("user@example.com"));
        assert!(html.0.contains("YouTube Music"));
        assert!(html.0.contains("Conectado"));
        assert!(html.0.contains(concat!("v", env!("CARGO_PKG_VERSION"))));
        assert!(html.0.contains("#07080b"));
        assert!(html.0.contains("Windows x64"));
        let status = AccountStatus::from(Some(
            &parse_session(auth_response("u1", "yt"), None, "youtube").unwrap(),
        ));
        assert!(status.youtube_linked);
        assert!(!status.workspace_linked);
    }

    #[test]
    fn preserves_refresh_tokens_across_session_updates() {
        let yt = parse_session(
            json!({
                "access_token": "s1",
                "refresh_token": "r1",
                "provider_token": "yt-tok",
                "provider_refresh_token": "yt-refresh",
                "user": {"id": "u1", "email": "u@west.edu"}
            }),
            None,
            "youtube",
        )
        .unwrap();
        let merged = parse_session(
            json!({
                "access_token": "s2",
                "refresh_token": "r2",
                "provider_token": "ws-tok",
                "provider_refresh_token": "ws-refresh",
                "user": {"id": "u1"}
            }),
            Some(&yt),
            "workspace",
        )
        .unwrap();
        let refreshed = parse_session(auth_response("u1", "ignored"), Some(&merged), "").unwrap();
        assert_eq!(refreshed.youtube_refresh.as_deref(), Some("yt-refresh"));
        assert_eq!(refreshed.workspace_refresh.as_deref(), Some("ws-refresh"));
        let active_status = AccountStatus::from(Some(&refreshed));
        assert!(active_status.youtube_linked);
        assert!(active_status.workspace_linked);
        assert!(active_status.youtube_can_refresh);
        assert!(active_status.workspace_can_refresh);

        let mut expired = refreshed;
        expired.youtube_until = 0;
        expired.workspace_until = 0;
        let expired_status = AccountStatus::from(Some(&expired));
        assert!(expired_status.connected);
        assert!(expired_status.youtube_linked);
        assert!(expired_status.workspace_linked);
        assert!(expired_status.youtube_can_refresh);
        assert!(expired_status.workspace_can_refresh);
        assert!(!expired_status.youtube_ready);
        assert!(!expired_status.workspace_ready);
    }

    #[test]
    fn classifies_refresh_error_responses_accurately() {
        assert_eq!(
            classify_refresh_error(404, r#"{"code":"NOT_FOUND"}"#),
            RefreshErrorKind::EndpointUnavailable
        );
        assert_eq!(
            classify_refresh_error(500, r#"{"error":"Missing server configuration"}"#),
            RefreshErrorKind::EndpointUnavailable
        );
        assert_eq!(
            classify_refresh_error(401, r#"{"error":"Invalid session","code":"invalid_supabase_session"}"#),
            RefreshErrorKind::SupabaseSessionInvalid
        );
        assert_eq!(
            classify_refresh_error(401, r#"{"error":"Refresh rejected by Google","code":"google_refresh_rejected"}"#),
            RefreshErrorKind::GoogleRefreshRejected
        );
        assert_eq!(
            classify_refresh_error(502, r#"{"error":"Google token service unavailable"}"#),
            RefreshErrorKind::Transient
        );
    }

    #[test]
    fn always_requests_consent_for_youtube_and_workspace_grants() {
        assert_eq!(prompt_mode_for_grant("account", false), "select_account");
        assert_eq!(prompt_mode_for_grant("account", true), "select_account");
        assert!(prompt_mode_for_grant("youtube", false).contains("consent"));
        assert!(prompt_mode_for_grant("youtube", true).contains("consent"));
        assert!(prompt_mode_for_grant("workspace", false).contains("consent"));
        assert!(prompt_mode_for_grant("workspace", true).contains("consent"));
    }

    #[test]
    fn parses_subscriptions_and_playlist_counts() {
        let sub = json!({
            "snippet": {
                "title": "Bad Bunny",
                "resourceId": { "channelId": "UCmBA_wu8xGg1OfOkfW13Q0Q" },
                "thumbnails": {
                    "high": { "url": "https://yt3.ggpht.com/ytc/sample-avatar=s240-c-k-c0x00ffffff-no-rj" }
                }
            }
        });
        let parsed_sub = read_item(&sub, "subscriptions", true).unwrap();
        assert_eq!(parsed_sub.id, "UCmBA_wu8xGg1OfOkfW13Q0Q");
        assert_eq!(parsed_sub.channel, "Bad Bunny");
        assert!(parsed_sub.thumbnail.starts_with("https://yt3.ggpht.com/"));

        let playlist = json!({
            "id": "PL1234567890abcdef",
            "snippet": {
                "title": "Mi Lista &amp; Favoritas",
                "channelTitle": "Usuario",
                "thumbnails": { "medium": { "url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg" } }
            },
            "contentDetails": { "itemCount": 42 }
        });
        let parsed_pl = read_item(&playlist, "playlists", false).unwrap();
        assert_eq!(parsed_pl.title, "Mi Lista & Favoritas");
        assert_eq!(parsed_pl.item_count, 42);
    }

    #[test]
    fn filters_only_music_artist_channels() {
        let mut known_music = std::collections::HashSet::new();
        known_music.insert("UCknownArtist".to_string());
        known_music.insert("UCjunkLyrics".to_string());

        let gaming = json!({
            "id": "UCgaming",
            "snippet": { "title": "PewDiePlayz" },
            "topicDetails": { "topicCategories": ["https://en.wikipedia.org/wiki/Video_game_culture"] }
        });
        assert!(!is_music_artist_channel(&gaming, &known_music));

        let junk = json!({
            "id": "UCjunkLyrics",
            "snippet": { "title": "Letras HD Oficial" },
            "topicDetails": { "topicCategories": ["https://en.wikipedia.org/wiki/Music"] }
        });
        assert!(!is_music_artist_channel(&junk, &known_music));

        let pop_artist = json!({
            "id": "UCshakira",
            "snippet": { "title": "Shakira" },
            "topicDetails": { "topicCategories": ["https://en.wikipedia.org/wiki/Pop_music"] }
        });
        assert!(is_music_artist_channel(&pop_artist, &known_music));

        let topic = json!({
            "id": "UCtopic",
            "snippet": { "title": "Bad Bunny - Topic" },
            "topicDetails": { "topicCategories": [] }
        });
        assert!(is_music_artist_channel(&topic, &known_music));

        let from_library = json!({
            "id": "UCknownArtist",
            "snippet": { "title": "Morat" },
            "topicDetails": { "topicCategories": [] }
        });
        assert!(is_music_artist_channel(&from_library, &known_music));
    }

    #[test]
    fn maps_account_data_rpc_errors_clearly() {
        assert!(map_account_data_error(400, Some("Límite diario de reportes alcanzado"), None).contains("10 reportes"));
        assert!(map_account_data_error(403, Some("Acceso reservado"), None).contains("administradora"));
        assert!(map_account_data_error(401, None, None).contains("expiró"));
        assert!(map_account_data_error(400, Some("new row for relation violates check constraint \"feedback_detail_check\""), Some("23514")).contains("12 y 4000"));
        assert!(map_account_data_error(500, Some("internal error"), None).contains("HTTP 500"));
    }

    #[test]
    fn cancel_signal_wakes_waiting_auth_and_clears_slot() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap();
        rt.block_on(async {
            let state = AccountState::default();
            let (tx1, mut rx1) = watch::channel(false);
            *state.active_cancel.lock().await = Some((1, tx1));

            let woken = tokio::spawn(async move {
                let _ = rx1.wait_for(|&cancelled| cancelled).await;
                true
            });

            let took = state.active_cancel.lock().await.take().map(|(_, tx)| tx);
            assert!(took.is_some());
            let _ = took.unwrap().send(true);
            assert!(tokio::time::timeout(Duration::from_millis(250), woken)
                .await
                .unwrap()
                .unwrap());

            let (tx2, _rx2) = watch::channel(false);
            *state.active_cancel.lock().await = Some((2, tx2));
            clear_active_cancel(&state.active_cancel, 1).await;
            assert!(state.active_cancel.lock().await.is_some());
            clear_active_cancel(&state.active_cancel, 2).await;
            assert!(state.active_cancel.lock().await.is_none());
        });
    }
}
