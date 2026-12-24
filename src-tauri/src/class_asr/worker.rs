//! Class transcription worker. It runs in a child process of West so the model
//! memory is returned to the system when it ends and a native failure can never
//! close the app.
//!
//! Input: 16 kHz mono 16-bit PCM on stdin, of any length. Output: one JSON
//! object per line. The audio is cut at real pauses found by a voice detector,
//! so a three hour class needs the same memory as a one minute note, and the
//! recognizer never hears long silences, where these models invent text.

use serde_json::{json, Value};
use std::{
    ffi::{c_char, c_void, CStr, CString},
    io::{Read, Write},
    path::Path,
};

pub const FLAG: &str = "--west-class-asr";
const RATE: usize = 16_000;
const FRAME: usize = 512;
/// Pieces stay under the 30 s window the recognizer was trained with.
const MAX_PIECE_FRAMES: usize = 29 * RATE / FRAME;
/// While recording, the text of a voice that does not pause must not take half a minute to appear.
const MAX_LIVE_PIECE_FRAMES: usize = 14 * RATE / FRAME;
/// In place of the first millisecond, when the audio arrives while it is recorded.
pub const LIVE: &str = "live";
/// Lead and tail kept around the voice so no syllable is clipped.
const PAD_FRAMES: usize = 9;
/// A far-away lecturer scores low: losing a sentence is worse than an extra cut.
const VOICE_ON: f32 = 0.32;
const VOICE_OFF: f32 = 0.18;
/// The detector is trained with close microphones. A lecturer at the back of a
/// room is twenty times quieter, so it listens to a levelled copy of the audio.
const VOICE_LEVEL: f32 = 0.25;
const MAX_GAIN: f32 = 80.0;
/// The level falls by half every three seconds.
const LEVEL_DECAY: f32 = 0.992_63;
const PAUSE_FRAMES: usize = RATE * 6 / 10 / FRAME;
/// Shorter pieces do not lose accuracy (measured), and live text appears sooner.
const MIN_PIECE_FRAMES: usize = 8 * RATE / FRAME;
const LONG_PAUSE_FRAMES: usize = RATE * 2 / FRAME;

#[cfg(windows)]
const LIBRARY: &str = "transcribe.dll";
#[cfg(not(windows))]
const LIBRARY: &str = "libtranscribe.so";

#[repr(C)]
struct ModelLoadParams {
    struct_size: u64,
    backend: i32,
    device: *const c_void,
    no_mmap: bool,
    metadata_only: bool,
}
#[repr(C)]
struct SessionParams {
    struct_size: u64,
    n_threads: i32,
    kv_type: i32,
    n_ctx: i32,
}
#[repr(C)]
struct RunParams {
    struct_size: u64,
    task: i32,
    timestamps: i32,
    pnc: i32,
    itn: i32,
    diarize: i32,
    language: *const c_char,
    target_language: *const c_char,
    keep_special_tags: bool,
    family: *const c_void,
    spec_k_drafts: i32,
    vocabulary: *const *const c_char,
    n_vocabulary: i32,
    prompt: *const c_char,
    prefix: *const c_char,
    transcript_style: i32,
}
#[repr(C)]
struct NativeWord {
    struct_size: u64,
    t0_ms: i64,
    t1_ms: i64,
    seg_index: i32,
    first_token: i32,
    n_tokens: i32,
    text: *const c_char,
}
#[repr(C)]
struct VadSessionParams {
    struct_size: u64,
    n_threads: i32,
}
#[repr(C)]
struct VadResult {
    struct_size: u64,
    n_probs: i32,
    first_frame: i64,
    n_segments: i32,
}

const BACKEND_CPU: i32 = 1;
const TIMESTAMPS_WORD: i32 = 3;
const STATUS_OK: i32 = 0;
const STATUS_TRUNCATED: i32 = 18;

type Handle = *mut c_void;

/// The functions of the engine that West uses, resolved once.
struct Native {
    _library: libloading::Library,
    status_string: unsafe extern "C" fn(i32) -> *const c_char,
    open: unsafe extern "C" fn(*const c_char, *const ModelLoadParams, *const SessionParams, *mut Handle) -> i32,
    run_params_init: unsafe extern "C" fn(*mut RunParams),
    run: unsafe extern "C" fn(Handle, *const f32, i32, *const RunParams) -> i32,
    full_text: unsafe extern "C" fn(Handle) -> *const c_char,
    n_words: unsafe extern "C" fn(Handle) -> i32,
    word_init: unsafe extern "C" fn(*mut NativeWord),
    get_word: unsafe extern "C" fn(Handle, i32, *mut NativeWord) -> i32,
    vad_feed: unsafe extern "C" fn(Handle, *const f32, i32) -> i32,
    vad_result_init: unsafe extern "C" fn(*mut VadResult),
    vad_result: unsafe extern "C" fn(Handle, *mut VadResult) -> i32,
    vad_probs: unsafe extern "C" fn(Handle) -> *const f32,
}

