use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCategory {
    pub id: String,
    pub label: String,
    pub bytes: u64,
    pub files: u64,
    pub color: String,
    pub cleanable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageAuditReport {
    pub total_bytes: u64,
    pub cleanable_bytes: u64,
    pub categories: Vec<StorageCategory>,
    pub scanned_dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanStorageResult {
    pub freed_bytes: u64,
    pub removed_files: u64,
    pub skipped_locked: u64,
}

const WEBVIEW_CACHE_NAMES: &[&str] = &[
    "cache",
    "code cache",
    "gpucache",
    "dawngraphitecache",
    "dawnwebgpucache",
    "graphitedawncache",
    "shadercache",
    "grshadercache",
    "cachestorage",
    "crashpad",
    "media cache",
    "blob_storage",
];

fn normalize_path_key(p: &Path) -> String {
    let canonical = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    canonical.to_string_lossy().to_lowercase()
}

fn is_webview_cache_rel(components_lower: &[String]) -> bool {
    // Only match cache segments that live inside EBWebView
    let eb_pos = components_lower.iter().position(|c| c == "ebwebview");
    let Some(idx) = eb_pos else {
        return false;
    };
    let tail = &components_lower[idx + 1..];
    for seg in tail {
        if WEBVIEW_CACHE_NAMES.iter().any(|name| seg == name) {
            return true;
        }
    }
    false
}

fn classify_rel_path(rel: &Path) -> &'static str {
    let comps: Vec<String> = rel
        .components()
        .filter_map(|c| c.as_os_str().to_str().map(|s| s.to_lowercase()))
        .collect();
    if comps.is_empty() {
        return "other";
    }
    let first = comps[0].as_str();

    if first == "music" {
        return "music";
    }
    if first == "archivos" {
        return "archivos";
    }
    if first == "temp_files" || first == "tmp" || first == "cache" || first == "logs" {
        return "temp_files";
    }
    if first == "models" || first == "asr" || first == "asr-clases" || first == "whisper" || first == "whisper-models" {
        return "models";
    }
    if first == "ebwebview" {
        if is_webview_cache_rel(&comps) {
            return "webview_cache";
        }
        if comps.iter().any(|c| c == "indexeddb" || c == "local storage") {
            return "webview_idb";
        }
        return "other";
    }
    if comps.len() == 1
        && (first.ends_with(".json") || first.ends_with(".json.bak") || first.ends_with(".json.tmp"))
    {
        return "data_json";
    }
    "other"
}

fn walk_dir_inspect(
    root: &Path,
    dir: &Path,
    buckets: &mut std::collections::HashMap<&'static str, (u64, u64)>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            walk_dir_inspect(root, &path, buckets);
        } else if meta.is_file() {
            let rel = path.strip_prefix(root).unwrap_or(&path);
            let cat = classify_rel_path(rel);
            let slot = buckets.entry(cat).or_insert((0, 0));
            slot.0 = slot.0.saturating_add(meta.len());
            slot.1 = slot.1.saturating_add(1);
        }
    }
}

