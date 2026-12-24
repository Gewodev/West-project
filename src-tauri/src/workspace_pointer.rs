use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

static TIMER_CLOSE_RECOVERY: AtomicBool = AtomicBool::new(false);

/// Destruction can reset WebView2's cursor after the first focus notification.
/// Two deferred passes cover that teardown, without polling or activating another app.
pub fn recover_after_timer_close(app: &tauri::AppHandle) {
    if TIMER_CLOSE_RECOVERY.swap(true, Ordering::AcqRel) { return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for delay in [80, 240] {
            tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
            // A reopened timer owns the next focus cycle; an old close must not
            // refocus its parent or change its cursor after recreation.
            if app.get_webview_window("floating-timer").is_some() { continue; }
            if let Some(main) = app.get_webview_window("main") {
                if main.is_visible().unwrap_or(false) && main.is_focused().unwrap_or(false) {
                    // Focus the content, not the top-level window: never raise the app.
                    let webview: &tauri::Webview = main.as_ref();
                    let _ = webview.set_focus();
                    let _ = restore_workspace_pointer(main);
                }
            }
        }
        TIMER_CLOSE_RECOVERY.store(false, Ordering::Release);
    });
}

/// Recover the native pointer only in our focused workspace, never move it or change system settings.
#[tauri::command]
pub fn restore_workspace_pointer(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" || !window.is_focused().unwrap_or(false) { return Ok(()); }
    window.set_cursor_grab(false).map_err(|e| e.to_string())?;
    window.set_cursor_visible(true).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        let handle = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
        window.run_on_main_thread(move || unsafe {
            use windows_sys::Win32::UI::WindowsAndMessaging::*;
            let hwnd = handle as *mut core::ffi::c_void;
            if GetForegroundWindow() != hwnd { return; }
            let mut info: CURSORINFO = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<CURSORINFO>() as u32;
            // CURSOR_SUPPRESSED is a touch/pen interaction. Do not interfere with it.
            if GetCursorInfo(&mut info) == 0 || info.flags & CURSOR_SUPPRESSED != 0 { return; }
            let under_pointer = WindowFromPoint(info.ptScreenPos);
            if under_pointer != hwnd && IsChild(hwnd, under_pointer) == 0 { return; }
            // Ask the actual child under the pointer to refresh its cursor. Windows can
            // report SHOWING while a destroyed transparent surface leaves it undrawn.
            // WM_SETCURSOR preserves the child's text/link cursor, without moving input.
            PostMessageW(under_pointer, WM_SETCURSOR, under_pointer as usize,
                ((WM_MOUSEMOVE << 16) | HTCLIENT as u32) as isize);
            if info.flags != 0 { return; }
            SetCursor(LoadCursorW(std::ptr::null_mut(), IDC_ARROW));
            if GetCursorInfo(&mut info) == 0 || info.flags != 0 { return; }
            // WebView2 may leave ShowCursor's display counter negative after a media transition.
            // Bound recovery; no ongoing polling, pointer warping or global preference change.
            for _ in 0..8 { if ShowCursor(1) >= 0 { break; } }
        }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Lightweight pointer repaint for the fullscreen presentation.
///
/// Some drivers keep the drawn Windows cursor frozen while the pointer keeps
/// moving. Asking the child under the pointer to set its cursor again redraws it
/// at the current position, without moving the pointer, without touching global
/// settings and without activating another application. The child is also
/// invalidated once, which reproduces the recomposition that a separate native
/// window used to cause by accident.
#[tauri::command]
pub fn refresh_workspace_cursor(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { return Ok(()); }
    #[cfg(windows)]
    {
        let handle = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
        window.run_on_main_thread(move || unsafe {
            use windows_sys::Win32::Foundation::{POINT, RECT};
            use windows_sys::Win32::Graphics::Gdi::{
                RedrawWindow, ScreenToClient, RDW_INVALIDATE, RDW_NOERASE, RDW_UPDATENOW,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::*;
            let hwnd = handle as *mut core::ffi::c_void;
            if GetForegroundWindow() != hwnd { return; }
            let mut info: CURSORINFO = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<CURSORINFO>() as u32;
            // CURSOR_SUPPRESSED is a touch/pen interaction. Do not interfere with it.
            if GetCursorInfo(&mut info) == 0 || info.flags & CURSOR_SUPPRESSED != 0 { return; }
            let under_pointer = WindowFromPoint(info.ptScreenPos);
            if under_pointer != hwnd && IsChild(hwnd, under_pointer) == 0 { return; }
            PostMessageW(under_pointer, WM_SETCURSOR, under_pointer as usize,
                ((WM_MOUSEMOVE << 16) | HTCLIENT as u32) as isize);
            // Repaint only a compact cursor region under the pointer: avoids
            // invalidating the entire WebView surface while refreshing the cursor.
            let mut pt = POINT { x: info.ptScreenPos.x, y: info.ptScreenPos.y };
            let cursor_rect: RECT;
            let rect_ptr = if ScreenToClient(under_pointer, &mut pt) != 0 {
                cursor_rect = RECT {
                    left: pt.x.saturating_sub(32),
                    top: pt.y.saturating_sub(32),
                    right: pt.x.saturating_add(32),
                    bottom: pt.y.saturating_add(32),
                };
                &cursor_rect as *const RECT
            } else {
                std::ptr::null()
            };
            RedrawWindow(under_pointer, rect_ptr, std::ptr::null_mut(),
                RDW_INVALIDATE | RDW_UPDATENOW | RDW_NOERASE);
            // Only a hidden cursor needs the display counter repaired. The counter is
            // balanced afterwards so a repeated refresh cannot keep it positive.
            if info.flags != 0 {
                for _ in 0..8 { if ShowCursor(1) >= 0 { break; } }
                for _ in 0..8 { if ShowCursor(-1) <= 0 { break; } }
            }
        }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(windows)]
#[derive(Clone, Copy)]
struct SavedFullscreenWindow {
    style: isize,
    ex_style: isize,
    left: i32,
    top: i32,
    width: i32,
    height: i32,
    was_maximized: bool,
    placement: Option<windows_sys::Win32::UI::WindowsAndMessaging::WINDOWPLACEMENT>,
}

#[cfg(windows)]
static FULLSCREEN_SAVED: std::sync::Mutex<Option<SavedFullscreenWindow>> = std::sync::Mutex::new(None);
static WORKSPACE_FULLSCREEN_ACTIVE: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
pub(crate) fn workspace_fullscreen_active() -> bool {
    WORKSPACE_FULLSCREEN_ACTIVE.load(Ordering::Acquire)
}

/// Read true workspace fullscreen state (covers frameless Win32 monitor-wide fullscreen).
#[tauri::command]
pub fn get_workspace_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return window.is_fullscreen().map_err(|e| e.to_string());
    }
    #[cfg(windows)]
    {
        if workspace_fullscreen_active() {
            return Ok(true);
        }
    }
    window.is_fullscreen().map_err(|e| e.to_string())
}

#[cfg(windows)]
fn sync_webview_client_bounds(window: &tauri::WebviewWindow, width: i32, height: i32) {
    if width <= 0 || height <= 0 {
        return;
    }
    let _ = window.with_webview(move |wv| unsafe {
        let ctrl = wv.controller();
        let _ = ctrl.SetBounds(windows::Win32::Foundation::RECT {
            left: 0,
            top: 0,
            right: width,
            bottom: height,
        });
        let _ = ctrl.NotifyParentWindowPositionChanged();
    });
}

#[cfg(windows)]
pub(crate) fn sync_main_webview_bounds(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let mut cr: RECT = unsafe { std::mem::zeroed() };
    if unsafe { GetClientRect(hwnd.0 as *mut core::ffi::c_void, &mut cr) } != 0 {
        sync_webview_client_bounds(window, cr.right - cr.left, cr.bottom - cr.top);
    }
}

/// True monitor-wide fullscreen for frameless Windows windows (covers the taskbar via rcMonitor).
#[tauri::command]
pub fn set_workspace_fullscreen(window: tauri::WebviewWindow, active: bool) -> Result<bool, String> {
    if window.label() != "main" {
        window.set_fullscreen(active).map_err(|e| e.to_string())?;
        return Ok(active);
    }
    #[cfg(windows)]
    {
        // West Privado arranca en la pantalla completa de Windows, que esta función
        // no guardó: sin salir de ella, "Restaurar" no hacía nada.
        if !workspace_fullscreen_active() && window.is_fullscreen().unwrap_or(false) {
            if !active { window.set_fullscreen(false).map_err(|e| e.to_string())?; }
            return Ok(active);
        }
        let handle = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
        let win_sync = window.clone();
        let (tx, rx) = std::sync::mpsc::channel::<Result<bool, String>>();
        window.run_on_main_thread(move || unsafe {
            use windows_sys::Win32::Foundation::RECT;
            use windows_sys::Win32::Graphics::Gdi::{
                GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetClientRect, GetWindowLongPtrW, GetWindowPlacement, GetWindowRect, IsZoomed,
                SetWindowLongPtrW, SetWindowPlacement, SetWindowPos, ShowWindow, GWL_EXSTYLE,
                GWL_STYLE, HWND_TOP, SWP_FRAMECHANGED, SWP_NOOWNERZORDER, SWP_SHOWWINDOW,
                SW_RESTORE, SW_SHOWMAXIMIZED, WINDOWPLACEMENT, WS_CAPTION, WS_EX_CLIENTEDGE,
                WS_EX_DLGMODALFRAME, WS_EX_STATICEDGE, WS_MAXIMIZE, WS_MAXIMIZEBOX,
                WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME, WS_VISIBLE,
            };

            let hwnd = handle as *mut core::ffi::c_void;
            if active {
                let mut guard = match FULLSCREEN_SAVED.lock() {
                    Ok(g) => g,
                    Err(_) => {
                        let _ = tx.send(Err("No se pudo acceder al estado de pantalla completa.".into()));
                        return;
                    }
                };
                if guard.is_none() {
                    let was_maximized = IsZoomed(hwnd) != 0;
                    let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
                    let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                    let mut wp: WINDOWPLACEMENT = std::mem::zeroed();
                    wp.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
                    let placement = (GetWindowPlacement(hwnd, &mut wp) != 0).then_some(wp);
                    let mut rect: RECT = std::mem::zeroed();
                    if GetWindowRect(hwnd, &mut rect) == 0 {
                        let _ = tx.send(Err("No se pudo guardar la posición de la ventana.".into()));
                        return;
                    }
                    *guard = Some(SavedFullscreenWindow {
                        style,
                        ex_style,
                        left: rect.left,
                        top: rect.top,
                        width: rect.right - rect.left,
                        height: rect.bottom - rect.top,
                        was_maximized,
                        placement,
                    });
                }
                let saved = guard.unwrap();
                drop(guard);

                let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                let mut mi: MONITORINFO = std::mem::zeroed();
                mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
                if GetMonitorInfoW(monitor, &mut mi) == 0 {
                    let _ = tx.send(Err("No se pudo obtener el monitor activo.".into()));
                    return;
                }
                let rc = mi.rcMonitor;

                // Clear WS_MAXIMIZE so Windows does not clamp the frameless window to rcWork (above taskbar).
                if IsZoomed(hwnd) != 0 {
                    ShowWindow(hwnd, SW_RESTORE);
                }

                let strip_style = (WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_MAXIMIZE) as isize;
                let fs_style = (saved.style & !strip_style) | ((WS_POPUP | WS_VISIBLE) as isize);
                let strip_ex = (WS_EX_DLGMODALFRAME | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE) as isize;
                let fs_ex = saved.ex_style & !strip_ex;
                let full_w = rc.right - rc.left;
                let full_h = rc.bottom - rc.top;

                WORKSPACE_FULLSCREEN_ACTIVE.store(true, Ordering::Release);
                SetWindowLongPtrW(hwnd, GWL_STYLE, fs_style);
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, fs_ex);
                SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    rc.left,
                    rc.top,
                    full_w,
                    full_h,
                    SWP_FRAMECHANGED | SWP_NOOWNERZORDER | SWP_SHOWWINDOW,
                );
                sync_webview_client_bounds(&win_sync, full_w, full_h);
                let _ = tx.send(Ok(true));
            } else {
                let saved = FULLSCREEN_SAVED.lock().ok().and_then(|mut g| g.take());
                WORKSPACE_FULLSCREEN_ACTIVE.store(false, Ordering::Release);
                if let Some(s) = saved {
                    let restore_style = s.style & !(WS_MAXIMIZE as isize);
                    SetWindowLongPtrW(hwnd, GWL_STYLE, restore_style);
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, s.ex_style);
                    // A docked window uses its actual screen rectangle. The native
                    // placement of a maximized window also keeps its restored size.
                    let restored_maximized = s.was_maximized
                        && s.placement.is_some_and(|placement| SetWindowPlacement(hwnd, &placement) != 0);
                    if !restored_maximized {
                        SetWindowPos(
                            hwnd,
                            HWND_TOP,
                            s.left,
                            s.top,
                            s.width,
                            s.height,
                            SWP_FRAMECHANGED | SWP_NOOWNERZORDER | SWP_SHOWWINDOW,
                        );
                        if s.was_maximized {
                            ShowWindow(hwnd, SW_SHOWMAXIMIZED);
                        }
                    } else {
                        SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOOWNERZORDER |
                            windows_sys::Win32::UI::WindowsAndMessaging::SWP_NOMOVE | windows_sys::Win32::UI::WindowsAndMessaging::SWP_NOSIZE);
                    }
                    let mut cr: RECT = std::mem::zeroed();
                    if GetClientRect(hwnd, &mut cr) != 0 {
                        sync_webview_client_bounds(&win_sync, cr.right - cr.left, cr.bottom - cr.top);
                    }
                }
                let _ = tx.send(Ok(false));
            }
        }).map_err(|e| e.to_string())?;
        let res = rx.recv().map_err(|e| e.to_string())?;
        if let Ok(is_fs) = res {
            let win_deferred = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(65));
                if workspace_fullscreen_active() != is_fs {
                    return;
                }
                let win_apply = win_deferred.clone();
                let _ = win_deferred.run_on_main_thread(move || {
                    if workspace_fullscreen_active() != is_fs {
                        return;
                    }
                    sync_main_webview_bounds(&win_apply);
                });
            });
        }
        return res;
    }
    #[cfg(not(windows))]
    {
        window.set_fullscreen(active).map_err(|e| e.to_string())?;
        WORKSPACE_FULLSCREEN_ACTIVE.store(active, Ordering::Release);
        Ok(active)
    }
}