macro_rules! symbol {
    ($library:expr, $name:literal) => {
        *$library
            .get(concat!($name, "\0").as_bytes())
            .map_err(|_| "El motor de voz no es compatible.".to_string())?
    };
}

fn c_path(path: &Path) -> Result<CString, String> {
    CString::new(dunce::simplified(path).to_string_lossy().as_bytes())
        .map_err(|_| "Ruta del motor de voz no válida.".to_string())
}

fn load_library(path: &Path) -> Result<libloading::Library, libloading::Error> {
    #[cfg(windows)]
    {
        // The engine's own folder must come first when Windows looks for its companions.
        const LOAD_WITH_ALTERED_SEARCH_PATH: u32 = 0x8;
        unsafe {
            libloading::os::windows::Library::load_with_flags(path, LOAD_WITH_ALTERED_SEARCH_PATH)
                .map(Into::into)
        }
    }
    #[cfg(not(windows))]
    unsafe {
        libloading::Library::new(path)
    }
}

struct Engine {
    native: Native,
    session: Handle,
    vad: Handle,
    level: f32,
    language: CString,
}

impl Engine {
    fn load(runtime: &Path, model: &Path, vad_model: &Path, language: &str, threads: i32) -> Result<Self, String> {
        let library = load_library(&runtime.join(LIBRARY))
            .map_err(|e| format!("No se pudo abrir el motor de voz ({e})."))?;
        unsafe {
            let struct_size: unsafe extern "C" fn(i32) -> usize = symbol!(library, "transcribe_abi_struct_size");
            let expected = [
                (0, std::mem::size_of::<ModelLoadParams>()),
                (1, std::mem::size_of::<SessionParams>()),
                (2, std::mem::size_of::<RunParams>()),
                (7, std::mem::size_of::<NativeWord>()),
                (25, std::mem::size_of::<VadSessionParams>()),
                (27, std::mem::size_of::<VadResult>()),
            ];
            if expected.iter().any(|(id, size)| struct_size(*id) != *size) {
                return Err("La versión del motor de voz no coincide con West.".into());
            }
            let log_set: unsafe extern "C" fn(Option<unsafe extern "C" fn(i32, *const c_char, *mut c_void)>, *mut c_void) =
                symbol!(library, "transcribe_log_set");
            log_set(Some(quiet_log), std::ptr::null_mut());
            let init_backends: unsafe extern "C" fn(*const c_char) -> i32 = symbol!(library, "transcribe_init_backends");
            let load_init: unsafe extern "C" fn(*mut ModelLoadParams) = symbol!(library, "transcribe_model_load_params_init");
            let session_init: unsafe extern "C" fn(*mut SessionParams) = symbol!(library, "transcribe_session_params_init");
            let model_load: unsafe extern "C" fn(*const c_char, *const ModelLoadParams, *mut Handle) -> i32 =
                symbol!(library, "transcribe_model_load_file");
            let vad_params_init: unsafe extern "C" fn(*mut VadSessionParams) = symbol!(library, "transcribe_vad_session_params_init");
            let vad_open: unsafe extern "C" fn(Handle, *const VadSessionParams, *mut Handle) -> i32 =
                symbol!(library, "transcribe_vad_session_init");
            let native = Native {
                status_string: symbol!(library, "transcribe_status_string"),
                open: symbol!(library, "transcribe_open"),
                run_params_init: symbol!(library, "transcribe_run_params_init"),
                run: symbol!(library, "transcribe_run"),
                full_text: symbol!(library, "transcribe_full_text"),
                n_words: symbol!(library, "transcribe_n_words"),
                word_init: symbol!(library, "transcribe_word_init"),
                get_word: symbol!(library, "transcribe_get_word"),
                vad_feed: symbol!(library, "transcribe_vad_stream_feed"),
                vad_result_init: symbol!(library, "transcribe_vad_result_init"),
                vad_result: symbol!(library, "transcribe_vad_get_result"),
                vad_probs: symbol!(library, "transcribe_vad_probs"),
                _library: library,
            };
            native.check(init_backends(c_path(runtime)?.as_ptr()))?;
            let mut load: ModelLoadParams = std::mem::zeroed();
            load_init(&mut load);
            load.backend = BACKEND_CPU;
            let mut params: SessionParams = std::mem::zeroed();
            session_init(&mut params);
            params.n_threads = threads;
            let mut session = std::ptr::null_mut();
            native.check((native.open)(c_path(model)?.as_ptr(), &load, &params, &mut session))?;
            let mut vad_weights = std::ptr::null_mut();
            native.check(model_load(c_path(vad_model)?.as_ptr(), &load, &mut vad_weights))?;
            let mut vad_params: VadSessionParams = std::mem::zeroed();
            vad_params_init(&mut vad_params);
            vad_params.n_threads = 1;
            let mut vad = std::ptr::null_mut();
            native.check(vad_open(vad_weights, &vad_params, &mut vad))?;
            let language = CString::new(language).map_err(|_| "Idioma no válido.")?;
            // The process ends with the job: the system reclaims the model faster than we can.
            Ok(Self { native, session, vad, level: 0.0, language })
        }
    }