pub fn inspect_roots(roots: &[PathBuf]) -> StorageAuditReport {
    let mut seen = HashSet::new();
    let mut scanned_dirs = Vec::new();
    let mut buckets: std::collections::HashMap<&'static str, (u64, u64)> =
        std::collections::HashMap::new();

    for root in roots {
        if !root.exists() || !root.is_dir() {
            continue;
        }
        let key = normalize_path_key(root);
        if !seen.insert(key) {
            continue;
        }
        scanned_dirs.push(root.to_string_lossy().to_string());
        walk_dir_inspect(root, root, &mut buckets);
    }

    let specs: &[(&'static str, &'static str, &'static str, bool)] = &[
        ("music", "Música en AppData (descargas / copias)", "#10B981", false),
        ("webview_idb", "Base de datos interna (IndexedDB)", "#06B6D4", false),
        ("webview_cache", "Caché del motor WebView", "#EF4444", true),
        ("models", "Modelos de dictado local", "#8B5CF6", false),
        ("archivos", "Archivos guardados", "#F59E0B", false),
        ("data_json", "Datos, notas y configuración", "#6366F1", false),
        ("temp_files", "Archivos temporales", "#F97316", true),
        ("other", "Otros archivos del sistema", "#6B7280", false),
    ];

    let mut categories = Vec::new();
    let mut total_bytes: u64 = 0;
    let mut cleanable_bytes: u64 = 0;

    for &(id, label, color, cleanable) in specs {
        if let Some(&(bytes, files)) = buckets.get(id) {
            if bytes > 0 {
                total_bytes = total_bytes.saturating_add(bytes);
                if cleanable {
                    cleanable_bytes = cleanable_bytes.saturating_add(bytes);
                }
                categories.push(StorageCategory {
                    id: id.to_string(),
                    label: label.to_string(),
                    bytes,
                    files,
                    color: color.to_string(),
                    cleanable,
                });
            }
        }
    }

    categories.sort_by(|a, b| b.bytes.cmp(&a.bytes));

    StorageAuditReport {
        total_bytes,
        cleanable_bytes,
        categories,
        scanned_dirs,
    }
}

fn remove_contents_safely(dir: &Path, res: &mut CleanStorageResult) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            remove_contents_safely(&path, res);
            let _ = fs::remove_dir(&path);
        } else if meta.is_file() {
            let len = meta.len();
            match fs::remove_file(&path) {
                Ok(_) => {
                    res.freed_bytes = res.freed_bytes.saturating_add(len);
                    res.removed_files = res.removed_files.saturating_add(1);
                }
                Err(_) => {
                    res.skipped_locked = res.skipped_locked.saturating_add(1);
                }
            }
        }
    }
}

fn clean_webview_caches_recursive(dir: &Path, res: &mut CleanStorageResult) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            continue;
        }
        let name_lower = entry.file_name().to_string_lossy().to_lowercase();
        // Never touch user IndexedDB, Local Storage, or Cookies
        if name_lower == "indexeddb" || name_lower == "local storage" || name_lower == "databases" {
            continue;
        }
        if WEBVIEW_CACHE_NAMES.iter().any(|c| *c == name_lower) {
            remove_contents_safely(&path, res);
        } else {
            clean_webview_caches_recursive(&path, res);
        }
    }
}

pub fn clean_roots(roots: &[PathBuf]) -> CleanStorageResult {
    let mut seen = HashSet::new();
    let mut res = CleanStorageResult {
        freed_bytes: 0,
        removed_files: 0,
        skipped_locked: 0,
    };

    for root in roots {
        if !root.exists() || !root.is_dir() {
            continue;
        }
        let key = normalize_path_key(root);
        if !seen.insert(key) {
            continue;
        }

        // 1. Clean temporary folders at root level (never music/, archivos/, models/, JSON)
        for temp_name in ["temp_files", "tmp", "cache"] {
            let candidate = root.join(temp_name);
            if candidate.exists() && candidate.is_dir() {
                remove_contents_safely(&candidate, &mut res);
            }
        }

        // 2. Clean transient WebView2 caches inside EBWebView
        let webview_dir = root.join("EBWebView");
        if webview_dir.exists() && webview_dir.is_dir() {
            clean_webview_caches_recursive(&webview_dir, &mut res);
        }
    }

    res
}

fn collect_app_roots(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(p) = app.path().app_data_dir() {
        roots.push(p);
    }
    if let Ok(p) = app.path().app_local_data_dir() {
        roots.push(p);
    }
    if let Ok(p) = app.path().app_cache_dir() {
        roots.push(p);
    }
    roots
}

#[tauri::command]
pub async fn inspect_storage_usage(app: tauri::AppHandle) -> Result<StorageAuditReport, String> {
    let roots = collect_app_roots(&app);
    tauri::async_runtime::spawn_blocking(move || inspect_roots(&roots))
        .await
        .map_err(|e| format!("Error al inspeccionar almacenamiento: {}", e))
}

