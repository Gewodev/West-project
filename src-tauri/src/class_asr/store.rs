//! Files of the class transcription engine: what they are, where they come
//! from and how they are checked. Everything is pinned by size and SHA-256, a
//! cut download continues where it stopped, and an unfinished file never takes
//! the place of a good one.

use sha2::{Digest, Sha256};
use std::{
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

pub struct Asset {
    pub file: &'static str,
    pub url: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
}

pub struct Model {
    pub id: &'static str,
    pub asset: Asset,
}

/// Cohere Transcribe 2 (Apache-2.0). The first one is the recommended one.
pub const MODELS: &[Model] = &[
    Model {
        id: "equilibrado",
        asset: Asset {
            file: "cohere-transcribe-2.0-nano-Q5_K_M.gguf",
            url: "https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q5_K_M.gguf",
            bytes: 385_788_960,
            sha256: "b4777c482d026ef4f9b9df26692e41abf0a214cf4324ebbee86756e97c16286f",
        },
    },
    Model {
        id: "maximo",
        asset: Asset {
            file: "cohere-transcribe-2.0-Q4_K_M.gguf",
            url: "https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf/resolve/c5ee570b152bafdede71a08da15a10526d889209/cohere-transcribe-2.0-Q4_K_M.gguf",
            bytes: 1_404_711_296,
            sha256: "27ce7f9d9a69bf00353e8d69a17a4a79f070fad993a3e836ab76514589da8890",
        },
    },
];

/// Silero voice detector (MIT).
const VOICE_DETECTOR: Asset = Asset {
    file: "silero-vad-v6.2-F32.gguf",
    url: "https://huggingface.co/handy-computer/silero-vad-v6.2-gguf/resolve/a9b2d61c20ae4ddf3644edb34969e8185a485448/silero-vad-v6.2-F32.gguf",
    bytes: 1_241_056,
    sha256: "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6",
};

/// transcribe.cpp 0.6.0 (MIT) and the Visual C++ runtime it needs, so nothing
/// has to be installed on a clean Windows.
const PACKAGES: [(Asset, &[(&str, &str, &str)]); 2] = [
    (
        Asset {
            file: "transcribe-cpp.whl",
            url: "https://files.pythonhosted.org/packages/c1/f5/ec28c26e2b922bf108620beff7526b222820f6ed9608ab3216de38f7cb8f/transcribe_cpp_native-0.6.0-py3-none-win_amd64.whl",
            bytes: 18_283_895,
            sha256: "962831b15077339d2b2fbf3a70d8ade163e67941577f5ffbee3797e5a7d20d4f",
        },
        &[
            ("transcribe.dll", "transcribe_cpp_native/_native/transcribe.dll", "5b6e946a852b995b1e2454c105bc418a5af30628e203d83e57ab4e6a55b852e7"),
            ("ggml.dll", "transcribe_cpp_native/_native/ggml.dll", "c2e0953c4ec01f71a0dfb991382d8c2d240a63ade24ec390d36dfb3319fe495a"),
            ("ggml-base.dll", "transcribe_cpp_native/_native/ggml-base.dll", "1b654f23ed4e0a931966564eae842cbc592baa99ff186abf3c1f79faa472ba9c"),
            ("ggml-cpu-x64.dll", "transcribe_cpp_native/_native/ggml-cpu-x64.dll", "c636957d6b10291e8af897e33328534d5ae39fef4abbf5629da22143aa8de3eb"),
            ("ggml-cpu-sse42.dll", "transcribe_cpp_native/_native/ggml-cpu-sse42.dll", "db4ff45b3fd9fa8b8f371760cdb98aed53a3141c77e7b53b1938239979061a81"),
            ("ggml-cpu-sandybridge.dll", "transcribe_cpp_native/_native/ggml-cpu-sandybridge.dll", "5e9f9f9245db70a63aaf5fdfa7459ea66d46f7bb23083b871484e2fcdbe15858"),
            ("ggml-cpu-haswell.dll", "transcribe_cpp_native/_native/ggml-cpu-haswell.dll", "45b56ae5547a86bb27ac4298fae6cb1a9444be6975fe99198192636b0ecd201e"),
            ("ggml-cpu-skylakex.dll", "transcribe_cpp_native/_native/ggml-cpu-skylakex.dll", "f3742dd33d3546df7d54bf19202190dbf38d8269646bc0e840d7b655f5781cf8"),
            ("ggml-cpu-cannonlake.dll", "transcribe_cpp_native/_native/ggml-cpu-cannonlake.dll", "9213efa90456d00d7b638a19809ced43f1a0b3e2de76170a7483336e925e18d5"),
            ("ggml-cpu-cascadelake.dll", "transcribe_cpp_native/_native/ggml-cpu-cascadelake.dll", "fe92aafc4d3070afcb7e3880fafa746e8e2bbd309daddf27ae35e379b3feefc1"),
            ("ggml-cpu-icelake.dll", "transcribe_cpp_native/_native/ggml-cpu-icelake.dll", "1c085e030e136b525521b595f98219a2704f9e93526b67de673016e2d40ae3ba"),
            ("ggml-cpu-alderlake.dll", "transcribe_cpp_native/_native/ggml-cpu-alderlake.dll", "7f403f19221aec401ac729d56b92a2e81ed349dc5cd85e155dd07b1fe5f7f269"),
            ("LICENSE-transcribe.cpp.txt", "transcribe_cpp_native-0.6.0.dist-info/licenses/LICENSE", "acef7d1711847656cdeb0007784dbe19bd7fd069767b0b38bd62714c6a8f3159"),
            ("LICENSE-ggml.txt", "transcribe_cpp_native-0.6.0.dist-info/licenses/ggml/LICENSE", "bcd8ec749126d45cb06737d0690295d73df4b6e7e194205bcf91190368f27285"),
            ("LICENSE-silero-vad.txt", "transcribe_cpp_native-0.6.0.dist-info/licenses/src/third_party/silero_vad/LICENSE", "9cb98d261a9f2dfd347ee43b314343c68fe063ecc7f31514e24b248b1be727c6"),
        ],
    ),
    (
        Asset {
            file: "msvc-runtime.whl",
            url: "https://files.pythonhosted.org/packages/98/33/be9ef68901200813fc174a06758b4ae48ca4eb58fa783280dd879d5fd048/msvc_runtime-14.51.36231-cp312-cp312-win_amd64.whl",
            bytes: 2_052_033,
            sha256: "89f70d1a37bb64164cdb09d02dd82d6b1400e1310be2995b4ed5a9f23efe2222",
        },
        &[
            ("msvcp140.dll", "msvc_runtime-14.51.36231.data/data/Scripts/msvcp140.dll", "7c26614e1d733892c2deac7e245ce115504b1d80592dd0a01b08e3e5a55f89ca"),
            ("vcruntime140.dll", "msvc_runtime-14.51.36231.data/data/Scripts/vcruntime140.dll", "d1f4225df2cd877dbf130d5668a021dce3f94118455ff5ec952061c30afc9ce7"),
            ("vcruntime140_1.dll", "msvc_runtime-14.51.36231.data/data/Scripts/vcruntime140_1.dll", "a7146c08f89fe5b04541ab507cdb59ff7b44534d4ba3c668a426c6450a03434e"),
            ("LICENSE-msvc-runtime.txt", "msvc_runtime-14.51.36231.dist-info/licenses/LICENSE", "1df9136ed423271633e0a49436f10672f81d0d98758efdd80463cb312ebb5bc7"),
        ],
    ),
];

pub const CANCELLED: &str = "Preparación cancelada.";

pub fn model(id: &str) -> Option<&'static Model> {
    MODELS.iter().find(|model| model.id == id)
}