    /// Voice probability of one 32 ms frame.
    fn voice(&mut self, frame: &[f32], energy: f32) -> Result<f32, String> {
        self.level = (self.level * LEVEL_DECAY).max(energy).max(1e-4);
        let gain = (VOICE_LEVEL / self.level).clamp(1.0, MAX_GAIN);
        let levelled: Vec<f32> = frame.iter().map(|s| (s * gain).clamp(-1.0, 1.0)).collect();
        unsafe {
            self.native.check((self.native.vad_feed)(self.vad, levelled.as_ptr(), levelled.len() as i32))?;
            let mut result: VadResult = std::mem::zeroed();
            (self.native.vad_result_init)(&mut result);
            self.native.check((self.native.vad_result)(self.vad, &mut result))?;
            let probs = (self.native.vad_probs)(self.vad);
            if result.n_probs < 1 || probs.is_null() {
                return Ok(0.0);
            }
            Ok(*probs.add(result.n_probs as usize - 1))
        }
    }

    fn transcribe(&mut self, samples: &[f32], offset_sec: f64) -> Result<Vec<Segment>, String> {
        unsafe {
            let mut params: RunParams = std::mem::zeroed();
            (self.native.run_params_init)(&mut params);
            params.timestamps = TIMESTAMPS_WORD;
            params.language = self.language.as_ptr();
            let status = (self.native.run)(self.session, samples.as_ptr(), samples.len() as i32, &params);
            if status != STATUS_TRUNCATED {
                self.native.check(status)?;
            }
            let mut words = Vec::new();
            for index in 0..(self.native.n_words)(self.session) {
                let mut word: NativeWord = std::mem::zeroed();
                (self.native.word_init)(&mut word);
                if (self.native.get_word)(self.session, index, &mut word) != STATUS_OK || word.text.is_null() {
                    continue;
                }
                let text = CStr::from_ptr(word.text).to_string_lossy().trim().to_owned();
                if !text.is_empty() {
                    words.push(Word {
                        start: offset_sec + word.t0_ms.max(0) as f64 / 1000.0,
                        end: offset_sec + word.t1_ms.max(word.t0_ms).max(0) as f64 / 1000.0,
                        text,
                    });
                }
            }
            if words.is_empty() {
                // Text without word times is still worth keeping, timed by its piece.
                let text = (self.native.full_text)(self.session);
                if text.is_null() {
                    return Ok(Vec::new());
                }
                let text = CStr::from_ptr(text).to_string_lossy().into_owned();
                let plain: Vec<Word> = text
                    .split_whitespace()
                    .map(|t| Word { start: 0.0, end: 0.0, text: t.to_owned() })
                    .collect();
                let plain = collapse_loops(plain);
                if plain.is_empty() {
                    return Ok(Vec::new());
                }
                return Ok(vec![Segment {
                    start: offset_sec,
                    end: offset_sec + samples.len() as f64 / RATE as f64,
                    text: join(&plain),
                    words: Vec::new(),
                }]);
            }
            Ok(sentences(collapse_loops(words)))
        }
    }
}

unsafe extern "C" fn quiet_log(_level: i32, _message: *const c_char, _data: *mut c_void) {}

