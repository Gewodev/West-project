//! Automatic, zero-disk-cost migration of user data from legacy `com.owa.studio`
//! (APHEKA / POHU / OWA Studio) and `Downloads/OWA Music` into `com.west.studio`
//! and `Downloads/West Music`.
//!
//! Runs synchronously at startup *before* WebView2 initializes so `EBWebView`
//! (all localStorage, custom phrases, IndexedDB, OwaMusicDB, voice clips,
//! schedule profiles, notes, tasks and settings) moves cleanly without file-lock
//! contention and without duplicating hundreds of megabytes on low-space drives.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub const LEGACY_IDENTIFIER: &str = "com.owa.studio";
pub const CURRENT_IDENTIFIER: &str = "com.west.studio";
const PREV_MARKER_FILE: &str = ".west-migration-v2.json";
const MARKER_FILE: &str = ".west-migration-v3.json";
const MUSIC_MARKER_FILE: &str = ".west-music-migration-v2.json";

/// Pure transient browser cache directories inside `EBWebView` that regenerate
/// automatically and do not hold any user state.
const SKIP_CACHE_DIRS: &[&str] = &[
    "cache",
    "code cache",
    "gpucache",
    "grshadercache",
    "dawngraphitecache",
    "dawnwebgpucache",
    "graphitedawncache",
    "shadercache",
    "crashpad",
    "cachestorage",
    "service worker",
    "optimization_guide_model_store",
    "component_crx_cache",
    "extensions_crx_cache",
];

/// Transient lock/marker files that must never be moved over destination state.
const SKIP_LOCK_FILES: &[&str] = &[
    "lock",
    "lockfile",
    "singletonlock",
    "singletoncookie",
    "singletonsocket",
    "apheka-installed.txt",
    "west-installed.txt",
    "west-installed-path.txt",
];

#[derive(Debug, Default, PartialEq, Eq)]
pub struct CopyReport {
    pub moved_files: usize,
    pub reclaimed_duplicates: usize,
    pub skipped_existing: usize,
    pub failed_files: usize,
}

fn should_skip_dir(name: &str, inside_webview: bool) -> bool {
    if !inside_webview {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    SKIP_CACHE_DIRS.iter().any(|s| *s == lower)
}

fn should_skip_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if SKIP_LOCK_FILES.iter().any(|s| *s == lower) {
        return true;
    }
    lower.ends_with(".lock")
        || lower.ends_with(".tmp")
        || lower.ends_with(".part")
        || lower.ends_with(".west-mig.tmp")
}