/// The folder keeps one version of the engine: a new version gets a new name.
pub fn runtime_dir(root: &Path) -> PathBuf {
    root.join("motor-0.6.0")
}

pub fn detector_path(root: &Path) -> PathBuf {
    root.join(VOICE_DETECTOR.file)
}

pub fn has_model(root: &Path, model: &Model) -> bool {
    has(root, &model.asset)
}

fn has(root: &Path, asset: &Asset) -> bool {
    std::fs::metadata(root.join(asset.file)).is_ok_and(|meta| meta.is_file() && meta.len() == asset.bytes)
}

fn digest(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        match file.read(&mut buffer)? {
            0 => return Ok(format!("{:x}", hasher.finalize())),
            read => hasher.update(&buffer[..read]),
        }
    }
}

/// Every library is checked before it is loaded, not only when it was saved:
/// it is 13 MB of code in a folder that other programs can write to.
pub fn runtime_is_genuine(root: &Path) -> bool {
    let dir = runtime_dir(root);
    PACKAGES
        .iter()
        .flat_map(|(_, files)| files.iter())
        .filter(|(file, _, _)| file.ends_with(".dll"))
        .all(|(file, _, sha256)| digest(&dir.join(file)).is_ok_and(|found| found == *sha256))
}

fn runtime_is_present(root: &Path) -> bool {
    let dir = runtime_dir(root);
    PACKAGES.iter().flat_map(|(_, files)| files.iter()).all(|(file, _, _)| dir.join(file).is_file())
}

