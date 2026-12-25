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
    pub codec: String,
    pub bitrate_kbps: u32,
}

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioStreamInfo {
    pub url: String,
    pub codec: String,
    pub bitrate_kbps: u32,
    pub sample_rate_hz: u32,
    pub itag: u64,
    pub quality_label: String,
}

const VISITOR_TTL: Duration = Duration::from_secs(1500);
const STREAM_CACHE_TTL: Duration = Duration::from_secs(1200);
const MAX_STREAM_CACHE: usize = 64;
const VISIONOS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID_VR_UA: &str = "com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const WEB_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static VISITOR_CACHE: OnceLock<Mutex<Option<(Instant, String, String)>>> = OnceLock::new();
static CLIENT_CACHE: OnceLock<Mutex<Option<(String, reqwest::Client)>>> = OnceLock::new();
static AUDIO_STREAM_CACHE: OnceLock<Mutex<Vec<(Instant, String, AudioStreamInfo)>>> = OnceLock::new();
static CANVAS_STREAM_CACHE: OnceLock<Mutex<Vec<(Instant, String, CanvasVideoStream)>>> = OnceLock::new();

fn lookup_stream_cache<T: Clone>(
    slot: &OnceLock<Mutex<Vec<(Instant, String, T)>>>,
    key: &str,
) -> Option<T> {
    let cell = slot.get_or_init(|| Mutex::new(Vec::new()));
    let mut guard = cell.lock().ok()?;
    guard.retain(|(ts, _, _)| ts.elapsed() < STREAM_CACHE_TTL);
    guard.iter().find(|(_, k, _)| k == key).map(|(_, _, val)| val.clone())
}

fn store_stream_cache<T: Clone>(
    slot: &OnceLock<Mutex<Vec<(Instant, String, T)>>>,
    key: String,
    val: T,
) {
    let cell = slot.get_or_init(|| Mutex::new(Vec::new()));
    if let Ok(mut guard) = cell.lock() {
        guard.retain(|(ts, k, _)| ts.elapsed() < STREAM_CACHE_TTL && k != &key);
        if guard.len() >= MAX_STREAM_CACHE {
            guard.remove(0);
        }
        guard.push((Instant::now(), key, val));
    }
}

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
    if mime.starts_with("audio/") {
        Some(2)
    } else if mime.starts_with("video/mp4") || mime.starts_with("video/webm") {
        // Last resort only when no audio-only progressive/adaptive format is available.
        Some(0)
    } else {
        None
    }
}

fn parse_u64_field(val: &Value) -> u64 {
    val.as_u64()
        .or_else(|| val.as_str().and_then(|s| s.trim().parse::<u64>().ok()))
        .unwrap_or(0)
}