fn cleanup_stale_tmp_files(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if ft.is_dir() {
            cleanup_stale_tmp_files(&path);
        } else if ft.is_file() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if name.ends_with(".west-mig.tmp") {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

fn strip_webview_locks_and_caches(webview_dir: &Path) {
    let Ok(entries) = fs::read_dir(webview_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ft.is_dir() {
            if should_skip_dir(&name, true) {
                let _ = fs::remove_dir_all(&path);
            } else {
                strip_webview_locks_and_caches(&path);
            }
        } else if ft.is_file() {
            let lower = name.to_ascii_lowercase();
            if lower == "lock"
                || lower == "lockfile"
                || lower == "singletonlock"
                || lower == "singletoncookie"
                || lower == "singletonsocket"
                || lower.ends_with(".lock")
            {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

/// Moves `src` to `dst` using instant zero-byte-cost `fs::rename` on the same
/// volume, falling back to atomic copy + delete only on cross-volume moves.
fn move_file_zero_copy(src: &Path, dst: &Path) -> std::io::Result<()> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    if dst.exists() {
        let _ = fs::remove_file(dst);
    }
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    // Cross-device fallback (EXDEV): copy atomically then remove source.
    let tmp_name = format!(
        ".{}.west-mig.tmp",
        dst.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
    );
    let tmp_path = dst.with_file_name(tmp_name);
    let _ = fs::remove_file(&tmp_path);
    fs::copy(src, &tmp_path)?;
    if dst.exists() {
        let _ = fs::remove_file(dst);
    }
    if let Err(err) = fs::rename(&tmp_path, dst) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    let _ = fs::remove_file(src);
    Ok(())
}

fn should_replace_dst(src: &Path, dst: &Path, force_largest_json: bool) -> (bool, bool) {
    let Ok(s_meta) = fs::metadata(src) else {
        return (false, false);
    };
    let Ok(d_meta) = fs::metadata(dst) else {
        return (true, false);
    };
    let s_len = s_meta.len();
    let d_len = d_meta.len();
    let s_time = s_meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
    let d_time = d_meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);

    // Replace corrupted 0-byte destination files (e.g. failed disk-full copy)
    if d_len == 0 && s_len > 0 {
        return (true, false);
    }
    // Never replace a non-empty destination with an empty source
    if s_len == 0 && d_len > 0 {
        return (false, true);
    }
    // For critical snapshot JSON, prefer the strictly newer or strictly larger valid file
    if force_largest_json && s_len > d_len && s_time >= d_time {
        return (true, false);
    }
    // If source is strictly newer, replace destination
    if s_time > d_time {
        return (true, false);
    }
    // Destination is already valid, non-empty, and equal-or-newer -> safe to reclaim duplicate source
    let can_reclaim = d_len > 0 && (d_len == s_len || d_time >= s_time);
    (false, can_reclaim)
}

fn move_tree_recursive(
    src_dir: &Path,
    dst_dir: &Path,
    inside_webview: bool,
    report: &mut CopyReport,
) {
    let Ok(entries) = fs::read_dir(src_dir) else {
        return;
    };
    if fs::create_dir_all(dst_dir).is_err() {
        return;
    }

    // Collect and prioritize `owa_studio_data.json` so workspace data always moves first.
    let mut items: Vec<_> = entries.flatten().collect();
    items.sort_by_key(|e| {
        let n = e.file_name().to_string_lossy().to_ascii_lowercase();
        if n == "owa_studio_data.json" {
            0u8
        } else if n == "west-prefs" {
            1u8
        } else {
            2u8
        }
    });

    for entry in items {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        let name_os = entry.file_name();
        let name = name_os.to_string_lossy();
        let src_path = entry.path();
        let dst_path = dst_dir.join(&name_os);

        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            let next_webview = inside_webview || name.eq_ignore_ascii_case("EBWebView");
            if should_skip_dir(&name, next_webview) {
                let _ = fs::remove_dir_all(&src_path);
                continue;
            }
            // Fast path: if subdirectory does not exist in destination, move the whole subtree in 1ms (0 extra bytes!)
            if !dst_path.exists() {
                if fs::rename(&src_path, &dst_path).is_ok() {
                    if next_webview {
                        strip_webview_locks_and_caches(&dst_path);
                    }
                    report.moved_files += 1;
                    continue;
                }
            }
            move_tree_recursive(&src_path, &dst_path, next_webview, report);
            let _ = fs::remove_dir(&src_path);
        } else if file_type.is_file() {
            if should_skip_file(&name) {
                continue;
            }
            if dst_path.exists() {
                let is_snapshot = name.eq_ignore_ascii_case("owa_studio_data.json");
                let (replace, can_reclaim) = should_replace_dst(&src_path, &dst_path, is_snapshot);
                if replace {
                    match move_file_zero_copy(&src_path, &dst_path) {
                        Ok(()) => report.moved_files += 1,
                        Err(_) => report.failed_files += 1,
                    }
                } else {
                    if can_reclaim && fs::remove_file(&src_path).is_ok() {
                        report.reclaimed_duplicates += 1;
                    } else {
                        report.skipped_existing += 1;
                    }
                }
            } else {
                match move_file_zero_copy(&src_path, &dst_path) {
                    Ok(()) => report.moved_files += 1,
                    Err(_) => report.failed_files += 1,
                }
            }
        }
    }
}

fn write_marker(dir: &Path, marker_name: &str, source_label: &str, report: &CopyReport) {
    let _ = fs::create_dir_all(dir);
    let path = dir.join(marker_name);
    let payload = format!(
        "{{\"from\":\"{}\",\"to\":\"{}\",\"moved\":{},\"reclaimed\":{},\"skipped\":{},\"failed\":{}}}\n",
        source_label,
        CURRENT_IDENTIFIER,
        report.moved_files,
        report.reclaimed_duplicates,
        report.skipped_existing,
        report.failed_files
    );
    let tmp = dir.join(format!("{marker_name}.tmp"));
    if fs::write(&tmp, payload).is_ok() {
        let _ = fs::rename(&tmp, &path);
    }
}

/// Recursively removes only transient lock/marker files and empty directories
/// from a migrated legacy folder. Never deletes real user data files.
fn prune_transient_and_empty(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    let mut all_empty = true;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            all_empty = false;
            continue;
        };
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ft.is_dir() {
            if should_skip_dir(&name, true) {
                if fs::remove_dir_all(&path).is_err() {
                    all_empty = false;
                }
            } else if !prune_transient_and_empty(&path) {
                all_empty = false;
            }
        } else if ft.is_file() {
            if should_skip_file(&name) || name.eq_ignore_ascii_case("west-migration-v2.json") || name.eq_ignore_ascii_case(".west-migration-v2.json") {
                if fs::remove_file(&path).is_err() {
                    all_empty = false;
                }
            } else {
                all_empty = false;
            }
        } else {
            all_empty = false;
        }
    }
    if all_empty {
        fs::remove_dir(dir).is_ok()
    } else {
        false
    }
}

/// Migrates a single root directory (`src` -> `dst`) using zero-disk-cost atomic
/// move/rename whenever possible. Safely recovers partial prior migrations without
/// duplicating data on low-space drives.
pub fn migrate_directory(
    src: &Path,
    dst: &Path,
    marker_name: &str,
    source_label: &str,
    swap_partial_webview: bool,
) -> CopyReport {
    let mut report = CopyReport::default();
    if dst.is_dir() {
        cleanup_stale_tmp_files(dst);
    }
    if !src.is_dir() {
        return report;
    }
    if dst.join(marker_name).is_file() {
        return report;
    }

    let had_prev_marker = dst.join(PREV_MARKER_FILE).is_file();

    // Fast path: destination directory does not exist yet -> instant zero-byte atomic rename!
    if !dst.exists() {
        if let Some(parent) = dst.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if fs::rename(src, dst).is_ok() {
            let webview = dst.join("EBWebView");
            if webview.is_dir() {
                strip_webview_locks_and_caches(&webview);
            }
            report.moved_files += 1;
            write_marker(dst, marker_name, source_label, &report);
            return report;
        }
    }

    // Recovery path for WebView2 (`EBWebView`):
    // Only swap when NO prior v2 migration marker exists (so we never clobber an active migrated profile).
    if swap_partial_webview && !had_prev_marker {
        let src_wv = src.join("EBWebView");
        let dst_wv = dst.join("EBWebView");
        if src_wv.is_dir() {
            if dst_wv.is_dir() {
                let _ = fs::remove_dir_all(&dst_wv);
            }
            if !dst_wv.exists() && fs::rename(&src_wv, &dst_wv).is_ok() {
                strip_webview_locks_and_caches(&dst_wv);
                report.moved_files += 1;
            }
        }
    }

    move_tree_recursive(src, dst, false, &mut report);
    if report.failed_files == 0 {
        let _ = prune_transient_and_empty(src);
        write_marker(dst, marker_name, source_label, &report);
    }
    report
}

/// Runs full startup migration across Roaming AppData, Local AppData (including
/// WebView2 `EBWebView`), and `Downloads/OWA Music` -> `Downloads/West Music`.
/// Never panics and uses zero-disk-cost atomic moves on the same volume.
pub fn ensure_migrated() {
    // 1. Roaming AppData (%APPDATA%\com.owa.studio -> %APPDATA%\com.west.studio)
    if let Some(roaming) = dirs::data_dir() {
        let src = roaming.join(LEGACY_IDENTIFIER);
        let dst = roaming.join(CURRENT_IDENTIFIER);
        let _ = migrate_directory(&src, &dst, MARKER_FILE, LEGACY_IDENTIFIER, false);
    }

    // 2. Local AppData (%LOCALAPPDATA%\com.owa.studio -> %LOCALAPPDATA%\com.west.studio)
    //    Includes EBWebView (localStorage, custom phrases, IndexedDB, OwaMusicDB) + backgrounds.
    if let Some(local) = dirs::data_local_dir() {
        let src = local.join(LEGACY_IDENTIFIER);
        let dst = local.join(CURRENT_IDENTIFIER);
        let _ = migrate_directory(&src, &dst, MARKER_FILE, LEGACY_IDENTIFIER, true);
    }

    // 3. Legacy music download folders -> Downloads/West Music (zero-disk-cost move)
    if let Some(downloads) = dirs::download_dir() {
        let dst_music = downloads.join("West Music");
        if !dst_music.join(MUSIC_MARKER_FILE).is_file() {
            let mut combined = CopyReport::default();
            let mut found_any = false;
            for legacy_name in ["OWA Music", "APHEKA Music", "POHU Music"] {
                let src_music = downloads.join(legacy_name);
                if src_music.is_dir() {
                    found_any = true;
                    if !dst_music.exists() && fs::rename(&src_music, &dst_music).is_ok() {
                        combined.moved_files += 1;
                    } else {
                        move_tree_recursive(&src_music, &dst_music, false, &mut combined);
                        let _ = fs::remove_dir(&src_music);
                    }
                }
            }
            if found_any && combined.failed_files == 0 {
                write_marker(&dst_music, MUSIC_MARKER_FILE, "OWA Music", &combined);
            }
        }
    }
}

/// Helper for commands that read files from the new data directory with a
/// read-only fallback to the legacy `com.owa.studio` directory.
pub fn resolve_data_file(base: Option<PathBuf>, filename: &str) -> Option<PathBuf> {
    let base = base?;
    let current = base.join(CURRENT_IDENTIFIER).join(filename);
    if current.is_file() {
        return Some(current);
    }
    let legacy = base.join(LEGACY_IDENTIFIER).join(filename);
    if legacy.is_file() {
        return Some(legacy);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fast_atomic_rename_when_destination_does_not_exist() {
        let root = std::env::temp_dir().join(format!("west-mig-fast-{}", uuid::Uuid::new_v4()));
        let src = root.join(LEGACY_IDENTIFIER);
        let dst = root.join(CURRENT_IDENTIFIER);

        fs::create_dir_all(src.join("EBWebView").join("Default").join("Local Storage")).unwrap();
        fs::create_dir_all(src.join("EBWebView").join("Default").join("Cache")).unwrap();
        fs::write(src.join("owa_studio_data.json"), r#"{"notes":[1,2,3]}"#).unwrap();
        fs::write(src.join("EBWebView").join("Default").join("Local Storage").join("000003.log"), "phrase=custom").unwrap();
        fs::write(src.join("EBWebView").join("Default").join("Local Storage").join("LOCK"), "lock").unwrap();
        fs::write(src.join("EBWebView").join("Default").join("Cache").join("f_001"), "cache").unwrap();

        let report = migrate_directory(&src, &dst, MARKER_FILE, LEGACY_IDENTIFIER, true);
        assert_eq!(report.failed_files, 0);
        assert!(dst.join("owa_studio_data.json").is_file());
        assert!(dst.join("EBWebView").join("Default").join("Local Storage").join("000003.log").is_file());
        assert!(!dst.join("EBWebView").join("Default").join("Local Storage").join("LOCK").exists());
        assert!(!dst.join("EBWebView").join("Default").join("Cache").exists());
        assert!(dst.join(MARKER_FILE).is_file());
        assert!(!src.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn recovers_partial_destination_replaces_zero_byte_and_reclaims_duplicates() {
        let root = std::env::temp_dir().join(format!("west-mig-rec-{}", uuid::Uuid::new_v4()));
        let src = root.join(LEGACY_IDENTIFIER);
        let dst = root.join(CURRENT_IDENTIFIER);

        // Source has intact snapshot, logo, music track, and intact EBWebView
        fs::create_dir_all(src.join("music")).unwrap();
        fs::create_dir_all(src.join("EBWebView").join("Default").join("Local Storage")).unwrap();
        fs::write(src.join("owa_studio_data.json"), r#"{"courses":[{"id":"c1"}]}"#).unwrap();
        fs::write(src.join("west-logo.png"), "PNG_REAL_BYTES").unwrap();
        fs::write(src.join("music").join("song1.mp3"), "AUDIO_BYTES").unwrap();
        fs::write(src.join("music").join("song2.mp3"), "AUDIO_BYTES_2").unwrap();
        fs::write(src.join("EBWebView").join("Default").join("Local Storage").join("000005.log"), "INTACT").unwrap();

        // Partial destination (simulates previous disk-full failure): missing snapshot, 0-byte logo, 1 duplicate song, partial EBWebView
        fs::create_dir_all(dst.join("music")).unwrap();
        fs::create_dir_all(dst.join("EBWebView").join("Default")).unwrap();
        fs::write(dst.join("west-logo.png"), "").unwrap();
        fs::write(dst.join("music").join("song1.mp3"), "AUDIO_BYTES").unwrap();
        fs::write(dst.join("EBWebView").join("Default").join("corrupt.tmp"), "broken").unwrap();

        let report = migrate_directory(&src, &dst, MARKER_FILE, LEGACY_IDENTIFIER, true);
        assert_eq!(report.failed_files, 0);
        assert_eq!(
            fs::read_to_string(dst.join("owa_studio_data.json")).unwrap(),
            r#"{"courses":[{"id":"c1"}]}"#
        );
        assert_eq!(fs::read_to_string(dst.join("west-logo.png")).unwrap(), "PNG_REAL_BYTES");
        assert_eq!(fs::read_to_string(dst.join("music").join("song1.mp3")).unwrap(), "AUDIO_BYTES");
        assert_eq!(fs::read_to_string(dst.join("music").join("song2.mp3")).unwrap(), "AUDIO_BYTES_2");
        assert_eq!(
            fs::read_to_string(dst.join("EBWebView").join("Default").join("Local Storage").join("000005.log")).unwrap(),
            "INTACT"
        );
        assert!(!dst.join("EBWebView").join("Default").join("corrupt.tmp").exists());
        assert!(!src.join("music").join("song1.mp3").exists());
        assert!(dst.join(MARKER_FILE).is_file());

        let _ = fs::remove_dir_all(&root);
    }
}
