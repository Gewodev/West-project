use std::path::{Path, PathBuf};
use tauri_plugin_opener::OpenerExt;

/// Validate one argument; never a shell command. External browsers cannot use asset.localhost.
pub fn target(value: &str) -> Result<String, String> {
    if let Ok(url) = tauri::Url::parse(value) {
        if matches!(url.scheme(), "http" | "https") {
            if url.host_str() == Some("asset.localhost") {
                return Err("Una URL interna no puede abrirse fuera de West".into());
            }
            return Ok(url.to_string());
        }
        if url.scheme() == "file" {
            let path = url.to_file_path().map_err(|_| "Ruta de archivo inválida")?;
            return existing_file(path);
        }
    }
    let path = PathBuf::from(value);
    if !path.is_absolute() { return Err("Se requiere una ruta absoluta o un enlace http(s)".into()); }
    existing_file(path)
}

fn existing_file(path: PathBuf) -> Result<String, String> {
    if !path.is_file() { return Err("El archivo ya no existe en la ruta guardada".into()); }
    // Preserve the ordinary Windows path: Chromium and PDF viewers accept it as one argument.
    // canonicalize() can introduce a \\?\ prefix that some viewers interpret as a URL.
    Ok(path.to_string_lossy().into_owned())
}

/// Extensions that Windows runs, or that change the system, when a file is opened.
const RUNS_CODE: &[&str] = &[
    "exe", "com", "bat", "cmd", "scr", "pif", "cpl", "msi", "msp", "mst", "msix", "msixbundle", "appx",
    "appxbundle", "appinstaller", "application", "appref-ms", "gadget", "msc", "msh", "msh1", "msh2",
    "msh1xml", "msh2xml", "mshxml", "ps1", "ps1xml", "ps2", "ps2xml", "psc1", "psc2", "psm1", "psd1",
    "vb", "vbe", "vbs", "js", "jse", "ws", "wsc", "wsf", "wsh", "sct", "hta", "hlp", "chm", "jar",
    "jnlp", "lnk", "url", "website", "scf", "inf", "ins", "isp", "reg", "rgs", "dll", "ocx", "sys",
    "drv", "ade", "adp", "mda", "mde", "mdt", "mdw", "mdz", "ops", "pcd", "prg", "shb", "shs", "u3p",
    "vsmacros", "vsw", "xbap", "xll", "py", "pyc", "pyw", "pyz", "pyzw", "rb", "sh", "ahk", "au3",
    "library-ms", "search-ms", "searchconnector-ms", "settingcontent-ms", "theme", "themepack",
    "deskthemepack", "diagcab", "iso", "img", "vhd", "vhdx", "rdp",
];

/// True when opening the file could run code instead of showing a document.
pub fn runs_code(path: &Path) -> bool {
    // Windows ignores trailing dots and spaces, so `tarea.exe. ` still runs.
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let name = name.trim_end_matches(['.', ' ']);
    // An alternate stream (`nota.txt:otro.exe`) is never a document.
    if name.contains(':') { return true; }
    name.rsplit_once('.').is_some_and(|(_, extension)| RUNS_CODE.contains(&extension.trim()))
}

/// Open a document with its default application. Programs are only shown in their folder.
/// Returns false when the file was shown instead of opened.
#[tauri::command]
pub fn open_document(window: tauri::WebviewWindow, path: String) -> Result<bool, String> {
    if window.label() != "main" { return Err("Solo disponible en la ventana principal.".into()); }
    let asked = PathBuf::from(&path);
    if !asked.is_absolute() { return Err("Se requiere una ruta absoluta.".into()); }
    // Links are followed first: what counts is the file that would really open.
    let real = asked.canonicalize().map_err(|_| "El archivo ya no existe en la ruta guardada")?;
    let opener = window.opener();
    if !real.is_dir() && (runs_code(&asked) || runs_code(&real)) {
        opener.reveal_item_in_dir(&asked).map_err(|e| format!("No se pudo mostrar el archivo: {e}"))?;
        return Ok(false);
    }
    opener.open_path(path, None::<&str>).map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn programs_are_told_apart_from_documents() {
        for name in ["a.exe", "a.EXE", "tarea.pdf.exe", "a.exe.", "a.exe ", "a.exe. .", "a.lnk", "a.hta", "a.ps1", "nota.txt:b.exe", "nota.txt::$DATA", "a.scr"] {
            assert!(runs_code(Path::new(name)), "{name}");
        }
        for name in ["a.pdf", "a.docx", "exe", "exe.pdf", "Cálculo 2.1.pptx", "a.mp3", "a.html", "sin extension", ".exe.txt", "a.zip"] {
            assert!(!runs_code(Path::new(name)), "{name}");
        }
    }
    #[test] fn rejects_internal_urls_and_commands() {
        for value in ["https://asset.localhost/C%3A%5Cdoc.pdf", "javascript:alert(1)", "--new-window", "data:application/pdf;base64,AA", "relative.pdf"] {
            assert!(target(value).is_err(), "{value}");
        }
        assert_eq!(target("https://example.com/doc.pdf?q=1").unwrap(), "https://example.com/doc.pdf?q=1");
    }
    #[test] fn real_pdf_path_is_one_unchanged_argument() {
        let path = std::env::temp_dir().join(format!("West á espacios # {}.pdf", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"%PDF-1.4").unwrap();
        assert_eq!(target(path.to_str().unwrap()).unwrap(), path.to_string_lossy());
        let url = tauri::Url::from_file_path(&path).unwrap();
        assert_eq!(target(url.as_str()).unwrap(), path.to_string_lossy());
        std::fs::remove_file(path).unwrap();
    }
}
