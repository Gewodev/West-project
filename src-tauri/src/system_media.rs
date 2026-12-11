use serde::Serialize;
#[cfg(target_os = "windows")]
use std::collections::HashMap;
#[cfg(target_os = "windows")]
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalMediaSession {
    pub source_app_id: String,
    pub app_name: String,
    pub is_spotify: bool,
    pub is_current: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub playback_status: String,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub can_play: bool,
    pub can_pause: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub thumbnail_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMediaSnapshot {
    pub available: bool,
    pub active_session: Option<ExternalMediaSession>,
    pub spotify_session: Option<ExternalMediaSession>,
    pub sessions: Vec<ExternalMediaSession>,
}

/// Maps a Windows AUMID or process identifier to a user-facing app label and Spotify flag.
/// Returns `None` for West/Owa/Apheka itself so the bridge never echoes West's own SMTC session.
pub fn classify_source_app(aumid: &str) -> Option<(&'static str, bool)> {
    let trimmed = aumid.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("com.west.studio")
        || lower.contains("com.owa.studio")
        || lower.contains("owa-studio")
        || lower.contains("west.exe")
        || lower.contains("apheka")
    {
        return None;
    }
    if lower.contains("spotify") {
        return Some(("Spotify", true));
    }
    if lower.contains("applemusic") || lower.contains("apple") || lower.contains("itunes") {
        return Some(("Apple Music", false));
    }
    if lower.contains("youtubemusic") || lower.contains("youtube") {
        return Some(("YouTube", false));
    }
    if lower.contains("msedge") {
        return Some(("Microsoft Edge", false));
    }
    if lower.contains("chrome") {
        return Some(("Google Chrome", false));
    }
    if lower.contains("brave") {
        return Some(("Brave", false));
    }
    if lower.contains("firefox") {
        return Some(("Firefox", false));
    }
    Some(("Sistema", false))
}

#[cfg(target_os = "windows")]
fn thumbnail_cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(target_os = "windows")]
fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = if chunk.len() > 1 { chunk[1] as usize } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as usize } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[(triple >> 18) & 0x3F] as char);
        out.push(TABLE[(triple >> 12) & 0x3F] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(triple >> 6) & 0x3F] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[triple & 0x3F] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(target_os = "windows")]
