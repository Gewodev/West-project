use std::sync::Mutex;
use tauri::{Manager, PhysicalPosition, WebviewWindow};

#[cfg(windows)]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: *mut core::ffi::c_void,
        dwattribute: u32,
        pvattribute: *const core::ffi::c_void,
        cbattribute: u32,
    ) -> i32;
}

#[cfg(windows)]
fn fit_native_surface(timer: &WebviewWindow) {
    let Ok(handle) = timer.hwnd() else { return; };
    let Ok(size) = timer.outer_size() else { return; };
    let radius = (12.0 * timer.scale_factor().unwrap_or(1.0)).round() as i32;
    let hwnd = handle.0 as usize;
    let _ = timer.run_on_main_thread(move || unsafe {
        use windows_sys::Win32::{Graphics::Gdi::*, UI::WindowsAndMessaging::*};
        let hwnd = hwnd as *mut core::ffi::c_void;
        if IsWindow(hwnd) == 0 {
            return;
        }
        // Tao keeps caption styles on some Windows configurations while masking
        // the non-client area. Remove those styles for this tool window only.
        let frame = (WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX) as isize;
        let edges = (WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_DLGMODALFRAME | WS_EX_STATICEDGE) as isize;
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let extended = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if style & frame != 0 || extended & edges != 0 {
            SetWindowLongPtrW(hwnd, GWL_STYLE, style & !frame);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, extended & !edges);
            SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 0, 0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }
        // The small frameless window has no native frame for DWM to round.
        // Use one physical clip so the webview cannot show through the corners.
        const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
        let pref: u32 = 1;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&pref as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        let region = CreateRoundRectRgn(
            0, 0, size.width as i32 + 1, size.height as i32 + 1, radius * 2, radius * 2,
        );
        if !region.is_null() && SetWindowRgn(hwnd, region, 1) == 0 {
            DeleteObject(region);
        }
    });
}

const LABEL: &str = "floating-timer";
// One lifecycle for both the study button and the timer's X. Never create while
// destruction is still queued on the native event loop.
static LIFECYCLE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static LAST_POSITION: Mutex<Option<(i32, i32)>> = Mutex::new(None);

fn remember_position(timer: &WebviewWindow) {
    if let Ok(pos) = timer.outer_position() {
        if let Ok(mut guard) = LAST_POSITION.lock() {
            *guard = Some((pos.x, pos.y));
        }
    }
}

fn clamp_position_to_monitors(timer: &WebviewWindow, x: i32, y: i32) -> (i32, i32) {
    let size = timer.outer_size().unwrap_or(tauri::PhysicalSize { width: 176, height: 116 });
    let w = size.width as i32;
    let h = size.height as i32;
    let monitors = timer.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        return (x, y);
    }
    // Check if (x, y) lies reasonably inside any connected monitor
    for m in &monitors {
        let pos = m.position();
        let sz = m.size();
        let min_x = pos.x;
        let min_y = pos.y;
        let max_x = pos.x + sz.width as i32 - w;
        let max_y = pos.y + sz.height as i32 - h;
        if x >= min_x - 24 && x <= max_x + 24 && y >= min_y - 24 && y <= max_y + 24 {
            return (x.clamp(min_x, max_x.max(min_x)), y.clamp(min_y, max_y.max(min_y)));
        }
    }
    // Clamp to primary monitor if saved coordinates are now off-screen (e.g. disconnected display)
    if let Ok(Some(primary)) = timer.primary_monitor() {
        let pos = primary.position();
        let sz = primary.size();
        let min_x = pos.x;
        let min_y = pos.y;
        let max_x = pos.x + sz.width as i32 - w;
        let max_y = pos.y + sz.height as i32 - h;
        return (x.clamp(min_x, max_x.max(min_x)), y.clamp(min_y, max_y.max(min_y)));
    }
    (x, y)
}

async fn destroy(app: &tauri::AppHandle) -> Result<(), String> {
    let Some(timer) = app.get_webview_window(LABEL) else { return Ok(()); };
    remember_position(&timer);
    timer.destroy().map_err(|e| e.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        while app.get_webview_window(LABEL).is_some() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }).await.map_err(|_| "El contador no terminó de cerrarse. Vuelve a intentarlo.".to_string())
}

#[tauri::command]
pub async fn close_floating_timer(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" && window.label() != LABEL {
        return Err("Esta ventana no puede cerrar el contador.".into());
    }
    let _guard = LIFECYCLE.lock().await;
    destroy(window.app_handle()).await
}

#[tauri::command]
pub async fn toggle_floating_timer(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" { return Err("Solo disponible en Estudio.".into()); }
    let _guard = LIFECYCLE.lock().await;
    let app = window.app_handle();
    if app.get_webview_window(LABEL).is_some() {
        destroy(app).await?;
        return Ok(false);
    }
    let builder = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("/".into()))
        .title("Temporizador")
        .inner_size(176., 104.)
        .resizable(false)
        .decorations(false)
        .minimizable(false)
        .maximizable(false)
        // The timer already paints an opaque background. A transparent native
        // surface adds an unnecessary composition path over a fullscreen window.
        .transparent(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // Independent tool surface: clicks and dragging must not activate the
        // main window or steal keyboard focus from the user's current app.
        .focused(false)
        .focusable(false)
        .visible(false);
    let timer = builder.build().map_err(|e| e.to_string())?;

    #[cfg(windows)]
    {
        let frame_window = timer.clone();
        let _ = timer.run_on_main_thread(move || {
            if let Err(error) = crate::preserve_window_frame(&frame_window, true) {
                eprintln!("No se pudo fijar el marco del temporizador: {error}");
            }
        });
    }

    if let Ok(guard) = LAST_POSITION.lock() {
        if let Some((lx, ly)) = *guard {
            let (cx, cy) = clamp_position_to_monitors(&timer, lx, ly);
            let _ = timer.set_position(PhysicalPosition::new(cx, cy));
        }
    }

    let track_win = timer.clone();
    timer.on_window_event(move |event| {
        match event {
            tauri::WindowEvent::Moved(pos) => {
                if let Ok(mut guard) = LAST_POSITION.lock() {
                    *guard = Some((pos.x, pos.y));
                }
            }
            tauri::WindowEvent::ScaleFactorChanged { .. } => {
                #[cfg(windows)]
                fit_native_surface(&track_win);
            }
            _ => {}
        }
    });

    #[cfg(windows)]
    fit_native_surface(&timer);

    if let Err(error) = timer.show() {
        let _ = destroy(app).await;
        return Err(error.to_string());
    }
    #[cfg(windows)]
    fit_native_surface(&timer);
    Ok(true)
}