pub fn is_ready(root: &Path, model: &Model) -> bool {
    runtime_is_present(root) && has(root, &VOICE_DETECTOR) && has_model(root, model)
}

/// Bytes still to download for a model to work.
pub fn pending(root: &Path, model: &Model) -> u64 {
    let engine = if runtime_is_present(root) { 0 } else { PACKAGES.iter().map(|(package, _)| package.bytes).sum() };
    engine
        + [&VOICE_DETECTOR, &model.asset]
            .iter()
            .filter(|asset| !has(root, asset))
            .map(|asset| asset.bytes)
            .sum::<u64>()
}

fn disk_error(error: std::io::Error) -> String {
    match error.kind() {
        ErrorKind::StorageFull => "No queda espacio suficiente en el disco.".into(),
        _ => format!("No se pudo guardar el motor de voz ({error})."),
    }
}

/// Downloads what is missing and leaves the engine ready to use. `progress`
/// receives the bytes already on disk out of `pending`.
pub async fn prepare(
    root: &Path,
    model: &Model,
    cancel: &AtomicBool,
    progress: &(dyn Fn(u64, u64) + Send + Sync),
) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(disk_error)?;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| "No se pudo iniciar la descarga.".to_string())?;
    let genuine = { let root = root.to_owned(); blocking(move || Ok(runtime_is_genuine(&root) && runtime_is_present(&root))).await? };
    if !genuine {
        // Also repairs an altered copy: it counts as pending from here on.
        let _ = std::fs::remove_dir_all(runtime_dir(root));
    }
    let total = pending(root, model);
    let mut done = 0;
    if !genuine {
        for (package, _) in &PACKAGES {
            fetch(&client, root, package, cancel, &|bytes| progress(done + bytes, total)).await?;
            done += package.bytes;
        }
        let root = root.to_owned();
        blocking(move || extract(&root)).await?;
    }
    for asset in [&VOICE_DETECTOR, &model.asset] {
        if !has(root, asset) {
            fetch(&client, root, asset, cancel, &|bytes| progress(done + bytes, total)).await?;
            done += asset.bytes;
        }
    }
    Ok(())
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(work).await.map_err(|_| "No se pudo preparar el motor de voz.".to_string())?
}