fn init_winrt() {
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
    unsafe {
        if let Err(err) = RoInitialize(RO_INIT_MULTITHREADED) {
            if err.code() != RPC_E_CHANGED_MODE {
                // Continue gracefully; existing apartment may still resolve GSMTC.
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn read_thumbnail_data_url(
    props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties,
    cache_key: &str,
) -> Option<String> {
    use windows::core::Interface;
    use windows::Storage::Streams::{DataReader, IInputStream};

    if let Ok(guard) = thumbnail_cache().lock() {
        if let Some(cached) = guard.get(cache_key) {
            return cached.clone();
        }
    }

    let mut result: Option<String> = None;
    if let Ok(thumb_ref) = props.Thumbnail() {
        if let Ok(op) = thumb_ref.OpenReadAsync() {
            if let Ok(stream) = op.get() {
                let raw_size = stream.Size().unwrap_or(0);
                // Cap thumbnail payloads at 512 KB so GSMTC polling stays lightweight.
                if raw_size > 0 && raw_size <= 524_288 {
                    let content_type = stream
                        .ContentType()
                        .map(|s| s.to_string())
                        .ok()
                        .filter(|s| s.starts_with("image/"))
                        .unwrap_or_else(|| "image/jpeg".to_string());
                    if let Ok(input) = stream.cast::<IInputStream>() {
                        if let Ok(reader) = DataReader::CreateDataReader(&input) {
                            let to_load = raw_size as u32;
                            if let Ok(load_op) = reader.LoadAsync(to_load) {
                                if let Ok(loaded) = load_op.get() {
                                    let len = loaded.min(to_load) as usize;
                                    if len > 0 {
                                        let mut buf = vec![0u8; len];
                                        if reader.ReadBytes(&mut buf).is_ok() {
                                            result = Some(format!(
                                                "data:{};base64,{}",
                                                content_type,
                                                encode_base64(&buf)
                                            ));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if let Ok(mut guard) = thumbnail_cache().lock() {
        if guard.len() >= 32 {
            guard.clear();
        }
        guard.insert(cache_key.to_string(), result.clone());
    }
    result
}

#[cfg(target_os = "windows")]
fn read_gsmtc_snapshot_sync() -> Result<SystemMediaSnapshot, String> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };

    init_winrt();
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| format!("GSMTC RequestAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("GSMTC manager join failed: {e}"))?;

    let current_aumid = manager
        .GetCurrentSession()
        .ok()
        .and_then(|s| s.SourceAppUserModelId().ok())
        .map(|s| s.to_string())
        .unwrap_or_default();

    let session_list = manager
        .GetSessions()
        .map_err(|e| format!("GSMTC GetSessions failed: {e}"))?;
    let count = session_list.Size().unwrap_or(0);
    let mut sessions = Vec::new();

    for idx in 0..count {
        let Ok(session) = session_list.GetAt(idx) else {
            continue;
        };
        let source_app_id = session
            .SourceAppUserModelId()
            .map(|s| s.to_string())
            .unwrap_or_default();
        let Some((app_name, is_spotify)) = classify_source_app(&source_app_id) else {
            continue;
        };
        let is_current = !current_aumid.is_empty() && source_app_id == current_aumid;

        let props = session
            .TryGetMediaPropertiesAsync()
            .ok()
            .and_then(|op| op.get().ok());
        let title = props
            .as_ref()
            .and_then(|p| p.Title().ok())
            .map(|s| s.to_string().trim().to_string())
            .unwrap_or_default();
        let artist = props
            .as_ref()
            .and_then(|p| p.Artist().ok())
            .map(|s| s.to_string().trim().to_string())
            .unwrap_or_default();
        let album = props
            .as_ref()
            .and_then(|p| p.AlbumTitle().ok())
            .map(|s| s.to_string().trim().to_string())
            .unwrap_or_default();

        if title.is_empty() && !is_spotify {
            continue;
        }

        let playback_info = session.GetPlaybackInfo().ok();
        let playback_status = match playback_info
            .as_ref()
            .and_then(|info| info.PlaybackStatus().ok())
        {
            Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing) => {
                "playing".to_string()
            }
            Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused) => {
                "paused".to_string()
            }
            Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Stopped) => {
                "stopped".to_string()
            }
            _ => "idle".to_string(),
        };

        let controls = playback_info.as_ref().and_then(|info| info.Controls().ok());
        let can_play = controls
            .as_ref()
            .and_then(|c| c.IsPlayEnabled().ok())
            .unwrap_or(true);
        let can_pause = controls
            .as_ref()
            .and_then(|c| c.IsPauseEnabled().ok())
            .unwrap_or(true);
        let can_next = controls
            .as_ref()
            .and_then(|c| c.IsNextEnabled().ok())
            .unwrap_or(true);
        let can_previous = controls
            .as_ref()
            .and_then(|c| c.IsPreviousEnabled().ok())
            .unwrap_or(true);

        let timeline = session.GetTimelineProperties().ok();
        let position_ms = timeline
            .as_ref()
            .and_then(|t| t.Position().ok())
            .map(|ts| (ts.Duration.max(0) / 10_000) as u64)
            .unwrap_or(0);
        let duration_ms = timeline
            .as_ref()
            .and_then(|t| t.EndTime().ok())
            .map(|ts| (ts.Duration.max(0) / 10_000) as u64)
            .unwrap_or(0);

        let thumbnail_data_url = if title.is_empty() {
            None
        } else if let Some(ref p) = props {
            let key = format!("{}|{}|{}|{}", source_app_id, title, artist, album);
            read_thumbnail_data_url(p, &key)
        } else {
            None
        };

        sessions.push(ExternalMediaSession {
            source_app_id,
            app_name: app_name.to_string(),
            is_spotify,
            is_current,
            title,
            artist,
            album,
            playback_status,
            position_ms,
            duration_ms,
            can_play,
            can_pause,
            can_next,
            can_previous,
            thumbnail_data_url,
        });
    }

    let spotify_session = sessions
        .iter()
        .filter(|s| s.is_spotify)
        .max_by_key(|s| {
            let playing_score = if s.playback_status == "playing" { 4 } else { 0 };
            let title_score = if !s.title.is_empty() { 2 } else { 0 };
            let current_score = if s.is_current { 1 } else { 0 };
            playing_score + title_score + current_score
        })
        .cloned();

    let active_session = sessions
        .iter()
        .max_by_key(|s| {
            let playing_score = if s.playback_status == "playing" { 8 } else { 0 };
            let spotify_score = if s.is_spotify { 4 } else { 0 };
            let current_score = if s.is_current { 2 } else { 0 };
            let title_score = if !s.title.is_empty() { 1 } else { 0 };
            playing_score + spotify_score + current_score + title_score
        })
        .cloned();

    Ok(SystemMediaSnapshot {
        available: true,
        active_session,
        spotify_session,
        sessions,
    })
}

#[cfg(target_os = "windows")]
fn send_gsmtc_command_sync(
    source_app_id: Option<String>,
    command: String,
) -> Result<bool, String> {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;

    init_winrt();
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| format!("GSMTC RequestAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("GSMTC manager join failed: {e}"))?;

    let session_list = manager
        .GetSessions()
        .map_err(|e| format!("GSMTC GetSessions failed: {e}"))?;
    let count = session_list.Size().unwrap_or(0);
    let wanted_id = source_app_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut fallback_spotify = None;
    let mut fallback_other = None;
    let mut target = None;

    for idx in 0..count {
        let Ok(session) = session_list.GetAt(idx) else {
            continue;
        };
        let aumid = session
            .SourceAppUserModelId()
            .map(|s| s.to_string())
            .unwrap_or_default();
        let Some((_label, is_spotify)) = classify_source_app(&aumid) else {
            continue;
        };
        if wanted_id.as_deref() == Some(aumid.as_str()) {
            target = Some(session);
            break;
        }
        if is_spotify && fallback_spotify.is_none() {
            fallback_spotify = Some(session);
        } else if fallback_other.is_none() {
            fallback_other = Some(session);
        }
    }

    let Some(session) = target.or(fallback_spotify).or(fallback_other) else {
        return Ok(false);
    };

    let op = match command.trim().to_ascii_lowercase().as_str() {
        "play" => session.TryPlayAsync(),
        "pause" => session.TryPauseAsync(),
        "toggle" | "play_pause" | "playpause" => session.TryTogglePlayPauseAsync(),
        "next" | "skip_next" => session.TrySkipNextAsync(),
        "previous" | "prev" | "skip_previous" => session.TrySkipPreviousAsync(),
        other => return Err(format!("Unsupported GSMTC command: {other}")),
    }
    .map_err(|e| format!("GSMTC command dispatch failed: {e}"))?;

    op.get().map_err(|e| format!("GSMTC command join failed: {e}"))
}

#[cfg(not(target_os = "windows"))]
fn read_gsmtc_snapshot_sync() -> Result<SystemMediaSnapshot, String> {
    Ok(SystemMediaSnapshot {
        available: false,
        active_session: None,
        spotify_session: None,
        sessions: Vec::new(),
    })
}

#[cfg(not(target_os = "windows"))]
fn send_gsmtc_command_sync(
    _source_app_id: Option<String>,
    _command: String,
) -> Result<bool, String> {
    Ok(false)
}

#[tauri::command]
pub async fn system_media_snapshot() -> Result<SystemMediaSnapshot, String> {
    tokio::task::spawn_blocking(read_gsmtc_snapshot_sync)
        .await
        .map_err(|e| format!("GSMTC task panicked: {e}"))?
}

#[tauri::command]
pub async fn system_media_command(
    source_app_id: Option<String>,
    command: String,
) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || send_gsmtc_command_sync(source_app_id, command))
        .await
        .map_err(|e| format!("GSMTC command task panicked: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::classify_source_app;

    #[test]
    fn classifies_spotify_aumid_and_ignores_west_self_session() {
        assert_eq!(
            classify_source_app("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"),
            Some(("Spotify", true))
        );
        assert_eq!(classify_source_app("Spotify.exe"), Some(("Spotify", true)));
        assert_eq!(classify_source_app("com.west.studio"), None);
        assert_eq!(classify_source_app("com.owa.studio"), None);
        assert_eq!(classify_source_app("owa-studio.exe"), None);
        assert_eq!(classify_source_app("west.exe"), None);
        assert_eq!(classify_source_app("Apheka"), None);
        assert_eq!(classify_source_app(""), None);
    }
}
