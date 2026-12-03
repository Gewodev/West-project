use axum::{extract::Query, http::header, response::Html, routing::get, Router};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, watch, Mutex};

const PROJECT: &str = "https://nnvicndxxxeusekmavxd.supabase.co";
const KEY: &str = "sb_publishable_NHJyxNxU_pM3kSl21s0g2w__tjYXNW4";
const REDIRECT: &str = "http://127.0.0.1:47183/west-auth";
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

#[derive(Default)]
pub struct AccountState(Mutex<()>);

#[derive(Serialize, Deserialize)]
struct Session {
    access: String,
    refresh: String,
    valid_until: u64,
    youtube: Option<String>,
    youtube_until: u64,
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
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    connected: bool,
    youtube_ready: bool,
    name: String,
    email: String,
    photo: String,
    workspace_ready: bool,
}

impl AccountStatus {
    fn from(session: Option<&Session>) -> Self {
        Self {
            connected: session.is_some(),
            youtube_ready: session.is_some_and(|s| s.youtube.is_some() && s.youtube_until > now()),
            name: session.map(|s| s.name.clone()).unwrap_or_default(),
            email: session.map(|s| s.email.clone()).unwrap_or_default(),
            photo: session.map(|s| s.photo.clone()).unwrap_or_default(),
            workspace_ready: session
                .is_some_and(|s| s.workspace.is_some() && s.workspace_until > now()),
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
    let raw = crate::charvis_vault::open(&data)
        .map_err(|_| "La sesión no se puede abrir con esta cuenta de Windows.")?;
    serde_json::from_slice(&raw)
        .map(Some)
        .map_err(|_| "La sesión guardada no es válida.".into())
}

fn save(path: &PathBuf, session: &Session) -> Result<(), String> {
    let bytes = serde_json::to_vec(session).map_err(|_| "No se pudo preparar la sesión.")?;
    let encrypted =
        crate::charvis_vault::seal(&bytes).map_err(|_| "Windows no pudo proteger la sesión.")?;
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
        workspace_until: if workspace.is_some() {
            now() + 3300
        } else {
            previous.map(|s| s.workspace_until).unwrap_or(0)
        },
        workspace: workspace.or_else(|| previous.and_then(|s| s.workspace.clone())),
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

async fn require_session(
    window: &WebviewWindow,
    http: &reqwest::Client,
) -> Result<Session, String> {
    let path = session_path(window)?;
    let session = load(&path)?.ok_or("Vincula tu cuenta en Ajustes → Música.")?;
    if session.valid_until > now() {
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

#[tauri::command]
pub async fn west_account_status(window: WebviewWindow) -> Result<AccountStatus, String> {
    Ok(AccountStatus::from(load(&session_path(&window)?)?.as_ref()))
}

#[derive(Deserialize)]
struct Callback {
    code: Option<String>,
    error: Option<String>,
}

fn callback_page(title: &'static str, detail: &'static str) -> ([(header::HeaderName, &'static str); 3], Html<String>) {
    let headers = [
        (header::CACHE_CONTROL, "no-store"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"),
    ];
    (headers, Html(format!(r#"<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · West</title><style>
:root{{color-scheme:light dark}}body{{margin:0;min-height:100vh;display:grid;place-items:center;background:Canvas;color:CanvasText;font:16px system-ui,sans-serif}}main{{margin:24px;padding:30px;max-width:430px;border:1px solid color-mix(in srgb, CanvasText 18%, Canvas);border-radius:14px}}h1{{font-size:1.5rem;margin:12px 0 8px}}p{{line-height:1.55;margin:0}}strong{{color:LinkText}}</style>
<main><strong>West</strong><h1>{title}</h1><p>{detail}</p></main></html>"#)))
}

async fn authorize(
    http: &reqwest::Client,
    window: &WebviewWindow,
    grant: &str,
    previous: Option<&Session>,
) -> Result<Session, String> {
    let scope = google_scopes(grant).ok_or("Opción de conexión no válida.")?;
    let settings = request(
        http.get(format!("{PROJECT}/auth/v1/settings"))
            .header("apikey", KEY),
    )
    .await?;
    if settings["external"]["google"].as_bool() != Some(true) {
        return Err("El inicio con Google todavía no está habilitado para West.".into());
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:47183")
        .await
        .map_err(|_| "El puerto local de conexión está ocupado. Cierra el otro intento de West.")?;
    let verifier = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url = reqwest::Url::parse(&format!("{PROJECT}/auth/v1/authorize"))
        .map_err(|_| "URL de West no válida.")?;
    url.query_pairs_mut().extend_pairs([
        ("provider", "google"),
        ("redirect_to", REDIRECT),
        ("scopes", scope),
        ("code_challenge", &challenge),
        ("code_challenge_method", "s256"),
        ("prompt", "select_account"),
        ("include_granted_scopes", "false"),
    ]);
    let (send, receive) = oneshot::channel();
    let (outcome, observed) = watch::channel(None::<bool>);
    let callback = std::sync::Arc::new(Mutex::new(Some(send)));
    let router = Router::new().route("/west-auth", get(move |Query(params): Query<Callback>| {
        let callback = callback.clone();
        let mut observed = observed.clone();
        async move {
            let valid = params.code.filter(|s| !s.is_empty() && s.len() < 2048);
            if valid.is_none() && params.error.is_none() {
                return callback_page("Respuesta incompleta", "Vuelve a West e inicia la conexión otra vez.");
            }
            if let Some(send) = callback.lock().await.take() { let _ = send.send(valid); }
            let _ = tokio::time::timeout(Duration::from_secs(20), observed.wait_for(|value| value.is_some())).await;
            match *observed.borrow() {
                Some(true) => callback_page("Cuenta conectada", "Vuelve a West para continuar. Ya puedes cerrar esta pestaña."),
                Some(false) => callback_page("Conexión incompleta", "Vuelve a West para consultar el aviso y reintentar."),
                None => callback_page("Verificando tu cuenta", "Vuelve a West para ver el resultado de la conexión."),
            }
        }
    }));
    let (stop, stopped) = oneshot::channel();
    let mut server = tokio::spawn(async move {
        axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = stopped.await;
            })
            .await
    });
    if window.opener().open_url(url.to_string(), None::<String>).is_err() {
        server.abort();
        return Err("No se pudo abrir el navegador.".into());
    }
    let result = tokio::select! {
        _ = &mut server => return Err("La conexión local se interrumpió.".into()),
        result = tokio::time::timeout(Duration::from_secs(300), receive) => result,
    };
    let session = async {
        let code = result
            .map_err(|_| "Se agotó el tiempo para conectar. Puedes intentarlo otra vez.")?
            .map_err(|_| "La conexión se interrumpió.")?
            .ok_or("No se concedió el permiso de Google.")?;
        let response = request(
            http.post(format!("{PROJECT}/auth/v1/token?grant_type=pkce"))
                .header("apikey", KEY)
                .json(&json!({"auth_code": code, "code_verifier": verifier})),
        )
        .await?;
        let session = parse_session(response, previous, grant)?;
        save(&session_path(window)?, &session)?;
        Ok(session)
    }.await;
    let _ = outcome.send(Some(session.is_ok()));
    let _ = stop.send(());
    if tokio::time::timeout(Duration::from_millis(400), &mut server)
        .await
        .is_err()
    {
        server.abort();
    }
    session
}

#[tauri::command]
pub async fn west_account_connect(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    grant: Option<String>,
) -> Result<AccountStatus, String> {
    let path = session_path(&window)?;
    let _busy = state
        .0
        .try_lock()
        .map_err(|_| "West ya está procesando una conexión.")?;
    let previous = load(&path).ok().flatten();
    let session = authorize(
        &client()?,
        &window,
        grant.as_deref().unwrap_or("account"),
        previous.as_ref(),
    )
    .await?;
    Ok(AccountStatus::from(Some(&session)))
}

#[tauri::command]
pub async fn west_account_disconnect(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
) -> Result<(), String> {
    let _busy = state
        .0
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
    let session = {
        let _guard = state.0.lock().await;
        require_session(&window, &http).await?
    };
    let token = session
        .workspace
        .filter(|_| session.workspace_until > now())
        .ok_or("Renueva el acceso a los servicios de Google desde Perfil y Cuenta.")?;
    let mut req = http.request(method, url).bearer_auth(token);
    if let Some(body) = args.body {
        if body.len() > 8_000_000 {
            return Err("El contenido supera el límite de esta operación.".into());
        }
        let content = args.content_type.as_deref().unwrap_or("application/json");
        if content != "application/json"
            && !content.starts_with("multipart/related; boundary=drv_bnd_")
        {
            return Err("Tipo de contenido no permitido.".into());
        }
        req = req.header("content-type", content).body(body);
    }
    let res = req
        .send()
        .await
        .map_err(|_| "Google no respondió. Revisa la conexión.")?;
    if !res.status().is_success() {
        return Err(format!("Google API error: {}", res.status().as_u16()));
    }
    if res.status() == reqwest::StatusCode::NO_CONTENT {
        return Ok(Value::Null);
    }
    res.json()
        .await
        .map_err(|_| "Google devolvió datos inesperados.".into())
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
    let session = {
        let _guard = state.0.lock().await;
        require_session(&window, &http).await?
    };
    let response = http
        .post(format!("{PROJECT}/rest/v1/rpc/{name}"))
        .header("apikey", KEY)
        .bearer_auth(session.access)
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|_| "No se pudo contactar con West-app.")?;
    if !response.status().is_success() {
        let error = response.json::<Value>().await.unwrap_or_default();
        return Err(match error["message"].as_str() {
            Some("La copia cambió en otro equipo") => {
                "La copia cambió en otro equipo. Actualiza su estado antes de guardar."
            }
            Some("Límite diario de reportes alcanzado") => {
                "Alcanzaste el límite diario de reportes."
            }
            _ => "West-app rechazó la operación. Comprueba la cuenta y los datos.",
        }
        .into());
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
    let _busy = state.0.lock().await;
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
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    items: Vec<Item>,
    next: Option<String>,
}

fn item_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 100
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn read_item(row: &Value, kind: &str, filter_music: bool) -> Option<Item> {
    let snippet = &row["snippet"];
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
    let thumbnail = ["medium", "high", "default"]
        .iter()
        .find_map(|key| snippet["thumbnails"][*key]["url"].as_str())
        .filter(|url| url.starts_with("https://i.ytimg.com/"))
        .unwrap_or("");
    Some(Item {
        id: id.into(),
        title: snippet["title"].as_str()?.chars().take(200).collect(),
        channel: snippet["channelTitle"]
            .as_str()
            .unwrap_or("")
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

#[tauri::command]
pub async fn west_youtube_browse(
    window: WebviewWindow,
    state: tauri::State<'_, AccountState>,
    args: Browse,
) -> Result<Page, String> {
    let _busy = state.0.lock().await;
    let http = client()?;
    let session = require_session(&window, &http).await?;
    let token = session
        .youtube
        .as_deref()
        .filter(|_| session.youtube_until > now())
        .ok_or("Vuelve a vincular la cuenta para renovar el permiso de lectura de YouTube.")?;
    let query = args.query.as_deref().unwrap_or("").trim();
    let mut params = vec![("part", "snippet,status"), ("maxResults", "25")];
    if let Some(page) = args.page.as_deref() {
        if page.len() > 512 {
            return Err("Página de YouTube no válida.".into());
        }
        params.push(("pageToken", page));
    }
    let resource = match args.view.as_str() {
        "lists" => {
            params[0].1 = "snippet,contentDetails";
            params.push(("mine", "true"));
            "playlists"
        }
        "list" => {
            let playlist = args
                .playlist
                .as_deref()
                .filter(|id| item_id(id))
                .ok_or("Lista no válida.")?;
            params[0].1 = "contentDetails";
            params.push(("playlistId", playlist));
            "playlistItems"
        }
        "favorites" | "library" | "artists" => {
            params.push(("myRating", "like"));
            "videos"
        }
        "discover" if query.is_empty() => {
            params.extend([("chart", "mostPopular"), ("videoCategoryId", "10")]);
            "videos"
        }
        "discover" if query.chars().count() <= 150 => {
            params[0].1 = "snippet";
            params.extend([
                ("q", query),
                ("type", "video"),
                ("videoCategoryId", "10"),
                ("videoEmbeddable", "true"),
            ]);
            "search"
        }
        _ => return Err("Consulta de YouTube no válida.".into()),
    };
    let data = youtube(&http, token, resource, &params).await?;
    let next = data["nextPageToken"].as_str().map(str::to_owned);
    let mut rows = data["items"].as_array().cloned().unwrap_or_default();
    let filter_music = matches!(
        args.view.as_str(),
        "list" | "favorites" | "artists" | "library"
    ) && args.music_only.unwrap_or(true);
    if resource == "playlistItems" {
        let ids = rows
            .iter()
            .filter_map(|row| row["contentDetails"]["videoId"].as_str())
            .filter(|id| item_id(id) && id.len() == 11)
            .collect::<Vec<_>>();
        if ids.is_empty() {
            return Ok(Page {
                items: vec![],
                next,
            });
        }
        let ordered = ids.join(",");
        let detail = youtube(
            &http,
            token,
            "videos",
            &[("part", "snippet,status"), ("id", &ordered)],
        )
        .await?;
        if let Some(detail_rows) = detail["items"].as_array() {
            rows = ids
                .iter()
                .filter_map(|id| {
                    detail_rows
                        .iter()
                        .find(|row| row["id"].as_str() == Some(id))
                        .cloned()
                })
                .collect();
        } else {
            rows.clear();
        }
    }
    Ok(Page {
        items: rows
            .iter()
            .filter_map(|row| read_item(row, resource, filter_music))
            .collect(),
        next,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