fn extract(root: &Path) -> Result<(), String> {
    let staging = root.join("motor.part");
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging).map_err(disk_error)?;
    let damaged = |_| "El motor descargado está dañado. Vuelve a intentarlo.".to_string();
    for (package, files) in &PACKAGES {
        let source = std::fs::File::open(root.join(package.file)).map_err(disk_error)?;
        let mut archive = zip::ZipArchive::new(source).map_err(damaged)?;
        for (file, inside, sha256) in files.iter() {
            let target = staging.join(file);
            let mut entry = archive.by_name(inside).map_err(damaged)?;
            let mut out = std::fs::File::create(&target).map_err(disk_error)?;
            std::io::copy(&mut entry, &mut out).map_err(disk_error)?;
            drop(out);
            if digest(&target).map_err(disk_error)? != *sha256 {
                return Err("El motor descargado no es el esperado. Vuelve a intentarlo.".into());
            }
        }
    }
    let target = runtime_dir(root);
    let _ = std::fs::remove_dir_all(&target);
    std::fs::rename(&staging, &target).map_err(disk_error)?;
    for (package, _) in &PACKAGES {
        let _ = std::fs::remove_file(root.join(package.file));
    }
    Ok(())
}

async fn fetch(
    client: &reqwest::Client,
    root: &Path,
    asset: &Asset,
    cancel: &AtomicBool,
    progress: &(dyn Fn(u64) + Send + Sync),
) -> Result<(), String> {
    let target = root.join(asset.file);
    if has(root, asset) {
        return Ok(());
    }
    let part = root.join(format!("{}.part", asset.file));
    let mut failures = 0;
    loop {
        let before = std::fs::metadata(&part).map_or(0, |meta| meta.len());
        if before >= asset.bytes {
            break;
        }
        let result = fetch_rest(client, asset, &part, before, cancel, progress).await;
        if cancel.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        let after = std::fs::metadata(&part).map_or(0, |meta| meta.len());
        match result {
            Err(Failure::Final(message)) => return Err(message),
            Ok(()) if after >= asset.bytes => break,
            _ => {}
        }
        // A weak connection that still advances may take as many tries as it needs.
        failures = if after > before { 0 } else { failures + 1 };
        if failures > 3 {
            return Err("No se pudo completar la descarga. Revisa la conexión: seguirá donde se quedó.".into());
        }
        tokio::time::sleep(Duration::from_secs(failures)).await;
    }
    let (checked, sha256) = (part.clone(), asset.sha256);
    let genuine = blocking(move || Ok(digest(&checked).map_err(disk_error)? == sha256)).await?;
    if !genuine {
        let _ = std::fs::remove_file(&part);
        return Err("La descarga llegó dañada. Vuelve a intentarlo.".into());
    }
    std::fs::rename(&part, &target).map_err(disk_error)
}

enum Failure {
    Retry,
    Final(String),
}

async fn fetch_rest(
    client: &reqwest::Client,
    asset: &Asset,
    part: &Path,
    from: u64,
    cancel: &AtomicBool,
    progress: &(dyn Fn(u64) + Send + Sync),
) -> Result<(), Failure> {
    let mut request = client.get(asset.url);
    if from > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={from}-"));
    }
    let mut response = request.send().await.map_err(|_| Failure::Retry)?;
    let status = response.status();
    if !status.is_success() {
        return Err(if status.is_server_error() || status.as_u16() == 429 {
            Failure::Retry
        } else {
            Failure::Final(format!("El servidor no entregó el motor de voz (HTTP {}).", status.as_u16()))
        });
    }
    let continues = from > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT;
    let mut have = if continues { from } else { 0 };
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(continues)
        .truncate(!continues)
        .open(part)
        .map_err(|error| Failure::Final(disk_error(error)))?;
    while let Some(chunk) = response.chunk().await.map_err(|_| Failure::Retry)? {
        if cancel.load(Ordering::Relaxed) {
            return Err(Failure::Retry);
        }
        have += chunk.len() as u64;
        if have > asset.bytes {
            drop(file);
            let _ = std::fs::remove_file(part);
            return Err(Failure::Final("La descarga no es la esperada. Vuelve a intentarlo.".into()));
        }
        file.write_all(&chunk).map_err(|error| Failure::Final(disk_error(error)))?;
        progress(have);
    }
    file.sync_all().map_err(|error| Failure::Final(disk_error(error)))
}

