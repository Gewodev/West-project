use serde::Serialize;
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CanvasVideoStream {
    pub url: String,
    pub duration_seconds: u64,
    pub width: u32,
    pub height: u32,
}

const VISITOR_TTL: Duration = Duration::from_secs(1500);
const VISIONOS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID_VR_UA: &str = "com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const WEB_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static VISITOR_CACHE: OnceLock<Mutex<Option<(Instant, String, String)>>> = OnceLock::new();
static CLIENT_CACHE: OnceLock<Mutex<Option<(String, reqwest::Client)>>> = OnceLock::new();

fn is_valid_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Extract an 11-character YouTube video ID from any supported YouTube or YouTube Music URL.
pub fn extract_video_id(raw: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw.trim()).ok()?;
    let host = url.host_str()?.to_ascii_lowercase();
    let allowed = matches!(
        host.as_str(),
        "youtube.com" | "www.youtube.com" | "music.youtube.com" | "m.youtube.com" | "youtu.be"
    );
    if !allowed {
        return None;
    }

    if host == "youtu.be" {
        let seg = url.path_segments()?.next()?.trim();
        return is_valid_id(seg).then(|| seg.to_string());
    }

    if let Some((_, v)) = url.query_pairs().find(|(k, _)| k == "v") {
        let candidate = v.trim();
        if is_valid_id(candidate) {
            return Some(candidate.to_string());
        }
    }

    let segments: Vec<&str> = url.path_segments()?.filter(|s| !s.is_empty()).collect();
    if segments.len() >= 2 && matches!(segments[0], "embed" | "shorts" | "live" | "v") {
        let candidate = segments[1].trim();
        if is_valid_id(candidate) {
            return Some(candidate.to_string());
        }
    }

    None
}

fn stream_tier(mime: &str) -> Option<u8> {
    if mime.starts_with("audio/mp4") {
        Some(3)
    } else if mime.starts_with("audio/webm") {
        Some(2)
    } else if mime.starts_with("audio/") {
        Some(1)
    } else if mime.starts_with("video/mp4") {
        // Last resort only when no audio-only progressive/adaptive format is available.
        Some(0)
    } else {
        None
    }
}

/// Pick the best Chromium/Edge-compatible direct progressive stream URL from an InnerTube `/player` payload.
pub fn select_best_audio_url(payload: &Value) -> Option<String> {
    let streaming = payload.get("streamingData")?;
    let adaptive = streaming
        .get("adaptiveFormats")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();
    let combined = streaming
        .get("formats")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();

    let mut best: Option<((u8, u8, u64), String)> = None;

    for fmt in adaptive.chain(combined) {
        let Some(url) = fmt.get("url").and_then(Value::as_str).map(str::trim) else {
            continue;
        };
        if !url.starts_with("https://")
            || url.contains(".m3u8")
            || url.contains("manifest.googlevideo.com")
            || url.contains("c=IOS")
        {
            continue;
        }
        let mime = fmt
            .get("mimeType")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_ascii_lowercase();
        let Some(tier) = stream_tier(&mime) else {
            continue;
        };
        let itag = fmt.get("itag").and_then(Value::as_u64).unwrap_or(0);
        let prefer_140 = u8::from(itag == 140);
        let bitrate = fmt
            .get("bitrate")
            .and_then(Value::as_u64)
            .or_else(|| fmt.get("averageBitrate").and_then(Value::as_u64))
            .unwrap_or(0);
        let rank = (tier, prefer_140, bitrate);

        if best.as_ref().map_or(true, |(best_rank, _)| rank > *best_rank) {
            best = Some((rank, url.to_string()));
        }
    }

    best.map(|(_, url)| url)
}