impl Native {
    unsafe fn check(&self, status: i32) -> Result<(), String> {
        if status == STATUS_OK {
            return Ok(());
        }
        let detail = (self.status_string)(status);
        let detail = if detail.is_null() { String::new() } else { CStr::from_ptr(detail).to_string_lossy().into_owned() };
        Err(format!("El motor de voz no pudo continuar ({detail})."))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Word {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub words: Vec<Word>,
}

fn round(value: f64) -> f64 {
    (value * 1000.0).round() / 1000.0
}

impl Segment {
    fn json(&self) -> Value {
        json!({
            "startSec": round(self.start),
            "endSec": round(self.end),
            "text": self.text,
            "words": self.words.iter().map(|w| json!({
                "startSec": round(w.start), "endSec": round(w.end), "text": w.text,
            })).collect::<Vec<_>>(),
        })
    }
}

fn join(words: &[Word]) -> String {
    words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ")
}

fn key(text: &str) -> String {
    let letters: String = text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect();
    // Punctuation on its own is only a repeat of the same punctuation.
    if letters.is_empty() { text.to_string() } else { letters }
}

/// A recognizer that loses the thread repeats the same few words. People repeat
/// too ("sí, sí, sí"), so only runs of five or more are folded into one.
pub fn collapse_loops(words: Vec<Word>) -> Vec<Word> {
    let keys: Vec<String> = words.iter().map(|w| key(&w.text)).collect();
    let mut kept = Vec::with_capacity(words.len());
    let mut index = 0;
    'words: while index < words.len() {
        for size in 1..=8usize {
            let mut repeats = 1;
            while index + size * (repeats + 1) <= keys.len()
                && keys[index..index + size] == keys[index + size * repeats..index + size * (repeats + 1)]
            {
                repeats += 1;
            }
            if repeats >= 5 {
                kept.extend(words[index..index + size].iter().cloned());
                index += size * repeats;
                continue 'words;
            }
        }
        kept.push(words[index].clone());
        index += 1;
    }
    kept
}

/// Words to readable sentences: at final punctuation, or at a clear pause.
pub fn sentences(words: Vec<Word>) -> Vec<Segment> {
    let mut out = Vec::new();
    let mut current: Vec<Word> = Vec::new();
    let mut close = |current: &mut Vec<Word>| {
        if let (Some(first), Some(last)) = (current.first(), current.last()) {
            out.push(Segment { start: first.start, end: last.end, text: join(current), words: Vec::new() });
            let words = std::mem::take(current);
            if let Some(segment) = out.last_mut() {
                segment.words = words;
            }
        }
    };
    for word in words {
        if current.last().is_some_and(|last| word.start - last.end > 1.5) {
            close(&mut current);
        }
        let ends = word.text.trim_end_matches(['"', '»', '”', ')']).ends_with(['.', '?', '!', '…']);
        current.push(word);
        if ends {
            close(&mut current);
        }
    }
    close(&mut current);
    out
}

/// Decides where the audio is cut. It only sees voice probabilities and frame
/// energy, so it can be tested without a model.
pub struct Cutter {
    max_piece: usize,
    probs: Vec<f32>,
    energy: Vec<f32>,
    /// First and last voiced frame of the piece being built.
    voiced: Option<(usize, usize)>,
    active: bool,
}

#[derive(Debug, PartialEq)]
pub enum Cut {
    Wait,
    /// Nothing was said in the first frames: forget them.
    Skip(usize),
    /// Transcribe `from..to` and then forget everything before `to`.
    Piece { from: usize, to: usize },
}

impl Cutter {
    pub fn new(max_piece: usize) -> Self {
        Self { max_piece, probs: Vec::new(), energy: Vec::new(), voiced: None, active: false }
    }

    pub fn push(&mut self, prob: f32, energy: f32) -> Cut {
        let index = self.probs.len();
        self.probs.push(prob);
        self.energy.push(energy);
        self.active = prob >= if self.active { VOICE_OFF } else { VOICE_ON };
        if self.active {
            self.voiced = Some((self.voiced.map_or(index, |(first, _)| first), index));
        }
        let Some((first, last)) = self.voiced else {
            return if self.probs.len() > PAD_FRAMES * 4 { Cut::Skip(self.probs.len() - PAD_FRAMES) } else { Cut::Wait };
        };
        let from = first.saturating_sub(PAD_FRAMES);
        let silence = index - last;
        if silence >= LONG_PAUSE_FRAMES || (silence >= PAUSE_FRAMES && last - from >= MIN_PIECE_FRAMES) {
            return Cut::Piece { from, to: (last + PAD_FRAMES + 1).min(self.probs.len()) };
        }
        if self.probs.len() - from >= self.max_piece {
            return Cut::Piece { from, to: self.best_cut(from) };
        }
        Cut::Wait
    }

