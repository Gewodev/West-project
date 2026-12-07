use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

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

async fn try_hosts_visionos(
    client: &reqwest::Client,
    video_id: &str,
    visitor_data: &str,
) -> Result<String, (String, String)> {
    let mut last_status = String::new();
    let mut last_reason = String::from("Sin formatos de audio reproducibles");
    let mut last_err: Option<String> = None;

    for host in ["music.youtube.com", "www.youtube.com"] {
        match request_visionos_player(client, host, video_id, visitor_data).await {
            Ok(payload) => {
                if let Some(stream_url) = select_best_audio_url(&payload) {
                    return Ok(stream_url);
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

    match request_android_vr_player(client, video_id, visitor_data).await {
        Ok(payload) => {
            if let Some(stream_url) = select_best_audio_url(&payload) {
                return Ok(stream_url);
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

/// Resolve a direct playable HTTPS audio stream URL via YouTube InnerTube (`VISIONOS` + `visitorData`).
pub async fn resolve_audio_stream(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    force_refresh: bool,
) -> Result<String, String> {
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
        (try_hosts_visionos(&client, &video_id, &vd).await, hit_cache)
    };

    match stream_res {
        Ok(stream_url) => Ok(stream_url),
        Err((last_status, last_reason)) => {
            if from_cache || matches!(last_status.as_str(), "UNPLAYABLE" | "LOGIN_REQUIRED" | "ERROR") {
                clear_visitor();
                let fresh_vd = fetch_visitor_data(&client).await?;
                store_visitor(proxy_key, fresh_vd.clone());
                match try_hosts_visionos(&client, &video_id, &fresh_vd).await {
                    Ok(stream_url) => return Ok(stream_url),
                    Err((retry_status, retry_reason)) => {
                        let tag = if retry_status.is_empty() {
                            last_status
                        } else {
                            retry_status
                        };
                        return Err(format!("No se pudo obtener audio directo ({tag}: {retry_reason})"));
                    }
                }
            }
            if last_status.is_empty() {
                Err(last_reason)
            } else {
                Err(format!("No se pudo obtener audio directo ({last_status}: {last_reason})"))
            }
        }
    }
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