pub fn remove_model(root: &Path, model: &Model) -> Result<(), String> {
    for name in [model.asset.file.to_string(), format!("{}.part", model.asset.file)] {
        match std::fs::remove_file(root.join(name)) {
            Err(error) if error.kind() != ErrorKind::NotFound => {
                return Err(format!("No se pudo borrar el modelo ({error})."));
            }
            _ => {}
        }
    }
    Ok(())
}

pub fn folder_bytes(folder: &Path) -> u64 {
    std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.metadata().ok().map(|meta| (entry.path(), meta)))
        .map(|(path, meta)| if meta.is_dir() { folder_bytes(&path) } else { meta.len() })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("west-class-asr-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// Serves `body` on localhost, cutting every reply after `limit` bytes.
    async fn server(body: Vec<u8>, limit: usize) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut request = vec![0u8; 4096];
                let read = stream.read(&mut request).await.unwrap_or(0);
                let request = String::from_utf8_lossy(&request[..read]).to_lowercase();
                let from = request
                    .split("range: bytes=")
                    .nth(1)
                    .and_then(|rest| rest.split('-').next()?.parse::<usize>().ok());
                let rest = &body[from.unwrap_or(0)..];
                let status = if from.is_some() { "206 Partial Content" } else { "200 OK" };
                let head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", rest.len());
                let _ = stream.write_all(head.as_bytes()).await;
                let _ = stream.write_all(&rest[..rest.len().min(limit)]).await;
                let _ = stream.shutdown().await;
            }
        });
        format!("http://{address}/file")
    }

    fn asset(url: String, body: &[u8], sha256: String) -> Asset {
        Asset {
            file: "file.bin",
            url: Box::leak(url.into_boxed_str()),
            bytes: body.len() as u64,
            sha256: Box::leak(sha256.into_boxed_str()),
        }
    }

    #[tokio::test]
    async fn a_connection_that_keeps_dropping_still_completes_the_file() {
        let folder = Folder::new();
        let body: Vec<u8> = (0..200_000u32).map(|n| (n * 31 % 251) as u8).collect();
        let url = server(body.clone(), 90_000).await;
        let asset = asset(url, &body, format!("{:x}", Sha256::digest(&body)));
        fetch(&reqwest::Client::builder().no_proxy().build().unwrap(), &folder.0, &asset, &AtomicBool::new(false), &|_| {}).await.unwrap();
        assert_eq!(std::fs::read(folder.0.join("file.bin")).unwrap(), body);
        assert!(!folder.0.join("file.bin.part").exists());
    }

    #[tokio::test]
    async fn a_file_with_another_content_is_never_kept() {
        let folder = Folder::new();
        let body = vec![7u8; 5_000];
        let url = server(body.clone(), usize::MAX).await;
        let asset = asset(url, &body, "0".repeat(64));
        let error = fetch(&reqwest::Client::builder().no_proxy().build().unwrap(), &folder.0, &asset, &AtomicBool::new(false), &|_| {}).await.unwrap_err();
        assert!(error.contains("dañada"));
        assert_eq!(std::fs::read_dir(&folder.0).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn cancelling_keeps_what_was_downloaded() {
        let folder = Folder::new();
        std::fs::write(folder.0.join("file.bin.part"), [7u8; 1_000]).unwrap();
        let body = vec![7u8; 5_000];
        let url = server(body.clone(), usize::MAX).await;
        let asset = asset(url, &body, "0".repeat(64));
        let error = fetch(&reqwest::Client::builder().no_proxy().build().unwrap(), &folder.0, &asset, &AtomicBool::new(true), &|_| {}).await.unwrap_err();
        assert_eq!(error, CANCELLED);
        assert_eq!(std::fs::read(folder.0.join("file.bin.part")).unwrap().len(), 1_000);
    }

    #[test]
    fn nothing_is_ready_in_an_empty_folder() {
        let folder = Folder::new();
        assert!(!is_ready(&folder.0, &MODELS[0]));
        assert!(!runtime_is_genuine(&folder.0));
        assert!(pending(&folder.0, &MODELS[0]) > MODELS[0].asset.bytes);
    }
}