    /// The quietest third of a second in the second half of a piece without pauses.
    fn best_cut(&self, from: usize) -> usize {
        let start = from + self.max_piece / 2;
        (start..self.probs.len() - PAD_FRAMES)
            .min_by(|a, b| self.quietness(*a).total_cmp(&self.quietness(*b)))
            .map_or(self.probs.len(), |at| at + PAD_FRAMES / 2)
    }

    fn quietness(&self, at: usize) -> f32 {
        let window = at..at + PAD_FRAMES;
        self.probs[window.clone()].iter().sum::<f32>() + self.energy[window].iter().sum::<f32>() * 20.0
    }

    pub fn finish(&self) -> Option<(usize, usize)> {
        self.voiced.map(|(first, last)| (first.saturating_sub(PAD_FRAMES), (last + PAD_FRAMES + 1).min(self.probs.len())))
    }

    /// Forget the first frames and keep tracking the voice that follows them.
    pub fn forget(&mut self, frames: usize) {
        self.probs.drain(..frames);
        self.energy.drain(..frames);
        let mut active = false;
        let mut voiced: Option<(usize, usize)> = None;
        for (index, prob) in self.probs.iter().enumerate() {
            active = *prob >= if active { VOICE_OFF } else { VOICE_ON };
            if active {
                voiced = Some((voiced.map_or(index, |(first, _)| first), index));
            }
        }
        self.active = active;
        self.voiced = voiced;
    }
}

fn emit(value: Value) {
    let mut out = std::io::stdout().lock();
    if writeln!(out, "{value}").and_then(|_| out.flush()).is_err() {
        // West closed: there is nobody left to listen.
        std::process::exit(0);
    }
}

fn work(args: &[std::ffi::OsString]) -> Result<(), String> {
    let [runtime, model, vad, language, threads, start] = args else {
        return Err("Argumentos del motor de voz no válidos.".into());
    };
    let number = |value: &std::ffi::OsString| value.to_str().and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
    let mut engine = Engine::load(
        Path::new(runtime),
        Path::new(model),
        Path::new(vad),
        language.to_str().unwrap_or("es"),
        number(threads).clamp(1, 16) as i32,
    )?;
    emit(json!({ "type": "ready" }));

    let live = start.to_str() == Some(LIVE);
    let mut cutter = Cutter::new(if live { MAX_LIVE_PIECE_FRAMES } else { MAX_PIECE_FRAMES });
    let mut input = std::io::stdin().lock();
    let mut samples: Vec<f32> = Vec::with_capacity(RATE * 40);
    // An interrupted class continues where its last piece ended.
    let mut first_sample = number(start) * RATE / 1000;
    std::io::copy(&mut input.by_ref().take(first_sample as u64 * 2), &mut std::io::sink())
        .map_err(|_| "Se interrumpió la lectura del audio.".to_string())?;
    let mut reported = first_sample;
    let mut raw = [0u8; FRAME * 2];
    loop {
        let mut filled = 0;
        while filled < raw.len() {
            match input.read(&mut raw[filled..]) {
                Ok(0) => break,
                Ok(n) => filled += n,
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Err(_) => return Err("Se interrumpió la lectura del audio.".into()),
            }
        }
        if filled == 0 {
            break;
        }
        let ended = filled < raw.len();
        raw[filled..].fill(0);
        let frame: Vec<f32> = raw.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
        let energy = (frame.iter().map(|s| s * s).sum::<f32>() / FRAME as f32).sqrt();
        let prob = engine.voice(&frame, energy)?;
        samples.extend_from_slice(&frame);
        let forget = match cutter.push(prob, energy) {
            Cut::Wait => 0,
            Cut::Skip(frames) => frames,
            Cut::Piece { from, to } => {
                speak(&mut engine, &samples, first_sample, from, to)?;
                reported = first_sample + to * FRAME;
                to
            }
        };
        if forget > 0 {
            cutter.forget(forget);
            samples.drain(..forget * FRAME);
            first_sample += forget * FRAME;
            if first_sample > reported + RATE * 5 {
                reported = first_sample;
                emit(json!({ "type": "progress", "untilSec": reported as f64 / RATE as f64 }));
            }
        }
        if ended {
            break;
        }
    }
    if let Some((from, to)) = cutter.finish() {
        speak(&mut engine, &samples, first_sample, from, to)?;
    }
    emit(json!({ "type": "done", "durationSec": round((first_sample + samples.len()) as f64 / RATE as f64) }));
    Ok(())
}

fn speak(engine: &mut Engine, samples: &[f32], first_sample: usize, from: usize, to: usize) -> Result<(), String> {
    let piece = &samples[from * FRAME..(to * FRAME).min(samples.len())];
    let offset = (first_sample + from * FRAME) as f64 / RATE as f64;
    let segments = engine.transcribe(piece, offset)?;
    emit(json!({
        "type": "piece",
        "untilSec": round((first_sample + to * FRAME) as f64 / RATE as f64),
        "segments": segments.iter().map(Segment::json).collect::<Vec<_>>(),
    }));
    Ok(())
}

pub fn main() {
    let args: Vec<_> = std::env::args_os().skip(2).collect();
    if let Err(message) = work(&args) {
        emit(json!({ "type": "error", "message": message }));
        std::process::exit(1);
    }
    // Skip native destructors: everything was already delivered.
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(start: f64, end: f64, text: &str) -> Word {
        Word { start, end, text: text.into() }
    }

    fn cut_all(cutter: &mut Cutter, probs: impl Iterator<Item = f32>) -> Vec<(usize, usize)> {
        let mut base = 0;
        let mut pieces = Vec::new();
        for prob in probs {
            match cutter.push(prob, prob * 0.1) {
                Cut::Wait => {}
                Cut::Skip(frames) => {
                    cutter.forget(frames);
                    base += frames;
                }
                Cut::Piece { from, to } => {
                    pieces.push((base + from, base + to));
                    cutter.forget(to);
                    base += to;
                }
            }
        }
        if let Some((from, to)) = cutter.finish() {
            pieces.push((base + from, base + to));
        }
        pieces
    }

    #[test]
    fn silence_is_never_transcribed() {
        assert!(cut_all(&mut Cutter::new(MAX_PIECE_FRAMES), std::iter::repeat_n(0.02, 20_000)).is_empty());
    }

    #[test]
    fn speech_without_pauses_is_cut_below_the_model_window_and_nothing_is_lost() {
        let pieces = cut_all(&mut Cutter::new(MAX_PIECE_FRAMES), std::iter::repeat_n(0.9, 5_000));
        assert_eq!(pieces.first().unwrap().0, 0);
        assert_eq!(pieces.last().unwrap().1, 5_000);
        for pair in pieces.windows(2) {
            assert_eq!(pair[0].1, pair[1].0);
        }
        assert!(pieces.iter().all(|(from, to)| to - from <= MAX_PIECE_FRAMES));
    }

    #[test]
    fn a_long_pause_closes_a_short_sentence() {
        let probs = std::iter::repeat_n(0.0, 100)
            .chain(std::iter::repeat_n(0.9, 60))
            .chain(std::iter::repeat_n(0.0, 200))
            .chain(std::iter::repeat_n(0.9, 60));
        let pieces = cut_all(&mut Cutter::new(MAX_PIECE_FRAMES), probs);
        assert_eq!(pieces.len(), 2);
        assert!(pieces[0].0 <= 100 && pieces[0].1 >= 160 && pieces[0].1 < 200);
        assert!(pieces[1].0 <= 360 && pieces[1].1 == 420);
    }

    #[test]
    fn loops_are_folded_but_spoken_repetitions_stay() {
        let looped = (0..40).map(|i| word(i as f64, i as f64 + 0.5, ["el", "tema", "es", "que"][i % 4])).collect();
        assert_eq!(join(&collapse_loops(looped)), "el tema es que");
        let spoken = ["Sí,", "sí,", "sí,", "claro."].iter().enumerate().map(|(i, t)| word(i as f64, i as f64 + 0.5, t)).collect();
        assert_eq!(join(&collapse_loops(spoken)), "Sí, sí, sí, claro.");
    }

    #[test]
    fn sentences_end_at_punctuation_or_a_clear_pause() {
        let segments = sentences(vec![
            word(0.0, 0.4, "Hola,"),
            word(0.5, 0.9, "clase."),
            word(1.0, 1.4, "Hoy"),
            word(1.5, 1.9, "vemos"),
            word(4.0, 4.4, "¿listos?"),
        ]);
        let texts: Vec<_> = segments.iter().map(|s| s.text.as_str()).collect();
        assert_eq!(texts, ["Hola, clase.", "Hoy vemos", "¿listos?"]);
        assert_eq!((segments[0].start, segments[0].end, segments[0].words.len()), (0.0, 0.9, 2));
    }
}