/// Detect YouTube Music auto-generated Art Tracks ("- Topic" / static album art videos).
pub fn is_static_art_track(payload: &Value) -> bool {
    let details = payload.get("videoDetails");
    let author = details
        .and_then(|v| v.get("author"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default();
    if author.to_ascii_lowercase().ends_with("- topic") {
        return true;
    }
    if details
        .and_then(|v| v.get("musicVideoType"))
        .and_then(Value::as_str)
        .is_some_and(|t| t == "MUSIC_VIDEO_TYPE_ATV")
    {
        return true;
    }
    let desc = details
        .and_then(|v| v.get("shortDescription"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default();
    let lower_desc = desc.to_ascii_lowercase();
    if lower_desc.starts_with("provided to youtube by")
        || lower_desc.starts_with("proporcionado a youtube por")
        || lower_desc.starts_with("auto-generated by youtube")
        || lower_desc.starts_with("generado automáticamente por youtube")
        || lower_desc.starts_with("generado automaticamente por youtube")
    {
        return true;
    }
    let tail_has_auto = lower_desc.lines().rev().take(4).any(|line| {
        let trimmed = line.trim().trim_end_matches('.');
        trimmed == "auto-generated by youtube"
            || trimmed == "generado automáticamente por youtube"
            || trimmed == "generado automaticamente por youtube"
    });
    tail_has_auto
}

/// Pick a hardware-friendly H.264 MP4 stream for subtle Canvas-style looping backgrounds.
pub fn select_best_canvas_video(payload: &Value) -> Option<CanvasVideoStream> {
    if is_static_art_track(payload) {
        return None;
    }
    let streaming = payload.get("streamingData")?;
    let adaptive = streaming
        .get("adaptiveFormats")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();
    let combined = streaming
        .get("formats")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();

    let duration_seconds = payload
        .get("videoDetails")
        .and_then(|v| v.get("lengthSeconds"))
        .and_then(|v| v.as_u64().or_else(|| v.as_str()?.trim().parse::<u64>().ok()))
        .unwrap_or(0);

    let mut best: Option<((u8, u8, u64, u64), CanvasVideoStream)> = None;
    for fmt in adaptive.chain(combined) {
        let Some(url) = fmt.get("url").and_then(Value::as_str).map(str::trim) else {
            continue;
        };
        if !url.starts_with("https://")
            || url.contains(".m3u8")
            || url.contains("manifest.googlevideo.com")
            || url.contains("c=IOS")
        {
            continue;
        }
        let mime = fmt
            .get("mimeType")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !mime.starts_with("video/mp4") || !mime.contains("avc1") {
            continue;
        }
        let width = fmt.get("width").and_then(Value::as_u64).unwrap_or(0) as u32;
        let height = fmt.get("height").and_then(Value::as_u64).unwrap_or(0) as u32;
        // Require landscape or 4:3 aspect (>= 1.20) so 1:1 static cover tracks never masquerade as music videos.
        if !(360..=1080).contains(&height) || width * 100 < height * 120 {
            continue;
        }
        let bitrate = fmt
            .get("bitrate")
            .and_then(Value::as_u64)
            .or_else(|| fmt.get("averageBitrate").and_then(Value::as_u64))
            .unwrap_or(0);
        let fast_tier = u8::from(bitrate <= 6_500_000);
        let hd_tier = if height >= 1080 { 3 } else if height >= 720 { 2 } else { 1 };
        let fmt_dur = fmt
            .get("approxDurationMs")
            .and_then(|v| v.as_str()?.trim().parse::<u64>().ok().map(|ms| ms / 1000))
            .unwrap_or(0);
        let rank = (fast_tier, hd_tier, u64::from(height), bitrate.min(6_500_000));
        if best.as_ref().map_or(true, |(best_rank, _)| rank > *best_rank) {
            best = Some((
                rank,
                CanvasVideoStream {
                    url: url.to_string(),
                    duration_seconds: duration_seconds.max(fmt_dur),
                    width,
                    height,
                },
            ));
        }
    }

    best.map(|(_, stream)| stream)
}

fn build_client(proxy_mode: Option<&str>, proxy_url: Option<&str>) -> Result<reqwest::Client, String> {
    let key = format!(
        "{}|{}",
        proxy_mode.unwrap_or("system"),
        proxy_url.unwrap_or("")
    );
    let slot = CLIENT_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = slot.lock() {
        if let Some((cached_key, client)) = guard.as_ref() {
            if cached_key == &key {
                return Ok(client.clone());
            }
        }
    }
    let builder = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(5));
    let client = crate::music_network::apply_proxy(builder, proxy_mode, proxy_url)?
        .build()
        .map_err(|e| format!("No se pudo preparar el cliente de YouTube: {e}"))?;
    if let Ok(mut guard) = slot.lock() {
        *guard = Some((key, client.clone()));
    }
    Ok(client)
}

/// Pre-warm the pooled HTTP client and YouTube visitorData session in the background.
pub async fn warm_visitor_session(proxy_mode: Option<&str>, proxy_url: Option<&str>) {
    let proxy_key = format!(
        "{}|{}",
        proxy_mode.unwrap_or("system"),
        proxy_url.unwrap_or("")
    );
    if cached_visitor(&proxy_key).is_some() {
        return;
    }
    let Ok(client) = build_client(proxy_mode, proxy_url) else {
        return;
    };
    if let Ok(fresh) = fetch_visitor_data(&client).await {
        store_visitor(proxy_key, fresh);
    }
}

async fn fetch_visitor_data(client: &reqwest::Client) -> Result<String, String> {
    let res = client
        .post("https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false")
        .header("User-Agent", WEB_UA)
        .json(&json!({
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": "2.20250317.01.00",
                    "hl": "es"
                }
            }
        }))
        .send()
        .await
        .map_err(|e| format!("No se pudo obtener visitorData de YouTube: {e}"))?
        .error_for_status()
        .map_err(|e| format!("YouTube rechazó visitorData: {e}"))?;

    let body: Value = res
        .json()
        .await
        .map_err(|e| format!("Respuesta inválida en visitorData: {e}"))?;
    let visitor_data = body["responseContext"]["visitorData"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "YouTube no devolvió visitorData válido".to_string())?;

    Ok(visitor_data.to_string())
}

async fn request_visionos_player(
    client: &reqwest::Client,
    host: &str,
    video_id: &str,
    visitor_data: &str,
) -> Result<Value, String> {
    let endpoint = format!("https://{host}/youtubei/v1/player?prettyPrint=false");
    let origin = format!("https://{host}");
    let referer = format!("https://{host}/");
    let res = client
        .post(endpoint)
        .header("User-Agent", VISIONOS_UA)
        .header("Origin", origin)
        .header("Referer", referer)
        .header("X-Goog-Visitor-Id", visitor_data)
        .header("X-YouTube-Client-Name", "101")
        .header("X-YouTube-Client-Version", "0.1")
        .json(&json!({
            "videoId": video_id,
            "context": {
                "client": {
                    "clientName": "VISIONOS",
                    "clientVersion": "0.1",
                    "deviceMake": "Apple",
                    "deviceModel": "RealityDevice14,1",
                    "osName": "visionOS",
                    "osVersion": "1.3.21O771",
                    "hl": "es",
                    "visitorData": visitor_data
                }
            },
            "contentCheckOk": true,
            "racyCheckOk": true
        }))
        .send()
        .await
        .map_err(|e| format!("Error de red consultando el reproductor de YouTube: {e}"))?
        .error_for_status()
        .map_err(|e| format!("YouTube devolvió error HTTP al consultar la pista: {e}"))?;

    res.json()
        .await
        .map_err(|e| format!("Respuesta JSON inválida desde YouTube: {e}"))
}

async fn request_android_vr_player(
    client: &reqwest::Client,
    video_id: &str,
    visitor_data: &str,
) -> Result<Value, String> {
    let endpoint = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
    let res = client
        .post(endpoint)
        .header("User-Agent", ANDROID_VR_UA)
        .header("Origin", "https://www.youtube.com")
        .header("Referer", "https://www.youtube.com/")
        .header("X-Goog-Visitor-Id", visitor_data)
        .header("X-YouTube-Client-Name", "28")
        .header("X-YouTube-Client-Version", "1.61.48")
        .json(&json!({
            "videoId": video_id,
            "context": {
                "client": {
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.61.48",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "osName": "Android",
                    "osVersion": "12L",
                    "androidSdkVersion": 32,
                    "hl": "es",
                    "visitorData": visitor_data
                }
            },
            "contentCheckOk": true,
            "racyCheckOk": true
        }))
        .send()
        .await
        .map_err(|e| format!("Error de red consultando respaldo VR de YouTube: {e}"))?
        .error_for_status()
        .map_err(|e| format!("YouTube devolvió error HTTP en respaldo VR: {e}"))?;

    res.json()
        .await
        .map_err(|e| format!("Respuesta JSON inválida desde respaldo VR de YouTube: {e}"))
}

async fn try_hosts_select<T, F>(
    client: &reqwest::Client,
    video_id: &str,
    visitor_data: &str,
    extractor: F,
    fallback_reason: &str,
) -> Result<T, (String, String)>
where
    F: Fn(&Value) -> Option<T>,
{
    let mut last_status = String::new();
    let mut last_reason = fallback_reason.to_string();
    let mut last_err: Option<String> = None;

    // Fast primary attempt on music.youtube.com (VISIONOS client).
    match request_visionos_player(client, "music.youtube.com", video_id, visitor_data).await {
        Ok(payload) => {
            if let Some(selected) = extractor(&payload) {
                return Ok(selected);
            }
            if let Some(status) = payload["playabilityStatus"]["status"].as_str() {
                if !status.is_empty() {
                    last_status = status.to_string();
                }
            }
            if let Some(reason) = payload["playabilityStatus"]["reason"].as_str() {
                if !reason.trim().is_empty() {
                    last_reason = reason.trim().to_string();
                }
            }
        }
        Err(err) => {
            last_err = Some(err);
        }
    }

    // Parallel fallback across www.youtube.com (VISIONOS) and ANDROID_VR so alternates resolve concurrently.
    let (www_res, vr_res) = tokio::join!(
        request_visionos_player(client, "www.youtube.com", video_id, visitor_data),
        request_android_vr_player(client, video_id, visitor_data),
    );

    for attempt in [www_res, vr_res] {
        match attempt {
            Ok(payload) => {
                if let Some(selected) = extractor(&payload) {
                    return Ok(selected);
                }
                if let Some(status) = payload["playabilityStatus"]["status"].as_str() {
                    if !status.is_empty() {
                        last_status = status.to_string();
                    }
                }
                if let Some(reason) = payload["playabilityStatus"]["reason"].as_str() {
                    if !reason.trim().is_empty() {
                        last_reason = reason.trim().to_string();
                    }
                }
            }
            Err(err) => {
                last_err = Some(err);
            }
        }
    }

    if last_status.is_empty() {
        if let Some(err) = last_err {
            return Err((String::new(), err));
        }
    }
    Err((last_status, last_reason))
}

fn cache_slot() -> &'static Mutex<Option<(Instant, String, String)>> {
    VISITOR_CACHE.get_or_init(|| Mutex::new(None))
}