#[tauri::command]
pub async fn clean_app_storage(app: tauri::AppHandle) -> Result<CleanStorageResult, String> {
    let roots = collect_app_roots(&app);
    tauri::async_runtime::spawn_blocking(move || clean_roots(&roots))
        .await
        .map_err(|e| format!("Error al limpiar caché: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_root(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("west_storage_audit_{}_{}", tag, nanos));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn inspects_and_cleans_only_transient_caches() {
        let root = make_temp_root("safe_clean");
        // User data (must NEVER be deleted)
        fs::write(root.join("owa_studio_data.json"), vec![b'a'; 1200]).unwrap();
        fs::create_dir_all(root.join("music")).unwrap();
        fs::write(root.join("music").join("song.mp3"), vec![b'b'; 5000]).unwrap();
        fs::create_dir_all(root.join("archivos")).unwrap();
        fs::write(root.join("archivos").join("notes.pdf"), vec![b'c'; 2000]).unwrap();
        fs::create_dir_all(root.join("EBWebView").join("Default").join("IndexedDB")).unwrap();
        fs::write(
            root.join("EBWebView").join("Default").join("IndexedDB").join("db.ldb"),
            vec![b'd'; 3000],
        )
        .unwrap();

        // Cleanable transient files
        fs::create_dir_all(root.join("temp_files")).unwrap();
        fs::write(root.join("temp_files").join("tmp1.bin"), vec![b'e'; 4000]).unwrap();
        fs::create_dir_all(root.join("EBWebView").join("Default").join("Cache")).unwrap();
        fs::write(
            root.join("EBWebView").join("Default").join("Cache").join("f_00001"),
            vec![b'f'; 6000],
        )
        .unwrap();

        let before = inspect_roots(&[root.clone()]);
        assert_eq!(before.total_bytes, 1200 + 5000 + 2000 + 3000 + 4000 + 6000);
        assert_eq!(before.cleanable_bytes, 4000 + 6000);

        let cleaned = clean_roots(&[root.clone()]);
        assert_eq!(cleaned.freed_bytes, 10000);
        assert_eq!(cleaned.removed_files, 2);

        // User data strictly intact
        assert!(root.join("owa_studio_data.json").exists());
        assert!(root.join("music").join("song.mp3").exists());
        assert!(root.join("archivos").join("notes.pdf").exists());
        assert!(root
            .join("EBWebView")
            .join("Default")
            .join("IndexedDB")
            .join("db.ldb")
            .exists());

        let after = inspect_roots(&[root.clone()]);
        assert_eq!(after.cleanable_bytes, 0);
        assert_eq!(after.total_bytes, 1200 + 5000 + 2000 + 3000);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn clean_roots_never_deletes_schedule_or_user_data() {
        let root = make_temp_root("preserve_schedules");
        fs::write(root.join("owa_studio_data.json"), vec![b's'; 900]).unwrap();
        fs::create_dir_all(root.join("archivos")).unwrap();
        fs::write(root.join("archivos").join("horario.png"), vec![b'h'; 2400]).unwrap();
        fs::create_dir_all(root.join("EBWebView").join("Default").join("IndexedDB")).unwrap();
        fs::write(
            root.join("EBWebView")
                .join("Default")
                .join("IndexedDB")
                .join("schedule.ldb"),
            vec![b'i'; 1500],
        )
        .unwrap();
        fs::create_dir_all(root.join("EBWebView").join("Default").join("Local Storage").join("leveldb")).unwrap();
        fs::write(
            root.join("EBWebView")
                .join("Default")
                .join("Local Storage")
                .join("leveldb")
                .join("0001.ldb"),
            vec![b'l'; 1800],
        )
        .unwrap();

        fs::create_dir_all(root.join("temp_files")).unwrap();
        fs::write(root.join("temp_files").join("tmp.bin"), vec![b't'; 512]).unwrap();
        fs::create_dir_all(root.join("EBWebView").join("Default").join("Cache")).unwrap();
        fs::write(
            root.join("EBWebView").join("Default").join("Cache").join("x.bin"),
            vec![b'c'; 1024],
        )
        .unwrap();

        let cleaned = clean_roots(&[root.clone()]);
        assert_eq!(cleaned.freed_bytes, 1536);
        assert_eq!(cleaned.removed_files, 2);
        assert!(root.join("owa_studio_data.json").exists());
        assert!(root.join("archivos").join("horario.png").exists());
        assert!(root
            .join("EBWebView")
            .join("Default")
            .join("IndexedDB")
            .join("schedule.ldb")
            .exists());
        assert!(root
            .join("EBWebView")
            .join("Default")
            .join("Local Storage")
            .join("leveldb")
            .join("0001.ldb")
            .exists());

        let _ = fs::remove_dir_all(&root);
    }
}