/// Pick the best Chromium/Edge-compatible direct progressive audio stream URL + fidelity metadata.
pub fn select_best_audio_stream(payload: &Value, quality: &str) -> Option<AudioStreamInfo> {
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

    let mode = quality.trim().to_ascii_lowercase();
    let mut best: Option<((u8, u64, u64, u64), AudioStreamInfo)> = None;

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
        let itag = parse_u64_field(&fmt["itag"]);
        let is_opus = mime.contains("opus") || mime.starts_with("audio/webm");
        let is_aac = mime.contains("mp4a") || mime.starts_with("audio/mp4");
        let bitrate = parse_u64_field(&fmt["bitrate"]).max(parse_u64_field(&fmt["averageBitrate"]));
        let fallback_kbps = if itag == 774 {
            256
        } else if itag == 251 {
            160
        } else if itag == 141 {
            256
        } else if itag == 140 {
            128
        } else {
            96
        };
        let bitrate_kbps = if bitrate > 0 {
            ((bitrate + 500) / 1000) as u32
        } else {
            fallback_kbps
        };
        let default_sr = if is_opus { 48_000 } else { 44_100 };
        let parsed_sr = parse_u64_field(&fmt["audioSampleRate"]) as u32;
        let sample_rate_hz = if parsed_sr >= 8000 { parsed_sr } else { default_sr };

        let effective_kbps = if is_opus {
            u64::from(bitrate_kbps).saturating_mul(135) / 100
        } else {
            u64::from(bitrate_kbps)
        };

        let (band_tier, primary_score, secondary_score) = match mode.as_str() {
            "saver" => {
                let in_saver = u64::from(bitrate_kbps >= 40 && bitrate_kbps <= 85);
                let inv_kbps = 2000u64.saturating_sub(u64::from(bitrate_kbps));
                (tier, in_saver, inv_kbps)
            }
            "balanced" => {
                let in_balanced = u64::from((105..=195).contains(&bitrate_kbps));
                let capped = u64::from(bitrate_kbps.min(192)) + if is_opus { 18 } else { 0 };
                (tier, in_balanced, capped)
            }
            _ => {
                // "max": perceptual fidelity — Opus 48kHz (itag 774 / 251) and AAC 256k (141) top AAC 128k (140)
                let hi_fi_bonus = if itag == 774 || itag == 141 { 20 } else { 0 };
                (
                    tier,
                    effective_kbps + hi_fi_bonus,
                    u64::from(sample_rate_hz / 1000) + u64::from(is_opus),
                )
            }
        };

        let codec = if is_opus {
            "Opus"
        } else if is_aac {
            "AAC"
        } else if mime.starts_with("audio/") {
            "Audio"
        } else {
            "MP4"
        }
        .to_string();
        let quality_label = format!("{codec} · {bitrate_kbps} kbps");
        let rank = (band_tier, primary_score, secondary_score, bitrate);

        if best.as_ref().map_or(true, |(best_rank, _)| rank > *best_rank) {
            best = Some((
                rank,
                AudioStreamInfo {
                    url: url.to_string(),
                    codec,
                    bitrate_kbps,
                    sample_rate_hz,
                    itag,
                    quality_label,
                },
            ));
        }
    }

    best.map(|(_, info)| info)
}