fn cached_visitor(proxy_key: &str) -> Option<String> {
    let guard = cache_slot().lock().ok()?;
    let (ts, cached_key, vd) = guard.as_ref()?;
    if cached_key == proxy_key && ts.elapsed() < VISITOR_TTL && !vd.is_empty() {
        Some(vd.clone())
    } else {
        None
    }
}

fn store_visitor(proxy_key: String, visitor_data: String) {
    if let Ok(mut guard) = cache_slot().lock() {
        *guard = Some((Instant::now(), proxy_key, visitor_data));
    }
}

fn clear_visitor() {
    if let Ok(mut guard) = cache_slot().lock() {
        *guard = None;
    }
}

async fn resolve_with_visitor<T, F>(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    force_refresh: bool,
    extractor: F,
    fallback_reason: &str,
    kind_label: &str,
) -> Result<T, String>
where
    F: Fn(&Value) -> Option<T> + Copy,
{
    let video_id =
        extract_video_id(url).ok_or_else(|| "No se pudo identificar el vídeo de YouTube".to_string())?;
    let client = build_client(proxy_mode, proxy_url)?;
    let proxy_key = format!(
        "{}|{}",
        proxy_mode.unwrap_or("system"),
        proxy_url.unwrap_or("")
    );

    let (stream_res, from_cache) = {
        let (vd, hit_cache) = if !force_refresh {
            if let Some(hit) = cached_visitor(&proxy_key) {
                (hit, true)
            } else {
                let fresh = fetch_visitor_data(&client).await?;
                store_visitor(proxy_key.clone(), fresh.clone());
                (fresh, false)
            }
        } else {
            clear_visitor();
            let fresh = fetch_visitor_data(&client).await?;
            store_visitor(proxy_key.clone(), fresh.clone());
            (fresh, false)
        };
        (
            try_hosts_select(&client, &video_id, &vd, extractor, fallback_reason).await,
            hit_cache,
        )
    };

    match stream_res {
        Ok(selected) => Ok(selected),
        Err((last_status, last_reason)) => {
            if from_cache || matches!(last_status.as_str(), "UNPLAYABLE" | "LOGIN_REQUIRED" | "ERROR") {
                clear_visitor();
                let fresh_vd = fetch_visitor_data(&client).await?;
                store_visitor(proxy_key, fresh_vd.clone());
                match try_hosts_select(&client, &video_id, &fresh_vd, extractor, fallback_reason).await {
                    Ok(selected) => return Ok(selected),
                    Err((retry_status, retry_reason)) => {
                        let tag = if retry_status.is_empty() {
                            last_status
                        } else {
                            retry_status
                        };
                        return Err(format!("No se pudo obtener {kind_label} ({tag}: {retry_reason})"));
                    }
                }
            }
            if last_status.is_empty() {
                Err(last_reason)
            } else {
                Err(format!("No se pudo obtener {kind_label} ({last_status}: {last_reason})"))
            }
        }
    }
}

/// Resolve a direct playable HTTPS audio stream URL via YouTube InnerTube (`VISIONOS` + `visitorData`).
pub async fn resolve_audio_stream(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    force_refresh: bool,
) -> Result<String, String> {
    resolve_with_visitor(
        url,
        proxy_mode,
        proxy_url,
        force_refresh,
        select_best_audio_url,
        "Sin formatos de audio reproducibles",
        "audio directo",
    )
    .await
}

/// Resolve a direct muted H.264 MP4 video stream for Canvas-style loops (skipping static Art Tracks).
pub async fn resolve_canvas_video_stream(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<CanvasVideoStream, String> {
    resolve_with_visitor(
        url,
        proxy_mode,
        proxy_url,
        false,
        select_best_canvas_video,
        "Sin formato de video compatible",
        "extracto visual directo",
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_video_ids_from_all_youtube_url_shapes() {
        assert_eq!(
            extract_video_id("https://www.youtube.com/watch?v=fQjwXKzI4Qo&list=RD1").as_deref(),
            Some("fQjwXKzI4Qo")
        );
        assert_eq!(
            extract_video_id("https://music.youtube.com/watch?v=WoSKTkaEUv4").as_deref(),
            Some("WoSKTkaEUv4")
        );
        assert_eq!(
            extract_video_id("https://youtu.be/dQw4w9WgXcQ?t=12").as_deref(),
            Some("dQw4w9WgXcQ")
        );
        assert_eq!(
            extract_video_id("https://www.youtube.com/embed/4NRXx6U8ABQ").as_deref(),
            Some("4NRXx6U8ABQ")
        );
        assert_eq!(
            extract_video_id("https://youtube.com/shorts/S1JX8dg0yvA").as_deref(),
            Some("S1JX8dg0yvA")
        );
        assert_eq!(extract_video_id("https://evil.example.com/watch?v=dQw4w9WgXcQ"), None);
    }

    #[test]
    fn selects_best_direct_non_hls_audio_stream() {
        let payload = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 251,
                        "mimeType": "audio/webm; codecs=\"opus\"",
                        "bitrate": 160000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=251"
                    },
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 131000,
                        "url": "https://rr2.googlevideo.com/videoplayback?itag=140&c=IOS"
                    },
                    {
                        "itag": 139,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.5\"",
                        "bitrate": 49000,
                        "url": "https://rr2.googlevideo.com/videoplayback?itag=139"
                    },
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 131000,
                        "url": "https://rr2.googlevideo.com/videoplayback?itag=140&c=VISIONOS"
                    },
                    {
                        "itag": 234,
                        "mimeType": "audio/mp4",
                        "bitrate": 999999,
                        "url": "https://manifest.googlevideo.com/api/manifest/hls_playlist/file.m3u8"
                    }
                ]
            }
        });
        assert_eq!(
            select_best_audio_url(&payload).as_deref(),
            Some("https://rr2.googlevideo.com/videoplayback?itag=140&c=VISIONOS")
        );

        let webm_only = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 251,
                        "mimeType": "audio/webm; codecs=\"opus\"",
                        "bitrate": 160000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=251"
                    }
                ]
            }
        });
        assert_eq!(
            select_best_audio_url(&webm_only).as_deref(),
            Some("https://rr1.googlevideo.com/videoplayback?itag=251")
        );
    }

    #[test]
    fn skips_topic_art_tracks_and_selects_avc1_canvas_video() {
        let topic_payload = json!({
            "videoDetails": {
                "author": "Sous-Sol - Topic",
                "lengthSeconds": "204",
                "shortDescription": "Provided to YouTube by DistroKid\n\nBien · Sous-Sol"
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "width": 1920,
                        "height": 1080,
                        "bitrate": 2400000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=137"
                    }
                ]
            }
        });
        assert!(is_static_art_track(&topic_payload));
        assert_eq!(select_best_canvas_video(&topic_payload), None);

        let mv_payload = json!({
            "videoDetails": {
                "author": "Morat",
                "lengthSeconds": "226",
                "shortDescription": "Music video by Morat performing Cuando Nadie Ve."
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 399,
                        "mimeType": "video/mp4; codecs=\"av01.0.08M.08\"",
                        "width": 1920,
                        "height": 1080,
                        "bitrate": 1800000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=399"
                    },
                    {
                        "itag": 136,
                        "mimeType": "video/mp4; codecs=\"avc1.4d401f\"",
                        "width": 1280,
                        "height": 720,
                        "bitrate": 1600000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=136"
                    },
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "width": 1920,
                        "height": 1080,
                        "bitrate": 2600000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=137&c=IOS"
                    },
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "width": 1920,
                        "height": 1080,
                        "bitrate": 2900000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=137"
                    }
                ]
            }
        });
        let picked = select_best_canvas_video(&mv_payload).expect("Must pick 1080p AVC1 video");
        assert_eq!(picked.url, "https://rr1.googlevideo.com/videoplayback?itag=137");
        assert_eq!(picked.duration_seconds, 226);
        assert_eq!(picked.height, 1080);
    }

    #[test]
    fn rejects_spanish_art_track_and_square_video_allows_4_3_and_16_9_canvas() {
        let spanish_art_track = json!({
            "videoDetails": {
                "author": "Bad Bunny",
                "lengthSeconds": "206",
                "shortDescription": "Proporcionado a YouTube por The Orchard Enterprises\n\nYonaguni · Bad Bunny\n\nGenerado automáticamente por YouTube."
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "width": 1080,
                        "height": 1080,
                        "bitrate": 1400000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=137"
                    }
                ]
            }
        });
        assert!(is_static_art_track(&spanish_art_track));
        assert_eq!(select_best_canvas_video(&spanish_art_track), None);

        let square_only = json!({
            "videoDetails": {
                "author": "Artist",
                "lengthSeconds": "195",
                "shortDescription": "Album cover visual"
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 136,
                        "mimeType": "video/mp4; codecs=\"avc1.4d401f\"",
                        "width": 720,
                        "height": 720,
                        "bitrate": 900000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=136"
                    }
                ]
            }
        });
        assert_eq!(select_best_canvas_video(&square_only), None);

        let yonaguni_4_3 = json!({
            "videoDetails": {
                "author": "Bad Bunny",
                "lengthSeconds": "211",
                "shortDescription": "Bad Bunny - Yonaguni (Video Oficial)"
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 136,
                        "mimeType": "video/mp4; codecs=\"avc1.4d401f\"",
                        "width": 960,
                        "height": 720,
                        "bitrate": 1400000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=136"
                    },
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "width": 1440,
                        "height": 1080,
                        "bitrate": 2876253,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=137"
                    }
                ]
            }
        });
        let picked_4_3 = select_best_canvas_video(&yonaguni_4_3).expect("4:3 1440x1080 official MV must be accepted");
        assert_eq!(picked_4_3.width, 1440);
        assert_eq!(picked_4_3.height, 1080);
    }

    #[ignore = "Requires live YouTube network"]
    #[tokio::test]
    async fn live_resolves_music_streams() {
        let u1 = resolve_audio_stream("https://www.youtube.com/watch?v=fQjwXKzI4Qo", None, None, false)
            .await
            .expect("Bad Bunny stream should resolve");
        assert!(u1.starts_with("https://") && !u1.contains(".m3u8") && !u1.contains("c=IOS"));

        let u2 = resolve_audio_stream("https://www.youtube.com/watch?v=WoSKTkaEUv4", None, None, false)
            .await
            .expect("Morat stream should resolve");
        assert!(u2.starts_with("https://") && !u2.contains(".m3u8") && !u2.contains("c=IOS"));

        let u3 = resolve_audio_stream("https://music.youtube.com/watch?v=4ANS5JbqEiI", None, None, false)
            .await
            .expect("YouTube Music Art Track Yonaguni should resolve");
        assert!(u3.starts_with("https://") && !u3.contains(".m3u8") && !u3.contains("c=IOS"));
    }
}