/// Pick the best Chromium/Edge-compatible direct progressive stream URL from an InnerTube `/player` payload.
#[cfg(test)]
pub fn select_best_audio_url(payload: &Value) -> Option<String> {
    select_best_audio_stream(payload, "max").map(|info| info.url)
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

/// Reject static art tracks as well as lyric videos, visualizers, audio-only uploads, and fan edits as Canvas sources.
pub fn is_non_music_video(payload: &Value) -> bool {
    if is_static_art_track(payload) {
        return true;
    }
    let details = payload.get("videoDetails");
    let title = details
        .and_then(|v| v.get("title"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default()
        .to_ascii_lowercase();
    if title.is_empty() {
        return false;
    }
    const DISALLOWED_TITLE_HINTS: &[&str] = &[
        "lyric video",
        "video lyric",
        "official lyric",
        "letra oficial",
        "video letra",
        "con letra",
        "official audio",
        "audio oficial",
        "full audio",
        "album audio",
        "(audio)",
        "[audio]",
        "audio track",
        "visualizer",
        "visualiser",
        "karaoke",
        "slowed",
        "nightcore",
        "sped up",
        "speed up",
        "1 hour",
        "8d audio",
        "type beat",
        "full album",
        "fan edit",
        "fan video",
        "cover art",
    ];
    DISALLOWED_TITLE_HINTS
        .iter()
        .any(|hint| title.contains(hint))
}

/// Pick a hardware-friendly MP4/WebM stream (H.264, VP9, AV1) for crisp Canvas-style looping backgrounds.
pub fn select_best_canvas_video_with_quality(
    payload: &Value,
    quality: &str,
) -> Option<CanvasVideoStream> {
    if is_non_music_video(payload) {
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

    let balanced_mode = quality.trim().eq_ignore_ascii_case("balanced");
    let max_res: u32 = if balanced_mode {
        720
    } else if quality.trim().eq_ignore_ascii_case("hd") {
        1080
    } else {
        1440
    };

    let mut best: Option<((u8, u8, u8, u32, u8, u64), CanvasVideoStream)> = None;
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
        let codec_tier: u8 = if mime.starts_with("video/mp4") && mime.contains("avc1") {
            3
        } else if (mime.starts_with("video/webm") && (mime.contains("vp9") || mime.contains("vp09")))
            || (mime.starts_with("video/mp4") && (mime.contains("vp09") || mime.contains("vp9")))
        {
            if balanced_mode {
                continue;
            }
            2
        } else if mime.starts_with("video/mp4") && mime.contains("av01") {
            if balanced_mode {
                continue;
            }
            1
        } else {
            continue;
        };
        let codec_name = match codec_tier {
            3 => "H.264",
            2 => "VP9",
            _ => "AV1",
        }
        .to_string();

        let width = fmt.get("width").and_then(Value::as_u64).unwrap_or(0) as u32;
        let height = fmt.get("height").and_then(Value::as_u64).unwrap_or(0) as u32;
        let short_side = width.min(height);
        if !(360..=max_res).contains(&short_side) {
            continue;
        }
        // Accept widescreen/4:3 (>= 1.20) OR vertical Canvas portrait (>= 720px short edge, height/width >= 1.35); reject 1:1 album covers.
        let is_landscape_or_classic = width * 100 >= height * 120;
        let is_vertical_hd = short_side >= 720 && width > 0 && height * 100 >= width * 135;
        if !is_landscape_or_classic && !is_vertical_hd {
            continue;
        }
        let bitrate = fmt
            .get("bitrate")
            .and_then(Value::as_u64)
            .or_else(|| fmt.get("averageBitrate").and_then(Value::as_u64))
            .unwrap_or(0);
        if balanced_mode && bitrate > 4_500_000 {
            continue;
        }
        let reasonable_bw = u8::from(bitrate <= 12_000_000);
        let fast_tier = u8::from(bitrate <= 8_500_000);
        let hd_tier = if short_side >= 1080 {
            4
        } else if short_side >= 720 {
            3
        } else if short_side >= 480 {
            2
        } else {
            1
        };
        let fmt_dur = fmt
            .get("approxDurationMs")
            .and_then(|v| v.as_str()?.trim().parse::<u64>().ok().map(|ms| ms / 1000))
            .unwrap_or(0);
        // Cap effective resolution preference at 1080p when codec is not H.264 so hardware-decoded 1080p H.264 beats software 1440p AV1/VP9.
        let res_pref = if short_side > 1080 && (bitrate > 12_000_000 || codec_tier < 3) {
            1080
        } else {
            short_side
        };
        let rank = (
            hd_tier,
            reasonable_bw,
            codec_tier,
            res_pref,
            fast_tier,
            bitrate.min(8_500_000),
        );
        if best.as_ref().map_or(true, |(best_rank, _)| rank > *best_rank) {
            best = Some((
                rank,
                CanvasVideoStream {
                    url: url.to_string(),
                    duration_seconds: duration_seconds.max(fmt_dur),
                    width,
                    height,
                    codec: codec_name,
                    bitrate_kbps: ((bitrate + 500) / 1000) as u32,
                },
            ));
        }
    }

    best.map(|(_, stream)| stream)
}

/// Pick the best HD hardware-friendly video stream for Canvas-style looping backgrounds.
#[cfg(test)]
pub fn select_best_canvas_video(payload: &Value) -> Option<CanvasVideoStream> {
    select_best_canvas_video_with_quality(payload, "max")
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
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12));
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

async fn try_hosts_select_best<T, F, S>(
    client: &reqwest::Client,
    video_id: &str,
    visitor_data: &str,
    extractor: F,
    scorer: S,
    min_good_score: u64,
    fallback_reason: &str,
) -> Result<T, (String, String)>
where
    F: Fn(&Value) -> Option<T>,
    S: Fn(&T) -> u64,
{
    let mut last_status = String::new();
    let mut last_reason = fallback_reason.to_string();
    let mut last_err: Option<String> = None;
    let mut best: Option<(u64, T)> = None;

    // Query music.youtube.com (VISIONOS) and ANDROID_VR concurrently so Hi-Fi Opus 251/774 and HD Canvas streams are compared directly.
    let (ytm_res, vr_res) = tokio::join!(
        request_visionos_player(client, "music.youtube.com", video_id, visitor_data),
        request_android_vr_player(client, video_id, visitor_data),
    );

    let process_attempt = |attempt: Result<Value, String>,
                           best: &mut Option<(u64, T)>,
                           last_status: &mut String,
                           last_reason: &mut String,
                           last_err: &mut Option<String>| match attempt {
        Ok(payload) => {
            if let Some(selected) = extractor(&payload) {
                let s = scorer(&selected);
                if best.as_ref().map_or(true, |(bs, _)| s > *bs) {
                    *best = Some((s, selected));
                }
            }
            if let Some(status) = payload["playabilityStatus"]["status"].as_str() {
                if !status.is_empty() {
                    *last_status = status.to_string();
                }
            }
            if let Some(reason) = payload["playabilityStatus"]["reason"].as_str() {
                if !reason.trim().is_empty() {
                    *last_reason = reason.trim().to_string();
                }
            }
        }
        Err(err) => {
            *last_err = Some(err);
        }
    };

    process_attempt(ytm_res, &mut best, &mut last_status, &mut last_reason, &mut last_err);
    process_attempt(vr_res, &mut best, &mut last_status, &mut last_reason, &mut last_err);

    if best.as_ref().is_some_and(|(score, _)| *score >= min_good_score) {
        return Ok(best.unwrap().1);
    }

    // Fallback or upgrade check on www.youtube.com if primary attempts failed or returned low-res / low-bitrate.
    let www_res = request_visionos_player(client, "www.youtube.com", video_id, visitor_data).await;
    process_attempt(www_res, &mut best, &mut last_status, &mut last_reason, &mut last_err);
    if let Some((_, item)) = best {
        return Ok(item);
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

async fn resolve_with_visitor<T, F, S>(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    force_refresh: bool,
    extractor: F,
    scorer: S,
    min_good_score: u64,
    fallback_reason: &str,
    kind_label: &str,
) -> Result<T, String>
where
    F: Fn(&Value) -> Option<T> + Copy,
    S: Fn(&T) -> u64 + Copy,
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
            try_hosts_select_best(&client, &video_id, &vd, extractor, scorer, min_good_score, fallback_reason).await,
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
                match try_hosts_select_best(&client, &video_id, &fresh_vd, extractor, scorer, min_good_score, fallback_reason).await {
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

fn audio_stream_score(info: &AudioStreamInfo) -> u64 {
    let opus_mult = if info.codec == "Opus" { 135 } else { 100 };
    u64::from(info.bitrate_kbps) * opus_mult / 100
}

fn canvas_stream_score(info: &CanvasVideoStream) -> u64 {
    u64::from(info.height) * 100 + if info.codec == "H.264" { 30 } else if info.codec == "VP9" { 20 } else { 10 }
}

/// Resolve a direct playable HTTPS audio stream URL + fidelity telemetry via YouTube InnerTube (`VISIONOS` + `ANDROID_VR`).
pub async fn resolve_audio_stream_info(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    force_refresh: bool,
    quality: Option<&str>,
) -> Result<AudioStreamInfo, String> {
    let q = quality.unwrap_or("max");
    let cache_key = extract_video_id(url).map(|vid| {
        format!(
            "{vid}|{}|{}|{}",
            q.trim().to_ascii_lowercase(),
            proxy_mode.unwrap_or("system"),
            proxy_url.unwrap_or("")
        )
    });
    if !force_refresh {
        if let Some(ref k) = cache_key {
            if let Some(hit) = lookup_stream_cache(&AUDIO_STREAM_CACHE, k) {
                return Ok(hit);
            }
        }
    }
    let min_good = if q.eq_ignore_ascii_case("saver") { 40 } else { 140 };
    let res = resolve_with_visitor(
        url,
        proxy_mode,
        proxy_url,
        force_refresh,
        |payload| select_best_audio_stream(payload, q),
        audio_stream_score,
        min_good,
        "Sin formatos de audio reproducibles",
        "audio directo",
    )
    .await?;
    if let Some(k) = cache_key {
        store_stream_cache(&AUDIO_STREAM_CACHE, k, res.clone());
    }
    Ok(res)
}

const COMPARISON_CHUNK: u64 = 1024 * 1024;
const COMPARISON_LIMIT: usize = 6 * 1024 * 1024;

fn is_media_host(url: &reqwest::Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|host| host.ends_with(".googlevideo.com"))
}

/// Lowest-bitrate audio of a public recording, kept in memory only to compare its timing with
/// the cut that is playing. Lyrics published for one cut can then be placed on the other.
pub async fn fetch_comparison_audio(
    video_id: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<Vec<u8>, String> {
    if !is_valid_id(video_id) {
        return Err("Identificador de canción no válido".into());
    }
    let page = format!("https://music.youtube.com/watch?v={video_id}");
    let info = resolve_audio_stream_info(&page, proxy_mode, proxy_url, false, Some("saver")).await?;
    let url = reqwest::Url::parse(&info.url).map_err(|_| "Audio de comparación no válido")?;
    if !is_media_host(&url) {
        return Err("Audio de comparación no disponible".into());
    }
    let client = build_client(proxy_mode, proxy_url)?;
    let mut bytes: Vec<u8> = Vec::new();
    // Without ranges the server slows the transfer down to playback speed.
    loop {
        let start = bytes.len() as u64;
        let response = client
            .get(url.clone())
            .header(reqwest::header::RANGE, format!("bytes={start}-{}", start + COMPARISON_CHUNK - 1))
            .send()
            .await
            .map_err(|_| "No se pudo leer el audio de comparación")?;
        if response.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE && start > 0 {
            break;
        }
        if response.status() != reqwest::StatusCode::PARTIAL_CONTENT || !is_media_host(response.url()) {
            return Err("No se pudo leer el audio de comparación".into());
        }
        let part = response.bytes().await.map_err(|_| "Se interrumpió el audio de comparación")?;
        bytes.extend_from_slice(&part);
        if bytes.len() > COMPARISON_LIMIT {
            return Err("La grabación es demasiado larga para compararla".into());
        }
        if (part.len() as u64) < COMPARISON_CHUNK {
            break;
        }
    }
    Ok(bytes)
}

/// Resolve a direct playable HTTPS audio stream URL via YouTube InnerTube (`VISIONOS` + `ANDROID_VR`).
#[cfg(test)]
pub async fn resolve_audio_stream(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    force_refresh: bool,
) -> Result<String, String> {
    resolve_audio_stream_info(url, proxy_mode, proxy_url, force_refresh, None)
        .await
        .map(|info| info.url)
}

/// Resolve a direct muted MP4/WebM video stream for Canvas-style loops (skipping static Art Tracks).
pub async fn resolve_canvas_video_stream_with_quality(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
    quality: Option<&str>,
) -> Result<CanvasVideoStream, String> {
    let q = quality.unwrap_or("max");
    let cache_key = extract_video_id(url).map(|vid| {
        format!(
            "{vid}|{}|{}|{}",
            q.trim().to_ascii_lowercase(),
            proxy_mode.unwrap_or("system"),
            proxy_url.unwrap_or("")
        )
    });
    if let Some(ref k) = cache_key {
        if let Some(hit) = lookup_stream_cache(&CANVAS_STREAM_CACHE, k) {
            return Ok(hit);
        }
    }
    let res = resolve_with_visitor(
        url,
        proxy_mode,
        proxy_url,
        false,
        |payload| select_best_canvas_video_with_quality(payload, q),
        canvas_stream_score,
        72_000,
        "Sin formato de video compatible",
        "extracto visual directo",
    )
    .await?;
    if let Some(k) = cache_key {
        store_stream_cache(&CANVAS_STREAM_CACHE, k, res.clone());
    }
    Ok(res)
}

/// Resolve a direct muted HD video stream for Canvas-style loops (skipping static Art Tracks).
#[allow(dead_code)]
pub async fn resolve_canvas_video_stream(
    url: &str,
    proxy_mode: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<CanvasVideoStream, String> {
    resolve_canvas_video_stream_with_quality(url, proxy_mode, proxy_url, None).await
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
                        "audioSampleRate": "48000",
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
        let max_pick = select_best_audio_stream(&payload, "max").expect("max pick");
        assert_eq!(max_pick.url, "https://rr1.googlevideo.com/videoplayback?itag=251");
        assert_eq!(max_pick.codec, "Opus");
        assert_eq!(max_pick.sample_rate_hz, 48_000);

        let saver_pick = select_best_audio_stream(&payload, "saver").expect("saver pick");
        assert_eq!(saver_pick.url, "https://rr2.googlevideo.com/videoplayback?itag=139");

        let hi_fi_payload = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 251,
                        "mimeType": "audio/webm; codecs=\"opus\"",
                        "bitrate": 160000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=251"
                    },
                    {
                        "itag": 774,
                        "mimeType": "audio/webm; codecs=\"opus\"",
                        "bitrate": 256000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=774"
                    },
                    {
                        "itag": 141,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 256000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=141"
                    }
                ]
            }
        });
        assert_eq!(
            select_best_audio_url(&hi_fi_payload).as_deref(),
            Some("https://rr1.googlevideo.com/videoplayback?itag=774")
        );

        let aac_only = json!({
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 140,
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 131000,
                        "url": "https://rr2.googlevideo.com/videoplayback?itag=140"
                    }
                ]
            }
        });
        assert_eq!(
            select_best_audio_url(&aac_only).as_deref(),
            Some("https://rr2.googlevideo.com/videoplayback?itag=140")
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

    #[test]
    fn prefers_1080p_vp9_over_360p_avc1_and_allows_vertical_canvas() {
        let vp9_hd = json!({
            "videoDetails": {
                "author": "Enrique Bunbury",
                "lengthSeconds": "240",
                "shortDescription": "Official video"
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 18,
                        "mimeType": "video/mp4; codecs=\"avc1.42001E\"",
                        "width": 640,
                        "height": 360,
                        "bitrate": 500000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=18"
                    },
                    {
                        "itag": 248,
                        "mimeType": "video/webm; codecs=\"vp9\"",
                        "width": 1920,
                        "height": 1080,
                        "bitrate": 2400000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=248"
                    }
                ]
            }
        });
        let picked = select_best_canvas_video(&vp9_hd).expect("1080p VP9 beats 360p AVC1");
        assert_eq!(picked.height, 1080);
        assert_eq!(picked.codec, "VP9");

        let balanced = select_best_canvas_video_with_quality(&vp9_hd, "balanced").expect("balanced caps at 720");
        assert_eq!(balanced.height, 360);

        let vertical_canvas = json!({
            "videoDetails": {
                "author": "Artista Oficial",
                "lengthSeconds": "30",
                "shortDescription": "Vertical official canvas loop"
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 137,
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "width": 1080,
                        "height": 1920,
                        "bitrate": 2100000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=137"
                    }
                ]
            }
        });
        let vertical_pick = select_best_canvas_video(&vertical_canvas).expect("Vertical 1080x1920 canvas allowed");
        assert_eq!(vertical_pick.width, 1080);
        assert_eq!(vertical_pick.height, 1920);
    }

    #[test]
    fn rejects_lyric_videos_visualizers_and_audio_only_uploads_as_canvas() {
        for bad_title in [
            "Bad Bunny - Yonaguni (Lyric Video)",
            "Morat - Besos En Guerra (Visualizer)",
            "Dua Lipa - Levitating (Official Audio)",
            "Cancion - Artista (Con Letra Oficial)",
        ] {
            let payload = json!({
                "videoDetails": {
                    "title": bad_title,
                    "author": "Canal Oficial",
                    "lengthSeconds": "210",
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
            assert!(is_non_music_video(&payload), "Must reject {bad_title}");
            assert_eq!(select_best_canvas_video(&payload), None);
        }

        let vp9_720_only = json!({
            "videoDetails": {
                "title": "Artist - Track (Official Music Video)",
                "author": "ArtistVEVO",
                "lengthSeconds": "205",
            },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "itag": 247,
                        "mimeType": "video/webm; codecs=\"vp9\"",
                        "width": 1280,
                        "height": 720,
                        "bitrate": 1200000,
                        "url": "https://rr1.googlevideo.com/videoplayback?itag=247"
                    }
                ]
            }
        });
        // Fluid ("balanced") mode rejects software VP9 when hardware H.264 is absent
        assert_eq!(select_best_canvas_video_with_quality(&vp9_720_only, "balanced"), None);
    }

    #[test]
    fn comparison_audio_only_reads_media_hosts() {
        let allowed = |url: &str| is_media_host(&reqwest::Url::parse(url).unwrap());
        assert!(allowed("https://rr1---sn-abc.googlevideo.com/videoplayback?itag=139"));
        assert!(!allowed("http://rr1---sn-abc.googlevideo.com/videoplayback"));
        assert!(!allowed("https://googlevideo.com.evil.test/videoplayback"));
        assert!(!allowed("https://127.0.0.1/videoplayback"));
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
